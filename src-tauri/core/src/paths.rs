use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedBinaries {
    pub scrcpy_dir: PathBuf,
    pub scrcpy_exe: PathBuf,
    pub adb_exe: PathBuf,
    pub scrcpy_available: bool,
    pub adb_available: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoragePaths {
    pub is_portable: bool,
    pub config_path: PathBuf,
    pub default_record_dir: PathBuf,
    pub default_screenshot_dir: PathBuf,
}

/// Build ordered search candidate directories for bundled scrcpy/adb binaries:
/// 1. `<resource_dir>/scrcpy/` and `<resource_dir>/resources/scrcpy/` (Tauri bundled resources)
/// 2. `<exe_dir>/resources/scrcpy/` and `<exe_dir>/scrcpy/` (Portable / installed fallback)
/// 3. Dev fallback: `<cwd>/scrcpy-win64-v5.0.1/` and `<cwd>/../scrcpy-win64-v5.0.1/`
pub fn binary_candidate_dirs(
    resource_dir: Option<&Path>,
    exe_dir: Option<&Path>,
    cwd: Option<&Path>,
) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(res) = resource_dir {
        dirs.push(res.join("scrcpy"));
        dirs.push(res.join("resources").join("scrcpy"));
    }
    if let Some(exe) = exe_dir {
        dirs.push(exe.join("resources").join("scrcpy"));
        dirs.push(exe.join("scrcpy"));
    }
    if let Some(dir) = cwd {
        dirs.push(dir.join("scrcpy-win64-v5.0.1"));
        if let Some(parent) = dir.parent() {
            dirs.push(parent.join("scrcpy-win64-v5.0.1"));
        }
    }
    dirs
}

/// Resolve scrcpy.exe & adb.exe across ordered candidate directories.
pub fn resolve_binaries_from_candidates(candidates: &[PathBuf]) -> ResolvedBinaries {
    const SCRCPY_NAME: &str = "scrcpy.exe";
    const ADB_NAME: &str = "adb.exe";

    // First pass: prefer directory containing both scrcpy.exe and adb.exe
    for dir in candidates {
        let scrcpy = dir.join(SCRCPY_NAME);
        let adb = dir.join(ADB_NAME);
        if scrcpy.is_file() && adb.is_file() {
            return ResolvedBinaries {
                scrcpy_dir: dir.clone(),
                scrcpy_exe: scrcpy,
                adb_exe: adb,
                scrcpy_available: true,
                adb_available: true,
            };
        }
    }

    // Second pass: accept partial availability (either scrcpy.exe or adb.exe present)
    for dir in candidates {
        let scrcpy = dir.join(SCRCPY_NAME);
        let adb = dir.join(ADB_NAME);
        let has_scrcpy = scrcpy.is_file();
        let has_adb = adb.is_file();
        if has_scrcpy || has_adb {
            return ResolvedBinaries {
                scrcpy_dir: dir.clone(),
                scrcpy_exe: scrcpy,
                adb_exe: adb,
                scrcpy_available: has_scrcpy,
                adb_available: has_adb,
            };
        }
    }

    // Fallback when nothing found yet: point to the first candidate so UI shows expected path
    let fallback_dir = candidates
        .first()
        .cloned()
        .unwrap_or_else(|| PathBuf::from("scrcpy"));
    ResolvedBinaries {
        scrcpy_exe: fallback_dir.join(SCRCPY_NAME),
        adb_exe: fallback_dir.join(ADB_NAME),
        scrcpy_dir: fallback_dir,
        scrcpy_available: false,
        adb_available: false,
    }
}

/// Resolve dual-mode storage paths (Portable vs Installed).
/// Portable mode activates when `<exe_dir>/portable.flag` exists.
pub fn resolve_storage_paths(
    exe_dir: Option<&Path>,
    app_config_dir: Option<&Path>,
    video_dir: Option<&Path>,
    picture_dir: Option<&Path>,
) -> StoragePaths {
    if let Some(exe) = exe_dir {
        if exe.join("portable.flag").is_file() {
            let data_dir = exe.join("data");
            return StoragePaths {
                is_portable: true,
                config_path: data_dir.join("config.json"),
                default_record_dir: data_dir.join("recordings"),
                default_screenshot_dir: data_dir.join("screenshots"),
            };
        }
    }

    let config_root = app_config_dir
        .map(PathBuf::from)
        .or_else(|| exe_dir.map(|d| d.join("data")))
        .unwrap_or_else(|| PathBuf::from("data"));

    let default_record_dir = video_dir
        .map(|d| d.join("ADB Screen"))
        .unwrap_or_else(|| config_root.join("recordings"));
    let default_screenshot_dir = picture_dir
        .map(|d| d.join("ADB Screen"))
        .unwrap_or_else(|| config_root.join("screenshots"));

    StoragePaths {
        is_portable: false,
        config_path: config_root.join("config.json"),
        default_record_dir,
        default_screenshot_dir,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("adb_screen_test_{label}_{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn binary_candidates_follow_priority_order() {
        let res = Path::new("/app/res");
        let exe = Path::new("/app/bin");
        let cwd = Path::new("/repo/src-tauri");
        let candidates = binary_candidate_dirs(Some(res), Some(exe), Some(cwd));

        assert_eq!(candidates[0], PathBuf::from("/app/res/scrcpy"));
        assert_eq!(candidates[1], PathBuf::from("/app/res/resources/scrcpy"));
        assert_eq!(candidates[2], PathBuf::from("/app/bin/resources/scrcpy"));
        assert_eq!(candidates[3], PathBuf::from("/app/bin/scrcpy"));
        assert_eq!(candidates[4], PathBuf::from("/repo/src-tauri/scrcpy-win64-v5.0.1"));
        assert_eq!(candidates[5], PathBuf::from("/repo/scrcpy-win64-v5.0.1"));
    }

    #[test]
    fn portable_mode_detected_when_flag_exists() {
        let tmp = make_temp_dir("portable");
        fs::write(tmp.join("portable.flag"), "").unwrap();

        let paths = resolve_storage_paths(
            Some(&tmp),
            Some(Path::new("/appdata/ADB Screen")),
            Some(Path::new("/videos")),
            Some(Path::new("/pictures")),
        );

        assert!(paths.is_portable);
        assert_eq!(paths.config_path, tmp.join("data").join("config.json"));
        assert_eq!(paths.default_record_dir, tmp.join("data").join("recordings"));
        assert_eq!(
            paths.default_screenshot_dir,
            tmp.join("data").join("screenshots")
        );

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn installed_mode_used_without_portable_flag() {
        let tmp = make_temp_dir("installed");
        let paths = resolve_storage_paths(
            Some(&tmp),
            Some(Path::new("/appdata/ADB Screen")),
            Some(Path::new("/videos")),
            Some(Path::new("/pictures")),
        );

        assert!(!paths.is_portable);
        assert_eq!(
            paths.config_path,
            PathBuf::from("/appdata/ADB Screen/config.json")
        );
        assert_eq!(paths.default_record_dir, PathBuf::from("/videos/ADB Screen"));
        assert_eq!(
            paths.default_screenshot_dir,
            PathBuf::from("/pictures/ADB Screen")
        );

        let _ = fs::remove_dir_all(&tmp);
    }
}
