import { useEffect, useMemo, useState } from 'react';
import {
  AppWindow,
  Battery,
  Camera,
  Check,
  Edit3,
  MonitorSmartphone,
  Pencil,
  Play,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Square,
  Terminal,
  Trash2,
  Unplug,
  Usb,
  Wifi,
  X,
} from 'lucide-react';
import { getPresetDisplayText } from '../../data/presets';
import { resolveUiLang, t } from '../../lib/i18n';
import type {
  DeviceInfo,
  DeviceMemory,
  Language,
  Preset,
  SessionInfo,
  WifiHistoryEntry,
} from '../../types';
import { AppleSwitch, SegmentedControl } from '../ui/Controls';

interface DevicesViewProps {
  lang: Language;
  devices: DeviceInfo[];
  deviceMemories: Record<string, DeviceMemory>;
  presets: Preset[];
  wifiHistory: WifiHistoryEntry[];
  sessions: SessionInfo[];
  selectedSerial: string | null;
  autoRefresh: boolean;
  refreshing: boolean;
  onToggleAutoRefresh: (v: boolean) => void;
  onRefreshDevices: () => void;
  onRestartAdb: () => void;
  onSelectDevice: (serial: string) => void;
  onSaveAlias: (serial: string, alias: string) => void;
  onSetDevicePreset: (serial: string, presetId: string | null) => void;
  onQuickMirror: (device: DeviceInfo) => void;
  onQuickVirtualDisplay: (device: DeviceInfo) => void;
  onQuickScreenshot: (device: DeviceInfo) => void;
  onTcpipConnect: (serial: string, port: number) => Promise<void>;
  onPairDevice: (address: string, code: string) => Promise<void>;
  onConnectAddress: (address: string) => Promise<void>;
  onDisconnectDevice: (address: string) => Promise<void>;
  onRemoveWifiHistory: (address: string) => void;
  onStopSession: (sessionId: string) => void;
  onStopAllSessions: () => void;
  onViewSessionLogs: (sessionId: string) => void;
}

function formatDuration(startedAtMs: number, nowMs: number): string {
  const secs = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function DevicesView({
  lang,
  devices,
  deviceMemories,
  presets,
  wifiHistory,
  sessions,
  selectedSerial,
  autoRefresh,
  refreshing,
  onToggleAutoRefresh,
  onRefreshDevices,
  onRestartAdb,
  onSelectDevice,
  onSaveAlias,
  onSetDevicePreset,
  onQuickMirror,
  onQuickVirtualDisplay,
  onQuickScreenshot,
  onTcpipConnect,
  onPairDevice,
  onConnectAddress,
  onDisconnectDevice,
  onRemoveWifiHistory,
  onStopSession,
  onStopAllSessions,
  onViewSessionLogs,
}: DevicesViewProps) {
  const uiLang = resolveUiLang(lang);
  const [editingSerial, setEditingSerial] = useState<string | null>(null);
  const [aliasDraft, setAliasDraft] = useState('');
  const [wirelessTab, setWirelessTab] = useState<'usb' | 'pair'>('usb');

  const usbDevices = useMemo(
    () => devices.filter((d) => d.transport === 'usb' && d.state === 'device'),
    [devices]
  );
  const [usbTarget, setUsbTarget] = useState('');
  const [tcpPort, setTcpPort] = useState('5555');
  const [pairAddress, setPairAddress] = useState('');
  const [pairCode, setPairCode] = useState('');
  const [connectAddress, setConnectAddress] = useState('');
  const [wirelessBusy, setWirelessBusy] = useState(false);

  const [now, setNow] = useState(() => Date.now());
  const runningSessions = useMemo(
    () => sessions.filter((s) => s.status === 'running'),
    [sessions]
  );

  useEffect(() => {
    if (runningSessions.length === 0) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [runningSessions.length]);

  useEffect(() => {
    if (usbDevices.length > 0 && !usbDevices.some((d) => d.serial === usbTarget)) {
      setUsbTarget(usbDevices[0].serial);
    }
  }, [usbDevices, usbTarget]);

  const startEditAlias = (device: DeviceInfo) => {
    setEditingSerial(device.serial);
    setAliasDraft(deviceMemories[device.serial]?.alias ?? '');
  };

  const commitAlias = (serial: string) => {
    onSaveAlias(serial, aliasDraft.trim());
    setEditingSerial(null);
  };

  const handleTcpip = async () => {
    if (!usbTarget) return;
    const portNum = parseInt(tcpPort, 10) || 5555;
    setWirelessBusy(true);
    try {
      await onTcpipConnect(usbTarget, portNum);
    } finally {
      setWirelessBusy(false);
    }
  };

  const handlePair = async () => {
    if (!pairAddress.trim() || !pairCode.trim()) return;
    setWirelessBusy(true);
    try {
      await onPairDevice(pairAddress.trim(), pairCode.trim());
      setPairCode('');
    } finally {
      setWirelessBusy(false);
    }
  };

  const handleDirectConnect = async () => {
    if (!connectAddress.trim()) return;
    setWirelessBusy(true);
    try {
      await onConnectAddress(connectAddress.trim());
    } finally {
      setWirelessBusy(false);
    }
  };

  const getPresetDisplayName = (p: Preset) =>
    getPresetDisplayText(p, uiLang).name;

  return (
    <div className="view-container">
      <div className="view-header">
        <div>
          <h1 className="view-title">{t(lang, 'devicesTitle')}</h1>
          <p className="view-subtitle">{t(lang, 'devicesSubtitle')}</p>
        </div>
        <div className="view-actions">
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '4px 10px',
              borderRadius: 'var(--r-pill)',
              background: 'var(--surface)',
              boxShadow: 'var(--card-shadow)',
            }}
          >
            <span style={{ fontSize: 'var(--t-caption-1)', fontWeight: 500, color: 'var(--label-2)' }}>
              {t(lang, 'autoRefresh')}
            </span>
            <AppleSwitch
              checked={autoRefresh}
              onChange={onToggleAutoRefresh}
              label={t(lang, 'autoRefresh')}
            />
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={refreshing}
            onClick={onRefreshDevices}
          >
            <RefreshCw size={15} strokeWidth={1.85} className={refreshing ? 'spin' : undefined} />
            <span>{t(lang, 'refreshDevices')}</span>
          </button>
          <button type="button" className="btn btn-secondary" onClick={onRestartAdb}>
            <RotateCcw size={15} strokeWidth={1.85} />
            <span>{t(lang, 'restartAdb')}</span>
          </button>
        </div>
      </div>

      {/* Connected Devices */}
      <section className="section-block">
        <div className="section-header-row">
          <h2 className="section-title">
            {t(lang, 'connectedDevices')} ({devices.length})
          </h2>
        </div>

        {devices.length === 0 ? (
          <div className="content-card empty-state">
            <div className="empty-icon">
              <Smartphone size={22} strokeWidth={1.75} />
            </div>
            <div className="empty-title">{t(lang, 'noDevicesTitle')}</div>
            <div className="empty-desc">{t(lang, 'noDevicesHint')}</div>
          </div>
        ) : (
          <div className="devices-grid">
            {devices.map((device) => {
              const memory = deviceMemories[device.serial];
              const customAlias = memory?.alias?.trim();
              const displayName = customAlias || device.model || device.serial;
              const isSelected = device.serial === selectedSerial;
              const isOnline = device.state === 'device';
              const stateText =
                device.state === 'device'
                  ? t(lang, 'stateOnline')
                  : device.state === 'unauthorized'
                    ? t(lang, 'stateUnauthorized')
                    : t(lang, 'stateOffline');
              const dotTone =
                device.state === 'device'
                  ? 'green'
                  : device.state === 'unauthorized'
                    ? 'orange'
                    : 'red';
              const transportLabel =
                device.transport === 'wifi'
                  ? t(lang, 'transportWifi')
                  : device.transport === 'emulator'
                    ? t(lang, 'transportEmulator')
                    : t(lang, 'transportUsb');

              return (
                <article
                  key={device.serial}
                  className={`device-card${isSelected ? ' is-selected' : ''}`}
                  onClick={() => onSelectDevice(device.serial)}
                >
                  <div className="device-card-top">
                    <div className="device-identity">
                      <div className="device-avatar">
                        {device.transport === 'wifi' ? (
                          <Wifi size={20} strokeWidth={1.85} />
                        ) : (
                          <Smartphone size={20} strokeWidth={1.85} />
                        )}
                      </div>
                      <div className="device-title-wrap">
                        {editingSerial === device.serial ? (
                          <div
                            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="text"
                              className="apple-input apple-input-sm"
                              style={{ flex: 1, minWidth: 110 }}
                              value={aliasDraft}
                              placeholder={t(lang, 'aliasPlaceholder')}
                              autoFocus
                              onChange={(e) => setAliasDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitAlias(device.serial);
                                if (e.key === 'Escape') setEditingSerial(null);
                              }}
                            />
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 28, height: 28 }}
                              title={t(lang, 'saveAlias')}
                              onClick={() => commitAlias(device.serial)}
                            >
                              <Check size={14} strokeWidth={2.2} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 28, height: 28 }}
                              onClick={() => setEditingSerial(null)}
                            >
                              <X size={14} strokeWidth={2} />
                            </button>
                          </div>
                        ) : (
                          <div className="device-name-row">
                            <span
                              className="device-name"
                              title={
                                customAlias
                                  ? `${customAlias} (${device.model})`
                                  : device.model
                              }
                            >
                              {displayName}
                            </span>
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 24, height: 24 }}
                              title={t(lang, 'editAlias')}
                              aria-label={t(lang, 'editAlias')}
                              onClick={(e) => {
                                e.stopPropagation();
                                startEditAlias(device);
                              }}
                            >
                              <Pencil size={12} strokeWidth={1.9} />
                            </button>
                          </div>
                        )}
                        <div className="device-serial tnum">
                          {customAlias && device.model ? `${device.model} · ` : ''}
                          {device.serial}
                        </div>
                      </div>
                    </div>

                    <div className="device-badges">
                      <span
                        className={`chip ${
                          device.transport === 'wifi' ? 'badge-tint' : 'badge-neutral'
                        }`}
                      >
                        {device.transport === 'wifi' ? (
                          <Wifi size={11} strokeWidth={2.1} />
                        ) : (
                          <Usb size={11} strokeWidth={2.1} />
                        )}
                        {transportLabel}
                      </span>
                      <span
                        className={`chip ${
                          isOnline
                            ? 'badge-green'
                            : device.state === 'unauthorized'
                              ? 'badge-orange'
                              : 'badge-red'
                        }`}
                      >
                        <span className={`status-dot ${dotTone}`} style={{ width: 6, height: 6, boxShadow: 'none' }} />
                        {stateText}
                      </span>
                    </div>
                  </div>

                  <div className="device-specs tnum">
                    <span className="spec-item">
                      {t(lang, 'androidLabel')} {device.androidVersion || '—'}
                      {device.sdkInt ? ` (API ${device.sdkInt})` : ''}
                    </span>
                    {device.resolution && (
                      <span className="spec-item">
                        <MonitorSmartphone size={13} strokeWidth={1.8} />
                        {device.resolution}
                      </span>
                    )}
                    {typeof device.battery === 'number' && (
                      <span className="spec-item">
                        <Battery size={13} strokeWidth={1.8} />
                        {device.battery}%
                      </span>
                    )}
                  </div>

                  <div
                    className="device-preset-row"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="device-preset-label">
                      {t(lang, 'devicePresetLabel')}
                    </span>
                    <select
                      className="apple-select apple-input-sm"
                      aria-label={t(lang, 'devicePresetLabel')}
                      value={memory?.presetId ?? ''}
                      onChange={(e) =>
                        onSetDevicePreset(device.serial, e.target.value || null)
                      }
                    >
                      <option value="">{t(lang, 'followGlobalPreset')}</option>
                      {presets.map((p) => (
                        <option key={p.id} value={p.id}>
                          {getPresetDisplayName(p)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div
                    className="device-actions"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={!isOnline}
                      onClick={() => onQuickMirror(device)}
                    >
                      <Play size={13} strokeWidth={2.2} fill="currentColor" />
                      <span>{t(lang, 'actionMirror')}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={!isOnline}
                      onClick={() => onQuickVirtualDisplay(device)}
                    >
                      <AppWindow size={13} strokeWidth={1.9} />
                      <span>{t(lang, 'actionVirtualDisplay')}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={!isOnline}
                      onClick={() => onQuickScreenshot(device)}
                    >
                      <Camera size={13} strokeWidth={1.9} />
                      <span>{t(lang, 'actionScreenshot')}</span>
                    </button>
                    {device.transport === 'usb' && isOnline && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onTcpipConnect(device.serial, 5555)}
                      >
                        <Wifi size={13} strokeWidth={1.9} />
                        <span>{t(lang, 'actionUsbToWifi')}</span>
                      </button>
                    )}
                    {device.transport === 'wifi' && (
                      <button
                        type="button"
                        className="btn btn-destructive btn-sm"
                        onClick={() => onDisconnectDevice(device.serial)}
                      >
                        <Unplug size={13} strokeWidth={1.9} />
                        <span>{t(lang, 'actionDisconnect')}</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Wireless Connection Card */}
      <section className="section-block">
        <div className="section-header-row">
          <h2 className="section-title">{t(lang, 'wirelessTitle')}</h2>
          <SegmentedControl
            value={wirelessTab}
            ariaLabel={t(lang, 'wirelessTitle')}
            options={[
              { value: 'usb', label: t(lang, 'tabUsbToWifi') },
              { value: 'pair', label: t(lang, 'tabWifiPair') },
            ]}
            onChange={setWirelessTab}
          />
        </div>

        <div className="content-card wireless-card">
          {wirelessTab === 'usb' ? (
            <div className="wireless-form-row">
              <select
                className="apple-select"
                style={{ flex: '1 1 220px' }}
                aria-label={t(lang, 'pickUsbDevice')}
                value={usbTarget}
                disabled={usbDevices.length === 0}
                onChange={(e) => setUsbTarget(e.target.value)}
              >
                {usbDevices.length === 0 ? (
                  <option value="">{t(lang, 'noUsbDevice')}</option>
                ) : (
                  usbDevices.map((d) => (
                    <option key={d.serial} value={d.serial}>
                      {deviceMemories[d.serial]?.alias || d.model} ({d.serial})
                    </option>
                  ))
                )}
              </select>

              <input
                type="number"
                className="apple-input tnum"
                style={{ width: 110 }}
                min={1024}
                max={65535}
                value={tcpPort}
                aria-label={t(lang, 'tcpPort')}
                placeholder="5555"
                onChange={(e) => setTcpPort(e.target.value)}
              />

              <button
                type="button"
                className="btn btn-primary"
                disabled={wirelessBusy || !usbTarget}
                onClick={handleTcpip}
              >
                <PlugZap size={15} strokeWidth={1.9} />
                <span>{t(lang, 'enableWifiConnect')}</span>
              </button>
            </div>
          ) : (
            <>
              <div className="wireless-split">
                <div className="wireless-subbox">
                  <div className="subbox-title">{t(lang, 'pairSectionTitle')}</div>
                  <input
                    type="text"
                    className="apple-input apple-input-mono"
                    value={pairAddress}
                    placeholder={t(lang, 'pairAddressPlaceholder')}
                    onChange={(e) => setPairAddress(e.target.value)}
                  />
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      type="text"
                      className="apple-input apple-input-mono tnum"
                      style={{ flex: 1 }}
                      value={pairCode}
                      maxLength={8}
                      placeholder={t(lang, 'pairCodePlaceholder')}
                      onChange={(e) => setPairCode(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handlePair();
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={wirelessBusy || !pairAddress.trim() || !pairCode.trim()}
                      onClick={handlePair}
                    >
                      <Edit3 size={14} strokeWidth={1.9} />
                      <span>{t(lang, 'pairAction')}</span>
                    </button>
                  </div>
                </div>

                <div className="wireless-subbox">
                  <div className="subbox-title">{t(lang, 'directConnectTitle')}</div>
                  <input
                    type="text"
                    className="apple-input apple-input-mono"
                    value={connectAddress}
                    placeholder={t(lang, 'connectAddressPlaceholder')}
                    onChange={(e) => setConnectAddress(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleDirectConnect();
                    }}
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={wirelessBusy || !connectAddress.trim()}
                      onClick={handleDirectConnect}
                    >
                      <Wifi size={15} strokeWidth={1.9} />
                      <span>{t(lang, 'connectAction')}</span>
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <div
                  style={{
                    fontSize: 'var(--t-caption-1)',
                    fontWeight: 600,
                    color: 'var(--label-2)',
                    marginBottom: 8,
                  }}
                >
                  {t(lang, 'wifiHistoryTitle')}
                </div>
                {wifiHistory.length === 0 ? (
                  <div style={{ fontSize: 'var(--t-caption-1)', color: 'var(--label-3)' }}>
                    {t(lang, 'wifiHistoryEmpty')}
                  </div>
                ) : (
                  <div className="history-chips">
                    {wifiHistory.map((item) => (
                      <div key={item.address} className="history-chip">
                        <button
                          type="button"
                          className="history-chip-btn tnum"
                          onClick={() => {
                            setConnectAddress(item.address);
                            onConnectAddress(item.address);
                          }}
                        >
                          <Wifi size={12} strokeWidth={2} />
                          <span>
                            {item.alias ? `${item.alias} · ${item.address}` : item.address}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 22, height: 22 }}
                          aria-label="Remove"
                          onClick={() => onRemoveWifiHistory(item.address)}
                        >
                          <Trash2 size={11} strokeWidth={1.9} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </section>

      {/* Active Sessions */}
      <section className="section-block">
        <div className="section-header-row">
          <h2 className="section-title">
            {t(lang, 'sessionsTitle')} ({runningSessions.length})
          </h2>
          {runningSessions.length > 0 && (
            <button
              type="button"
              className="btn btn-destructive btn-sm"
              onClick={onStopAllSessions}
            >
              <Square size={12} strokeWidth={2.2} fill="currentColor" />
              <span>{t(lang, 'stopAll')}</span>
            </button>
          )}
        </div>

        <div className="list-group">
          {sessions.length === 0 ? (
            <div className="empty-state" style={{ padding: '22px 16px' }}>
              <div className="empty-desc">{t(lang, 'noRunningSessions')}</div>
            </div>
          ) : (
            sessions.map((session) => {
              const modeLabel =
                session.mode === 'virtual-display'
                  ? t(lang, 'modeVirtualDisplay')
                  : session.mode === 'camera'
                    ? t(lang, 'modeCamera')
                    : session.mode === 'otg'
                      ? t(lang, 'modeOtg')
                      : t(lang, 'modeMirror');
              const isRunning = session.status === 'running';

              return (
                <div key={session.id} className="list-row">
                  <div className="row-leading">
                    <span
                      className={`status-dot ${isRunning ? 'green' : 'muted'}`}
                    />
                    <div className="row-text">
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          flexWrap: 'wrap',
                        }}
                      >
                        <span className="row-title">{session.deviceLabel}</span>
                        <span className="chip badge-tint">{modeLabel}</span>
                        <span
                          className={`chip ${isRunning ? 'badge-green' : 'badge-neutral'}`}
                        >
                          {isRunning
                            ? t(lang, 'sessionRunning')
                            : `${t(lang, 'sessionExited')}${
                                session.exitCode !== null ? ` (${session.exitCode})` : ''
                              }`}
                        </span>
                        {session.recordFile && (
                          <span className="chip badge-red">
                            {t(lang, 'recordingBadge')}
                          </span>
                        )}
                      </div>
                      <div className="row-desc tnum">
                        PID {session.pid}
                        {isRunning && ` · ${formatDuration(session.startedAt, now)}`}
                        {session.recordFile ? ` · ${session.recordFile}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="row-control">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => onViewSessionLogs(session.id)}
                    >
                      <Terminal size={13} strokeWidth={1.9} />
                      <span>{t(lang, 'viewLogs')}</span>
                    </button>
                    {isRunning && (
                      <button
                        type="button"
                        className="btn btn-destructive btn-sm"
                        onClick={() => onStopSession(session.id)}
                      >
                        <Square size={11} strokeWidth={2.2} fill="currentColor" />
                        <span>{t(lang, 'stopSession')}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
