import React from 'react';
import { Menu, SquarePen } from 'lucide-react';
import { AppMode, ReasoningMode } from '../types/chat.ts';
import type { CharacterId } from '../types/character.ts';
import { triggerHaptic, HAPTIC_PATTERNS } from '../utils/haptics.ts';

interface HeaderProps {
  onNewChat: () => void;
  onOpenSidebar: () => void;
  appMode?: AppMode;
  onChangeAppMode?: (mode: AppMode) => void;
  reasoningMode?: ReasoningMode;
  onChangeReasoningMode?: (mode: ReasoningMode) => void;
  activeCharacter?: CharacterId;
  onSwitchCharacter?: (next: CharacterId) => void;
  chatTitle?: string;
}

/**
 * Clean Minimal Three-Zone Header:
 * - Left: Menu drawer trigger (history, character Male/Female, Offline AI, Settings).
 * - Center: 1-tap single-line Chat | Conversation mode switcher.
 * - Right: New Chat trigger.
 */
export const Header: React.FC<HeaderProps> = ({
  onNewChat,
  onOpenSidebar,
  appMode = 'chat',
  onChangeAppMode,
}) => {
  return (
    <div className="pointer-events-none absolute top-0 left-0 right-0 z-30 w-full">
      {/* Subtle Top Atmospheric Gradient */}
      <div
        aria-hidden="true"
        className="nova-top-aura pointer-events-none absolute inset-x-0 top-0 h-[66px] sm:h-[76px] transition-all duration-300"
      />

      <div className="relative mx-auto w-full max-w-[860px] px-3 sm:px-6 pt-[max(0.55rem,env(safe-area-inset-top))] sm:pt-5">
        <header
          data-testid="floating-island-header"
          className="relative flex h-[44px] w-full items-center justify-between gap-2"
        >
          {/* Left: Menu Drawer Trigger */}
          <div className="flex items-center w-[42px] shrink-0">
            <button
              type="button"
              data-testid="header-menu-btn"
              onClick={onOpenSidebar}
              aria-label="Open menu drawer"
              title="Menu"
              className="nova-header-glass backdrop-blur-xl pointer-events-auto flex h-[40px] w-[40px] items-center justify-center rounded-full text-[#18181B] dark:text-white/95 hover:scale-[1.03] active:scale-95 transition-all cursor-pointer"
            >
              <Menu className="h-[19px] w-[19px]" strokeWidth={1.9} />
            </button>
          </div>

          {/* Center: Clean 1-Tap Chat Mode / Conversation Mode Segmented Switcher */}
          <div
            role="tablist"
            aria-label="Workspace mode"
            data-testid="header-mode-switcher"
            className="nova-header-glass backdrop-blur-xl pointer-events-auto inline-flex h-[40px] items-center rounded-full p-1 gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={appMode === 'chat'}
              data-testid="mode-tab-chat"
              onClick={() => {
                triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                onChangeAppMode?.('chat');
              }}
              className={`h-[32px] rounded-full px-3.5 sm:px-4 text-[12.5px] sm:text-[13px] font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                appMode === 'chat'
                  ? 'nova-accent-bg shadow-xs'
                  : 'text-[#52525B] dark:text-white/70 hover:text-[#18181B] dark:hover:text-white'
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={appMode === 'conversation'}
              data-testid="mode-tab-conversation"
              onClick={() => {
                triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                onChangeAppMode?.('conversation');
              }}
              className={`h-[32px] rounded-full px-3.5 sm:px-4 text-[12.5px] sm:text-[13px] font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                appMode === 'conversation'
                  ? 'nova-accent-bg shadow-xs'
                  : 'text-[#52525B] dark:text-white/70 hover:text-[#18181B] dark:hover:text-white'
              }`}
            >
              Conversation
            </button>
          </div>

          {/* Right: New Chat Button */}
          <div className="flex items-center justify-end w-[42px] shrink-0">
            <button
              type="button"
              onClick={onNewChat}
              aria-label="New conversation"
              title="New Chat"
              className="nova-header-glass backdrop-blur-xl pointer-events-auto flex h-[40px] w-[40px] items-center justify-center rounded-full text-[#18181B] dark:text-white/95 hover:scale-[1.03] active:scale-95 transition-all cursor-pointer"
            >
              <SquarePen className="h-[17px] w-[17px]" strokeWidth={1.9} />
            </button>
          </div>
        </header>
      </div>
    </div>
  );
};
