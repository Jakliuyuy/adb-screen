use crate::paths::strip_verbatim_prefix;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub const APP_VERSION: &str = "1.0.3";
pub const SCRCPY_VERSION: &str = "5.0.1";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub app_version: String,
    pub scrcpy_version: String,
    pub is_portable: bool,
    pub config_path: String,
    pub scrcpy_dir: String,
    pub default_record_dir: String,
    pub default_screenshot_dir: String,
    pub scrcpy_available: bool,
    pub adb_available: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_true")]
    pub close_to_tray: bool,
    #[serde(default = "default_true")]
    pub keep_adb_on_exit: bool,
    #[serde(default = "default_true")]
    pub show_titlebar_overlay: bool,
    #[serde(default)]
    pub record_dir: String,
    #[serde(default)]
    pub screenshot_dir: String,
    #[serde(default = "default_push_target")]
    pub push_target: String,
    #[serde(default = "default_active_preset_id")]
    pub active_preset_id: String,
    #[serde(default = "builtin_presets")]
    pub presets: Vec<Preset>,
    #[serde(default)]
    pub devices: HashMap<String, DeviceMemory>,
    #[serde(default)]
    pub wifi_history: Vec<WifiHistoryEntry>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            language: default_language(),
            theme: default_theme(),
            close_to_tray: true,
            keep_adb_on_exit: true,
            show_titlebar_overlay: true,
            record_dir: String::new(),
            screenshot_dir: String::new(),
            push_target: default_push_target(),
            active_preset_id: default_active_preset_id(),
            presets: builtin_presets(),
            devices: HashMap::new(),
            wifi_history: Vec::new(),
        }
    }
}

impl AppConfig {
    pub fn default_with_dirs(record_dir: String, screenshot_dir: String) -> Self {
        Self {
            record_dir,
            screenshot_dir,
            ..Self::default()
        }
    }

    /// Ensure essential defaults (built-in presets, media dirs, push target) are populated
    /// when loading an older or partial config file, and strip any Windows `\\?\` verbatim prefixes.
    pub fn normalize(mut self, default_record_dir: &str, default_screenshot_dir: &str) -> Self {
        self.record_dir = strip_verbatim_prefix(self.record_dir.trim());
        self.screenshot_dir = strip_verbatim_prefix(self.screenshot_dir.trim());
        if self.record_dir.is_empty() {
            self.record_dir = strip_verbatim_prefix(default_record_dir);
        }
        if self.screenshot_dir.is_empty() {
            self.screenshot_dir = strip_verbatim_prefix(default_screenshot_dir);
        }
        if self.push_target.trim().is_empty() {
            self.push_target = default_push_target();
        }
        // Preserve ALL user-customized presets (including edits to built-in presets!),
        // only adding missing built-in presets by ID.
        if self.presets.is_empty() {
            self.presets = builtin_presets();
        } else {
            for builtin in builtin_presets() {
                if !self.presets.iter().any(|p| p.id == builtin.id) {
                    self.presets.push(builtin);
                }
            }
        }
        if self.active_preset_id.trim().is_empty()
            || !self.presets.iter().any(|p| p.id == self.active_preset_id)
        {
            self.active_preset_id = self
                .presets
                .first()
                .map(|p| p.id.clone())
                .unwrap_or_else(default_active_preset_id);
        }
        self
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Preset {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub builtin: bool,
    #[serde(default)]
    pub options: ScrcpyOptions,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeviceMemory {
    pub serial: String,
    #[serde(default)]
    pub alias: String,
    #[serde(default)]
    pub preset_id: Option<String>,
    #[serde(default)]
    pub last_wifi_address: Option<String>,
    #[serde(default)]
    pub last_seen: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WifiHistoryEntry {
    pub address: String,
    #[serde(default)]
    pub alias: Option<String>,
    #[serde(default)]
    pub last_connected: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScrcpyOptions {
    // Video
    #[serde(default = "default_true")]
    pub video_enabled: bool,
    #[serde(default = "default_video_source")]
    pub video_source: String,
    #[serde(default)]
    pub display_id: String,
    #[serde(default)]
    pub max_size: u32,
    #[serde(default)]
    pub max_fps: u32,
    #[serde(default = "default_video_bit_rate")]
    pub video_bit_rate: String,
    #[serde(default = "default_video_codec")]
    pub video_codec: String,
    #[serde(default)]
    pub video_encoder: String,
    #[serde(default = "default_hwdec")]
    pub hwdec: String,
    #[serde(default = "default_min_size_alignment")]
    pub min_size_alignment: u32,
    #[serde(default)]
    pub ignore_video_encoder_constraints: bool,
    #[serde(default)]
    pub no_downsize_on_error: bool,
    #[serde(default)]
    pub video_buffer: u32,
    #[serde(default)]
    pub crop: String,
    #[serde(default)]
    pub capture_orientation: String,
    #[serde(default)]
    pub display_orientation: String,

    // Audio
    #[serde(default = "default_true")]
    pub audio_enabled: bool,
    #[serde(default = "default_audio_source")]
    pub audio_source: String,
    #[serde(default)]
    pub audio_dup: bool,
    #[serde(default = "default_audio_codec")]
    pub audio_codec: String,
    #[serde(default = "default_audio_bit_rate")]
    pub audio_bit_rate: String,
    #[serde(default)]
    pub audio_encoder: String,
    #[serde(default = "default_audio_buffer")]
    pub audio_buffer: u32,
    #[serde(default)]
    pub no_audio_playback: bool,

    // Virtual Display & App Launch
    #[serde(default)]
    pub new_display_enabled: bool,
    #[serde(default)]
    pub new_display_spec: String,
    #[serde(default)]
    pub flex_display: bool,
    #[serde(default = "default_render_fit")]
    pub render_fit: String,
    #[serde(default)]
    pub display_ime_policy: String,
    #[serde(default = "default_true")]
    pub vd_destroy_content: bool,
    #[serde(default = "default_true")]
    pub vd_system_decorations: bool,
    #[serde(default)]
    pub start_app: String,

    // Control, Power & Window
    #[serde(default)]
    pub no_control: bool,
    #[serde(default = "default_sdk")]
    pub keyboard_mode: String,
    #[serde(default = "default_sdk")]
    pub mouse_mode: String,
    #[serde(default = "default_disabled")]
    pub gamepad_mode: String,
    #[serde(default)]
    pub prefer_text: bool,
    #[serde(default)]
    pub raw_key_events: bool,
    #[serde(default)]
    pub no_key_repeat: bool,
    #[serde(default)]
    pub shortcut_mod: String,
    #[serde(default)]
    pub turn_screen_off: bool,
    #[serde(default)]
    pub stay_awake: bool,
    #[serde(default)]
    pub keep_active: bool,
    #[serde(default)]
    pub power_off_on_close: bool,
    #[serde(default)]
    pub no_power_on: bool,
    #[serde(default)]
    pub show_touches: bool,
    #[serde(default)]
    pub always_on_top: bool,
    #[serde(default)]
    pub window_borderless: bool,
    #[serde(default)]
    pub fullscreen: bool,
    #[serde(default)]
    pub window_title: String,
    #[serde(default)]
    pub no_window_aspect_ratio_lock: bool,
    #[serde(default)]
    pub no_clipboard_autosync: bool,
    #[serde(default)]
    pub no_cleanup: bool,

    // Camera
    #[serde(default)]
    pub camera_facing: String,
    #[serde(default)]
    pub camera_id: String,
    #[serde(default)]
    pub camera_size: String,
    #[serde(default)]
    pub camera_ar: String,
    #[serde(default)]
    pub camera_fps: u32,
    #[serde(default)]
    pub camera_high_speed: bool,

    // Recording
    #[serde(default)]
    pub record_enabled: bool,
    #[serde(default = "default_record_format")]
    pub record_format: String,
    #[serde(default)]
    pub no_video_playback: bool,
    #[serde(default = "default_true")]
    pub print_fps: bool,

    // Advanced
    #[serde(default)]
    pub force_adb_forward: bool,
    #[serde(default)]
    pub extra_args: String,
}

impl Default for ScrcpyOptions {
    fn default() -> Self {
        Self {
            video_enabled: true,
            video_source: default_video_source(),
            display_id: String::new(),
            max_size: 0,
            max_fps: 0,
            video_bit_rate: default_video_bit_rate(),
            video_codec: default_video_codec(),
            video_encoder: String::new(),
            hwdec: default_hwdec(),
            min_size_alignment: default_min_size_alignment(),
            ignore_video_encoder_constraints: false,
            no_downsize_on_error: false,
            video_buffer: 0,
            crop: String::new(),
            capture_orientation: String::new(),
            display_orientation: String::new(),

            audio_enabled: true,
            audio_source: default_audio_source(),
            audio_dup: false,
            audio_codec: default_audio_codec(),
            audio_bit_rate: default_audio_bit_rate(),
            audio_encoder: String::new(),
            audio_buffer: default_audio_buffer(),
            no_audio_playback: false,

            new_display_enabled: false,
            new_display_spec: String::new(),
            flex_display: false,
            render_fit: default_render_fit(),
            display_ime_policy: String::new(),
            vd_destroy_content: true,
            vd_system_decorations: true,
            start_app: String::new(),

            no_control: false,
            keyboard_mode: default_sdk(),
            mouse_mode: default_sdk(),
            gamepad_mode: default_disabled(),
            prefer_text: false,
            raw_key_events: false,
            no_key_repeat: false,
            shortcut_mod: String::new(),
            turn_screen_off: false,
            stay_awake: false,
            keep_active: false,
            power_off_on_close: false,
            no_power_on: false,
            show_touches: false,
            always_on_top: false,
            window_borderless: false,
            fullscreen: false,
            window_title: String::new(),
            no_window_aspect_ratio_lock: false,
            no_clipboard_autosync: false,
            no_cleanup: false,

            camera_facing: String::new(),
            camera_id: String::new(),
            camera_size: String::new(),
            camera_ar: String::new(),
            camera_fps: 0,
            camera_high_speed: false,

            record_enabled: false,
            record_format: default_record_format(),
            no_video_playback: false,
            print_fps: true,

            force_adb_forward: false,
            extra_args: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    pub serial: String,
    pub state: String,
    pub transport: String,
    pub model: String,
    pub product: String,
    pub android_version: String,
    pub sdk_int: String,
    pub resolution: String,
    pub battery: Option<u8>,
    pub wifi_ip: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ActionResult {
    pub ok: bool,
    pub message: String,
    pub data: Option<String>,
}

impl ActionResult {
    pub fn ok(message: impl Into<String>) -> Self {
        Self {
            ok: true,
            message: message.into(),
            data: None,
        }
    }

    pub fn ok_with_data(message: impl Into<String>, data: impl Into<String>) -> Self {
        Self {
            ok: true,
            message: message.into(),
            data: Some(data.into()),
        }
    }

    pub fn err(message: impl Into<String>) -> Self {
        Self {
            ok: false,
            message: message.into(),
            data: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StartSessionRequest {
    #[serde(default)]
    pub serial: Option<String>,
    #[serde(default)]
    pub device_label: String,
    #[serde(default)]
    pub options: ScrcpyOptions,
    #[serde(default)]
    pub record_dir: String,
    #[serde(default)]
    pub otg_mode: bool,
    #[serde(default)]
    pub override_start_app: Option<String>,
    #[serde(default)]
    pub override_new_display: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SessionInfo {
    pub id: String,
    pub serial: Option<String>,
    pub device_label: String,
    pub mode: String,
    pub command_preview: String,
    pub args: Vec<String>,
    pub started_at: u64,
    pub pid: u32,
    pub record_file: Option<String>,
    pub status: String,
    pub exit_code: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SessionLogEvent {
    pub session_id: String,
    pub timestamp: u64,
    pub stream: String,
    pub line: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SessionStatusEvent {
    pub session_id: String,
    pub id: String,
    pub status: String,
    pub exit_code: Option<i32>,
    pub session: SessionInfo,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LatencySnapshot {
    pub serial: String,
    pub rtt_ms: Option<f64>,
    pub tcp_rtt_ms: Option<f64>,
    pub timestamp: u64,
    pub ok: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SessionMetricsEvent {
    pub session_id: String,
    pub serial: Option<String>,
    pub timestamp: u64,
    pub rtt_ms: Option<f64>,
    pub tcp_rtt_ms: Option<f64>,
    pub fps: Option<f64>,
    pub skipped_frames: Option<u32>,
    pub video_buffer_ms: u32,
    pub audio_buffer_ms: u32,
    pub estimated_end_to_end_ms: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeviceApp {
    pub name: String,
    pub package_name: String,
    pub is_system: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EncoderEntry {
    pub codec: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EncoderList {
    pub video: Vec<EncoderEntry>,
    pub audio: Vec<EncoderEntry>,
    pub raw: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CameraList {
    pub cameras: Vec<String>,
    pub raw: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DisplayList {
    pub displays: Vec<String>,
    pub raw: String,
}

pub fn builtin_presets() -> Vec<Preset> {
    vec![
        Preset {
            id: "balanced".to_string(),
            name: "均衡日常 / Balanced".to_string(),
            description: "1080p+ 60fps H.264 8M，兼顾画质、流畅度与兼容性".to_string(),
            builtin: true,
            options: ScrcpyOptions {
                max_fps: 60,
                video_bit_rate: "8M".to_string(),
                video_codec: "h264".to_string(),
                stay_awake: true,
                ..ScrcpyOptions::default()
            },
        },
        Preset {
            id: "gaming".to_string(),
            name: "高帧游戏 120fps / Gaming".to_string(),
            description: "120fps H.265 16M + D3D11VA 硬解 + 防休眠低延迟".to_string(),
            builtin: true,
            options: ScrcpyOptions {
                max_fps: 120,
                video_bit_rate: "16M".to_string(),
                video_codec: "h265".to_string(),
                hwdec: "d3d11va".to_string(),
                audio_buffer: 30,
                turn_screen_off: false,
                stay_awake: true,
                keep_active: true,
                keyboard_mode: "uhid".to_string(),
                ..ScrcpyOptions::default()
            },
        },
        Preset {
            id: "office".to_string(),
            name: "低延迟办公 / Office".to_string(),
            description: "1600px 60fps + 窗口置顶 + 优先文本输入，适合桌面协同".to_string(),
            builtin: true,
            options: ScrcpyOptions {
                max_size: 1600,
                max_fps: 60,
                video_bit_rate: "6M".to_string(),
                video_codec: "h264".to_string(),
                turn_screen_off: false,
                stay_awake: true,
                always_on_top: true,
                prefer_text: true,
                ..ScrcpyOptions::default()
            },
        },
        Preset {
            id: "flex-desktop".to_string(),
            name: "弹性桌面虚拟屏 / Flex Desktop".to_string(),
            description: "scrcpy v5.0.1 独立虚拟屏 + --flex-display 随窗口动态调分辨率".to_string(),
            builtin: true,
            options: ScrcpyOptions {
                max_fps: 60,
                video_bit_rate: "12M".to_string(),
                video_codec: "h264".to_string(),
                new_display_enabled: true,
                new_display_spec: "1920x1080/240".to_string(),
                flex_display: true,
                render_fit: "unscaled".to_string(),
                display_ime_policy: "local".to_string(),
                vd_destroy_content: true,
                vd_system_decorations: true,
                stay_awake: true,
                ..ScrcpyOptions::default()
            },
        },
        Preset {
            id: "wifi-lite".to_string(),
            name: "省流无线 / Low-Bandwidth Wi-Fi".to_string(),
            description: "1280px 30fps H.265 3M + 缓冲抗抖动，弱网 Wi-Fi 稳连".to_string(),
            builtin: true,
            options: ScrcpyOptions {
                max_size: 1280,
                max_fps: 30,
                video_bit_rate: "3M".to_string(),
                video_codec: "h265".to_string(),
                video_buffer: 50,
                audio_bit_rate: "64K".to_string(),
                audio_buffer: 80,
                stay_awake: true,
                ..ScrcpyOptions::default()
            },
        },
    ]
}

fn default_true() -> bool {
    true
}
fn default_language() -> String {
    "zh-CN".to_string()
}
fn default_theme() -> String {
    "system".to_string()
}
fn default_push_target() -> String {
    "/sdcard/Download/".to_string()
}
fn default_active_preset_id() -> String {
    "balanced".to_string()
}
fn default_video_source() -> String {
    "display".to_string()
}
fn default_video_bit_rate() -> String {
    "8M".to_string()
}
fn default_video_codec() -> String {
    "h264".to_string()
}
fn default_hwdec() -> String {
    "auto".to_string()
}
fn default_min_size_alignment() -> u32 {
    1
}
fn default_audio_source() -> String {
    "output".to_string()
}
fn default_audio_codec() -> String {
    "opus".to_string()
}
fn default_audio_bit_rate() -> String {
    "128K".to_string()
}
fn default_audio_buffer() -> u32 {
    50
}
fn default_render_fit() -> String {
    "letterbox".to_string()
}
fn default_sdk() -> String {
    "sdk".to_string()
}
fn default_disabled() -> String {
    "disabled".to_string()
}
fn default_record_format() -> String {
    "mp4".to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn config_roundtrip_and_camel_case_keys() {
        let cfg = AppConfig::default_with_dirs("C:\\Videos".into(), "C:\\Pictures".into());
        let json = serde_json::to_string(&cfg).expect("serialize AppConfig");

        assert!(json.contains("\"closeToTray\":true"));
        assert!(json.contains("\"keepAdbOnExit\":true"));
        assert!(json.contains("\"showTitlebarOverlay\":true"));
        assert!(json.contains("\"activePresetId\":\"balanced\""));
        assert!(json.contains("\"wifiHistory\":[]"));
        assert!(json.contains("\"videoEnabled\":true"));
        assert!(json.contains("\"ignoreVideoEncoderConstraints\":false"));
        assert!(json.contains("\"noWindowAspectRatioLock\":false"));
        assert!(json.contains("\"vdDestroyContent\":true"));

        let decoded: AppConfig = serde_json::from_str(&json).expect("deserialize AppConfig");
        assert_eq!(decoded, cfg);
        assert_eq!(decoded.presets.len(), 5);
    }

    #[test]
    fn partial_json_deserializes_with_defaults() {
        let partial = r#"{"language":"en-US","closeToTray":false}"#;
        let cfg: AppConfig = serde_json::from_str(partial).expect("deserialize partial config");
        assert_eq!(cfg.language, "en-US");
        assert!(!cfg.close_to_tray);
        assert!(cfg.keep_adb_on_exit);
        assert!(cfg.show_titlebar_overlay);
        assert_eq!(cfg.push_target, "/sdcard/Download/");
        assert_eq!(cfg.presets.len(), 5);

        let normalized = cfg.normalize("/rec", "/shot");
        assert_eq!(normalized.record_dir, "/rec");
        assert_eq!(normalized.screenshot_dir, "/shot");
        assert_eq!(normalized.active_preset_id, "balanced");

        let legacy = AppConfig {
            record_dir: r"\\?\D:\adb-投屏\data\recordings".into(),
            screenshot_dir: r"\\?\UNC\server\share\shots".into(),
            ..Default::default()
        }
        .normalize("/rec", "/shot");
        assert_eq!(legacy.record_dir, r"D:\adb-投屏\data\recordings");
        assert_eq!(legacy.screenshot_dir, r"\\server\share\shots");
    }

    #[test]
    fn partial_scrcpy_options_uses_defaults() {
        let opts: ScrcpyOptions = serde_json::from_str("{}").expect("empty options");
        assert!(opts.video_enabled);
        assert_eq!(opts.video_source, "display");
        assert_eq!(opts.video_bit_rate, "8M");
        assert_eq!(opts.video_codec, "h264");
        assert_eq!(opts.hwdec, "auto");
        assert_eq!(opts.min_size_alignment, 1);
        assert!(opts.audio_enabled);
        assert_eq!(opts.audio_source, "output");
        assert_eq!(opts.audio_codec, "opus");
        assert_eq!(opts.audio_bit_rate, "128K");
        assert_eq!(opts.audio_buffer, 50);
        assert_eq!(opts.render_fit, "letterbox");
        assert!(opts.vd_destroy_content);
        assert!(opts.vd_system_decorations);
        assert_eq!(opts.keyboard_mode, "sdk");
        assert_eq!(opts.mouse_mode, "sdk");
        assert_eq!(opts.gamepad_mode, "disabled");
        assert_eq!(opts.record_format, "mp4");
        assert!(opts.print_fps);
    }

    #[test]
    fn normalize_preserves_user_edits_on_builtin_presets_and_restores_missing() {
        let mut cfg = AppConfig::default_with_dirs("/rec".into(), "/shot".into());
        // Simulate user modifying built-in presets and removing one built-in preset
        if let Some(gaming) = cfg.presets.iter_mut().find(|p| p.id == "gaming") {
            gaming.options.turn_screen_off = true;
            gaming.options.max_fps = 90;
            gaming.options.print_fps = false;
        }
        if let Some(balanced) = cfg.presets.iter_mut().find(|p| p.id == "balanced") {
            balanced.options.turn_screen_off = true;
        }
        cfg.presets.retain(|p| p.id != "wifi-lite");

        let json = serde_json::to_string(&cfg).unwrap();
        let reloaded: AppConfig = serde_json::from_str(&json).unwrap();
        let normalized = reloaded.normalize("/rec", "/shot");

        let gaming = normalized.presets.iter().find(|p| p.id == "gaming").unwrap();
        assert!(gaming.options.turn_screen_off);
        assert_eq!(gaming.options.max_fps, 90);
        assert!(!gaming.options.print_fps);

        let balanced = normalized
            .presets
            .iter()
            .find(|p| p.id == "balanced")
            .unwrap();
        assert!(balanced.options.turn_screen_off);

        // Missing built-in preset was restored without overwriting customized presets
        assert!(normalized.presets.iter().any(|p| p.id == "wifi-lite"));
        assert_eq!(normalized.presets.len(), 5);
    }

    #[test]
    fn gaming_and_office_builtins_default_turn_screen_off_false() {
        let presets = builtin_presets();
        for id in ["balanced", "gaming", "office", "flex-desktop", "wifi-lite"] {
            let p = presets.iter().find(|p| p.id == id).unwrap();
            assert!(!p.options.turn_screen_off, "preset {id} should default turn_screen_off=false");
            assert!(p.options.print_fps, "preset {id} should default print_fps=true");
        }
    }
}
