import { useState } from 'react';
import { Camera, Loader2, Search, Usb } from 'lucide-react';
import { t } from '../../lib/i18n';
import type { CameraList, Language, ScrcpyOptions } from '../../types';
import {
  AppleSwitch,
  ChipSelect,
  OptionGroup,
  OptionRow,
  SegmentedControl,
} from '../ui/Controls';

interface ControlViewProps {
  lang: Language;
  options: ScrcpyOptions;
  hasTargetDevice: boolean;
  onUpdateOptions: (patch: Partial<ScrcpyOptions>) => void;
  onQueryCameras: () => Promise<CameraList | null>;
  onStartOtg: (otgConfig: {
    keyboard: 'aoa' | 'disabled';
    mouse: 'aoa' | 'disabled';
    gamepad: 'aoa' | 'disabled';
  }) => void;
}

export function ControlView({
  lang,
  options,
  hasTargetDevice,
  onUpdateOptions,
  onQueryCameras,
  onStartOtg,
}: ControlViewProps) {
  const [cameras, setCameras] = useState<CameraList | null>(null);
  const [loadingCameras, setLoadingCameras] = useState(false);

  const [otgKeyboard, setOtgKeyboard] = useState<'aoa' | 'disabled'>('aoa');
  const [otgMouse, setOtgMouse] = useState<'aoa' | 'disabled'>('aoa');
  const [otgGamepad, setOtgGamepad] = useState<'aoa' | 'disabled'>('disabled');

  const handleQueryCameras = async () => {
    setLoadingCameras(true);
    try {
      const res = await onQueryCameras();
      if (res) setCameras(res);
    } finally {
      setLoadingCameras(false);
    }
  };

  const controlDisabled = options.noControl;
  const sdkKeyboardOnlyDisabled = controlDisabled || options.keyboardMode !== 'sdk';
  const cameraEnabled = options.videoSource === 'camera';
  const hasCameraSize = options.cameraSize.trim().length > 0;

  return (
    <div className="view-container">
      <div className="view-header">
        <div>
          <h1 className="view-title">{t(lang, 'controlTitle')}</h1>
          <p className="view-subtitle">{t(lang, 'controlSubtitle')}</p>
        </div>
      </div>

      {/* Input & Control */}
      <OptionGroup title={t(lang, 'inputSection')}>
        <OptionRow
          title={t(lang, 'noControl')}
          description={t(lang, 'noControlDesc')}
        >
          <AppleSwitch
            checked={options.noControl}
            label={t(lang, 'noControl')}
            onChange={(v) => onUpdateOptions({ noControl: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'keyboardMode')}>
          <SegmentedControl
            value={options.keyboardMode}
            disabled={controlDisabled}
            ariaLabel={t(lang, 'keyboardMode')}
            options={[
              { value: 'sdk', label: 'SDK' },
              { value: 'uhid', label: 'UHID' },
              { value: 'aoa', label: 'AOA' },
              { value: 'disabled', label: t(lang, 'modeDisabled') },
            ]}
            onChange={(v) => onUpdateOptions({ keyboardMode: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'mouseMode')}>
          <SegmentedControl
            value={options.mouseMode}
            disabled={controlDisabled}
            ariaLabel={t(lang, 'mouseMode')}
            options={[
              { value: 'sdk', label: 'SDK' },
              { value: 'uhid', label: 'UHID' },
              { value: 'aoa', label: 'AOA' },
              { value: 'disabled', label: t(lang, 'modeDisabled') },
            ]}
            onChange={(v) => onUpdateOptions({ mouseMode: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'gamepadMode')}>
          <SegmentedControl
            value={options.gamepadMode}
            disabled={controlDisabled}
            ariaLabel={t(lang, 'gamepadMode')}
            options={[
              { value: 'disabled', label: t(lang, 'modeDisabled') },
              { value: 'uhid', label: 'UHID' },
              { value: 'aoa', label: 'AOA' },
            ]}
            onChange={(v) => onUpdateOptions({ gamepadMode: v })}
          />
        </OptionRow>

        <OptionRow
          title={t(lang, 'preferText')}
          description={t(lang, 'preferTextDesc')}
        >
          <AppleSwitch
            checked={options.preferText}
            disabled={sdkKeyboardOnlyDisabled}
            label={t(lang, 'preferText')}
            onChange={(v) =>
              onUpdateOptions(
                v ? { preferText: true, rawKeyEvents: false } : { preferText: false }
              )
            }
          />
        </OptionRow>

        <OptionRow title={t(lang, 'rawKeyEvents')}>
          <AppleSwitch
            checked={options.rawKeyEvents}
            disabled={sdkKeyboardOnlyDisabled}
            label={t(lang, 'rawKeyEvents')}
            onChange={(v) =>
              onUpdateOptions(
                v ? { rawKeyEvents: true, preferText: false } : { rawKeyEvents: false }
              )
            }
          />
        </OptionRow>

        <OptionRow title={t(lang, 'noKeyRepeat')}>
          <AppleSwitch
            checked={options.noKeyRepeat}
            disabled={sdkKeyboardOnlyDisabled}
            label={t(lang, 'noKeyRepeat')}
            onChange={(v) => onUpdateOptions({ noKeyRepeat: v })}
          />
        </OptionRow>

        <OptionRow
          title={t(lang, 'shortcutMod')}
          description={t(lang, 'shortcutModDesc')}
        >
          <ChipSelect
            value={options.shortcutMod}
            disabled={controlDisabled}
            options={[
              { value: '', label: 'Default' },
              { value: 'lalt', label: 'lalt' },
              { value: 'ralt', label: 'ralt' },
              { value: 'lctrl', label: 'lctrl' },
              { value: 'lsuper', label: 'lsuper' },
            ]}
            onChange={(v) => onUpdateOptions({ shortcutMod: v })}
          />
          <input
            type="text"
            className="apple-input apple-input-sm apple-input-mono"
            style={{ width: 120 }}
            disabled={controlDisabled}
            value={options.shortcutMod}
            placeholder="lalt,lsuper"
            onChange={(e) => onUpdateOptions({ shortcutMod: e.target.value })}
          />
        </OptionRow>
      </OptionGroup>

      {/* Power & Window */}
      <OptionGroup title={t(lang, 'powerWindowSection')}>
        <OptionRow title={t(lang, 'turnScreenOff')}>
          <AppleSwitch
            checked={options.turnScreenOff}
            label={t(lang, 'turnScreenOff')}
            onChange={(v) => onUpdateOptions({ turnScreenOff: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'stayAwake')}>
          <AppleSwitch
            checked={options.stayAwake}
            label={t(lang, 'stayAwake')}
            onChange={(v) => onUpdateOptions({ stayAwake: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'keepActive')}>
          <AppleSwitch
            checked={options.keepActive}
            label={t(lang, 'keepActive')}
            onChange={(v) => onUpdateOptions({ keepActive: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'powerOffOnClose')}>
          <AppleSwitch
            checked={options.powerOffOnClose}
            label={t(lang, 'powerOffOnClose')}
            onChange={(v) => onUpdateOptions({ powerOffOnClose: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'noPowerOn')}>
          <AppleSwitch
            checked={options.noPowerOn}
            label={t(lang, 'noPowerOn')}
            onChange={(v) => onUpdateOptions({ noPowerOn: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'showTouches')}>
          <AppleSwitch
            checked={options.showTouches}
            label={t(lang, 'showTouches')}
            onChange={(v) => onUpdateOptions({ showTouches: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'alwaysOnTop')}>
          <AppleSwitch
            checked={options.alwaysOnTop}
            label={t(lang, 'alwaysOnTop')}
            onChange={(v) => onUpdateOptions({ alwaysOnTop: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'windowBorderless')}>
          <AppleSwitch
            checked={options.windowBorderless}
            label={t(lang, 'windowBorderless')}
            onChange={(v) => onUpdateOptions({ windowBorderless: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'fullscreen')}>
          <AppleSwitch
            checked={options.fullscreen}
            label={t(lang, 'fullscreen')}
            onChange={(v) => onUpdateOptions({ fullscreen: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'windowTitle')}>
          <input
            type="text"
            className="apple-input apple-input-sm"
            style={{ width: 220 }}
            value={options.windowTitle}
            placeholder={t(lang, 'windowTitlePlaceholder')}
            onChange={(e) => onUpdateOptions({ windowTitle: e.target.value })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'noAspectLock')}>
          <AppleSwitch
            checked={options.noWindowAspectRatioLock}
            label={t(lang, 'noAspectLock')}
            onChange={(v) => onUpdateOptions({ noWindowAspectRatioLock: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'noClipboardSync')}>
          <AppleSwitch
            checked={options.noClipboardAutosync}
            label={t(lang, 'noClipboardSync')}
            onChange={(v) => onUpdateOptions({ noClipboardAutosync: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'noCleanup')}>
          <AppleSwitch
            checked={options.noCleanup}
            label={t(lang, 'noCleanup')}
            onChange={(v) => onUpdateOptions({ noCleanup: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'forceAdbForward')}>
          <AppleSwitch
            checked={options.forceAdbForward}
            label={t(lang, 'forceAdbForward')}
            onChange={(v) => onUpdateOptions({ forceAdbForward: v })}
          />
        </OptionRow>
      </OptionGroup>

      {/* Camera Mirroring */}
      <OptionGroup
        title={t(lang, 'cameraSection')}
        trailing={
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!hasTargetDevice || loadingCameras}
            onClick={handleQueryCameras}
          >
            {loadingCameras ? (
              <Loader2 size={13} className="spin" />
            ) : (
              <Search size={13} strokeWidth={1.9} />
            )}
            <span>{t(lang, 'queryCameras')}</span>
          </button>
        }
      >
        <OptionRow
          title={t(lang, 'enableCameraSource')}
          description={t(lang, 'enableCameraSourceDesc')}
        >
          <AppleSwitch
            checked={cameraEnabled}
            label={t(lang, 'enableCameraSource')}
            onChange={(v) =>
              onUpdateOptions({
                videoSource: v ? 'camera' : 'display',
                videoEnabled: v ? true : options.videoEnabled,
              })
            }
          />
        </OptionRow>

        <OptionRow title={t(lang, 'cameraFacing')}>
          <SegmentedControl
            value={options.cameraFacing}
            disabled={!cameraEnabled}
            ariaLabel={t(lang, 'cameraFacing')}
            options={[
              { value: '', label: t(lang, 'cameraFacingAuto') },
              { value: 'back', label: t(lang, 'cameraFacingBack') },
              { value: 'front', label: t(lang, 'cameraFacingFront') },
              { value: 'external', label: t(lang, 'cameraFacingExternal') },
            ]}
            onChange={(v) => onUpdateOptions({ cameraFacing: v })}
          />
        </OptionRow>

        {cameras && cameras.cameras.length > 0 && (
          <div className="info-banner">
            <div className="chip-group">
              {cameras.cameras.map((cam) => {
                const match = cam.match(/(?:--camera-id=|id=)(\S+)/);
                const id = match ? match[1].replace(/[,)]$/, '') : cam;
                return (
                  <button
                    key={cam}
                    type="button"
                    className="choice-chip tnum"
                    aria-pressed={options.cameraId === id}
                    onClick={() =>
                      onUpdateOptions({
                        videoSource: 'camera',
                        cameraId: id,
                      })
                    }
                  >
                    <Camera size={11} strokeWidth={2} style={{ marginRight: 4 }} />
                    {cam}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <OptionRow title={t(lang, 'cameraId')}>
          <input
            type="text"
            className="apple-input apple-input-sm apple-input-mono tnum"
            style={{ width: 120 }}
            disabled={!cameraEnabled}
            value={options.cameraId}
            placeholder="0"
            onChange={(e) => onUpdateOptions({ cameraId: e.target.value })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'cameraSize')}>
          <input
            type="text"
            className="apple-input apple-input-sm apple-input-mono tnum"
            style={{ width: 150 }}
            disabled={!cameraEnabled}
            value={options.cameraSize}
            placeholder="1920x1080"
            onChange={(e) => onUpdateOptions({ cameraSize: e.target.value })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'cameraAr')}>
          <input
            type="text"
            className="apple-input apple-input-sm apple-input-mono tnum"
            style={{ width: 120 }}
            disabled={!cameraEnabled || hasCameraSize}
            value={options.cameraAr}
            placeholder="16:9"
            onChange={(e) => onUpdateOptions({ cameraAr: e.target.value })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'cameraFps')}>
          <input
            type="number"
            className="apple-input apple-input-sm tnum"
            style={{ width: 96 }}
            min={0}
            max={240}
            disabled={!cameraEnabled}
            value={options.cameraFps}
            onChange={(e) => {
              const fps = Math.max(0, parseInt(e.target.value, 10) || 0);
              onUpdateOptions({
                cameraFps: fps,
                cameraHighSpeed: fps > 0 ? options.cameraHighSpeed : false,
              });
            }}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'cameraHighSpeed')}>
          <AppleSwitch
            checked={options.cameraHighSpeed && options.cameraFps > 0}
            disabled={!cameraEnabled || options.cameraFps <= 0}
            label={t(lang, 'cameraHighSpeed')}
            onChange={(v) => onUpdateOptions({ cameraHighSpeed: v })}
          />
        </OptionRow>
      </OptionGroup>

      {/* Dedicated ADB-free OTG Mode Card */}
      <section className="section-block">
        <div className="section-header-row">
          <h2 className="section-title">{t(lang, 'otgSection')}</h2>
        </div>

        <div className="list-group">
          <div style={{ padding: '12px 14px 8px', fontSize: 'var(--t-footnote)', color: 'var(--label-2)', lineHeight: 1.55 }}>
            {t(lang, 'otgExplainer')}
          </div>

          <OptionRow title={t(lang, 'otgKeyboard')}>
            <AppleSwitch
              checked={otgKeyboard === 'aoa'}
              label={t(lang, 'otgKeyboard')}
              onChange={(v) => setOtgKeyboard(v ? 'aoa' : 'disabled')}
            />
          </OptionRow>

          <OptionRow title={t(lang, 'otgMouse')}>
            <AppleSwitch
              checked={otgMouse === 'aoa'}
              label={t(lang, 'otgMouse')}
              onChange={(v) => setOtgMouse(v ? 'aoa' : 'disabled')}
            />
          </OptionRow>

          <OptionRow title={t(lang, 'otgGamepad')}>
            <AppleSwitch
              checked={otgGamepad === 'aoa'}
              label={t(lang, 'otgGamepad')}
              onChange={(v) => setOtgGamepad(v ? 'aoa' : 'disabled')}
            />
          </OptionRow>

          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              padding: '10px 14px 12px',
            }}
          >
            <button
              type="button"
              className="btn btn-primary"
              onClick={() =>
                onStartOtg({
                  keyboard: otgKeyboard,
                  mouse: otgMouse,
                  gamepad: otgGamepad,
                })
              }
            >
              <Usb size={15} strokeWidth={2} />
              <span>{t(lang, 'startOtgAction')}</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
