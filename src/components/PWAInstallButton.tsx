import React, { useState } from 'react';
import { Download, CheckCircle2, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  compact?: boolean;
}

/**
 * Native Phone / Desktop PWA Install control for the Three-Line Menu Drawer and Settings.
 * Uses Android Chrome's native `beforeinstallprompt` when available, or expands
 * clear 1-step Add-to-Home-Screen instructions on mobile browsers so users can
 * always install the app on their phone directly from the menu.
 */
export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showHint, setShowHint] = useState(false);

  if (isInstalled) {
    if (compact) return null;
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span>Installed as a standalone mobile app</span>
      </div>
    );
  }

  const handleClick = async () => {
    if (isInstallable) {
      await promptInstall();
    } else {
      setShowHint((prev) => !prev);
    }
  };

  if (compact) {
    return (
      <div className="space-y-1.5">
        <button
          type="button"
          onClick={() => void handleClick()}
          data-testid="pwa-install-btn-compact"
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/12 px-3 py-2 text-xs font-semibold text-cyan-800 dark:text-cyan-200 hover:bg-cyan-500/20 transition-colors cursor-pointer"
        >
          <Smartphone className="h-3.5 w-3.5 shrink-0" />
          <span>{isInstallable ? 'Install on Phone (App)' : 'Install on Phone'}</span>
          <Download className="h-3.5 w-3.5 shrink-0 opacity-80" />
        </button>

        {showHint && !isInstallable && (
          <p className="rounded-xl border border-cyan-500/25 bg-cyan-500/[0.06] px-2.5 py-2 text-[11px] leading-relaxed text-[#334155] dark:text-cyan-100/80">
            {isIOS
              ? 'Safari mein neeche Share button tap karein aur "Add to Home Screen" select karein.'
              : 'Phone Chrome mein upar 3 dots (⋮) tap karke "Install app" ya "Add to Home screen" chunein.'}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-cyan-300/40 dark:border-cyan-800/50 bg-cyan-50/60 dark:bg-[#07121E] p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border border-cyan-400/30">
            <Smartphone className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-[#18181B] dark:text-white">
              Install Mobile App (PWA)
            </div>
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
              Full-screen phone app with Stonic HUD &amp; waving launcher icon
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleClick()}
          data-testid="pwa-install-btn"
          className="nova-accent-bg inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          <span>{isInstallable ? 'Install' : 'How to Install'}</span>
        </button>
      </div>

      {showHint && !isInstallable && (
        <p className="text-[11px] text-[#52525B] dark:text-cyan-200/80 leading-relaxed pt-1 border-t border-cyan-200/60 dark:border-cyan-900/50">
          {isIOS
            ? 'In Safari, tap the Share button at the bottom and choose "Add to Home Screen".'
            : 'In Android Chrome, tap the three-dot menu (⋮) in the top right and select "Install app" or "Add to Home screen".'}
        </p>
      )}
    </div>
  );
};
