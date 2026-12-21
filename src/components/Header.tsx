import React, { useState, useRef, useEffect } from 'react';
import {
  Menu,
  SquarePen,
  MessageCircleDashed,
  Zap,
  Sparkles,
  Brain,
  Heart,
  Crown,
  ChevronDown,
  Check,
} from 'lucide-react';
import { ReasoningMode } from '../types/chat.ts';
import type { CharacterId } from '../types/character.ts';
import { triggerHaptic, HAPTIC_PATTERNS } from '../utils/haptics.ts';

interface HeaderProps {
  onNewChat: () => void;
  onOpenSidebar: () => void;
  reasoningMode?: ReasoningMode;
  onChangeReasoningMode?: (mode: ReasoningMode) => void;
  activeCharacter?: CharacterId;
  onSwitchCharacter?: (next: CharacterId) => void;
  chatTitle?: string;
  isTemporaryChat?: boolean;
  onToggleTemporaryChat?: () => void;
}

export const NOVA_MODE_OPTIONS: Array<{
  id: ReasoningMode;
  label: string;
  shortLabel: string;
  description: string;
  icon: typeof Zap;
  accentClass: string;
  dotColor: string;
}> = [
  {
    id: 'fast',
    label: 'Fast',
    shortLabel: 'Fast',
    description: 'Instant low-latency direct replies',
    icon: Zap,
    accentClass: 'text-amber-600 dark:text-amber-300 bg-amber-500/15',
    dotColor: '#F59E0B',
  },
  {
    id: 'balanced',
    label: 'Balanced',
    shortLabel: 'Balanced',
    description: 'Smart everyday speed & clear depth',
    icon: Sparkles,
    accentClass: 'text-sky-600 dark:text-sky-300 bg-sky-500/15',
    dotColor: '#0EA5E9',
  },
  {
    id: 'thinking',
    label: 'Thinking',
    shortLabel: 'Thinking',
    description: 'Deep step-by-step reasoning, math & code',
    icon: Brain,
    accentClass: 'text-violet-600 dark:text-violet-300 bg-violet-500/15',
    dotColor: '#8B5CF6',
  },
  {
    id: 'emotional',
    label: 'Emotional',
    shortLabel: 'Emotional',
    description: 'Warm, heartfelt & empathetic companion',
    icon: Heart,
    accentClass: 'text-rose-600 dark:text-rose-300 bg-rose-500/15',
    dotColor: '#F43F5E',
  },
  {
    id: 'pro',
    label: 'Pro',
    shortLabel: 'Pro',
    description: 'Xenosh 2.1 Pro flagship intelligence & mastery',
    icon: Crown,
    accentClass: 'text-cyan-700 dark:text-cyan-300 bg-cyan-500/15',
    dotColor: '#06B6D4',
  },
];

/**
 * Clean Floating Three-Zone Header:
 * - Left: Menu drawer trigger (history, smart memory, account, settings).
 * - Center: "Xenosh 2.1 Pro" selector dropdown containing all 5 real working modes.
 * - Right: Temporary Chat toggle + New Chat trigger.
 */
const HeaderInner: React.FC<HeaderProps> = ({
  onNewChat,
  onOpenSidebar,
  reasoningMode = 'balanced',
  onChangeReasoningMode,
  isTemporaryChat = false,
  onToggleTemporaryChat,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const activeOption =
    NOVA_MODE_OPTIONS.find((opt) => opt.id === reasoningMode) || NOVA_MODE_OPTIONS[1];
  const ActiveIcon = activeOption.icon;

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  return (
    <div className="pointer-events-none absolute top-0 left-0 right-0 z-30 w-full">
      {/* Subtle Top Atmospheric Gradient */}
      <div
        aria-hidden="true"
        className="nova-top-aura pointer-events-none absolute inset-x-0 top-0 h-[76px] sm:h-[82px] transition-all duration-300"
      />

      <div className="relative mx-auto w-full max-w-[860px] px-3 sm:px-6 pt-[calc(max(env(safe-area-inset-top,0px),var(--nova-status-bar-top,0px))+8px)] sm:pt-[calc(max(env(safe-area-inset-top,0px),var(--nova-status-bar-top,0px))+10px)]">
        <header
          data-testid="floating-island-header"
          className="relative flex h-[44px] w-full items-center justify-between gap-2"
        >
          {/* Left: Menu Drawer Trigger */}
          <div className="flex items-center min-w-[42px] sm:w-[92px] shrink-0">
            <button
              type="button"
              data-testid="header-menu-btn"
              onClick={onOpenSidebar}
              aria-label="Open menu drawer"
              title="Menu"
              className="nova-header-glass nova-press pointer-events-auto flex h-[42px] w-[42px] sm:h-[40px] sm:w-[40px] items-center justify-center rounded-full text-[#18181B] dark:text-white/95 hover:scale-[1.03] cursor-pointer"
            >
              <Menu className="h-[19px] w-[19px]" strokeWidth={1.9} />
            </button>
          </div>

          {/* Center: Xenosh 2.1 Pro Model & 5-Mode Selector Dropdown */}
          <div ref={dropdownRef} className="relative pointer-events-auto flex justify-center min-w-0">
            <button
              type="button"
              data-testid="nova-model-selector-btn"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => {
                triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                setMenuOpen((prev) => !prev);
              }}
              className="nova-header-glass nova-press inline-flex h-[42px] sm:h-[40px] max-w-[calc(100vw-158px)] items-center gap-2 rounded-full pl-3.5 pr-3 sm:pl-4 sm:pr-3.5 text-[#18181B] dark:text-white hover:scale-[1.01] cursor-pointer"
            >
              <span className="text-[13px] sm:text-[14px] font-bold tracking-tight whitespace-nowrap truncate">
                Xenosh 2.1 Pro
              </span>

              <span aria-hidden="true" className="h-3.5 w-px bg-black/15 dark:bg-white/20 shrink-0" />

              <span
                data-testid="header-active-mode-badge"
                className="inline-flex items-center gap-1 text-[11px] sm:text-[11.5px] font-semibold text-[#3F3F46] dark:text-slate-200 whitespace-nowrap shrink-0"
              >
                <ActiveIcon
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: activeOption.dotColor }}
                />
                <span>{activeOption.shortLabel}</span>
              </span>

              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 text-[#71717A] dark:text-slate-400 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  menuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {menuOpen && (
              <div
                role="menu"
                data-testid="nova-mode-dropdown"
                className="nova-dropdown-in nova-glass-popover absolute left-1/2 top-[50px] z-50 w-[296px] max-w-[calc(100vw-24px)] rounded-[22px] p-2"
              >
                <div className="px-3 pt-1.5 pb-2 border-b border-black/[0.06] dark:border-white/[0.09]">
                  <div className="text-[12px] font-bold tracking-tight text-[#18181B] dark:text-white">
                    Xenosh 2.1 Pro
                  </div>
                  <div className="text-[10.5px] text-[#71717A] dark:text-slate-400">
                    Choose intelligence &amp; response mode
                  </div>
                </div>

                <div className="mt-1 space-y-0.5">
                  {NOVA_MODE_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const isSelected = reasoningMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isSelected}
                        data-testid={`header-reasoning-${opt.id}`}
                        onClick={() => {
                          triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                          onChangeReasoningMode?.(opt.id);
                          setMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left transition-all cursor-pointer ${
                          isSelected
                            ? 'nova-settings-tile-active'
                            : 'hover:bg-white/45 dark:hover:bg-white/[0.08] border border-transparent'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${opt.accentClass}`}
                          >
                            <Icon className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-semibold text-[#18181B] dark:text-white leading-tight">
                              {opt.label}
                            </div>
                            <div className="text-[10.5px] text-[#71717A] dark:text-slate-400 truncate mt-0.5">
                              {opt.description}
                            </div>
                          </div>
                        </div>

                        {isSelected && (
                          <Check
                            className="h-4 w-4 shrink-0"
                            style={{ color: opt.dotColor }}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right: Temporary Chat Toggle + New Chat Button */}
          <div className="flex items-center justify-end gap-1.5 shrink-0">
            {onToggleTemporaryChat && (
              <button
                type="button"
                data-testid="header-temp-chat-btn"
                onClick={() => {
                  triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                  onToggleTemporaryChat();
                }}
                aria-label={isTemporaryChat ? 'Exit temporary chat' : 'Start temporary chat'}
                aria-pressed={isTemporaryChat}
                title={isTemporaryChat ? 'Temporary Chat Active (Tap to exit)' : 'Temporary Chat'}
                className={`nova-header-glass nova-press pointer-events-auto flex h-[42px] w-[42px] sm:h-[40px] sm:w-[40px] items-center justify-center rounded-full hover:scale-[1.03] cursor-pointer ${
                  isTemporaryChat
                    ? 'nova-temp-chat-btn-active nova-accent-text'
                    : 'text-[#18181B] dark:text-white/95'
                }`}
              >
                <MessageCircleDashed className="h-[18px] w-[18px]" strokeWidth={2} />
              </button>
            )}
            <button
              type="button"
              onClick={onNewChat}
              aria-label={isTemporaryChat ? 'Reset temporary chat' : 'New conversation'}
              title={isTemporaryChat ? 'Clear Temporary Chat' : 'New Chat'}
              className="nova-header-glass nova-press pointer-events-auto flex h-[42px] w-[42px] sm:h-[40px] sm:w-[40px] items-center justify-center rounded-full text-[#18181B] dark:text-white/95 hover:scale-[1.03] cursor-pointer"
            >
              <SquarePen className="h-[17px] w-[17px]" strokeWidth={1.9} />
            </button>
          </div>
        </header>
      </div>
    </div>
  );
};

export const Header = React.memo(HeaderInner);
