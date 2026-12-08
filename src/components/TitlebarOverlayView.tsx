import { useEffect, useMemo, useRef, useState } from 'react';
import { api, getInitialMockSessionMetrics, isTauriRuntime } from '../lib/api';
import { resolveUiLang } from '../lib/i18n';
import type { Language, SessionMetricsEvent } from '../types';

type WidthTier = 'full' | 'compact' | 'ultra';

interface TitlebarOverlayViewProps {
  sessionId: string;
}

function latencyTone(ms: number | null | undefined): 'green' | 'orange' | 'red' | 'neutral' {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return 'neutral';
  if (ms < 20) return 'green';
  if (ms <= 50) return 'orange';
  return 'red';
}

function tierForWidth(width: number): WidthTier {
  if (width >= 245) return 'full';
  if (width >= 155) return 'compact';
  return 'ultra';
}

function MiniSparkline({
  values,
  tone,
  width,
  height,
  idSuffix,
}: {
  values: number[];
  tone: 'green' | 'orange' | 'red' | 'neutral';
  width: number;
  height: number;
  idSuffix: string;
}) {
  const colorVar =
    tone === 'green'
      ? 'var(--sys-green)'
      : tone === 'orange'
        ? 'var(--sys-orange)'
        : tone === 'red'
          ? 'var(--sys-red)'
          : 'var(--tint)';

  if (values.length < 2) {
    return (
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="overlay-spark"
        aria-hidden="true"
      >
        <line
          x1="1"
          y1={height / 2}
          x2={width - 1}
          y2={height / 2}
          stroke={colorVar}
          strokeOpacity="0.45"
          strokeWidth="1.2"
          strokeDasharray="2 2"
        />
      </svg>
    );
  }

  const maxVal = Math.max(...values, 40);
  const minVal = Math.min(...values, 0);
  const span = Math.max(maxVal - minVal, 8);
  const padX = 1.5;
  const padY = 2.5;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const coords = values.map((v, idx) => {
    const x = padX + (idx / (values.length - 1)) * plotW;
    const y = padY + plotH - ((v - minVal) / span) * plotH;
    return [x, y] as const;
  });

  const linePath = coords
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L${coords[coords.length - 1][0].toFixed(1)},${height} L${coords[0][0].toFixed(1)},${height} Z`;
  const [lastX, lastY] = coords[coords.length - 1];
  const gradId = `ov-spark-${idSuffix.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="overlay-spark"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={colorVar} stopOpacity="0.34" />
          <stop offset="100%" stopColor={colorVar} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={colorVar}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={lastX} cy={lastY} r="1.9" fill={colorVar} />
    </svg>
  );
}

export function TitlebarOverlayView({ sessionId }: TitlebarOverlayViewProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 260
  );
  const [lang, setLang] = useState<Language>('zh-CN');
  const [metric, setMetric] = useState<SessionMetricsEvent | null>(null);
  const [history, setHistory] = useState<number[]>(() => {
    if (isTauriRuntime() || sessionId.includes('warming')) return [];
    const base = getInitialMockSessionMetrics().history['demo-session-1'] ?? [];
    if (sessionId.includes('high')) return base.map((v) => Number((v * 2.2).toFixed(1)));
    if (sessionId.includes('wifi')) return base.map((v) => Number((v * 1.45).toFixed(1)));
    return base;
  });

  // Measure container width via ResizeObserver for 3 responsive tiers
  useEffect(() => {
    const el = rootRef.current;
    const updateWidth = (w: number) => {
      if (w > 0) setWidth(Math.round(w));
    };
    updateWidth(el?.getBoundingClientRect().width || window.innerWidth);

    const ro =
      typeof ResizeObserver === 'function' && el
        ? new ResizeObserver(() => {
            updateWidth(el.getBoundingClientRect().width || window.innerWidth);
          })
        : null;
    if (ro && el) ro.observe(el);

    const onWinResize = () => updateWidth(window.innerWidth);
    window.addEventListener('resize', onWinResize);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', onWinResize);
    };
  }, []);

  // Load theme & language from saved config (with optional ?theme=light|dark query override)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const queryTheme = params.get('theme');
    const applyTheme = (mode: string | null) => {
      const root = document.documentElement;
      if (mode === 'light' || mode === 'dark') {
        root.setAttribute('data-theme', mode);
      } else {
        root.removeAttribute('data-theme');
      }
    };

    if (queryTheme === 'light' || queryTheme === 'dark') {
      applyTheme(queryTheme);
    }

    let active = true;
    api
      .loadConfig()
      .then((cfg) => {
        if (!active) return;
        setLang(cfg.language);
        if (queryTheme !== 'light' && queryTheme !== 'dark') {
          applyTheme(cfg.theme);
        }
      })
      .catch(() => {
        // fallback to prefers-color-scheme
      });

    return () => {
      active = false;
    };
  }, []);

  // Fetch cached snapshot + subscribe to live session-metrics stream
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;

    const ingest = (ev: SessionMetricsEvent) => {
      if (ev.sessionId !== sessionId) return;
      setMetric(ev);
      const sample = ev.estimatedEndToEndMs ?? ev.rttMs;
      if (sample != null && Number.isFinite(sample)) {
        setHistory((prev) => [...prev.slice(-19), sample]);
      }
    };

    api
      .getSessionMetricsSnapshot(sessionId)
      .then((snap) => {
        if (!disposed && snap) ingest(snap);
      })
      .catch(() => {
        // ignore snapshot miss
      });

    api
      .onSessionMetrics((ev) => {
        if (!disposed) ingest(ev);
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {
        // ignore
      });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [sessionId]);

  const tier = useMemo(() => tierForWidth(width), [width]);
  const uiLang = resolveUiLang(lang);
  const rtt = metric?.rttMs ?? null;
  const fps = metric?.fps ?? null;
  const skipped = metric?.skippedFrames ?? 0;
  const est = metric?.estimatedEndToEndMs ?? null;
  const hasAnyMetric = rtt !== null || fps !== null || est !== null;
  const showSkippedBadge = tier === 'full' && skipped > 0 && width >= 274;
  const showCompactSpark = tier === 'compact' && width >= 192;
  const showUltraFps = tier === 'ultra' && width >= 108;

  const rttTone = latencyTone(rtt);
  const estTone = latencyTone(est != null ? est - 15 : rtt);
  const dotTone = rttTone !== 'neutral' ? rttTone : estTone;

  return (
    <div ref={rootRef} className="overlay-root">
      <div className={`overlay-capsule tier-${tier} tnum`}>
        {!hasAnyMetric ? (
          <>
            <span className="overlay-dot neutral is-pulsing" />
            <span className="overlay-warming">…</span>
          </>
        ) : tier === 'ultra' ? (
          <>
            <span className={`overlay-dot ${dotTone}`} />
            {rtt !== null && (
              <span className={`overlay-val tone-${rttTone}`}>
                {Math.round(rtt)}ms
              </span>
            )}
            {showUltraFps && rtt !== null && fps !== null && (
              <span className="overlay-sep">·</span>
            )}
            {(showUltraFps || rtt === null) && fps !== null && (
              <span className="overlay-val overlay-fps">{Math.round(fps)}fps</span>
            )}
          </>
        ) : tier === 'compact' ? (
          <>
            <span className={`overlay-dot ${dotTone}`} />
            {rtt !== null && (
              <span className={`overlay-val tone-${rttTone}`}>
                {Math.round(rtt)}ms
              </span>
            )}
            {fps !== null && (
              <>
                {rtt !== null && <span className="overlay-sep">·</span>}
                <span className="overlay-val overlay-fps">{Math.round(fps)}fps</span>
              </>
            )}
            {est !== null && (
              <>
                <span className="overlay-sep">·</span>
                <span className={`overlay-val tone-${estTone}`}>
                  ~{Math.round(est)}ms
                </span>
              </>
            )}
            {showCompactSpark && (
              <MiniSparkline
                values={history}
                tone={dotTone}
                width={28}
                height={14}
                idSuffix={sessionId}
              />
            )}
          </>
        ) : (
          <>
            <span className={`overlay-dot ${dotTone}`} />
            {rtt !== null && (
              <span className={`overlay-val tone-${rttTone}`}>
                {rtt.toFixed(1)}ms
              </span>
            )}
            {fps !== null && (
              <>
                {rtt !== null && <span className="overlay-sep">·</span>}
                <span className="overlay-val overlay-fps">
                  {Math.round(fps)} fps
                </span>
              </>
            )}
            {showSkippedBadge && (
              <span className="overlay-skip">
                {uiLang === 'zh' ? `跳${skipped}` : `-${skipped}`}
              </span>
            )}
            {est !== null && (
              <>
                <span className="overlay-sep">·</span>
                <span className={`overlay-val tone-${estTone}`}>
                  ~{Math.round(est)}ms
                </span>
              </>
            )}
            <MiniSparkline
              values={history}
              tone={dotTone}
              width={46}
              height={16}
              idSuffix={sessionId}
            />
          </>
        )}
      </div>
    </div>
  );
}
