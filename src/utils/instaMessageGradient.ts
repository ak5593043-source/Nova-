import type React from 'react';

/**
 * Lightweight Appearance-Matched Slow Color Flow Engine for User Chat Bubbles.
 *
 * Strictly updates ONLY visible user bubbles (`[data-insta-msg="user"]`) during passive
 * scroll/resize events using batched Read->Write passes (zero layout thrashing, zero
 * React re-renders, zero AI DOM overhead) and pauses off-screen CSS animations so long
 * chat histories consume 0% GPU/VRAM on Android WebView.
 */

export function getInitialUserInstaStyle(messageIndex: number): React.CSSProperties {
  const idxOffset = (messageIndex * 0.14) % 1;
  const shiftPct = -(idxOffset * 24);
  return {
    '--nova-insta-y': `${shiftPct.toFixed(1)}%`,
  } as React.CSSProperties;
}

export interface InstaScrollController {
  refresh: () => void;
  destroy: () => void;
}

interface PendingUserWrite {
  el: HTMLElement;
  visible: boolean;
  shiftPct?: string;
}

export function attachInstaMessageScrollEngine(
  container: HTMLElement,
  reducedMotion: boolean
): InstaScrollController {
  let rafId = 0;
  let destroyed = false;
  const lastWritten = new WeakMap<HTMLElement, string>();

  const updatePositions = () => {
    if (destroyed) return;
    rafId = 0;

    // PHASE 1: Batch ALL DOM geometry reads together (zero forced reflows)
    const rect = container.getBoundingClientRect();
    const viewHeight = Math.max(rect.height, 320);
    const viewTop = rect.top;
    const viewBottom = viewTop + viewHeight;

    const nodes = container.querySelectorAll<HTMLElement>('[data-insta-msg="user"]');
    if (nodes.length === 0) return;

    const writes: PendingUserWrite[] = [];

    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const msgRect = el.getBoundingClientRect();
      const visible = msgRect.bottom >= viewTop - 120 && msgRect.top <= viewBottom + 120;

      if (!visible) {
        if (el.dataset.instaVisible !== 'false') {
          writes.push({ el, visible: false });
        }
        continue;
      }

      const centerY = msgRect.top + msgRect.height * 0.5 - viewTop;
      const viewportRatio = Math.max(0, Math.min(1, centerY / viewHeight));
      const msgIndex = Number(el.dataset.instaIndex || i);
      const indexOffset = (msgIndex * 0.14) % 1;

      const combined = reducedMotion
        ? indexOffset
        : (viewportRatio * 0.45 + indexOffset * 0.55) % 1;
      const shiftPct = `${(-(combined * 28)).toFixed(1)}%`;
      writes.push({ el, visible: true, shiftPct });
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

      if (item.shiftPct && lastWritten.get(el) !== item.shiftPct) {
        lastWritten.set(el, item.shiftPct);
        el.style.setProperty('--nova-insta-y', item.shiftPct);
      }
    }
  };

  const scheduleSync = () => {
    if (destroyed || rafId) return;
    rafId = window.requestAnimationFrame(updatePositions);
  };

  container.addEventListener('scroll', scheduleSync, { passive: true });
  window.addEventListener('resize', scheduleSync, { passive: true });

  scheduleSync();

  return {
    refresh: scheduleSync,
    destroy: () => {
      destroyed = true;
      container.removeEventListener('scroll', scheduleSync);
      window.removeEventListener('resize', scheduleSync);
      if (rafId) window.cancelAnimationFrame(rafId);
    },
  };
}
