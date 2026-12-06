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
  /**
   * When true, renders edge-to-edge across the entire parent container (full viewport)
   * so the luminous aura and flowing acoustic silk waves fuse seamlessly into the real
   * interface with zero rectangular bounding-box clipping.
   */
  fullBleed?: boolean;
  /** Vertical center ratio (0..1) when fullBleed is enabled. Defaults to 0.39. */
  anchorYRatio?: number;
}

function rgba(rgb: [number, number, number], alpha: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.max(0, Math.min(1, alpha))})`;
}

/**
 * NOVA 2.1 Pro Live Voice Mode Luminous Ring & Flowing 3D Silk Soundwave Canvas.
 * Supports seamless full-bleed viewport integration so the orb's aura and acoustic
 * waves blend organically into the interface with zero square/rectangular edges.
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
    const ctx = canvas.getContext('2d');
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

    const syncCanvasDimensions = () => {
      if (fullBleed && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        viewW = Math.max(1, Math.round(rect.width || window.innerWidth));
        viewH = Math.max(1, Math.round(rect.height || window.innerHeight));
      } else {
        viewW = size;
        viewH = size;
      }
      // Keep DPR crisp while staying smooth on mobile WebViews
      const maxDpr = isMobile ? 1.5 : 2;
      const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      canvas.width = Math.round(viewW * dpr);
      canvas.height = Math.round(viewH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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
      glowColor: string,
      envelopePower = 1.65
    ) => {
      const steps = fullBleed ? 84 : 76;
      const startX = cx - widthSpan * 0.5;
      const endX = cx + widthSpan * 0.5;

      const upperPoints: Array<{ x: number; y: number }> = [];
      const lowerPoints: Array<{ x: number; y: number }> = [];

      for (let i = 0; i <= steps; i++) {
        const t = i / steps; // 0..1 across wave span
        const x = startX + t * widthSpan;
        // Smooth bell envelope so waves taper cleanly to zero well before edges
        const env = Math.pow(Math.sin(t * Math.PI), envelopePower);
        const primaryWave =
          Math.sin(t * Math.PI * freq + phase) * amp * env +
          Math.sin(t * Math.PI * (freq * 1.65) - phase * 1.25) * (amp * 0.34) * env;
        const secondaryThickness =
          ribbonThickness *
          (0.45 + 0.55 * Math.cos(t * Math.PI * (freq * 0.85) + phase * 0.6)) *
          env;

        const centerY = cy + verticalShift + primaryWave;
        upperPoints.push({ x, y: centerY - secondaryThickness });
        lowerPoints.push({ x, y: centerY + secondaryThickness });
      }

      // Horizontal edge-fading fill so wave ribbons dissolve effortlessly into the interface
      ctx.save();
      const fillGrad = ctx.createLinearGradient(startX, cy, endX, cy);
      fillGrad.addColorStop(0, rgba(fillTopRgb, 0));
      fillGrad.addColorStop(0.22, rgba(fillTopRgb, fillTopAlpha * 0.55));
      fillGrad.addColorStop(0.5, rgba(fillTopRgb, fillTopAlpha));
      fillGrad.addColorStop(0.78, rgba(fillBottomRgb, fillBottomAlpha * 0.7));
      fillGrad.addColorStop(1, rgba(fillBottomRgb, 0));

      ctx.fillStyle = fillGrad;
      ctx.beginPath();
      upperPoints.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      for (let i = lowerPoints.length - 1; i >= 0; i--) {
        ctx.lineTo(lowerPoints[i].x, lowerPoints[i].y);
      }
      ctx.closePath();
      ctx.fill();

      // Horizontal fade on luminous silk crest highlight line
      const strokeGrad = ctx.createLinearGradient(startX, cy, endX, cy);
      strokeGrad.addColorStop(0, rgba(strokeRgb, 0));
      strokeGrad.addColorStop(0.16, rgba(strokeRgb, strokeAlpha * 0.65));
      strokeGrad.addColorStop(0.5, rgba(strokeRgb, strokeAlpha));
      strokeGrad.addColorStop(0.84, rgba(strokeRgb, strokeAlpha * 0.65));
      strokeGrad.addColorStop(1, rgba(strokeRgb, 0));

      ctx.strokeStyle = strokeGrad;
      ctx.lineWidth = 1.35;
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = 9;
      ctx.beginPath();
      upperPoints.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();

      // Subtle lower translucent silk edge
      ctx.shadowBlur = 5;
      ctx.lineWidth = 0.85;
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      lowerPoints.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();
      ctx.restore();
    };

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTs) / 1000));
      lastTs = now;

      const curState = stateRef.current;
      const isDark = themeRef.current === 'dark';
      const curAccent = accentRef.current;
      const rawLevel = getAudioLevelRef.current ? getAudioLevelRef.current() : 0;
      const safeLevel = Number.isFinite(rawLevel) ? Math.max(0, Math.min(1, rawLevel)) : 0;
      smoothLevel += (safeLevel - smoothLevel) * 0.2;

      const dynamics = computeOrbDynamics(curState, smoothLevel);
      smoothScale += (dynamics.scale - smoothScale) * 0.14;
      const speedMul = prefersReducedMotion ? 0.18 : 1;
      time += dt * (dynamics.flowSpeed * 1.15) * speedMul;

      const cx = viewW * 0.5;
      const cy = fullBleed ? viewH * anchorYRef.current : viewH * 0.5;
      // Responsive orb radius sized harmoniously for both phones (375px) & desktops (1440px)
      const orbDiameterRef = fullBleed
        ? Math.min(256, Math.max(168, Math.min(viewW * 0.56, viewH * 0.31)))
        : size * 0.57;
      const baseR = orbDiameterRef * 0.5 * smoothScale;

      const meta = getAccentThemeMeta(curAccent);
      const p: [number, number, number] = meta.orbPrimaryRgb;
      const s: [number, number, number] = meta.orbSecondaryRgb;
      const violetWave: [number, number, number] = [178, 102, 255];

      ctx.clearRect(0, 0, viewW, viewH);

      // 1. Full-viewport organic atmospheric glow attached directly to the real interface
      if (fullBleed) {
        const wideFieldR = Math.max(baseR * 3.1, Math.min(viewW, viewH) * 0.72);
        const ambientField = ctx.createRadialGradient(cx, cy, baseR * 0.35, cx, cy, wideFieldR);
        ambientField.addColorStop(
          0,
          rgba(p, isDark ? 0.24 + smoothLevel * 0.14 : 0.16 + smoothLevel * 0.09)
        );
        ambientField.addColorStop(0.35, rgba(s, isDark ? 0.11 + smoothLevel * 0.06 : 0.07));
        ambientField.addColorStop(0.68, rgba(violetWave, isDark ? 0.04 : 0.025));
        ambientField.addColorStop(1, rgba(p, 0));
        ctx.fillStyle = ambientField;
        ctx.fillRect(0, 0, viewW, viewH);
      } else {
        // Non-fullBleed: strictly keep aura inside canvas bounds so zero square edge clipping occurs
        const auraR = Math.min(viewW * 0.48, baseR * (1.46 + smoothLevel * 0.1));
        const auraGrad = ctx.createRadialGradient(cx, cy, baseR * 0.6, cx, cy, auraR);
        auraGrad.addColorStop(
          0,
          rgba(p, isDark ? 0.28 + smoothLevel * 0.14 : 0.18 + smoothLevel * 0.1)
        );
        auraGrad.addColorStop(0.6, rgba(s, isDark ? 0.1 : 0.06));
        auraGrad.addColorStop(1, rgba(p, 0));
        ctx.fillStyle = auraGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
        ctx.fill();
      }

      const activeEnergy =
        curState === 'listening'
          ? 0.56 + smoothLevel * 1.42
          : curState === 'speaking'
          ? 0.66 + smoothLevel * 1.52
          : curState === 'thinking'
          ? 0.48 + Math.sin(time * 2.2) * 0.14
          : 0.24 + smoothLevel * 0.55;

      // 1b. Full-bleed horizon acoustic silk threads flowing seamlessly across the viewport behind the orb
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
          rgba(p, 0.45),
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
          rgba(violetWave, 0.38),
          2.2
        );
        ctx.restore();
      }

      // 2. Translucent Hollow Glass Sphere Interior (melts naturally into the dark/light interface)
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
      ctx.closePath();

      const sphereGrad = ctx.createRadialGradient(cx, cy, baseR * 0.08, cx, cy, baseR);
      if (isDark) {
        sphereGrad.addColorStop(0, 'rgba(3, 9, 18, 0.88)');
        sphereGrad.addColorStop(0.62, 'rgba(6, 16, 36, 0.72)');
        sphereGrad.addColorStop(0.86, rgba(p, 0.28));
        sphereGrad.addColorStop(1, rgba(p, 0.56));
      } else {
        sphereGrad.addColorStop(0, 'rgba(11, 20, 44, 0.90)');
        sphereGrad.addColorStop(0.64, 'rgba(14, 29, 58, 0.84)');
        sphereGrad.addColorStop(0.88, rgba(p, 0.42));
        sphereGrad.addColorStop(1, rgba(s, 0.68));
      }
      ctx.fillStyle = sphereGrad;
      ctx.fill();

      // Inner specular bloom along perimeter
      const innerBloom = ctx.createRadialGradient(cx, cy, baseR * 0.74, cx, cy, baseR);
      innerBloom.addColorStop(0, 'rgba(255, 255, 255, 0)');
      innerBloom.addColorStop(0.76, rgba(p, 0.22 + smoothLevel * 0.15));
      innerBloom.addColorStop(1, rgba(p, 0.72));
      ctx.fillStyle = innerBloom;
      ctx.fill();
      ctx.restore();

      // 3. Crisp Glowing Outer Luminous Ring
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(p, isDark ? 0.9 : 0.86);
      ctx.lineWidth = 2.4 + smoothLevel * 1.3;
      ctx.shadowColor = rgba(p, 0.9);
      ctx.shadowBlur = 18 + smoothLevel * 12;
      ctx.stroke();

      // Fine bright white-cyan inner rim highlight
      ctx.beginPath();
      ctx.arc(cx, cy, baseR - 1.2, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(235, 252, 255, 0.72)';
      ctx.lineWidth = 1.0;
      ctx.shadowBlur = 7;
      ctx.stroke();
      ctx.restore();

      // 4. Primary Core 3D Silk Soundwave Ribbons flowing through & beyond the orb ring
      const waveWidth = fullBleed
        ? Math.min(viewW * 0.9, baseR * 3.05)
        : Math.min(viewW * 0.92, baseR * 2.25);
      const baseAmp = baseR * 0.21 * activeEnergy;

      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      // Ribbon 1 — Back translucent cyan silk veil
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
        0.12,
        rgba(p, 0.85)
      );

      // Ribbon 2 — Mid iridescent violet silk wave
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
        0.1,
        rgba(violetWave, 0.8)
      );

      // Ribbon 3 — Front bright luminous cyan-white crest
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
        0.16,
        rgba(p, 0.95)
      );

      // Ribbon 4 — Fine harmonic shimmer filament when actively listening or speaking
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
          0.06,
          rgba(s, 0.88)
        );
      }

      ctx.restore();

      // 5. Soft expanding acoustic pulse ring while listening/speaking (never clipped!)
      if ((curState === 'listening' || curState === 'speaking') && !prefersReducedMotion) {
        const pulseCycle = (time * 0.46) % 1;
        const maxExpansion = fullBleed ? 0.52 : 0.24;
        const pulseR = baseR * (1.02 + pulseCycle * (maxExpansion + smoothLevel * 0.16));
        const pulseAlpha = (1 - pulseCycle) * (0.32 + smoothLevel * 0.28);
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, pulseR, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(p, Math.max(0, Math.min(0.55, pulseAlpha)));
        ctx.lineWidth = 1.35;
        ctx.stroke();
        ctx.restore();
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
        className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden select-none"
        aria-hidden="true"
      >
        <canvas
          ref={canvasRef}
          className="block h-full w-full select-none pointer-events-none"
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
      className="block select-none pointer-events-none"
    />
  );
};
