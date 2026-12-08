use crate::binaries::{new_adb_command, resolve_binaries};
use adb_screen_core::{
    extract_wifi_socket_addr, format_adb_wire_request, is_adb_connect_success, is_adb_pair_success,
    merge_device_info, parse_adb_devices_l, parse_adb_wire_status, parse_device_shell_props,
    parse_wifi_ip_from_route, sanitize_filename_component, strip_verbatim_prefix, ActionResult,
    DeviceInfo, DeviceShellProps, LatencySnapshot,
};
use chrono::Local;
use std::fs;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::AppHandle;

const BATCH_SHELL_QUERY: &str = "getprop ro.product.model; echo ---; getprop ro.build.version.release; echo ---; getprop ro.build.version.sdk; echo ---; wm size; echo ---; dumpsys battery | grep level; echo ---; ip route";

struct AdbOutput {
    success: bool,
    stdout: String,
    stderr: String,
}

impl AdbOutput {
    fn combined(&self) -> String {
        match (self.stdout.trim(), self.stderr.trim()) {
            ("", "") => String::new(),
            (out, "") => out.to_string(),
            ("", err) => err.to_string(),
            (out, err) => format!("{out}\n{err}"),
        }
    }
}

fn run_adb(app: &AppHandle, args: &[&str]) -> Result<AdbOutput, String> {
    let bins = resolve_binaries(app);
    let mut cmd = new_adb_command(&bins)?;
    cmd.args(args);
    let output = cmd
        .output()
        .map_err(|e| format!("Failed to execute adb.exe: {e}"))?;

    Ok(AdbOutput {
        success: output.status.success(),
        stdout: String::from_utf8_lossy(&output.stdout).to_string(),
        stderr: String::from_utf8_lossy(&output.stderr).to_string(),
    })
}

fn query_device_props(app: &AppHandle, serial: &str) -> Option<DeviceShellProps> {
    let out = run_adb(app, &["-s", serial, "shell", BATCH_SHELL_QUERY]).ok()?;
    if out.stdout.trim().is_empty() {
        return None;
    }
    Some(parse_device_shell_props(&out.stdout))
}

/// List all ADB devices via `adb devices -l` and concurrently query shell properties
/// for every online (`state == "device"`) device.
pub fn list_devices(app: &AppHandle) -> Result<Vec<DeviceInfo>, String> {
    let out = run_adb(app, &["devices", "-l"])?;
    if !out.success && out.stdout.trim().is_empty() {
        return Err(format!("adb devices failed: {}", out.combined()));
    }

    let lines = parse_adb_devices_l(&out.stdout);
    if lines.is_empty() {
        return Ok(Vec::new());
    }

    // Query online devices concurrently so multi-device refresh stays responsive
    let props_list: Vec<Option<DeviceShellProps>> = thread::scope(|s| {
        let handles: Vec<_> = lines
            .iter()
            .map(|dev| {
                let is_online = dev.state == "device";
                let serial = dev.serial.as_str();
                s.spawn(move || {
                    if is_online {
                        query_device_props(app, serial)
                    } else {
                        None
                    }
                })
            })
            .collect();

        handles
            .into_iter()
            .map(|h| h.join().ok().flatten())
            .collect()
    });

    let result = lines
        .into_iter()
        .zip(props_list)
        .map(|(line, props)| merge_device_info(line, props))
        .collect();

    Ok(result)
}

/// Switch a USB device to TCP/IP mode and automatically connect over Wi-Fi.
pub fn tcpip_connect(app: &AppHandle, serial: &str, port: u16) -> Result<ActionResult, String> {
    let serial = serial.trim();
    if serial.is_empty() {
        return Ok(ActionResult::err("Device serial is required"));
    }
    let port = if port == 0 { 5555 } else { port };

    // 1. Discover device Wi-Fi IP before switching adbd to tcpip mode
    let route_out = run_adb(app, &["-s", serial, "shell", "ip route"])?;
    let mut ip = parse_wifi_ip_from_route(&route_out.stdout);
    if ip.is_none() {
        if let Ok(addr_out) = run_adb(app, &["-s", serial, "shell", "ip addr show wlan0"]) {
            ip = parse_wifi_ip_from_route(&addr_out.stdout);
        }
    }

    let Some(device_ip) = ip else {
        return Ok(ActionResult::err(
            "Unable to detect device Wi-Fi IP. Please ensure the device is connected to the same Wi-Fi network.",
        ));
    };

    // 2. Enable TCP/IP listening port on device
    let port_str = port.to_string();
    let tcpip_out = run_adb(app, &["-s", serial, "tcpip", &port_str])?;
    if !tcpip_out.success {
        return Ok(ActionResult::err(format!(
            "adb tcpip {port} failed: {}",
            tcpip_out.combined()
        )));
    }

    // 3. Wait for adbd to restart in TCP mode, then connect (with one retry)
    thread::sleep(Duration::from_millis(1200));
    let target = format!("{device_ip}:{port}");
    let mut conn_out = run_adb(app, &["connect", &target])?;
    let mut combined = conn_out.combined();

    if !is_adb_connect_success(conn_out.success, &combined) {
        thread::sleep(Duration::from_millis(900));
        conn_out = run_adb(app, &["connect", &target])?;
        combined = conn_out.combined();
    }

    if is_adb_connect_success(conn_out.success, &combined) {
        Ok(ActionResult::ok_with_data(
            if combined.is_empty() {
                format!("Connected to {target}")
            } else {
                combined
            },
            target,
        ))
    } else {
        Ok(ActionResult::err(format!(
            "TCP/IP enabled on port {port}, but failed to connect to {target}: {combined}"
        )))
    }
}

/// Pair with an Android 11+ wireless debugging endpoint (`adb pair <ip:port> <code>`).
pub fn pair(app: &AppHandle, address: &str, code: &str) -> Result<ActionResult, String> {
    let address = address.trim();
    let code = code.trim();
    if address.is_empty() || code.is_empty() {
        return Ok(ActionResult::err(
            "Pairing address (IP:Port) and pairing code are required",
        ));
    }

    let out = run_adb(app, &["pair", address, code])?;
    let combined = out.combined();
    if is_adb_pair_success(out.success, &combined) {
        Ok(ActionResult::ok_with_data(combined, address))
    } else {
        Ok(ActionResult::err(if combined.is_empty() {
            format!("Pairing failed for {address}")
        } else {
            combined
        }))
    }
}

/// Connect directly to a wireless ADB endpoint (`adb connect <ip:port>`).
pub fn connect(app: &AppHandle, address: &str) -> Result<ActionResult, String> {
    let address = address.trim();
    if address.is_empty() {
        return Ok(ActionResult::err("Target address (IP:Port) is required"));
    }

    let out = run_adb(app, &["connect", address])?;
    let combined = out.combined();
    if is_adb_connect_success(out.success, &combined) {
        Ok(ActionResult::ok_with_data(combined, address))
    } else {
        Ok(ActionResult::err(if combined.is_empty() {
            format!("Failed to connect to {address}")
        } else {
            combined
        }))
    }
}

/// Disconnect a wireless ADB device (`adb disconnect <address>`).
pub fn disconnect(app: &AppHandle, address: &str) -> Result<ActionResult, String> {
    let address = address.trim();
    let out = if address.is_empty() {
        run_adb(app, &["disconnect"])?
    } else {
        run_adb(app, &["disconnect", address])?
    };
    let combined = out.combined();
    if out.success {
        Ok(ActionResult::ok(if combined.is_empty() {
            format!("Disconnected {address}")
        } else {
            combined
        }))
    } else {
        Ok(ActionResult::err(combined))
    }
}

/// Install an APK onto a device (`adb -s <serial> install -r <apk_path>`).
pub fn install_apk(app: &AppHandle, serial: &str, apk_path: &str) -> Result<ActionResult, String> {
    let serial = serial.trim();
    let apk_path = strip_verbatim_prefix(apk_path.trim());
    if serial.is_empty() {
        return Ok(ActionResult::err("No target device selected"));
    }
    if !Path::new(&apk_path).is_file() {
        return Ok(ActionResult::err(format!("APK file not found: {apk_path}")));
    }

    let out = run_adb(app, &["-s", serial, "install", "-r", &apk_path])?;
    let combined = out.combined();
    if out.success && combined.contains("Success") {
        Ok(ActionResult::ok_with_data(
            format!("Installed APK successfully: {combined}"),
            apk_path,
        ))
    } else {
        Ok(ActionResult::err(if combined.is_empty() {
            "APK installation failed".to_string()
        } else {
            combined
        }))
    }
}

/// Push a local file to a remote directory on the Android device.
pub fn push_file(
    app: &AppHandle,
    serial: &str,
    local_path: &str,
    remote_dir: &str,
) -> Result<ActionResult, String> {
    let serial = serial.trim();
    let local_path = strip_verbatim_prefix(local_path.trim());
    if serial.is_empty() {
        return Ok(ActionResult::err("No target device selected"));
    }
    if !Path::new(&local_path).exists() {
        return Ok(ActionResult::err(format!(
            "Local file not found: {local_path}"
        )));
    }
    let remote = if remote_dir.trim().is_empty() {
        "/sdcard/Download/"
    } else {
        remote_dir.trim()
    };

    let out = run_adb(app, &["-s", serial, "push", &local_path, remote])?;
    let combined = out.combined();
    if out.success {
        Ok(ActionResult::ok_with_data(
            if combined.is_empty() {
                format!("Pushed to {remote}")
            } else {
                combined
            },
            remote,
        ))
    } else {
        Ok(ActionResult::err(if combined.is_empty() {
            "File push failed".to_string()
        } else {
            combined
        }))
    }
}

/// Capture a lossless PNG screenshot directly via `adb -s <serial> exec-out screencap -p`.
pub fn screenshot(app: &AppHandle, serial: &str, save_dir: &str) -> Result<ActionResult, String> {
    let serial = serial.trim();
    if serial.is_empty() {
        return Ok(ActionResult::err("No target device selected"));
    }
    let clean_save_dir = strip_verbatim_prefix(save_dir.trim());
    let dir_path = if clean_save_dir.is_empty() {
        PathBuf::from("screenshots")
    } else {
        PathBuf::from(clean_save_dir)
    };
    fs::create_dir_all(&dir_path).map_err(|e| {
        format!(
            "Failed to create screenshot directory {}: {e}",
            dir_path.display()
        )
    })?;

    let bins = resolve_binaries(app);
    let mut cmd = new_adb_command(&bins)?;
    cmd.args(["-s", serial, "exec-out", "screencap", "-p"]);
    let output = cmd
        .output()
        .map_err(|e| format!("Failed to execute adb screencap: {e}"))?;

    if !output.status.success() || output.stdout.len() < 8 {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Ok(ActionResult::err(if stderr.is_empty() {
            "Failed to capture screenshot from device".to_string()
        } else {
            stderr
        }));
    }

    const PNG_MAGIC: &[u8; 8] = b"\x89PNG\r\n\x1a\n";
    if &output.stdout[..8] != PNG_MAGIC {
        return Ok(ActionResult::err(
            "Device returned invalid PNG data during screenshot capture",
        ));
    }

    let safe_serial = sanitize_filename_component(serial);
    let ts = Local::now().format("%Y%m%d_%H%M%S");
    let file_path = dir_path.join(format!("screenshot_{safe_serial}_{ts}.png"));
    fs::write(&file_path, &output.stdout)
        .map_err(|e| format!("Failed to save screenshot {}: {e}", file_path.display()))?;

    let saved = file_path.to_string_lossy().to_string();
    Ok(ActionResult::ok_with_data(
        format!("Screenshot saved to {saved}"),
        saved,
    ))
}

/// Restart the local ADB daemon (`adb kill-server` followed by `adb start-server`).
pub fn restart_server(app: &AppHandle) -> Result<ActionResult, String> {
    let _ = run_adb(app, &["kill-server"]);
    thread::sleep(Duration::from_millis(300));
    let start_out = run_adb(app, &["start-server"])?;
    let combined = start_out.combined();
    if start_out.success {
        Ok(ActionResult::ok(if combined.is_empty() {
            "ADB server restarted successfully".to_string()
        } else {
            combined
        }))
    } else {
        Ok(ActionResult::err(if combined.is_empty() {
            "Failed to start ADB server".to_string()
        } else {
            combined
        }))
    }
}

/// Best-effort `adb kill-server` called only during app exit when `!config.keepAdbOnExit`.
pub fn kill_server(app: &AppHandle) {
    let _ = run_adb(app, &["kill-server"]);
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn round_tenth(ms: f64) -> f64 {
    (ms * 10.0).round() / 10.0
}

fn read_adb_status_or_fail_msg(stream: &mut TcpStream) -> Result<(), String> {
    let mut status = [0u8; 4];
    stream
        .read_exact(&mut status)
        .map_err(|e| format!("ADB daemon read error: {e}"))?;
    if parse_adb_wire_status(&status)? {
        return Ok(());
    }
    let mut len_buf = [0u8; 4];
    let msg = if stream.read_exact(&mut len_buf).is_ok() {
        let len_str = String::from_utf8_lossy(&len_buf);
        let len = usize::from_str_radix(&len_str, 16).unwrap_or(0).min(1024);
        let mut msg_buf = vec![0u8; len];
        if stream.read_exact(&mut msg_buf).is_ok() {
            String::from_utf8_lossy(&msg_buf).to_string()
        } else {
            "ADB FAIL".to_string()
        }
    } else {
        "ADB FAIL".to_string()
    };
    Err(msg)
}

enum DaemonProbeError {
    DaemonUnavailable,
    DeviceError(String),
}

fn probe_adb_daemon_rtt_ms(serial: &str) -> Result<f64, DaemonProbeError> {
    let addr = SocketAddr::from(([127, 0, 0, 1], 5037));
    let timeout = Duration::from_millis(1500);
    let mut stream = TcpStream::connect_timeout(&addr, timeout)
        .map_err(|_| DaemonProbeError::DaemonUnavailable)?;
    let _ = stream.set_read_timeout(Some(timeout));
    let _ = stream.set_write_timeout(Some(timeout));
    let _ = stream.set_nodelay(true);

    // 1. Select device transport (setup only, excluded from RTT measurement)
    let transport_req = format_adb_wire_request(&format!("host:transport:{serial}"));
    stream
        .write_all(&transport_req)
        .map_err(|e| DaemonProbeError::DeviceError(format!("Failed to select transport: {e}")))?;
    read_adb_status_or_fail_msg(&mut stream).map_err(DaemonProbeError::DeviceError)?;

    // 2. Time round-trip `shell:echo 1` over the already-selected ADB transport
    let shell_req = format_adb_wire_request("shell:echo 1");
    let t0 = Instant::now();
    stream
        .write_all(&shell_req)
        .map_err(|e| DaemonProbeError::DeviceError(format!("Failed to send shell probe: {e}")))?;
    read_adb_status_or_fail_msg(&mut stream).map_err(DaemonProbeError::DeviceError)?;

    let mut reply = [0u8; 64];
    let n = stream
        .read(&mut reply)
        .map_err(|e| DaemonProbeError::DeviceError(format!("Failed to read shell reply: {e}")))?;
    let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
    if n == 0 {
        return Err(DaemonProbeError::DeviceError(
            "Empty shell reply from device".to_string(),
        ));
    }
    Ok(round_tenth(elapsed_ms))
}

fn probe_wifi_tcp_rtt_ms(serial: &str) -> Option<f64> {
    let addr_str = extract_wifi_socket_addr(serial)?;
    let sock_addr: SocketAddr = addr_str.parse().ok()?;
    let t0 = Instant::now();
    let stream = TcpStream::connect_timeout(&sock_addr, Duration::from_millis(800)).ok()?;
    let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
    drop(stream);
    Some(round_tenth(elapsed_ms))
}

/// Measure zero-spawn-overhead ADB transport RTT directly via local ADB daemon TCP (`127.0.0.1:5037`),
/// plus pure TCP connect RTT for Wi-Fi (`ip:port`) serials, with timed `adb.exe` fallback only if
/// the local ADB daemon isn't running yet.
pub fn measure_device_latency(app: &AppHandle, serial: &str) -> Result<LatencySnapshot, String> {
    let serial_trimmed = serial.trim();
    let ts = now_ms();
    if serial_trimmed.is_empty() {
        return Ok(LatencySnapshot {
            serial: String::new(),
            rtt_ms: None,
            tcp_rtt_ms: None,
            timestamp: ts,
            ok: false,
            error: Some("Device serial is required".to_string()),
        });
    }

    let tcp_rtt_ms = probe_wifi_tcp_rtt_ms(serial_trimmed);

    match probe_adb_daemon_rtt_ms(serial_trimmed) {
        Ok(rtt_ms) => Ok(LatencySnapshot {
            serial: serial_trimmed.to_string(),
            rtt_ms: Some(rtt_ms),
            tcp_rtt_ms,
            timestamp: now_ms(),
            ok: true,
            error: None,
        }),
        Err(DaemonProbeError::DeviceError(err)) => Ok(LatencySnapshot {
            serial: serial_trimmed.to_string(),
            rtt_ms: None,
            tcp_rtt_ms,
            timestamp: now_ms(),
            ok: false,
            error: Some(err),
        }),
        Err(DaemonProbeError::DaemonUnavailable) => {
            // Daemon not running yet: fallback once to timed adb.exe (which also starts the daemon)
            let t0 = Instant::now();
            match run_adb(app, &["-s", serial_trimmed, "shell", "echo", "1"]) {
                Ok(out) if out.success => {
                    let fallback_ms = round_tenth(t0.elapsed().as_secs_f64() * 1000.0);
                    Ok(LatencySnapshot {
                        serial: serial_trimmed.to_string(),
                        rtt_ms: Some(fallback_ms),
                        tcp_rtt_ms,
                        timestamp: now_ms(),
                        ok: true,
                        error: None,
                    })
                }
                Ok(out) => Ok(LatencySnapshot {
                    serial: serial_trimmed.to_string(),
                    rtt_ms: None,
                    tcp_rtt_ms,
                    timestamp: now_ms(),
                    ok: false,
                    error: Some(out.combined()),
                }),
                Err(err) => Ok(LatencySnapshot {
                    serial: serial_trimmed.to_string(),
                    rtt_ms: None,
                    tcp_rtt_ms,
                    timestamp: now_ms(),
                    ok: false,
                    error: Some(err),
                }),
            }
        }
    }
}
