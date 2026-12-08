import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open } from '@tauri-apps/plugin-dialog';
import { createDefaultConfig, normalizeConfig } from '../data/presets';
import { buildLocalScrcpyArgs, formatCommandPreview } from './argsPreview';
import type {
  ActionResult,
  AppConfig,
  AppInfo,
  CameraList,
  DeviceApp,
  DeviceInfo,
  DisplayList,
  EncoderList,
  LatencySnapshot,
  ScrcpyOptions,
  SessionInfo,
  SessionLogEvent,
  SessionMetricsEvent,
  SessionStatusEvent,
  StartSessionRequest,
} from '../types';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/* ============================================================================
   Browser Preview Mock Store (used only outside Tauri for UI preview / testing)
   ========================================================================== */

const MOCK_CONFIG_KEY = 'adb_screen_preview_config_v1';

const mockListeners = {
  log: new Set<(ev: SessionLogEvent) => void>(),
  status: new Set<(ev: SessionStatusEvent) => void>(),
  metrics: new Set<(ev: SessionMetricsEvent) => void>(),
  trayQuickMirror: new Set<() => void>(),
};

let mockMetricsTimer: number | null = null;
const mockOverlaySessionIds = new Set<string>();

function createMockOverlayMetrics(sessionId: string, now: number): SessionMetricsEvent {
  const isHigh = sessionId.includes('high');
  const isWifi = sessionId.includes('wifi');
  const rttMs = isHigh
    ? Number((64.2 + (Math.random() - 0.5) * 10.0).toFixed(1))
    : isWifi
      ? Number((26.4 + (Math.random() - 0.5) * 8.0).toFixed(1))
      : Number((14.2 + (Math.random() - 0.5) * 4.5).toFixed(1));
  const tcpRttMs = isWifi
    ? Number(Math.max(3.2, rttMs * 0.45).toFixed(1))
    : null;
  const fps = isHigh
    ? Number((47.8 + (Math.random() - 0.5) * 3.0).toFixed(1))
    : Number((58.5 + (Math.random() - 0.5) * 3.0).toFixed(1));
  const skippedFrames = isHigh ? 2 : isWifi ? 2 : 0;
  const estimatedEndToEndMs = Number(
    (rttMs / 2 + 1000 / Math.max(fps, 1) + 12).toFixed(1)
  );
  return {
    sessionId,
    serial: isWifi || isHigh ? '192.168.1.108:5555' : '24091RKB5C',
    timestamp: now,
    rttMs,
    tcpRttMs,
    fps,
    skippedFrames,
    videoBufferMs: 0,
    audioBufferMs: 50,
    estimatedEndToEndMs,
  };
}

function ensureMockMetricsTicker() {
  if (mockMetricsTimer !== null || typeof window === 'undefined') return;
  mockMetricsTimer = window.setInterval(() => {
    if (mockListeners.metrics.size === 0) return;
    const now = Date.now();
    const emitted = new Set<string>();
    mockSessions
      .filter((s) => s.status === 'running')
      .forEach((s) => {
        emitted.add(s.id);
        const dev = mockDevices.find((d) => d.serial === s.serial);
        const isWifi = dev?.transport === 'wifi';
        const rttMs = isWifi
          ? Number((18.5 + (Math.random() - 0.5) * 9.0).toFixed(1))
          : Number((7.2 + (Math.random() - 0.5) * 3.2).toFixed(1));
        const tcpRttMs = isWifi
          ? Number(Math.max(2.1, rttMs * 0.48 + (Math.random() - 0.5) * 2).toFixed(1))
          : null;
        const targetFps = s.args.includes('--max-fps=120') ? 120 : 60;
        const fps = Number((targetFps - Math.random() * 1.4).toFixed(1));
        const skippedFrames = Math.random() > 0.85 ? Math.floor(Math.random() * 2) + 1 : 0;
        const videoBufferMs = 0;
        const audioBufferMs = 50;
        const estimatedEndToEndMs = Number(
          (rttMs / 2 + 1000 / Math.max(fps, 1) + videoBufferMs + 12).toFixed(1)
        );
        const ev: SessionMetricsEvent = {
          sessionId: s.id,
          serial: s.serial,
          timestamp: now,
          rttMs,
          tcpRttMs,
          fps,
          skippedFrames,
          videoBufferMs,
          audioBufferMs,
          estimatedEndToEndMs,
        };
        mockListeners.metrics.forEach((cb) => cb(ev));
      });
    mockOverlaySessionIds.forEach((sid) => {
      if (emitted.has(sid)) return;
      const ev = createMockOverlayMetrics(sid, now);
      mockListeners.metrics.forEach((cb) => cb(ev));
    });
  }, 1500);
}

export function getInitialMockSessionMetrics(): {
  latest: Record<string, SessionMetricsEvent>;
  history: Record<string, number[]>;
} {
  const now = Date.now();
  const baseSamples = [
    28.4, 27.9, 29.1, 31.2, 28.6, 27.8, 28.2, 30.5, 29.3, 28.1, 27.5, 28.9,
    29.6, 28.3, 27.7, 28.4,
  ];
  const latest: SessionMetricsEvent = {
    sessionId: 'demo-session-1',
    serial: '24091RKB5C',
    timestamp: now,
    rttMs: 7.8,
    tcpRttMs: null,
    fps: 59.8,
    skippedFrames: 0,
    videoBufferMs: 0,
    audioBufferMs: 50,
    estimatedEndToEndMs: 28.4,
  };
  return {
    latest: { 'demo-session-1': latest },
    history: { 'demo-session-1': baseSamples },
  };
}

let mockDevices: DeviceInfo[] = [
  {
    serial: '24091RKB5C',
    state: 'device',
    transport: 'usb',
    model: 'Xiaomi 15 Pro',
    product: 'haotian',
    androidVersion: '15',
    sdkInt: '35',
    resolution: '1440x3200',
    battery: 94,
    wifiIp: '192.168.1.104',
  },
  {
    serial: '192.168.1.108:5555',
    state: 'device',
    transport: 'wifi',
    model: 'Pixel 9 Pro',
    product: 'caiman',
    androidVersion: '15',
    sdkInt: '35',
    resolution: '1280x2856',
    battery: 78,
    wifiIp: '192.168.1.108',
  },
  {
    serial: 'R5CX409K82F',
    state: 'device',
    transport: 'usb',
    model: 'Galaxy S24 Ultra',
    product: 'e3q',
    androidVersion: '14',
    sdkInt: '34',
    resolution: '1440x3120',
    battery: 62,
    wifiIp: '192.168.1.119',
  },
];

const mockStartTimestamp = Date.now() - 1000 * 142;

let mockSessions: SessionInfo[] = [
  {
    id: 'demo-session-1',
    serial: '24091RKB5C',
    deviceLabel: 'Xiaomi 15 Pro',
    mode: 'mirror',
    commandPreview:
      'scrcpy.exe -s 24091RKB5C --max-size=1080 --max-fps=60 --hwdec=d3d11va',
    args: ['-s', '24091RKB5C', '--max-size=1080', '--max-fps=60', '--hwdec=d3d11va'],
    startedAt: mockStartTimestamp,
    pid: 18420,
    recordFile: null,
    status: 'running',
    exitCode: null,
  },
];

let mockSessionCounter = 2;

export function getInitialMockLogs(): SessionLogEvent[] {
  const t0 = mockStartTimestamp;
  return [
    {
      sessionId: 'demo-session-1',
      timestamp: t0,
      stream: 'system',
      line: 'Launching scrcpy 5.0.1 for Xiaomi 15 Pro (24091RKB5C)...',
    },
    {
      sessionId: 'demo-session-1',
      timestamp: t0 + 380,
      stream: 'stdout',
      line: 'INFO: ADB device found: [usb] 24091RKB5C (Xiaomi 15 Pro)',
    },
    {
      sessionId: 'demo-session-1',
      timestamp: t0 + 620,
      stream: 'stdout',
      line: 'INFO: Device: [Xiaomi] Xiaomi 15 Pro (Android 15)',
    },
    {
      sessionId: 'demo-session-1',
      timestamp: t0 + 890,
      stream: 'stdout',
      line: 'INFO: Renderer: direct3d11 (hwdec: d3d11va)',
    },
    {
      sessionId: 'demo-session-1',
      timestamp: t0 + 1040,
      stream: 'stdout',
      line: 'INFO: Texture: 486x1080 @ 60fps | Audio: opus 48kHz stereo',
    },
  ];
}

function loadMockConfig(): AppConfig {
  try {
    const saved = localStorage.getItem(MOCK_CONFIG_KEY);
    if (saved) {
      return normalizeConfig(JSON.parse(saved) as Partial<AppConfig>);
    }
  } catch {
    // ignore storage errors
  }
  const cfg = createDefaultConfig();
  cfg.recordDir = 'C:\\Users\\Demo\\Videos\\ADB Screen';
  cfg.screenshotDir = 'C:\\Users\\Demo\\Pictures\\ADB Screen';
  cfg.wifiHistory = [
    {
      address: '192.168.1.108:5555',
      alias: 'Pixel 9 Pro',
      lastConnected: Date.now() - 1000 * 60 * 18,
    },
    {
      address: '192.168.1.104:5555',
      alias: 'Xiaomi 15 Pro',
      lastConnected: Date.now() - 1000 * 60 * 60 * 4,
    },
  ];
  return cfg;
}

function saveMockConfig(config: AppConfig): void {
  try {
    localStorage.setItem(MOCK_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

const MOCK_APPS: DeviceApp[] = [
  { name: '微信 (WeChat)', packageName: 'com.tencent.mm', isSystem: false },
  { name: '哔哩哔哩 (Bilibili)', packageName: 'tv.danmaku.bili', isSystem: false },
  { name: '飞书 (Feishu)', packageName: 'com.ss.android.lark', isSystem: false },
  { name: '抖音 (Douyin)', packageName: 'com.ss.android.ugc.aweme', isSystem: false },
  { name: 'Telegram', packageName: 'org.telegram.messenger', isSystem: false },
  { name: 'Spotify', packageName: 'com.spotify.music', isSystem: false },
  { name: 'Genshin Impact', packageName: 'com.miHoYo.Yuanshen', isSystem: false },
  { name: '小红书 (REDnote)', packageName: 'com.xingin.xhs', isSystem: false },
  { name: 'Chrome', packageName: 'com.android.chrome', isSystem: true },
  { name: '系统设置 (Settings)', packageName: 'com.android.settings', isSystem: true },
  { name: '相册 (Gallery)', packageName: 'com.miui.gallery', isSystem: true },
  { name: '文件管理 (Files)', packageName: 'com.android.documentsui', isSystem: true },
];

const MOCK_ENCODERS: EncoderList = {
  video: [
    { codec: 'h264', name: 'c2.qti.avc.encoder' },
    { codec: 'h264', name: 'c2.android.avc.encoder' },
    { codec: 'h265', name: 'c2.qti.hevc.encoder' },
    { codec: 'av1', name: 'c2.qti.av1.encoder' },
    { codec: 'vp9', name: 'c2.android.vp9.encoder' },
  ],
  audio: [
    { codec: 'opus', name: 'c2.android.opus.encoder' },
    { codec: 'aac', name: 'c2.android.aac.encoder' },
    { codec: 'flac', name: 'c2.android.flac.encoder' },
  ],
  raw: 'c2.qti.avc.encoder (h264)\nc2.qti.hevc.encoder (h265)\nc2.qti.av1.encoder (av1)',
};

/* ============================================================================
   Unified IPC API (Tauri v2 + Browser Preview Fallback)
   ========================================================================== */

export const api = {
  async getAppInfo(): Promise<AppInfo> {
    if (!isTauriRuntime()) {
      return {
        appVersion: '1.0.3',
        scrcpyVersion: '5.0.1',
        isPortable: true,
        configPath: 'D:\\Tools\\ADB-Screen\\data\\config.json',
        scrcpyDir: 'D:\\Tools\\ADB-Screen\\scrcpy',
        defaultRecordDir: 'C:\\Users\\Demo\\Videos\\ADB Screen',
        defaultScreenshotDir: 'C:\\Users\\Demo\\Pictures\\ADB Screen',
        scrcpyAvailable: true,
        adbAvailable: true,
      };
    }
    return invoke<AppInfo>('get_app_info');
  },

  async loadConfig(): Promise<AppConfig> {
    if (!isTauriRuntime()) {
      return loadMockConfig();
    }
    const raw = await invoke<AppConfig>('load_config');
    return normalizeConfig(raw);
  },

  async saveConfig(config: AppConfig): Promise<void> {
    if (!isTauriRuntime()) {
      saveMockConfig(config);
      return;
    }
    await invoke<void>('save_config', { config });
  },

  async listDevices(): Promise<DeviceInfo[]> {
    if (!isTauriRuntime()) {
      return [...mockDevices];
    }
    return invoke<DeviceInfo[]>('list_devices');
  },

  async measureDeviceLatency(serial: string): Promise<LatencySnapshot> {
    if (!isTauriRuntime()) {
      await new Promise((r) => setTimeout(r, 90 + Math.floor(Math.random() * 70)));
      const dev = mockDevices.find((d) => d.serial === serial);
      if (!dev || dev.state !== 'device') {
        return {
          serial,
          rttMs: null,
          tcpRttMs: null,
          timestamp: Date.now(),
          ok: false,
          error: 'Device offline',
        };
      }
      if (dev.transport === 'wifi') {
        const rtt = Number((21.4 + (Math.random() - 0.5) * 10).toFixed(1));
        return {
          serial,
          rttMs: rtt,
          tcpRttMs: Number((rtt * 0.45).toFixed(1)),
          timestamp: Date.now(),
          ok: true,
          error: null,
        };
      }
      return {
        serial,
        rttMs: Number((7.6 + (Math.random() - 0.5) * 3.4).toFixed(1)),
        tcpRttMs: null,
        timestamp: Date.now(),
        ok: true,
        error: null,
      };
    }
    return invoke<LatencySnapshot>('measure_device_latency', { serial });
  },

  async adbTcpipConnect(serial: string, port: number): Promise<ActionResult> {
    if (!isTauriRuntime()) {
      const dev = mockDevices.find((d) => d.serial === serial);
      const ip = dev?.wifiIp || '192.168.1.120';
      const addr = `${ip}:${port}`;
      if (!mockDevices.some((d) => d.serial === addr)) {
        mockDevices = [
          ...mockDevices,
          {
            serial: addr,
            state: 'device',
            transport: 'wifi',
            model: dev?.model || 'Android Device',
            product: dev?.product || 'android',
            androidVersion: dev?.androidVersion || '15',
            sdkInt: dev?.sdkInt || '35',
            resolution: dev?.resolution || '1080x2400',
            battery: dev?.battery ?? 88,
            wifiIp: ip,
          },
        ];
      }
      return { ok: true, message: `Connected to ${addr}`, data: addr };
    }
    return invoke<ActionResult>('adb_tcpip_connect', { serial, port });
  },

  async adbPair(address: string, code: string): Promise<ActionResult> {
    if (!isTauriRuntime()) {
      if (!address.includes(':') || code.trim().length < 6) {
        return { ok: false, message: 'Invalid pairing address or 6-digit code' };
      }
      return { ok: true, message: `Successfully paired to ${address}`, data: address };
    }
    return invoke<ActionResult>('adb_pair', { address, code });
  },

  async adbConnect(address: string): Promise<ActionResult> {
    if (!isTauriRuntime()) {
      const clean = address.trim();
      if (!clean) return { ok: false, message: 'Empty address' };
      if (!mockDevices.some((d) => d.serial === clean)) {
        mockDevices = [
          ...mockDevices,
          {
            serial: clean,
            state: 'device',
            transport: 'wifi',
            model: 'Wireless Android',
            product: 'generic',
            androidVersion: '15',
            sdkInt: '35',
            resolution: '1080x2400',
            battery: 85,
            wifiIp: clean.split(':')[0] ?? null,
          },
        ];
      }
      return { ok: true, message: `connected to ${clean}`, data: clean };
    }
    return invoke<ActionResult>('adb_connect', { address });
  },

  async adbDisconnect(address: string): Promise<ActionResult> {
    if (!isTauriRuntime()) {
      mockDevices = mockDevices.filter((d) => d.serial !== address);
      return { ok: true, message: `disconnected ${address}` };
    }
    return invoke<ActionResult>('adb_disconnect', { address });
  },

  async adbInstallApk(serial: string, apkPath: string): Promise<ActionResult> {
    if (!isTauriRuntime()) {
      await new Promise((r) => setTimeout(r, 450));
      return { ok: true, message: `Success: installed ${apkPath} on ${serial}` };
    }
    return invoke<ActionResult>('adb_install_apk', { serial, apkPath });
  },

  async adbPushFile(
    serial: string,
    localPath: string,
    remoteDir: string
  ): Promise<ActionResult> {
    if (!isTauriRuntime()) {
      await new Promise((r) => setTimeout(r, 320));
      return { ok: true, message: `Pushed ${localPath} -> ${remoteDir} (${serial})` };
    }
    return invoke<ActionResult>('adb_push_file', { serial, localPath, remoteDir });
  },

  async adbScreenshot(serial: string, saveDir: string): Promise<ActionResult> {
    if (!isTauriRuntime()) {
      const file = `${saveDir || 'C:\\Users\\Demo\\Pictures\\ADB Screen'}\\screenshot_${Date.now()}.png`;
      return { ok: true, message: `Saved screenshot to ${file}`, data: file };
    }
    return invoke<ActionResult>('adb_screenshot', { serial, saveDir });
  },

  async adbRestartServer(): Promise<ActionResult> {
    if (!isTauriRuntime()) {
      await new Promise((r) => setTimeout(r, 250));
      return { ok: true, message: 'ADB server restarted' };
    }
    return invoke<ActionResult>('adb_restart_server');
  },

  async buildScrcpyArgs(params: {
    serial: string | null;
    options: ScrcpyOptions;
    recordDir: string;
    otgMode: boolean;
    overrideStartApp: string | null;
  }): Promise<string[]> {
    if (!isTauriRuntime()) {
      return buildLocalScrcpyArgs(params);
    }
    return invoke<string[]>('build_scrcpy_args', {
      serial: params.serial,
      options: params.options,
      recordDir: params.recordDir,
      otgMode: params.otgMode,
      overrideStartApp: params.overrideStartApp,
    });
  },

  async startScrcpySession(req: StartSessionRequest): Promise<SessionInfo> {
    if (!isTauriRuntime()) {
      const args = buildLocalScrcpyArgs({
        serial: req.serial,
        options: req.options,
        recordDir: req.recordDir,
        otgMode: req.otgMode,
        overrideStartApp: req.overrideStartApp,
        overrideNewDisplay: req.overrideNewDisplay,
      });
      const mode: SessionInfo['mode'] = req.otgMode
        ? 'otg'
        : req.options.videoEnabled && req.options.videoSource === 'camera'
          ? 'camera'
          : (req.overrideNewDisplay ?? req.options.newDisplayEnabled)
            ? 'virtual-display'
            : 'mirror';
      const id = `demo-session-${mockSessionCounter++}`;
      const recordFile = req.options.recordEnabled
        ? `${req.recordDir || 'C:\\Users\\Demo\\Videos\\ADB Screen'}\\scrcpy_${Date.now()}.${req.options.recordFormat}`
        : null;
      const session: SessionInfo = {
        id,
        serial: req.serial,
        deviceLabel: req.deviceLabel,
        mode,
        commandPreview: formatCommandPreview(args),
        args,
        startedAt: Date.now(),
        pid: 20000 + Math.floor(Math.random() * 9000),
        recordFile,
        status: 'running',
        exitCode: null,
      };
      mockSessions = [session, ...mockSessions];
      const now = Date.now();
      mockListeners.log.forEach((cb) =>
        cb({
          sessionId: id,
          timestamp: now,
          stream: 'system',
          line: `Started ${session.commandPreview}`,
        })
      );
      setTimeout(() => {
        mockListeners.log.forEach((cb) =>
          cb({
            sessionId: id,
            timestamp: Date.now(),
            stream: 'stdout',
            line: `INFO: scrcpy 5.0.1 [${mode}] streaming active on ${req.deviceLabel}`,
          })
        );
      }, 280);
      return session;
    }
    return invoke<SessionInfo>('start_scrcpy_session', { req });
  },

  async stopScrcpySession(sessionId: string): Promise<ActionResult> {
    if (!isTauriRuntime()) {
      mockSessions = mockSessions.map((s) =>
        s.id === sessionId ? { ...s, status: 'exited', exitCode: 0 } : s
      );
      const updated = mockSessions.find((s) => s.id === sessionId);
      mockListeners.log.forEach((cb) =>
        cb({
          sessionId,
          timestamp: Date.now(),
          stream: 'system',
          line: 'Process terminated cleanly (exit code 0).',
        })
      );
      mockListeners.status.forEach((cb) =>
        cb({ sessionId, id: sessionId, status: 'exited', exitCode: 0, session: updated })
      );
      return { ok: true, message: 'Session stopped' };
    }
    return invoke<ActionResult>('stop_scrcpy_session', { sessionId });
  },

  async stopAllSessions(): Promise<ActionResult> {
    if (!isTauriRuntime()) {
      const runningIds = mockSessions
        .filter((s) => s.status === 'running')
        .map((s) => s.id);
      mockSessions = mockSessions.map((s) => ({ ...s, status: 'exited', exitCode: 0 }));
      runningIds.forEach((id) => {
        const updated = mockSessions.find((s) => s.id === id);
        mockListeners.status.forEach((cb) =>
          cb({ sessionId: id, id, status: 'exited', exitCode: 0, session: updated })
        );
      });
      return { ok: true, message: `Stopped ${runningIds.length} sessions` };
    }
    return invoke<ActionResult>('stop_all_sessions');
  },

  async listSessions(): Promise<SessionInfo[]> {
    if (!isTauriRuntime()) {
      return [...mockSessions];
    }
    return invoke<SessionInfo[]>('list_sessions');
  },

  async getSessionMetricsSnapshot(
    sessionId: string
  ): Promise<SessionMetricsEvent | null> {
    if (!isTauriRuntime()) {
      if (sessionId.includes('warming')) return null;
      mockOverlaySessionIds.add(sessionId);
      const initial = getInitialMockSessionMetrics().latest[sessionId];
      if (initial) return initial;
      return {
        sessionId,
        serial: sessionId.includes('wifi') ? '192.168.1.108:5555' : '24091RKB5C',
        timestamp: Date.now(),
        rttMs: sessionId.includes('high') ? 64.2 : sessionId.includes('wifi') ? 24.6 : 12.4,
        tcpRttMs: sessionId.includes('wifi') ? 9.8 : null,
        fps: sessionId.includes('high') ? 47.5 : 59.6,
        skippedFrames: sessionId.includes('wifi') || sessionId.includes('high') ? 2 : 0,
        videoBufferMs: 0,
        audioBufferMs: 50,
        estimatedEndToEndMs: sessionId.includes('high')
          ? 65.1
          : sessionId.includes('wifi')
            ? 41.1
            : 35.0,
      };
    }
    return invoke<SessionMetricsEvent | null>('get_session_metrics_snapshot', {
      sessionId,
    });
  },

  async listDeviceApps(serial: string): Promise<DeviceApp[]> {
    if (!isTauriRuntime()) {
      await new Promise((r) => setTimeout(r, 220));
      return [...MOCK_APPS];
    }
    return invoke<DeviceApp[]>('list_device_apps', { serial });
  },

  async listDeviceEncoders(serial: string): Promise<EncoderList> {
    if (!isTauriRuntime()) {
      await new Promise((r) => setTimeout(r, 200));
      return MOCK_ENCODERS;
    }
    return invoke<EncoderList>('list_device_encoders', { serial });
  },

  async listDeviceCameras(serial: string): Promise<CameraList> {
    if (!isTauriRuntime()) {
      await new Promise((r) => setTimeout(r, 200));
      return {
        cameras: [
          '--camera-id=0    (facing=back, 4096x3072, fps=[15, 24, 30, 60])',
          '--camera-id=1    (facing=front, 3264x2448, fps=[15, 30, 60])',
          '--camera-id=2    (facing=back, 4000x3000, fps=[30])',
        ],
        raw: '--camera-id=0    (facing=back, 4096x3072, fps=[15, 24, 30, 60])\n--camera-id=1    (facing=front, 3264x2448, fps=[15, 30, 60])',
      };
    }
    return invoke<CameraList>('list_device_cameras', { serial });
  },

  async listDeviceDisplays(serial: string): Promise<DisplayList> {
    if (!isTauriRuntime()) {
      await new Promise((r) => setTimeout(r, 180));
      return {
        displays: ['--display-id=0    (1440x3200)', '--display-id=2    (1920x1080)'],
        raw: '--display-id=0    (1440x3200)\n--display-id=2    (1920x1080)',
      };
    }
    return invoke<DisplayList>('list_device_displays', { serial });
  },

  async openPathInExplorer(path: string): Promise<ActionResult> {
    if (!isTauriRuntime()) {
      return { ok: true, message: `Preview: would open ${path}` };
    }
    return invoke<ActionResult>('open_path_in_explorer', { path });
  },

  async quitApp(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke<void>('quit_app');
  },

  /* ---- Native Dialogs ---- */
  async pickDirectory(defaultPath?: string): Promise<string | null> {
    if (!isTauriRuntime()) {
      return defaultPath || 'C:\\Users\\Demo\\Videos\\ADB Screen';
    }
    const selected = await open({
      directory: true,
      multiple: false,
      defaultPath: defaultPath || undefined,
    });
    return typeof selected === 'string' ? selected : null;
  },

  async pickFiles(): Promise<string[]> {
    if (!isTauriRuntime()) {
      return ['C:\\Users\\Demo\\Downloads\\demo-release.apk'];
    }
    const selected = await open({
      directory: false,
      multiple: true,
    });
    if (Array.isArray(selected)) return selected;
    if (typeof selected === 'string') return [selected];
    return [];
  },

  /* ---- Frameless Window Controls ---- */
  async windowMinimize(): Promise<void> {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().minimize();
  },

  async windowToggleMaximize(): Promise<boolean> {
    if (!isTauriRuntime()) return false;
    const win = getCurrentWindow();
    await win.toggleMaximize();
    return win.isMaximized();
  },

  async windowIsMaximized(): Promise<boolean> {
    if (!isTauriRuntime()) return false;
    return getCurrentWindow().isMaximized();
  },

  async windowClose(): Promise<void> {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().close();
  },

  /* ---- Events ---- */
  async onSessionLog(cb: (ev: SessionLogEvent) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) {
      mockListeners.log.add(cb);
      return () => {
        mockListeners.log.delete(cb);
      };
    }
    return listen<SessionLogEvent>('session-log', (event) => cb(event.payload));
  },

  async onSessionStatus(cb: (ev: SessionStatusEvent) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) {
      mockListeners.status.add(cb);
      return () => {
        mockListeners.status.delete(cb);
      };
    }
    return listen<SessionStatusEvent>('session-status', (event) => cb(event.payload));
  },

  async onSessionMetrics(cb: (ev: SessionMetricsEvent) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) {
      mockListeners.metrics.add(cb);
      ensureMockMetricsTicker();
      return () => {
        mockListeners.metrics.delete(cb);
      };
    }
    return listen<SessionMetricsEvent>('session-metrics', (event) => cb(event.payload));
  },

  async onTrayQuickMirror(cb: () => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) {
      mockListeners.trayQuickMirror.add(cb);
      return () => {
        mockListeners.trayQuickMirror.delete(cb);
      };
    }
    return listen('tray-quick-mirror', () => cb());
  },

  async onDragDrop(handlers: {
    onEnter: () => void;
    onLeave: () => void;
    onDrop: (paths: string[]) => void;
  }): Promise<UnlistenFn> {
    if (!isTauriRuntime()) {
      return () => {};
    }
    return getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === 'enter' || event.payload.type === 'over') {
        handlers.onEnter();
      } else if (event.payload.type === 'leave') {
        handlers.onLeave();
      } else if (event.payload.type === 'drop') {
        handlers.onLeave();
        if (event.payload.paths.length > 0) {
          handlers.onDrop(event.payload.paths);
        }
      }
    });
  },
};
