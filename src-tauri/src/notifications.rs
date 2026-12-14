use crate::{delivery::SubmissionError, notification_navigation::Navigation, show_main_window};
use tauri::{AppHandle, Emitter, Manager};
#[cfg(not(windows))]
use tauri_plugin_notification::NotificationExt;
#[cfg(windows)]
use tauri_winrt_notification::{Sound, Toast};
#[cfg(windows)]
use windows::UI::Notifications::{NotificationSetting, ToastNotificationManager};

pub fn activate(app: &AppHandle, match_id: Option<&str>) {
    app.state::<Navigation>().activate(match_id);
    let _ = app.emit("notification-opened", ());
    let handle = app.clone();
    if let Err(error) = app.run_on_main_thread(move || {
        if let Some(window) = handle.get_webview_window("main") {
            show_main_window(&window);
        }
    }) {
        eprintln!("MatchRadar notification window activation: {error}");
    }
}

#[cfg(windows)]
pub fn show(
    app: &AppHandle,
    title: &str,
    body: &str,
    match_id: Option<&str>,
    sound: bool,
) -> Result<(), SubmissionError> {
    let exe = tauri::utils::platform::current_exe()
        .map_err(|error| SubmissionError::Temporary(error.to_string()))?;
    let unpackaged = exe
        .parent()
        .is_some_and(|dir| dir.ends_with("target/debug") || dir.ends_with("target/release"));
    let app_id = if unpackaged {
        Toast::POWERSHELL_APP_ID
    } else {
        &app.config().identifier
    };
    let setting = ToastNotificationManager::CreateToastNotifierWithId(&app_id.into())
        .and_then(|notifier| notifier.Setting())
        .map_err(|error| SubmissionError::Temporary(error.to_string()))?;
    if setting != NotificationSetting::Enabled {
        return Err(SubmissionError::Unavailable(format!(
            "Windows notifications disabled ({})",
            setting.0
        )));
    }
    let handle = app.clone();
    let target = match_id.map(str::to_owned);
    Toast::new(app_id)
        .title(title)
        .text1(body)
        .sound(sound.then_some(Sound::Default))
        .on_activated(move |_| {
            activate(&handle, target.as_deref());
            Ok(())
        })
        .show()
        .map_err(|error| SubmissionError::Temporary(error.to_string()))
}

#[cfg(not(windows))]
pub fn show(
    app: &AppHandle,
    title: &str,
    body: &str,
    match_id: Option<&str>,
    sound: bool,
) -> Result<(), SubmissionError> {
    let mut builder = app.notification().builder().title(title).body(body);
    if let Some(id) = match_id {
        builder = builder.extra("matchId", id);
    }
    if sound {
        builder = builder.sound("Default");
    }
    builder.show().map_err(|error| match &error {
        tauri_plugin_notification::Error::Io(e)
            if e.kind() == std::io::ErrorKind::PermissionDenied =>
        {
            SubmissionError::Unavailable(error.to_string())
        }
        _ => SubmissionError::Temporary(error.to_string()),
    })
}
