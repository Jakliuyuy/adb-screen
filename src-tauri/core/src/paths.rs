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

/// Strip Windows verbatim extended-length path prefixes (`\\?\` and `\\?\UNC\`)
/// that `std::fs::canonicalize` / Tauri's `resource_dir()` produce on Windows and that
/// cause MinGW/MSVCRT `_wstat64`, `scrcpy.exe`, `adb.exe`, and `explorer.exe` to fail.
///
/// - `\\?\UNC\server\share\dir` -> `\\server\share\dir`
/// - `\\?\D:\adb-投屏\dir` -> `D:\adb-投屏\dir`
/// - Preserves NT raw device paths such as `\\?\Volume{...}` and `\\?\GLOBALROOT\...`.
pub fn strip_verbatim_prefix(path: &str) -> String {
    if let Some(rest) = path.strip_prefix(r"\\?\") {
        if rest.len() >= 4
            && rest.as_bytes()[..3].eq_ignore_ascii_case(b"UNC")
            && (rest.as_bytes()[3] == b'\\' || rest.as_bytes()[3] == b'/')
        {
            return format!(r"\\{}", &rest[4..]);
        }
        if rest.starts_with("Volume{") || rest.starts_with("GLOBALROOT") {
            return path.to_string();
        }
        return rest.to_string();
    }
    path.to_string()
}

/// Normalize a `Path` by removing any Windows `\\?\` verbatim extended-length prefix.
pub fn normalize_win_path(path: &Path) -> PathBuf {
    let raw = path.to_string_lossy();
    let stripped = strip_verbatim_prefix(&raw);
    if stripped.len() == raw.len() {
        path.to_path_buf()
    } else {
        PathBuf::from(stripped)
    }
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
        let res = normalize_win_path(res);
        dirs.push(res.join("scrcpy"));
        dirs.push(res.join("resources").join("scrcpy"));
    }
    if let Some(exe) = exe_dir {
        let exe = normalize_win_path(exe);
        dirs.push(exe.join("resources").join("scrcpy"));
        dirs.push(exe.join("scrcpy"));
    }
    if let Some(dir) = cwd {
        let dir = normalize_win_path(dir);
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
        let clean_dir = normalize_win_path(dir);
        let scrcpy = clean_dir.join(SCRCPY_NAME);
        let adb = clean_dir.join(ADB_NAME);
        if scrcpy.is_file() && adb.is_file() {
            return ResolvedBinaries {
                scrcpy_dir: clean_dir,
                scrcpy_exe: scrcpy,
                adb_exe: adb,
                scrcpy_available: true,
                adb_available: true,
            };
        }
    }

    // Second pass: accept partial availability (either scrcpy.exe or adb.exe present)
    for dir in candidates {
        let clean_dir = normalize_win_path(dir);
        let scrcpy = clean_dir.join(SCRCPY_NAME);
        let adb = clean_dir.join(ADB_NAME);
        let has_scrcpy = scrcpy.is_file();
        let has_adb = adb.is_file();
        if has_scrcpy || has_adb {
            return ResolvedBinaries {
                scrcpy_dir: clean_dir,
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
        .map(|p| normalize_win_path(p))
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
    let exe_clean = exe_dir.map(normalize_win_path);
    if let Some(ref exe) = exe_clean {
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
        .map(normalize_win_path)
        .or_else(|| exe_clean.as_ref().map(|d| d.join("data")))
        .unwrap_or_else(|| PathBuf::from("data"));

    let default_record_dir = video_dir
        .map(|d| normalize_win_path(d).join("ADB Screen"))
        .unwrap_or_else(|| config_root.join("recordings"));
    let default_screenshot_dir = picture_dir
        .map(|d| normalize_win_path(d).join("ADB Screen"))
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
    fn strips_windows_verbatim_drive_and_chinese_paths() {
        let verbatim =
            r"\\?\D:\adb-投屏\ADB-Screen-win64 (1)\ADB-Screen_1.0.0_win64-portable\scrcpy\scrcpy-server";
        let expected =
            r"D:\adb-投屏\ADB-Screen-win64 (1)\ADB-Screen_1.0.0_win64-portable\scrcpy\scrcpy-server";
        assert_eq!(strip_verbatim_prefix(verbatim), expected);
        assert_eq!(
            normalize_win_path(Path::new(verbatim)),
            PathBuf::from(expected)
        );
    }

    #[test]
    fn strips_windows_verbatim_unc_paths() {
        assert_eq!(
            strip_verbatim_prefix(r"\\?\UNC\server\share\adb-投屏\scrcpy"),
            r"\\server\share\adb-投屏\scrcpy"
        );
        assert_eq!(
            strip_verbatim_prefix(r"\\?\unc\192.168.1.5\public\recordings"),
            r"\\192.168.1.5\public\recordings"
        );
        // Normal paths and raw Volume paths remain untouched
        assert_eq!(
            strip_verbatim_prefix(r"D:\adb-投屏\scrcpy"),
            r"D:\adb-投屏\scrcpy"
        );
        assert_eq!(
            strip_verbatim_prefix(r"\\?\Volume{1234-5678}\dir"),
            r"\\?\Volume{1234-5678}\dir"
        );
        assert_eq!(strip_verbatim_prefix("/usr/local/bin"), "/usr/local/bin");
    }

    #[test]
    fn binary_candidates_strip_verbatim_prefix_and_follow_priority_order() {
        let res = Path::new(r"\\?\D:\adb-投屏\ADB-Screen-win64 (1)");
        let exe = Path::new("/app/bin");
        let cwd = Path::new("/repo/src-tauri");
        let candidates = binary_candidate_dirs(Some(res), Some(exe), Some(cwd));

        assert!(!candidates[0].to_string_lossy().starts_with(r"\\?\"));
        assert_eq!(
            candidates[0],
            PathBuf::from(r"D:\adb-投屏\ADB-Screen-win64 (1)").join("scrcpy")
        );
        assert_eq!(
            candidates[1],
            PathBuf::from(r"D:\adb-投屏\ADB-Screen-win64 (1)")
                .join("resources")
                .join("scrcpy")
        );
        assert_eq!(candidates[2], PathBuf::from("/app/bin/resources/scrcpy"));
        assert_eq!(candidates[3], PathBuf::from("/app/bin/scrcpy"));
        assert_eq!(
            candidates[4],
            PathBuf::from("/repo/src-tauri/scrcpy-win64-v5.0.1")
        );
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
    fn installed_mode_used_without_portable_flag_and_strips_verbatim() {
        let tmp = make_temp_dir("installed");
        let paths = resolve_storage_paths(
            Some(&tmp),
            Some(Path::new(r"\\?\C:\Users\demo\AppData\Roaming\com.adbscreen.app")),
            Some(Path::new(r"\\?\C:\Users\demo\Videos")),
            Some(Path::new(r"\\?\UNC\nas\share\Pictures")),
        );

        assert!(!paths.is_portable);
        assert!(!paths.config_path.to_string_lossy().starts_with(r"\\?\"));
        assert!(!paths.default_record_dir.to_string_lossy().starts_with(r"\\?\"));
        assert!(paths
            .default_screenshot_dir
            .to_string_lossy()
            .starts_with(r"\\nas\share\Pictures"));

        let _ = fs::remove_dir_all(&tmp);
    }
}
