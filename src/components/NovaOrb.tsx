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
}

function rgba(rgb: [number, number, number], alpha: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

/**
 * NOVA 2.0 Live Voice Mode Luminous Ring & Flowing 3D Silk Soundwave Orb.
 * Renders a glowing translucent glass circle orb with layered multi-spectral
 * horizontal silk sine-wave ribbons reacting live to microphone & speech levels.
 */
export const NovaOrb: React.FC<NovaOrbProps> = ({
  state,
  getAudioLevel,
  theme = 'dark',
  accentColor = 'teal',
  size = 310,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<NovaOrbState>(state);
  stateRef.current = state;
  const themeRef = useRef<'light' | 'dark'>(theme);
  themeRef.current = theme;
  const accentRef = useRef<AccentColor>(accentColor);
  accentRef.current = accentColor;
  const getAudioLevelRef = useRef(getAudioLevel);
  getAudioLevelRef.current = getAudioLevel;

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

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const drawSilkWaveRibbon = (
      cx: number,
      cy: number,
      widthSpan: number,
      amp: number,
      freq: number,
      phase: number,
      verticalShift: number,
      ribbonThickness: number,
      strokeColor: string,
      fillTop: string,
      fillBottom: string,
      glowColor: string
    ) => {
      const steps = 96;
      const startX = cx - widthSpan * 0.5;

      const upperPoints: Array<{ x: number; y: number }> = [];
      const lowerPoints: Array<{ x: number; y: number }> = [];

      for (let i = 0; i <= steps; i++) {
        const t = i / steps; // 0..1 across orb width
        const x = startX + t * widthSpan;
        // Smooth bell envelope so waves taper gracefully toward the outer edges
        const env = Math.pow(Math.sin(t * Math.PI), 1.35);
        const primaryWave =
          Math.sin(t * Math.PI * freq + phase) * amp * env +
          Math.sin(t * Math.PI * (freq * 1.65) - phase * 1.25) * (amp * 0.36) * env;
        const secondaryThickness =
          ribbonThickness * (0.45 + 0.55 * Math.cos(t * Math.PI * (freq * 0.85) + phase * 0.6)) * env;

        const centerY = cy + verticalShift + primaryWave;
        upperPoints.push({ x, y: centerY - secondaryThickness });
        lowerPoints.push({ x, y: centerY + secondaryThickness });
      }

      // Translucent silk ribbon body fill
      ctx.save();
      const grad = ctx.createLinearGradient(cx, cy - amp - ribbonThickness, cx, cy + amp + ribbonThickness);
      grad.addColorStop(0, fillTop);
      grad.addColorStop(0.5, fillBottom);
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = grad;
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

      // Luminous silk crest highlight line
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 1.35;
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      upperPoints.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();

      // Subtle lower translucent silk edge
      ctx.shadowBlur = 6;
      ctx.lineWidth = 0.85;
      ctx.globalAlpha = 0.65;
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

      const cx = size / 2;
      const cy = size / 2;
      const baseR = size * 0.345 * smoothScale;

      const meta = getAccentThemeMeta(curAccent);
      // Primary luminous cyan-accent glow blended with user's active theme palette
      const p: [number, number, number] = meta.orbPrimaryRgb;
      const s: [number, number, number] = meta.orbSecondaryRgb;
      const violetWave: [number, number, number] = [178, 102, 255];

      ctx.clearRect(0, 0, size, size);

      // 1. Wide outer luminous aura behind the glowing circle
      const auraR = baseR * (1.52 + smoothLevel * 0.18);
      const auraGrad = ctx.createRadialGradient(cx, cy, baseR * 0.65, cx, cy, auraR);
      auraGrad.addColorStop(0, rgba(p, isDark ? 0.32 + smoothLevel * 0.16 : 0.22 + smoothLevel * 0.12));
      auraGrad.addColorStop(0.58, rgba(s, isDark ? 0.14 : 0.09));
      auraGrad.addColorStop(1, rgba(p, 0));
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
      ctx.fill();

      // 2. Translucent Hollow Glass Sphere Interior (dark luminous depth matching reference)
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
      ctx.closePath();

      const sphereGrad = ctx.createRadialGradient(cx, cy, baseR * 0.08, cx, cy, baseR);
      if (isDark) {
        sphereGrad.addColorStop(0, 'rgba(6, 12, 30, 0.90)');
        sphereGrad.addColorStop(0.62, 'rgba(7, 17, 42, 0.78)');
        sphereGrad.addColorStop(0.86, rgba(p, 0.32));
        sphereGrad.addColorStop(1, rgba(p, 0.62));
      } else {
        sphereGrad.addColorStop(0, 'rgba(11, 20, 44, 0.92)');
        sphereGrad.addColorStop(0.64, 'rgba(14, 29, 58, 0.86)');
        sphereGrad.addColorStop(0.88, rgba(p, 0.45));
        sphereGrad.addColorStop(1, rgba(s, 0.72));
      }
      ctx.fillStyle = sphereGrad;
      ctx.fill();

      // Subtle inner specular ring bloom along top & bottom edges
      const innerBloom = ctx.createRadialGradient(cx, cy, baseR * 0.76, cx, cy, baseR);
      innerBloom.addColorStop(0, 'rgba(255, 255, 255, 0)');
      innerBloom.addColorStop(0.75, rgba(p, 0.24 + smoothLevel * 0.16));
      innerBloom.addColorStop(1, rgba(p, 0.75));
      ctx.fillStyle = innerBloom;
      ctx.fill();
      ctx.restore();

      // 3. Crisp Glowing Outer Luminous Ring (iconic cyan/accent ring perimeter)
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(p, isDark ? 0.92 : 0.88);
      ctx.lineWidth = 2.6 + smoothLevel * 1.4;
      ctx.shadowColor = rgba(p, 0.95);
      ctx.shadowBlur = 20 + smoothLevel * 14;
      ctx.stroke();

      // Fine bright white-cyan inner rim highlight
      ctx.beginPath();
      ctx.arc(cx, cy, baseR - 1.2, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(235, 252, 255, 0.76)';
      ctx.lineWidth = 1.05;
      ctx.shadowBlur = 8;
      ctx.stroke();
      ctx.restore();

      // 4. Flowing Multi-Layered 3D Silk Soundwave Ribbons across the Orb (slightly extending past rim!)
      const activeEnergy =
        curState === 'listening'
          ? 0.55 + smoothLevel * 1.45
          : curState === 'speaking'
          ? 0.65 + smoothLevel * 1.55
          : curState === 'thinking'
          ? 0.48 + Math.sin(time * 2.2) * 0.14
          : 0.24 + smoothLevel * 0.6;

      const waveWidth = baseR * 2.34;
      const baseAmp = baseR * 0.21 * activeEnergy;

      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      // Ribbon 1 — Back translucent cyan silk veil
      drawSilkWaveRibbon(
        cx,
        cy,
        waveWidth,
        baseAmp * 1.05,
        2.6,
        time * 1.65,
        -baseR * 0.03,
        baseR * (0.14 + smoothLevel * 0.08),
        rgba(p, 0.78),
        rgba(p, 0.36),
        rgba(s, 0.12),
        rgba(p, 0.85)
      );

      // Ribbon 2 — Mid iridescent violet/magenta silk wave (gives the signature dual-tone depth)
      drawSilkWaveRibbon(
        cx,
        cy,
        waveWidth * 0.96,
        baseAmp * 0.88,
        3.2,
        -time * 1.35 + 1.4,
        baseR * 0.04,
        baseR * (0.11 + smoothLevel * 0.07),
        rgba(violetWave, 0.74),
        rgba(violetWave, 0.34),
        rgba(p, 0.10),
        rgba(violetWave, 0.8)
      );

      // Ribbon 3 — Front bright luminous cyan-white silk ribbon crest
      drawSilkWaveRibbon(
        cx,
        cy,
        waveWidth * 0.92,
        baseAmp * 0.72,
        4.1,
        time * 2.1 + 2.6,
        0,
        baseR * (0.065 + smoothLevel * 0.05),
        'rgba(225, 250, 255, 0.92)',
        rgba(p, 0.45),
        rgba(violetWave, 0.16),
        rgba(p, 0.95)
      );

      // Ribbon 4 — Fine harmonic shimmer filament when actively listening or speaking
      if (curState !== 'idle' || smoothLevel > 0.05) {
        drawSilkWaveRibbon(
          cx,
          cy,
          waveWidth * 0.88,
          baseAmp * 1.22,
          3.6,
          -time * 2.4 + 0.7,
          -baseR * 0.015,
          baseR * 0.032,
          rgba(s, 0.88),
          rgba(s, 0.24),
          'rgba(255,255,255,0.06)',
          rgba(s, 0.9)
        );
      }

      ctx.restore();

      // 5. Soft expanding acoustic pulse ring while listening/speaking
      if ((curState === 'listening' || curState === 'speaking') && !prefersReducedMotion) {
        const pulseCycle = (time * 0.48) % 1;
        const pulseR = baseR * (1.02 + pulseCycle * (0.22 + smoothLevel * 0.18));
        const pulseAlpha = (1 - pulseCycle) * (0.34 + smoothLevel * 0.32);
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, pulseR, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(p, Math.max(0, Math.min(0.6, pulseAlpha)));
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [size]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      style={{ width: size, height: size }}
      aria-label="NOVA 2.0 Live Voice Orb"
      className="block select-none pointer-events-none"
    />
  );
};
