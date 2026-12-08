import type { AppConfig, Preset, ScrcpyOptions } from '../types';

export function createDefaultOptions(
  overrides: Partial<ScrcpyOptions> = {}
): ScrcpyOptions {
  const base: ScrcpyOptions = {
    videoEnabled: true,
    videoSource: 'display',
    displayId: '',
    maxSize: 0,
    maxFps: 0,
    videoBitRate: '8M',
    videoCodec: 'h264',
    videoEncoder: '',
    hwdec: 'auto',
    minSizeAlignment: 1,
    ignoreVideoEncoderConstraints: false,
    noDownsizeOnError: false,
    videoBuffer: 0,
    crop: '',
    captureOrientation: '',
    displayOrientation: '',

    audioEnabled: true,
    audioSource: 'output',
    audioDup: false,
    audioCodec: 'opus',
    audioBitRate: '128K',
    audioEncoder: '',
    audioBuffer: 50,
    noAudioPlayback: false,

    newDisplayEnabled: false,
    newDisplaySpec: '',
    flexDisplay: false,
    renderFit: 'letterbox',
    displayImePolicy: '',
    vdDestroyContent: true,
    vdSystemDecorations: true,
    startApp: '',

    noControl: false,
    keyboardMode: 'sdk',
    mouseMode: 'sdk',
    gamepadMode: 'disabled',
    preferText: false,
    rawKeyEvents: false,
    noKeyRepeat: false,
    shortcutMod: '',
    turnScreenOff: false,
    stayAwake: false,
    keepActive: false,
    powerOffOnClose: false,
    noPowerOn: false,
    showTouches: false,
    alwaysOnTop: false,
    windowBorderless: false,
    fullscreen: false,
    windowTitle: '',
    noWindowAspectRatioLock: false,
    noClipboardAutosync: false,
    noCleanup: false,

    cameraFacing: '',
    cameraId: '',
    cameraSize: '',
    cameraAr: '',
    cameraFps: 0,
    cameraHighSpeed: false,

    recordEnabled: false,
    recordFormat: 'mp4',
    noVideoPlayback: false,
    printFps: true,

    forceAdbForward: false,
    extraArgs: '',
  };
  for (const [k, v] of Object.entries(overrides)) {
    if (v !== undefined) {
      (base as unknown as Record<string, unknown>)[k] = v;
    }
  }
  return base;
}

export const BUILTIN_PRESETS: Preset[] = [
  {
    id: 'balanced',
    name: '均衡日常',
    description: '原画 · 60fps · H.264 8M · 保持常亮，兼顾画质、流畅度与兼容性',
    builtin: true,
    options: createDefaultOptions({
      maxSize: 0,
      maxFps: 60,
      videoBitRate: '8M',
      videoCodec: 'h264',
      stayAwake: true,
    }),
  },
  {
    id: 'gaming',
    name: '高帧游戏 120fps',
    description: '120fps · H.265 16M · D3D11VA 硬解 · 防休眠低延迟',
    builtin: true,
    options: createDefaultOptions({
      maxSize: 0,
      maxFps: 120,
      videoBitRate: '16M',
      videoCodec: 'h265',
      hwdec: 'd3d11va',
      audioBitRate: '128K',
      audioBuffer: 30,
      turnScreenOff: false,
      stayAwake: true,
      keepActive: true,
      keyboardMode: 'uhid',
    }),
  },
  {
    id: 'office',
    name: '低延迟办公',
    description: '1600px · 60fps · 6M · 窗口置顶 + 优先文本输入，适合桌面协同',
    builtin: true,
    options: createDefaultOptions({
      maxSize: 1600,
      maxFps: 60,
      videoBitRate: '6M',
      videoCodec: 'h264',
      turnScreenOff: false,
      stayAwake: true,
      alwaysOnTop: true,
      preferText: true,
      keyboardMode: 'sdk',
    }),
  },
  {
    id: 'flex-desktop',
    name: '弹性桌面虚拟屏',
    description: 'v5.0.1 弹性缩放独立虚拟屏 · 1920×1080/240 · 本地输入法',
    builtin: true,
    options: createDefaultOptions({
      maxSize: 0,
      maxFps: 60,
      videoBitRate: '12M',
      videoCodec: 'h264',
      newDisplayEnabled: true,
      newDisplaySpec: '1920x1080/240',
      flexDisplay: true,
      renderFit: 'unscaled',
      displayImePolicy: 'local',
      vdDestroyContent: true,
      vdSystemDecorations: true,
      stayAwake: true,
      keyboardMode: 'sdk',
    }),
  },
  {
    id: 'wifi-lite',
    name: '省流无线',
    description: '1280px · 30fps · H.265 3M + 缓冲抗抖动，弱网 Wi-Fi 稳连',
    builtin: true,
    options: createDefaultOptions({
      maxSize: 1280,
      maxFps: 30,
      videoBitRate: '3M',
      videoCodec: 'h265',
      videoBuffer: 50,
      audioBitRate: '64K',
      audioBuffer: 80,
      stayAwake: true,
    }),
  },
];

export const BUILTIN_PRESET_LABELS_ZH: Record<
  string,
  { name: string; description: string }
> = {
  balanced: {
    name: '均衡日常',
    description: '原画 · 60fps · H.264 8M · 保持常亮，兼顾画质、流畅度与兼容性',
  },
  gaming: {
    name: '高帧游戏 120fps',
    description: '120fps · H.265 16M · D3D11VA 硬解 · 防休眠低延迟',
  },
  office: {
    name: '低延迟办公',
    description: '1600px · 60fps · 6M · 窗口置顶 + 优先文本输入，适合桌面协同',
  },
  'flex-desktop': {
    name: '弹性桌面虚拟屏',
    description: 'v5.0.1 弹性缩放独立虚拟屏 · 1920×1080/240 · 本地输入法',
  },
  'wifi-lite': {
    name: '省流无线',
    description: '1280px · 30fps · H.265 3M + 缓冲抗抖动，弱网 Wi-Fi 稳连',
  },
};

export const BUILTIN_PRESET_LABELS_EN: Record<
  string,
  { name: string; description: string }
> = {
  balanced: {
    name: 'Balanced',
    description: 'Native · 60fps · H.264 8M · Stay awake for smooth everyday mirroring',
  },
  gaming: {
    name: 'Gaming 120fps',
    description: '120fps · H.265 16M · D3D11VA hardware decode · stay awake & UHID',
  },
  office: {
    name: 'Low-Latency Office',
    description: '1600px · 60fps · 6M · Always on top, stay awake, prefer text',
  },
  'flex-desktop': {
    name: 'Flex Desktop Display',
    description: 'v5.0.1 elastic virtual display · 1920×1080/240 · local IME',
  },
  'wifi-lite': {
    name: 'Low-Bandwidth Wi-Fi',
    description: '1280px · 30fps · H.265 3M + jitter buffers for wireless networks',
  },
};

export function getPresetDisplayText(
  preset: Preset,
  uiLang: 'zh' | 'en'
): { name: string; description: string } {
  if (preset.builtin) {
    const map = uiLang === 'en' ? BUILTIN_PRESET_LABELS_EN : BUILTIN_PRESET_LABELS_ZH;
    if (map[preset.id]) return map[preset.id];
  }
  return { name: preset.name, description: preset.description };
}

export function getBuiltinPresetDefaults(id: string): Preset | null {
  const found = BUILTIN_PRESETS.find((p) => p.id === id);
  return found ? { ...found, options: { ...found.options } } : null;
}

export function isPresetModifiedFromBuiltin(preset: Preset): boolean {
  if (!preset.builtin) return false;
  const def = BUILTIN_PRESETS.find((p) => p.id === preset.id);
  if (!def) return false;
  const keys = Object.keys(def.options) as Array<keyof ScrcpyOptions>;
  return keys.some((k) => preset.options[k] !== def.options[k]);
}

export function createDefaultConfig(): AppConfig {
  return {
    language: 'zh-CN',
    theme: 'system',
    closeToTray: true,
    keepAdbOnExit: true,
    showTitlebarOverlay: true,
    recordDir: '',
    screenshotDir: '',
    pushTarget: '/sdcard/Download/',
    activePresetId: 'balanced',
    presets: BUILTIN_PRESETS.map((p) => ({
      ...p,
      options: { ...p.options },
    })),
    devices: {},
    wifiHistory: [],
  };
}

export function normalizeConfig(raw: Partial<AppConfig> | null | undefined): AppConfig {
  const base = createDefaultConfig();
  if (!raw) return base;
  let presets =
    Array.isArray(raw.presets) && raw.presets.length > 0
      ? raw.presets.map((p) => ({
          ...p,
          options: createDefaultOptions(p.options),
        }))
      : base.presets;

  // Append any missing built-in presets without overwriting user edits on existing ones
  for (const builtin of BUILTIN_PRESETS) {
    if (!presets.some((p) => p.id === builtin.id)) {
      presets = [...presets, { ...builtin, options: { ...builtin.options } }];
    }
  }

  const activePresetId = presets.some((p) => p.id === raw.activePresetId)
    ? (raw.activePresetId as string)
    : presets[0].id;

  const rawLang = typeof raw.language === 'string' ? raw.language : 'zh-CN';
  const language = rawLang.toLowerCase().startsWith('en') ? 'en-US' : 'zh-CN';

  return {
    language,
    theme:
      raw.theme === 'light' || raw.theme === 'dark' || raw.theme === 'system'
        ? raw.theme
        : 'system',
    closeToTray: typeof raw.closeToTray === 'boolean' ? raw.closeToTray : true,
    keepAdbOnExit: typeof raw.keepAdbOnExit === 'boolean' ? raw.keepAdbOnExit : true,
    showTitlebarOverlay:
      typeof raw.showTitlebarOverlay === 'boolean' ? raw.showTitlebarOverlay : true,
    recordDir: typeof raw.recordDir === 'string' ? raw.recordDir : '',
    screenshotDir: typeof raw.screenshotDir === 'string' ? raw.screenshotDir : '',
    pushTarget:
      typeof raw.pushTarget === 'string' && raw.pushTarget.trim()
        ? raw.pushTarget
        : '/sdcard/Download/',
    activePresetId,
    presets,
    devices: raw.devices && typeof raw.devices === 'object' ? raw.devices : {},
    wifiHistory: Array.isArray(raw.wifiHistory) ? raw.wifiHistory : [],
  };
}
