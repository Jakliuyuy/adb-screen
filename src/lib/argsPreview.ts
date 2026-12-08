import type { ScrcpyOptions } from '../types';

/**
 * Shell-like argument splitter matching src-tauri/core/src/scrcpy_args.rs::split_shell_args.
 * Preserves Windows path backslashes outside quotes; inside double quotes only unescapes \" and \\.
 */
export function splitExtraArgs(input: string): string[] {
  const result: string[] = [];
  let current = '';
  let hasToken = false;
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote !== null) {
      if (ch === quote) {
        quote = null;
      } else if (quote === '"' && ch === '\\') {
        const next = input[i + 1];
        if (next === '"' || next === '\\') {
          current += next;
          i++;
        } else {
          current += ch;
        }
      } else {
        current += ch;
      }
    } else {
      if (/\s/.test(ch)) {
        if (hasToken) {
          result.push(current);
          current = '';
          hasToken = false;
        }
      } else if (ch === '"' || ch === "'") {
        quote = ch;
        hasToken = true;
      } else {
        current += ch;
        hasToken = true;
      }
    }
  }

  if (hasToken) {
    result.push(current);
  }
  return result;
}

export function buildLocalScrcpyArgs(params: {
  serial: string | null;
  options: ScrcpyOptions;
  recordDir: string;
  otgMode: boolean;
  overrideStartApp?: string | null;
  overrideNewDisplay?: boolean | null;
}): string[] {
  const { serial, options: o, recordDir, otgMode, overrideStartApp, overrideNewDisplay } =
    params;
  const args: string[] = [];
  const serialTrimmed = serial?.trim() || '';

  // 1. OTG Mode (pure USB HID via libusb/AOA)
  if (otgMode) {
    args.push('--otg');
    if (serialTrimmed) args.push('-s', serialTrimmed);
    if (o.keyboardMode === 'aoa' || o.keyboardMode === 'disabled') {
      args.push(`--keyboard=${o.keyboardMode}`);
    }
    if (o.mouseMode === 'aoa' || o.mouseMode === 'disabled') {
      args.push(`--mouse=${o.mouseMode}`);
    }
    if (o.gamepadMode === 'aoa' || o.gamepadMode === 'disabled') {
      args.push(`--gamepad=${o.gamepadMode}`);
    }
    if (o.shortcutMod.trim()) {
      args.push(`--shortcut-mod=${o.shortcutMod.trim()}`);
    }
    if (o.alwaysOnTop) args.push('--always-on-top');
    if (o.windowBorderless) args.push('--window-borderless');
    if (o.fullscreen) args.push('--fullscreen');
    if (o.windowTitle.trim()) {
      args.push(`--window-title=${o.windowTitle.trim()}`);
    }
    if (o.extraArgs.trim()) {
      args.push(...splitExtraArgs(o.extraArgs));
    }
    return args;
  }

  // 2. Target serial
  if (serialTrimmed) {
    args.push('-s', serialTrimmed);
  }

  const isCamera = o.videoEnabled && o.videoSource === 'camera';
  const isNewDisplay =
    o.videoEnabled &&
    !isCamera &&
    (typeof overrideNewDisplay === 'boolean' ? overrideNewDisplay : o.newDisplayEnabled);
  const useFlexDisplay = isNewDisplay && o.flexDisplay && !o.noControl;
  const displayIdTrimmed = o.displayId.trim();
  const isSecondaryDisplay =
    isNewDisplay ||
    (o.videoEnabled && !isCamera && displayIdTrimmed !== '' && displayIdTrimmed !== '0');

  // 3. Video / Display / Camera flags
  if (!o.videoEnabled) {
    args.push('--no-video');
  } else {
    const cameraSizeTrimmed = o.cameraSize.trim();
    const hasCameraSize = isCamera && cameraSizeTrimmed.length > 0;

    if (isCamera) {
      args.push('--video-source=camera');
      // scrcpy v5.0.1: Cannot specify both --camera-id and --camera-facing
      if (o.cameraId.trim()) {
        args.push(`--camera-id=${o.cameraId.trim()}`);
      } else if (o.cameraFacing.trim()) {
        args.push(`--camera-facing=${o.cameraFacing.trim()}`);
      }
      if (hasCameraSize) {
        args.push(`--camera-size=${cameraSizeTrimmed}`);
      } else if (o.cameraAr.trim()) {
        args.push(`--camera-ar=${o.cameraAr.trim()}`);
      }
      if (o.cameraFps > 0) {
        args.push(`--camera-fps=${o.cameraFps}`);
        if (o.cameraHighSpeed) {
          args.push('--camera-high-speed');
        }
      }
    } else {
      if (isNewDisplay) {
        const spec = o.newDisplaySpec.trim();
        args.push(spec ? `--new-display=${spec}` : '--new-display');
        if (useFlexDisplay) args.push('--flex-display');
        if (!o.vdDestroyContent) args.push('--no-vd-destroy-content');
        if (!o.vdSystemDecorations) args.push('--no-vd-system-decorations');
      } else if (displayIdTrimmed) {
        args.push(`--display-id=${displayIdTrimmed}`);
      }

      if (isSecondaryDisplay && o.displayImePolicy.trim()) {
        args.push(`--display-ime-policy=${o.displayImePolicy.trim()}`);
      }
    }

    // Common video encoding / rendering flags
    const renderFit = o.renderFit.trim();
    if (renderFit) {
      const isDefaultFit = useFlexDisplay
        ? renderFit === 'unscaled'
        : renderFit === 'letterbox';
      if (!isDefaultFit) {
        args.push(`--render-fit=${renderFit}`);
      }
    }

    if (o.maxSize > 0 && !hasCameraSize) {
      args.push(`--max-size=${o.maxSize}`);
    }
    if (o.maxFps > 0) {
      args.push(`--max-fps=${o.maxFps}`);
    }
    if (o.videoBitRate.trim()) {
      args.push('-b', o.videoBitRate.trim());
    }
    const vcodec = o.videoCodec.trim();
    const vencoder = o.videoEncoder.trim();
    if (vcodec && (vcodec !== 'h264' || vencoder !== '')) {
      args.push(`--video-codec=${vcodec}`);
    }
    if (vencoder) {
      args.push(`--video-encoder=${vencoder}`);
    }
    const hwdec = o.hwdec.trim();
    if (hwdec && hwdec !== 'auto' && !o.noVideoPlayback) {
      args.push(`--hwdec=${hwdec}`);
    }
    if (o.minSizeAlignment > 1) {
      args.push(`--min-size-alignment=${o.minSizeAlignment}`);
    }
    if (o.ignoreVideoEncoderConstraints) {
      args.push('--ignore-video-encoder-constraints');
    }
    if (o.noDownsizeOnError) {
      args.push('--no-downsize-on-error');
    }
    if (o.videoBuffer > 0) {
      args.push(`--video-buffer=${o.videoBuffer}`);
    }
    if (o.crop.trim() && !useFlexDisplay) {
      args.push(`--crop=${o.crop.trim()}`);
    }
    if (o.captureOrientation.trim()) {
      args.push(`--capture-orientation=${o.captureOrientation.trim()}`);
    }
    if (o.displayOrientation.trim()) {
      args.push(`--display-orientation=${o.displayOrientation.trim()}`);
    }
    if (o.noVideoPlayback) {
      args.push('--no-video-playback');
    } else if (o.printFps) {
      args.push('--print-fps');
    }
  }

  // 4. Audio flags
  if (!o.audioEnabled) {
    args.push('--no-audio');
  } else {
    const asrc = o.audioSource.trim();
    if (asrc && asrc !== 'output') {
      args.push(`--audio-source=${asrc}`);
    }
    if (asrc === 'playback' && o.audioDup) {
      args.push('--audio-dup');
    }
    const acodec = o.audioCodec.trim();
    const aencoder = o.audioEncoder.trim();
    if (acodec && (acodec !== 'opus' || aencoder !== '')) {
      args.push(`--audio-codec=${acodec}`);
    }
    if (o.audioBitRate.trim() && acodec !== 'flac' && acodec !== 'raw') {
      args.push(`--audio-bit-rate=${o.audioBitRate.trim()}`);
    }
    if (aencoder && acodec !== 'raw') {
      args.push(`--audio-encoder=${aencoder}`);
    }
    if (o.audioBuffer > 0 && o.audioBuffer !== 50) {
      args.push(`--audio-buffer=${o.audioBuffer}`);
    }
    if (o.noAudioPlayback) {
      args.push('--no-audio-playback');
    }
  }

  // 5. Control, Power & Window flags
  if (o.noControl) {
    args.push('--no-control');
  } else {
    const kb = o.keyboardMode.trim();
    if (kb && kb !== 'sdk') {
      args.push(`--keyboard=${kb}`);
    }
    const mouse = o.mouseMode.trim();
    if (mouse && mouse !== 'sdk') {
      args.push(`--mouse=${mouse}`);
    }
    const gamepad = o.gamepadMode.trim();
    if (gamepad && gamepad !== 'disabled') {
      args.push(`--gamepad=${gamepad}`);
    }
    // scrcpy v5.0.1: --prefer-text, --raw-key-events, --no-key-repeat are specific to --keyboard=sdk
    // --prefer-text and --raw-key-events are mutually incompatible
    if (kb === '' || kb === 'sdk') {
      if (o.rawKeyEvents) {
        args.push('--raw-key-events');
      } else if (o.preferText) {
        args.push('--prefer-text');
      }
      if (o.noKeyRepeat) {
        args.push('--no-key-repeat');
      }
    }
    if (o.turnScreenOff) args.push('--turn-screen-off');
    if (o.stayAwake) args.push('--stay-awake');
    if (o.keepActive) args.push('--keep-active');
    if (o.powerOffOnClose) args.push('--power-off-on-close');
    if (o.noPowerOn) args.push('--no-power-on');
    if (o.showTouches) args.push('--show-touches');
    if (o.noClipboardAutosync) args.push('--no-clipboard-autosync');
  }

  if (o.shortcutMod.trim()) args.push(`--shortcut-mod=${o.shortcutMod.trim()}`);
  if (o.alwaysOnTop) args.push('--always-on-top');
  if (o.windowBorderless) args.push('--window-borderless');
  if (o.fullscreen) args.push('--fullscreen');
  if (o.windowTitle.trim()) args.push(`--window-title=${o.windowTitle.trim()}`);
  if (o.noWindowAspectRatioLock) args.push('--no-window-aspect-ratio-lock');
  if (o.noCleanup) args.push('--no-cleanup');
  if (o.forceAdbForward) args.push('--force-adb-forward');

  // 6. Start App
  const startAppVal =
    overrideStartApp && overrideStartApp.trim()
      ? overrideStartApp.trim()
      : o.startApp.trim();
  if (startAppVal) {
    args.push(`--start-app=${startAppVal}`);
  }

  // 7. Recording
  if (o.recordEnabled) {
    const dir = recordDir.trim() || 'recordings';
    const sep = dir.includes('\\') ? '\\' : '/';
    const cleanDir = dir.replace(/[\\/]+$/, '');
    const fmt = o.recordFormat || 'mp4';
    args.push(`--record=${cleanDir}${sep}scrcpy_<timestamp>.${fmt}`);
    args.push(`--record-format=${fmt}`);
  }

  // 8. Extra user CLI args
  if (o.extraArgs.trim()) {
    args.push(...splitExtraArgs(o.extraArgs));
  }

  return args;
}

export function formatCommandPreview(args: string[]): string {
  const quoted = args.map((arg) =>
    arg.length === 0 || /[\s"&|;]/.test(arg)
      ? `"${arg.replace(/"/g, '\\"')}"`
      : arg
  );
  return `scrcpy.exe${quoted.length ? ' ' + quoted.join(' ') : ''}`;
}
