import React, { useEffect, useRef } from 'react';
import {
  CharacterAnimationState,
  CharacterEmotion,
  CharacterId,
  getCharacterEmotionConfig,
  LipSyncFrame,
  SILENT_LIP_SYNC,
} from '../../types/character.ts';
import { getCharacterPortraitUrl } from './characterAssets.ts';

interface LivingCharacterFallback2DProps {
  characterId: CharacterId;
  animationState: CharacterAnimationState;
  emotion?: CharacterEmotion;
  theme?: 'light' | 'dark';
  getAudioLevel?: () => number;
  getLipSyncFrame?: () => LipSyncFrame;
  className?: string;
}

/**
 * High-detail 2D Canvas Fallback rendering the exact same ultra-detailed Female & Male
 * ethereal mist portraits with natural breathing, subtle sway, emotion glow, vocal light pulse,
 * and floating cosmic stardust when WebGL is unavailable.
 */
export const LivingCharacterFallback2D: React.FC<LivingCharacterFallback2DProps> = ({
  characterId,
  animationState,
  emotion = 'calm',
  theme = 'dark',
  getAudioLevel,
  getLipSyncFrame,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef({ characterId, animationState, emotion, theme, getAudioLevel, getLipSyncFrame });
  stateRef.current = { characterId, animationState, emotion, theme, getAudioLevel, getLipSyncFrame };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const images: Partial<Record<CharacterId, HTMLImageElement>> = {};
    (['jarvis-female', 'jarvis-male'] as const).forEach((cid) => {
      const img = new Image();
      img.src = getCharacterPortraitUrl(cid);
      images[cid] = img;
    });

    let rafId = 0;
    const startTime = performance.now();

    const stardust = Array.from({ length: 48 }, (_, i) => ({
      angle: (i / 48) * Math.PI * 2,
      radius: 0.25 + (i % 8) * 0.045,
      speed: 0.14 + (i % 5) * 0.05,
      size: 0.8 + (i % 3) * 0.75,
      phase: i * 0.83,
    }));

    const render = (now: number) => {
      if (document.hidden) {
        rafId = requestAnimationFrame(render);
        return;
      }

      const t = (now - startTime) / 1000;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(160, Math.round(rect.width));
      const h = Math.max(160, Math.round(rect.height));

      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      const {
        characterId: charId,
        animationState: animState,
        emotion: liveEmotion,
        getAudioLevel: getLvl,
        getLipSyncFrame: getLip,
      } = stateRef.current;

      const emo = getCharacterEmotionConfig(charId, liveEmotion);
      const audioLevel = getLvl ? getLvl() : 0;
      const lip = getLip ? getLip() : SILENT_LIP_SYNC;
      const cx = w / 2;
      const cy = h / 2;
      const drawSize = Math.min(w, h) * 0.96;

      // Soft emotion aura glow
      const haloGrad = ctx.createRadialGradient(cx, cy, drawSize * 0.08, cx, cy, drawSize * 0.56);
      haloGrad.addColorStop(0, `${emo.primaryHex}38`);
      haloGrad.addColorStop(0.55, `${emo.secondaryHex}14`);
      haloGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, drawSize * 0.56, 0, Math.PI * 2);
      ctx.fill();

      // Portrait with natural breathing & subtle tilt
      const img = images[charId];
      if (img && img.complete && img.naturalWidth > 0) {
        const breath = 1.0 + Math.sin(t * 1.45 * emo.motionEnergy) * 0.014;
        const swayY = Math.sin(t * 1.05) * 4.5;
        const tilt = emo.headTilt * 0.32 + Math.sin(t * 0.7) * 0.014;

        ctx.save();
        ctx.translate(cx, cy + swayY);
        ctx.rotate(tilt);
        ctx.scale(breath, breath);
        ctx.drawImage(img, -drawSize / 2, -drawSize / 2, drawSize, drawSize);

        // Real-time audio-synced lip-sync over portrait mouth while speaking
        if (animState === 'SPEAKING') {
          const openAmt = Math.min(1, Math.max(0.06, lip.jawOpen * 0.85 + lip.level * 0.45));
          const mouthY = (charId === 'jarvis-male' ? -0.066 : -0.078) * drawSize;
          const mouthW =
            drawSize * (charId === 'jarvis-male' ? 0.036 : 0.032) * (0.88 + lip.mouthWide * 0.28 - lip.mouthRound * 0.16);
          const mouthH = drawSize * (0.004 + openAmt * 0.017);

          // Soft dark mouth aperture
          ctx.save();
          ctx.fillStyle = 'rgba(4, 8, 16, 0.72)';
          ctx.beginPath();
          ctx.ellipse(0, mouthY + openAmt * drawSize * 0.003, mouthW, mouthH, 0, 0, Math.PI * 2);
          ctx.fill();

          // Luminous upper & lower lip shimmer contour
          ctx.strokeStyle = `${emo.sparkHex}${Math.round(Math.min(0.65, 0.25 + openAmt * 0.45) * 255)
            .toString(16)
            .padStart(2, '0')}`;
          ctx.lineWidth = Math.max(1.2, drawSize * 0.004);
          ctx.beginPath();
          ctx.ellipse(0, mouthY + openAmt * drawSize * 0.003, mouthW * 1.05, mouthH * 1.08, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Soft audio-reactive vocal glow over throat/chest when speaking
        if (animState === 'SPEAKING' || animState === 'LISTENING') {
          const energy = Math.max(audioLevel, lip.level);
          const vGrad = ctx.createRadialGradient(0, -drawSize * 0.06, 2, 0, -drawSize * 0.06, drawSize * 0.24);
          vGrad.addColorStop(0, `${emo.sparkHex}${Math.round(Math.min(0.45, energy * 0.55) * 255).toString(16).padStart(2, '0')}`);
          vGrad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = vGrad;
          ctx.beginPath();
          ctx.arc(0, -drawSize * 0.06, drawSize * 0.24, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Drifting cosmic stardust
      for (const p of stardust) {
        const a = p.angle + t * p.speed * emo.flowSpeed;
        const rad = p.radius * Math.min(w, h) * (1 + audioLevel * 0.1);
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad * 0.85 + Math.sin(t * 1.2 + p.phase) * 3.5;
        ctx.fillStyle = p.phase % 2 > 1 ? emo.sparkHex : emo.primaryHex;
        ctx.globalAlpha = 0.2 + 0.45 * (0.5 + 0.5 * Math.sin(t * 1.8 + p.phase));
        ctx.beginPath();
        ctx.arc(px, py, p.size, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      data-testid="living-character-fallback-2d"
      data-emotion={emotion}
      className={`h-full w-full block ${className}`}
      style={{
        ...(theme === 'light'
          ? {
              filter: 'invert(1) hue-rotate(185deg) saturate(1.35) contrast(1.06)',
              mixBlendMode: 'multiply' as const,
            }
          : {
              mixBlendMode: 'screen' as const,
            }),
        WebkitMaskImage:
          'radial-gradient(ellipse 50% 50% at 50% 49%, rgba(0,0,0,1) 54%, rgba(0,0,0,0.68) 74%, rgba(0,0,0,0) 97%)',
        maskImage:
          'radial-gradient(ellipse 50% 50% at 50% 49%, rgba(0,0,0,1) 54%, rgba(0,0,0,0.68) 74%, rgba(0,0,0,0) 97%)',
      }}
      aria-label={`${characterId === 'jarvis-male' ? 'Jarvis' : 'NOVA'} ethereal animated companion`}
    />
  );
};
