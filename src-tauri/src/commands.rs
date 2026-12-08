use crate::adb;
use crate::binaries::resolve_binaries;
use crate::config::save_config_to_disk;
use crate::scrcpy;
use crate::{perform_clean_quit, AppState};
use adb_screen_core::{
    build_scrcpy_command_args, strip_verbatim_prefix, ActionResult, AppConfig, AppInfo, CameraList,
    DeviceApp, DeviceInfo, DisplayList, EncoderList, LatencySnapshot, ScrcpyOptions, SessionInfo,
    SessionMetricsEvent, StartSessionRequest, APP_VERSION, SCRCPY_VERSION,
};
use std::fs;
use std::path::Path;
use std::process::Command;
use tauri::{AppHandle, State};

#[tauri::command]
pub fn get_app_info(app: AppHandle, state: State<'_, AppState>) -> Result<AppInfo, String> {
    let bins = resolve_binaries(&app);
    Ok(AppInfo {
        app_version: APP_VERSION.to_string(),
        scrcpy_version: SCRCPY_VERSION.to_string(),
        is_portable: state.storage_paths.is_portable,
        config_path: state.storage_paths.config_path.to_string_lossy().to_string(),
        scrcpy_dir: bins.scrcpy_dir.to_string_lossy().to_string(),
        default_record_dir: state
            .storage_paths
            .default_record_dir
            .to_string_lossy()
            .to_string(),
        default_screenshot_dir: state
            .storage_paths
            .default_screenshot_dir
            .to_string_lossy()
            .to_string(),
        scrcpy_available: bins.scrcpy_available,
        adb_available: bins.adb_available,
    })
}

#[tauri::command]
pub fn load_config(state: State<'_, AppState>) -> Result<AppConfig, String> {
    let cfg = state
        .config
        .lock()
        .map_err(|_| "Config state lock poisoned".to_string())?;
    Ok(cfg.clone())
}

#[tauri::command]
pub fn save_config(
    app: AppHandle,
    state: State<'_, AppState>,
    config: AppConfig,
) -> Result<(), String> {
    let default_rec = state
        .storage_paths
        .default_record_dir
        .to_string_lossy()
        .to_string();
    let default_shot = state
        .storage_paths
        .default_screenshot_dir
        .to_string_lossy()
        .to_string();
    let normalized = config.normalize(&default_rec, &default_shot);
    let hide_overlays = !normalized.show_titlebar_overlay;
    save_config_to_disk(&state.storage_paths, &normalized)?;
    if let Ok(mut guard) = state.config.lock() {
        *guard = normalized;
    }
    if hide_overlays {
        state.sessions.stop_all_overlays(&app);
    }
    Ok(())
}

#[tauri::command]
pub async fn list_devices(app: AppHandle) -> Result<Vec<DeviceInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || adb::list_devices(&app))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn adb_tcpip_connect(
    app: AppHandle,
    serial: String,
    port: u16,
) -> Result<ActionResult, String> {
    tauri::async_runtime::spawn_blocking(move || adb::tcpip_connect(&app, &serial, port))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn adb_pair(
    app: AppHandle,
    address: String,
    code: String,
) -> Result<ActionResult, String> {
    tauri::async_runtime::spawn_blocking(move || adb::pair(&app, &address, &code))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn adb_connect(app: AppHandle, address: String) -> Result<ActionResult, String> {
    tauri::async_runtime::spawn_blocking(move || adb::connect(&app, &address))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn adb_disconnect(app: AppHandle, address: String) -> Result<ActionResult, String> {
    tauri::async_runtime::spawn_blocking(move || adb::disconnect(&app, &address))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn adb_install_apk(
    app: AppHandle,
    serial: String,
    apk_path: String,
) -> Result<ActionResult, String> {
    tauri::async_runtime::spawn_blocking(move || adb::install_apk(&app, &serial, &apk_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn adb_push_file(
    app: AppHandle,
    serial: String,
    local_path: String,
    remote_dir: String,
) -> Result<ActionResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        adb::push_file(&app, &serial, &local_path, &remote_dir)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn adb_screenshot(
    app: AppHandle,
    serial: String,
    save_dir: String,
) -> Result<ActionResult, String> {
    tauri::async_runtime::spawn_blocking(move || adb::screenshot(&app, &serial, &save_dir))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn adb_restart_server(app: AppHandle) -> Result<ActionResult, String> {
    tauri::async_runtime::spawn_blocking(move || adb::restart_server(&app))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn measure_device_latency(
    app: AppHandle,
    serial: String,
) -> Result<LatencySnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || adb::measure_device_latency(&app, &serial))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub fn build_scrcpy_args(
    serial: Option<String>,
    options: ScrcpyOptions,
    record_dir: String,
    otg_mode: bool,
    override_start_app: Option<String>,
) -> Result<Vec<String>, String> {
    let clean_record_dir = strip_verbatim_prefix(&record_dir);
    let built = build_scrcpy_command_args(
        serial.as_deref(),
        &options,
        &clean_record_dir,
        None,
        otg_mode,
        override_start_app.as_deref(),
        None,
    )?;
    Ok(built.args)
}

#[tauri::command]
pub fn start_scrcpy_session(
    app: AppHandle,
    state: State<'_, AppState>,
    req: StartSessionRequest,
) -> Result<SessionInfo, String> {
    let show_overlay = state
        .config
        .lock()
        .map(|cfg| cfg.show_titlebar_overlay)
        .unwrap_or(true);
    state.sessions.start_session(&app, req, show_overlay)
}

#[tauri::command]
pub fn get_session_metrics_snapshot(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<Option<SessionMetricsEvent>, String> {
    state.sessions.get_metrics_snapshot(&session_id)
}

#[tauri::command]
pub fn stop_scrcpy_session(
    app: AppHandle,
    state: State<'_, AppState>,
    session_id: String,
) -> Result<ActionResult, String> {
    state.sessions.stop_session(&app, &session_id)
}

#[tauri::command]
pub fn stop_all_sessions(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ActionResult, String> {
    Ok(state.sessions.stop_all(&app))
}

#[tauri::command]
pub fn list_sessions(state: State<'_, AppState>) -> Result<Vec<SessionInfo>, String> {
    state.sessions.list_sessions()
}

#[tauri::command]
pub async fn list_device_apps(app: AppHandle, serial: String) -> Result<Vec<DeviceApp>, String> {
    tauri::async_runtime::spawn_blocking(move || scrcpy::list_device_apps(&app, &serial))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn list_device_encoders(
    app: AppHandle,
    serial: String,
) -> Result<EncoderList, String> {
    tauri::async_runtime::spawn_blocking(move || scrcpy::list_device_encoders(&app, &serial))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn list_device_cameras(app: AppHandle, serial: String) -> Result<CameraList, String> {
    tauri::async_runtime::spawn_blocking(move || scrcpy::list_device_cameras(&app, &serial))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn list_device_displays(
    app: AppHandle,
    serial: String,
) -> Result<DisplayList, String> {
    tauri::async_runtime::spawn_blocking(move || scrcpy::list_device_displays(&app, &serial))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub fn open_path_in_explorer(path: String) -> Result<ActionResult, String> {
    let trimmed = strip_verbatim_prefix(path.trim());
    if trimmed.is_empty() {
        return Ok(ActionResult::err("Path is empty"));
    }

    let target = Path::new(&trimmed);
    if !target.exists() {
        // If it looks like a folder path (no extension), create it so users can open empty record/screenshot dirs
        if target.extension().is_none() {
            fs::create_dir_all(target).map_err(|e| {
                format!("Failed to create directory {}: {e}", target.display())
            })?;
        } else {
            return Ok(ActionResult::err(format!("Path does not exist: {trimmed}")));
        }
    }

    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new("explorer.exe");
        if target.is_file() {
            cmd.arg(format!("/select,{}", target.to_string_lossy()));
        } else {
            cmd.arg(target);
        }
        cmd.spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
    }

    #[cfg(target_os = "macos")]
    {
        let mut cmd = Command::new("open");
        if target.is_file() {
            cmd.arg("-R").arg(target);
        } else {
            cmd.arg(target);
        }
        cmd.spawn()
            .map_err(|e| format!("Failed to open Finder: {e}"))?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let open_dir = if target.is_file() {
            target.parent().unwrap_or(target)
        } else {
            target
        };
        Command::new("xdg-open")
            .arg(open_dir)
            .spawn()
            .map_err(|e| format!("Failed to open file manager: {e}"))?;
    }

    Ok(ActionResult::ok_with_data(
        format!("Opened {trimmed}"),
        trimmed,
    ))
}

#[tauri::command]
pub fn quit_app(app: AppHandle) -> Result<(), String> {
    perform_clean_quit(&app);
    Ok(())
}
