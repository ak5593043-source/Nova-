import React, { useEffect, useRef, useState } from 'react';
import {
  Menu,
  MoreVertical,
  SquarePen,
  ChevronDown,
  Zap,
  Sparkles,
  Brain,
  Check,
} from 'lucide-react';
import { ReasoningMode } from '../types/chat.ts';
import { triggerHaptic, HAPTIC_PATTERNS } from '../utils/haptics.ts';

interface HeaderProps {
  onNewChat: () => void;
  onOpenSidebar: () => void;
  onOpenSettings: () => void;
  reasoningMode?: ReasoningMode;
  onChangeReasoningMode?: (mode: ReasoningMode) => void;
  chatTitle?: string;
}

const MODE_OPTIONS: Array<{
  id: ReasoningMode;
  label: string;
  description: string;
  icon: typeof Sparkles;
}> = [
  {
    id: 'balanced',
    label: 'Balanced',
    description: 'Smart adaptive speed & depth',
    icon: Sparkles,
  },
  {
    id: 'thinking',
    label: 'Thinking Mode',
    description: 'Deep step-by-step reasoning',
    icon: Brain,
  },
  {
    id: 'fast',
    label: 'Fast',
    description: 'Instant concise everyday replies',
    icon: Zap,
  },
];

/**
 * Luminous Transparent Glass Header with Top Aura & Interactive "NOVA 2.0" Mode Selector.
 * Lets users toggle Thinking Mode / Balanced / Fast directly from the top pill while
 * keeping circular translucent glass side controls (Sidebar left, New Chat + Settings right).
 */
export const Header: React.FC<HeaderProps> = ({
  onNewChat,
  onOpenSidebar,
  onOpenSettings,
  reasoningMode = 'balanced',
  onChangeReasoningMode,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  const isThinking = reasoningMode === 'thinking';

  return (
    <div className="pointer-events-none absolute top-0 left-0 right-0 z-30 w-full">
      {/* Subtle Minimal Top Gradient Whisper */}
      <div
        aria-hidden="true"
        className="nova-top-aura pointer-events-none absolute inset-x-0 top-0 h-[82px] sm:h-[88px] transition-all duration-300"
      />

      <div className="relative mx-auto w-full max-w-[660px] px-4 sm:px-6 pt-9 sm:pt-10">
        <header
          data-testid="floating-island-header"
          className="relative flex h-[48px] w-full items-center justify-between"
        >
          {/* Left: Circular Translucent Glass Sidebar Trigger */}
          <div className="flex items-center w-[92px]">
            <button
              type="button"
              onClick={onOpenSidebar}
              aria-label="Open chat history"
              title="Conversations"
              className="nova-header-glass backdrop-blur-xl pointer-events-auto flex h-[44px] w-[44px] items-center justify-center rounded-full text-[#18181B] dark:text-white/95 hover:scale-[1.03] active:scale-95 transition-all cursor-pointer lg:invisible lg:pointer-events-none"
            >
              <Menu className="h-[19px] w-[19px]" strokeWidth={1.9} />
            </button>
          </div>

          {/* Center: Glowing Frosted Glass "NOVA 2.0 ⌄" Mode Dropdown Pill */}
          <div className="pointer-events-auto relative" ref={dropdownRef}>
            <button
              type="button"
              data-testid="header-mode-pill"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              title="Switch NOVA 2.0 Pro intelligence mode"
              className="nova-header-glass backdrop-blur-xl flex h-[44px] items-center gap-2 rounded-full px-4 sm:px-5 text-[14.5px] font-semibold tracking-tight text-[#18181B] dark:text-white hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer select-none"
            >
              <span>NOVA 2.0 Pro</span>
              {isThinking && (
                <span
                  aria-label="Thinking Mode active"
                  className="inline-flex h-2 w-2 rounded-full bg-[var(--nova-accent)] shadow-[0_0_8px_var(--nova-accent)]"
                />
              )}
              <ChevronDown
                className={`h-4 w-4 text-[#52525B] dark:text-white/75 transition-transform duration-200 ${
                  menuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {menuOpen && (
              <div
                role="menu"
                data-testid="header-mode-menu"
                className="nova-glass-surface backdrop-blur-xl absolute left-1/2 top-[52px] z-50 w-64 -translate-x-1/2 rounded-2xl p-1.5 shadow-2xl space-y-0.5"
              >
                <div className="px-3 py-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#71717A] dark:text-[#9CA3AF]">
                  NOVA 2.0 Pro Mode
                </div>
                {MODE_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = reasoningMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      data-testid={`header-mode-option-${opt.id}`}
                      onClick={() => {
                        triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                        onChangeReasoningMode?.(opt.id);
                        setMenuOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer ${
                        active
                          ? 'nova-accent-soft border'
                          : 'border border-transparent text-[#18181B] dark:text-[#F4F4F5] hover:bg-black/[0.05] dark:hover:bg-white/[0.07]'
                      }`}
                    >
                      <Icon className="h-4 w-4 nova-accent-text shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-semibold leading-tight">{opt.label}</div>
                        <div className="text-[10.5px] text-[#71717A] dark:text-[#9CA3AF] truncate mt-0.5">
                          {opt.description}
                        </div>
                      </div>
                      {active && <Check className="h-4 w-4 nova-accent-text shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Circular Translucent Glass New Chat + Settings Buttons */}
          <div className="flex items-center justify-end gap-2 w-[92px]">
            <button
              type="button"
              onClick={onNewChat}
              aria-label="New conversation"
              title="New Chat"
              className="nova-header-glass backdrop-blur-xl pointer-events-auto flex h-[44px] w-[44px] items-center justify-center rounded-full text-[#18181B] dark:text-white/95 hover:scale-[1.03] active:scale-95 transition-all cursor-pointer"
            >
              <SquarePen className="h-[17px] w-[17px]" strokeWidth={1.9} />
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open settings"
              title="Settings"
              data-testid="header-settings-btn"
              className="nova-header-glass backdrop-blur-xl pointer-events-auto flex h-[44px] w-[44px] items-center justify-center rounded-full text-[#18181B] dark:text-white/95 hover:scale-[1.03] active:scale-95 transition-all cursor-pointer"
            >
              <MoreVertical className="h-[18px] w-[18px]" strokeWidth={1.9} />
            </button>
          </div>
        </header>
      </div>
    </div>
  );
};
