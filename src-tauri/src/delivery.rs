//! Durable candidates are independent of observation baselines and native submission.
use crate::model::{AlertBaseline, Match, NotificationKind, PendingNotification, Snapshot};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Deserializer};
use std::collections::{HashMap, HashSet};

const MAX_PENDING: usize = 64;
const MAX_ATTEMPTS: u8 = 5;
const UNAVAILABLE_MINUTES: i64 = 2;

fn date(value: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value)
        .ok()
        .map(|d| d.with_timezone(&Utc))
}
fn id(match_id: &str, kind: &NotificationKind) -> String {
    match kind {
        NotificationKind::Reminder => format!("{match_id}:reminder"),
        NotificationKind::Start => format!("{match_id}:start"),
        NotificationKind::Goal { home, away } => format!("{match_id}:score:{home}:{away}"),
        NotificationKind::ScoreCorrection { home, away } => {
            format!("{match_id}:correction:{home}:{away}")
        }
        NotificationKind::HalfTime { .. } => format!("{match_id}:halftime"),
        NotificationKind::FullTime { .. } => format!("{match_id}:fulltime"),
        NotificationKind::RedCard { home, away } => format!("{match_id}:red:{home}:{away}"),
        NotificationKind::RedCardCorrection { home, away } => {
            format!("{match_id}:red-correction:{home}:{away}")
        }
    }
}
fn lifetime(kind: &NotificationKind) -> Duration {
    match kind {
        NotificationKind::Reminder => Duration::minutes(120),
        NotificationKind::Start => Duration::minutes(10),
        NotificationKind::Goal { .. } => Duration::minutes(5),
        NotificationKind::ScoreCorrection { .. } => Duration::minutes(5),
        NotificationKind::HalfTime { .. } => Duration::minutes(15),
        NotificationKind::FullTime { .. } => Duration::minutes(15),
        NotificationKind::RedCard { .. } => Duration::minutes(5),
        NotificationKind::RedCardCorrection { .. } => Duration::minutes(5),
    }
}
fn valid(event: &PendingNotification) -> bool {
    let identifier = |s: &str| !s.is_empty() && s.len() <= 128 && !s.chars().any(char::is_control);
    let (Some(created), Some(expires), Some(next)) = (
        date(&event.created_at),
        date(&event.expires_at),
        date(&event.next_attempt_at),
    ) else {
        return false;
    };
    identifier(&event.match_id)
        && identifier(&event.home_team)
        && identifier(&event.away_team)
        && event.id == id(&event.match_id, &event.kind)
        && !event.body.is_empty()
        && event.body.len() <= 512
        && !event.body.chars().any(char::is_control)
        && expires > created
        && expires - created <= lifetime(&event.kind)
        && next >= created
        && next <= expires
        && event.attempts <= MAX_ATTEMPTS
}

// Invalid individual queue records must not make an otherwise valid legacy state unreadable.
pub fn deserialize_pending<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Vec<PendingNotification>, D::Error> {
    let values = serde_json::Value::deserialize(deserializer)?;
    Ok(values
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|v| serde_json::from_value(v.clone()).ok())
        .filter(valid)
        .take(MAX_PENDING)
        .collect())
}

fn eligible(snapshot: &Snapshot, event: &PendingNotification) -> bool {
    if event.match_id.starts_with("demo-") {
        return false;
    }
    let followed = snapshot.settings.favorites.contains(&event.home_team)
        || snapshot.settings.favorites.contains(&event.away_team);
    if let Some(preference) = snapshot.settings.match_alerts.get(&event.match_id) {
        return match event.kind {
            NotificationKind::FullTime { .. } => snapshot.settings.full_time && preference.enabled,
            NotificationKind::RedCard { .. } | NotificationKind::RedCardCorrection { .. } => {
                snapshot.settings.red_cards && preference.enabled
            }
            _ => preference.enabled,
        };
    }
    followed
        && match event.kind {
            NotificationKind::Reminder => snapshot.settings.reminders,
            NotificationKind::Start => snapshot.settings.starts,
            NotificationKind::Goal { .. } | NotificationKind::ScoreCorrection { .. } => {
                snapshot.settings.goals
            }
            NotificationKind::HalfTime { .. } => snapshot.settings.half_time,
            NotificationKind::FullTime { .. } => snapshot.settings.full_time,
            NotificationKind::RedCard { .. } | NotificationKind::RedCardCorrection { .. } => {
                snapshot.settings.red_cards
            }
        }
}
fn still_relevant(
    snapshot: &Snapshot,
    event: &PendingNotification,
    m: &Match,
    now: DateTime<Utc>,
) -> bool {
    if matches!(m.status.as_str(), "cancelled" | "postponed") {
        return false;
    }
    match event.kind {
        NotificationKind::Reminder => {
            m.status == "scheduled"
                && m.detail != "Delayed"
                && date(&m.kickoff).is_some_and(|k| {
                    k > now
                        && k - now
                            <= Duration::minutes(snapshot.settings.reminder_minutes.min(120) as i64)
                })
        }
        // Only planner-confirmed baselines can cancel a score. Monthly final-score data
        // is not necessarily daily-confirmed, even when score_stale is false (F03).
        NotificationKind::Goal { home, away } => snapshot
            .alert_baselines
            .get(&event.match_id)
            .is_none_or(|baseline| {
                baseline.home.is_some_and(|score| score >= home)
                    && baseline.away.is_some_and(|score| score >= away)
            }),
        NotificationKind::Start if !m.score_stale => m.status != "scheduled",
        // An overturned dismissal lowers the baseline counts when the planner
        // re-arms, so the undelivered alert for the higher count is obsolete.
        NotificationKind::RedCard { home, away } => snapshot
            .alert_baselines
            .get(&event.match_id)
            .is_none_or(|baseline| {
                baseline.red_cards_home >= home && baseline.red_cards_away >= away
            }),
        // A correction is only relevant while the confirmed score still equals
        // the corrected one; a newer goal moves the baseline past it.
        NotificationKind::ScoreCorrection { home, away } => snapshot
            .alert_baselines
            .get(&event.match_id)
            .is_none_or(|baseline| baseline.home == Some(home) && baseline.away == Some(away)),
        NotificationKind::RedCardCorrection { home, away } => snapshot
            .alert_baselines
            .get(&event.match_id)
            .is_none_or(|baseline| {
                baseline.red_cards_home == home && baseline.red_cards_away == away
            }),
        // A queued final whistle is never revoked: the planner only queues it on a
        // confirmed transition into full-time and advances the baseline with it, so a
        // provider flicker would otherwise lose the result permanently.
        _ => true,
    }
}

/// Returns how many state mutations the pass made, so callers can skip
/// persisting a snapshot nothing changed in.
pub fn cleanup(snapshot: &mut Snapshot, now: DateTime<Utc>) -> usize {
    let mut seen = HashSet::new();
    let mut dropped_reminders = Vec::new();
    let mut changed = 0usize;
    let pending_before = snapshot.pending_notifications.len();
    snapshot.pending_notifications = std::mem::take(&mut snapshot.pending_notifications)
        .into_iter()
        .filter(|event| {
            let keep = valid(event)
                // A backward clock step must not drop an already-queued alert:
                // its baseline advanced when it was planned, so the drop is
                // unrecoverable. Only a creation date beyond any plausible
                // step marks the record as corrupt.
                && date(&event.created_at).is_some_and(|t| t <= now + Duration::days(1))
                && date(&event.expires_at).is_some_and(|t| t > now)
                && !snapshot.sent_notifications.contains(&event.id)
                && eligible(snapshot, event)
                && snapshot
                    .matches
                    .iter()
                    .find(|m| m.id == event.match_id)
                    .is_none_or(|m| still_relevant(snapshot, event, m, now))
                && seen.insert(event.id.clone());
            if !keep && matches!(event.kind, NotificationKind::Reminder) {
                dropped_reminders.push(event.match_id.clone());
            }
            keep
        })
        .take(MAX_PENDING)
        .collect();
    changed += pending_before - snapshot.pending_notifications.len();
    // A reminder that never reached the OS must not leave its kickoff marked as
    // reminded. Clearing the marker lets a later mute/unmute, reminder-time change
    // or reschedule plan the reminder again; the sent list still suppresses an
    // already-delivered reminder.
    for match_id in dropped_reminders {
        if let Some(baseline) = snapshot.alert_baselines.get_mut(&match_id) {
            if baseline.reminder_kickoff.take().is_some() {
                changed += 1;
            }
        }
    }
    // Corrupt/far-future cooldowns must not disable alerts indefinitely after a clock change.
    if !snapshot
        .notification_retry_after
        .as_deref()
        .and_then(date)
        .is_some_and(|t| t > now && t - now <= Duration::minutes(UNAVAILABLE_MINUTES))
    {
        changed += usize::from(snapshot.notification_retry_after.is_some());
        snapshot.notification_retry_after = None;
    }
    changed
}

fn build_event(
    observed: &Snapshot,
    event_id: &str,
    body: &str,
    now: DateTime<Utc>,
) -> Option<PendingNotification> {
    observed.matches.iter().find_map(|m| {
        let cards = m
            .red_cards
            .unwrap_or(crate::model::RedCards { home: 0, away: 0 });
        let kind = [
            NotificationKind::Reminder,
            NotificationKind::Start,
            NotificationKind::Goal {
                home: m.home_score.unwrap_or(0),
                away: m.away_score.unwrap_or(0),
            },
            NotificationKind::ScoreCorrection {
                home: m.home_score.unwrap_or(0),
                away: m.away_score.unwrap_or(0),
            },
            NotificationKind::HalfTime {
                home: m.home_score.unwrap_or(0),
                away: m.away_score.unwrap_or(0),
            },
            NotificationKind::FullTime {
                home: m.home_score.unwrap_or(0),
                away: m.away_score.unwrap_or(0),
            },
            NotificationKind::RedCard {
                home: cards.home,
                away: cards.away,
            },
            NotificationKind::RedCardCorrection {
                home: cards.home,
                away: cards.away,
            },
        ]
        .into_iter()
        .find(|kind| id(&m.id, kind) == event_id)?;
        let expiry = match kind {
            NotificationKind::Reminder => date(&m.kickoff)?.min(now + lifetime(&kind)),
            _ => now + lifetime(&kind),
        };
        Some(PendingNotification {
            id: event_id.to_owned(),
            match_id: m.id.clone(),
            home_team: m.home.id.clone(),
            away_team: m.away.id.clone(),
            body: body.to_owned(),
            kind,
            created_at: now.to_rfc3339(),
            expires_at: expiry.to_rfc3339(),
            next_attempt_at: now.to_rfc3339(),
            attempts: 0,
        })
    })
}

fn queue_candidates(
    snapshot: &mut Snapshot,
    observed: &Snapshot,
    candidates: Vec<(String, String)>,
    now: DateTime<Utc>,
) -> (usize, HashSet<String>) {
    let mut overflow = 0;
    let mut overflowed = HashSet::new();
    // Followed-club candidates claim bounded queue slots before
    // subscribed-only matches when many goals land in one refresh; stable
    // match ID breaks ties and the stable sort keeps per-match order.
    let mut candidates = candidates;
    let priority = |event_id: &str| -> (u8, String) {
        match observed.matches.iter().find(|m| {
            event_id.len() > m.id.len()
                && event_id.starts_with(&m.id)
                && event_id.as_bytes()[m.id.len()] == b':'
        }) {
            Some(m) => {
                let followed = observed.settings.favorites.contains(&m.home.id)
                    || observed.settings.favorites.contains(&m.away.id);
                (
                    if followed {
                        0
                    } else if observed
                        .settings
                        .match_alerts
                        .get(&m.id)
                        .is_some_and(|p| p.enabled)
                    {
                        1
                    } else {
                        2
                    },
                    m.id.clone(),
                )
            }
            None => (2, event_id.to_owned()),
        }
    };
    candidates.sort_by_key(|a| priority(&a.0));
    for (event_id, body) in candidates {
        if snapshot
            .pending_notifications
            .iter()
            .any(|e| e.id == event_id)
        {
            continue;
        }
        let Some(event) = build_event(observed, &event_id, &body, now).filter(valid) else {
            continue;
        };
        // A newer confirmed scoreline or dismissal count makes an older
        // undelivered event of the same kind obsolete. Delivering both after
        // a pause would replay stale scores for the same match.
        let supersedes = matches!(
            event.kind,
            NotificationKind::Goal { .. }
                | NotificationKind::ScoreCorrection { .. }
                | NotificationKind::RedCard { .. }
                | NotificationKind::RedCardCorrection { .. }
        );
        let replaced = if supersedes {
            snapshot
                .pending_notifications
                .iter()
                .filter(|pending| {
                    pending.match_id == event.match_id
                        && std::mem::discriminant(&pending.kind)
                            == std::mem::discriminant(&event.kind)
                })
                .count()
        } else {
            0
        };
        if snapshot.pending_notifications.len() - replaced < MAX_PENDING {
            if replaced > 0 {
                snapshot.pending_notifications.retain(|pending| {
                    !(pending.match_id == event.match_id
                        && std::mem::discriminant(&pending.kind)
                            == std::mem::discriminant(&event.kind))
                });
            }
            snapshot.pending_notifications.push(event);
        } else {
            overflow += 1;
            overflowed.insert(event.match_id.clone());
        }
    }
    (overflow, overflowed)
}

fn restore_overflowed_state(
    snapshot: &mut Snapshot,
    pre_baselines: &HashMap<String, AlertBaseline>,
    pre_sent: &[String],
    overflowed: &HashSet<String>,
) {
    for match_id in overflowed {
        if let Some(baseline) = pre_baselines.get(match_id) {
            snapshot
                .alert_baselines
                .insert(match_id.clone(), baseline.clone());
        } else {
            snapshot.alert_baselines.remove(match_id);
        }
    }
    let overflowed_id = |id: &str| {
        overflowed.iter().any(|match_id| {
            id.len() > match_id.len()
                && id.starts_with(match_id)
                && id.as_bytes()[match_id.len()] == b':'
        })
    };
    let post_sent = snapshot.sent_notifications.clone();
    let mut restored = pre_sent.to_vec();
    for id in pre_sent {
        if !overflowed_id(id) && !post_sent.contains(id) {
            if let Some(position) = restored.iter().position(|candidate| candidate == id) {
                restored.remove(position);
            }
        }
    }
    for id in post_sent
        .iter()
        .filter(|id| !pre_sent.contains(id) && !overflowed_id(id))
    {
        restored.push(id.clone());
    }
    snapshot.sent_notifications = restored;
}

fn reconcile_whistles(pending: &mut Vec<PendingNotification>, observed: &[Match]) {
    pending.retain_mut(|event| {
        let phase = match event.kind {
            NotificationKind::HalfTime { .. } => "halftime",
            NotificationKind::FullTime { .. } => "fulltime",
            _ => return true,
        };
        let Some(m) = observed
            .iter()
            .find(|m| m.id == event.match_id && !m.score_stale)
        else {
            return true;
        };
        if m.detail == crate::provider::FORFEIT_DETAIL {
            return false;
        }
        if m.status != phase {
            return phase != "halftime" || !matches!(m.status.as_str(), "live" | "fulltime");
        }
        if let (Some(home), Some(away)) = (m.home_score, m.away_score) {
            event.kind = if phase == "halftime" {
                NotificationKind::HalfTime { home, away }
            } else {
                NotificationKind::FullTime { home, away }
            };
            event.body = crate::alerts::whistle_body(m, home, away);
        }
        true
    });
}

/// Called only with newly confirmed observations; retries never re-run the planner.
pub fn enqueue(snapshot: &mut Snapshot, score_ids: &[String], now: DateTime<Utc>) -> usize {
    crate::alerts::cleanup(snapshot, now);
    cleanup(snapshot, now);
    let mut observed = crate::refresh::notification_view(snapshot, score_ids);
    reconcile_whistles(&mut snapshot.pending_notifications, &observed.matches);
    let candidates = crate::alerts::plan(&mut observed, now);
    std::mem::swap(&mut snapshot.alert_baselines, &mut observed.alert_baselines);
    std::mem::swap(
        &mut snapshot.sent_notifications,
        &mut observed.sent_notifications,
    );
    let (overflow, overflowed) = queue_candidates(snapshot, &observed, candidates, now);
    if !overflowed.is_empty() {
        restore_overflowed_state(
            snapshot,
            &observed.alert_baselines,
            &observed.sent_notifications,
            &overflowed,
        );
    }
    cleanup(snapshot, now);
    overflow
}

pub enum SubmissionError {
    Temporary(String),
    Unavailable(String),
}

/// Earliest retry/expiry deadline. Exhausted events remain as suppression records until expiry.
pub fn next_due(snapshot: &Snapshot, now: DateTime<Utc>) -> Option<std::time::Duration> {
    if snapshot.revalidate_pending {
        return snapshot
            .pending_notifications
            .iter()
            .filter_map(|event| date(&event.expires_at))
            .min()
            .map(|expiry| (expiry - now).to_std().unwrap_or_default());
    }
    let blocked = snapshot.notification_retry_after.as_deref().and_then(date);
    snapshot
        .pending_notifications
        .iter()
        .filter_map(|event| {
            let expiry = date(&event.expires_at)?;
            let due = if event.attempts >= MAX_ATTEMPTS {
                expiry
            } else {
                date(&event.next_attempt_at)?
                    .max(blocked.unwrap_or(now))
                    .min(expiry)
            };
            Some((due - now).to_std().unwrap_or_default())
        })
        .chain(
            snapshot
                .matches
                .iter()
                .filter_map(|m| crate::scheduling::reminder_delay(snapshot, m, now)),
        )
        .min()
}

/// Caller serializes with snapshot writes. Persist before each submission and after acknowledgment.
/// A failed acknowledgment save keeps the in-memory sent ID; caller retries persistence, not show().
pub fn submit_due(
    snapshot: &mut Snapshot,
    mut clock: impl FnMut() -> DateTime<Utc>,
    mut submit: impl FnMut(&PendingNotification) -> Result<(), SubmissionError>,
    mut save: impl FnMut(&Snapshot) -> Result<(), String>,
    mut log: impl FnMut(&str),
) -> Result<(), String> {
    let now = clock();
    let removed = cleanup(snapshot, now);
    if snapshot.pending_notifications.is_empty() {
        snapshot.revalidate_pending = false;
    }
    let waiting_retry = snapshot
        .notification_retry_after
        .as_deref()
        .and_then(date)
        .is_some_and(|t| t > now);
    let due: Vec<String> = snapshot
        .pending_notifications
        .iter()
        .filter(|event| {
            event.attempts < MAX_ATTEMPTS && date(&event.next_attempt_at).is_some_and(|t| t <= now)
        })
        .map(|event| event.id.clone())
        .collect();
    // A wake with nothing cleaned up, nothing to plan, and nothing submittable
    // must not cost the double fsync `save` performs; poll wakes arrive every
    // minute while a backed-off event sits in the queue.
    if removed == 0 && !snapshot.revalidate_pending && (due.is_empty() || waiting_retry) {
        return Ok(());
    }
    if removed > 0 || snapshot.revalidate_pending {
        save(snapshot)?;
    }
    if snapshot.revalidate_pending || waiting_retry {
        return Ok(());
    }
    for id in due {
        let Some(index) = snapshot
            .pending_notifications
            .iter()
            .position(|e| e.id == id)
        else {
            continue;
        };
        let mut staged = snapshot.clone();
        let event = &mut staged.pending_notifications[index];
        event.attempts += 1;
        let delay = Duration::seconds(30 * 2i64.pow(u32::from(event.attempts - 1)));
        let expires = date(&event.expires_at).unwrap_or_else(|| clock() + Duration::minutes(5));
        event.next_attempt_at = (clock() + delay).min(expires).to_rfc3339();
        // No native call if the durable attempt/candidate cannot be saved.
        save(&staged)?;
        *snapshot = staged;
        // Disk/native work can stall: recheck age immediately before handing off.
        let submit_at = clock();
        if date(&snapshot.pending_notifications[index].expires_at).is_none_or(|t| t <= submit_at) {
            snapshot.pending_notifications.remove(index);
            save(snapshot)?;
            continue;
        }
        let event = &mut snapshot.pending_notifications[index];
        if matches!(event.kind, NotificationKind::Reminder) {
            if let Some(m) = snapshot.matches.iter().find(|m| m.id == event.match_id) {
                if let Some(kickoff) = date(&m.kickoff) {
                    event.body = crate::alerts::reminder_body(m, kickoff, submit_at);
                }
            }
        }
        let mut acknowledge = false;
        match submit(event) {
            Ok(()) => {
                snapshot.sent_notifications.push(id);
                snapshot.pending_notifications.remove(index);
                if snapshot.sent_notifications.len() > 1000 {
                    snapshot
                        .sent_notifications
                        .drain(..snapshot.sent_notifications.len() - 1000);
                }
                acknowledge = true;
            }
            Err(error) => {
                let (reason, unavailable) = match error {
                    SubmissionError::Temporary(reason) => (reason, false),
                    SubmissionError::Unavailable(reason) => (reason, true),
                };
                let reason: String = reason
                    .chars()
                    .filter(|c| !c.is_control())
                    .take(512)
                    .collect();
                let event = &mut snapshot.pending_notifications[index];
                let expires =
                    date(&event.expires_at).unwrap_or_else(|| clock() + Duration::minutes(5));
                event.next_attempt_at = (clock() + delay).min(expires).to_rfc3339();
                log(&format!(
                    "Notification {} attempt {}: {}{}",
                    event.id,
                    event.attempts,
                    reason,
                    if unavailable {
                        "; submissions paused briefly"
                    } else if event.attempts >= MAX_ATTEMPTS {
                        "; retry limit reached"
                    } else {
                        "; retry scheduled"
                    }
                ));
                if unavailable {
                    snapshot.notification_retry_after =
                        Some((clock() + Duration::minutes(UNAVAILABLE_MINUTES)).to_rfc3339());
                    save(snapshot)?;
                    break;
                }
            }
        }
        if acknowledge {
            save(snapshot)?;
        }
    }
    Ok(())
}

// Kickoff times are already durable, so a reminder must not wait for the provider:
// a poll cycle that failed both fixtures and scores still has everything a reminder
// needs. Score events stay out of this path because only a newly confirmed response
// may advance their baselines.
pub(crate) fn queue_cached_reminders(snapshot: &mut Snapshot, now: DateTime<Utc>) {
    let due = |m: &Match| {
        crate::scheduling::reminder_delay(snapshot, m, now).is_some_and(|delay| delay.is_zero())
    };
    if !snapshot.matches.iter().any(due) {
        return;
    }
    let mut observed = crate::refresh::alert_view(snapshot, due);
    let pre_baselines = snapshot.alert_baselines.clone();
    let pre_sent = snapshot.sent_notifications.clone();
    let candidates: Vec<_> = crate::alerts::plan(&mut observed, now)
        .into_iter()
        .filter(|(event_id, _)| event_id.ends_with(":reminder"))
        .collect();
    for (id, planned) in &observed.alert_baselines {
        if planned.reminder_kickoff.is_none() {
            continue;
        }
        if let Some(existing) = snapshot.alert_baselines.get_mut(id) {
            existing.reminder_kickoff = planned.reminder_kickoff.clone();
        } else {
            let mut baseline = planned.clone();
            baseline.priming = true;
            snapshot.alert_baselines.insert(id.clone(), baseline);
        }
    }
    snapshot.sent_notifications = observed.sent_notifications.clone();
    if candidates.is_empty() {
        return;
    }
    cleanup(snapshot, now);
    let (_, overflowed) = queue_candidates(snapshot, &observed, candidates, now);
    if !overflowed.is_empty() {
        restore_overflowed_state(snapshot, &pre_baselines, &pre_sent, &overflowed);
    }
    cleanup(snapshot, now);
}

// Re-stamp seen_at only while the score behind the baseline is still fresh:
// the match must not be stale, its last confirmed score (score_updated_at)
// must be inside the 5-minute goal window, and the baseline itself must be
// inside the outer 10-minute window. Matches with no per-match confirmation
// time (scheduled fixtures, legacy state) fall back to that outer window;
// refresh marks active matches stale on failed cycles, so the stale gate
// still stops warming through an outage. A genuinely old observation stays
// cold and its first confirmed score is not replayed.
fn keep_baselines_warm(snapshot: &mut Snapshot, score_ids: &[String], now: DateTime<Utc>) {
    let seen_at = now.to_rfc3339();
    if snapshot.alert_baselines.is_empty() {
        return;
    }
    let confirmed: HashMap<_, _> = snapshot
        .matches
        .iter()
        .map(|m| (&m.id, (m.score_stale, &m.score_updated_at)))
        .collect();
    for (id, baseline) in snapshot.alert_baselines.iter_mut() {
        let Some((stale, score_updated_at)) = confirmed.get(id) else {
            continue;
        };
        if *stale || score_ids.contains(id) {
            continue;
        }
        let seen_recent = date(&baseline.seen_at)
            .is_some_and(|seen| now >= seen && now - seen <= Duration::minutes(10));
        if !seen_recent {
            continue;
        }
        let anchor_fresh = match score_updated_at.as_deref().and_then(date) {
            Some(confirmed_at) => now >= confirmed_at && now - confirmed_at <= Duration::minutes(5),
            None => true,
        };
        if anchor_fresh {
            baseline.seen_at = seen_at.clone();
        }
    }
}

// Called after every poll cycle, even a failed one. Cached reminders are planned
// first; then migrated pending alerts stay held until their matches are freshly
// confirmed. Tracked baselines are re-warmed only inside the freshness windows
// above, so a short retry does not lose a mid-outage event while an outage
// longer than the goal window genuinely expires instead of replaying it.
pub fn revalidate(snapshot: &mut Snapshot, score_ids: &[String], now: DateTime<Utc>) {
    queue_cached_reminders(snapshot, now);
    keep_baselines_warm(snapshot, score_ids, now);
    if !snapshot.revalidate_pending {
        return;
    }
    cleanup(snapshot, now);
    if snapshot
        .pending_notifications
        .iter()
        .all(|event| score_ids.contains(&event.match_id))
    {
        snapshot.revalidate_pending = false;
    }
}

#[cfg(test)]
#[path = "delivery_tests.rs"]
mod tests;

#[cfg(test)]
mod wave2_tests {
    use super::*;
    use crate::model::{MatchAlert, NotificationKind, RedCards};

    fn now() -> DateTime<Utc> {
        date("2026-10-28T12:00:00Z").unwrap()
    }

    fn subscribed_live() -> Snapshot {
        let mut s = Snapshot::default();
        let mut m = crate::demo::mock().remove(0);
        m.id = "match-1".into();
        m.status = "live".into();
        m.kickoff = now().to_rfc3339();
        m.home_score = Some(0);
        m.away_score = Some(0);
        m.score_stale = false;
        m.score_updated_at = None;
        s.matches = vec![m];
        s.settings.favorites.clear();
        s.settings.goals = true;
        s.settings.half_time = false;
        s.settings.full_time = false;
        s.settings.red_cards = true;
        s.settings.starts = false;
        s.settings.reminders = false;
        s.settings.match_alerts.insert(
            "match-1".into(),
            MatchAlert {
                enabled: true,
                expires_at: (now() + Duration::days(1)).to_rfc3339(),
            },
        );
        s
    }

    fn run_ok(s: &mut Snapshot, at: DateTime<Utc>) -> Vec<String> {
        let mut calls = Vec::new();
        submit_due(
            s,
            || at,
            |event| {
                calls.push(event.id.clone());
                Ok(())
            },
            |_| Ok(()),
            |_| {},
        )
        .unwrap();
        calls
    }

    #[test]
    fn keep_baselines_warm_short_retry_still_delivers_the_goal() {
        let start = now() - Duration::minutes(1);
        let mut s = subscribed_live();
        enqueue(&mut s, &["match-1".into()], start);
        s.matches[0].score_updated_at = Some(start.to_rfc3339());
        revalidate(&mut s, &[], start + Duration::minutes(2));
        assert_eq!(
            s.alert_baselines["match-1"].seen_at,
            (start + Duration::minutes(2)).to_rfc3339()
        );
        s.matches[0].home_score = Some(1);
        enqueue(&mut s, &["match-1".into()], start + Duration::minutes(3));
        assert_eq!(s.pending_notifications.len(), 1);
        assert_eq!(s.pending_notifications[0].id, "match-1:score:1:0");
    }

    #[test]
    fn keep_baselines_warm_stops_once_confirmation_is_older_than_five_minutes() {
        let start = now() - Duration::minutes(10);
        let mut s = subscribed_live();
        enqueue(&mut s, &["match-1".into()], start);
        s.matches[0].score_updated_at = Some(start.to_rfc3339());
        for minute in 1..=10 {
            revalidate(&mut s, &[], start + Duration::minutes(minute));
        }
        assert_eq!(
            s.alert_baselines["match-1"].seen_at,
            (start + Duration::minutes(5)).to_rfc3339()
        );
        s.matches[0].home_score = Some(1);
        enqueue(&mut s, &["match-1".into()], start + Duration::minutes(11));
        assert!(s.pending_notifications.is_empty());
    }

    #[test]
    fn keep_baselines_warm_never_restamps_a_stale_match() {
        let start = now() - Duration::minutes(1);
        let mut s = subscribed_live();
        enqueue(&mut s, &["match-1".into()], start);
        let seen_at = s.alert_baselines["match-1"].seen_at.clone();
        s.matches[0].score_stale = true;
        s.matches[0].score_updated_at = Some(now().to_rfc3339());
        keep_baselines_warm(&mut s, &[], now());
        assert_eq!(s.alert_baselines["match-1"].seen_at, seen_at);
    }

    #[test]
    fn delivered_red_card_overturn_queues_and_delivers_a_correction() {
        let mut s = subscribed_live();
        s.matches[0].red_cards = Some(RedCards { home: 0, away: 0 });
        enqueue(&mut s, &["match-1".into()], now() - Duration::minutes(1));

        s.matches[0].red_cards = Some(RedCards { home: 1, away: 0 });
        enqueue(&mut s, &["match-1".into()], now());
        assert_eq!(run_ok(&mut s, now()), ["match-1:red:1:0"]);

        s.matches[0].red_cards = Some(RedCards { home: 0, away: 0 });
        enqueue(&mut s, &["match-1".into()], now() + Duration::minutes(1));
        assert_eq!(s.pending_notifications.len(), 1);
        assert_eq!(s.pending_notifications[0].id, "match-1:red-correction:0:0");
        assert_eq!(
            s.pending_notifications[0].kind,
            NotificationKind::RedCardCorrection { home: 0, away: 0 }
        );
        assert!(s.pending_notifications[0]
            .body
            .starts_with("Red card overturned"));
        assert_eq!(
            run_ok(&mut s, now() + Duration::minutes(1)),
            ["match-1:red-correction:0:0"]
        );

        s.matches[0].red_cards = Some(RedCards { home: 1, away: 0 });
        enqueue(&mut s, &["match-1".into()], now() + Duration::minutes(2));
        assert_eq!(
            s.pending_notifications
                .iter()
                .map(|event| event.id.as_str())
                .collect::<Vec<_>>(),
            ["match-1:red:1:0"]
        );
    }

    #[test]
    fn undelivered_red_correction_is_superseded_by_a_new_dismissal() {
        let mut s = subscribed_live();
        s.matches[0].red_cards = Some(RedCards { home: 0, away: 0 });
        enqueue(&mut s, &["match-1".into()], now() - Duration::minutes(1));
        s.matches[0].red_cards = Some(RedCards { home: 1, away: 0 });
        enqueue(&mut s, &["match-1".into()], now());
        assert_eq!(run_ok(&mut s, now()), ["match-1:red:1:0"]);

        s.matches[0].red_cards = Some(RedCards { home: 0, away: 0 });
        enqueue(&mut s, &["match-1".into()], now() + Duration::minutes(1));
        assert_eq!(s.pending_notifications[0].id, "match-1:red-correction:0:0");

        s.matches[0].red_cards = Some(RedCards { home: 1, away: 0 });
        enqueue(&mut s, &["match-1".into()], now() + Duration::minutes(2));
        assert_eq!(
            s.pending_notifications
                .iter()
                .map(|event| event.id.as_str())
                .collect::<Vec<_>>(),
            ["match-1:red:1:0"]
        );
    }

    #[test]
    fn same_count_identity_swap_requeues_the_red_card_through_delivery() {
        let signatures = |home: &[&str]| crate::model::RedCardSignatures {
            home: Some(home.iter().map(|token| (*token).to_owned()).collect()),
            away: Some(vec![]),
        };
        let mut s = subscribed_live();
        s.matches[0].red_cards = Some(RedCards { home: 0, away: 0 });
        s.matches[0].red_card_signatures = Some(signatures(&[]));
        enqueue(&mut s, &["match-1".into()], now() - Duration::minutes(1));

        s.matches[0].red_cards = Some(RedCards { home: 1, away: 0 });
        s.matches[0].red_card_signatures = Some(signatures(&["a111@2400"]));
        enqueue(&mut s, &["match-1".into()], now());
        assert_eq!(run_ok(&mut s, now()), ["match-1:red:1:0"]);

        enqueue(&mut s, &["match-1".into()], now() + Duration::seconds(30));
        assert!(s.pending_notifications.is_empty());

        s.matches[0].red_card_signatures = Some(signatures(&["a222@3300"]));
        enqueue(&mut s, &["match-1".into()], now() + Duration::minutes(1));
        assert_eq!(
            s.pending_notifications
                .iter()
                .map(|event| event.id.as_str())
                .collect::<Vec<_>>(),
            ["match-1:red:1:0"]
        );
        assert_eq!(
            run_ok(&mut s, now() + Duration::minutes(1)),
            ["match-1:red:1:0"]
        );
    }
}
