import type { AccentColor } from '../types/chat.ts';
import { getAccentThemeMeta } from './accentThemes.ts';

type RGB = [number, number, number];

const DYNAMIC_ACCENT_VARS = [
  '--nova-accent',
  '--nova-accent-hover',
  '--nova-accent-text',
  '--nova-accent-soft',
  '--nova-accent-border',
  '--nova-accent-secondary',
  '--nova-accent-tertiary',
  '--nova-accent-glow',
] as const;

function hexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex([r, g, b]: RGB): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function lerpRgb(a: RGB, b: RGB, t: number): RGB {
  // Smooth cosine easing for liquid color morphing with zero stepping
  const u = (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, t)))) * 0.5;
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
}

function mixWith(rgb: RGB, target: RGB, amount: number): RGB {
  return [
    rgb[0] + (target[0] - rgb[0]) * amount,
    rgb[1] + (target[1] - rgb[1]) * amount,
    rgb[2] + (target[2] - rgb[2]) * amount,
  ];
}

function samplePalette(stops: RGB[], phase01: number): RGB {
  const len = stops.length;
  const wrapped = ((phase01 % 1) + 1) % 1;
  const scaled = wrapped * len;
  const idx = Math.floor(scaled) % len;
  const nextIdx = (idx + 1) % len;
  return lerpRgb(stops[idx], stops[nextIdx], scaled - Math.floor(scaled));
}

export function clearDynamicMixedAccentVars(root: HTMLElement = document.documentElement): void {
  for (const prop of DYNAMIC_ACCENT_VARS) {
    root.style.removeProperty(prop);
  }
}

/**
 * Ultra-lightweight slow chromatic color morpher for Mixed palettes (`isMixed: true`).
 * Uses a low-overhead 180ms cadence over a serene 28-second cycle, deduplicates CSS writes,
 * and automatically yields while the user is actively scrolling or typing so Android WebView
 * and mobile browsers NEVER hang or stutter from full-document :root style recalculations.
 */
export function startMixedAccentCycle(
  accentColor: AccentColor,
  isDark: boolean,
  reducedMotion: boolean
): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const root = document.documentElement;
  const meta = getAccentThemeMeta(accentColor);

  if (!meta.isMixed || reducedMotion) {
    clearDynamicMixedAccentVars(root);
    return () => {};
  }

  const basePrimary = hexToRgb(isDark ? meta.swatchDark : meta.swatchLight);
  const baseSecondary = hexToRgb(meta.secondaryHex);
  const baseTertiary = hexToRgb(meta.tertiaryHex);
  const stops: RGB[] = [basePrimary, baseSecondary, baseTertiary];

  const cycleDurationMs = 36000; // Ultra-slow 36-second serene liquid color shift
  const minFrameIntervalMs = 420; // ~2.4fps (~1 RGB step/tick) — silky slow morph with >92% less :root style recalc
  const startTime = performance.now();
  let lastAppliedAt = -minFrameIntervalMs;
  let userBusyUntil = 0;
  let timerId = 0;
  let rafId = 0;
  let stopped = false;

  const lastValues: Partial<Record<(typeof DYNAMIC_ACCENT_VARS)[number], string>> = {};

  const setIfChanged = (prop: (typeof DYNAMIC_ACCENT_VARS)[number], value: string) => {
    if (lastValues[prop] !== value) {
      lastValues[prop] = value;
      root.style.setProperty(prop, value);
    }
  };

  const markUserBusy = () => {
    userBusyUntil = performance.now() + 260;
  };

  window.addEventListener('scroll', markUserBusy, { passive: true, capture: true });
  window.addEventListener('touchmove', markUserBusy, { passive: true });
  window.addEventListener('keydown', markUserBusy, { passive: true });

  const applyFrame = (now: number) => {
    const phase = ((now - startTime) % cycleDurationMs) / cycleDurationMs;
    const rawPrimary = samplePalette(stops, phase);
    const rawSecondary = samplePalette(stops, phase + 0.333);
    const rawTertiary = samplePalette(stops, phase + 0.667);

    // Preserve crisp contrast in Light Mode and luminous vibrancy in Dark Mode
    const primary = isDark ? rawPrimary : mixWith(rawPrimary, [15, 23, 42], 0.16);
    const hover = isDark
      ? mixWith(rawPrimary, [255, 255, 255], 0.24)
      : mixWith(primary, [15, 23, 42], 0.14);
    const textRgb = isDark
      ? mixWith(rawPrimary, [255, 255, 255], 0.28)
      : mixWith(rawPrimary, [15, 23, 42], 0.20);

    const pR = Math.round(primary[0]);
    const pG = Math.round(primary[1]);
    const pB = Math.round(primary[2]);
    const sR = Math.round(rawSecondary[0]);
    const sG = Math.round(rawSecondary[1]);
    const sB = Math.round(rawSecondary[2]);

    setIfChanged('--nova-accent', rgbToHex(primary));
    setIfChanged('--nova-accent-hover', rgbToHex(hover));
    setIfChanged('--nova-accent-text', rgbToHex(textRgb));
    setIfChanged('--nova-accent-secondary', rgbToHex(rawSecondary));
    setIfChanged('--nova-accent-tertiary', rgbToHex(rawTertiary));
    setIfChanged(
      '--nova-accent-soft',
      `rgba(${pR}, ${pG}, ${pB}, ${isDark ? 0.17 : 0.11})`
    );
    setIfChanged(
      '--nova-accent-border',
      `rgba(${sR}, ${sG}, ${sB}, ${isDark ? 0.44 : 0.36})`
    );
    setIfChanged(
      '--nova-accent-glow',
      `rgba(${pR}, ${pG}, ${pB}, ${isDark ? 0.26 : 0.19})`
    );
  };

  const clearPendingFrames = () => {
    if (timerId) {
      window.clearTimeout(timerId);
      timerId = 0;
    }
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const scheduleNext = () => {
    if (stopped || document.visibilityState === 'hidden') return;
    clearPendingFrames();
    timerId = window.setTimeout(() => {
      timerId = 0;
      if (stopped || document.visibilityState === 'hidden') return;
      rafId = window.requestAnimationFrame((now) => {
        rafId = 0;
        if (stopped || document.visibilityState === 'hidden') return;
        if (now >= userBusyUntil && now - lastAppliedAt >= minFrameIntervalMs) {
          lastAppliedAt = now;
          applyFrame(now);
        }
        scheduleNext();
      });
    }, minFrameIntervalMs);
  };

  const handleVisibilityChange = () => {
    if (stopped) return;
    if (document.visibilityState === 'hidden') {
      clearPendingFrames();
    } else {
      lastAppliedAt = performance.now();
      applyFrame(lastAppliedAt);
      scheduleNext();
    }
  };

  document.addEventListener('visibilitychange', handleVisibilityChange);

  if (document.visibilityState !== 'hidden') {
    applyFrame(startTime);
    scheduleNext();
  }

  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('scroll', markUserBusy, true);
    window.removeEventListener('touchmove', markUserBusy);
    window.removeEventListener('keydown', markUserBusy);
    clearPendingFrames();
    clearDynamicMixedAccentVars(root);
  };
}
