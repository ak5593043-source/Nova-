import React, { useEffect, useRef } from 'react';
import { computeOrbDynamics, type NovaOrbState } from '../utils/novaOrbMath.ts';
import { AccentColor } from '../types/chat.ts';
import { getAccentThemeMeta } from '../utils/accentThemes.ts';

interface NovaOrbProps {
  state: NovaOrbState;
  getAudioLevel: () => number;
  theme?: 'light' | 'dark';
  accentColor?: AccentColor;
  size?: number;
  fullBleed?: boolean;
  anchorYRatio?: number;
}

function rgba(rgb: [number, number, number], alpha: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.max(0, Math.min(1, alpha))})`;
}

/**
 * 60fps Hardware-Friendly NOVA Live Voice Orb & Flowing Silk Soundwave Canvas:
 * - Zero `ctx.shadowBlur` calls (eliminates per-frame software Gaussian blur stalls on Android/mobile).
 * - Pre-allocated `Float32Array` ribbon buffers (zero GC object churn per frame).
 * - Offscreen static ambient aura cache redrawn only on resize/theme/accent change.
 */
export const NovaOrb: React.FC<NovaOrbProps> = ({
  state,
  getAudioLevel,
  theme = 'dark',
  accentColor = 'teal',
  size = 310,
  fullBleed = false,
  anchorYRatio = 0.39,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<NovaOrbState>(state);
  stateRef.current = state;
  const themeRef = useRef<'light' | 'dark'>(theme);
  themeRef.current = theme;
  const accentRef = useRef<AccentColor>(accentColor);
  accentRef.current = accentColor;
  const getAudioLevelRef = useRef(getAudioLevel);
  getAudioLevelRef.current = getAudioLevel;
  const anchorYRef = useRef(anchorYRatio);
  anchorYRef.current = anchorYRatio;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let rafId = 0;
    let time = 0;
    let smoothLevel = 0;
    let smoothScale = 1;
    let lastTs = performance.now();

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const isMobile =
      typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');

    let viewW = fullBleed ? window.innerWidth : size;
    let viewH = fullBleed ? window.innerHeight : size;

    // Pre-allocated ribbon vertex arrays (zero per-frame allocations)
    const STEPS = fullBleed ? 56 : 48;
    const xs = new Float32Array(STEPS + 1);
    const upperY = new Float32Array(STEPS + 1);
    const lowerY = new Float32Array(STEPS + 1);
    const bellEnvCache = new Map<number, Float32Array>();

    const getBellEnvelope = (power: number): Float32Array => {
      let arr = bellEnvCache.get(power);
      if (!arr) {
        arr = new Float32Array(STEPS + 1);
        for (let i = 0; i <= STEPS; i++) {
          arr[i] = Math.pow(Math.sin((i / STEPS) * Math.PI), power);
        }
        bellEnvCache.set(power, arr);
      }
      return arr;
    };

    // Offscreen ambient backdrop cache (only rebuilt on resize / theme / accent changes)
    const bgCanvas = document.createElement('canvas');
    const bgCtx = bgCanvas.getContext('2d');
    let bgCacheKey = '';

    const rebuildAmbientCache = (
      w: number,
      h: number,
      cx: number,
      cy: number,
      refR: number,
      isDark: boolean,
      p: [number, number, number],
      s: [number, number, number]
    ) => {
      if (!bgCtx) return;
      bgCanvas.width = Math.max(1, w);
      bgCanvas.height = Math.max(1, h);
      bgCtx.clearRect(0, 0, w, h);

      const violetWave: [number, number, number] = [178, 102, 255];
      if (fullBleed) {
        const wideFieldR = Math.max(refR * 3.1, Math.min(w, h) * 0.72);
        const ambientField = bgCtx.createRadialGradient(cx, cy, refR * 0.35, cx, cy, wideFieldR);
        ambientField.addColorStop(0, rgba(p, isDark ? 0.26 : 0.17));
        ambientField.addColorStop(0.36, rgba(s, isDark ? 0.12 : 0.08));
        ambientField.addColorStop(0.68, rgba(violetWave, isDark ? 0.045 : 0.025));
        ambientField.addColorStop(1, rgba(p, 0));
        bgCtx.fillStyle = ambientField;
        bgCtx.fillRect(0, 0, w, h);
      } else {
        const auraR = Math.min(w * 0.48, refR * 1.48);
        const auraGrad = bgCtx.createRadialGradient(cx, cy, refR * 0.58, cx, cy, auraR);
        auraGrad.addColorStop(0, rgba(p, isDark ? 0.28 : 0.18));
        auraGrad.addColorStop(0.6, rgba(s, isDark ? 0.1 : 0.06));
        auraGrad.addColorStop(1, rgba(p, 0));
        bgCtx.fillStyle = auraGrad;
        bgCtx.beginPath();
        bgCtx.arc(cx, cy, auraR, 0, Math.PI * 2);
        bgCtx.fill();
      }
    };

    const syncCanvasDimensions = () => {
      if (fullBleed && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        viewW = Math.max(1, Math.round(rect.width || window.innerWidth));
        viewH = Math.max(1, Math.round(rect.height || window.innerHeight));
      } else {
        viewW = size;
        viewH = size;
      }
      // Smooth crisp resolution without taxing Android/mobile GPU fillrate
      const maxDpr = isMobile ? 1.25 : 1.5;
      const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      canvas.width = Math.round(viewW * dpr);
      canvas.height = Math.round(viewH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bgCacheKey = '';
    };

    syncCanvasDimensions();

    let resizeObserver: ResizeObserver | null = null;
    if (fullBleed && typeof ResizeObserver !== 'undefined' && containerRef.current) {
      resizeObserver = new ResizeObserver(() => syncCanvasDimensions());
      resizeObserver.observe(containerRef.current);
    }
    const onWinResize = () => syncCanvasDimensions();
    if (fullBleed) {
      window.addEventListener('resize', onWinResize);
    }

    const drawSilkWaveRibbon = (
      cx: number,
      cy: number,
      widthSpan: number,
      amp: number,
      freq: number,
      phase: number,
      verticalShift: number,
      ribbonThickness: number,
      strokeRgb: [number, number, number],
      strokeAlpha: number,
      fillTopRgb: [number, number, number],
      fillTopAlpha: number,
      fillBottomRgb: [number, number, number],
      fillBottomAlpha: number,
      envelopePower = 1.65
    ) => {
      const startX = cx - widthSpan * 0.5;
      const endX = cx + widthSpan * 0.5;
      const envArr = getBellEnvelope(envelopePower);
      const stepW = widthSpan / STEPS;
      const piFreq = Math.PI * freq;
      const piFreq2 = Math.PI * freq * 1.65;
      const piFreq3 = Math.PI * freq * 0.85;
      const phase2 = phase * 1.25;
      const phase3 = phase * 0.6;
      const baseCy = cy + verticalShift;

      for (let i = 0; i <= STEPS; i++) {
        const t = i / STEPS;
        const env = envArr[i];
        const primaryWave =
          Math.sin(t * piFreq + phase) * amp * env +
          Math.sin(t * piFreq2 - phase2) * (amp * 0.34) * env;
        const thick =
          ribbonThickness * (0.45 + 0.55 * Math.cos(t * piFreq3 + phase3)) * env;

        const centerY = baseCy + primaryWave;
        xs[i] = startX + i * stepW;
        upperY[i] = centerY - thick;
        lowerY[i] = centerY + thick;
      }

      const fillGrad = ctx.createLinearGradient(startX, cy, endX, cy);
      fillGrad.addColorStop(0, rgba(fillTopRgb, 0));
      fillGrad.addColorStop(0.24, rgba(fillTopRgb, fillTopAlpha * 0.55));
      fillGrad.addColorStop(0.5, rgba(fillTopRgb, fillTopAlpha));
      fillGrad.addColorStop(0.76, rgba(fillBottomRgb, fillBottomAlpha * 0.7));
      fillGrad.addColorStop(1, rgba(fillBottomRgb, 0));

      ctx.fillStyle = fillGrad;
      ctx.beginPath();
      ctx.moveTo(xs[0], upperY[0]);
      for (let i = 1; i <= STEPS; i++) ctx.lineTo(xs[i], upperY[i]);
      for (let i = STEPS; i >= 0; i--) ctx.lineTo(xs[i], lowerY[i]);
      ctx.closePath();
      ctx.fill();

      const strokeGrad = ctx.createLinearGradient(startX, cy, endX, cy);
      strokeGrad.addColorStop(0, rgba(strokeRgb, 0));
      strokeGrad.addColorStop(0.18, rgba(strokeRgb, strokeAlpha * 0.65));
      strokeGrad.addColorStop(0.5, rgba(strokeRgb, strokeAlpha));
      strokeGrad.addColorStop(0.82, rgba(strokeRgb, strokeAlpha * 0.65));
      strokeGrad.addColorStop(1, rgba(strokeRgb, 0));

      // Dual-pass soft halo + crisp core stroke (visually matches shadowBlur with 0ms blur overhead!)
      ctx.strokeStyle = strokeGrad;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(xs[0], upperY[0]);
      for (let i = 1; i <= STEPS; i++) ctx.lineTo(xs[i], upperY[i]);
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(xs[0], lowerY[0]);
      for (let i = 1; i <= STEPS; i++) ctx.lineTo(xs[i], lowerY[i]);
      ctx.stroke();
      ctx.globalAlpha = 1;
    };

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTs) / 1000));
      lastTs = now;

      const curState = stateRef.current;
      const isDark = themeRef.current === 'dark';
      const curAccent = accentRef.current;
      const rawLevel = getAudioLevelRef.current ? getAudioLevelRef.current() : 0;
      const safeLevel = Number.isFinite(rawLevel) ? Math.max(0, Math.min(1, rawLevel)) : 0;
      smoothLevel += (safeLevel - smoothLevel) * 0.22;

      const dynamics = computeOrbDynamics(curState, smoothLevel);
      smoothScale += (dynamics.scale - smoothScale) * 0.16;
      const speedMul = prefersReducedMotion ? 0.18 : 1;
      time += dt * (dynamics.flowSpeed * 1.15) * speedMul;

      const cx = viewW * 0.5;
      const cy = fullBleed ? viewH * anchorYRef.current : viewH * 0.5;
      const orbDiameterRef = fullBleed
        ? Math.min(256, Math.max(168, Math.min(viewW * 0.56, viewH * 0.31)))
        : size * 0.57;
      const refR = orbDiameterRef * 0.5;
      const baseR = refR * smoothScale;

      const meta = getAccentThemeMeta(curAccent);
      const p: [number, number, number] = meta.orbPrimaryRgb;
      const s: [number, number, number] = meta.orbSecondaryRgb;
      const violetWave: [number, number, number] = [178, 102, 255];

      const nextCacheKey = `${viewW}x${viewH}|${isDark ? 'd' : 'l'}|${curAccent}`;
      if (nextCacheKey !== bgCacheKey) {
        rebuildAmbientCache(viewW, viewH, cx, cy, refR, isDark, p, s);
        bgCacheKey = nextCacheKey;
      }

      ctx.clearRect(0, 0, viewW, viewH);

      // 1. Stamp pre-rendered organic atmospheric field (zero gradient compute per frame)
      if (bgCanvas.width > 0 && bgCanvas.height > 0) {
        ctx.globalAlpha = 0.88 + Math.min(0.24, smoothLevel * 0.35);
        ctx.drawImage(bgCanvas, 0, 0, viewW, viewH);
        ctx.globalAlpha = 1;
      }

      const activeEnergy =
        curState === 'listening'
          ? 0.56 + smoothLevel * 1.42
          : curState === 'speaking'
          ? 0.66 + smoothLevel * 1.52
          : curState === 'thinking'
          ? 0.48 + Math.sin(time * 2.2) * 0.14
          : 0.24 + smoothLevel * 0.55;

      // 1b. Horizon acoustic silk threads behind the orb
      if (fullBleed) {
        const horizonSpan = Math.min(viewW * 0.96, Math.max(baseR * 4.4, viewW * 0.84));
        ctx.save();
        ctx.globalCompositeOperation = isDark ? 'screen' : 'source-over';
        drawSilkWaveRibbon(
          cx,
          cy,
          horizonSpan,
          baseR * 0.18 * activeEnergy,
          2.2,
          time * 1.05,
          0,
          baseR * (0.09 + smoothLevel * 0.045),
          p,
          isDark ? 0.36 : 0.28,
          p,
          isDark ? 0.14 : 0.1,
          violetWave,
          isDark ? 0.1 : 0.06,
          2.1
        );
        drawSilkWaveRibbon(
          cx,
          cy,
          horizonSpan * 0.88,
          baseR * 0.14 * activeEnergy,
          2.9,
          -time * 0.9 + 1.2,
          baseR * 0.03,
          baseR * (0.065 + smoothLevel * 0.035),
          violetWave,
          isDark ? 0.3 : 0.2,
          violetWave,
          isDark ? 0.11 : 0.07,
          s,
          isDark ? 0.08 : 0.05,
          2.2
        );
        ctx.restore();
      }

      // 2. Translucent Hollow Glass Sphere Interior
      ctx.beginPath();
      ctx.arc(cx, cy, baseR, 0, Math.PI * 2);

      const sphereGrad = ctx.createRadialGradient(cx, cy, baseR * 0.1, cx, cy, baseR);
      if (isDark) {
        sphereGrad.addColorStop(0, 'rgba(3, 9, 18, 0.88)');
        sphereGrad.addColorStop(0.62, 'rgba(6, 16, 36, 0.72)');
        sphereGrad.addColorStop(0.86, rgba(p, 0.32 + smoothLevel * 0.12));
        sphereGrad.addColorStop(1, rgba(p, 0.64));
      } else {
        sphereGrad.addColorStop(0, 'rgba(11, 20, 44, 0.90)');
        sphereGrad.addColorStop(0.64, 'rgba(14, 29, 58, 0.84)');
        sphereGrad.addColorStop(0.88, rgba(p, 0.44 + smoothLevel * 0.12));
        sphereGrad.addColorStop(1, rgba(s, 0.7));
      }
      ctx.fillStyle = sphereGrad;
      ctx.fill();

      // 3. Zero-Blur Luminous Outer Ring (layered halo stroke + crisp bright rim)
      ctx.beginPath();
      ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(p, 0.22 + smoothLevel * 0.16);
      ctx.lineWidth = 10 + smoothLevel * 6;
      ctx.stroke();

      ctx.strokeStyle = rgba(p, isDark ? 0.9 : 0.86);
      ctx.lineWidth = 2.4 + smoothLevel * 1.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, baseR - 1.2, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(235, 252, 255, 0.72)';
      ctx.lineWidth = 1.0;
      ctx.stroke();

      // 4. Primary Core 3D Silk Soundwave Ribbons
      const waveWidth = fullBleed
        ? Math.min(viewW * 0.9, baseR * 3.05)
        : Math.min(viewW * 0.92, baseR * 2.25);
      const baseAmp = baseR * 0.21 * activeEnergy;

      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      drawSilkWaveRibbon(
        cx,
        cy,
        waveWidth,
        baseAmp * 1.04,
        2.6,
        time * 1.65,
        -baseR * 0.03,
        baseR * (0.14 + smoothLevel * 0.075),
        p,
        0.78,
        p,
        0.34,
        s,
        0.12
      );

      drawSilkWaveRibbon(
        cx,
        cy,
        waveWidth * 0.94,
        baseAmp * 0.88,
        3.2,
        -time * 1.35 + 1.4,
        baseR * 0.035,
        baseR * (0.11 + smoothLevel * 0.065),
        violetWave,
        0.74,
        violetWave,
        0.32,
        p,
        0.1
      );

      drawSilkWaveRibbon(
        cx,
        cy,
        waveWidth * 0.88,
        baseAmp * 0.72,
        4.1,
        time * 2.1 + 2.6,
        0,
        baseR * (0.064 + smoothLevel * 0.048),
        [225, 250, 255],
        0.92,
        p,
        0.42,
        violetWave,
        0.16
      );

      if (curState !== 'idle' || smoothLevel > 0.05) {
        drawSilkWaveRibbon(
          cx,
          cy,
          waveWidth * 0.84,
          baseAmp * 1.2,
          3.6,
          -time * 2.4 + 0.7,
          -baseR * 0.015,
          baseR * 0.03,
          s,
          0.86,
          s,
          0.22,
          [255, 255, 255],
          0.06
        );
      }

      ctx.restore();

      // 5. Expanding acoustic pulse ring
      if ((curState === 'listening' || curState === 'speaking') && !prefersReducedMotion) {
        const pulseCycle = (time * 0.46) % 1;
        const maxExpansion = fullBleed ? 0.52 : 0.24;
        const pulseR = baseR * (1.02 + pulseCycle * (maxExpansion + smoothLevel * 0.16));
        const pulseAlpha = (1 - pulseCycle) * (0.32 + smoothLevel * 0.28);
        ctx.beginPath();
        ctx.arc(cx, cy, pulseR, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(p, Math.max(0, Math.min(0.55, pulseAlpha)));
        ctx.lineWidth = 1.35;
        ctx.stroke();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      if (fullBleed) {
        window.removeEventListener('resize', onWinResize);
      }
    };
  }, [size, fullBleed]);

  if (fullBleed) {
    return (
      <div
        ref={containerRef}
        className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden select-none transform-gpu"
        aria-hidden="true"
      >
        <canvas
          ref={canvasRef}
          className="block h-full w-full select-none pointer-events-none transform-gpu will-change-transform"
        />
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      style={{ width: size, height: size }}
      aria-label="NOVA 2.1 Pro Live Voice Orb"
      className="block select-none pointer-events-none transform-gpu will-change-transform"
    />
  );
};
