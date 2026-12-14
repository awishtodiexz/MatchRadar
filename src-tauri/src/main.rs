#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod alerts;
mod delivery;
#[cfg(test)]
mod demo;
mod details;
mod league_expansion;
mod model;
mod net_telemetry;
mod notification_navigation;
mod notifications;
mod persistence;
mod provider;
mod red_cards;
mod refresh;
mod results;
mod scheduling;
mod standings;
mod window;
use chrono::{DateTime, Utc};
use model::{apply_settings, Competition, Settings, SettingsEffects, Snapshot, WidgetSnapshot};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Mutex,
    },
    time::Duration,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager,
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
#[cfg(not(windows))]
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_window_state::{StateFlags, WindowExt};
use window::{
    apply_native_frame, dpi_repair_target, ensure_visible, logical_size, logical_size_unbounded,
    resize, restore_target, rollback_window, set_webview_low_memory,
};

struct State {
    snapshot: Mutex<Snapshot>,
    persist_lock: Mutex<()>,
    path: PathBuf,
    wake: tokio::sync::Notify,
    notification_wake: tokio::sync::Notify,
    force_fixtures: AtomicBool,
    ticker_active: AtomicBool,
    open_live_match_id: Mutex<Option<String>>,
    settings_lock: Mutex<()>,
    refresh_lock: tokio::sync::Mutex<()>,
    last_persist: Mutex<Option<std::time::Instant>>,
    manual_refresh_at: Mutex<Option<std::time::Instant>>,
    shortcut_generation: AtomicU64,
    shortcut_available: AtomicBool,
}
fn snapshot_lock(state: &State) -> std::sync::MutexGuard<'_, Snapshot> {
    state
        .snapshot
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}
pub(crate) fn persist_lock(state: &State) -> std::sync::MutexGuard<'_, ()> {
    state
        .persist_lock
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}
pub(crate) fn settings_lock(state: &State) -> std::sync::MutexGuard<'_, ()> {
    state
        .settings_lock
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}
pub(crate) fn mark_persisted(state: &State) {
    *state
        .last_persist
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(std::time::Instant::now());
}
fn persist(state: &State) -> Result<(), String> {
    persist_with(state, |snapshot| persistence::save(&state.path, snapshot))
}
fn persist_with(
    state: &State,
    save: impl FnOnce(&Snapshot) -> Result<(), String>,
) -> Result<(), String> {
    let _guard = persist_lock(state);
    let snapshot = snapshot_lock(state).clone();
    save(&snapshot)?;
    mark_persisted(state);
    Ok(())
}
fn persist_periodic_due(state: &State) -> bool {
    let now = std::time::Instant::now();
    state
        .last_persist
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .is_none_or(|previous| now.duration_since(previous) >= Duration::from_secs(300))
}
/// Poll snapshots are written at most every five minutes; settings, details and
/// results still persist immediately. Score data is re-fetched on startup anyway.
fn persist_periodic(state: &State) -> Result<(), String> {
    if !persist_periodic_due(state) {
        return Ok(());
    }
    persist(state)
}
fn persist_periodic_locked(state: &State) -> Result<(), String> {
    if !persist_periodic_due(state) {
        return Ok(());
    }
    let snapshot = snapshot_lock(state).clone();
    persistence::save(&state.path, &snapshot)?;
    mark_persisted(state);
    Ok(())
}
/// Append one diagnostic line, rotating the log once it passes 1 MB.
fn append_log(path: &Path, message: &str) {
    if fs::metadata(path).is_ok_and(|metadata| metadata.len() > 1_000_000) {
        let rotated = path.with_extension("log.1");
        // Windows rename does not replace an existing destination; rotation would
        // silently stop after the first rollover and the active log would grow forever.
        let _ = fs::remove_file(&rotated);
        let _ = fs::rename(path, rotated);
    }
    if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "{message}");
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum DetailPersist {
    None,
    Periodic,
    Immediate,
}

fn update_detail_cache(
    snapshot: &mut Snapshot,
    data: &details::Details,
    phase: details::Phase,
) -> DetailPersist {
    let live_ids: std::collections::HashSet<&str> = snapshot
        .matches
        .iter()
        .map(|m| m.id.as_str())
        .chain(snapshot.recent_results.iter().map(|m| m.id.as_str()))
        .collect();
    let existing_position = snapshot
        .detail_cache
        .iter()
        .position(|detail| detail.match_id == data.match_id);
    if data.stale {
        if existing_position.is_some() || !live_ids.contains(data.match_id.as_str()) {
            return DetailPersist::None;
        }
        // Prune before applying the cap so dead matches cannot evict live ones.
        snapshot
            .detail_cache
            .retain(|detail| live_ids.contains(detail.match_id.as_str()));
        snapshot.detail_cache.push(data.clone());
        snapshot
            .detail_cache
            .sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        snapshot.detail_cache.truncate(24);
        return DetailPersist::Immediate;
    }
    let existing_clean = existing_position.is_some_and(|position| {
        let existing = &snapshot.detail_cache[position];
        !existing.stale && existing.error.is_none()
    });
    let unchanged = existing_clean
        && existing_position
            .is_some_and(|position| snapshot.detail_cache[position].content_eq(data));
    if unchanged {
        return DetailPersist::None;
    }
    snapshot
        .detail_cache
        .retain(|detail| detail.match_id != data.match_id);
    snapshot
        .detail_cache
        .retain(|detail| live_ids.contains(detail.match_id.as_str()));
    if live_ids.contains(data.match_id.as_str()) {
        snapshot.detail_cache.push(data.clone());
    }
    snapshot
        .detail_cache
        .sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    snapshot.detail_cache.truncate(24);
    if !existing_clean
        || phase == details::Phase::Final
        || data.match_state.as_deref() == Some("post")
    {
        DetailPersist::Immediate
    } else {
        DetailPersist::Periodic
    }
}

fn attach_detail_persistence_error(data: &mut details::Details, error: &str) {
    let message = format!("Details available, but offline cache could not be saved: {error}");
    data.error = Some(match data.error.take() {
        Some(existing) if !existing.is_empty() => format!("{existing}; {message}"),
        _ => message,
    });
}

#[tauri::command]
async fn get_match_details(
    id: String,
    force: Option<bool>,
    app: tauri::AppHandle,
    cache: tauri::State<'_, details::Cache>,
) -> Result<details::Details, String> {
    if id.is_empty() || !id.bytes().all(|b| b.is_ascii_digit()) {
        return Err("Invalid match ID".into());
    }
    let (league, phase) = {
        let state = app.state::<State>();
        let snapshot = snapshot_lock(&state);
        let m = snapshot
            .preferred_match(&id)
            .ok_or("Match not in fixture cache")?;
        (
            m.league,
            match m.status.as_str() {
                "live" | "halftime" => details::Phase::Live,
                "fulltime" => details::Phase::Final,
                "scheduled"
                    if DateTime::parse_from_rfc3339(&m.kickoff)
                        .ok()
                        .is_some_and(|k| {
                            let secs = (k.with_timezone(&Utc) - Utc::now()).num_seconds();
                            (-600..=5400).contains(&secs)
                        }) =>
                {
                    details::Phase::PreMatchSoon
                }
                _ => details::Phase::Other,
            },
        )
    };
    let mut data = cache
        .get(league, &id, phase, force.unwrap_or(false))
        .await?;
    let detail_for_save = data.clone();
    let app_for_save = app.clone();
    let save_result = tauri::async_runtime::spawn_blocking(move || {
        let state = app_for_save.state::<State>();
        let _persist_guard = persist_lock(&state);
        let (persistence, next, reconciled) = {
            let mut snapshot = snapshot_lock(&state);
            let mut next = snapshot.clone();
            let mut persistence = update_detail_cache(&mut next, &detail_for_save, phase);
            // A verified summary corrects the match list's dismissal counts;
            // that correction is durable state, so persist it immediately
            // and tell the widget below.
            let reconciled = red_cards::reconcile(&mut next, &detail_for_save);
            if reconciled && persistence != DetailPersist::Immediate {
                persistence = DetailPersist::Immediate;
            }
            if persistence == DetailPersist::Periodic {
                snapshot.detail_cache = next.detail_cache.clone();
                red_cards::reconcile(&mut snapshot, &detail_for_save);
            }
            (persistence, next, reconciled)
        };
        let result: Result<(), String> = match persistence {
            DetailPersist::None => Ok(()),
            DetailPersist::Periodic => persist_periodic_locked(&state),
            DetailPersist::Immediate if reconciled => {
                persistence::save(&state.path, &next)?;
                let mut snapshot = snapshot_lock(&state);
                update_detail_cache(&mut snapshot, &detail_for_save, phase);
                red_cards::reconcile(&mut snapshot, &detail_for_save);
                mark_persisted(&state);
                Ok(())
            }
            DetailPersist::Immediate => {
                persistence::save(&state.path, &next)?;
                let mut snapshot = snapshot_lock(&state);
                update_detail_cache(&mut snapshot, &detail_for_save, phase);
                mark_persisted(&state);
                Ok(())
            }
        };
        Ok::<(Result<(), String>, bool), String>((result, reconciled))
    })
    .await
    .map_err(|e| format!("Persist detail cache task failed: {e}"))?;
    let (save_result, reconciled) = save_result?;
    if let Err(error) = save_result {
        attach_detail_persistence_error(&mut data, &error);
    } else if reconciled {
        // The match list now shows the summary-verified dismissal count.
        let _ = app.emit("snapshot-updated", ());
    }
    Ok(data)
}
#[tauri::command]
fn get_snapshot(state: tauri::State<'_, State>) -> Result<WidgetSnapshot, String> {
    let snapshot = snapshot_lock(&state);
    if let Some(updated) = &snapshot.updated_at {
        if let Ok(at) = DateTime::parse_from_rfc3339(updated) {
            let age_ms = (Utc::now() - at.with_timezone(&Utc))
                .num_milliseconds()
                .max(0) as u64;
            net_telemetry::record_snapshot_age_ms(age_ms);
        }
    }
    Ok(WidgetSnapshot::from(&*snapshot))
}
#[tauri::command]
async fn save_settings(settings: Settings, app: tauri::AppHandle) -> Result<Settings, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<State>();
        save_settings_blocking(settings, &app, &state)
    })
    .await
    .map_err(|e| format!("Save settings task failed: {e}"))?
}

fn save_settings_blocking(
    mut settings: Settings,
    app: &tauri::AppHandle,
    state: &State,
) -> Result<Settings, String> {
    // Ignore legacy clients attempting to select the removed mode.
    settings.mock = false;
    let _settings_guard = settings_lock(state);
    let old = snapshot_lock(state).clone();
    let effects = SettingsEffects::between(&old.settings, &settings);
    let window = app.get_webview_window("main");
    let mut previous_size = None;
    let mut expanded_size = old.expanded_size;
    if effects.pin_changed || effects.compact_changed {
        let window = window.as_ref().ok_or("Widget window is unavailable")?;
        if effects.compact_changed {
            let current = logical_size(window)?;
            previous_size = Some(current);
            if settings.compact {
                expanded_size = Some(current);
            }
        }
        if effects.pin_changed {
            window
                .set_always_on_top(settings.always_on_top)
                .map_err(|e| format!("Set always on top: {e}"))?;
        }
        if effects.compact_changed {
            let target = if settings.compact {
                previous_size.unwrap_or_default().compact()
            } else {
                expanded_size.unwrap_or_default()
            };
            if let Err(error) = resize(window, target) {
                return Err(rollback_window(
                    window,
                    &old.settings,
                    effects.pin_changed,
                    None,
                    error,
                ));
            }
        }
    }
    let enable_start_hidden = settings.start_hidden && !old.settings.start_hidden;
    let saved = (|| {
        let _persist_guard = persist_lock(state);
        let next = {
            let snapshot = snapshot_lock(state);
            // Clone after native calls so a completed poll cannot be lost while resizing.
            let mut next = snapshot.clone();
            apply_settings(&mut next, settings.clone());
            next.expanded_size = expanded_size;
            next
        };
        persistence::save(&state.path, &next)?;
        let mut snapshot = snapshot_lock(state);
        apply_settings(&mut snapshot, settings);
        snapshot.expanded_size = expanded_size;
        mark_persisted(state);
        Ok::<_, String>(())
    })();
    if let Err(error) = saved {
        return Err(if let Some(window) = window.as_ref() {
            rollback_window(
                window,
                &old.settings,
                effects.pin_changed,
                previous_size,
                error,
            )
        } else {
            error
        });
    }
    state.wake.notify_one();
    state.notification_wake.notify_one();
    if effects.shortcut_changed {
        let generation = state.shortcut_generation.fetch_add(1, Ordering::SeqCst) + 1;
        if let Some(old_shortcut) = global_shortcut_for_preset(&old.settings.global_shortcut) {
            let _ = app.global_shortcut().unregister(old_shortcut);
        }
        let next_preset = snapshot_lock(state).settings.global_shortcut.clone();
        match global_shortcut_for_preset(&next_preset) {
            Some(shortcut) => {
                if let Err(error) = app.global_shortcut().register(shortcut) {
                    state.shortcut_available.store(false, Ordering::Relaxed);
                    eprintln!("MatchRadar global shortcut ({next_preset}): {error}; retrying");
                    let _ = app.emit("shortcut-unavailable", ());
                    spawn_monitored(
                        "shortcut retry",
                        false,
                        retry_global_shortcut(app.clone(), next_preset, generation),
                    );
                } else {
                    state.shortcut_available.store(true, Ordering::Relaxed);
                    let _ = app.emit("shortcut-available", ());
                }
            }
            None => {
                state.shortcut_available.store(true, Ordering::Relaxed);
                let _ = app.emit("shortcut-available", ());
            }
        }
    }
    if enable_start_hidden && app.autolaunch().is_enabled().unwrap_or(false) {
        // Rewrite the Run entry so an older install gains the --hidden argument.
        if let Err(error) = app.autolaunch().enable() {
            log_provider(&format!("autostart: {error}"));
        }
    }
    app.emit("snapshot-updated", ())
        .map_err(|e| format!("Notify widget of saved settings: {e}"))?;
    // Return Rust's persisted normalization, rather than echoing the IPC payload.
    let snapshot = snapshot_lock(state);
    Ok(snapshot.settings.clone())
}

fn manual_refresh_allowed(
    last: Option<std::time::Instant>,
    now: std::time::Instant,
    has_error: bool,
) -> bool {
    has_error || last.is_none_or(|t| now.duration_since(t) >= Duration::from_secs(15))
}

#[tauri::command]
fn refresh(app: tauri::AppHandle, state: tauri::State<'_, State>) {
    // Coalesce manual refresh clicks: each forced cycle burns fixture + scoreboard
    // requests outside the cadence, so clicks closer than 15s merge into one.
    // A failed cycle is exempt: the user can retry immediately rather than wait
    // out the coalescing window with stale data still on screen.
    {
        let has_error = snapshot_lock(&state).error.is_some();
        let mut last = state
            .manual_refresh_at
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let now = std::time::Instant::now();
        if !manual_refresh_allowed(*last, now, has_error) {
            return;
        }
        *last = Some(now);
    }
    // Clicks that survive coalescing are always recorded: a poll may be in
    // flight, and its next iteration must still force a fixture refresh.
    snapshot_lock(&state).refreshing = true;
    state.force_fixtures.store(true, Ordering::Relaxed);
    let _ = app.emit("snapshot-updated", ());
    state.wake.notify_one();
}
#[tauri::command]
async fn test_notification(
    app: tauri::AppHandle,
    state: tauri::State<'_, State>,
) -> Result<(), String> {
    let sound = snapshot_lock(&state).settings.notification_sound;
    notifications::show(
        &app,
        "MatchRadar",
        "You're all set for matchday.",
        None,
        sound,
    )
    .map_err(|error| match error {
        delivery::SubmissionError::Unavailable(_) => "notifications-disabled".to_owned(),
        delivery::SubmissionError::Temporary(message) => message,
    })?;
    state.notification_wake.notify_one();
    Ok(())
}

#[cfg(debug_assertions)]
#[tauri::command]
fn send_test_match_notification(
    app: tauri::AppHandle,
    match_id: String,
    body: String,
) -> Result<(), String> {
    notifications::show(&app, "MatchRadar", &body, Some(&match_id), false).map_err(|error| {
        match error {
            delivery::SubmissionError::Unavailable(message)
            | delivery::SubmissionError::Temporary(message) => message,
        }
    })
}

#[tauri::command]
fn get_notification_target(
    navigation: tauri::State<'_, notification_navigation::Navigation>,
    state: tauri::State<'_, State>,
) -> Option<notification_navigation::Target> {
    navigation.get(&snapshot_lock(&state))
}

#[tauri::command]
fn acknowledge_notification_target(
    request_id: u64,
    navigation: tauri::State<'_, notification_navigation::Navigation>,
) {
    navigation.acknowledge(request_id);
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    if let Err(error) = persist(&app.state::<State>()) {
        eprintln!("MatchRadar persistence on quit: {error}");
    }
    app.exit(0);
}

#[tauri::command]
fn hide_to_tray(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        hide_main_window(&window)?;
    }
    Ok(())
}

struct TrayUi {
    toggle: MenuItem<tauri::Wry>,
}

const TRAY_ID: &str = "main-tray";

fn tray_tooltip_text(snapshot: &Snapshot) -> String {
    let live: Vec<&model::Match> = snapshot
        .matches
        .iter()
        .filter(|m| matches!(m.status.as_str(), "live" | "halftime") && !m.score_stale)
        .collect();
    match live.len() {
        0 => "MatchRadar".into(),
        1 => {
            let m = live[0];
            let home = m
                .home_score
                .map(|n| n.to_string())
                .unwrap_or_else(|| "–".into());
            let away = m
                .away_score
                .map(|n| n.to_string())
                .unwrap_or_else(|| "–".into());
            let clock = if m.status == "halftime" {
                "HT"
            } else if !m.detail.trim().is_empty() {
                m.detail.trim()
            } else {
                "LIVE"
            };
            format!(
                "MatchRadar — {} {home}–{away} {} ({clock})",
                m.home.short, m.away.short
            )
        }
        n => format!("MatchRadar — {n} live matches"),
    }
}

fn update_tray_status(app: &tauri::AppHandle) {
    let tooltip = {
        let state = app.state::<State>();
        let snapshot = snapshot_lock(&state);
        tray_tooltip_text(&snapshot)
    };
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_tooltip(Some(tooltip));
    }
}

fn set_tray_visible(app: &tauri::AppHandle, visible: bool) {
    if let Some(ui) = app.try_state::<TrayUi>() {
        let _ = ui.toggle.set_text(if visible {
            "Hide MatchRadar"
        } else {
            "Show MatchRadar"
        });
    }
}

fn mark_first_hide_shown(state: &State) -> bool {
    let mut snapshot = snapshot_lock(state);
    if snapshot.settings.hide_hint_shown {
        false
    } else {
        snapshot.settings.hide_hint_shown = true;
        true
    }
}

fn first_hide_hint_body(preset: &str, shortcut_available: bool) -> String {
    let preset = model::normalize_global_shortcut(preset);
    if preset == "Off" || !shortcut_available {
        "MatchRadar is still running in the system tray. Click the tray icon to bring it back."
            .to_owned()
    } else {
        format!("MatchRadar is still running in the system tray. Press {preset} to bring it back.")
    }
}

fn notify_first_hide(app: &tauri::AppHandle) {
    let state = app.state::<State>();
    let preset = snapshot_lock(&state).settings.global_shortcut.clone();
    let available = state.shortcut_available.load(Ordering::Relaxed);
    if mark_first_hide_shown(&state) {
        let handle = app.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let _ = persist(&handle.state::<State>());
            let _ = notifications::show(
                &handle,
                "MatchRadar is in your system tray",
                &first_hide_hint_body(&preset, available),
                None,
                false,
            );
        });
    }
}

fn notification_log(state: &State, message: &str) {
    eprintln!("MatchRadar notifications: {message}");
    append_log(
        &state.path.with_file_name("provider.log"),
        &format!("{} notifications: {message}", Utc::now().to_rfc3339()),
    );
}

// The durable log lives beside state.json; set once at startup so deep modules
// (summaries, statistics) can log without threading a path through every call.
static PROVIDER_LOG: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();
pub(crate) fn log_provider(message: &str) {
    eprintln!("MatchRadar {message}");
    if let Some(path) = PROVIDER_LOG.get() {
        append_log(path, &format!("{} {message}", Utc::now().to_rfc3339()));
    }
}

fn spawn_monitored(
    name: &'static str,
    expect_running: bool,
    task: impl std::future::Future<Output = ()> + Send + 'static,
) {
    let handle = tauri::async_runtime::spawn(task);
    tauri::async_runtime::spawn(async move {
        match handle.await {
            Ok(()) if expect_running => log_provider(&format!("{name} task stopped unexpectedly")),
            Err(error) => log_provider(&format!("{name} task failed: {error}")),
            Ok(()) => {}
        }
    });
}

fn submit_notification(
    app: &tauri::AppHandle,
    event: &model::PendingNotification,
    sound: bool,
) -> Result<(), delivery::SubmissionError> {
    notifications::show(app, "MatchRadar", &event.body, Some(&event.match_id), sound)
}

fn deliver_notifications_step<S, W, L>(
    snapshot: &mut Snapshot,
    save_failures: &mut u32,
    now: impl Fn() -> DateTime<Utc>,
    submit: S,
    mut save: W,
    mut log: L,
) where
    S: FnMut(&model::PendingNotification) -> Result<(), delivery::SubmissionError>,
    W: FnMut(&Snapshot) -> Result<(), String>,
    L: FnMut(&str),
{
    // If an earlier post-submit acknowledgement save failed, flush the updated
    // in-memory sent_notifications/queue before checking whether any new
    // candidates are due, even when pending_notifications is now empty or only
    // holds backed-off items.
    if *save_failures > 0 {
        if save(snapshot).is_err() {
            *save_failures = save_failures.saturating_add(1);
            return;
        }
        *save_failures = 0;
    }
    delivery::queue_cached_reminders(snapshot, now());
    if snapshot.pending_notifications.is_empty() {
        return;
    }
    let result = delivery::submit_due(snapshot, now, submit, save, &mut log);
    if let Err(error) = result {
        // Back off persistence failures too; never submit an unpersisted candidate.
        if *save_failures == 0 {
            log(&format!("Queue persistence failed: {error}"));
        }
        *save_failures = save_failures.saturating_add(1);
    } else {
        *save_failures = 0;
    }
}

async fn deliver_notifications(app: tauri::AppHandle) {
    let mut save_failures = 0u32;
    let mut persistence_retry = None::<tokio::time::Instant>;
    loop {
        let state = app.state::<State>();
        let delay = if let Some(deadline) =
            persistence_retry.filter(|t| *t > tokio::time::Instant::now())
        {
            Some(deadline.saturating_duration_since(tokio::time::Instant::now()))
        } else {
            let _persist_guard = persist_lock(&state);
            let mut snapshot = snapshot_lock(&state);
            let sound = snapshot.settings.notification_sound;
            deliver_notifications_step(
                &mut snapshot,
                &mut save_failures,
                Utc::now,
                |event| submit_notification(&app, event, sound),
                |next| {
                    persistence::save(&state.path, next)?;
                    mark_persisted(&state);
                    Ok(())
                },
                |message| notification_log(&state, message),
            );
            if save_failures > 0 {
                let delay = Duration::from_secs((30 * 2u64.pow(save_failures.min(4))).min(300));
                persistence_retry = Some(tokio::time::Instant::now() + delay);
                Some(delay)
            } else {
                persistence_retry = None;
                delivery::next_due(&snapshot, Utc::now())
            }
        };
        // Independent wake/deadline: delivery retry never wakes the ESPN poller.
        tokio::select! {
            _ = async {
                match delay {
                    Some(delay) => tokio::time::sleep(delay.max(Duration::from_secs(1))).await,
                    None => std::future::pending::<()>().await,
                }
            } => {},
            _ = state.notification_wake.notified() => {},
        }
    }
}
#[tauri::command]
fn set_poll_context(
    ticker_active: bool,
    open_live_match_id: Option<String>,
    state: tauri::State<'_, State>,
) {
    let previous_ticker = state.ticker_active.swap(ticker_active, Ordering::Relaxed);
    let mut open_slot = state
        .open_live_match_id
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let previous_open = open_slot.clone();
    *open_slot = open_live_match_id.filter(|id| !id.is_empty() && id.len() <= 128);
    let changed = previous_ticker != ticker_active || previous_open != *open_slot;
    let entered_active = ticker_active || open_slot.is_some();
    drop(open_slot);
    if changed && entered_active {
        state.wake.notify_one();
    }
}

fn effective_poll_context(
    app_visible: bool,
    ticker_active: bool,
    open_live_match_id: Option<String>,
) -> (bool, Option<String>) {
    if !app_visible {
        (false, None)
    } else {
        (ticker_active, open_live_match_id)
    }
}

fn poll_context(
    app: &tauri::AppHandle,
    state: &State,
    rate_limited: bool,
) -> scheduling::PollContext {
    let now = Utc::now();
    // Clone what the context needs, then drop the snapshot lock before the
    // window call below: is_visible() from this thread dispatches to the main
    // thread and waits, and the main thread takes the snapshot lock in sync
    // commands (get_snapshot). Holding the lock across the wait deadlocks.
    let (followed_ids, subscribed_match_ids) = {
        let snapshot = snapshot_lock(state);
        (
            snapshot.settings.favorites.clone(),
            snapshot
                .settings
                .match_alerts
                .iter()
                .filter(|(_, alert)| {
                    alert.enabled
                        && DateTime::parse_from_rfc3339(&alert.expires_at)
                            .is_ok_and(|expiry| expiry.with_timezone(&Utc) > now)
                })
                .map(|(id, _)| id.clone())
                .collect::<Vec<String>>(),
        )
    };
    let app_visible = app
        .get_webview_window("main")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(true);
    let ticker_active = state.ticker_active.load(Ordering::Relaxed);
    let open_live_match_id = state
        .open_live_match_id
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone();
    let (ticker_active, open_live_match_id) =
        effective_poll_context(app_visible, ticker_active, open_live_match_id);
    scheduling::PollContext {
        app_visible,
        ticker_active,
        open_live_match_id,
        followed_ids,
        subscribed_match_ids,
        consecutive_errors: 0,
        rate_limited,
    }
}

fn fixtures_due(state: &tauri::State<'_, State>, league: Competition, now: DateTime<Utc>) -> bool {
    scheduling::fixtures_due(&snapshot_lock(state), league, now)
}

async fn poll(app: tauri::AppHandle) {
    let client = provider::client();
    // Host-wide rate limiting is separate from per-league failure cooldowns so a
    // single competition's outage no longer slows the other down.
    let mut gate = scheduling::RequestGate::default();
    let mut fixture_failures = [0u32; Competition::ALL.len()];
    let mut score_failures = [0u32; Competition::ALL.len()];
    let mut fixture_retry: [Option<std::time::Instant>; Competition::ALL.len()] =
        [None; Competition::ALL.len()];
    let mut score_retry: [Option<std::time::Instant>; Competition::ALL.len()] =
        [None; Competition::ALL.len()];
    let mut last_poll_error = None::<String>;
    loop {
        let state = app.state::<State>();
        if let Some(delay) = gate.remaining(tokio::time::Instant::now().into_std()) {
            net_telemetry::scoreboard_gate_skip();
            let changed = {
                let mut snapshot = snapshot_lock(&state);
                let changed = snapshot.refreshing;
                snapshot.refreshing = false;
                // A deferred poll must not defer durable reminders: kickoff times
                // are already cached, so keep planning while the provider is
                // unreachable. The delivery loop persists before it submits.
                // revalidate also keeps baselines warm so a goal scored during
                // the deferral stays inside alerts::plan's freshness window.
                delivery::revalidate(&mut snapshot, &[], Utc::now());
                changed
            };
            if changed {
                let _ = app.emit("snapshot-updated", ());
            }
            state.notification_wake.notify_one();
            tokio::select! {_=tokio::time::sleep(scheduling::deferred_sleep(delay))=>{},_=state.wake.notified()=>{}}
            continue;
        }
        let _guard = state.refresh_lock.lock().await;
        let now = Utc::now();
        let today = now.date_naive();
        let force = state.force_fixtures.swap(false, Ordering::Relaxed);
        let now_instant = std::time::Instant::now();
        // A manual refresh fetches every league; an idle poll only touches the
        // leagues the widget can currently show.
        let polled = {
            let snapshot = snapshot_lock(&state);
            Competition::ALL.map(|league| league_expansion::should_poll(league, &snapshot))
        };
        let intervals = scheduling::PollIntervals::default();
        let plan_ctx = poll_context(&app, &state, false);
        let scores_due = scheduling::score_checks(
            &snapshot_lock(&state),
            now,
            &plan_ctx,
            &intervals,
            &score_failures,
        );
        let mut plan: Vec<(usize, Competition, bool, bool)> = Competition::ALL
            .into_iter()
            .enumerate()
            .filter(|(index, _)| force || polled[*index])
            .filter_map(|(index, league)| {
                let fixtures_cooling =
                    !force && fixture_retry[index].is_some_and(|until| now_instant < until);
                let scores_cooling =
                    !force && score_retry[index].is_some_and(|until| now_instant < until);
                let run_fixtures =
                    (force || fixtures_due(&state, league, now)) && !fixtures_cooling;
                let run_scores = (force || scores_due[index]) && !scores_cooling;
                if run_fixtures || run_scores {
                    Some((index, league, run_fixtures, run_scores))
                } else {
                    if !force {
                        net_telemetry::scoreboard_due_skip();
                    }
                    None
                }
            })
            .collect();
        {
            let snapshot = snapshot_lock(&state);
            plan.sort_by_key(|(_, league, ..)| {
                scheduling::league_priority_key(&snapshot, *league, &plan_ctx)
            });
        }
        let ran_fetch = !plan.is_empty();
        let mut host_rate_limit: Option<u64> = None;
        let mut any_response = false;
        let mut score_ids = Vec::new();
        let cached = if ran_fetch {
            let cached = {
                let mut s = snapshot_lock(&state);
                s.refreshing = true;
                s.matches.clone()
            };
            let _ = app.emit("snapshot-updated", ());
            cached
        } else {
            Vec::new()
        };
        // Publish each league as it answers: a stalled request in one league must
        // not hold back scores and alerts another league already delivered.
        const POLL_CONCURRENCY: usize = 2;
        let plan_leagues = plan.len() as u64;
        let mut pending = plan.into_iter();
        let mut in_flight = tokio::task::JoinSet::new();
        let spawn_league = |set: &mut tokio::task::JoinSet<_>,
                            (index, league, run_fixtures, run_scores): (
            usize,
            Competition,
            bool,
            bool,
        )| {
            let client = client.clone();
            let relevant_cached: Vec<_> = cached
                .iter()
                .filter(|m| m.league == league)
                .cloned()
                .collect();
            set.spawn(async move {
                let (fixtures, scores) = match client {
                    Ok(client) => {
                        let fixtures = if run_fixtures {
                            provider::fixtures(&client, league, today).await
                        } else {
                            provider::FetchOutcome::default()
                        };
                        let limited = fixtures
                            .error
                            .as_ref()
                            .is_some_and(provider::FetchError::rate_limited);
                        let scores = if run_scores && !limited {
                            // Check yesterday when cached or newly fetched data says it is live.
                            let mut relevant = relevant_cached;
                            if let Some(matches) = &fixtures.matches {
                                relevant.extend(matches.iter().cloned());
                            }
                            provider::scores(&client, league, today, &relevant).await
                        } else {
                            provider::FetchOutcome::default()
                        };
                        (fixtures, scores)
                    }
                    Err(error) => {
                        let outcome = |run: bool| {
                            if run {
                                provider::FetchOutcome::failed(error.clone())
                            } else {
                                provider::FetchOutcome::default()
                            }
                        };
                        (outcome(run_fixtures), outcome(run_scores))
                    }
                };
                (index, league, fixtures, scores)
            });
        };
        while in_flight.len() < POLL_CONCURRENCY {
            let Some(item) = pending.next() else {
                break;
            };
            spawn_league(&mut in_flight, item);
        }
        while let Some(joined) = in_flight.join_next().await {
            let Ok((index, league, fixtures, scores)) = joined else {
                continue;
            };
            host_rate_limit = match (
                host_rate_limit,
                provider::host_cooldown(&[&fixtures, &scores]),
            ) {
                (Some(a), Some(b)) => Some(a.max(b)),
                (Some(a), None) => Some(a),
                (None, b) => b,
            };
            let confirmed_at = Utc::now();
            {
                let mut s = snapshot_lock(&state);
                let applied = refresh::apply_league(&mut s, league, fixtures, scores, confirmed_at);
                any_response |= applied.any_response;
                if applied.fixture_attempted {
                    if applied.fixture_failed {
                        fixture_failures[index] = fixture_failures[index].saturating_add(1);
                        let cooldown = scheduling::failure_delay(
                            fixture_failures[index],
                            applied.fixture_retry_after,
                        );
                        fixture_retry[index] =
                            Some(std::time::Instant::now() + Duration::from_secs(cooldown));
                    } else {
                        fixture_failures[index] = 0;
                        fixture_retry[index] = None;
                    }
                }
                if applied.score_attempted {
                    if applied.score_failed {
                        score_failures[index] = score_failures[index].saturating_add(1);
                        let league_matches: Vec<_> = s
                            .matches
                            .iter()
                            .filter(|m| m.league == league)
                            .cloned()
                            .collect();
                        let cooldown = scheduling::score_delay(
                            score_failures[index],
                            applied.score_retry_after,
                            scheduling::base_poll_seconds(&league_matches, confirmed_at)
                                == scheduling::LIVE_CADENCE_SECONDS,
                        );
                        score_retry[index] =
                            Some(std::time::Instant::now() + Duration::from_secs(cooldown));
                    } else {
                        score_failures[index] = 0;
                        score_retry[index] = None;
                    }
                }
                refresh::finish(&mut s, any_response);
                score_ids.extend(applied.score_ids.iter().cloned());
                delivery::revalidate(&mut s, &score_ids, confirmed_at);
                if applied.any_response {
                    let overflow = delivery::enqueue(&mut s, &applied.score_ids, confirmed_at);
                    if overflow > 0 {
                        notification_log(
                            &state,
                            &format!("Pending queue full; {overflow} candidates omitted"),
                        );
                    }
                }
            }
            state.notification_wake.notify_one();
            let _ = app.emit("snapshot-updated", ());
            if host_rate_limit.is_some() {
                in_flight.abort_all();
                break;
            }
            if let Some(item) = pending.next() {
                spawn_league(&mut in_flight, item);
            }
        }
        let requests = provider::take_request_count();
        let mut emit_update = ran_fetch;
        {
            let mut s = snapshot_lock(&state);
            if !ran_fetch {
                delivery::revalidate(&mut s, &[], Utc::now());
            }
            if ran_fetch {
                match &s.error {
                    // The same transport failure repeats every cycle; log it once.
                    Some(error) if last_poll_error.as_deref() == Some(error.as_str()) => {}
                    Some(error) => {
                        eprintln!("MatchRadar: {error}");
                        append_log(
                            &state.path.with_file_name("provider.log"),
                            &format!("{} {}", Utc::now().to_rfc3339(), error),
                        );
                        last_poll_error = Some(error.clone());
                    }
                    None => last_poll_error = None,
                }
            }
            if s.refreshing {
                s.refreshing = false;
                emit_update = true;
            }
        }
        if force && requests > 0 {
            let message = format!("Manual refresh used {requests} scoreboard request(s)");
            eprintln!("MatchRadar: {message}");
            append_log(
                &state.path.with_file_name("provider.log"),
                &format!("{} {message}", Utc::now().to_rfc3339()),
            );
        }
        if ran_fetch && persist_periodic_due(&state) {
            let handle = app.clone();
            if let Ok(Err(e)) = tauri::async_runtime::spawn_blocking(move || {
                persist_periodic(&handle.state::<State>())
            })
            .await
            {
                eprintln!("MatchRadar: {e}");
            }
        }
        state.notification_wake.notify_one();
        if emit_update {
            let _ = app.emit("snapshot-updated", ());
            update_tray_status(&app);
        }
        let delay_ctx = poll_context(&app, &state, host_rate_limit.is_some());
        let delay = {
            let s = snapshot_lock(&state);
            let base = scheduling::adaptive_poll_delay_seconds(
                &s.matches,
                Utc::now(),
                &delay_ctx,
                &intervals,
            );
            let retry_in = fixture_retry
                .iter()
                .chain(score_retry.iter())
                .flatten()
                .filter_map(|until| until.checked_duration_since(std::time::Instant::now()))
                .map(|duration| duration.as_secs().max(1))
                .min();
            let mut delay = base;
            if let Some(retry) = retry_in {
                delay = delay.min(retry);
            }
            delay
        };
        let rate_limited_until = if let Some(retry_after) = host_rate_limit {
            let seconds = scheduling::failure_delay(1, Some(retry_after));
            gate.defer(std::time::Instant::now(), seconds);
            Some((Utc::now() + chrono::Duration::seconds(seconds as i64)).to_rfc3339())
        } else {
            gate.clear();
            None
        };
        let rate_limit_changed = {
            let mut s = snapshot_lock(&state);
            let changed = s.rate_limited_until != rate_limited_until;
            s.rate_limited_until = rate_limited_until;
            changed
        };
        if rate_limit_changed {
            let _ = app.emit("snapshot-updated", ());
        }
        drop(_guard);
        net_telemetry::record_poll_cycle(plan_leagues);
        net_telemetry::log_cycle_summary();
        tokio::select! { _=tokio::time::sleep(scheduling::sleep_chunk(Duration::from_secs(delay)))=>{}, _=state.wake.notified()=>{} }
    }
}
async fn watch_window(app: tauri::AppHandle) {
    // Windows can drop a display without delivering a window event, so re-check
    // placement periodically. This is a small, non-blocking read of monitor data.
    let mut tick = tokio::time::interval(Duration::from_secs(60));
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    let mut error_logged = false;
    loop {
        tick.tick().await;
        let Some(window) = app.get_webview_window("main") else {
            continue;
        };
        match ensure_visible(&window) {
            Ok(_) => error_logged = false,
            Err(error) => {
                if !error_logged {
                    eprintln!("MatchRadar window recovery: {error}");
                    error_logged = true;
                }
            }
        }
    }
}

async fn watch_resume(app: tauri::AppHandle) {
    // Wall-clock time advances through sleep even when the monotonic timer does
    // not, so a long gap between ticks means the machine just woke up. The poll
    // loop treats the wake notification as an immediate refresh.
    let mut tick = tokio::time::interval(Duration::from_secs(60));
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    let mut last = Utc::now();
    loop {
        tick.tick().await;
        let now = Utc::now();
        let resumed = now.signed_duration_since(last).num_seconds() >= 90;
        last = now;
        if !resumed {
            continue;
        }
        // A display may have been attached or detached while the machine slept.
        // Recover placement now rather than waiting for the next watchdog tick.
        if let Some(window) = app.get_webview_window("main") {
            if let Err(error) = ensure_visible(&window) {
                eprintln!("MatchRadar window recovery: {error}");
            }
        }
        let state = app.state::<State>();
        // Notify even when a pre-sleep poll is still in flight: Notify stores the
        // permit, so the loop starts a fresh post-resume cycle as soon as it can.
        state.wake.notify_one();
        state.notification_wake.notify_one();
    }
}

fn show_main_window(window: &tauri::WebviewWindow) {
    set_webview_low_memory(window, false);
    let _ = window.show();
    let _ = window.unminimize();
    // Place the window before focusing it so a widget restored from a detached
    // display is brought onto the current monitor, not focused off-screen.
    if let Err(error) = ensure_visible(window) {
        eprintln!("MatchRadar window recovery: {error}");
    }
    let _ = window.set_focus();
    set_tray_visible(window.app_handle(), true);
    let _ = window.app_handle().emit("window-visibility", true);
}

fn hide_main_window(window: &tauri::WebviewWindow) -> Result<(), String> {
    window
        .hide()
        .map_err(|error| format!("Could not hide the window: {error}"))?;
    set_webview_low_memory(window, true);
    set_tray_visible(window.app_handle(), false);
    notify_first_hide(window.app_handle());
    let _ = window.app_handle().emit("window-visibility", false);
    Ok(())
}

fn hide_window(window: &tauri::Window) {
    let _ = window.hide();
    if let Some(wv) = window.app_handle().get_webview_window(window.label()) {
        set_webview_low_memory(&wv, true);
    }
    set_tray_visible(window.app_handle(), false);
    notify_first_hide(window.app_handle());
    let _ = window.app_handle().emit("window-visibility", false);
}

/// A sign-in launch (`--hidden`) stays in the tray only when the user asked to
/// start hidden. A manual launch is always shown, even if it carries the flag.
fn starts_in_tray(launched_hidden: bool, start_hidden: bool) -> bool {
    launched_hidden && start_hidden
}

/// Re-register the global shortcut for a short window after a failed first
/// attempt. Relaunches and sign-in can race another process that still owns the
/// combination for a moment; a transient conflict should not cost the shortcut
/// for the whole session.
const SHORTCUT_RETRY_SECONDS: [u64; 4] = [1, 2, 4, 8];

fn global_shortcut_for_preset(preset: &str) -> Option<Shortcut> {
    match model::normalize_global_shortcut(preset).as_str() {
        "Ctrl+Shift+M" => Some(Shortcut::new(
            Some(Modifiers::CONTROL | Modifiers::SHIFT),
            Code::KeyM,
        )),
        "Ctrl+Alt+M" => Some(Shortcut::new(
            Some(Modifiers::CONTROL | Modifiers::ALT),
            Code::KeyM,
        )),
        "Alt+Shift+M" => Some(Shortcut::new(
            Some(Modifiers::ALT | Modifiers::SHIFT),
            Code::KeyM,
        )),
        _ => None,
    }
}

fn shortcut_retry_still_current(
    captured_generation: u64,
    current_generation: u64,
    captured_preset: &str,
    current_preset: &str,
) -> bool {
    captured_generation == current_generation
        && model::normalize_global_shortcut(captured_preset)
            == model::normalize_global_shortcut(current_preset)
}

fn shortcut_retry_is_current(app: &tauri::AppHandle, preset: &str, generation: u64) -> bool {
    let state = app.state::<State>();
    let current_generation = state.shortcut_generation.load(Ordering::SeqCst);
    if current_generation != generation {
        return false;
    }
    let current_preset = snapshot_lock(&state).settings.global_shortcut.clone();
    shortcut_retry_still_current(generation, current_generation, preset, &current_preset)
}

#[tauri::command]
async fn check_global_shortcut(app: tauri::AppHandle, retry: bool) -> Result<bool, String> {
    let state = app.state::<State>();
    if !retry {
        return Ok(state.shortcut_available.load(Ordering::Relaxed));
    }
    let generation = state.shortcut_generation.load(Ordering::SeqCst);
    let preset = snapshot_lock(&state).settings.global_shortcut.clone();
    try_register_current(app, preset, generation).await
}

async fn try_register_current(
    app: tauri::AppHandle,
    preset: String,
    generation: u64,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<State>();
        let _guard = settings_lock(&state);
        if state.shortcut_available.load(Ordering::Relaxed)
            || !shortcut_retry_is_current(&app, &preset, generation)
        {
            return state.shortcut_available.load(Ordering::Relaxed);
        }
        if let Some(shortcut) = global_shortcut_for_preset(&preset) {
            if app.global_shortcut().register(shortcut).is_err() {
                return false;
            }
        }
        state.shortcut_available.store(true, Ordering::Relaxed);
        let _ = app.emit("shortcut-available", ());
        true
    })
    .await
    .map_err(|e| e.to_string())
}

async fn retry_global_shortcut(app: tauri::AppHandle, preset: String, generation: u64) {
    for delay in SHORTCUT_RETRY_SECONDS {
        tokio::time::sleep(Duration::from_secs(delay)).await;
        if !shortcut_retry_is_current(&app, &preset, generation) {
            return;
        }
        if matches!(
            try_register_current(app.clone(), preset.clone(), generation).await,
            Ok(true)
        ) {
            return;
        }
    }
    if shortcut_retry_is_current(&app, &preset, generation) {
        eprintln!("MatchRadar global shortcut: {preset} is unavailable");
    }
}

fn toggle_main_window(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if window.is_focused().unwrap_or(false)
        && window.is_visible().unwrap_or(false)
        && !window.is_minimized().unwrap_or(false)
    {
        let _ = hide_main_window(&window);
    } else {
        show_main_window(&window);
    }
}

fn main() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                show_main_window(&window);
            }
        }))
        // Restore explicitly in setup before applying compact mode; plugin ready hooks
        // must not subsequently replace the compact size with a saved expanded size.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .skip_initial_state("main")
                .build(),
        );
    #[cfg(not(windows))]
    let builder = builder.plugin(tauri_plugin_notification::init());
    let builder = builder
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .args(["--hidden"])
                .build(),
        )
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        toggle_main_window(app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            fs::create_dir_all(&dir)?;
            let _ = PROVIDER_LOG.set(dir.join("provider.log"));
            let path = dir.join("state.json");
            let loaded = persistence::load(&path)
                .or_else(|error| {
                    eprintln!("MatchRadar persistence: {error}");
                    persistence::start_over(&path)
                })
                // A subsystem build has no console; leave a trail in provider.log.
                .map_err(|error| {
                    append_log(
                        &dir.join("provider.log"),
                        &format!("{} persistence: {error}", Utc::now().to_rfc3339()),
                    );
                    std::io::Error::other(error)
                })?;
            if let Some(notice) = loaded.notice {
                eprintln!("MatchRadar persistence: {notice}");
                append_log(
                    &dir.join("provider.log"),
                    &format!("{} persistence: {notice}", Utc::now().to_rfc3339()),
                );
            }
            let mut snapshot = loaded.snapshot;
            snapshot.refreshing = false;
            // Restored summaries re-prove their dismissal counts before the
            // first poll, so cached matches never regress to coarse counts.
            red_cards::reconcile_from_cache(&mut snapshot);
            refresh::mark_cached(&mut snapshot);
            alerts::prime_restart_baselines(&mut snapshot);
            alerts::cleanup(&mut snapshot, Utc::now());
            delivery::cleanup(&mut snapshot, Utc::now());
            let launched_hidden = std::env::args().any(|arg| arg == "--hidden");
            let start_hidden = snapshot.settings.start_hidden;
            let start_in_tray = starts_in_tray(launched_hidden, start_hidden);
            if let Some(window) = app.get_webview_window("main") {
                apply_native_frame(&window);
                // The configured window is created hidden. Restore only placement and
                // size: a widget must never reopen from an old maximized/fullscreen
                // state (it would fight compact sizing), and visibility is decided
                // below so a sign-in launch never paints or steals focus first.
                if let Err(error) = window.restore_state(StateFlags::POSITION | StateFlags::SIZE) {
                    eprintln!("MatchRadar window state: {error}");
                }
                if let Err(error) = window.set_always_on_top(snapshot.settings.always_on_top) {
                    eprintln!("MatchRadar always-on-top: {error}");
                }
                if !snapshot.settings.compact {
                    // The plugin caches whatever size it last saw, including ticker
                    // mode's 112px strip; logical_size() reports it clamped to the
                    // floor, so the raw size decides whether a resize is needed.
                    if let Ok(current) = logical_size_unbounded(&window) {
                        if let Some(target) = restore_target(current, snapshot.expanded_size) {
                            let _ = resize(&window, target);
                        }
                    }
                }
                if snapshot.settings.compact {
                    // A legacy compact cache has no known expanded size. Use the normal
                    // default rather than treating the plugin's compact size as expanded.
                    let expanded = snapshot.expanded_size.unwrap_or_default().bounded();
                    snapshot.expanded_size = Some(expanded);
                    if let Err(error) =
                        logical_size(&window).and_then(|current| resize(&window, current.compact()))
                    {
                        eprintln!("MatchRadar compact size: {error}");
                    }
                }
                if !start_in_tray {
                    if let Err(error) = window.show() {
                        eprintln!("MatchRadar show window: {error}");
                    }
                } else {
                    set_webview_low_memory(&window, true);
                    // Initial WebView2 hydration allocates renderer/GPU working set
                    // after setup(); re-assert LOW once startup settles if still hidden.
                    let trim_handle = app.handle().clone();
                    spawn_monitored("hidden startup trim", false, async move {
                        tokio::time::sleep(Duration::from_secs(3)).await;
                        let handle = trim_handle.clone();
                        let _ = trim_handle.run_on_main_thread(move || {
                            if let Some(w) = handle.get_webview_window("main") {
                                if !w.is_visible().unwrap_or(true) {
                                    set_webview_low_memory(&w, true);
                                }
                            }
                        });
                    });
                }
                // The saved position may belong to a monitor that is no longer attached.
                // Hidden windows are left alone; showing one recovers its placement.
                if let Err(error) = ensure_visible(&window) {
                    eprintln!("MatchRadar window recovery: {error}");
                }
                // Only a launch-at-sign-in with the user's start-hidden preference on
                // stays in the tray; a manual launch is brought to the foreground after
                // it has been placed on a display.
                if !start_in_tray {
                    if let Err(error) = window.set_focus() {
                        eprintln!("MatchRadar focus window: {error}");
                    }
                }
            }
            let detail_cache = snapshot.detail_cache.clone();
            let shortcut_preset = snapshot.settings.global_shortcut.clone();
            let cache = details::Cache::default();
            cache.seed(&detail_cache);
            app.manage(cache);
            app.manage(results::History::default());
            app.manage(standings::Cache::default());
            app.manage(notification_navigation::Navigation::default());
            app.manage(State {
                snapshot: Mutex::new(snapshot),
                persist_lock: Mutex::new(()),
                path,
                wake: tokio::sync::Notify::new(),
                notification_wake: tokio::sync::Notify::new(),
                force_fixtures: AtomicBool::new(false),
                ticker_active: AtomicBool::new(false),
                open_live_match_id: Mutex::new(None),
                settings_lock: Mutex::new(()),
                refresh_lock: tokio::sync::Mutex::new(()),
                last_persist: Mutex::new(None),
                manual_refresh_at: Mutex::new(None),
                shortcut_generation: AtomicU64::new(0),
                shortcut_available: AtomicBool::new(true),
            });
            if let Err(error) = persist(&app.state::<State>()) {
                eprintln!("MatchRadar persistence: {error}");
            }
            #[cfg(not(windows))]
            let notification_app = app.handle().clone();
            #[cfg(not(windows))]
            app.notification().on_action(move |action| {
                if action.action_id() != "tap" {
                    return;
                }
                let match_id = action
                    .notification()
                    .and_then(|notification| notification.extra().get("matchId"))
                    .and_then(serde_json::Value::as_str);
                notifications::activate(&notification_app, match_id);
            })?;
            // An entry written by an older build has no --hidden argument; rewrite
            // it once when start-hidden is enabled so the setting takes effect now.
            if start_hidden && app.autolaunch().is_enabled().unwrap_or(false) {
                if let Err(error) = app.autolaunch().enable() {
                    eprintln!("MatchRadar autostart: {error}");
                }
            }
            let generation = app
                .state::<State>()
                .shortcut_generation
                .fetch_add(1, Ordering::SeqCst)
                + 1;
            if let Some(shortcut) = global_shortcut_for_preset(&shortcut_preset) {
                if let Err(error) = app.global_shortcut().register(shortcut) {
                    app.state::<State>()
                        .shortcut_available
                        .store(false, Ordering::Relaxed);
                    eprintln!("MatchRadar global shortcut ({shortcut_preset}): {error}; retrying");
                    let _ = app.emit("shortcut-unavailable", ());
                    spawn_monitored(
                        "shortcut retry",
                        false,
                        retry_global_shortcut(app.handle().clone(), shortcut_preset, generation),
                    );
                } else {
                    app.state::<State>()
                        .shortcut_available
                        .store(true, Ordering::Relaxed);
                }
            }
            let toggle_label = if start_in_tray {
                "Show MatchRadar"
            } else {
                "Hide MatchRadar"
            };
            let toggle = MenuItem::with_id(app, "toggle", toggle_label, true, None::<&str>)?;
            let refresh_now = MenuItem::with_id(app, "refresh", "Refresh now", true, None::<&str>)?;
            let settings = MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&toggle, &refresh_now, &settings, &quit])?;
            app.manage(TrayUi { toggle });
            let initial_tooltip = tray_tooltip_text(&snapshot_lock(&app.state::<State>()));
            let mut tray = TrayIconBuilder::with_id(TRAY_ID)
                .menu(&menu)
                .show_menu_on_left_click(false)
                .tooltip(initial_tooltip)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "quit" => {
                        // Poll results are saved at most every five minutes; flush the
                        // latest fixtures, alert baselines and freshness before exiting.
                        if let Err(error) = persist(&app.state::<State>()) {
                            eprintln!("MatchRadar persistence on quit: {error}");
                        }
                        app.exit(0)
                    }
                    "toggle" => {
                        if let Some(window) = app.get_webview_window("main") {
                            if window.is_visible().unwrap_or(false)
                                && !window.is_minimized().unwrap_or(false)
                            {
                                let _ = hide_main_window(&window);
                            } else {
                                show_main_window(&window);
                            }
                        }
                    }
                    "refresh" => {
                        refresh(app.clone(), app.state::<State>());
                    }
                    "settings" => {
                        if let Some(w) = app.get_webview_window("main") {
                            show_main_window(&w);
                            let _ = app.emit("open-settings", ());
                        }
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        if let Some(window) = tray.app_handle().get_webview_window("main") {
                            show_main_window(&window);
                        }
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            spawn_monitored("poll", true, poll(app.handle().clone()));
            spawn_monitored(
                "notification delivery",
                true,
                deliver_notifications(app.handle().clone()),
            );
            spawn_monitored("window watchdog", true, watch_window(app.handle().clone()));
            spawn_monitored("resume watchdog", true, watch_resume(app.handle().clone()));
            Ok(())
        })
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                let close_to_tray = {
                    let state = window.app_handle().state::<State>();
                    let value = snapshot_lock(&state).settings.close_to_tray;
                    value
                };
                if close_to_tray {
                    api.prevent_close();
                    let handle = window.app_handle().clone();
                    tauri::async_runtime::spawn_blocking(move || {
                        if let Err(error) = persist(&handle.state::<State>()) {
                            eprintln!("MatchRadar persistence on hide: {error}");
                        }
                    });
                    hide_window(window);
                } else {
                    if let Err(error) = persist(&window.app_handle().state::<State>()) {
                        eprintln!("MatchRadar persistence on close: {error}");
                    }
                    window.app_handle().exit(0);
                }
            }
            // The window is tray-only: a minimize from any source (for example
            // Win+Down) hides it instead of leaving it minimized off-screen.
            tauri::WindowEvent::Resized(_) => {
                if window.is_minimized().unwrap_or(false) {
                    hide_window(window);
                }
            }
            tauri::WindowEvent::ScaleFactorChanged {
                scale_factor,
                new_inner_size,
                ..
            } => {
                if let Some(window) = window.app_handle().get_webview_window("main") {
                    let (compact, expanded_size) = {
                        let state = window.app_handle().state::<State>();
                        let snapshot = snapshot_lock(&state);
                        (snapshot.settings.compact, snapshot.expanded_size)
                    };
                    if let Some(target) = dpi_repair_target(
                        new_inner_size.width,
                        new_inner_size.height,
                        *scale_factor,
                        compact,
                        expanded_size,
                    ) {
                        // Ticker mode is deliberately shorter than ExpandedSize's floor,
                        // so repair with the exact logical target instead of resize().
                        if let Err(error) =
                            window.set_size(tauri::LogicalSize::new(target.width, target.height))
                        {
                            eprintln!("MatchRadar DPI size repair: {error}");
                        }
                    }
                    if let Err(error) = ensure_visible(&window) {
                        eprintln!("MatchRadar window recovery: {error}");
                    }
                }
            }
            // Restored focus is a cheap moment to confirm placement.
            tauri::WindowEvent::Focused(true) => {
                if let Some(window) = window.app_handle().get_webview_window("main") {
                    if let Err(error) = ensure_visible(&window) {
                        eprintln!("MatchRadar window recovery: {error}");
                    }
                }
            }
            _ => {}
        });
    #[cfg(debug_assertions)]
    let builder = builder.invoke_handler(tauri::generate_handler![
        get_snapshot,
        check_global_shortcut,
        get_match_details,
        results::get_recent_results,
        standings::get_standings,
        save_settings,
        set_poll_context,
        refresh,
        test_notification,
        get_notification_target,
        acknowledge_notification_target,
        quit_app,
        hide_to_tray,
        net_telemetry::get_network_telemetry,
        send_test_match_notification
    ]);
    #[cfg(not(debug_assertions))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        get_snapshot,
        check_global_shortcut,
        get_match_details,
        results::get_recent_results,
        standings::get_standings,
        save_settings,
        set_poll_context,
        refresh,
        test_notification,
        get_notification_target,
        acknowledge_notification_target,
        quit_app,
        hide_to_tray,
        net_telemetry::get_network_telemetry
    ]);
    builder
        .run(tauri::generate_context!())
        .expect("failed to run MatchRadar");
}

#[cfg(test)]
mod persistence_tests {
    use super::*;

    #[test]
    fn persistence_failure_is_returned_with_path_context() {
        let path = std::env::temp_dir()
            .join(format!(
                "matchradar-missing-parent-{}-{}",
                std::process::id(),
                Utc::now().timestamp_nanos_opt().unwrap()
            ))
            .join("state.json");
        let state = State {
            snapshot: Mutex::new(Snapshot::default()),
            persist_lock: Mutex::new(()),
            path: path.clone(),
            wake: tokio::sync::Notify::new(),
            notification_wake: tokio::sync::Notify::new(),
            force_fixtures: AtomicBool::new(false),
            ticker_active: AtomicBool::new(false),
            open_live_match_id: Mutex::new(None),
            settings_lock: Mutex::new(()),
            refresh_lock: tokio::sync::Mutex::new(()),
            last_persist: Mutex::new(None),
            manual_refresh_at: Mutex::new(None),
            shortcut_generation: AtomicU64::new(0),
            shortcut_available: AtomicBool::new(true),
        };
        let error = persist(&state).unwrap_err();
        assert!(error.contains("Save MatchRadar state"));
        assert!(error.contains(path.to_string_lossy().as_ref()));
    }
    #[test]
    fn poisoned_snapshot_and_settings_locks_recover_instead_of_failing_forever() {
        let state = std::sync::Arc::new(State {
            snapshot: Mutex::new(Snapshot::default()),
            persist_lock: Mutex::new(()),
            path: PathBuf::new(),
            wake: tokio::sync::Notify::new(),
            notification_wake: tokio::sync::Notify::new(),
            force_fixtures: AtomicBool::new(false),
            ticker_active: AtomicBool::new(false),
            open_live_match_id: Mutex::new(None),
            settings_lock: Mutex::new(()),
            refresh_lock: tokio::sync::Mutex::new(()),
            last_persist: Mutex::new(None),
            manual_refresh_at: Mutex::new(None),
            shortcut_generation: AtomicU64::new(0),
            shortcut_available: AtomicBool::new(true),
        });
        // A panic while holding either lock poisons it. Settings saves and
        // recent-results reads both lock these mutexes, so one poisoned lock
        // must recover (as every other lock site does) instead of failing
        // every subsequent save/read for the rest of the session.
        let poisoned_state = state.clone();
        let panicked = std::thread::spawn(move || {
            let _snapshot = snapshot_lock(&poisoned_state);
            let _settings = settings_lock(&poisoned_state);
            panic!("simulated panic while holding state locks");
        })
        .join();
        assert!(panicked.is_err());
        let mut snapshot = snapshot_lock(&state);
        snapshot.settings.opacity = 80;
        assert_eq!(snapshot.settings.opacity, 80);
        drop(snapshot);
        let _settings = settings_lock(&state);
    }
    #[test]
    fn periodic_save_serializes_with_acknowledged_settings_writes() {
        let state = std::sync::Arc::new(State {
            snapshot: Mutex::new(Snapshot::default()),
            persist_lock: Mutex::new(()),
            path: PathBuf::new(),
            wake: tokio::sync::Notify::new(),
            notification_wake: tokio::sync::Notify::new(),
            force_fixtures: AtomicBool::new(false),
            ticker_active: AtomicBool::new(false),
            open_live_match_id: Mutex::new(None),
            settings_lock: Mutex::new(()),
            refresh_lock: tokio::sync::Mutex::new(()),
            last_persist: Mutex::new(None),
            manual_refresh_at: Mutex::new(None),
            shortcut_generation: AtomicU64::new(0),
            shortcut_available: AtomicBool::new(true),
        });
        let disk = std::sync::Arc::new(Mutex::new(0));
        let (started, wait_started) = std::sync::mpsc::channel();
        let competing_state = state.clone();
        let competing_disk = disk.clone();
        let mut writer = None;
        persist_with(&state, |snapshot| {
            assert!(
                state.snapshot.try_lock().is_ok(),
                "disk save must not hold the snapshot lock"
            );
            assert!(
                state.persist_lock.try_lock().is_err(),
                "concurrent disk writes must serialize on persist_lock"
            );
            writer = Some(std::thread::spawn(move || {
                started.send(()).unwrap();
                let mut snapshot = snapshot_lock(&competing_state);
                snapshot.settings.opacity = 80;
                drop(snapshot);
                let _persist = persist_lock(&competing_state);
                *competing_disk.lock().unwrap() = 80;
            }));
            wait_started.recv().unwrap();
            *disk.lock().unwrap() = snapshot.settings.opacity;
            Ok(())
        })
        .unwrap();
        writer.unwrap().join().unwrap();
        assert_eq!(*disk.lock().unwrap(), 80);
    }
    #[test]
    fn first_hide_and_results_persist_do_not_overwrite_concurrent_settings() {
        let dir = std::env::temp_dir().join(format!(
            "matchradar-persist-race-{}-{}",
            std::process::id(),
            Utc::now().timestamp_nanos_opt().unwrap()
        ));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("state.json");
        let state = std::sync::Arc::new(State {
            snapshot: Mutex::new(Snapshot::default()),
            persist_lock: Mutex::new(()),
            path: path.clone(),
            wake: tokio::sync::Notify::new(),
            notification_wake: tokio::sync::Notify::new(),
            force_fixtures: AtomicBool::new(false),
            ticker_active: AtomicBool::new(false),
            open_live_match_id: Mutex::new(None),
            settings_lock: Mutex::new(()),
            refresh_lock: tokio::sync::Mutex::new(()),
            last_persist: Mutex::new(None),
            manual_refresh_at: Mutex::new(None),
            shortcut_generation: AtomicU64::new(0),
            shortcut_available: AtomicBool::new(true),
        });

        assert!(mark_first_hide_shown(&state));
        assert!(!mark_first_hide_shown(&state));
        let settings_guard = persist_lock(&state);
        let (waiting_tx, waiting_rx) = std::sync::mpsc::channel();
        let hide_state = state.clone();
        let hide_persist = std::thread::spawn(move || {
            waiting_tx.send(()).unwrap();
            persist(&hide_state).unwrap();
        });
        waiting_rx.recv().unwrap();
        std::thread::sleep(Duration::from_millis(25));

        let settings_snapshot = {
            let mut snapshot = snapshot_lock(&state);
            snapshot.settings.opacity = 75;
            snapshot.clone()
        };
        persistence::save(&state.path, &settings_snapshot).unwrap();
        mark_persisted(&state);
        drop(settings_guard);

        hide_persist.join().unwrap();
        let loaded = persistence::load(&path).unwrap().snapshot;
        assert!(loaded.settings.hide_hint_shown);
        assert_eq!(loaded.settings.opacity, 75);

        let settings_guard = persist_lock(&state);
        let (results_tx, results_rx) = std::sync::mpsc::channel();
        let results_state = state.clone();
        let confirmed_at = Utc::now();
        let results_writer = std::thread::spawn(move || {
            results_tx.send(()).unwrap();
            results::commit_and_persist_outcomes(
                &results_state,
                vec![(
                    Competition::PremierLeague,
                    provider::FetchOutcome {
                        matches: Some(Vec::new()),
                        error: None,
                    },
                    confirmed_at,
                )],
            );
        });
        results_rx.recv().unwrap();
        std::thread::sleep(Duration::from_millis(25));

        let settings_snapshot = {
            let mut snapshot = snapshot_lock(&state);
            assert!(
                snapshot.recent_updated_at.is_none(),
                "results persistence must wait for persist_lock before mutating and cloning snapshot"
            );
            snapshot.settings.opacity = 85;
            snapshot.clone()
        };
        persistence::save(&state.path, &settings_snapshot).unwrap();
        mark_persisted(&state);
        drop(settings_guard);

        results_writer.join().unwrap();
        let final_loaded = persistence::load(&path).unwrap().snapshot;
        assert!(final_loaded.settings.hide_hint_shown);
        assert!(final_loaded.recent_updated_at.is_some());
        assert_eq!(final_loaded.settings.opacity, 85);

        let _ = fs::remove_dir_all(&dir);
    }
}

#[cfg(test)]
mod detail_cache_tests {
    use super::*;

    fn detail(id: &str, minute: u32) -> details::Details {
        details::Details {
            match_id: id.into(),
            match_state: Some("in".into()),
            league: Competition::PremierLeague,
            venue: None,
            venue_city: None,
            referee: None,
            capacity: None,
            statistics_note: None,
            attendance: None,
            form: Default::default(),
            leaders: Vec::new(),
            season_name: None,
            matchweek: None,
            broadcasts: Vec::new(),
            weather: None,
            predictor: None,
            standings: Vec::new(),
            events: Vec::new(),
            statistics: Vec::new(),
            players: Vec::new(),
            scorers: Vec::new(),
            substitutions: Vec::new(),
            formations: Default::default(),
            coaches: Vec::new(),
            territory: None,
            updated_at: format!("2026-01-01T00:{minute:02}:00Z"),
            error: None,
            stale: false,
        }
    }

    fn snapshot_with_live_ids(ids: &[String]) -> Snapshot {
        let template = demo::mock().remove(0);
        let matches = ids
            .iter()
            .map(|id| {
                let mut m = template.clone();
                m.id = id.clone();
                m
            })
            .collect();
        Snapshot {
            matches,
            ..Snapshot::default()
        }
    }

    #[test]
    fn dead_entries_are_pruned_before_the_cache_cap() {
        let valid_ids: Vec<String> = (1..=14).map(|i| format!("10{i:02}")).collect();
        let new_id = "2000".to_string();
        let live_ids: Vec<String> = valid_ids
            .iter()
            .cloned()
            .chain(std::iter::once(new_id.clone()))
            .collect();
        let mut snapshot = snapshot_with_live_ids(&live_ids);
        for i in 0..10 {
            snapshot
                .detail_cache
                .push(detail(&format!("30{i:02}"), 40 + i));
        }
        for (i, id) in valid_ids.iter().enumerate() {
            snapshot.detail_cache.push(detail(id, 20 + i as u32));
        }
        assert_eq!(snapshot.detail_cache.len(), 24);

        let incoming = detail(&new_id, 50);
        assert_eq!(
            update_detail_cache(&mut snapshot, &incoming, details::Phase::Live),
            DetailPersist::Immediate
        );

        assert_eq!(snapshot.detail_cache.len(), 15);
        assert!(live_ids.iter().all(|id| snapshot
            .detail_cache
            .iter()
            .any(|detail| detail.match_id == *id)));
        assert!(!snapshot
            .detail_cache
            .iter()
            .any(|detail| detail.match_id.starts_with("30")));
    }

    #[test]
    fn unchanged_live_detail_does_not_request_a_disk_write() {
        let id = "1001".to_string();
        let mut snapshot = snapshot_with_live_ids(std::slice::from_ref(&id));
        let cached = detail(&id, 10);
        snapshot.detail_cache.push(cached.clone());
        let mut incoming = cached;
        incoming.updated_at = "2026-01-01T00:11:00Z".into();
        let before = snapshot.detail_cache.clone();

        assert_eq!(
            update_detail_cache(&mut snapshot, &incoming, details::Phase::Live),
            DetailPersist::None
        );
        assert_eq!(snapshot.detail_cache, before);
    }

    #[test]
    fn changed_live_detail_for_a_cached_match_is_periodic() {
        let id = "1001".to_string();
        let mut snapshot = snapshot_with_live_ids(std::slice::from_ref(&id));
        snapshot.detail_cache.push(detail(&id, 10));
        let mut incoming = detail(&id, 11);
        incoming.venue = Some("Changed venue".into());

        assert_eq!(
            update_detail_cache(&mut snapshot, &incoming, details::Phase::Live),
            DetailPersist::Periodic
        );
        assert_eq!(snapshot.detail_cache.len(), 1);
        assert_eq!(
            snapshot.detail_cache[0].venue.as_deref(),
            Some("Changed venue")
        );
        assert_eq!(snapshot.detail_cache[0].updated_at, incoming.updated_at);
    }

    #[test]
    fn first_time_and_final_details_are_immediate() {
        let first_id = "1001".to_string();
        let final_id = "1002".to_string();
        let live_ids = vec![first_id.clone(), final_id.clone()];
        let mut snapshot = snapshot_with_live_ids(&live_ids);

        let first = detail(&first_id, 10);
        assert_eq!(
            update_detail_cache(&mut snapshot, &first, details::Phase::Live),
            DetailPersist::Immediate
        );

        snapshot.detail_cache.push(detail(&final_id, 11));
        let mut final_detail = detail(&final_id, 12);
        final_detail.match_state = Some("post".into());
        final_detail.venue = Some("Final venue".into());
        assert_eq!(
            update_detail_cache(&mut snapshot, &final_detail, details::Phase::Final),
            DetailPersist::Immediate
        );
    }

    #[test]
    fn missing_stale_detail_recovers_a_transiently_failed_first_write() {
        let id = "1001".to_string();
        let mut snapshot = snapshot_with_live_ids(std::slice::from_ref(&id));
        let mut stale = detail(&id, 10);
        stale.stale = true;
        stale.error = Some("offline".into());

        assert_eq!(
            update_detail_cache(&mut snapshot, &stale, details::Phase::Live),
            DetailPersist::Immediate
        );
        assert_eq!(snapshot.detail_cache.len(), 1);
        assert!(snapshot.detail_cache[0].stale);

        assert_eq!(
            update_detail_cache(&mut snapshot, &stale, details::Phase::Live),
            DetailPersist::None
        );
        assert_eq!(snapshot.detail_cache.len(), 1);
    }

    #[test]
    fn stale_detail_outside_the_fixture_window_is_not_cached() {
        let live_id = "1001".to_string();
        let mut snapshot = snapshot_with_live_ids(std::slice::from_ref(&live_id));
        let mut stale = detail("9999", 10);
        stale.stale = true;

        assert_eq!(
            update_detail_cache(&mut snapshot, &stale, details::Phase::Live),
            DetailPersist::None
        );
        assert!(snapshot.detail_cache.is_empty());
    }

    #[test]
    fn clean_detail_heals_a_persisted_stale_entry_immediately() {
        let id = "1001".to_string();
        let mut snapshot = snapshot_with_live_ids(std::slice::from_ref(&id));
        let mut stale = detail(&id, 10);
        stale.stale = true;
        stale.error = Some("offline".into());
        assert_eq!(
            update_detail_cache(&mut snapshot, &stale, details::Phase::Live),
            DetailPersist::Immediate
        );
        assert!(snapshot.detail_cache[0].stale);

        let recovered = detail(&id, 15);
        assert_eq!(
            update_detail_cache(&mut snapshot, &recovered, details::Phase::Live),
            DetailPersist::Immediate
        );
        assert!(!snapshot.detail_cache[0].stale);
        assert!(snapshot.detail_cache[0].error.is_none());
        assert_eq!(snapshot.detail_cache[0].updated_at, recovered.updated_at);
    }

    #[test]
    fn notification_retry_flushes_in_memory_ack_when_queue_is_empty() {
        let now = DateTime::parse_from_rfc3339("2026-10-29T15:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let mut snapshot = Snapshot::default();
        snapshot.sent_notifications.push("1001:score:1:0".into());
        let mut save_failures = 1u32;
        let mut saves = 0usize;

        deliver_notifications_step(
            &mut snapshot,
            &mut save_failures,
            || now,
            |_| panic!("empty queue should not submit"),
            |_| {
                saves += 1;
                Err("disk temporarily locked".into())
            },
            |_| {},
        );
        assert_eq!(saves, 1);
        assert_eq!(save_failures, 2);

        deliver_notifications_step(
            &mut snapshot,
            &mut save_failures,
            || now,
            |_| panic!("empty queue should not submit"),
            |_| {
                saves += 1;
                Ok(())
            },
            |_| {},
        );
        assert_eq!(saves, 2);
        assert_eq!(save_failures, 0);
    }
}

#[cfg(test)]
mod native_tests {
    use super::*;

    #[test]
    fn only_a_sign_in_launch_with_start_hidden_stays_in_the_tray() {
        assert!(starts_in_tray(true, true));
        assert!(!starts_in_tray(true, false));
        assert!(!starts_in_tray(false, true));
        assert!(!starts_in_tray(false, false));
    }

    #[test]
    fn manual_refresh_coalesces_only_successful_recent_cycles() {
        let now = std::time::Instant::now();
        let recent = now - Duration::from_secs(5);
        assert!(manual_refresh_allowed(None, now, false));
        assert!(!manual_refresh_allowed(Some(recent), now, false));
        assert!(manual_refresh_allowed(
            Some(now - Duration::from_secs(15)),
            now,
            false
        ));
        assert!(manual_refresh_allowed(Some(recent), now, true));
    }

    #[test]
    fn log_rotation_replaces_a_previous_windows_backup() {
        let directory = std::env::temp_dir().join(format!(
            "matchradar-log-test-{}-{}",
            std::process::id(),
            Utc::now().timestamp_nanos_opt().unwrap()
        ));
        fs::create_dir_all(&directory).unwrap();
        let path = directory.join("provider.log");
        let rotated = path.with_extension("log.1");
        fs::write(&path, vec![b'x'; 1_000_001]).unwrap();
        fs::write(&rotated, "previous backup").unwrap();
        append_log(&path, "next line");
        assert_eq!(fs::read(&rotated).unwrap().len(), 1_000_001);
        assert!(fs::metadata(&path).unwrap().len() < 100);
        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn shortcut_retry_is_bounded_and_positive() {
        // Guards against accidentally retrying forever or busy-looping.
        assert!(SHORTCUT_RETRY_SECONDS.iter().all(|delay| *delay > 0));
        assert!(SHORTCUT_RETRY_SECONDS.iter().sum::<u64>() <= 30);
    }
}

#[cfg(test)]
mod shortcut_and_poll_tests {
    use super::*;

    #[test]
    fn retry_generation_guard_rejects_stale_generations_and_presets() {
        assert!(shortcut_retry_still_current(
            1,
            1,
            "Ctrl+Shift+M",
            "Ctrl+Shift+M"
        ));
        assert!(shortcut_retry_still_current(3, 3, "Off", "Off"));
        assert!(!shortcut_retry_still_current(
            1,
            2,
            "Ctrl+Shift+M",
            "Ctrl+Shift+M"
        ));
        assert!(!shortcut_retry_still_current(
            1,
            1,
            "Ctrl+Shift+M",
            "Ctrl+Alt+M"
        ));
        assert!(!shortcut_retry_still_current(1, 1, "Ctrl+Alt+M", "Off"));
        // Unknown saved values normalize to the historical default on both sides.
        assert!(shortcut_retry_still_current(1, 1, "bogus", "Ctrl+Shift+M"));
    }

    #[test]
    fn first_hide_hint_names_the_active_shortcut_or_falls_back_to_the_tray() {
        assert_eq!(
            first_hide_hint_body("Ctrl+Shift+M", true),
            "MatchRadar is still running in the system tray. Press Ctrl+Shift+M to bring it back."
        );
        assert_eq!(
            first_hide_hint_body("Ctrl+Alt+M", true),
            "MatchRadar is still running in the system tray. Press Ctrl+Alt+M to bring it back."
        );
        assert_eq!(
            first_hide_hint_body("Alt+Shift+M", true),
            "MatchRadar is still running in the system tray. Press Alt+Shift+M to bring it back."
        );
        assert_eq!(
            first_hide_hint_body("Off", true),
            "MatchRadar is still running in the system tray. Click the tray icon to bring it back."
        );
        assert_eq!(
            first_hide_hint_body("Ctrl+Shift+M", false),
            "MatchRadar is still running in the system tray. Click the tray icon to bring it back."
        );
        assert_eq!(
            first_hide_hint_body("Off", false),
            "MatchRadar is still running in the system tray. Click the tray icon to bring it back."
        );
    }

    #[test]
    fn effective_poll_context_drops_ticker_and_centre_when_hidden() {
        assert_eq!(
            effective_poll_context(true, true, Some("m1".to_owned())),
            (true, Some("m1".to_owned()))
        );
        assert_eq!(
            effective_poll_context(true, false, Some("m1".to_owned())),
            (false, Some("m1".to_owned()))
        );
        assert_eq!(effective_poll_context(true, false, None), (false, None));
        assert_eq!(
            effective_poll_context(false, true, Some("m1".to_owned())),
            (false, None)
        );
        assert_eq!(effective_poll_context(false, true, None), (false, None));
        assert_eq!(effective_poll_context(false, false, None), (false, None));
    }
}
