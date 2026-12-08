import { useState } from 'react';
import {
  Languages,
  Maximize2,
  Minimize2,
  Minus,
  Monitor,
  MonitorSmartphone,
  Moon,
  Sun,
  X,
} from 'lucide-react';
import { isTauriRuntime } from '../lib/api';
import { resolveUiLang, t } from '../lib/i18n';
import type { Language, ThemeMode } from '../types';

interface TitlebarProps {
  lang: Language;
  theme: ThemeMode;
  scrcpyVersion: string;
  activeSessionCount: number;
  primaryTelemetry?: {
    rttMs: number | null;
    fps: number | null;
    estimatedEndToEndMs: number | null;
  } | null;
  isMaximized: boolean;
  onCycleTheme: () => void;
  onToggleLang: () => void;
  onJumpToSessions: () => void;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onClose: () => void;
}

export function Titlebar({
  lang,
  theme,
  scrcpyVersion,
  activeSessionCount,
  primaryTelemetry,
  isMaximized,
  onCycleTheme,
  onToggleLang,
  onJumpToSessions,
  onMinimize,
  onToggleMaximize,
  onClose,
}: TitlebarProps) {
  const [iconError, setIconError] = useState(false);
  const uiLang = resolveUiLang(lang);
  const previewMode = !isTauriRuntime();

  const themeIcon =
    theme === 'light' ? (
      <Sun size={15} strokeWidth={1.8} />
    ) : theme === 'dark' ? (
      <Moon size={15} strokeWidth={1.8} />
    ) : (
      <Monitor size={15} strokeWidth={1.8} />
    );

  const themeTitle =
    theme === 'light'
      ? t(lang, 'themeLight')
      : theme === 'dark'
        ? t(lang, 'themeDark')
        : t(lang, 'themeSystem');

  const dotTone =
    activeSessionCount === 0
      ? 'muted'
      : primaryTelemetry?.rttMs != null
        ? primaryTelemetry.rttMs < 20
          ? 'green'
          : primaryTelemetry.rttMs <= 50
            ? 'orange'
            : 'red'
        : 'green';

  const pillMetrics: string[] = [];
  if (activeSessionCount > 0 && primaryTelemetry) {
    if (primaryTelemetry.rttMs != null) {
      pillMetrics.push(`${Math.round(primaryTelemetry.rttMs)} ms`);
    }
    if (primaryTelemetry.fps != null) {
      pillMetrics.push(`${Math.round(primaryTelemetry.fps)} fps`);
    }
  }

  return (
    <header className="app-titlebar glass glass-text" data-refract="0.85" data-refract-bezel="10">
      <div className="titlebar-left" data-tauri-drag-region>
        {!iconError ? (
          <img
            src="/app-icon.png"
            alt="ADB Screen"
            className="titlebar-icon"
            onError={() => setIconError(true)}
          />
        ) : (
          <div className="titlebar-icon-fallback" aria-hidden="true">
            <MonitorSmartphone size={14} strokeWidth={2} />
          </div>
        )}
        <div className="titlebar-brand" data-tauri-drag-region>
          <span className="titlebar-name" data-tauri-drag-region>
            {t(lang, 'appName')}
          </span>
          <span className="titlebar-version tnum">v{scrcpyVersion}</span>
        </div>
      </div>

      <div className="titlebar-drag" data-tauri-drag-region>
        <button
          type="button"
          className="session-pill tnum"
          onClick={onJumpToSessions}
        >
          <span className={`status-dot ${dotTone}`} />
          <span>
            {activeSessionCount > 0
              ? t(lang, 'sessionsActive', { count: activeSessionCount })
              : t(lang, 'noSessionsActive')}
            {pillMetrics.length > 0 ? ` · ${pillMetrics.join(' · ')}` : ''}
          </span>
        </button>
        {previewMode && (
          <span className="preview-pill">{t(lang, 'previewModeBadge')}</span>
        )}
      </div>

      <div className="titlebar-right">
        <div className="toolbar-capsule">
          <button
            type="button"
            className="toolbar-chip-btn"
            title={themeTitle}
            aria-label={themeTitle}
            onClick={onCycleTheme}
          >
            {themeIcon}
            <span>{themeTitle}</span>
          </button>
          <button
            type="button"
            className="toolbar-chip-btn"
            title={uiLang === 'zh' ? 'Switch to English' : '切换为中文'}
            aria-label="Toggle language"
            onClick={onToggleLang}
          >
            <Languages size={15} strokeWidth={1.8} />
            <span>{uiLang === 'zh' ? '中文' : 'EN'}</span>
          </button>
        </div>

        <div className="win-controls">
          <button
            type="button"
            className="win-btn"
            title={t(lang, 'minimize')}
            aria-label={t(lang, 'minimize')}
            onClick={onMinimize}
          >
            <Minus size={15} strokeWidth={1.85} />
          </button>
          <button
            type="button"
            className="win-btn"
            title={isMaximized ? t(lang, 'restore') : t(lang, 'maximize')}
            aria-label={isMaximized ? t(lang, 'restore') : t(lang, 'maximize')}
            onClick={onToggleMaximize}
          >
            {isMaximized ? (
              <Minimize2 size={14} strokeWidth={1.85} />
            ) : (
              <Maximize2 size={14} strokeWidth={1.85} />
            )}
          </button>
          <button
            type="button"
            className="win-btn win-close"
            title={t(lang, 'closeToTrayTip')}
            aria-label={t(lang, 'closeToTrayTip')}
            onClick={onClose}
          >
            <X size={15} strokeWidth={1.9} />
          </button>
        </div>
      </div>
    </header>
  );
}
