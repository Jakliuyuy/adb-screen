use adb_screen_core::{binary_candidate_dirs, resolve_binaries_from_candidates, ResolvedBinaries};
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Manager};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Resolve the directory and executable paths for bundled `scrcpy.exe` and `adb.exe`.
///
/// Search order:
/// 1. `<resource_dir>/scrcpy/` and `<resource_dir>/resources/scrcpy/` (Tauri bundled resources)
/// 2. `<exe_dir>/resources/scrcpy/` and `<exe_dir>/scrcpy/` (Portable / side-by-side layout)
/// 3. `<cwd>/scrcpy-win64-v5.0.1/` and `<cwd>/../scrcpy-win64-v5.0.1/` (Dev workspace fallback)
pub fn resolve_binaries(app: &AppHandle) -> ResolvedBinaries {
    let resource_dir = app.path().resource_dir().ok();
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(PathBuf::from));
    let cwd = std::env::current_dir().ok();

    let candidates = binary_candidate_dirs(
        resource_dir.as_deref(),
        exe_dir.as_deref(),
        cwd.as_deref(),
    );
    resolve_binaries_from_candidates(&candidates)
}

/// Create a `std::process::Command` that never flashes a console window on Windows.
pub fn new_hidden_command(program: &Path) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Prepare a hidden `Command` for `adb.exe` with working directory set to the scrcpy bundle folder.
pub fn new_adb_command(bins: &ResolvedBinaries) -> Result<Command, String> {
    if !bins.adb_available {
        return Err(format!(
            "adb.exe not found in {}",
            bins.scrcpy_dir.to_string_lossy()
        ));
    }
    let mut cmd = new_hidden_command(&bins.adb_exe);
    cmd.current_dir(&bins.scrcpy_dir);
    Ok(cmd)
}

/// Prepare a hidden `Command` for `scrcpy.exe`, pinned to the bundled `adb.exe` and `scrcpy-server`.
pub fn new_scrcpy_command(bins: &ResolvedBinaries) -> Result<Command, String> {
    if !bins.scrcpy_available {
        return Err(format!(
            "scrcpy.exe not found in {}",
            bins.scrcpy_dir.to_string_lossy()
        ));
    }
    let mut cmd = new_hidden_command(&bins.scrcpy_exe);
    cmd.current_dir(&bins.scrcpy_dir);
    if bins.adb_available {
        cmd.env("ADB", &bins.adb_exe);
    }
    let server_path = bins.scrcpy_dir.join("scrcpy-server");
    if server_path.is_file() {
        cmd.env("SCRCPY_SERVER_PATH", server_path);
    }
    Ok(cmd)
}
