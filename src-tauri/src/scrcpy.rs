use crate::adb;
use crate::binaries::{new_scrcpy_command, resolve_binaries};
use crate::overlay;
use adb_screen_core::{
    build_scrcpy_command_args, estimate_end_to_end_latency_ms, format_command_preview,
    parse_scrcpy_apps, parse_scrcpy_cameras, parse_scrcpy_displays, parse_scrcpy_encoders,
    parse_scrcpy_fps_line, strip_verbatim_prefix, ActionResult, CameraList, DeviceApp, DisplayList,
    EncoderList, SessionInfo, SessionLogEvent, SessionMetricsEvent, SessionStatusEvent,
    StartSessionRequest,
};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::Path;
use std::process::{Child, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

static NEXT_SESSION_SEQ: AtomicU64 = AtomicU64::new(1);

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn emit_log(app: &AppHandle, session_id: &str, stream: &str, line: impl Into<String>) {
    let payload = SessionLogEvent {
        session_id: session_id.to_string(),
        timestamp: now_ms(),
        stream: stream.to_string(),
        line: line.into(),
    };
    let _ = app.emit("session-log", payload);
}

fn emit_status(app: &AppHandle, session: &SessionInfo) {
    let payload = SessionStatusEvent {
        session_id: session.id.clone(),
        id: session.id.clone(),
        status: session.status.clone(),
        exit_code: session.exit_code,
        session: session.clone(),
    };
    let _ = app.emit("session-status", payload);
}

#[derive(Debug, Clone)]
struct SessionTelemetry {
    rtt_ms: Option<f64>,
    tcp_rtt_ms: Option<f64>,
    fps: Option<f64>,
    skipped_frames: Option<u32>,
    video_buffer_ms: u32,
    audio_buffer_ms: u32,
}

fn emit_metrics(
    app: &AppHandle,
    session_id: &str,
    serial: Option<&str>,
    telemetry: &SessionTelemetry,
    latest_metrics: &Arc<Mutex<Option<SessionMetricsEvent>>>,
) {
    let estimated = estimate_end_to_end_latency_ms(
        telemetry.rtt_ms,
        telemetry.fps,
        telemetry.video_buffer_ms,
    );
    let payload = SessionMetricsEvent {
        session_id: session_id.to_string(),
        serial: serial.map(ToString::to_string),
        timestamp: now_ms(),
        rtt_ms: telemetry.rtt_ms,
        tcp_rtt_ms: telemetry.tcp_rtt_ms,
        fps: telemetry.fps,
        skipped_frames: telemetry.skipped_frames,
        video_buffer_ms: telemetry.video_buffer_ms,
        audio_buffer_ms: telemetry.audio_buffer_ms,
        estimated_end_to_end_ms: estimated,
    };
    if let Ok(mut slot) = latest_metrics.lock() {
        *slot = Some(payload.clone());
    }
    let _ = app.emit("session-metrics", payload);
}

struct ManagedSession {
    info: SessionInfo,
    child: Arc<Mutex<Option<Child>>>,
    finalized: Arc<AtomicBool>,
    overlay_stop: Arc<AtomicBool>,
    latest_metrics: Arc<Mutex<Option<SessionMetricsEvent>>>,
}

#[derive(Default)]
pub struct SessionManager {
    sessions: Arc<Mutex<HashMap<String, ManagedSession>>>,
}

impl SessionManager {
    pub fn new() -> Self {
        Self::default()
    }

    /// Spawn a new `scrcpy.exe` session with live stdout/stderr streaming, telemetry,
    /// optional native Win32 titlebar overlay, and exit monitoring.
    pub fn start_session(
        &self,
        app: &AppHandle,
        req: StartSessionRequest,
        show_titlebar_overlay: bool,
    ) -> Result<SessionInfo, String> {
        let mut options = req.options.clone();
        if let Some(new_disp) = req.override_new_display {
            options.new_display_enabled = new_disp;
            if new_disp {
                options.video_enabled = true;
                options.video_source = "display".to_string();
            }
        }

        let label = if req.device_label.trim().is_empty() {
            req.serial
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("Default Device")
                .to_string()
        } else {
            req.device_label.trim().to_string()
        };

        let clean_record_dir = strip_verbatim_prefix(&req.record_dir);
        let built = build_scrcpy_command_args(
            req.serial.as_deref(),
            &options,
            &clean_record_dir,
            Some(&label),
            req.otg_mode,
            req.override_start_app.as_deref(),
            None,
        )?;

        if let Some(ref rec_path) = built.record_file {
            if let Some(parent) = Path::new(rec_path).parent() {
                if !parent.as_os_str().is_empty() {
                    fs::create_dir_all(parent).map_err(|e| {
                        format!(
                            "Failed to create recording directory {}: {e}",
                            parent.display()
                        )
                    })?;
                }
            }
        }

        let bins = resolve_binaries(app);
        let mut cmd = new_scrcpy_command(&bins)?;
        cmd.args(&built.args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to launch scrcpy.exe: {e}"))?;

        let pid = child.id();
        let started_at = now_ms();
        let seq = NEXT_SESSION_SEQ.fetch_add(1, Ordering::Relaxed);
        let session_id = format!("sess-{started_at}-{seq}");
        let command_preview = format_command_preview(&built.args);

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        let info = SessionInfo {
            id: session_id.clone(),
            serial: req.serial.filter(|s| !s.trim().is_empty()),
            device_label: label,
            mode: built.mode,
            command_preview: command_preview.clone(),
            args: built.args,
            started_at,
            pid,
            record_file: built.record_file,
            status: "running".to_string(),
            exit_code: None,
        };

        let child_arc = Arc::new(Mutex::new(Some(child)));
        let finalized = Arc::new(AtomicBool::new(false));
        let overlay_stop = Arc::new(AtomicBool::new(false));
        let latest_metrics = Arc::new(Mutex::new(None));
        let telemetry = Arc::new(Mutex::new(SessionTelemetry {
            rtt_ms: None,
            tcp_rtt_ms: None,
            fps: None,
            skipped_frames: None,
            video_buffer_ms: if options.video_enabled {
                options.video_buffer
            } else {
                0
            },
            audio_buffer_ms: if options.audio_enabled {
                options.audio_buffer
            } else {
                0
            },
        }));

        {
            let mut guard = self
                .sessions
                .lock()
                .map_err(|_| "Session registry lock poisoned".to_string())?;
            guard.insert(
                session_id.clone(),
                ManagedSession {
                    info: info.clone(),
                    child: Arc::clone(&child_arc),
                    finalized: Arc::clone(&finalized),
                    overlay_stop: Arc::clone(&overlay_stop),
                    latest_metrics: Arc::clone(&latest_metrics),
                },
            );
        }

        emit_log(
            app,
            &session_id,
            "system",
            format!("Started (PID {pid}): {command_preview}"),
        );
        emit_status(app, &info);

        if show_titlebar_overlay
            && !req.otg_mode
            && options.video_enabled
            && !options.no_video_playback
        {
            let fallback_title = if !options.window_title.trim().is_empty() {
                options.window_title.trim().to_string()
            } else {
                info.device_label.clone()
            };
            overlay::spawn_titlebar_overlay(
                app.clone(),
                session_id.clone(),
                pid,
                fallback_title,
                Arc::clone(&overlay_stop),
            );
        }

        if let Some(out) = stdout {
            spawn_pipe_reader(
                app.clone(),
                session_id.clone(),
                info.serial.clone(),
                "stdout",
                out,
                Arc::clone(&telemetry),
                Arc::clone(&latest_metrics),
            );
        }
        if let Some(err) = stderr {
            spawn_pipe_reader(
                app.clone(),
                session_id.clone(),
                info.serial.clone(),
                "stderr",
                err,
                Arc::clone(&telemetry),
                Arc::clone(&latest_metrics),
            );
        }

        // Spawn lightweight per-session RTT telemetry thread (stops cleanly on session exit)
        if !req.otg_mode {
            if let Some(target_serial) = info.serial.clone() {
                let app_metrics = app.clone();
                let metrics_id = session_id.clone();
                let metrics_finalized = Arc::clone(&finalized);
                let metrics_telemetry = Arc::clone(&telemetry);
                let metrics_cache = Arc::clone(&latest_metrics);
                let _ = thread::Builder::new()
                    .name(format!("scrcpy-metrics-{seq}"))
                    .spawn(move || {
                        // Brief warm-up before first RTT probe
                        for _ in 0..3 {
                            if metrics_finalized.load(Ordering::Relaxed) {
                                return;
                            }
                            thread::sleep(Duration::from_millis(120));
                        }

                        while !metrics_finalized.load(Ordering::Relaxed) {
                            if let Ok(snap) =
                                adb::measure_device_latency(&app_metrics, &target_serial)
                            {
                                if metrics_finalized.load(Ordering::Relaxed) {
                                    break;
                                }
                                if snap.ok || snap.tcp_rtt_ms.is_some() {
                                    let snapshot_copy = {
                                        if let Ok(mut guard) = metrics_telemetry.lock() {
                                            if snap.rtt_ms.is_some() {
                                                guard.rtt_ms = snap.rtt_ms;
                                            }
                                            if snap.tcp_rtt_ms.is_some() {
                                                guard.tcp_rtt_ms = snap.tcp_rtt_ms;
                                            }
                                            Some(guard.clone())
                                        } else {
                                            None
                                        }
                                    };
                                    if let Some(t) = snapshot_copy {
                                        emit_metrics(
                                            &app_metrics,
                                            &metrics_id,
                                            Some(&target_serial),
                                            &t,
                                            &metrics_cache,
                                        );
                                    }
                                }
                            }

                            // 1500ms interval split into 150ms slices for fast exit on stop
                            for _ in 0..10 {
                                if metrics_finalized.load(Ordering::Relaxed) {
                                    return;
                                }
                                thread::sleep(Duration::from_millis(150));
                            }
                        }
                    });
            }
        }

        // Waiter thread polls try_wait() with short locks so stop_session can never deadlock
        let app_wait = app.clone();
        let sessions_arc = Arc::clone(&self.sessions);
        let wait_id = session_id.clone();
        let wait_child = Arc::clone(&child_arc);
        let wait_finalized = Arc::clone(&finalized);
        let wait_overlay_stop = Arc::clone(&overlay_stop);

        let _ = thread::Builder::new()
            .name(format!("scrcpy-wait-{seq}"))
            .spawn(move || loop {
                let exit_outcome = {
                    let Ok(mut slot) = wait_child.lock() else {
                        break;
                    };
                    match slot.as_mut() {
                        Some(proc) => match proc.try_wait() {
                            Ok(Some(status)) => {
                                *slot = None;
                                Some(status.code())
                            }
                            Ok(None) => None,
                            Err(_) => {
                                *slot = None;
                                Some(None)
                            }
                        },
                        None => {
                            // Already stopped and reaped by stop_session
                            break;
                        }
                    }
                };

                if let Some(code) = exit_outcome {
                    overlay::stop_overlay(&app_wait, &wait_overlay_stop, &wait_id);
                    if !wait_finalized.swap(true, Ordering::SeqCst) {
                        let updated = {
                            if let Ok(mut guard) = sessions_arc.lock() {
                                if let Some(entry) = guard.get_mut(&wait_id) {
                                    entry.info.status = "exited".to_string();
                                    entry.info.exit_code = code;
                                    Some(entry.info.clone())
                                } else {
                                    None
                                }
                            } else {
                                None
                            }
                        };

                        if let Some(sess) = updated {
                            let code_label = code
                                .map(|c| c.to_string())
                                .unwrap_or_else(|| "terminated".to_string());
                            emit_log(
                                &app_wait,
                                &wait_id,
                                "system",
                                format!("Session exited (code: {code_label})"),
                            );
                            emit_status(&app_wait, &sess);
                        }
                    }
                    break;
                }

                thread::sleep(Duration::from_millis(120));
            });

        Ok(info)
    }

    /// Terminate a single running scrcpy session cleanly.
    pub fn stop_session(
        &self,
        app: &AppHandle,
        session_id: &str,
    ) -> Result<ActionResult, String> {
        let targets = {
            let guard = self
                .sessions
                .lock()
                .map_err(|_| "Session registry lock poisoned".to_string())?;
            guard.get(session_id).map(|m| {
                (
                    Arc::clone(&m.child),
                    Arc::clone(&m.finalized),
                    Arc::clone(&m.overlay_stop),
                )
            })
        };

        let Some((child_arc, finalized, overlay_stop)) = targets else {
            return Ok(ActionResult::err(format!(
                "Session `{session_id}` not found"
            )));
        };

        overlay::stop_overlay(app, &overlay_stop, session_id);

        let mut exit_code = None;
        let mut killed_running = false;
        if let Ok(mut slot) = child_arc.lock() {
            if let Some(mut proc) = slot.take() {
                killed_running = true;
                let _ = proc.kill();
                if let Ok(status) = proc.wait() {
                    exit_code = status.code();
                }
            }
        }

        if !finalized.swap(true, Ordering::SeqCst) {
            let updated = {
                if let Ok(mut guard) = self.sessions.lock() {
                    if let Some(entry) = guard.get_mut(session_id) {
                        entry.info.status = "exited".to_string();
                        entry.info.exit_code = exit_code;
                        Some(entry.info.clone())
                    } else {
                        None
                    }
                } else {
                    None
                }
            };

            if let Some(sess) = updated {
                emit_log(app, session_id, "system", "Session stopped by user");
                emit_status(app, &sess);
            }
        }

        if killed_running {
            Ok(ActionResult::ok_with_data(
                format!("Stopped session {session_id}"),
                session_id,
            ))
        } else {
            Ok(ActionResult::ok_with_data(
                format!("Session {session_id} had already exited"),
                session_id,
            ))
        }
    }

    /// Terminate all running scrcpy sessions managed by ADB Screen.
    pub fn stop_all(&self, app: &AppHandle) -> ActionResult {
        let running_ids: Vec<String> = {
            match self.sessions.lock() {
                Ok(guard) => guard
                    .values()
                    .filter(|s| s.info.status == "running")
                    .map(|s| s.info.id.clone())
                    .collect(),
                Err(_) => Vec::new(),
            }
        };

        let mut stopped = 0usize;
        for id in running_ids {
            if let Ok(res) = self.stop_session(app, &id) {
                if res.ok {
                    stopped += 1;
                }
            }
        }

        ActionResult::ok_with_data(
            format!("Stopped {stopped} active scrcpy session(s)"),
            stopped.to_string(),
        )
    }

    /// Close any open titlebar overlay windows without stopping running scrcpy sessions.
    pub fn stop_all_overlays(&self, app: &AppHandle) {
        let items: Vec<(String, Arc<AtomicBool>)> = {
            match self.sessions.lock() {
                Ok(guard) => guard
                    .values()
                    .map(|m| (m.info.id.clone(), Arc::clone(&m.overlay_stop)))
                    .collect(),
                Err(_) => Vec::new(),
            }
        };
        for (id, stop_flag) in items {
            overlay::stop_overlay(app, &stop_flag, &id);
        }
    }

    /// Return the latest cached telemetry snapshot for a session (used by late-mounting overlays).
    pub fn get_metrics_snapshot(
        &self,
        session_id: &str,
    ) -> Result<Option<SessionMetricsEvent>, String> {
        let cache_arc = {
            let guard = self
                .sessions
                .lock()
                .map_err(|_| "Session registry lock poisoned".to_string())?;
            guard
                .get(session_id)
                .map(|m| Arc::clone(&m.latest_metrics))
        };
        let Some(cache) = cache_arc else {
            return Ok(None);
        };
        let guard = cache
            .lock()
            .map_err(|_| "Metrics cache lock poisoned".to_string())?;
        Ok(guard.clone())
    }

    /// Return all known sessions (running and recently exited), ordered newest first.
    pub fn list_sessions(&self) -> Result<Vec<SessionInfo>, String> {
        let guard = self
            .sessions
            .lock()
            .map_err(|_| "Session registry lock poisoned".to_string())?;
        let mut list: Vec<SessionInfo> = guard.values().map(|m| m.info.clone()).collect();
        list.sort_by_key(|a| std::cmp::Reverse(a.started_at));
        Ok(list)
    }
}

fn spawn_pipe_reader<R: Read + Send + 'static>(
    app: AppHandle,
    session_id: String,
    serial: Option<String>,
    stream: &'static str,
    pipe: R,
    telemetry: Arc<Mutex<SessionTelemetry>>,
    latest_metrics: Arc<Mutex<Option<SessionMetricsEvent>>>,
) {
    let _ = thread::Builder::new()
        .name(format!("scrcpy-{stream}"))
        .spawn(move || {
            let mut reader = BufReader::new(pipe);
            let mut buf = Vec::with_capacity(256);
            loop {
                buf.clear();
                match reader.read_until(b'\n', &mut buf) {
                    Ok(0) => break,
                    Ok(_) => {
                        let line = String::from_utf8_lossy(&buf)
                            .trim_end_matches(&['\r', '\n'][..])
                            .to_string();
                        if !line.is_empty() {
                            emit_log(&app, &session_id, stream, &line);
                            if let Some((fps, skipped)) = parse_scrcpy_fps_line(&line) {
                                let snapshot = {
                                    if let Ok(mut guard) = telemetry.lock() {
                                        guard.fps = Some(fps);
                                        guard.skipped_frames = Some(skipped);
                                        Some(guard.clone())
                                    } else {
                                        None
                                    }
                                };
                                if let Some(t) = snapshot {
                                    emit_metrics(
                                        &app,
                                        &session_id,
                                        serial.as_deref(),
                                        &t,
                                        &latest_metrics,
                                    );
                                }
                            }
                        }
                    }
                    Err(_) => break,
                }
            }
        });
}

fn run_scrcpy_query(app: &AppHandle, serial: &str, flag: &str) -> Result<String, String> {
    let serial = serial.trim();
    if serial.is_empty() {
        return Err("Device serial is required".to_string());
    }
    let bins = resolve_binaries(app);
    let mut cmd = new_scrcpy_command(&bins)?;
    cmd.args(["-s", serial, flag]);
    let output = cmd
        .output()
        .map_err(|e| format!("Failed to run scrcpy {flag}: {e}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    let combined = match (stdout.trim(), stderr.trim()) {
        ("", "") => String::new(),
        (out, "") => out.to_string(),
        ("", err) => err.to_string(),
        (out, err) => format!("{out}\n{err}"),
    };

    if !output.status.success() && combined.is_empty() {
        return Err(format!("scrcpy {flag} exited with failure"));
    }

    Ok(combined)
}

pub fn list_device_apps(app: &AppHandle, serial: &str) -> Result<Vec<DeviceApp>, String> {
    let raw = run_scrcpy_query(app, serial, "--list-apps")?;
    Ok(parse_scrcpy_apps(&raw))
}

pub fn list_device_encoders(app: &AppHandle, serial: &str) -> Result<EncoderList, String> {
    let raw = run_scrcpy_query(app, serial, "--list-encoders")?;
    Ok(parse_scrcpy_encoders(&raw))
}

pub fn list_device_cameras(app: &AppHandle, serial: &str) -> Result<CameraList, String> {
    let raw = run_scrcpy_query(app, serial, "--list-cameras")?;
    Ok(parse_scrcpy_cameras(&raw))
}

pub fn list_device_displays(app: &AppHandle, serial: &str) -> Result<DisplayList, String> {
    let raw = run_scrcpy_query(app, serial, "--list-displays")?;
    Ok(parse_scrcpy_displays(&raw))
}
