use crate::models::ScrcpyOptions;
use crate::paths::strip_verbatim_prefix;
use chrono::Local;
use std::path::PathBuf;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BuiltScrcpyArgs {
    pub args: Vec<String>,
    pub record_file: Option<String>,
    pub mode: String,
}

/// Sanitize a device label or serial for safe inclusion in Windows/POSIX filenames.
pub fn sanitize_filename_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len().min(48));
    for ch in input.trim().chars() {
        if out.len() >= 48 {
            break;
        }
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
            out.push(ch);
        } else if matches!(ch, '.' | ':' | ' ' | '/' | '\\') && !out.ends_with('_') {
            out.push('_');
        }
    }
    let trimmed = out.trim_matches('_').to_string();
    if trimmed.is_empty() {
        "device".to_string()
    } else {
        trimmed
    }
}

/// Normalize `--record-format` to a valid scrcpy v5.0.1 format + matching extension.
pub fn normalize_record_format(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "mkv" => "mkv",
        "m4a" => "m4a",
        "mka" => "mka",
        "opus" => "opus",
        "aac" => "aac",
        "flac" => "flac",
        "wav" => "wav",
        _ => "mp4",
    }
}

/// Shell-like argument splitter that handles single quotes, double quotes, and escaped quotes
/// while preserving standard Windows path backslashes (e.g. `C:\Users\demo\video.mp4`).
pub fn split_shell_args(input: &str) -> Result<Vec<String>, String> {
    let mut args = Vec::new();
    let mut current = String::new();
    let mut has_token = false;
    let mut quote: Option<char> = None;
    let mut chars = input.chars().peekable();

    while let Some(ch) = chars.next() {
        match quote {
            Some(q) => {
                if ch == q {
                    quote = None;
                } else if q == '"' && ch == '\\' {
                    if let Some(&next) = chars.peek() {
                        if next == '"' || next == '\\' {
                            current.push(next);
                            chars.next();
                        } else {
                            current.push(ch);
                        }
                    } else {
                        current.push(ch);
                    }
                } else {
                    current.push(ch);
                }
            }
            None => {
                if ch.is_whitespace() {
                    if has_token {
                        args.push(std::mem::take(&mut current));
                        has_token = false;
                    }
                } else if ch == '\'' || ch == '"' {
                    quote = Some(ch);
                    has_token = true;
                } else {
                    current.push(ch);
                    has_token = true;
                }
            }
        }
    }

    if let Some(q) = quote {
        return Err(format!("Unclosed quote `{q}` in extraArgs"));
    }
    if has_token {
        args.push(current);
    }

    Ok(args)
}

/// Format a human-readable `scrcpy.exe ...` command preview string.
pub fn format_command_preview(args: &[String]) -> String {
    let mut parts = Vec::with_capacity(args.len() + 1);
    parts.push("scrcpy.exe".to_string());
    for arg in args {
        if arg.is_empty()
            || arg
                .chars()
                .any(|c| c.is_whitespace() || c == '"' || c == '&' || c == '|' || c == ';')
        {
            let escaped = arg.replace('"', "\\\"");
            parts.push(format!("\"{escaped}\""));
        } else {
            parts.push(arg.clone());
        }
    }
    parts.join(" ")
}

/// Build validated scrcpy v5.0.1 CLI arguments, enforcing official scrcpy v5.0.1 compatibility guards.
pub fn build_scrcpy_command_args(
    serial: Option<&str>,
    options: &ScrcpyOptions,
    record_dir: &str,
    device_label: Option<&str>,
    otg_mode: bool,
    override_start_app: Option<&str>,
    record_timestamp_override: Option<&str>,
) -> Result<BuiltScrcpyArgs, String> {
    let mut args = Vec::new();
    let serial_trimmed = serial.map(str::trim).filter(|s| !s.is_empty());

    // 1. OTG Mode (pure USB HID via libusb/AOA, no ADB, no video/audio/virtual display)
    if otg_mode {
        args.push("--otg".to_string());
        if let Some(s) = serial_trimmed {
            args.push("-s".to_string());
            args.push(s.to_string());
        }
        if options.keyboard_mode == "aoa" || options.keyboard_mode == "disabled" {
            args.push(format!("--keyboard={}", options.keyboard_mode));
        }
        if options.mouse_mode == "aoa" || options.mouse_mode == "disabled" {
            args.push(format!("--mouse={}", options.mouse_mode));
        }
        if options.gamepad_mode == "aoa" || options.gamepad_mode == "disabled" {
            args.push(format!("--gamepad={}", options.gamepad_mode));
        }
        if !options.shortcut_mod.trim().is_empty() {
            args.push(format!("--shortcut-mod={}", options.shortcut_mod.trim()));
        }
        if options.always_on_top {
            args.push("--always-on-top".to_string());
        }
        if options.window_borderless {
            args.push("--window-borderless".to_string());
        }
        if options.fullscreen {
            args.push("--fullscreen".to_string());
        }
        if !options.window_title.trim().is_empty() {
            args.push(format!("--window-title={}", options.window_title.trim()));
        }
        if !options.extra_args.trim().is_empty() {
            args.extend(split_shell_args(&options.extra_args)?);
        }
        return Ok(BuiltScrcpyArgs {
            args,
            record_file: None,
            mode: "otg".to_string(),
        });
    }

    // 2. Target serial
    if let Some(s) = serial_trimmed {
        args.push("-s".to_string());
        args.push(s.to_string());
    }

    let is_camera = options.video_enabled && options.video_source == "camera";
    let is_new_display = options.video_enabled && !is_camera && options.new_display_enabled;
    // scrcpy v5.0.1: --flex-display requires --new-display and is incompatible with --no-control
    let use_flex_display = is_new_display && options.flex_display && !options.no_control;
    let is_secondary_display = is_new_display
        || (options.video_enabled
            && !is_camera
            && !options.display_id.trim().is_empty()
            && options.display_id.trim() != "0");

    let mode = if is_camera {
        "camera"
    } else if is_new_display {
        "virtual-display"
    } else {
        "mirror"
    };

    // 3. Video / Display / Camera flags
    if !options.video_enabled {
        args.push("--no-video".to_string());
    } else {
        let has_camera_size = is_camera && !options.camera_size.trim().is_empty();
        if is_camera {
            args.push("--video-source=camera".to_string());
            // scrcpy v5.0.1: Cannot specify both --camera-id and --camera-facing
            if !options.camera_id.trim().is_empty() {
                args.push(format!("--camera-id={}", options.camera_id.trim()));
            } else if !options.camera_facing.trim().is_empty() {
                args.push(format!("--camera-facing={}", options.camera_facing.trim()));
            }
            if has_camera_size {
                args.push(format!("--camera-size={}", options.camera_size.trim()));
            } else if !options.camera_ar.trim().is_empty() {
                // scrcpy v5.0.1: Cannot specify both --camera-size and --camera-ar
                args.push(format!("--camera-ar={}", options.camera_ar.trim()));
            }
            if options.camera_fps > 0 {
                args.push(format!("--camera-fps={}", options.camera_fps));
                // scrcpy v5.0.1: --camera-high-speed requires an explicit --camera-fps value
                if options.camera_high_speed {
                    args.push("--camera-high-speed".to_string());
                }
            }
        } else {
            // Display source
            if is_new_display {
                let spec = options.new_display_spec.trim();
                if spec.is_empty() {
                    args.push("--new-display".to_string());
                } else {
                    args.push(format!("--new-display={spec}"));
                }
                if use_flex_display {
                    args.push("--flex-display".to_string());
                }
                if !options.vd_destroy_content {
                    args.push("--no-vd-destroy-content".to_string());
                }
                if !options.vd_system_decorations {
                    args.push("--no-vd-system-decorations".to_string());
                }
                // Guard: never pass --display-id alongside --new-display
            } else if !options.display_id.trim().is_empty() {
                args.push(format!("--display-id={}", options.display_id.trim()));
            }

            // scrcpy v5.0.1: --display-ime-policy is only supported on a secondary display
            if is_secondary_display && !options.display_ime_policy.trim().is_empty() {
                args.push(format!(
                    "--display-ime-policy={}",
                    options.display_ime_policy.trim()
                ));
            }
        }

        // Common video encoding / rendering flags
        let render_fit = options.render_fit.trim();
        if !render_fit.is_empty() {
            // scrcpy default is "letterbox", unless --flex-display is set (default "unscaled")
            let is_default_fit = if use_flex_display {
                render_fit == "unscaled"
            } else {
                render_fit == "letterbox"
            };
            if !is_default_fit {
                args.push(format!("--render-fit={render_fit}"));
            }
        }

        // scrcpy v5.0.1: Cannot specify both --camera-size and -m/--max-size
        if options.max_size > 0 && !has_camera_size {
            args.push(format!("--max-size={}", options.max_size));
        }
        if options.max_fps > 0 {
            args.push(format!("--max-fps={}", options.max_fps));
        }
        if !options.video_bit_rate.trim().is_empty() {
            args.push("-b".to_string());
            args.push(options.video_bit_rate.trim().to_string());
        }
        let vcodec = options.video_codec.trim();
        let vencoder = options.video_encoder.trim();
        if !vcodec.is_empty() && (vcodec != "h264" || !vencoder.is_empty()) {
            args.push(format!("--video-codec={vcodec}"));
        }
        if !vencoder.is_empty() {
            args.push(format!("--video-encoder={vencoder}"));
        }
        let hwdec = options.hwdec.trim();
        // scrcpy v5.0.1: Hardware decoding requires video playback
        if !hwdec.is_empty() && hwdec != "auto" && !options.no_video_playback {
            args.push(format!("--hwdec={hwdec}"));
        }
        if options.min_size_alignment > 1 {
            args.push(format!("--min-size-alignment={}", options.min_size_alignment));
        }
        if options.ignore_video_encoder_constraints {
            args.push("--ignore-video-encoder-constraints".to_string());
        }
        if options.no_downsize_on_error {
            args.push("--no-downsize-on-error".to_string());
        }
        if options.video_buffer > 0 {
            args.push(format!("--video-buffer={}", options.video_buffer));
        }
        // scrcpy v5.0.1: --crop is incompatible with --flex-display
        if !options.crop.trim().is_empty() && !use_flex_display {
            args.push(format!("--crop={}", options.crop.trim()));
        }
        if !options.capture_orientation.trim().is_empty() {
            args.push(format!(
                "--capture-orientation={}",
                options.capture_orientation.trim()
            ));
        }
        if !options.display_orientation.trim().is_empty() {
            args.push(format!(
                "--display-orientation={}",
                options.display_orientation.trim()
            ));
        }
        if options.no_video_playback {
            args.push("--no-video-playback".to_string());
        }
        // scrcpy v5.0.1: "--print-fps has no effect without video playback"
        if options.print_fps && !options.no_video_playback {
            args.push("--print-fps".to_string());
        }
    }

    // 4. Audio flags
    if !options.audio_enabled {
        args.push("--no-audio".to_string());
    } else {
        let asrc = options.audio_source.trim();
        if !asrc.is_empty() && asrc != "output" {
            args.push(format!("--audio-source={asrc}"));
        }
        // scrcpy v5.0.1: --audio-dup is specific to --audio-source=playback
        if asrc == "playback" && options.audio_dup {
            args.push("--audio-dup".to_string());
        }
        let acodec = options.audio_codec.trim();
        let aencoder = options.audio_encoder.trim();
        if !acodec.is_empty() && (acodec != "opus" || (!aencoder.is_empty() && acodec != "raw")) {
            args.push(format!("--audio-codec={acodec}"));
        }
        if !options.audio_bit_rate.trim().is_empty() && acodec != "flac" && acodec != "raw" {
            args.push(format!("--audio-bit-rate={}", options.audio_bit_rate.trim()));
        }
        // scrcpy v5.0.1: raw audio codec has no encoder
        if !aencoder.is_empty() && acodec != "raw" {
            args.push(format!("--audio-encoder={aencoder}"));
        }
        if options.audio_buffer > 0 && options.audio_buffer != 50 {
            args.push(format!("--audio-buffer={}", options.audio_buffer));
        }
        if options.no_audio_playback {
            args.push("--no-audio-playback".to_string());
        }
    }

    // 5. Control, Power & Window flags
    if options.no_control {
        args.push("--no-control".to_string());
    } else {
        let kb = options.keyboard_mode.trim();
        if !kb.is_empty() && kb != "sdk" {
            args.push(format!("--keyboard={kb}"));
        }
        let mouse = options.mouse_mode.trim();
        if !mouse.is_empty() && mouse != "sdk" {
            args.push(format!("--mouse={mouse}"));
        }
        let gamepad = options.gamepad_mode.trim();
        if !gamepad.is_empty() && gamepad != "disabled" {
            args.push(format!("--gamepad={gamepad}"));
        }
        // scrcpy v5.0.1: --prefer-text, --raw-key-events, --no-key-repeat are specific to --keyboard=sdk,
        // and --prefer-text is incompatible with --raw-key-events.
        if kb.is_empty() || kb == "sdk" {
            if options.raw_key_events {
                args.push("--raw-key-events".to_string());
            } else if options.prefer_text {
                args.push("--prefer-text".to_string());
            }
            if options.no_key_repeat {
                args.push("--no-key-repeat".to_string());
            }
        }
        if options.turn_screen_off {
            args.push("--turn-screen-off".to_string());
        }
        if options.stay_awake {
            args.push("--stay-awake".to_string());
        }
        if options.keep_active {
            args.push("--keep-active".to_string());
        }
        if options.power_off_on_close {
            args.push("--power-off-on-close".to_string());
        }
        if options.no_power_on {
            args.push("--no-power-on".to_string());
        }
        if options.show_touches {
            args.push("--show-touches".to_string());
        }
        if options.no_clipboard_autosync {
            args.push("--no-clipboard-autosync".to_string());
        }
    }

    if !options.shortcut_mod.trim().is_empty() {
        args.push(format!("--shortcut-mod={}", options.shortcut_mod.trim()));
    }
    if options.always_on_top {
        args.push("--always-on-top".to_string());
    }
    if options.window_borderless {
        args.push("--window-borderless".to_string());
    }
    if options.fullscreen {
        args.push("--fullscreen".to_string());
    }
    if !options.window_title.trim().is_empty() {
        args.push(format!("--window-title={}", options.window_title.trim()));
    }
    if options.no_window_aspect_ratio_lock {
        args.push("--no-window-aspect-ratio-lock".to_string());
    }
    if options.no_cleanup {
        args.push("--no-cleanup".to_string());
    }
    if options.force_adb_forward {
        args.push("--force-adb-forward".to_string());
    }

    // 6. Start App
    let start_app = override_start_app
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| options.start_app.trim());
    if !start_app.is_empty() {
        args.push(format!("--start-app={start_app}"));
    }

    // 7. Recording
    let mut record_file = None;
    if options.record_enabled {
        let fmt = normalize_record_format(&options.record_format);
        let label_source = device_label
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .or(serial_trimmed)
            .unwrap_or("device");
        let safe_label = sanitize_filename_component(label_source);
        let ts = record_timestamp_override
            .map(ToString::to_string)
            .unwrap_or_else(|| Local::now().format("%Y%m%d_%H%M%S").to_string());
        let file_name = format!("scrcpy_{safe_label}_{ts}.{fmt}");
        let clean_record_dir = strip_verbatim_prefix(record_dir.trim());
        let base_dir = if clean_record_dir.is_empty() {
            PathBuf::from("recordings")
        } else {
            PathBuf::from(clean_record_dir)
        };
        let full_path = base_dir.join(file_name);
        let path_str = strip_verbatim_prefix(&full_path.to_string_lossy());
        args.push(format!("--record={path_str}"));
        args.push(format!("--record-format={fmt}"));
        record_file = Some(path_str);
    }

    // 8. Extra user CLI args
    if !options.extra_args.trim().is_empty() {
        args.extend(split_shell_args(&options.extra_args)?);
    }

    Ok(BuiltScrcpyArgs {
        args,
        record_file,
        mode: mode.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn otg_mode_only_passes_otg_and_aoa_flags() {
        let opts = ScrcpyOptions {
            max_fps: 120,
            new_display_enabled: true,
            flex_display: true,
            keyboard_mode: "aoa".into(),
            mouse_mode: "sdk".into(), // should be ignored in OTG mode
            gamepad_mode: "disabled".into(),
            record_enabled: true,
            always_on_top: true,
            ..Default::default()
        };

        let built = build_scrcpy_command_args(
            Some("ABC123"),
            &opts,
            "/tmp/rec",
            Some("Pixel"),
            true,
            Some("com.example.app"),
            Some("20261208_120000"),
        )
        .unwrap();

        assert_eq!(built.mode, "otg");
        assert!(built.record_file.is_none());
        assert_eq!(
            built.args,
            vec![
                "--otg",
                "-s",
                "ABC123",
                "--keyboard=aoa",
                "--gamepad=disabled",
                "--always-on-top",
            ]
        );
    }

    #[test]
    fn flex_display_guards_crop_display_id_and_no_control() {
        let mut opts = ScrcpyOptions {
            new_display_enabled: true,
            new_display_spec: "1920x1080/240".into(),
            display_id: "2".into(), // must be ignored when new_display is true
            flex_display: true,
            crop: "1080:1080:0:0".into(), // must be ignored with flex_display
            display_ime_policy: "local".into(),
            vd_destroy_content: false,
            vd_system_decorations: false,
            render_fit: "stretched".into(),
            ..Default::default()
        };

        let built = build_scrcpy_command_args(
            Some("192.168.1.10:5555"),
            &opts,
            "/tmp/rec",
            None,
            false,
            None,
            None,
        )
        .unwrap();

        assert_eq!(built.mode, "virtual-display");
        assert!(built.args.contains(&"--new-display=1920x1080/240".to_string()));
        assert!(built.args.contains(&"--flex-display".to_string()));
        assert!(built.args.contains(&"--no-vd-destroy-content".to_string()));
        assert!(built.args.contains(&"--no-vd-system-decorations".to_string()));
        assert!(built.args.contains(&"--display-ime-policy=local".to_string()));
        assert!(built.args.contains(&"--render-fit=stretched".to_string()));
        assert!(!built.args.iter().any(|a| a.starts_with("--display-id=")));
        assert!(!built.args.iter().any(|a| a.starts_with("--crop=")));

        // When no_control is true, --flex-display must be suppressed (incompatible in scrcpy v5.0.1)
        opts.no_control = true;
        let built_nc =
            build_scrcpy_command_args(None, &opts, "", None, false, None, None).unwrap();
        assert!(!built_nc.args.contains(&"--flex-display".to_string()));
        assert!(built_nc.args.contains(&"--no-control".to_string()));
        assert!(built_nc.args.contains(&"--crop=1080:1080:0:0".to_string()));
    }

    #[test]
    fn audio_dup_and_flac_bitrate_guards() {
        let mut opts = ScrcpyOptions {
            audio_source: "output".into(),
            audio_dup: true, // ignored unless audio_source == "playback"
            audio_codec: "flac".into(),
            audio_bit_rate: "128K".into(), // ignored for flac
            ..Default::default()
        };

        let built = build_scrcpy_command_args(None, &opts, "", None, false, None, None).unwrap();
        assert!(!built.args.contains(&"--audio-dup".to_string()));
        assert!(built.args.contains(&"--audio-codec=flac".to_string()));
        assert!(!built.args.iter().any(|a| a.starts_with("--audio-bit-rate=")));

        opts.audio_source = "playback".into();
        opts.audio_codec = "aac".into();
        let built2 = build_scrcpy_command_args(None, &opts, "", None, false, None, None).unwrap();
        assert!(built2.args.contains(&"--audio-source=playback".to_string()));
        assert!(built2.args.contains(&"--audio-dup".to_string()));
        assert!(built2.args.contains(&"--audio-codec=aac".to_string()));
        assert!(built2.args.contains(&"--audio-bit-rate=128K".to_string()));
    }

    #[test]
    fn camera_mode_prefers_camera_id_over_facing() {
        let opts = ScrcpyOptions {
            video_source: "camera".into(),
            camera_id: "0".into(),
            camera_facing: "back".into(),
            camera_size: "1920x1080".into(),
            camera_fps: 60,
            camera_high_speed: true,
            ..Default::default()
        };

        let built = build_scrcpy_command_args(None, &opts, "", None, false, None, None).unwrap();
        assert_eq!(built.mode, "camera");
        assert!(built.args.contains(&"--video-source=camera".to_string()));
        assert!(built.args.contains(&"--camera-id=0".to_string()));
        assert!(!built.args.iter().any(|a| a.starts_with("--camera-facing=")));
        assert!(built.args.contains(&"--camera-size=1920x1080".to_string()));
        assert!(built.args.contains(&"--camera-fps=60".to_string()));
        assert!(built.args.contains(&"--camera-high-speed".to_string()));
    }

    #[test]
    fn recording_and_override_start_app_and_extra_args() {
        let opts = ScrcpyOptions {
            start_app: "com.default.app".into(),
            record_enabled: true,
            record_format: "mkv".into(),
            hwdec: "d3d11va".into(),
            min_size_alignment: 16,
            ignore_video_encoder_constraints: true,
            keep_active: true,
            no_window_aspect_ratio_lock: true,
            extra_args: r#"--window-x=100 --window-title="My Phone" --v4l2-sink='C:\Users\demo'"#
                .into(),
            ..Default::default()
        };

        let built = build_scrcpy_command_args(
            Some("192.168.1.5:5555"),
            &opts,
            "/tmp/recordings",
            Some("Pixel 9 Pro"),
            false,
            Some("com.override.app"),
            Some("20261208_103000"),
        )
        .unwrap();

        assert!(built.args.contains(&"--start-app=com.override.app".to_string()));
        assert!(!built.args.contains(&"--start-app=com.default.app".to_string()));
        assert!(built.args.contains(&"--hwdec=d3d11va".to_string()));
        assert!(built.args.contains(&"--min-size-alignment=16".to_string()));
        assert!(built.args.contains(&"--ignore-video-encoder-constraints".to_string()));
        assert!(built.args.contains(&"--keep-active".to_string()));
        assert!(built.args.contains(&"--no-window-aspect-ratio-lock".to_string()));
        assert!(built.args.contains(&"--record-format=mkv".to_string()));
        let expected_record = PathBuf::from("/tmp/recordings")
            .join("scrcpy_Pixel_9_Pro_20261208_103000.mkv")
            .to_string_lossy()
            .to_string();
        assert_eq!(built.record_file.as_deref(), Some(expected_record.as_str()));
        assert!(built.args.contains(&"--window-x=100".to_string()));
        assert!(built.args.contains(&"--window-title=My Phone".to_string()));
        assert!(built.args.contains(&r"--v4l2-sink=C:\Users\demo".to_string()));
    }

    #[test]
    fn split_shell_args_errors_on_unclosed_quote() {
        let err = split_shell_args("--window-title=\"Unclosed").unwrap_err();
        assert!(err.contains("Unclosed quote"));
    }

    #[test]
    fn sdk_only_keyboard_flags_suppressed_for_uhid() {
        let opts = ScrcpyOptions {
            keyboard_mode: "uhid".into(),
            prefer_text: true,
            raw_key_events: true,
            no_key_repeat: true,
            ..Default::default()
        };

        let built = build_scrcpy_command_args(None, &opts, "", None, false, None, None).unwrap();
        assert!(built.args.contains(&"--keyboard=uhid".to_string()));
        assert!(!built.args.contains(&"--prefer-text".to_string()));
        assert!(!built.args.contains(&"--raw-key-events".to_string()));
        assert!(!built.args.contains(&"--no-key-repeat".to_string()));
    }

    #[test]
    fn flex_display_allows_explicit_letterbox_render_fit() {
        let opts = ScrcpyOptions {
            new_display_enabled: true,
            flex_display: true,
            render_fit: "letterbox".into(),
            ..Default::default()
        };
        let built = build_scrcpy_command_args(None, &opts, "", None, false, None, None).unwrap();
        assert!(built.args.contains(&"--flex-display".to_string()));
        assert!(built.args.contains(&"--render-fit=letterbox".to_string()));

        // Default "unscaled" with --flex-display is omitted
        let opts_default = ScrcpyOptions {
            new_display_enabled: true,
            flex_display: true,
            render_fit: "unscaled".into(),
            ..Default::default()
        };
        let built_default =
            build_scrcpy_command_args(None, &opts_default, "", None, false, None, None).unwrap();
        assert!(!built_default
            .args
            .iter()
            .any(|a| a.starts_with("--render-fit=")));
    }

    #[test]
    fn camera_size_suppresses_ar_and_max_size_and_high_speed_requires_fps() {
        let opts = ScrcpyOptions {
            video_source: "camera".into(),
            camera_facing: "back".into(),
            camera_size: "1920x1080".into(),
            camera_ar: "16:9".into(),
            max_size: 1280,
            camera_fps: 0,
            camera_high_speed: true,
            ..Default::default()
        };
        let built = build_scrcpy_command_args(None, &opts, "", None, false, None, None).unwrap();
        assert!(built.args.contains(&"--camera-size=1920x1080".to_string()));
        assert!(!built.args.iter().any(|a| a.starts_with("--camera-ar=")));
        assert!(!built.args.iter().any(|a| a.starts_with("--max-size=")));
        assert!(!built.args.contains(&"--camera-high-speed".to_string()));
    }

    #[test]
    fn raw_key_events_wins_over_prefer_text_in_sdk_mode() {
        let opts = ScrcpyOptions {
            keyboard_mode: "sdk".into(),
            prefer_text: true,
            raw_key_events: true,
            ..Default::default()
        };
        let built = build_scrcpy_command_args(None, &opts, "", None, false, None, None).unwrap();
        assert!(built.args.contains(&"--raw-key-events".to_string()));
        assert!(!built.args.contains(&"--prefer-text".to_string()));
    }

    #[test]
    fn raw_audio_suppresses_encoder_and_no_video_playback_suppresses_hwdec() {
        let opts = ScrcpyOptions {
            audio_codec: "raw".into(),
            audio_encoder: "c2.android.opus.encoder".into(),
            audio_bit_rate: "128K".into(),
            hwdec: "d3d11va".into(),
            no_video_playback: true,
            ..Default::default()
        };
        let built = build_scrcpy_command_args(None, &opts, "", None, false, None, None).unwrap();
        assert!(built.args.contains(&"--audio-codec=raw".to_string()));
        assert!(!built.args.iter().any(|a| a.starts_with("--audio-encoder=")));
        assert!(!built.args.iter().any(|a| a.starts_with("--audio-bit-rate=")));
        assert!(built.args.contains(&"--no-video-playback".to_string()));
        assert!(!built.args.iter().any(|a| a.starts_with("--hwdec=")));
        assert!(!built.args.contains(&"--print-fps".to_string()));
    }

    #[test]
    fn print_fps_emitted_only_with_video_playback() {
        let default_opts = ScrcpyOptions::default();
        let built =
            build_scrcpy_command_args(None, &default_opts, "", None, false, None, None).unwrap();
        assert!(built.args.contains(&"--print-fps".to_string()));

        let disabled_fps = ScrcpyOptions {
            print_fps: false,
            ..Default::default()
        };
        let built2 =
            build_scrcpy_command_args(None, &disabled_fps, "", None, false, None, None).unwrap();
        assert!(!built2.args.contains(&"--print-fps".to_string()));

        let no_video = ScrcpyOptions {
            video_enabled: false,
            print_fps: true,
            ..Default::default()
        };
        let built3 =
            build_scrcpy_command_args(None, &no_video, "", None, false, None, None).unwrap();
        assert!(!built3.args.contains(&"--print-fps".to_string()));

        let otg =
            build_scrcpy_command_args(None, &default_opts, "", None, true, None, None).unwrap();
        assert!(!otg.args.contains(&"--print-fps".to_string()));
    }

    #[test]
    fn recording_strips_windows_verbatim_prefix_with_chinese_and_spaces() {
        let opts = ScrcpyOptions {
            record_enabled: true,
            record_format: "mp4".into(),
            ..Default::default()
        };
        let built = build_scrcpy_command_args(
            Some("ABC123"),
            &opts,
            r"\\?\D:\adb-投屏\ADB-Screen-win64 (1)\recordings",
            Some("Pixel"),
            false,
            None,
            Some("20261208_120000"),
        )
        .unwrap();

        let rec = built.record_file.expect("record file");
        assert!(!rec.starts_with(r"\\?\"));
        assert!(rec.starts_with(r"D:\adb-投屏\ADB-Screen-win64 (1)\recordings"));
        assert!(rec.ends_with("scrcpy_Pixel_20261208_120000.mp4"));
    }
}
