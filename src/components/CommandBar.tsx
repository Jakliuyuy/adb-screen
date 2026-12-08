import { useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  Copy,
  Layers,
  Loader2,
  MonitorPlay,
  Play,
  Smartphone,
} from 'lucide-react';
import { getPresetDisplayText } from '../data/presets';
import { resolveUiLang, t } from '../lib/i18n';
import type { DeviceInfo, Language, Preset, ScrcpyOptions } from '../types';

interface CommandBarProps {
  lang: Language;
  devices: DeviceInfo[];
  deviceAliases: Record<string, string>;
  selectedSerial: string | null;
  onSelectSerial: (serial: string | null) => void;
  presets: Preset[];
  activePresetId: string;
  onSelectPreset: (presetId: string) => void;
  options: ScrcpyOptions;
  commandPreview: string;
  starting: boolean;
  onStartMirror: () => void;
  onCopied: () => void;
}

export function CommandBar({
  lang,
  devices,
  deviceAliases,
  selectedSerial,
  onSelectSerial,
  presets,
  activePresetId,
  onSelectPreset,
  options,
  commandPreview,
  starting,
  onStartMirror,
  onCopied,
}: CommandBarProps) {
  const [copied, setCopied] = useState(false);
  const uiLang = resolveUiLang(lang);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(commandPreview);
      setCopied(true);
      onCopied();
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors in restricted contexts
    }
  };

  const isCamera = options.videoEnabled && options.videoSource === 'camera';
  const isVirtual = options.videoEnabled && !isCamera && options.newDisplayEnabled;

  const ctaLabel = starting
    ? t(lang, 'cmdStarting')
    : isCamera
      ? t(lang, 'cmdStartCamera')
      : isVirtual
        ? t(lang, 'cmdStartVirtual')
        : t(lang, 'cmdStartMirror');

  const ctaIcon = starting ? (
    <Loader2 size={16} strokeWidth={2} className="spin" />
  ) : isCamera ? (
    <Camera size={16} strokeWidth={2} />
  ) : isVirtual ? (
    <MonitorPlay size={16} strokeWidth={2} />
  ) : (
    <Play size={15} strokeWidth={2.2} fill="currentColor" />
  );

  return (
    <div className="command-bar-wrap">
      <div
        className="command-bar glass glass-text"
        data-refract="1.0"
        data-refract-bezel="16"
      >
        <div className="cmd-selectors">
          <label className="cmd-select-wrap" title={t(lang, 'cmdTarget')}>
            <Smartphone size={15} strokeWidth={1.85} />
            <select
              className="cmd-select"
              aria-label={t(lang, 'cmdTarget')}
              value={selectedSerial ?? ''}
              onChange={(e) => onSelectSerial(e.target.value || null)}
            >
              {devices.length === 0 && (
                <option value="">{t(lang, 'cmdNoDeviceOption')}</option>
              )}
              {devices.map((d) => {
                const alias = deviceAliases[d.serial]?.trim();
                const display = alias || d.model || d.serial;
                return (
                  <option key={d.serial} value={d.serial}>
                    {display}
                  </option>
                );
              })}
            </select>
            <ChevronDown size={13} strokeWidth={2} className="cmd-select-chevron" />
          </label>

          <label className="cmd-select-wrap" title={t(lang, 'cmdPreset')}>
            <Layers size={15} strokeWidth={1.85} />
            <select
              className="cmd-select"
              aria-label={t(lang, 'cmdPreset')}
              value={activePresetId}
              onChange={(e) => onSelectPreset(e.target.value)}
            >
              {presets.map((p) => {
                const { name } = getPresetDisplayText(p, uiLang);
                return (
                  <option key={p.id} value={p.id}>
                    {name}
                  </option>
                );
              })}
            </select>
            <ChevronDown size={13} strokeWidth={2} className="cmd-select-chevron" />
          </label>
        </div>

        <div className="cmd-preview-box">
          <code className="cmd-preview-code" title={commandPreview}>
            {commandPreview}
          </code>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 28, height: 28 }}
            title={copied ? t(lang, 'cmdCopied') : t(lang, 'cmdCopy')}
            aria-label={t(lang, 'cmdCopy')}
            onClick={handleCopy}
          >
            {copied ? (
              <Check size={14} strokeWidth={2.2} />
            ) : (
              <Copy size={14} strokeWidth={1.85} />
            )}
          </button>
        </div>

        <button
          type="button"
          className="btn btn-primary cmd-cta"
          disabled={starting}
          onClick={onStartMirror}
        >
          {ctaIcon}
          <span>{ctaLabel}</span>
        </button>
      </div>
    </div>
  );
}
