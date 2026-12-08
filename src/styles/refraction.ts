/* ============================================================================
   Liquid Glass refraction (lensing) engine for ADB Screen
   TypeScript port of apple-liquid-glass/assets/refraction.js.
   Generates per-element SVG displacement maps matching each element's real
   border-radius, applies Chromium backdrop-filter lensing (or mirror fallback),
   and automatically disables under prefers-reduced-transparency.
   ========================================================================== */

const SVG_NS = 'http://www.w3.org/2000/svg';

interface MirrorState {
  box: HTMLDivElement;
  bend: HTMLDivElement;
  copy: HTMLElement;
  tint: HTMLDivElement;
  src: HTMLElement;
  x: number;
  y: number;
  w: number;
  h: number;
}

type RefractMode = 'backdrop' | 'mirror';

interface RefractState {
  key: string;
  id: string;
  mode: RefractMode;
  mirror?: MirrorState;
}

interface LiquidGlassRefractionAPI {
  refresh: () => void;
  supported: () => boolean;
  modeOf: (el: Element) => RefractMode | null;
}

declare global {
  interface Window {
    LiquidGlassRefraction?: LiquidGlassRefractionAPI;
  }
}

let count = 0;
let defs: SVGDefsElement | null = null;
const observed = new WeakMap<HTMLElement, RefractState>();
const mirrors = new Set<HTMLElement>();
let syncing = false;
let initialized = false;
let resizeObserver: ResizeObserver | null = null;
let rafRefreshId = 0;

function isChromium(): boolean {
  const nav = navigator as Navigator & {
    userAgentData?: { brands?: Array<{ brand: string }> };
  };
  const brands = nav.userAgentData?.brands;
  if (brands && brands.some((b) => /Chromium|Google Chrome|Microsoft Edge/.test(b.brand))) {
    return true;
  }
  const ua = navigator.userAgent;
  return /Chrome\/\d+/.test(ua) && !/Firefox|FxiOS|EdgiOS|CriOS/.test(ua);
}

function reducedTransparency(): boolean {
  return (
    window.matchMedia('(prefers-reduced-transparency: reduce)').matches ||
    document.documentElement.hasAttribute('data-rt')
  );
}

export function refractionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  if (!isChromium()) return false;
  if (!window.CSS || !CSS.supports('backdrop-filter', 'url(#a)')) return false;
  return !reducedTransparency();
}

function sourceOf(el: HTMLElement): HTMLElement | null {
  const sel = el.getAttribute('data-refract-source');
  if (!sel) return null;
  try {
    return document.querySelector<HTMLElement>(sel);
  } catch {
    return null;
  }
}

function ensureDefs(): SVGDefsElement {
  if (defs && document.body.contains(defs)) return defs;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.cssText =
    'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  defs = document.createElementNS(SVG_NS, 'defs');
  svg.appendChild(defs);
  document.body.appendChild(svg);
  return defs;
}

function roundedRectField(
  x: number,
  y: number,
  hw: number,
  hh: number,
  r: number
): { d: number; nx: number; ny: number } {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const qx = ax - (hw - r);
  const qy = ay - (hh - r);
  const sx = x < 0 ? -1 : 1;
  const sy = y < 0 ? -1 : 1;
  let dist: number;
  let nx: number;
  let ny: number;

  if (qx > 0 && qy > 0) {
    const len = Math.sqrt(qx * qx + qy * qy) || 1;
    dist = len - r;
    nx = (qx / len) * sx;
    ny = (qy / len) * sy;
  } else if (qx > qy) {
    dist = qx - r;
    nx = sx;
    ny = 0;
  } else {
    dist = qy - r;
    nx = 0;
    ny = sy;
  }
  return { d: dist, nx, ny };
}

function buildMap(
  w: number,
  h: number,
  radius: number,
  bezel: number,
  magnify: number
): string {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(w, h);
  const data = img.data;
  const hw = w / 2;
  const hh = h / 2;
  const maxMag = Math.max(1e-6, magnify);

  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const x = px + 0.5 - hw;
      const y = py + 0.5 - hh;
      const f = roundedRectField(x, y, hw, hh, radius);
      const inside = -f.d;
      let vx = 0;
      let vy = 0;

      if (inside < bezel && inside > -1) {
        const t = 1 - Math.max(0, inside) / bezel;
        let m = t * t * (3 - 2 * t);
        m = Math.pow(m, 1.6);
        vx = -f.nx * m;
        vy = -f.ny * m;
      }

      if (magnify > 0) {
        vx -= ((x / hw) * magnify) / maxMag * 0.25;
        vy -= ((y / hh) * magnify) / maxMag * 0.25;
      }

      const i = (py * w + px) * 4;
      data[i] = Math.round(128 + Math.max(-1, Math.min(1, vx)) * 127);
      data[i + 1] = Math.round(128 + Math.max(-1, Math.min(1, vy)) * 127);
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

function readNumber(el: HTMLElement, name: string, fallback: number): number {
  const raw = el.getAttribute(name);
  if (raw === null || raw === '') return fallback;
  const v = parseFloat(raw);
  return Number.isFinite(v) ? v : fallback;
}

function syncMirror(el: HTMLElement, m: MirrorState): void {
  const a = el.getBoundingClientRect();
  const b = m.src.getBoundingClientRect();
  const x = b.left - a.left - el.clientLeft;
  const y = b.top - a.top - el.clientTop;
  if (x !== m.x || y !== m.y) {
    m.copy.style.transform = `translate(${x}px,${y}px)`;
    m.x = x;
    m.y = y;
  }
  if (b.width !== m.w || b.height !== m.h) {
    m.copy.style.left = '0';
    m.copy.style.top = '0';
    m.copy.style.width = `${b.width}px`;
    m.copy.style.height = `${b.height}px`;
    m.w = b.width;
    m.h = b.height;
  }
}

function startSync(): void {
  if (syncing) return;
  syncing = true;
  const frame = () => {
    if (!mirrors.size) {
      syncing = false;
      return;
    }
    mirrors.forEach((el) => {
      if (!document.body.contains(el)) {
        remove(el);
        return;
      }
      const st = observed.get(el);
      if (st?.mirror) syncMirror(el, st.mirror);
    });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function buildMirror(el: HTMLElement): MirrorState | undefined {
  const src = sourceOf(el);
  if (!src) return undefined;

  const box = document.createElement('div');
  box.className = 'lg-refract-mirror';
  box.setAttribute('aria-hidden', 'true');

  const bend = document.createElement('div');
  bend.className = 'lg-refract-bend';
  box.appendChild(bend);

  const copy = src.cloneNode(true) as HTMLElement;
  copy.removeAttribute('id');
  copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  copy.querySelectorAll('[data-refract]').forEach((n) => n.remove());
  copy
    .querySelectorAll('a, button, input, select, textarea, [tabindex]')
    .forEach((n) => n.setAttribute('tabindex', '-1'));
  copy.setAttribute('inert', '');

  const cs = getComputedStyle(src);
  copy.style.position = 'absolute';
  copy.style.margin = '0';
  copy.style.boxSizing = 'border-box';
  copy.style.color = cs.color;
  copy.style.font = cs.font;
  bend.appendChild(copy);

  const tint = document.createElement('div');
  tint.className = 'lg-refract-tint';
  tint.setAttribute('aria-hidden', 'true');

  el.insertBefore(tint, el.firstChild);
  el.insertBefore(box, el.firstChild);

  el.style.setProperty('background-color', 'transparent');
  el.style.setProperty('background-image', 'none');
  el.style.setProperty('backdrop-filter', 'none');
  el.style.setProperty('-webkit-backdrop-filter', 'none');

  const m: MirrorState = {
    box,
    bend,
    copy,
    tint,
    src,
    x: NaN,
    y: NaN,
    w: NaN,
    h: NaN,
  };
  syncMirror(el, m);
  return m;
}

function remove(el: HTMLElement): void {
  const state = observed.get(el);
  if (!state) return;
  const f = document.getElementById(state.id);
  if (f) f.remove();
  if (state.mirror) {
    state.mirror.box.remove();
    state.mirror.tint.remove();
    el.style.removeProperty('background-color');
    el.style.removeProperty('background-image');
    mirrors.delete(el);
  }
  el.style.removeProperty('backdrop-filter');
  el.style.removeProperty('-webkit-backdrop-filter');
  el.classList.remove('is-refracting');
  observed.delete(el);
}

function apply(el: HTMLElement, mode: RefractMode): void {
  const rect = el.getBoundingClientRect();
  const w = Math.round(rect.width);
  const h = Math.round(rect.height);
  if (w < 8 || h < 8) return;

  const cs = getComputedStyle(el);
  let radius = parseFloat(cs.borderTopLeftRadius) || 0;
  radius = Math.min(radius, w / 2, h / 2);

  const strength = Math.max(0, Math.min(2, readNumber(el, 'data-refract', 1) || 1));
  let bezel = readNumber(
    el,
    'data-refract-bezel',
    Math.max(8, Math.min(20, radius * 0.5 || 12))
  );
  bezel = Math.min(bezel, Math.min(w, h) * 0.32);

  const isClear = el.classList.contains('glass-clear');
  const blur = readNumber(el, 'data-refract-blur', isClear ? 0.5 : 12);
  const dispersion = Math.max(
    0,
    Math.min(0.2, readNumber(el, 'data-refract-dispersion', 0.04))
  );
  const magnify = readNumber(el, 'data-refract-magnify', 0);
  const scale = Math.round(bezel * 1.2 * strength);

  const key = [mode, w, h, radius, bezel, scale, blur, magnify, dispersion].join('|');
  let state = observed.get(el);
  if (state && state.key === key) return;
  if (state && state.mode !== mode) {
    remove(el);
    state = undefined;
  }

  const id = state ? state.id : `lg-refract-${++count}`;
  const old = document.getElementById(id);
  if (old) old.remove();

  const filter = document.createElementNS(SVG_NS, 'filter');
  filter.setAttribute('id', id);
  filter.setAttribute('x', '0');
  filter.setAttribute('y', '0');
  filter.setAttribute('width', String(w));
  filter.setAttribute('height', String(h));
  filter.setAttribute('filterUnits', 'userSpaceOnUse');
  filter.setAttribute('color-interpolation-filters', 'sRGB');

  const node = (tag: string, attrs: Record<string, string | number>) => {
    const n = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs).forEach((k) => n.setAttribute(k, String(attrs[k])));
    filter.appendChild(n);
    return n;
  };

  node('feImage', {
    href: buildMap(w, h, radius, bezel, magnify),
    x: 0,
    y: 0,
    width: w,
    height: h,
    preserveAspectRatio: 'none',
    result: 'raw',
  });

  node('feGaussianBlur', {
    in: 'raw',
    stdDeviation: Math.max(1.5, bezel * 0.25).toFixed(1),
    result: 'map',
  });

  if (dispersion > 0) {
    const channels = [
      { c: 'r', s: scale, m: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0' },
      {
        c: 'g',
        s: scale * (1 - dispersion),
        m: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
      },
      {
        c: 'b',
        s: scale * (1 - 2 * dispersion),
        m: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
      },
    ];
    channels.forEach((ch) => {
      node('feDisplacementMap', {
        in: 'SourceGraphic',
        in2: 'map',
        scale: ch.s.toFixed(2),
        xChannelSelector: 'R',
        yChannelSelector: 'G',
        result: `d${ch.c}`,
      });
      node('feColorMatrix', {
        in: `d${ch.c}`,
        type: 'matrix',
        values: ch.m,
        result: ch.c,
      });
    });
    node('feComposite', {
      in: 'r',
      in2: 'g',
      operator: 'arithmetic',
      k1: 0,
      k2: 1,
      k3: 1,
      k4: 0,
      result: 'rg',
    });
    node('feComposite', {
      in: 'rg',
      in2: 'b',
      operator: 'arithmetic',
      k1: 0,
      k2: 1,
      k3: 1,
      k4: 0,
    });
  } else {
    node('feDisplacementMap', {
      in: 'SourceGraphic',
      in2: 'map',
      scale,
      xChannelSelector: 'R',
      yChannelSelector: 'G',
    });
  }

  ensureDefs().appendChild(filter);

  const value = `url(#${id}) blur(${blur}px) saturate(175%)`;
  const next: RefractState = { key, id, mode };

  if (mode === 'backdrop') {
    el.style.setProperty('backdrop-filter', value);
    el.style.setProperty('-webkit-backdrop-filter', value);
  } else {
    const mirror = state?.mirror ?? buildMirror(el);
    if (!mirror) return;
    next.mirror = mirror;
    mirror.bend.style.filter = value;
  }

  el.classList.add('is-refracting');
  observed.set(el, next);
  if (mode === 'mirror') {
    mirrors.add(el);
    startSync();
  }
}

function modeFor(el: HTMLElement): RefractMode | null {
  if (reducedTransparency()) return null;
  if (refractionSupported()) return 'backdrop';
  if (sourceOf(el)) return 'mirror';
  return null;
}

export function refreshRefraction(): void {
  if (typeof document === 'undefined') return;
  const els = document.querySelectorAll<HTMLElement>('[data-refract]');
  let any = false;
  els.forEach((el) => {
    const mode = modeFor(el);
    if (mode) {
      apply(el, mode);
      any = true;
      resizeObserver?.observe(el);
    } else {
      remove(el);
      resizeObserver?.unobserve(el);
    }
  });
  document.documentElement.classList.toggle('refraction-on', any);
}

export function scheduleRefractionRefresh(): void {
  if (typeof window === 'undefined') return;
  if (rafRefreshId) cancelAnimationFrame(rafRefreshId);
  rafRefreshId = requestAnimationFrame(() => {
    rafRefreshId = 0;
    refreshRefraction();
  });
}

export function refractionModeOf(el: Element): RefractMode | null {
  const st = observed.get(el as HTMLElement);
  return st ? st.mode : null;
}

export function initRefraction(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver((entries) => {
      entries.forEach((entry) => {
        const el = entry.target as HTMLElement;
        const m = modeFor(el);
        if (m) apply(el, m);
      });
    });
  }

  window.LiquidGlassRefraction = {
    refresh: refreshRefraction,
    supported: refractionSupported,
    modeOf: refractionModeOf,
  };

  const mq = window.matchMedia('(prefers-reduced-transparency: reduce)');
  mq.addEventListener?.('change', refreshRefraction);
  document.fonts?.ready?.then(refreshRefraction);

  scheduleRefractionRefresh();
}
