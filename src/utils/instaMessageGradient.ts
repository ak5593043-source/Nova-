import type React from 'react';

/**
 * Instagram DM-style Scroll-Reactive & Per-Message Chromatic Color Engine.
 *
 * Drives silky 60-120fps GPU-composited color shifts on every chat message with ZERO
 * React re-renders and ZERO layout thrashing:
 *  - Phase 1 batches all getBoundingClientRect() reads together
 *  - Phase 2 batches all CSS custom property writes (skipping unchanged values via WeakMap)
 *  - Marks only visible messages with `data-insta-visible="true"` so off-screen messages
 *    consume 0% GPU/VRAM on Android WebView
 *  - Gives User messages and AI messages clearly distinct complementary color families,
 *    while every individual message displays its own Instagram-style chromatic shift
 */

type RGB = [number, number, number];

// Distinct, rich complementary palette for AI replies (luminous cool-to-warm spectrum offset from user bubbles)
const AI_SPECTRUM_DARK: RGB[] = [
  [34, 211, 238],  // Cyan
  [52, 211, 153],  // Emerald
  [96, 165, 250],  // Sky Blue
  [167, 139, 250], // Soft Violet
  [244, 114, 182], // Rose Pink
  [251, 191, 36],  // Warm Amber
];

const AI_SPECTRUM_LIGHT: RGB[] = [
  [8, 145, 178],   // Deep Cyan
  [5, 150, 105],   // Deep Emerald
  [37, 99, 235],   // Royal Sky
  [124, 58, 237],  // Deep Violet
  [219, 39, 119],  // Deep Rose
  [217, 119, 6],   // Deep Amber
];

function sampleSpectrum(stops: RGB[], t: number): RGB {
  const n = stops.length;
  const wrapped = ((t % 1) + 1) % 1;
  const scaled = wrapped * n;
  const i0 = Math.floor(scaled) % n;
  const i1 = (i0 + 1) % n;
  const frac = scaled - Math.floor(scaled);
  // Smoothstep cosine blend for zero banding
  const u = (1 - Math.cos(Math.PI * frac)) * 0.5;
  const a = stops[i0];
  const b = stops[i1];
  return [
    Math.round(a[0] + (b[0] - a[0]) * u),
    Math.round(a[1] + (b[1] - a[1]) * u),
    Math.round(a[2] + (b[2] - a[2]) * u),
  ];
}

/**
 * Deterministic initial CSS custom properties for first paint so every message immediately
 * displays its own distinct Instagram-style color (and user vs AI always differ clearly)
 * before the first scroll event even fires.
 */
export function getInitialInstaStyle(
  messageIndex: number,
  role: 'user' | 'assistant',
  isDark: boolean
): React.CSSProperties {
  const idxOffset = (messageIndex * 0.17) % 1;
  if (role === 'user') {
    const shiftPct = -(idxOffset * 52);
    return {
      '--nova-insta-y': `${shiftPct.toFixed(1)}%`,
    } as React.CSSProperties;
  }
  const palette = isDark ? AI_SPECTRUM_DARK : AI_SPECTRUM_LIGHT;
  const aiPhase = (idxOffset + 0.44) % 1;
  const c1 = sampleSpectrum(palette, aiPhase);
  const c2 = sampleSpectrum(palette, aiPhase + 0.22);
  return {
    '--nova-ai-rgb-1': `${c1[0]}, ${c1[1]}, ${c1[2]}`,
    '--nova-ai-rgb-2': `${c2[0]}, ${c2[1]}, ${c2[2]}`,
  } as React.CSSProperties;
}

export interface InstaScrollController {
  refresh: () => void;
  destroy: () => void;
}

interface PendingWrite {
  el: HTMLElement;
  visible: boolean;
  role: string;
  shiftPct?: string;
  aiRgb1?: string;
  aiRgb2?: string;
}

/**
 * Attaches a zero-layout-thrash, passive scroll + ResizeObserver updater to the chat scroll container.
 * Runs exclusively inside requestAnimationFrame with strict Read->Write batching and value caching.
 */
export function attachInstaMessageScrollEngine(
  container: HTMLElement,
  isDark: boolean,
  reducedMotion: boolean
): InstaScrollController {
  let rafId = 0;
  let destroyed = false;
  const lastWritten = new WeakMap<HTMLElement, string>();

  const updatePositions = () => {
    if (destroyed) return;
    rafId = 0;

    // PHASE 1: Batch ALL DOM geometry reads (zero writes here -> zero forced reflows!)
    const rect = container.getBoundingClientRect();
    const viewHeight = Math.max(rect.height, 320);
    const viewTop = rect.top;
    const viewBottom = viewTop + viewHeight;

    const nodes = container.querySelectorAll<HTMLElement>('[data-insta-msg]');
    if (nodes.length === 0) return;

    const aiPalette = isDark ? AI_SPECTRUM_DARK : AI_SPECTRUM_LIGHT;
    const writes: PendingWrite[] = [];

    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const msgRect = el.getBoundingClientRect();
      const visible = msgRect.bottom >= viewTop - 160 && msgRect.top <= viewBottom + 160;

      if (!visible) {
        if (el.dataset.instaVisible !== 'false') {
          writes.push({ el, visible: false, role: el.dataset.instaRole || 'user' });
        }
        continue;
      }

      const centerY = msgRect.top + msgRect.height * 0.5 - viewTop;
      const viewportRatio = Math.max(0, Math.min(1, centerY / viewHeight));
      const msgIndex = Number(el.dataset.instaIndex || i);
      const role = el.dataset.instaRole || 'user';
      const indexOffset = (msgIndex * 0.17) % 1;

      if (role === 'user') {
        // Maps smoothly across the tall multi-stop gradient layer (0% -> -56% vertical shift)
        const combined = reducedMotion
          ? indexOffset
          : (viewportRatio * 0.68 + indexOffset * 0.32) % 1;
        const shiftPct = `${(-(combined * 56)).toFixed(1)}%`;
        writes.push({ el, visible: true, role, shiftPct });
      } else {
        // Complementary offset hue (+0.44 away from user bubbles) so adjacent User & AI
        // messages ALWAYS have unmistakably distinct colors while morphing with scroll
        const aiPhase = reducedMotion
          ? (indexOffset + 0.44) % 1
          : (viewportRatio * 0.52 + indexOffset * 0.48 + 0.44) % 1;
        const c1 = sampleSpectrum(aiPalette, aiPhase);
        const c2 = sampleSpectrum(aiPalette, aiPhase + 0.22);
        writes.push({
          el,
          visible: true,
          role,
          aiRgb1: `${c1[0]}, ${c1[1]}, ${c1[2]}`,
          aiRgb2: `${c2[0]}, ${c2[1]}, ${c2[2]}`,
        });
      }
    }

    // PHASE 2: Batch ALL DOM writes (skipping unchanged values)
    for (let i = 0; i < writes.length; i++) {
      const item = writes[i];
      const { el } = item;

      if (!item.visible) {
        el.dataset.instaVisible = 'false';
        continue;
      }

      if (el.dataset.instaVisible !== 'true') {
        el.dataset.instaVisible = 'true';
      }

      if (item.role === 'user' && item.shiftPct) {
        if (lastWritten.get(el) !== item.shiftPct) {
          lastWritten.set(el, item.shiftPct);
          el.style.setProperty('--nova-insta-y', item.shiftPct);
        }
      } else if (item.aiRgb1 && item.aiRgb2) {
        const signature = `${item.aiRgb1}|${item.aiRgb2}`;
        if (lastWritten.get(el) !== signature) {
          lastWritten.set(el, signature);
          el.style.setProperty('--nova-ai-rgb-1', item.aiRgb1);
          el.style.setProperty('--nova-ai-rgb-2', item.aiRgb2);
        }
      }
    }
  };

  const scheduleSync = () => {
    if (destroyed || rafId) return;
    rafId = window.requestAnimationFrame(updatePositions);
  };

  // Passive scroll listener guarantees zero scroll blocking on touch screens
  container.addEventListener('scroll', scheduleSync, { passive: true });
  window.addEventListener('resize', scheduleSync, { passive: true });

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(scheduleSync);
    resizeObserver.observe(container);
  }

  // Initial sync immediately
  scheduleSync();

  return {
    refresh: scheduleSync,
    destroy: () => {
      destroyed = true;
      container.removeEventListener('scroll', scheduleSync);
      window.removeEventListener('resize', scheduleSync);
      if (resizeObserver) resizeObserver.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
    },
  };
}
