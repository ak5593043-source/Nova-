import React, { useEffect, useState } from 'react';
import type { CharacterId } from '../../types/character.ts';

interface AnimatedMascotLogoProps {
  characterId?: CharacterId;
  size?: number;
  className?: string;
}

/**
 * Subtle living in-app AI mascot emblem.
 * Features gentle idle breathing and natural periodic eye blinking with neon-blue glow.
 * Intentionally does NOT perform an automatic hand-wave welcome animation on app open.
 */
export const AnimatedMascotLogo: React.FC<AnimatedMascotLogoProps> = ({
  characterId = 'jarvis-male',
  size = 28,
  className = '',
}) => {
  const [isBlinking, setIsBlinking] = useState(false);

  useEffect(() => {
    let blinkTimeout: ReturnType<typeof setTimeout> | null = null;
    let nextTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const scheduleBlink = () => {
      const waitMs = 2800 + Math.random() * 2800;
      nextTimer = setTimeout(() => {
        if (cancelled) return;
        setIsBlinking(true);
        blinkTimeout = setTimeout(() => {
          if (cancelled) return;
          setIsBlinking(false);
          scheduleBlink();
        }, 145);
      }, waitMs);
    };

    scheduleBlink();
    return () => {
      cancelled = true;
      if (blinkTimeout) clearTimeout(blinkTimeout);
      if (nextTimer) clearTimeout(nextTimer);
    };
  }, []);

  const isFemale = characterId === 'jarvis-female';
  const primaryGlow = isFemale ? '#38BDF8' : '#00B4FF';
  const secondaryGlow = isFemale ? '#818CF8' : '#38BDF8';
  const gradId = `mascot-glow-${characterId}-${size}`;

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center select-none ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="overflow-visible animate-[pulse_4.5s_ease-in-out_infinite]"
      >
        <defs>
          <radialGradient id={gradId} cx="50%" cy="46%" r="54%">
            <stop offset="0%" stopColor={primaryGlow} stopOpacity="0.34" />
            <stop offset="65%" stopColor={secondaryGlow} stopOpacity="0.1" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Subtle outer neon aura */}
        <circle cx="32" cy="32" r="30" fill={`url(#${gradId})`} />

        {/* Sleek obsidian AI head silhouette */}
        <rect
          x="12"
          y="13"
          width="40"
          height="36"
          rx={isFemale ? '18' : '14'}
          fill="#060A14"
          stroke={primaryGlow}
          strokeWidth="2.2"
        />

        {/* Subtle holographic crest / tiara accent */}
        {isFemale ? (
          <path
            d="M22 14.5C26 11.2 38 11.2 42 14.5"
            stroke={secondaryGlow}
            strokeWidth="2"
            strokeLinecap="round"
          />
        ) : (
          <path
            d="M27 12.5H37"
            stroke={primaryGlow}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        )}

        {/* Visor inner depth */}
        <rect
          x="17"
          y="22"
          width="30"
          height="16"
          rx="8"
          fill="#0B1426"
          stroke={secondaryGlow}
          strokeOpacity="0.35"
          strokeWidth="1"
        />

        {/* Living Blinking Neon Eyes */}
        <g
          style={{
            transformOrigin: '32px 30px',
            transform: isBlinking ? 'scaleY(0.14)' : 'scaleY(1)',
            transition: 'transform 95ms ease-in-out',
          }}
        >
          <ellipse cx="25.5" cy="30" rx="3.4" ry="4.1" fill={primaryGlow} />
          <ellipse cx="38.5" cy="30" rx="3.4" ry="4.1" fill={primaryGlow} />
          <circle cx="26.4" cy="28.6" r="1.15" fill="#E0F7FF" />
          <circle cx="39.4" cy="28.6" r="1.15" fill="#E0F7FF" />
        </g>

        {/* Calm minimal smile filament */}
        <path
          d="M27.5 42.5C29.8 44.3 34.2 44.3 36.5 42.5"
          stroke={primaryGlow}
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeOpacity="0.88"
        />
      </svg>
    </span>
  );
};
