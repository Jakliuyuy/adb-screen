pub mod adb;
pub mod binaries;
pub mod commands;
pub mod config;
pub mod overlay;
pub mod scrcpy;
pub mod tray;

use adb_screen_core::{AppConfig, StoragePaths};
use config::{load_config_from_disk, resolve_app_storage_paths};
use scrcpy::SessionManager;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, RunEvent, WindowEvent};

pub struct AppState {
    pub config: Mutex<AppConfig>,
    pub storage_paths: StoragePaths,
    pub sessions: SessionManager,
    pub is_quitting: AtomicBool,
}

/// Cleanly stop all managed `scrcpy.exe` processes, optionally stop ADB daemon, and exit.
pub fn perform_clean_quit(app: &AppHandle) {
    cleanup_before_exit(app);
    app.exit(0);
}

fn cleanup_before_exit(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.is_quitting.swap(true, Ordering::SeqCst) {
        return;
    }

    let _ = state.sessions.stop_all(app);
    let keep_adb = state
        .config
        .lock()
        .map(|cfg| cfg.keep_adb_on_exit)
        .unwrap_or(true);
    if !keep_adb {
        adb::kill_server(app);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let handle = app.handle();
            let storage_paths = resolve_app_storage_paths(handle);
            let initial_config = load_config_from_disk(&storage_paths);

            app.manage(AppState {
                config: Mutex::new(initial_config),
                storage_paths,
                sessions: SessionManager::new(),
                is_quitting: AtomicBool::new(false),
            });

            tray::setup_tray(handle)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                let state = app.state::<AppState>();
                if state.is_quitting.load(Ordering::SeqCst) {
                    return;
                }
                let close_to_tray = state
                    .config
                    .lock()
                    .map(|cfg| cfg.close_to_tray)
                    .unwrap_or(true);
                api.prevent_close();
                if close_to_tray {
                    let _ = window.hide();
                } else {
                    perform_clean_quit(app);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            commands::load_config,
            commands::save_config,
            commands::list_devices,
            commands::adb_tcpip_connect,
            commands::adb_pair,
            commands::adb_connect,
            commands::adb_disconnect,
            commands::adb_install_apk,
            commands::adb_push_file,
            commands::adb_screenshot,
            commands::adb_restart_server,
            commands::measure_device_latency,
            commands::build_scrcpy_args,
            commands::start_scrcpy_session,
            commands::get_session_metrics_snapshot,
            commands::stop_scrcpy_session,
            commands::stop_all_sessions,
            commands::list_sessions,
            commands::list_device_apps,
            commands::list_device_encoders,
            commands::list_device_cameras,
            commands::list_device_displays,
            commands::open_path_in_explorer,
            commands::quit_app,
        ])
        .build(tauri::generate_context!())
        .expect("error while building ADB Screen application");

    app.run(|app_handle, event| {
        if let RunEvent::ExitRequested { .. } = event {
            cleanup_before_exit(app_handle);
        }
    });
}
