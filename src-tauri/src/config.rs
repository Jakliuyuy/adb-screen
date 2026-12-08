use adb_screen_core::{normalize_win_path, resolve_storage_paths, AppConfig, StoragePaths};
use std::fs;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

static CONFIG_WRITE_LOCK: Mutex<()> = Mutex::new(());
static CONFIG_TMP_SEQ: AtomicU64 = AtomicU64::new(1);

/// Resolve Portable vs Installed storage paths for the running application,
/// stripping any Windows `\\?\` verbatim prefixes.
pub fn resolve_app_storage_paths(app: &AppHandle) -> StoragePaths {
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(normalize_win_path));
    let app_config_dir = app
        .path()
        .app_config_dir()
        .ok()
        .map(|p| normalize_win_path(&p));
    let video_dir = app
        .path()
        .video_dir()
        .ok()
        .map(|p| normalize_win_path(&p));
    let picture_dir = app
        .path()
        .picture_dir()
        .ok()
        .map(|p| normalize_win_path(&p));

    resolve_storage_paths(
        exe_dir.as_deref(),
        app_config_dir.as_deref(),
        video_dir.as_deref(),
        picture_dir.as_deref(),
    )
}

/// Load `config.json` from disk, falling back cleanly to normalized defaults if missing or corrupt.
pub fn load_config_from_disk(paths: &StoragePaths) -> AppConfig {
    let default_rec = paths.default_record_dir.to_string_lossy().to_string();
    let default_shot = paths.default_screenshot_dir.to_string_lossy().to_string();

    if paths.config_path.is_file() {
        if let Ok(raw) = fs::read_to_string(&paths.config_path) {
            if let Ok(parsed) = serde_json::from_str::<AppConfig>(&raw) {
                return parsed.normalize(&default_rec, &default_shot);
            }
        }
    }

    let cfg = AppConfig::default_with_dirs(default_rec, default_shot);
    // Best-effort initial write so the config path exists immediately
    let _ = save_config_to_disk(paths, &cfg);
    cfg
}

/// Persist `config.json` safely with serialized disk writes, parent directory creation,
/// and unique-temp-file atomic replacement so rapid consecutive saves never race on Windows.
pub fn save_config_to_disk(paths: &StoragePaths, config: &AppConfig) -> Result<(), String> {
    let _write_guard = CONFIG_WRITE_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    if let Some(parent) = paths.config_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create config directory {}: {e}", parent.display()))?;
    }

    let payload = serde_json::to_string_pretty(config)
        .map_err(|e| format!("Failed to serialize config: {e}"))?;

    let seq = CONFIG_TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let tmp_name = format!("config.{pid}.{seq}.tmp");
    let tmp_path = paths.config_path.with_file_name(tmp_name);
    fs::write(&tmp_path, payload.as_bytes())
        .map_err(|e| format!("Failed to write temp config {}: {e}", tmp_path.display()))?;

    if fs::rename(&tmp_path, &paths.config_path).is_err() {
        let write_res = fs::write(&paths.config_path, payload.as_bytes());
        let _ = fs::remove_file(&tmp_path);
        write_res.map_err(|e| {
            format!(
                "Failed to write config {}: {e}",
                paths.config_path.display()
            )
        })?;
    }

    Ok(())
}
