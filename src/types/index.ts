export type Language = 'zh-CN' | 'en-US' | 'zh' | 'en';
export type UiLang = 'zh' | 'en';
export type ThemeMode = 'system' | 'light' | 'dark';

export type NavSection =
  | 'devices'
  | 'media'
  | 'virtual'
  | 'control'
  | 'tools'
  | 'logs';

export interface AppInfo {
  appVersion: string;
  scrcpyVersion: string;
  isPortable: boolean;
  configPath: string;
  scrcpyDir: string;
  defaultRecordDir: string;
  defaultScreenshotDir: string;
  scrcpyAvailable: boolean;
  adbAvailable: boolean;
}

export interface ScrcpyOptions {
  // Video
  videoEnabled: boolean;
  videoSource: 'display' | 'camera';
  displayId: string;
  maxSize: number;
  maxFps: number;
  videoBitRate: string;
  videoCodec: 'h264' | 'h265' | 'av1' | 'vp8' | 'vp9';
  videoEncoder: string;
  hwdec: 'auto' | 'd3d11va' | 'disabled';
  minSizeAlignment: number;
  ignoreVideoEncoderConstraints: boolean;
  noDownsizeOnError: boolean;
  videoBuffer: number;
  crop: string;
  captureOrientation: string;
  displayOrientation: string;

  // Audio
  audioEnabled: boolean;
  audioSource: string;
  audioDup: boolean;
  audioCodec: 'opus' | 'aac' | 'flac' | 'raw';
  audioBitRate: string;
  audioEncoder: string;
  audioBuffer: number;
  noAudioPlayback: boolean;

  // Virtual Display & Desktop Apps (v5.0.1)
  newDisplayEnabled: boolean;
  newDisplaySpec: string;
  flexDisplay: boolean;
  renderFit: 'letterbox' | 'stretched' | 'unscaled';
  displayImePolicy: '' | 'local' | 'fallback' | 'hide';
  vdDestroyContent: boolean;
  vdSystemDecorations: boolean;
  startApp: string;

  // Control, Power & Window
  noControl: boolean;
  keyboardMode: 'sdk' | 'uhid' | 'aoa' | 'disabled';
  mouseMode: 'sdk' | 'uhid' | 'aoa' | 'disabled';
  gamepadMode: 'disabled' | 'uhid' | 'aoa';
  preferText: boolean;
  rawKeyEvents: boolean;
  noKeyRepeat: boolean;
  shortcutMod: string;
  turnScreenOff: boolean;
  stayAwake: boolean;
  keepActive: boolean;
  powerOffOnClose: boolean;
  noPowerOn: boolean;
  showTouches: boolean;
  alwaysOnTop: boolean;
  windowBorderless: boolean;
  fullscreen: boolean;
  windowTitle: string;
  noWindowAspectRatioLock: boolean;
  noClipboardAutosync: boolean;
  noCleanup: boolean;

  // Camera
  cameraFacing: '' | 'back' | 'front' | 'external';
  cameraId: string;
  cameraSize: string;
  cameraAr: string;
  cameraFps: number;
  cameraHighSpeed: boolean;

  // Recording & Telemetry
  recordEnabled: boolean;
  recordFormat: 'mp4' | 'mkv' | 'opus' | 'flac' | 'wav';
  noVideoPlayback: boolean;
  printFps: boolean;

  // Connection & Extra
  forceAdbForward: boolean;
  extraArgs: string;
}

export interface Preset {
  id: string;
  name: string;
  description: string;
  builtin: boolean;
  options: ScrcpyOptions;
}

export interface DeviceMemory {
  serial: string;
  alias: string;
  presetId: string | null;
  lastWifiAddress: string | null;
  lastSeen: number;
}

export interface WifiHistoryEntry {
  address: string;
  alias: string | null;
  lastConnected: number;
}

export interface AppConfig {
  language: Language;
  theme: ThemeMode;
  closeToTray: boolean;
  keepAdbOnExit: boolean;
  showTitlebarOverlay: boolean;
  recordDir: string;
  screenshotDir: string;
  pushTarget: string;
  activePresetId: string;
  presets: Preset[];
  devices: Record<string, DeviceMemory>;
  wifiHistory: WifiHistoryEntry[];
}

export interface DeviceInfo {
  serial: string;
  state: string;
  transport: 'usb' | 'wifi' | 'emulator';
  model: string;
  product: string;
  androidVersion: string;
  sdkInt: string;
  resolution: string;
  battery: number | null;
  wifiIp: string | null;
}

export interface ActionResult {
  ok: boolean;
  message: string;
  data?: string | null;
}

export interface StartSessionRequest {
  serial: string | null;
  deviceLabel: string;
  options: ScrcpyOptions;
  recordDir: string;
  otgMode: boolean;
  overrideStartApp: string | null;
  overrideNewDisplay: boolean | null;
}

export interface SessionInfo {
  id: string;
  serial: string | null;
  deviceLabel: string;
  mode: 'mirror' | 'virtual-display' | 'camera' | 'otg';
  commandPreview: string;
  args: string[];
  startedAt: number;
  pid: number;
  recordFile: string | null;
  status: 'running' | 'exited';
  exitCode: number | null;
}

export interface SessionLogEvent {
  sessionId: string;
  timestamp: number;
  stream: 'stdout' | 'stderr' | 'system';
  line: string;
}

export interface SessionStatusEvent {
  sessionId: string;
  id?: string;
  status: 'running' | 'exited';
  exitCode: number | null;
  session?: SessionInfo;
}

export interface LatencySnapshot {
  serial: string;
  rttMs: number | null;
  tcpRttMs: number | null;
  timestamp: number;
  ok: boolean;
  error?: string | null;
}

export interface SessionMetricsEvent {
  sessionId: string;
  serial: string | null;
  timestamp: number;
  rttMs: number | null;
  tcpRttMs: number | null;
  fps: number | null;
  skippedFrames: number | null;
  videoBufferMs: number;
  audioBufferMs: number;
  estimatedEndToEndMs: number | null;
}

export interface DeviceApp {
  name: string;
  packageName: string;
  isSystem: boolean;
}

export interface EncoderEntry {
  codec: string;
  name: string;
}

export interface EncoderList {
  video: EncoderEntry[];
  audio: EncoderEntry[];
  raw: string;
}

export interface CameraList {
  cameras: string[];
  raw: string;
}

export interface DisplayList {
  displays: string[];
  raw: string;
}

export interface TransferRecord {
  id: string;
  kind: 'apk' | 'push';
  fileName: string;
  target: string;
  status: 'running' | 'ok' | 'error';
  message: string;
  timestamp: number;
}

export interface ToastItem {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  message: string;
}
