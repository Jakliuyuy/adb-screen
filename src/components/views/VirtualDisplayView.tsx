import { useMemo, useState } from 'react';
import {
  AppWindow,
  Check,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { t } from '../../lib/i18n';
import type { DeviceApp, Language, ScrcpyOptions } from '../../types';
import {
  AppleSwitch,
  ChipSelect,
  OptionGroup,
  OptionRow,
  SegmentedControl,
} from '../ui/Controls';

interface VirtualDisplayViewProps {
  lang: Language;
  options: ScrcpyOptions;
  apps: DeviceApp[];
  loadingApps: boolean;
  hasTargetDevice: boolean;
  onUpdateOptions: (patch: Partial<ScrcpyOptions>) => void;
  onLoadApps: () => void;
  onLaunchVirtualDisplay: () => void;
  onLaunchAppInDisplay: (app: DeviceApp) => void;
}

export function VirtualDisplayView({
  lang,
  options,
  apps,
  loadingApps,
  hasTargetDevice,
  onUpdateOptions,
  onLoadApps,
  onLaunchVirtualDisplay,
  onLaunchAppInDisplay,
}: VirtualDisplayViewProps) {
  const [search, setSearch] = useState('');
  const [appFilter, setAppFilter] = useState<'all' | 'user' | 'system'>('all');

  const filteredApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return apps.filter((app) => {
      if (appFilter === 'user' && app.isSystem) return false;
      if (appFilter === 'system' && !app.isSystem) return false;
      if (!q) return true;
      return (
        app.name.toLowerCase().includes(q) ||
        app.packageName.toLowerCase().includes(q)
      );
    });
  }, [apps, search, appFilter]);

  return (
    <div className="view-container">
      <div className="view-header">
        <div>
          <h1 className="view-title">{t(lang, 'virtualTitle')}</h1>
          <p className="view-subtitle">{t(lang, 'virtualSubtitle')}</p>
        </div>
        <div className="view-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!hasTargetDevice}
            onClick={onLaunchVirtualDisplay}
          >
            <AppWindow size={15} strokeWidth={2} />
            <span>{t(lang, 'launchVirtualNow')}</span>
          </button>
        </div>
      </div>

      {/* Virtual Display Configuration */}
      <OptionGroup title={t(lang, 'virtualConfigSection')}>
        <OptionRow
          title={t(lang, 'enableNewDisplay')}
          description={t(lang, 'enableNewDisplayDesc')}
        >
          <AppleSwitch
            checked={options.newDisplayEnabled}
            label={t(lang, 'enableNewDisplay')}
            onChange={(v) =>
              onUpdateOptions({
                newDisplayEnabled: v,
                videoSource: v ? 'display' : options.videoSource,
              })
            }
          />
        </OptionRow>

        <OptionRow
          title={t(lang, 'virtualResDpi')}
          description={t(lang, 'virtualResDpiDesc')}
        >
          <ChipSelect
            value={options.newDisplaySpec}
            options={[
              { value: '', label: t(lang, 'autoSpec') },
              { value: '1280x720/200', label: '1280×720' },
              { value: '1920x1080/240', label: '1920×1080' },
              { value: '2560x1440/320', label: '2560×1440' },
            ]}
            onChange={(v) => onUpdateOptions({ newDisplaySpec: v })}
          />
          <input
            type="text"
            className="apple-input apple-input-sm apple-input-mono tnum"
            style={{ width: 145 }}
            value={options.newDisplaySpec}
            placeholder="1920x1080/240"
            onChange={(e) => onUpdateOptions({ newDisplaySpec: e.target.value })}
          />
        </OptionRow>

        <OptionRow
          title={t(lang, 'flexDisplay')}
          description={t(lang, 'flexDisplayDesc')}
        >
          <AppleSwitch
            checked={options.flexDisplay}
            label={t(lang, 'flexDisplay')}
            onChange={(v) =>
              onUpdateOptions({
                flexDisplay: v,
                newDisplayEnabled: v ? true : options.newDisplayEnabled,
                renderFit: v ? 'unscaled' : options.renderFit,
              })
            }
          />
        </OptionRow>

        {options.flexDisplay && options.renderFit !== 'unscaled' && (
          <div className="info-banner">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <Sparkles size={14} strokeWidth={1.9} />
              {t(lang, 'flexUnscaledHint')}
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onUpdateOptions({ renderFit: 'unscaled' })}
            >
              {t(lang, 'applyUnscaled')}
            </button>
          </div>
        )}

        <OptionRow title={t(lang, 'renderFit')}>
          <SegmentedControl
            value={options.renderFit}
            ariaLabel={t(lang, 'renderFit')}
            options={[
              { value: 'letterbox', label: t(lang, 'fitLetterbox') },
              { value: 'stretched', label: t(lang, 'fitStretched') },
              { value: 'unscaled', label: t(lang, 'fitUnscaled') },
            ]}
            onChange={(v) => onUpdateOptions({ renderFit: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'imePolicy')}>
          <SegmentedControl
            value={options.displayImePolicy}
            ariaLabel={t(lang, 'imePolicy')}
            options={[
              { value: '', label: t(lang, 'imeDefault') },
              { value: 'local', label: t(lang, 'imeLocal') },
              { value: 'fallback', label: t(lang, 'imeFallback') },
              { value: 'hide', label: t(lang, 'imeHide') },
            ]}
            onChange={(v) => onUpdateOptions({ displayImePolicy: v })}
          />
        </OptionRow>

        <OptionRow
          title={t(lang, 'vdDestroyContent')}
          description={t(lang, 'vdDestroyContentDesc')}
        >
          <AppleSwitch
            checked={options.vdDestroyContent}
            label={t(lang, 'vdDestroyContent')}
            onChange={(v) => onUpdateOptions({ vdDestroyContent: v })}
          />
        </OptionRow>

        <OptionRow
          title={t(lang, 'vdSystemDecorations')}
          description={t(lang, 'vdSystemDecorationsDesc')}
        >
          <AppleSwitch
            checked={options.vdSystemDecorations}
            label={t(lang, 'vdSystemDecorations')}
            onChange={(v) => onUpdateOptions({ vdSystemDecorations: v })}
          />
        </OptionRow>

        <OptionRow title={t(lang, 'defaultStartApp')}>
          <input
            type="text"
            className="apple-input apple-input-sm apple-input-mono"
            style={{ width: 250 }}
            value={options.startApp}
            placeholder={t(lang, 'defaultStartAppPlaceholder')}
            onChange={(e) => onUpdateOptions({ startApp: e.target.value })}
          />
          {options.startApp && (
            <button
              type="button"
              className="icon-btn"
              style={{ width: 28, height: 28 }}
              aria-label="Clear"
              onClick={() => onUpdateOptions({ startApp: '' })}
            >
              <X size={14} strokeWidth={1.9} />
            </button>
          )}
        </OptionRow>
      </OptionGroup>

      {/* Desktop App Launcher */}
      <OptionGroup
        title={t(lang, 'appLauncherSection')}
        trailing={
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!hasTargetDevice || loadingApps}
            onClick={onLoadApps}
          >
            {loadingApps ? (
              <Loader2 size={13} className="spin" />
            ) : (
              <RefreshCw size={13} strokeWidth={1.9} />
            )}
            <span>
              {loadingApps ? t(lang, 'loadingApps') : t(lang, 'loadDeviceApps')}
            </span>
          </button>
        }
      >
        <div className="launcher-toolbar">
          <div className="search-field">
            <Search size={14} strokeWidth={1.9} />
            <input
              type="text"
              className="apple-input apple-input-sm"
              value={search}
              placeholder={t(lang, 'searchAppsPlaceholder')}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <SegmentedControl
            value={appFilter}
            ariaLabel="App filter"
            options={[
              { value: 'all', label: `${t(lang, 'filterAll')} (${apps.length})` },
              {
                value: 'user',
                label: t(lang, 'filterUser'),
              },
              {
                value: 'system',
                label: t(lang, 'filterSystem'),
              },
            ]}
            onChange={setAppFilter}
          />
        </div>

        {apps.length === 0 ? (
          <div className="empty-state" style={{ padding: '26px 18px' }}>
            <div className="empty-desc">{t(lang, 'noAppsLoaded')}</div>
          </div>
        ) : filteredApps.length === 0 ? (
          <div className="empty-state" style={{ padding: '22px 18px' }}>
            <div className="empty-desc">{t(lang, 'noAppsMatch')}</div>
          </div>
        ) : (
          <div className="app-list-scroll">
            {filteredApps.map((app) => {
              const isSelectedDefault =
                options.startApp === app.packageName ||
                options.startApp === `+${app.packageName}`;
              return (
                <div key={app.packageName} className="list-row interactive">
                  <div className="row-leading">
                    <div className="row-text">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="row-title">{app.name}</span>
                        <span
                          className={`chip ${
                            app.isSystem ? 'badge-neutral' : 'badge-tint'
                          }`}
                        >
                          {app.isSystem
                            ? t(lang, 'badgeSystem')
                            : t(lang, 'badgeUser')}
                        </span>
                      </div>
                      <div
                        className="row-desc"
                        style={{ fontFamily: 'var(--font-mono)', fontSize: 11.5 }}
                      >
                        {app.packageName}
                      </div>
                    </div>
                  </div>
                  <div className="row-control">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        onUpdateOptions({ startApp: `+${app.packageName}` })
                      }
                    >
                      {isSelectedDefault && <Check size={13} strokeWidth={2.2} />}
                      <span>{t(lang, 'setAsDefaultApp')}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={!hasTargetDevice}
                      onClick={() => onLaunchAppInDisplay(app)}
                    >
                      <Play size={12} strokeWidth={2.2} fill="currentColor" />
                      <span>{t(lang, 'launchInDisplay')}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </OptionGroup>
    </div>
  );
}
