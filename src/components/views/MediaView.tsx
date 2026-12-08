import { useState } from 'react';
import {
  FolderOpen,
  FolderSearch,
  Loader2,
  Monitor,
  Search,
} from 'lucide-react';
import { t } from '../../lib/i18n';
import type {
  DisplayList,
  EncoderList,
  Language,
  ScrcpyOptions,
} from '../../types';
import {
  AppleSwitch,
  ChipSelect,
  OptionGroup,
  OptionRow,
  SegmentedControl,
} from '../ui/Controls';

interface MediaViewProps {
  lang: Language;
  options: ScrcpyOptions;
  showTitlebarOverlay: boolean;
  recordDir: string;
  defaultRecordDir: string;
  hasTargetDevice: boolean;
  onUpdateOptions: (patch: Partial<ScrcpyOptions>) => void;
  onUpdateShowTitlebarOverlay: (v: boolean) => void;
  onUpdateRecordDir: (dir: string) => void;
  onPickRecordDir: () => void;
  onOpenRecordDir: () => void;
  onQueryEncoders: () => Promise<EncoderList | null>;
  onQueryDisplays: () => Promise<DisplayList | null>;
}

const AUDIO_SOURCES = [
  'output',
  'playback',
  'mic',
  'mic-unprocessed',
  'mic-camcorder',
  'mic-voice-recognition',
  'mic-voice-communication',
  'voice-call',
  'voice-call-uplink',
  'voice-call-downlink',
  'voice-performance',
];

const ORIENTATIONS = ['', '0', '90', '180', '270', 'flip0', 'flip90', 'flip180', 'flip270'];

export function MediaView({
  lang,
  options,
  showTitlebarOverlay,
  recordDir,
  defaultRecordDir,
  hasTargetDevice,
  onUpdateOptions,
  onUpdateShowTitlebarOverlay,
  onUpdateRecordDir,
  onPickRecordDir,
  onOpenRecordDir,
  onQueryEncoders,
  onQueryDisplays,
}: MediaViewProps) {
  const [encoders, setEncoders] = useState<EncoderList | null>(null);
  const [loadingEncoders, setLoadingEncoders] = useState(false);
  const [displays, setDisplays] = useState<DisplayList | null>(null);
  const [loadingDisplays, setLoadingDisplays] = useState(false);

  const handleQueryEncoders = async () => {
    setLoadingEncoders(true);
    try {
      const res = await onQueryEncoders();
      if (res) setEncoders(res);
    } finally {
      setLoadingEncoders(false);
    }
  };

  const handleQueryDisplays = async () => {
    setLoadingDisplays(true);
    try {
      const res = await onQueryDisplays();
      if (res) setDisplays(res);
    } finally {
      setLoadingDisplays(false);
    }
  };

  const videoDisabled = !options.videoEnabled;
  const audioDisabled = !options.audioEnabled;
  const losslessAudio =
    options.audioCodec === 'flac' || options.audioCodec === 'raw';

  return (
    <div className="view-container">
      <div className="view-header">
        <div>
          <h1 className="view-title">{t(lang, 'mediaTitle')}</h1>
          <p className="view-subtitle">{t(lang, 'mediaSubtitle')}</p>
        </div>
      </div>

      {/* Video Section */}
      <OptionGroup
        title={t(lang, 'videoSection')}
        trailing={
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!hasTargetDevice || loadingEncoders}
            onClick={handleQueryEncoders}
          >
            {loadingEncoders ? (
              <Loader2 size={13} className="spin" />
            ) : (
              <Search size={13} strokeWidth={1.9} />
            )}
            <span>{t(lang, 'queryEncoders')}</span>
          </button>
        }
      >
        <OptionRow
          title={t(lang, 'enableVideo')}
          description={t(lang, 'enableVideoDesc')}
        >
          <AppleSwitch
            checked={options.videoEnabled}
            label={t(lang, 'enableVideo')}
            onChange={(v) => onUpdateOptions({ videoEnabled: v })}
          />
        </OptionRow>

        <OptionRow
          title={t(lang, 'maxResolution')}
          description={t(lang, 'maxResolutionDesc')}
        >
          <ChipSelect
            value={options.maxSize}
            disabled={videoDisabled}
            options={[
              { value: 0, label: t(lang, 'originalRes') },
              { value: 720, label: '720' },
              { value: 1080, label: '1080' },
              { value: 1440, label: '1440' },
              { value: 1920, label: '1920' },
              { value: 2560, label: '2560' },
            ]}
            onChange={(v) => onUpdateOptions({ maxSize: v })}
          />
        </OptionRow>

        <OptionRow
          title={t(lang, 'maxFps')}
          description={t(lang, 'maxFpsDesc')}
        >
          <ChipSelect
            value={options.maxFps}
            disabled={videoDisabled}
            options={[
              { value: 0, label: t(lang, 'unlimited') },
              { value: 30, label: '30' },
              { value: 60, label: '60' },
              { value: 90, label: '90' },
              { value: 120, label: '120' },
              { value: 144, label: '144' },
            ]}
            onChange={(v) => onUpdateOptions({ maxFps: v })}
          />
        </OptionRow>

        <OptionRow
          title={t(lang, 'videoBitrate')}
          description={t(lang, 'videoBitrateDesc')}
        >
          <ChipSelect
            value={options.videoBitRate}
            disabled={videoDisabled}
            options={[
              { value: '2M', label: '2M' },
              { value: '4M', label: '4M' },
              { value: '8M', label: '8M' },
              { value: '12M', label: '12M' },
              { value: '16M', label: '16M' },
              { value: '24M', label: '24M' },
            ]}
            onChange={(v) => onUpdateOptions({ videoBitRate: v })}
          />
          <input
            type="text"
            className="apple-input apple-input-sm apple-input-mono tnum"
            style={{ width: 76 }}
            disabled={videoDisabled}
            value={options.videoBitRate}
            aria-label={t(lang, 'videoBitrate')}
            onChange={(e) => onUpdateOptions({ videoBitRate: e.target.value })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'videoCodec')}>
          <SegmentedControl
            value={options.videoCodec}
            disabled={videoDisabled}
            ariaLabel={t(lang, 'videoCodec')}
            options={[
              { value: 'h264', label: 'H.264' },
              { value: 'h265', label: 'H.265' },
              { value: 'av1', label: 'AV1' },
              { value: 'vp8', label: 'VP8' },
              { value: 'vp9', label: 'VP9' },
            ]}
            onChange={(v) => onUpdateOptions({ videoCodec: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'hwdec')} description={t(lang, 'hwdecDesc')}>
          <SegmentedControl
            value={options.hwdec}
            disabled={videoDisabled || options.noVideoPlayback}
            ariaLabel={t(lang, 'hwdec')}
            options={[
              { value: 'auto', label: t(lang, 'hwdecAuto') },
              { value: 'd3d11va', label: 'D3D11VA' },
              { value: 'disabled', label: t(lang, 'hwdecDisabled') },
            ]}
            onChange={(v) => onUpdateOptions({ hwdec: v })}
          />
        </OptionRow>

        <OptionRow
          title={t(lang, 'minSizeAlignment')}
          description={t(lang, 'minSizeAlignmentDesc')}
        >
          <SegmentedControl
            value={options.minSizeAlignment}
            disabled={videoDisabled}
            ariaLabel={t(lang, 'minSizeAlignment')}
            options={[
              { value: 1, label: '1' },
              { value: 2, label: '2' },
              { value: 4, label: '4' },
              { value: 8, label: '8' },
              { value: 16, label: '16' },
            ]}
            onChange={(v) => onUpdateOptions({ minSizeAlignment: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'videoEncoder')}>
          {encoders && encoders.video.length > 0 && (
            <select
              className="apple-select apple-input-sm"
              style={{ maxWidth: 210 }}
              disabled={videoDisabled}
              value={options.videoEncoder}
              onChange={(e) => onUpdateOptions({ videoEncoder: e.target.value })}
            >
              <option value="">{t(lang, 'videoEncoderPlaceholder')}</option>
              {encoders.video.map((enc) => (
                <option key={`${enc.codec}-${enc.name}`} value={enc.name}>
                  [{enc.codec}] {enc.name}
                </option>
              ))}
            </select>
          )}
          <input
            type="text"
            className="apple-input apple-input-sm apple-input-mono"
            style={{ width: 190 }}
            disabled={videoDisabled}
            value={options.videoEncoder}
            placeholder={t(lang, 'videoEncoderPlaceholder')}
            onChange={(e) => onUpdateOptions({ videoEncoder: e.target.value })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'displayId')}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!hasTargetDevice || loadingDisplays || videoDisabled}
            onClick={handleQueryDisplays}
          >
            {loadingDisplays ? (
              <Loader2 size={13} className="spin" />
            ) : (
              <Monitor size={13} strokeWidth={1.9} />
            )}
            <span>{t(lang, 'queryDisplays')}</span>
          </button>
          <input
            type="text"
            className="apple-input apple-input-sm apple-input-mono tnum"
            style={{ width: 140 }}
            disabled={videoDisabled || options.newDisplayEnabled}
            value={options.displayId}
            placeholder={t(lang, 'displayIdPlaceholder')}
            onChange={(e) => onUpdateOptions({ displayId: e.target.value })}
          />
        </OptionRow>

        {displays && displays.displays.length > 0 && (
          <div className="info-banner">
            <div className="chip-group">
              {displays.displays.map((disp) => {
                const idMatch = disp.match(/(?:--display-id=|^)(\d+)/);
                const id = idMatch ? idMatch[1] : disp;
                return (
                  <button
                    key={disp}
                    type="button"
                    className="choice-chip tnum"
                    aria-pressed={options.displayId === id}
                    onClick={() => onUpdateOptions({ displayId: id })}
                  >
                    {disp}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <OptionRow
          title={t(lang, 'videoBuffer')}
          description={t(lang, 'videoBufferDesc')}
        >
          <input
            type="number"
            className="apple-input apple-input-sm tnum"
            style={{ width: 96 }}
            min={0}
            max={2000}
            step={10}
            disabled={videoDisabled}
            value={options.videoBuffer}
            onChange={(e) =>
              onUpdateOptions({
                videoBuffer: Math.max(0, parseInt(e.target.value, 10) || 0),
              })
            }
          />
        </OptionRow>

        <OptionRow
          title={t(lang, 'crop')}
          description={
            options.newDisplayEnabled && options.flexDisplay
              ? t(lang, 'cropFlexWarning')
              : undefined
          }
        >
          <input
            type="text"
            className="apple-input apple-input-sm apple-input-mono tnum"
            style={{ width: 250 }}
            disabled={videoDisabled || (options.newDisplayEnabled && options.flexDisplay)}
            value={options.crop}
            placeholder={t(lang, 'cropPlaceholder')}
            onChange={(e) => onUpdateOptions({ crop: e.target.value })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'captureOrientation')}>
          <select
            className="apple-select apple-input-sm"
            disabled={videoDisabled}
            value={options.captureOrientation}
            onChange={(e) =>
              onUpdateOptions({ captureOrientation: e.target.value })
            }
          >
            {ORIENTATIONS.map((ori) => (
              <option key={ori || 'auto'} value={ori}>
                {ori || t(lang, 'orientationAuto')}
              </option>
            ))}
          </select>
        </OptionRow>

        <OptionRow title={t(lang, 'displayOrientation')}>
          <select
            className="apple-select apple-input-sm"
            disabled={videoDisabled}
            value={options.displayOrientation}
            onChange={(e) =>
              onUpdateOptions({ displayOrientation: e.target.value })
            }
          >
            {ORIENTATIONS.map((ori) => (
              <option key={ori || 'auto'} value={ori}>
                {ori || t(lang, 'orientationAuto')}
              </option>
            ))}
          </select>
        </OptionRow>

        <OptionRow
          title={t(lang, 'ignoreEncoderConstraints')}
          description={t(lang, 'ignoreEncoderConstraintsDesc')}
        >
          <AppleSwitch
            checked={options.ignoreVideoEncoderConstraints}
            disabled={videoDisabled}
            label={t(lang, 'ignoreEncoderConstraints')}
            onChange={(v) =>
              onUpdateOptions({ ignoreVideoEncoderConstraints: v })
            }
          />
        </OptionRow>

        <OptionRow
          title={t(lang, 'noDownsizeOnError')}
          description={t(lang, 'noDownsizeOnErrorDesc')}
        >
          <AppleSwitch
            checked={options.noDownsizeOnError}
            disabled={videoDisabled}
            label={t(lang, 'noDownsizeOnError')}
            onChange={(v) => onUpdateOptions({ noDownsizeOnError: v })}
          />
        </OptionRow>

        <OptionRow
          title={t(lang, 'printFps')}
          description={t(lang, 'printFpsDesc')}
        >
          <AppleSwitch
            checked={options.printFps}
            disabled={videoDisabled || options.noVideoPlayback}
            label={t(lang, 'printFps')}
            onChange={(v) => onUpdateOptions({ printFps: v })}
          />
        </OptionRow>

        <OptionRow
          title={t(lang, 'showTitlebarOverlay')}
          description={t(lang, 'showTitlebarOverlayDesc')}
        >
          <AppleSwitch
            checked={showTitlebarOverlay}
            label={t(lang, 'showTitlebarOverlay')}
            onChange={onUpdateShowTitlebarOverlay}
          />
        </OptionRow>
      </OptionGroup>

      {/* Audio Section */}
      <OptionGroup title={t(lang, 'audioSection')}>
        <OptionRow
          title={t(lang, 'enableAudio')}
          description={t(lang, 'enableAudioDesc')}
        >
          <AppleSwitch
            checked={options.audioEnabled}
            label={t(lang, 'enableAudio')}
            onChange={(v) => onUpdateOptions({ audioEnabled: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'audioSource')}>
          <select
            className="apple-select apple-input-sm"
            style={{ minWidth: 200 }}
            disabled={audioDisabled}
            value={options.audioSource}
            onChange={(e) => onUpdateOptions({ audioSource: e.target.value })}
          >
            {AUDIO_SOURCES.map((src) => (
              <option key={src} value={src}>
                {src}
              </option>
            ))}
          </select>
        </OptionRow>

        <OptionRow
          title={t(lang, 'audioDup')}
          description={t(lang, 'audioDupDesc')}
        >
          <AppleSwitch
            checked={options.audioDup}
            disabled={audioDisabled || options.audioSource !== 'playback'}
            label={t(lang, 'audioDup')}
            onChange={(v) => onUpdateOptions({ audioDup: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'audioCodec')}>
          <SegmentedControl
            value={options.audioCodec}
            disabled={audioDisabled}
            ariaLabel={t(lang, 'audioCodec')}
            options={[
              { value: 'opus', label: 'Opus' },
              { value: 'aac', label: 'AAC' },
              { value: 'flac', label: 'FLAC' },
              { value: 'raw', label: 'RAW' },
            ]}
            onChange={(v) => onUpdateOptions({ audioCodec: v })}
          />
        </OptionRow>

        <OptionRow
          title={t(lang, 'audioBitrate')}
          description={
            losslessAudio ? t(lang, 'audioBitrateDisabledHint') : undefined
          }
        >
          <ChipSelect
            value={options.audioBitRate}
            disabled={audioDisabled || losslessAudio}
            options={[
              { value: '64K', label: '64K' },
              { value: '128K', label: '128K' },
              { value: '192K', label: '192K' },
              { value: '256K', label: '256K' },
            ]}
            onChange={(v) => onUpdateOptions({ audioBitRate: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'audioEncoder')}>
          {encoders && encoders.audio.length > 0 && (
            <select
              className="apple-select apple-input-sm"
              style={{ maxWidth: 200 }}
              disabled={audioDisabled || options.audioCodec === 'raw'}
              value={options.audioEncoder}
              onChange={(e) => onUpdateOptions({ audioEncoder: e.target.value })}
            >
              <option value="">{t(lang, 'videoEncoderPlaceholder')}</option>
              {encoders.audio.map((enc) => (
                <option key={`${enc.codec}-${enc.name}`} value={enc.name}>
                  [{enc.codec}] {enc.name}
                </option>
              ))}
            </select>
          )}
          <input
            type="text"
            className="apple-input apple-input-sm apple-input-mono"
            style={{ width: 190 }}
            disabled={audioDisabled || options.audioCodec === 'raw'}
            value={options.audioEncoder}
            placeholder={t(lang, 'videoEncoderPlaceholder')}
            onChange={(e) => onUpdateOptions({ audioEncoder: e.target.value })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'audioBuffer')}>
          <input
            type="number"
            className="apple-input apple-input-sm tnum"
            style={{ width: 96 }}
            min={5}
            max={1000}
            step={5}
            disabled={audioDisabled}
            value={options.audioBuffer}
            onChange={(e) =>
              onUpdateOptions({
                audioBuffer: Math.max(0, parseInt(e.target.value, 10) || 0),
              })
            }
          />
        </OptionRow>

        <OptionRow
          title={t(lang, 'muteLocalAudio')}
          description={t(lang, 'muteLocalAudioDesc')}
        >
          <AppleSwitch
            checked={options.noAudioPlayback}
            disabled={audioDisabled}
            label={t(lang, 'muteLocalAudio')}
            onChange={(v) => onUpdateOptions({ noAudioPlayback: v })}
          />
        </OptionRow>
      </OptionGroup>

      {/* Recording Section */}
      <OptionGroup title={t(lang, 'recordingSection')}>
        <OptionRow
          title={t(lang, 'enableRecording')}
          description={t(lang, 'enableRecordingDesc')}
        >
          <AppleSwitch
            checked={options.recordEnabled}
            label={t(lang, 'enableRecording')}
            onChange={(v) => onUpdateOptions({ recordEnabled: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'recordFormat')}>
          <SegmentedControl
            value={options.recordFormat}
            ariaLabel={t(lang, 'recordFormat')}
            options={[
              { value: 'mp4', label: 'MP4' },
              { value: 'mkv', label: 'MKV' },
              { value: 'opus', label: 'Opus' },
              { value: 'flac', label: 'FLAC' },
              { value: 'wav', label: 'WAV' },
            ]}
            onChange={(v) => onUpdateOptions({ recordFormat: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'recordDir')}>
          <input
            type="text"
            className="apple-input apple-input-sm apple-input-mono"
            style={{ width: 240 }}
            value={recordDir}
            placeholder={defaultRecordDir || './recordings'}
            onChange={(e) => onUpdateRecordDir(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onPickRecordDir}
          >
            <FolderSearch size={13} strokeWidth={1.9} />
            <span>{t(lang, 'chooseFolder')}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onOpenRecordDir}
          >
            <FolderOpen size={13} strokeWidth={1.9} />
            <span>{t(lang, 'openFolder')}</span>
          </button>
        </OptionRow>

        <OptionRow
          title={t(lang, 'noVideoPlayback')}
          description={t(lang, 'noVideoPlaybackDesc')}
        >
          <AppleSwitch
            checked={options.noVideoPlayback}
            label={t(lang, 'noVideoPlayback')}
            onChange={(v) => onUpdateOptions({ noVideoPlayback: v })}
          />
        </OptionRow>
      </OptionGroup>
    </div>
  );
}
