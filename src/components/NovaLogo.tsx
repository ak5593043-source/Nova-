import React from 'react';

interface NovaLogoProps {
  size?: number;
  variant?: 'emblem' | 'full';
  className?: string;
}

/**
 * Official Xenosh Brand Logo component backed by the crimson twisted-ribbon X artwork.
 * - 'emblem': crisp circular mark (twisted crimson-rose ribbon + bold white X)
 * - 'full': complete X + XENOSH + SINCE 2026 brand badge card
 */
export const NovaLogo: React.FC<NovaLogoProps> = ({
  size = 56,
  variant = 'emblem',
  className = '',
}) => {
  if (variant === 'full') {
    return (
      <div
        className={`relative overflow-hidden rounded-2xl bg-[#3E0A0B] shadow-md ${className}`}
        style={{ width: size, height: Math.round(size * 0.75) }}
      >
        <img
          src="/xenosh-logo-full.png"
          alt="Xenosh Logo"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover select-none pointer-events-none"
          draggable={false}
        />
      </div>
    );
  }

  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-full bg-[#3E0A0B] ring-1 ring-white/15 shadow-sm ${className}`}
      style={{ width: size, height: size }}
    >
      <img
        src="/nova-emblem.png"
        alt="Xenosh"
        referrerPolicy="no-referrer"
        className="h-full w-full object-cover scale-[1.04] select-none pointer-events-none"
        draggable={false}
      />
    </div>
  );
};
