import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  FolderOpen,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { resolveUiLang, t } from '../../lib/i18n';
import type {
  AppConfig,
  AppInfo,
  Language,
  ScrcpyOptions,
  SessionInfo,
  SessionLogEvent,
  ThemeMode,
} from '../../types';
import {
  AppleSwitch,
  OptionGroup,
  OptionRow,
  SegmentedControl,
} from '../ui/Controls';

interface LogsSettingsViewProps {
  lang: Language;
  appInfo: AppInfo | null;
  config: AppConfig;
  options: ScrcpyOptions;
  sessions: SessionInfo[];
  logs: SessionLogEvent[];
  selectedLogSessionId: string | 'all';
  onSelectLogSessionId: (id: string | 'all') => void;
  onClearLogs: () => void;
  onCopyLogs: (text: string) => void;
  onOpenPath: (path: string) => void;
  onUpdateConfig: (patch: Partial<AppConfig>) => void;
  onUpdateOptions: (patch: Partial<ScrcpyOptions>) => void;
  onResetCurrentOptions: () => void;
}

function formatLogTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function parentDirOf(path: string): string {
  const idx = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
  return idx > 0 ? path.slice(0, idx) : path;
}

export function LogsSettingsView({
  lang,
  appInfo,
  config,
  options,
  sessions,
  logs,
  selectedLogSessionId,
  onSelectLogSessionId,
  onClearLogs,
  onCopyLogs,
  onOpenPath,
  onUpdateConfig,
  onUpdateOptions,
  onResetCurrentOptions,
}: LogsSettingsViewProps) {
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const visibleLogs = useMemo(() => {
    if (selectedLogSessionId === 'all') return logs;
    return logs.filter((entry) => entry.sessionId === selectedLogSessionId);
  }, [logs, selectedLogSessionId]);

  useEffect(() => {
    if (!autoScroll || !viewportRef.current) return;
    viewportRef.current.scrollTop = viewportRef.current.scrollHeight;
  }, [visibleLogs, autoScroll]);

  const handleCopy = () => {
    const text = visibleLogs
      .map(
        (l) => `[${formatLogTime(l.timestamp)}] [${l.stream}] ${l.line}`
      )
      .join('\n');
    onCopyLogs(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const uiLang = resolveUiLang(config.language);

  return (
    <div className="view-container">
      <div className="view-header">
        <div>
          <h1 className="view-title">{t(lang, 'logsTitle')}</h1>
          <p className="view-subtitle">{t(lang, 'logsSubtitle')}</p>
        </div>
      </div>

      {/* Live Session Logs */}
      <section className="section-block">
        <div className="section-header-row">
          <h2 className="section-title">
            {t(lang, 'liveLogsSection')} ({visibleLogs.length})
          </h2>
        </div>

        <div className="content-card">
          <div className="log-toolbar">
            <div className="log-tabs">
              <button
                type="button"
                className="choice-chip"
                aria-pressed={selectedLogSessionId === 'all'}
                onClick={() => onSelectLogSessionId('all')}
              >
                {t(lang, 'allSessions')}
              </button>
              {sessions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="choice-chip tnum"
                  aria-pressed={selectedLogSessionId === s.id}
                  onClick={() => onSelectLogSessionId(s.id)}
                >
                  {s.deviceLabel} · #{s.pid}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 'var(--t-caption-1)', color: 'var(--label-2)', fontWeight: 500 }}>
                  {t(lang, 'autoScroll')}
                </span>
                <AppleSwitch
                  checked={autoScroll}
                  label={t(lang, 'autoScroll')}
                  onChange={setAutoScroll}
                />
              </div>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={visibleLogs.length === 0}
                onClick={handleCopy}
              >
                {copied ? (
                  <Check size={13} strokeWidth={2.2} />
                ) : (
                  <Copy size={13} strokeWidth={1.9} />
                )}
                <span>{t(lang, 'copyLogs')}</span>
              </button>

              <button
                type="button"
                className="btn btn-destructive btn-sm"
                disabled={logs.length === 0}
                onClick={onClearLogs}
              >
                <Trash2 size={13} strokeWidth={1.9} />
                <span>{t(lang, 'clearLogs')}</span>
              </button>
            </div>
          </div>

          <div ref={viewportRef} className="log-viewport">
            {visibleLogs.length === 0 ? (
              <div style={{ color: 'var(--label-3)', padding: '24px 8px', textAlign: 'center' }}>
                {t(lang, 'noLogsYet')}
              </div>
            ) : (
              visibleLogs.map((entry, idx) => (
                <div key={`${entry.sessionId}-${entry.timestamp}-${idx}`} className="log-line">
                  <span className="log-time tnum">
                    {formatLogTime(entry.timestamp)}
                  </span>
                  <span className={`log-stream ${entry.stream}`}>
                    {entry.stream}
                  </span>
                  <span className={`log-msg ${entry.stream}`}>{entry.line}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Runtime & Storage Health */}
      <OptionGroup title={t(lang, 'envSection')}>
        <OptionRow title={t(lang, 'storageMode')}>
          <span
            className={`chip ${
              appInfo?.isPortable ? 'badge-tint' : 'badge-neutral'
            }`}
          >
            {appInfo?.isPortable
              ? t(lang, 'modePortable')
              : t(lang, 'modeInstalled')}
          </span>
          <span
            className={`chip ${
              appInfo?.scrcpyAvailable ? 'badge-green' : 'badge-red'
            }`}
          >
            <span
              className={`status-dot ${
                appInfo?.scrcpyAvailable ? 'green' : 'red'
              }`}
              style={{ width: 6, height: 6, boxShadow: 'none' }}
            />
            scrcpy v{appInfo?.scrcpyVersion ?? '5.0.1'}{' '}
            {appInfo?.scrcpyAvailable ? t(lang, 'statusReady') : t(lang, 'statusMissing')}
          </span>
          <span
            className={`chip ${
              appInfo?.adbAvailable ? 'badge-green' : 'badge-red'
            }`}
          >
            <span
              className={`status-dot ${
                appInfo?.adbAvailable ? 'green' : 'red'
              }`}
              style={{ width: 6, height: 6, boxShadow: 'none' }}
            />
            adb {appInfo?.adbAvailable ? t(lang, 'statusReady') : t(lang, 'statusMissing')}
          </span>
        </OptionRow>

        <OptionRow
          title={t(lang, 'configPathLabel')}
          description={appInfo?.configPath || '—'}
        >
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!appInfo?.configPath}
            onClick={() =>
              appInfo?.configPath && onOpenPath(parentDirOf(appInfo.configPath))
            }
          >
            <FolderOpen size={13} strokeWidth={1.9} />
            <span>{t(lang, 'openFolder')}</span>
          </button>
        </OptionRow>

        <OptionRow
          title={t(lang, 'scrcpyDirLabel')}
          description={appInfo?.scrcpyDir || '—'}
        >
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!appInfo?.scrcpyDir}
            onClick={() =>
              appInfo?.scrcpyDir && onOpenPath(appInfo.scrcpyDir)
            }
          >
            <FolderOpen size={13} strokeWidth={1.9} />
            <span>{t(lang, 'openFolder')}</span>
          </button>
        </OptionRow>
      </OptionGroup>

      {/* Application Preferences */}
      <OptionGroup title={t(lang, 'settingsSection')}>
        <OptionRow
          title={t(lang, 'closeToTray')}
          description={t(lang, 'closeToTrayDesc')}
        >
          <AppleSwitch
            checked={config.closeToTray}
            label={t(lang, 'closeToTray')}
            onChange={(v) => onUpdateConfig({ closeToTray: v })}
          />
        </OptionRow>

        <OptionRow
          title={t(lang, 'keepAdbOnExit')}
          description={t(lang, 'keepAdbOnExitDesc')}
        >
          <AppleSwitch
            checked={config.keepAdbOnExit}
            label={t(lang, 'keepAdbOnExit')}
            onChange={(v) => onUpdateConfig({ keepAdbOnExit: v })}
          />
        </OptionRow>

        <OptionRow
          title={t(lang, 'showTitlebarOverlay')}
          description={t(lang, 'showTitlebarOverlayDesc')}
        >
          <AppleSwitch
            checked={config.showTitlebarOverlay}
            label={t(lang, 'showTitlebarOverlay')}
            onChange={(v) => onUpdateConfig({ showTitlebarOverlay: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'appearanceLabel')}>
          <SegmentedControl<ThemeMode>
            value={config.theme}
            ariaLabel={t(lang, 'appearanceLabel')}
            options={[
              { value: 'system', label: t(lang, 'themeSystem') },
              { value: 'light', label: t(lang, 'themeLight') },
              { value: 'dark', label: t(lang, 'themeDark') },
            ]}
            onChange={(v) => onUpdateConfig({ theme: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'languageLabel')}>
          <SegmentedControl<'zh' | 'en'>
            value={uiLang}
            ariaLabel={t(lang, 'languageLabel')}
            options={[
              { value: 'zh', label: '简体中文' },
              { value: 'en', label: 'English' },
            ]}
            onChange={(v) =>
              onUpdateConfig({ language: v === 'en' ? 'en-US' : 'zh-CN' })
            }
          />
        </OptionRow>

        <OptionRow title={t(lang, 'extraArgsLabel')}>
          <input
            type="text"
            className="apple-input apple-input-sm apple-input-mono"
            style={{ width: 290 }}
            value={options.extraArgs}
            placeholder={t(lang, 'extraArgsPlaceholder')}
            onChange={(e) => onUpdateOptions({ extraArgs: e.target.value })}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onResetCurrentOptions}
          >
            <RotateCcw size={13} strokeWidth={1.9} />
            <span>{t(lang, 'resetCurrentOptions')}</span>
          </button>
        </OptionRow>
      </OptionGroup>
    </div>
  );
}
