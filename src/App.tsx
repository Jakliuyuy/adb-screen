import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileUp,
  Info,
} from 'lucide-react';
import { CommandBar } from './components/CommandBar';
import { Sidebar } from './components/Sidebar';
import { Titlebar } from './components/Titlebar';
import { ControlView } from './components/views/ControlView';
import { DevicesView } from './components/views/DevicesView';
import { LogsSettingsView } from './components/views/LogsSettingsView';
import { MediaView } from './components/views/MediaView';
import { ToolsPresetsView } from './components/views/ToolsPresetsView';
import { VirtualDisplayView } from './components/views/VirtualDisplayView';
import {
  BUILTIN_PRESETS,
  createDefaultConfig,
  createDefaultOptions,
  getBuiltinPresetDefaults,
  getPresetDisplayText,
} from './data/presets';
import {
  api,
  getInitialMockLogs,
  getInitialMockSessionMetrics,
  isTauriRuntime,
} from './lib/api';
import { buildLocalScrcpyArgs, formatCommandPreview } from './lib/argsPreview';
import { resolveUiLang, t } from './lib/i18n';
import { initRefraction, scheduleRefractionRefresh } from './styles/refraction';
import type {
  AppConfig,
  AppInfo,
  DeviceApp,
  DeviceInfo,
  LatencySnapshot,
  NavSection,
  Preset,
  ScrcpyOptions,
  SessionInfo,
  SessionLogEvent,
  SessionMetricsEvent,
  ThemeMode,
  ToastItem,
  TransferRecord,
} from './types';

function extractFileName(filePath: string): string {
  const idx = Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/'));
  return idx >= 0 ? filePath.slice(idx + 1) : filePath;
}

export function App() {
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [config, setConfig] = useState<AppConfig>(() => createDefaultConfig());

  const [activeSection, setActiveSection] = useState<NavSection>('devices');
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [selectedSerial, setSelectedSerial] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [refreshingDevices, setRefreshingDevices] = useState(false);

  const [deviceLatencies, setDeviceLatencies] = useState<Record<string, LatencySnapshot>>({});
  const [pingingSerials, setPingingSerials] = useState<Record<string, boolean>>({});

  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [sessionMetrics, setSessionMetrics] = useState<Record<string, SessionMetricsEvent>>(
    () => (isTauriRuntime() ? {} : getInitialMockSessionMetrics().latest)
  );
  const [sessionMetricHistory, setSessionMetricHistory] = useState<
    Record<string, number[]>
  >(() => (isTauriRuntime() ? {} : getInitialMockSessionMetrics().history));

  const [logs, setLogs] = useState<SessionLogEvent[]>(() =>
    isTauriRuntime() ? [] : getInitialMockLogs()
  );
  const [selectedLogSessionId, setSelectedLogSessionId] = useState<string | 'all'>('all');

  const [apps, setApps] = useState<DeviceApp[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);
  const [transfers, setTransfers] = useState<TransferRecord[]>([]);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const [commandPreview, setCommandPreview] = useState('scrcpy.exe');
  const [startingSession, setStartingSession] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const saveTimerRef = useRef<number | null>(null);
  const pendingSaveRef = useRef<AppConfig | null>(null);
  const configLoadedRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lang = config.language;
  const uiLang = resolveUiLang(lang);

  const pushToast = useCallback(
    (tone: ToastItem['tone'], message: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 3600);
    },
    []
  );

  const langRef = useRef(lang);
  langRef.current = lang;

  // Single source of truth: active preset & its persisted options live inside config.presets
  const activePreset = useMemo<Preset>(() => {
    return (
      config.presets.find((p) => p.id === config.activePresetId) ??
      config.presets[0] ??
      BUILTIN_PRESETS[0]
    );
  }, [config.presets, config.activePresetId]);

  const options = activePreset.options;

  const activePresetDisplayName = useMemo(
    () => getPresetDisplayText(activePreset, uiLang).name,
    [activePreset, uiLang]
  );

  const deviceAliases = useMemo(() => {
    const map: Record<string, string> = {};
    Object.values(config.devices).forEach((mem) => {
      if (mem.alias) map[mem.serial] = mem.alias;
    });
    return map;
  }, [config.devices]);

  const targetDevice = useMemo(() => {
    if (!selectedSerial) return devices.find((d) => d.state === 'device') ?? null;
    return devices.find((d) => d.serial === selectedSerial) ?? null;
  }, [devices, selectedSerial]);

  const targetDeviceLabel = useMemo(() => {
    if (!targetDevice) return null;
    return (
      config.devices[targetDevice.serial]?.alias?.trim() ||
      targetDevice.model ||
      targetDevice.serial
    );
  }, [targetDevice, config.devices]);

  // Apply theme attribute to document root
  useEffect(() => {
    const root = document.documentElement;
    if (config.theme === 'system') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', config.theme);
    }
    scheduleRefractionRefresh();
  }, [config.theme]);

  // Initialize Apple Liquid Glass refraction engine
  useEffect(() => {
    initRefraction();
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
    scheduleRefractionRefresh();
  }, [activeSection]);

  useEffect(() => {
    scheduleRefractionRefresh();
  }, [toasts.length]);

  // Flush any pending config write immediately (never swallow errors)
  const flushPendingSave = useCallback(async () => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const toSave = pendingSaveRef.current;
    if (!toSave) return;
    pendingSaveRef.current = null;
    try {
      await api.saveConfig(toSave);
    } catch (err) {
      pushToast(
        'error',
        t(langRef.current, 'toastConfigSaveError', { error: String(err) })
      );
    }
  }, [pushToast]);

  const scheduleSave = useCallback(
    (next: AppConfig, immediate = false) => {
      if (!configLoadedRef.current) return;
      pendingSaveRef.current = next;
      if (immediate) {
        void flushPendingSave();
        return;
      }
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void flushPendingSave();
      }, 80);
    },
    [flushPendingSave]
  );

  // Flush pending config save on unload/hide so switches toggled right before exit are never lost
  useEffect(() => {
    const handleFlush = () => {
      void flushPendingSave();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void flushPendingSave();
      }
    };
    window.addEventListener('beforeunload', handleFlush);
    window.addEventListener('pagehide', handleFlush);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('beforeunload', handleFlush);
      window.removeEventListener('pagehide', handleFlush);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [flushPendingSave]);

  const updateConfig = useCallback(
    (
      updater: AppConfig | ((prev: AppConfig) => AppConfig),
      immediate = false
    ) => {
      setConfig((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        scheduleSave(next, immediate);
        return next;
      });
    },
    [scheduleSave]
  );

  // Persist every option change into the active preset inside config.presets
  const updateOptions = useCallback(
    (patch: Partial<ScrcpyOptions>) => {
      updateConfig((prev) => {
        const hasTarget = prev.presets.some((p) => p.id === prev.activePresetId);
        const targetId = hasTarget ? prev.activePresetId : prev.presets[0]?.id;
        return {
          ...prev,
          presets: prev.presets.map((p) =>
            p.id === targetId
              ? { ...p, options: { ...p.options, ...patch } }
              : p
          ),
        };
      });
    },
    [updateConfig]
  );

  // Measure single device latency on demand
  const measureDeviceLatency = useCallback(async (serial: string) => {
    setPingingSerials((prev) => ({ ...prev, [serial]: true }));
    try {
      const snap = await api.measureDeviceLatency(serial);
      setDeviceLatencies((prev) => ({ ...prev, [serial]: snap }));
    } catch (err) {
      setDeviceLatencies((prev) => ({
        ...prev,
        [serial]: {
          serial,
          rttMs: null,
          tcpRttMs: null,
          timestamp: Date.now(),
          ok: false,
          error: String(err),
        },
      }));
    } finally {
      setPingingSerials((prev) => ({ ...prev, [serial]: false }));
    }
  }, []);

  const measureOnlineDevices = useCallback(
    (list: DeviceInfo[]) => {
      const online = list.filter((d) => d.state === 'device').slice(0, 8);
      online.forEach((d) => {
        void measureDeviceLatency(d.serial);
      });
    },
    [measureDeviceLatency]
  );

  // Select a device and load its bound preset if assigned
  const selectDeviceWithPreset = useCallback(
    (serial: string | null) => {
      setSelectedSerial(serial);
      if (!serial) return;
      updateConfig((prev) => {
        const boundId = prev.devices[serial]?.presetId;
        if (
          boundId &&
          boundId !== prev.activePresetId &&
          prev.presets.some((p) => p.id === boundId)
        ) {
          return { ...prev, activePresetId: boundId };
        }
        return prev;
      });
    },
    [updateConfig]
  );

  // Load initial app info, config, devices, sessions
  const refreshDevices = useCallback(
    async (silent = false, measureLatency = !silent) => {
      if (!silent) setRefreshingDevices(true);
      try {
        const list = await api.listDevices();
        setDevices(list);
        setSelectedSerial((prev) => {
          if (prev && list.some((d) => d.serial === prev)) return prev;
          const online = list.find((d) => d.state === 'device');
          return online?.serial ?? list[0]?.serial ?? null;
        });
        if (measureLatency) {
          measureOnlineDevices(list);
        }
      } catch (err) {
        if (!silent) pushToast('error', String(err));
      } finally {
        if (!silent) setRefreshingDevices(false);
      }
    },
    [pushToast, measureOnlineDevices]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [info, cfg, sess, maxState] = await Promise.all([
          api.getAppInfo(),
          api.loadConfig(),
          api.listSessions(),
          api.windowIsMaximized(),
        ]);
        if (!active) return;
        setAppInfo(info);
        setConfig(cfg);
        configLoadedRef.current = true;
        setSessions(sess);
        setIsMaximized(maxState);
        await refreshDevices(true, true);
      } catch (err) {
        pushToast('error', String(err));
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshDevices, pushToast]);

  // Auto-refresh devices every 5 seconds when enabled
  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      refreshDevices(true, false);
    }, 5000);
    return () => window.clearInterval(id);
  }, [autoRefresh, refreshDevices]);

  // Compute live CLI command preview (synchronous local preview + Tauri backend sync)
  useEffect(() => {
    const recDir = config.recordDir || appInfo?.defaultRecordDir || '';
    const localArgs = buildLocalScrcpyArgs({
      serial: targetDevice?.serial ?? null,
      options,
      recordDir: recDir,
      otgMode: false,
      overrideStartApp: null,
    });
    setCommandPreview(formatCommandPreview(localArgs));

    if (!isTauriRuntime()) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      api
        .buildScrcpyArgs({
          serial: targetDevice?.serial ?? null,
          options,
          recordDir: recDir,
          otgMode: false,
          overrideStartApp: null,
        })
        .then((args) => {
          if (!cancelled) setCommandPreview(formatCommandPreview(args));
        })
        .catch(() => {
          // keep local preview on transient error
        });
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [targetDevice?.serial, options, config.recordDir, appInfo?.defaultRecordDir]);

  // File drop & install/push handler
  const handleFilesTransfer = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0) return;
      if (!targetDevice || targetDevice.state !== 'device') {
        pushToast('warning', t(lang, 'toastNeedDevice'));
        return;
      }

      for (const filePath of paths) {
        const fileName = extractFileName(filePath);
        const isApk = fileName.toLowerCase().endsWith('.apk');
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const entry: TransferRecord = {
          id,
          kind: isApk ? 'apk' : 'push',
          fileName,
          target: isApk ? targetDevice.serial : config.pushTarget,
          status: 'running',
          message: isApk ? 'Installing APK…' : `Pushing to ${config.pushTarget}…`,
          timestamp: Date.now(),
        };
        setTransfers((prev) => [entry, ...prev].slice(0, 20));

        try {
          const res = isApk
            ? await api.adbInstallApk(targetDevice.serial, filePath)
            : await api.adbPushFile(
                targetDevice.serial,
                filePath,
                config.pushTarget || '/sdcard/Download/'
              );
          setTransfers((prev) =>
            prev.map((item) =>
              item.id === id
                ? {
                    ...item,
                    status: res.ok ? 'ok' : 'error',
                    message: res.message,
                  }
                : item
            )
          );
          pushToast(res.ok ? 'success' : 'error', res.message);
        } catch (err) {
          const msg = String(err);
          setTransfers((prev) =>
            prev.map((item) =>
              item.id === id ? { ...item, status: 'error', message: msg } : item
            )
          );
          pushToast('error', msg);
        }
      }
    },
    [targetDevice, config.pushTarget, lang, pushToast]
  );

  // Launch scrcpy session
  const launchSession = useCallback(
    async (params: {
      device?: DeviceInfo | null;
      customOptions?: ScrcpyOptions;
      otgMode?: boolean;
      overrideStartApp?: string | null;
      overrideNewDisplay?: boolean | null;
    }) => {
      const otg = Boolean(params.otgMode);
      const dev = params.device ?? targetDevice;
      if (!otg && (!dev || dev.state !== 'device')) {
        pushToast('warning', t(lang, 'toastNeedDevice'));
        return;
      }

      const optsToUse = params.customOptions ?? options;
      const label = dev
        ? config.devices[dev.serial]?.alias?.trim() || dev.model || dev.serial
        : 'USB OTG';
      const recDir = config.recordDir || appInfo?.defaultRecordDir || '';

      setStartingSession(true);
      try {
        await flushPendingSave();
        const session = await api.startScrcpySession({
          serial: dev?.serial ?? null,
          deviceLabel: label,
          options: optsToUse,
          recordDir: recDir,
          otgMode: otg,
          overrideStartApp: params.overrideStartApp ?? null,
          overrideNewDisplay: params.overrideNewDisplay ?? null,
        });
        setSessions((prev) => [
          session,
          ...prev.filter((s) => s.id !== session.id),
        ]);
        pushToast('success', t(lang, 'toastSessionStarted', { label }));
      } catch (err) {
        pushToast('error', String(err));
      } finally {
        setStartingSession(false);
      }
    },
    [
      targetDevice,
      options,
      config.devices,
      config.recordDir,
      appInfo?.defaultRecordDir,
      lang,
      pushToast,
      flushPendingSave,
    ]
  );

  // Subscribe to Tauri events (session-log, session-status, session-metrics, tray-quick-mirror, drag-drop)
  const launchRef = useRef(launchSession);
  launchRef.current = launchSession;
  const transferRef = useRef(handleFilesTransfer);
  transferRef.current = handleFilesTransfer;

  useEffect(() => {
    const unlisteners: Array<() => void> = [];
    let disposed = false;

    (async () => {
      const u1 = await api.onSessionLog((ev) => {
        setLogs((prev) => [...prev.slice(-1500), ev]);
      });
      const u2 = await api.onSessionStatus((ev) => {
        const sid = ev.sessionId || ev.id;
        setSessions((prev) => {
          const exists = prev.some((s) => s.id === sid);
          if (!exists && ev.session) return [ev.session, ...prev];
          return prev.map((s) =>
            s.id === sid
              ? { ...s, status: ev.status, exitCode: ev.exitCode }
              : s
          );
        });
      });
      const u3 = await api.onSessionMetrics((ev) => {
        setSessionMetrics((prev) => ({ ...prev, [ev.sessionId]: ev }));
        const sample = ev.estimatedEndToEndMs ?? ev.rttMs;
        if (sample != null && Number.isFinite(sample)) {
          setSessionMetricHistory((prev) => {
            const arr = prev[ev.sessionId] ?? [];
            return {
              ...prev,
              [ev.sessionId]: [...arr.slice(-23), sample],
            };
          });
        }
        if (ev.serial && ev.rttMs != null) {
          setDeviceLatencies((prev) => ({
            ...prev,
            [ev.serial as string]: {
              serial: ev.serial as string,
              rttMs: ev.rttMs,
              tcpRttMs: ev.tcpRttMs,
              timestamp: ev.timestamp,
              ok: true,
              error: null,
            },
          }));
        }
      });
      const u4 = await api.onTrayQuickMirror(() => {
        launchRef.current({});
      });
      const u5 = await api.onDragDrop({
        onEnter: () => setIsDraggingFiles(true),
        onLeave: () => setIsDraggingFiles(false),
        onDrop: (paths) => transferRef.current(paths),
      });

      if (disposed) {
        u1();
        u2();
        u3();
        u4();
        u5();
      } else {
        unlisteners.push(u1, u2, u3, u4, u5);
      }
    })();

    return () => {
      disposed = true;
      unlisteners.forEach((fn) => fn());
    };
  }, []);

  // Resolve options for a device (respecting per-device preset assignment)
  const getDeviceEffectiveOptions = useCallback(
    (device: DeviceInfo): ScrcpyOptions => {
      const assignedId = config.devices[device.serial]?.presetId;
      if (assignedId) {
        const preset = config.presets.find((p) => p.id === assignedId);
        if (preset) return createDefaultOptions(preset.options);
      }
      return options;
    },
    [config.devices, config.presets, options]
  );

  // Preset management handlers (all persist immediately)
  const handleSelectPreset = useCallback(
    (presetId: string) => {
      const preset = config.presets.find((p) => p.id === presetId);
      if (!preset) return;
      updateConfig((prev) => ({ ...prev, activePresetId: presetId }), true);
      const { name } = getPresetDisplayText(preset, uiLang);
      pushToast('info', t(lang, 'toastPresetApplied', { name }));
    },
    [config.presets, updateConfig, uiLang, lang, pushToast]
  );

  const handleResetBuiltinPreset = useCallback(
    (presetId: string) => {
      const defaults = getBuiltinPresetDefaults(presetId);
      if (!defaults) return;
      updateConfig(
        (prev) => ({
          ...prev,
          presets: prev.presets.map((p) =>
            p.id === presetId ? { ...p, options: { ...defaults.options } } : p
          ),
        }),
        true
      );
      const { name } = getPresetDisplayText(defaults, uiLang);
      pushToast('success', t(lang, 'toastPresetReset', { name }));
    },
    [updateConfig, uiLang, lang, pushToast]
  );

  const handleCreatePreset = useCallback(
    (name: string, description: string, fromCurrent: boolean) => {
      const id = `custom-${Date.now()}`;
      const newPreset: Preset = {
        id,
        name,
        description,
        builtin: false,
        options: fromCurrent ? { ...options } : createDefaultOptions(),
      };
      updateConfig(
        (prev) => ({
          ...prev,
          activePresetId: id,
          presets: [...prev.presets, newPreset],
        }),
        true
      );
      pushToast('success', t(lang, 'toastPresetSaved', { name }));
    },
    [options, updateConfig, lang, pushToast]
  );

  const handleOverwritePreset = useCallback(
    (id: string) => {
      const target = config.presets.find((p) => p.id === id);
      if (!target || target.builtin) return;
      updateConfig(
        (prev) => ({
          ...prev,
          presets: prev.presets.map((p) =>
            p.id === id ? { ...p, options: { ...options } } : p
          ),
        }),
        true
      );
      pushToast('success', t(lang, 'toastPresetSaved', { name: target.name }));
    },
    [config.presets, options, updateConfig, lang, pushToast]
  );

  const handleDuplicatePreset = useCallback(
    (id: string) => {
      const source = config.presets.find((p) => p.id === id);
      if (!source) return;
      const newId = `custom-${Date.now()}`;
      const copyName = `${source.name} Copy`;
      const copy: Preset = {
        id: newId,
        name: copyName,
        description: source.description,
        builtin: false,
        options: { ...source.options },
      };
      updateConfig(
        (prev) => ({
          ...prev,
          presets: [...prev.presets, copy],
        }),
        true
      );
      pushToast('success', t(lang, 'toastPresetSaved', { name: copyName }));
    },
    [config.presets, updateConfig, lang, pushToast]
  );

  const handleRenamePreset = useCallback(
    (id: string, name: string, description: string) => {
      updateConfig(
        (prev) => ({
          ...prev,
          presets: prev.presets.map((p) =>
            p.id === id && !p.builtin ? { ...p, name, description } : p
          ),
        }),
        true
      );
      pushToast('success', t(lang, 'toastPresetSaved', { name }));
    },
    [updateConfig, lang, pushToast]
  );

  const handleDeletePreset = useCallback(
    (id: string) => {
      updateConfig(
        (prev) => {
          const remaining = prev.presets.filter((p) => p.id !== id || p.builtin);
          const nextActive =
            prev.activePresetId === id
              ? remaining[0]?.id ?? 'balanced'
              : prev.activePresetId;
          return {
            ...prev,
            activePresetId: nextActive,
            presets: remaining,
          };
        },
        true
      );
      pushToast('info', t(lang, 'toastPresetDeleted'));
    },
    [updateConfig, lang, pushToast]
  );

  const runningSessions = useMemo(
    () => sessions.filter((s) => s.status === 'running'),
    [sessions]
  );

  const primaryTelemetry = useMemo(() => {
    for (const s of runningSessions) {
      const m = sessionMetrics[s.id];
      if (m && (m.rttMs != null || m.fps != null)) {
        return {
          rttMs: m.rttMs,
          fps: m.fps,
          estimatedEndToEndMs: m.estimatedEndToEndMs,
        };
      }
    }
    return null;
  }, [runningSessions, sessionMetrics]);

  const handleCycleTheme = () => {
    const order: ThemeMode[] = ['system', 'light', 'dark'];
    const idx = order.indexOf(config.theme);
    const next = order[(idx + 1) % order.length];
    updateConfig((prev) => ({ ...prev, theme: next }), true);
  };

  const handleToggleLang = () => {
    updateConfig(
      (prev) => ({
        ...prev,
        language: resolveUiLang(prev.language) === 'zh' ? 'en-US' : 'zh-CN',
      }),
      true
    );
  };

  return (
    <div className="app-shell">
      <Titlebar
        lang={lang}
        theme={config.theme}
        scrcpyVersion={appInfo?.scrcpyVersion ?? '5.0.1'}
        activeSessionCount={runningSessions.length}
        primaryTelemetry={primaryTelemetry}
        isMaximized={isMaximized}
        onCycleTheme={handleCycleTheme}
        onToggleLang={handleToggleLang}
        onJumpToSessions={() => setActiveSection('devices')}
        onMinimize={() => api.windowMinimize()}
        onToggleMaximize={async () => {
          const max = await api.windowToggleMaximize();
          setIsMaximized(max);
        }}
        onClose={async () => {
          await flushPendingSave();
          await api.windowClose();
        }}
      />

      <div className="app-workspace">
        <Sidebar
          lang={lang}
          activeSection={activeSection}
          onSelectSection={setActiveSection}
          deviceCount={devices.length}
          runningSessionCount={runningSessions.length}
          targetDeviceLabel={targetDeviceLabel}
          activePresetName={activePresetDisplayName}
        />

        <main className="app-main">
          <div ref={scrollRef} className="app-scroll">
            <div className="scroll-edge" aria-hidden="true" />

            {activeSection === 'devices' && (
              <DevicesView
                lang={lang}
                devices={devices}
                deviceMemories={config.devices}
                deviceLatencies={deviceLatencies}
                pingingSerials={pingingSerials}
                presets={config.presets}
                wifiHistory={config.wifiHistory}
                sessions={sessions}
                sessionMetrics={sessionMetrics}
                sessionMetricHistory={sessionMetricHistory}
                selectedSerial={targetDevice?.serial ?? null}
                autoRefresh={autoRefresh}
                refreshing={refreshingDevices}
                onToggleAutoRefresh={setAutoRefresh}
                onRefreshDevices={() => refreshDevices(false, true)}
                onRestartAdb={async () => {
                  const res = await api.adbRestartServer();
                  pushToast(
                    res.ok ? 'success' : 'error',
                    res.message || t(lang, 'toastAdbRestarted')
                  );
                  await refreshDevices(false, true);
                }}
                onSelectDevice={(serial) => selectDeviceWithPreset(serial)}
                onPingDevice={(serial) => {
                  void measureDeviceLatency(serial);
                }}
                onSaveAlias={(serial, alias) => {
                  updateConfig(
                    (prev) => ({
                      ...prev,
                      devices: {
                        ...prev.devices,
                        [serial]: {
                          serial,
                          alias,
                          presetId: prev.devices[serial]?.presetId ?? null,
                          lastWifiAddress:
                            prev.devices[serial]?.lastWifiAddress ?? null,
                          lastSeen: Date.now(),
                        },
                      },
                    }),
                    true
                  );
                }}
                onSetDevicePreset={(serial, presetId) => {
                  updateConfig(
                    (prev) => {
                      const nextDevices = {
                        ...prev.devices,
                        [serial]: {
                          serial,
                          alias: prev.devices[serial]?.alias ?? '',
                          presetId,
                          lastWifiAddress:
                            prev.devices[serial]?.lastWifiAddress ?? null,
                          lastSeen: Date.now(),
                        },
                      };
                      const shouldSwitchActive =
                        serial === (targetDevice?.serial ?? selectedSerial) &&
                        presetId !== null &&
                        prev.presets.some((p) => p.id === presetId);
                      return {
                        ...prev,
                        activePresetId: shouldSwitchActive
                          ? (presetId as string)
                          : prev.activePresetId,
                        devices: nextDevices,
                      };
                    },
                    true
                  );
                }}
                onQuickMirror={(device) => {
                  selectDeviceWithPreset(device.serial);
                  launchSession({
                    device,
                    customOptions: getDeviceEffectiveOptions(device),
                  });
                }}
                onQuickVirtualDisplay={(device) => {
                  selectDeviceWithPreset(device.serial);
                  launchSession({
                    device,
                    customOptions: getDeviceEffectiveOptions(device),
                    overrideNewDisplay: true,
                  });
                }}
                onQuickScreenshot={async (device) => {
                  const dir =
                    config.screenshotDir || appInfo?.defaultScreenshotDir || '';
                  try {
                    const res = await api.adbScreenshot(device.serial, dir);
                    pushToast(
                      res.ok ? 'success' : 'error',
                      res.message || t(lang, 'toastScreenshotSaved')
                    );
                  } catch (err) {
                    pushToast('error', String(err));
                  }
                }}
                onTcpipConnect={async (serial, port) => {
                  try {
                    const res = await api.adbTcpipConnect(serial, port);
                    pushToast(res.ok ? 'success' : 'error', res.message);
                    if (res.ok && res.data) {
                      const addr = res.data;
                      const dev = devices.find((d) => d.serial === serial);
                      updateConfig(
                        (prev) => ({
                          ...prev,
                          wifiHistory: [
                            {
                              address: addr,
                              alias:
                                prev.devices[serial]?.alias || dev?.model || null,
                              lastConnected: Date.now(),
                            },
                            ...prev.wifiHistory.filter((h) => h.address !== addr),
                          ].slice(0, 10),
                        }),
                        true
                      );
                    }
                    await refreshDevices(false, true);
                  } catch (err) {
                    pushToast('error', String(err));
                  }
                }}
                onPairDevice={async (address, code) => {
                  try {
                    const res = await api.adbPair(address, code);
                    pushToast(res.ok ? 'success' : 'error', res.message);
                  } catch (err) {
                    pushToast('error', String(err));
                  }
                }}
                onConnectAddress={async (address) => {
                  try {
                    const res = await api.adbConnect(address);
                    pushToast(res.ok ? 'success' : 'error', res.message);
                    if (res.ok) {
                      updateConfig(
                        (prev) => ({
                          ...prev,
                          wifiHistory: [
                            {
                              address,
                              alias:
                                prev.wifiHistory.find((h) => h.address === address)
                                  ?.alias ?? null,
                              lastConnected: Date.now(),
                            },
                            ...prev.wifiHistory.filter((h) => h.address !== address),
                          ].slice(0, 10),
                        }),
                        true
                      );
                      await refreshDevices(false, true);
                    }
                  } catch (err) {
                    pushToast('error', String(err));
                  }
                }}
                onDisconnectDevice={async (address) => {
                  try {
                    const res = await api.adbDisconnect(address);
                    pushToast(res.ok ? 'info' : 'error', res.message);
                    await refreshDevices(false, true);
                  } catch (err) {
                    pushToast('error', String(err));
                  }
                }}
                onRemoveWifiHistory={(address) => {
                  updateConfig(
                    (prev) => ({
                      ...prev,
                      wifiHistory: prev.wifiHistory.filter(
                        (h) => h.address !== address
                      ),
                    }),
                    true
                  );
                }}
                onStopSession={async (sessionId) => {
                  try {
                    const res = await api.stopScrcpySession(sessionId);
                    pushToast(
                      res.ok ? 'info' : 'error',
                      res.message || t(lang, 'toastSessionStopped')
                    );
                  } catch (err) {
                    pushToast('error', String(err));
                  }
                }}
                onStopAllSessions={async () => {
                  try {
                    const res = await api.stopAllSessions();
                    pushToast(
                      res.ok ? 'info' : 'error',
                      res.message || t(lang, 'toastAllStopped')
                    );
                  } catch (err) {
                    pushToast('error', String(err));
                  }
                }}
                onViewSessionLogs={(sessionId) => {
                  setSelectedLogSessionId(sessionId);
                  setActiveSection('logs');
                }}
              />
            )}

            {activeSection === 'media' && (
              <MediaView
                lang={lang}
                options={options}
                showTitlebarOverlay={config.showTitlebarOverlay}
                recordDir={config.recordDir}
                defaultRecordDir={appInfo?.defaultRecordDir ?? ''}
                hasTargetDevice={Boolean(targetDevice && targetDevice.state === 'device')}
                onUpdateOptions={updateOptions}
                onUpdateShowTitlebarOverlay={(v) =>
                  updateConfig((prev) => ({ ...prev, showTitlebarOverlay: v }), true)
                }
                onUpdateRecordDir={(dir) =>
                  updateConfig((prev) => ({ ...prev, recordDir: dir }))
                }
                onPickRecordDir={async () => {
                  const chosen = await api.pickDirectory(
                    config.recordDir || appInfo?.defaultRecordDir
                  );
                  if (chosen) {
                    updateConfig((prev) => ({ ...prev, recordDir: chosen }), true);
                  }
                }}
                onOpenRecordDir={async () => {
                  const dir = config.recordDir || appInfo?.defaultRecordDir;
                  if (!dir) return;
                  const res = await api.openPathInExplorer(dir);
                  if (!res.ok) pushToast('error', res.message);
                }}
                onQueryEncoders={async () => {
                  if (!targetDevice) {
                    pushToast('warning', t(lang, 'toastNeedDevice'));
                    return null;
                  }
                  try {
                    return await api.listDeviceEncoders(targetDevice.serial);
                  } catch (err) {
                    pushToast('error', String(err));
                    return null;
                  }
                }}
                onQueryDisplays={async () => {
                  if (!targetDevice) {
                    pushToast('warning', t(lang, 'toastNeedDevice'));
                    return null;
                  }
                  try {
                    return await api.listDeviceDisplays(targetDevice.serial);
                  } catch (err) {
                    pushToast('error', String(err));
                    return null;
                  }
                }}
              />
            )}

            {activeSection === 'virtual' && (
              <VirtualDisplayView
                lang={lang}
                options={options}
                apps={apps}
                loadingApps={loadingApps}
                hasTargetDevice={Boolean(targetDevice && targetDevice.state === 'device')}
                onUpdateOptions={updateOptions}
                onLoadApps={async () => {
                  if (!targetDevice) {
                    pushToast('warning', t(lang, 'toastNeedDevice'));
                    return;
                  }
                  setLoadingApps(true);
                  try {
                    const list = await api.listDeviceApps(targetDevice.serial);
                    setApps(list);
                  } catch (err) {
                    pushToast('error', String(err));
                  } finally {
                    setLoadingApps(false);
                  }
                }}
                onLaunchVirtualDisplay={() =>
                  launchSession({ overrideNewDisplay: true })
                }
                onLaunchAppInDisplay={(app) =>
                  launchSession({
                    overrideNewDisplay: true,
                    overrideStartApp: `+${app.packageName}`,
                  })
                }
              />
            )}

            {activeSection === 'control' && (
              <ControlView
                lang={lang}
                options={options}
                hasTargetDevice={Boolean(targetDevice && targetDevice.state === 'device')}
                onUpdateOptions={updateOptions}
                onQueryCameras={async () => {
                  if (!targetDevice) {
                    pushToast('warning', t(lang, 'toastNeedDevice'));
                    return null;
                  }
                  try {
                    return await api.listDeviceCameras(targetDevice.serial);
                  } catch (err) {
                    pushToast('error', String(err));
                    return null;
                  }
                }}
                onStartOtg={(otgCfg) =>
                  launchSession({
                    otgMode: true,
                    customOptions: {
                      ...options,
                      keyboardMode: otgCfg.keyboard,
                      mouseMode: otgCfg.mouse,
                      gamepadMode: otgCfg.gamepad,
                    },
                  })
                }
              />
            )}

            {activeSection === 'tools' && (
              <ToolsPresetsView
                lang={lang}
                pushTarget={config.pushTarget}
                screenshotDir={config.screenshotDir}
                defaultScreenshotDir={appInfo?.defaultScreenshotDir ?? ''}
                presets={config.presets}
                activePresetId={config.activePresetId}
                transfers={transfers}
                isDraggingFiles={isDraggingFiles}
                hasTargetDevice={Boolean(targetDevice && targetDevice.state === 'device')}
                onUpdatePushTarget={(path) =>
                  updateConfig((prev) => ({ ...prev, pushTarget: path }))
                }
                onChooseFiles={async () => {
                  const chosen = await api.pickFiles();
                  if (chosen.length > 0) await handleFilesTransfer(chosen);
                }}
                onUpdateScreenshotDir={(dir) =>
                  updateConfig((prev) => ({ ...prev, screenshotDir: dir }))
                }
                onPickScreenshotDir={async () => {
                  const chosen = await api.pickDirectory(
                    config.screenshotDir || appInfo?.defaultScreenshotDir
                  );
                  if (chosen) {
                    updateConfig(
                      (prev) => ({ ...prev, screenshotDir: chosen }),
                      true
                    );
                  }
                }}
                onOpenScreenshotDir={async () => {
                  const dir =
                    config.screenshotDir || appInfo?.defaultScreenshotDir;
                  if (!dir) return;
                  const res = await api.openPathInExplorer(dir);
                  if (!res.ok) pushToast('error', res.message);
                }}
                onTakeScreenshot={async () => {
                  if (!targetDevice) {
                    pushToast('warning', t(lang, 'toastNeedDevice'));
                    return;
                  }
                  const dir =
                    config.screenshotDir || appInfo?.defaultScreenshotDir || '';
                  try {
                    const res = await api.adbScreenshot(targetDevice.serial, dir);
                    pushToast(
                      res.ok ? 'success' : 'error',
                      res.message || t(lang, 'toastScreenshotSaved')
                    );
                  } catch (err) {
                    pushToast('error', String(err));
                  }
                }}
                onApplyPreset={handleSelectPreset}
                onResetBuiltinPreset={handleResetBuiltinPreset}
                onCreatePreset={handleCreatePreset}
                onOverwritePreset={handleOverwritePreset}
                onDuplicatePreset={handleDuplicatePreset}
                onRenamePreset={handleRenamePreset}
                onDeletePreset={handleDeletePreset}
              />
            )}

            {activeSection === 'logs' && (
              <LogsSettingsView
                lang={lang}
                appInfo={appInfo}
                config={config}
                options={options}
                sessions={sessions}
                logs={logs}
                selectedLogSessionId={selectedLogSessionId}
                onSelectLogSessionId={setSelectedLogSessionId}
                onClearLogs={() => setLogs([])}
                onCopyLogs={async (text) => {
                  try {
                    await navigator.clipboard.writeText(text);
                    pushToast('success', t(lang, 'toastCopied'));
                  } catch {
                    // ignore
                  }
                }}
                onOpenPath={async (path) => {
                  const res = await api.openPathInExplorer(path);
                  if (!res.ok) pushToast('error', res.message);
                }}
                onUpdateConfig={(patch) =>
                  updateConfig((prev) => ({ ...prev, ...patch }), true)
                }
                onUpdateOptions={updateOptions}
                onResetCurrentOptions={() => {
                  if (activePreset.builtin) {
                    handleResetBuiltinPreset(activePreset.id);
                  } else {
                    updateConfig(
                      (prev) => ({
                        ...prev,
                        presets: prev.presets.map((p) =>
                          p.id === activePreset.id
                            ? { ...p, options: createDefaultOptions() }
                            : p
                        ),
                      }),
                      true
                    );
                    pushToast(
                      'success',
                      t(lang, 'toastPresetReset', { name: activePresetDisplayName })
                    );
                  }
                }}
              />
            )}
          </div>

          <CommandBar
            lang={lang}
            devices={devices}
            deviceAliases={deviceAliases}
            selectedSerial={targetDevice?.serial ?? null}
            onSelectSerial={(serial) => selectDeviceWithPreset(serial)}
            presets={config.presets}
            activePresetId={config.activePresetId}
            onSelectPreset={handleSelectPreset}
            options={options}
            commandPreview={commandPreview}
            starting={startingSession}
            onStartMirror={() => launchSession({})}
            onCopied={() => pushToast('success', t(lang, 'toastCopied'))}
          />
        </main>
      </div>

      {/* Native File Drag Overlay */}
      {isDraggingFiles && (
        <div className="drag-overlay glass glass-text" data-refract="0.9">
          <div className="drag-overlay-card">
            <div className="drop-zone-icon">
              <FileUp size={24} strokeWidth={1.9} />
            </div>
            <div style={{ fontSize: 'var(--t-headline)', fontWeight: 600 }}>
              {t(lang, 'dropZoneActive')}
            </div>
            <div style={{ fontSize: 'var(--t-caption-1)', color: 'var(--label-2)' }}>
              {t(lang, 'dropZoneDesc')}
            </div>
          </div>
        </div>
      )}

      {/* Liquid Glass Floating Toast Notifications */}
      {toasts.length > 0 && (
        <div className="toast-stack" role="status" aria-live="polite">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`toast-pill glass glass-text ${toast.tone}`}
            >
              {toast.tone === 'success' ? (
                <CheckCircle2 size={16} strokeWidth={2} />
              ) : toast.tone === 'error' ? (
                <AlertCircle size={16} strokeWidth={2} />
              ) : toast.tone === 'warning' ? (
                <AlertTriangle size={16} strokeWidth={2} />
              ) : (
                <Info size={16} strokeWidth={2} />
              )}
              <span>{toast.message}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
