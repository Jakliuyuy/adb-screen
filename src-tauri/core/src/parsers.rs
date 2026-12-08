use crate::models::{CameraList, DeviceApp, DeviceInfo, DisplayList, EncoderEntry, EncoderList};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AdbDeviceLine {
    pub serial: String,
    pub state: String,
    pub transport: String,
    pub model: String,
    pub product: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct DeviceShellProps {
    pub model: String,
    pub android_version: String,
    pub sdk_int: String,
    pub resolution: String,
    pub battery: Option<u8>,
    pub wifi_ip: Option<String>,
}

/// Infer transport kind ("usb" | "wifi" | "emulator") from ADB serial string.
pub fn infer_transport(serial: &str) -> String {
    let trimmed = serial.trim();
    if trimmed.starts_with("emulator-") {
        return "emulator".to_string();
    }
    if trimmed.contains(':')
        || trimmed.contains("._adb-tls-connect._tcp")
        || trimmed.contains("._adb._tcp")
    {
        return "wifi".to_string();
    }
    "usb".to_string()
}

/// Parse `adb devices -l` output into device line entries.
pub fn parse_adb_devices_l(output: &str) -> Vec<AdbDeviceLine> {
    let mut devices = Vec::new();
    for raw_line in output.lines() {
        let line = raw_line.trim();
        if line.is_empty()
            || line.starts_with("List of devices")
            || line.starts_with('*')
        {
            continue;
        }
        let mut tokens = line.split_whitespace();
        let Some(serial) = tokens.next() else {
            continue;
        };
        let Some(state) = tokens.next() else {
            continue;
        };

        let mut model = String::new();
        let mut product = String::new();
        for tok in tokens {
            if let Some(val) = tok.strip_prefix("model:") {
                model = val.replace('_', " ");
            } else if let Some(val) = tok.strip_prefix("product:") {
                product = val.to_string();
            }
        }

        devices.push(AdbDeviceLine {
            serial: serial.to_string(),
            state: state.to_string(),
            transport: infer_transport(serial),
            model,
            product,
        });
    }
    devices
}

/// Extract the device's IPv4 address from `ip route` (or `ip addr`) output.
pub fn parse_wifi_ip_from_route(route_output: &str) -> Option<String> {
    let mut fallback_ip: Option<String> = None;

    for raw_line in route_output.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }

        // Standard `ip route` line:
        // "192.168.1.0/24 dev wlan0 proto kernel scope link src 192.168.1.105"
        let tokens: Vec<&str> = line.split_whitespace().collect();
        for window in tokens.windows(2) {
            if window[0] == "src" && is_usable_ipv4(window[1]) {
                let candidate = window[1].to_string();
                if line.contains("wlan") || line.contains("wifi") || line.contains("eth") {
                    return Some(candidate);
                }
                if fallback_ip.is_none() {
                    fallback_ip = Some(candidate);
                }
            }
        }

        // Fallback for `ip addr` output: "inet 192.168.1.105/24 brd ..."
        for window in tokens.windows(2) {
            if window[0] == "inet" {
                let ip = window[1].split('/').next().unwrap_or("");
                if is_usable_ipv4(ip) && fallback_ip.is_none() {
                    fallback_ip = Some(ip.to_string());
                }
            }
        }
    }

    fallback_ip
}

fn is_usable_ipv4(s: &str) -> bool {
    let parts: Vec<&str> = s.split('.').collect();
    if parts.len() != 4 {
        return false;
    }
    let mut octets = [0u8; 4];
    for (i, part) in parts.iter().enumerate() {
        match part.parse::<u8>() {
            Ok(v) => octets[i] = v,
            Err(_) => return false,
        }
    }
    // Reject loopback (127.x.x.x) and 0.0.0.0
    octets[0] != 127 && octets != [0, 0, 0, 0]
}

/// Parse the batched shell command output:
/// `getprop ro.product.model; echo ---; getprop ro.build.version.release; echo ---;
///  getprop ro.build.version.sdk; echo ---; wm size; echo ---; dumpsys battery | grep level; echo ---; ip route`
pub fn parse_device_shell_props(output: &str) -> DeviceShellProps {
    let mut sections: Vec<String> = Vec::new();
    let mut current = Vec::new();

    for line in output.lines() {
        if line.trim() == "---" {
            sections.push(current.join("\n"));
            current.clear();
        } else {
            current.push(line);
        }
    }
    sections.push(current.join("\n"));

    let get_sec = |idx: usize| -> &str { sections.get(idx).map(String::as_str).unwrap_or("") };

    let model = get_sec(0).trim().to_string();
    let android_version = get_sec(1).trim().to_string();
    let sdk_int = get_sec(2).trim().to_string();
    let resolution = parse_wm_size(get_sec(3));
    let battery = parse_battery_level(get_sec(4));
    let wifi_ip = parse_wifi_ip_from_route(get_sec(5));

    DeviceShellProps {
        model,
        android_version,
        sdk_int,
        resolution,
        battery,
        wifi_ip,
    }
}

/// Parse `wm size` output, preferring Override size over Physical size if present.
pub fn parse_wm_size(section: &str) -> String {
    let mut physical = String::new();
    let mut override_sz = String::new();

    for raw in section.lines() {
        let line = raw.trim();
        if let Some(rest) = line.strip_prefix("Override size:") {
            override_sz = rest.trim().to_string();
        } else if let Some(rest) = line.strip_prefix("Physical size:") {
            physical = rest.trim().to_string();
        }
    }

    if !override_sz.is_empty() {
        override_sz
    } else {
        physical
    }
}

/// Parse `dumpsys battery | grep level` output (e.g. `  level: 87`).
pub fn parse_battery_level(section: &str) -> Option<u8> {
    for raw in section.lines() {
        let line = raw.trim();
        if let Some(rest) = line.strip_prefix("level:") {
            if let Ok(val) = rest.trim().parse::<u8>() {
                if val <= 100 {
                    return Some(val);
                }
            }
        }
    }
    None
}

/// Merge `adb devices -l` entry with optional shell properties into a `DeviceInfo`.
pub fn merge_device_info(line: AdbDeviceLine, props: Option<DeviceShellProps>) -> DeviceInfo {
    let p = props.unwrap_or_default();
    let model = if !p.model.is_empty() {
        p.model
    } else if !line.model.is_empty() {
        line.model
    } else {
        line.serial.clone()
    };

    // If transport is wifi and serial looks like `ip:port`, also fallback wifi_ip from serial
    let wifi_ip = p.wifi_ip.or_else(|| {
        if line.transport == "wifi" {
            let host = line.serial.split(':').next().unwrap_or("");
            if is_usable_ipv4(host) {
                return Some(host.to_string());
            }
        }
        None
    });

    DeviceInfo {
        serial: line.serial,
        state: line.state,
        transport: line.transport,
        model,
        product: line.product,
        android_version: p.android_version,
        sdk_int: p.sdk_int,
        resolution: p.resolution,
        battery: p.battery,
        wifi_ip,
    }
}

/// Parse `scrcpy --list-apps` output.
/// Lines look like:
/// ` * Settings                       com.android.settings`
/// ` - WeChat                         com.tencent.mm`
pub fn parse_scrcpy_apps(output: &str) -> Vec<DeviceApp> {
    let mut apps = Vec::new();
    for raw in output.lines() {
        let trimmed = raw.trim();
        let (is_system, rest) = if let Some(r) = trimmed.strip_prefix("* ") {
            (true, r.trim())
        } else if let Some(r) = trimmed.strip_prefix("- ") {
            (false, r.trim())
        } else {
            continue;
        };

        if rest.is_empty() {
            continue;
        }

        let (name, package_name) = match rest.rsplit_once(char::is_whitespace) {
            Some((left, right)) => {
                let pkg = right.trim();
                let app_name = left.trim();
                if pkg.is_empty() {
                    continue;
                }
                if app_name.is_empty() {
                    (pkg.to_string(), pkg.to_string())
                } else {
                    (app_name.to_string(), pkg.to_string())
                }
            }
            None => (rest.to_string(), rest.to_string()),
        };

        apps.push(DeviceApp {
            name,
            package_name,
            is_system,
        });
    }
    apps
}

/// Parse `scrcpy --list-encoders` output into video & audio `EncoderEntry` lists.
pub fn parse_scrcpy_encoders(output: &str) -> EncoderList {
    let mut video = Vec::new();
    let mut audio = Vec::new();

    for raw in output.lines() {
        let line = raw.trim();
        if line.contains("--video-codec=") && line.contains("--video-encoder=") {
            if let (Some(codec), Some(name)) = (
                extract_flag_value(line, "--video-codec="),
                extract_flag_value(line, "--video-encoder="),
            ) {
                video.push(EncoderEntry { codec, name });
            }
        } else if line.contains("--audio-codec=") && line.contains("--audio-encoder=") {
            if let (Some(codec), Some(name)) = (
                extract_flag_value(line, "--audio-codec="),
                extract_flag_value(line, "--audio-encoder="),
            ) {
                audio.push(EncoderEntry { codec, name });
            }
        }
    }

    EncoderList {
        video,
        audio,
        raw: output.to_string(),
    }
}

fn extract_flag_value(line: &str, prefix: &str) -> Option<String> {
    let idx = line.find(prefix)?;
    let rest = &line[idx + prefix.len()..];
    if let Some(after_quote) = rest.strip_prefix('\'') {
        let end = after_quote.find('\'').unwrap_or(after_quote.len());
        return Some(after_quote[..end].to_string());
    }
    if let Some(after_quote) = rest.strip_prefix('"') {
        let end = after_quote.find('"').unwrap_or(after_quote.len());
        return Some(after_quote[..end].to_string());
    }
    let val = rest.split_whitespace().next().unwrap_or("").trim();
    if val.is_empty() {
        None
    } else {
        Some(val.to_string())
    }
}

/// Parse `scrcpy --list-cameras` output.
pub fn parse_scrcpy_cameras(output: &str) -> CameraList {
    let cameras = output
        .lines()
        .map(str::trim)
        .filter(|line| line.starts_with("--camera-id="))
        .map(ToString::to_string)
        .collect();

    CameraList {
        cameras,
        raw: output.to_string(),
    }
}

/// Parse `scrcpy --list-displays` output.
pub fn parse_scrcpy_displays(output: &str) -> DisplayList {
    let displays = output
        .lines()
        .map(str::trim)
        .filter(|line| line.starts_with("--display-id="))
        .map(ToString::to_string)
        .collect();

    DisplayList {
        displays,
        raw: output.to_string(),
    }
}

/// Parse official `scrcpy v5.0.1` `--print-fps` log output lines:
/// - `INFO: 60 fps`
/// - `INFO: 59 fps (+2 frames skipped)`
/// - `120 fps` / `59.8 fps (+1 frames skipped)`
///
/// Returns `Some((fps, skipped_frames))` only for genuine FPS counter lines.
pub fn parse_scrcpy_fps_line(line: &str) -> Option<(f64, u32)> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return None;
    }

    let body = if let Some(idx) = trimmed.find("INFO:") {
        trimmed[idx + "INFO:".len()..].trim()
    } else {
        trimmed
    };

    let (num_part, rest) = body.split_once(" fps")?;
    let num_str = num_part.trim();
    if num_str.is_empty() || num_str.chars().any(char::is_whitespace) {
        return None;
    }
    let fps: f64 = num_str.parse().ok()?;
    if !fps.is_finite() || fps < 0.0 || fps > 1000.0 {
        return None;
    }

    let rest = rest.trim();
    if rest.is_empty() {
        return Some((fps, 0));
    }

    // Optional `(+N frames skipped)` suffix
    let inner = rest.strip_prefix("(+")?.strip_suffix(" frames skipped)")?;
    let skipped: u32 = inner.trim().parse().ok()?;
    Some((fps, skipped))
}

/// Format an ADB smart-socket wire protocol frame (`<4-hex-len><payload>`).
pub fn format_adb_wire_request(payload: &str) -> Vec<u8> {
    let header = format!("{:04x}", payload.len());
    let mut frame = Vec::with_capacity(4 + payload.len());
    frame.extend_from_slice(header.as_bytes());
    frame.extend_from_slice(payload.as_bytes());
    frame
}

/// Parse a 4-byte ADB wire protocol status header (`OKAY` => `Ok(true)`, `FAIL` => `Ok(false)`).
pub fn parse_adb_wire_status(status: &[u8]) -> Result<bool, String> {
    match status {
        b"OKAY" => Ok(true),
        b"FAIL" => Ok(false),
        other => Err(format!(
            "Unexpected ADB protocol response: {:?}",
            String::from_utf8_lossy(other)
        )),
    }
}

/// If an ADB serial is an IPv4 `ip:port` Wi-Fi target, return it cleanly for direct TCP RTT probing.
pub fn extract_wifi_socket_addr(serial: &str) -> Option<String> {
    let trimmed = serial.trim();
    let (host, port_str) = trimmed.rsplit_once(':')?;
    if !is_usable_ipv4(host) {
        return None;
    }
    let port: u16 = port_str.parse().ok()?;
    if port == 0 {
        return None;
    }
    Some(format!("{host}:{port}"))
}

/// Compute transparent estimated end-to-end mirror latency (ms):
/// `(rttMs / 2.0) + (1000.0 / fps_or_60) + videoBufferMs + 12.0` (encode+D3D11 decode baseline).
/// Returns `None` if neither `rtt_ms` nor `fps` is available yet.
pub fn estimate_end_to_end_latency_ms(
    rtt_ms: Option<f64>,
    fps: Option<f64>,
    video_buffer_ms: u32,
) -> Option<f64> {
    if rtt_ms.is_none() && fps.is_none() {
        return None;
    }
    let transport_one_way = rtt_ms.unwrap_or(0.0).max(0.0) / 2.0;
    let effective_fps = fps.filter(|&f| f.is_finite() && f >= 1.0).unwrap_or(60.0);
    let frame_interval_ms = 1000.0 / effective_fps;
    const CODEC_BASELINE_MS: f64 = 12.0;
    let total = transport_one_way + frame_interval_ms + f64::from(video_buffer_ms) + CODEC_BASELINE_MS;
    Some((total * 10.0).round() / 10.0)
}

/// Interpret `adb connect` output accurately (adb often exits 0 even on connection failure!).
pub fn is_adb_connect_success(exit_ok: bool, combined_output: &str) -> bool {
    if !exit_ok {
        return false;
    }
    let lower = combined_output.to_ascii_lowercase();
    if lower.contains("failed to connect")
        || lower.contains("unable to connect")
        || lower.contains("cannot connect")
        || lower.contains("connection refused")
        || lower.contains("failed to authenticate")
    {
        return false;
    }
    lower.contains("connected to") || lower.contains("already connected to")
}

/// Interpret `adb pair` output accurately.
pub fn is_adb_pair_success(exit_ok: bool, combined_output: &str) -> bool {
    if !exit_ok {
        return false;
    }
    let lower = combined_output.to_ascii_lowercase();
    if lower.contains("failed:") || lower.contains("error:") {
        return false;
    }
    lower.contains("successfully paired")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_adb_devices_l_mixed_transports() {
        let sample = "\
* daemon not running; starting now at tcp:5037
* daemon started successfully
List of devices attached
R3CT10ABCDE            device product:dm3qxxx model:SM_S918B device:dm3q transport_id:1
192.168.1.42:5555      device product:husky model:Pixel_8_Pro device:husky transport_id:2
emulator-5554          offline transport_id:3
FA78B1A01234           unauthorized usb:1-1 transport_id:4
";
        let list = parse_adb_devices_l(sample);
        assert_eq!(list.len(), 4);
        assert_eq!(list[0].serial, "R3CT10ABCDE");
        assert_eq!(list[0].transport, "usb");
        assert_eq!(list[0].model, "SM S918B");
        assert_eq!(list[0].product, "dm3qxxx");

        assert_eq!(list[1].serial, "192.168.1.42:5555");
        assert_eq!(list[1].transport, "wifi");
        assert_eq!(list[1].model, "Pixel 8 Pro");

        assert_eq!(list[2].serial, "emulator-5554");
        assert_eq!(list[2].transport, "emulator");
        assert_eq!(list[2].state, "offline");

        assert_eq!(list[3].state, "unauthorized");
    }

    #[test]
    fn parses_batched_shell_properties_tolerantly() {
        let output = "\
Pixel 8 Pro
---
15
---
35
---
Physical size: 1344x2992
Override size: 1080x2400
---
  level: 83
---
10.0.0.0/8 dev rmnet_data0 proto kernel scope link src 10.12.34.56
192.168.31.0/24 dev wlan0 proto kernel scope link src 192.168.31.88
";
        let props = parse_device_shell_props(output);
        assert_eq!(props.model, "Pixel 8 Pro");
        assert_eq!(props.android_version, "15");
        assert_eq!(props.sdk_int, "35");
        assert_eq!(props.resolution, "1080x2400");
        assert_eq!(props.battery, Some(83));
        assert_eq!(props.wifi_ip.as_deref(), Some("192.168.31.88"));
    }

    #[test]
    fn parses_partial_shell_output_without_panicking() {
        let output = "Xiaomi 14\n---\n14\n---\n34\n---\nPhysical size: 1200x2670\n---\n\n---\n";
        let props = parse_device_shell_props(output);
        assert_eq!(props.model, "Xiaomi 14");
        assert_eq!(props.resolution, "1200x2670");
        assert_eq!(props.battery, None);
        assert_eq!(props.wifi_ip, None);
    }

    #[test]
    fn parses_scrcpy_list_apps() {
        let sample = "\
scrcpy 5.0.1 <https://github.com/Genymobile/scrcpy>
[server] INFO: List of apps:
 * Settings                       com.android.settings
 - Google Play Store              com.android.vending
 - WeChat                         com.tencent.mm
 * System UI                      com.android.systemui
";
        let apps = parse_scrcpy_apps(sample);
        assert_eq!(apps.len(), 4);
        assert_eq!(
            apps[0],
            DeviceApp {
                name: "Settings".into(),
                package_name: "com.android.settings".into(),
                is_system: true
            }
        );
        assert_eq!(
            apps[1],
            DeviceApp {
                name: "Google Play Store".into(),
                package_name: "com.android.vending".into(),
                is_system: false
            }
        );
    }

    #[test]
    fn parses_scrcpy_list_encoders() {
        let sample = "\
[server] INFO: List of video encoders:
    --video-codec=h264 --video-encoder='c2.qti.avc.encoder'
    --video-codec=h265 --video-encoder='c2.qti.hevc.encoder'
    --video-codec=av1 --video-encoder=c2.android.av1.encoder
[server] INFO: List of audio encoders:
    --audio-codec=opus --audio-encoder='c2.android.opus.encoder'
    --audio-codec=aac --audio-encoder='c2.android.aac.encoder'
";
        let enc = parse_scrcpy_encoders(sample);
        assert_eq!(enc.video.len(), 3);
        assert_eq!(enc.video[0].codec, "h264");
        assert_eq!(enc.video[0].name, "c2.qti.avc.encoder");
        assert_eq!(enc.video[2].codec, "av1");
        assert_eq!(enc.video[2].name, "c2.android.av1.encoder");
        assert_eq!(enc.audio.len(), 2);
        assert_eq!(enc.audio[0].name, "c2.android.opus.encoder");
    }

    #[test]
    fn parses_scrcpy_cameras_and_displays() {
        let cams = parse_scrcpy_cameras(
            "[server] INFO: List of cameras:\n    --camera-id=0    (back, 4000x3000, fps=[15, 30])\n    --camera-id=1    (front, 3264x2448, fps=[30])\n",
        );
        assert_eq!(cams.cameras.len(), 2);
        assert!(cams.cameras[0].starts_with("--camera-id=0"));

        let disps = parse_scrcpy_displays(
            "[server] INFO: List of displays:\n    --display-id=0    (1080x2400)\n    --display-id=2    (1920x1080)\n",
        );
        assert_eq!(disps.displays.len(), 2);
        assert!(disps.displays[1].starts_with("--display-id=2"));
    }

    #[test]
    fn adb_connect_and_pair_status_checks() {
        assert!(is_adb_connect_success(true, "connected to 192.168.1.5:5555\n"));
        assert!(is_adb_connect_success(true, "already connected to 192.168.1.5:5555\n"));
        assert!(!is_adb_connect_success(
            true,
            "cannot connect to 192.168.1.5:5555: Connection refused (10061)\n"
        ));
        assert!(!is_adb_connect_success(true, "failed to connect to 192.168.1.5:5555\n"));
        assert!(is_adb_pair_success(
            true,
            "Successfully paired to 192.168.1.5:37123 [guid=adb-xxx]\n"
        ));
        assert!(!is_adb_pair_success(true, "Failed: Wrong password or connection was dropped.\n"));
    }

    #[test]
    fn parses_official_scrcpy_v5_fps_lines_without_false_positives() {
        assert_eq!(parse_scrcpy_fps_line("INFO: 60 fps"), Some((60.0, 0)));
        assert_eq!(
            parse_scrcpy_fps_line("INFO: 59 fps (+2 frames skipped)"),
            Some((59.0, 2))
        );
        assert_eq!(
            parse_scrcpy_fps_line("[2026-12-08] INFO: 120 fps (+0 frames skipped)"),
            Some((120.0, 0))
        );
        assert_eq!(parse_scrcpy_fps_line("0 fps"), Some((0.0, 0)));
        assert_eq!(parse_scrcpy_fps_line("INFO: FPS counter started"), None);
        assert_eq!(
            parse_scrcpy_fps_line("INFO: Texture: 486x1080 @ 60fps"),
            None
        );
        assert_eq!(
            parse_scrcpy_fps_line("    --camera-id=0 (back, 4000x3000, fps=[15, 30])"),
            None
        );
    }

    #[test]
    fn formats_adb_wire_protocol_and_estimates_latency() {
        assert_eq!(
            format_adb_wire_request("host:transport:ABC123"),
            b"0015host:transport:ABC123"
        );
        assert_eq!(format_adb_wire_request("shell:echo 1"), b"000cshell:echo 1");
        assert_eq!(parse_adb_wire_status(b"OKAY"), Ok(true));
        assert_eq!(parse_adb_wire_status(b"FAIL"), Ok(false));
        assert!(parse_adb_wire_status(b"NOPE").is_err());

        assert_eq!(
            extract_wifi_socket_addr("192.168.1.108:5555").as_deref(),
            Some("192.168.1.108:5555")
        );
        assert_eq!(extract_wifi_socket_addr("24091RKB5C"), None);
        assert_eq!(extract_wifi_socket_addr("127.0.0.1:5555"), None);

        assert_eq!(estimate_end_to_end_latency_ms(None, None, 0), None);
        // 10/2 + 1000/100 + 0 + 12 = 27.0 ms
        assert_eq!(
            estimate_end_to_end_latency_ms(Some(10.0), Some(100.0), 0),
            Some(27.0)
        );
        // 20/2 + 1000/60 (16.666...) + 50 + 12 = 88.7 ms
        assert_eq!(
            estimate_end_to_end_latency_ms(Some(20.0), None, 50),
            Some(88.7)
        );
    }
}
