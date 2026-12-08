use adb_screen_core::{
    binary_candidate_dirs, normalize_win_path, resolve_binaries_from_candidates, ResolvedBinaries,
};
use std::path::Path;
use std::process::Command;
use tauri::{AppHandle, Manager};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Resolve the directory and executable paths for bundled `scrcpy.exe` and `adb.exe`,
/// stripping any Windows `\\?\` verbatim prefixes returned by `resource_dir()` / `current_exe()`.
///
/// Search order:
/// 1. `<resource_dir>/scrcpy/` and `<resource_dir>/resources/scrcpy/` (Tauri bundled resources)
/// 2. `<exe_dir>/resources/scrcpy/` and `<exe_dir>/scrcpy/` (Portable / side-by-side layout)
/// 3. `<cwd>/scrcpy-win64-v5.0.1/` and `<cwd>/../scrcpy-win64-v5.0.1/` (Dev workspace fallback)
pub fn resolve_binaries(app: &AppHandle) -> ResolvedBinaries {
    let resource_dir = app
        .path()
        .resource_dir()
        .ok()
        .map(|p| normalize_win_path(&p));
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(normalize_win_path));
    let cwd = std::env::current_dir()
        .ok()
        .map(|p| normalize_win_path(&p));

    let candidates = binary_candidate_dirs(
        resource_dir.as_deref(),
        exe_dir.as_deref(),
        cwd.as_deref(),
    );
    resolve_binaries_from_candidates(&candidates)
}

/// Create a `std::process::Command` that never flashes a console window on Windows
/// and strips any Windows `\\?\` verbatim prefix from the program path.
pub fn new_hidden_command(program: &Path) -> Command {
    let clean_program = normalize_win_path(program);
    #[allow(unused_mut)]
    let mut cmd = Command::new(clean_program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Prepare a hidden `Command` for `adb.exe` with normalized working directory.
pub fn new_adb_command(bins: &ResolvedBinaries) -> Result<Command, String> {
    if !bins.adb_available {
        return Err(format!(
            "adb.exe not found in {}",
            bins.scrcpy_dir.to_string_lossy()
        ));
    }
    let clean_dir = normalize_win_path(&bins.scrcpy_dir);
    let mut cmd = new_hidden_command(&bins.adb_exe);
    cmd.current_dir(&clean_dir);
    Ok(cmd)
}

/// Prepare a hidden `Command` for `scrcpy.exe`, pinned to the bundled `adb.exe` and `scrcpy-server`.
///
/// Notes on official `scrcpy-win64-v5.0.1` behavior on Windows:
/// - `scrcpy.exe` calls MSVCRT `_wstat64i32` on the server path, which rejects `\\?\` verbatim
///   prefixes with `ENOENT`. All paths passed to `scrcpy.exe` MUST be normalized Win32 paths.
/// - When `scrcpy-server` sits right beside `scrcpy.exe` (our bundled layout), removing any
///   inherited `SCRCPY_SERVER_PATH` lets `scrcpy.exe` resolve its sibling `scrcpy-server` via
///   `GetModuleFileNameW` (UTF-16 -> UTF-8) with automatic CWD fallback, while preventing any
///   stale global `SCRCPY_SERVER_PATH` from hijacking the bundled v5.0.1 server.
pub fn new_scrcpy_command(bins: &ResolvedBinaries) -> Result<Command, String> {
    if !bins.scrcpy_available {
        return Err(format!(
            "scrcpy.exe not found in {}",
            bins.scrcpy_dir.to_string_lossy()
        ));
    }
    let clean_dir = normalize_win_path(&bins.scrcpy_dir);
    let clean_scrcpy = normalize_win_path(&bins.scrcpy_exe);
    let clean_adb = normalize_win_path(&bins.adb_exe);

    let mut cmd = new_hidden_command(&clean_scrcpy);
    cmd.current_dir(&clean_dir);
    if bins.adb_available {
        cmd.env("ADB", &clean_adb);
    }

    let sibling_server = clean_scrcpy
        .parent()
        .map(|p| p.join("scrcpy-server"))
        .filter(|p| p.is_file());
    if sibling_server.is_some() {
        // Let scrcpy.exe locate its sibling scrcpy-server natively (UTF-16/UTF-8 safe, no \\?\ prefix)
        cmd.env_remove("SCRCPY_SERVER_PATH");
    } else {
        let server_path = clean_dir.join("scrcpy-server");
        if server_path.is_file() {
            cmd.env("SCRCPY_SERVER_PATH", server_path);
        }
    }
    Ok(cmd)
}
