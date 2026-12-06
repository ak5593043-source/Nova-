import React from 'react';
import {
  Brain,
  Mic,
  Globe,
  Image as ImageIcon,
  Sparkles,
  Check,
  Database,
} from 'lucide-react';
import type {
  CharacterAnimationState,
  CharacterEmotion,
  CharacterId,
  LipSyncFrame,
} from '../types/character.ts';
import { triggerHaptic, HAPTIC_PATTERNS } from '../utils/haptics.ts';

interface EmptyStateProps {
  emotionalMode?: boolean;
  userFirstName?: string | null;
  characterId?: CharacterId;
  animationState?: CharacterAnimationState;
  emotion?: CharacterEmotion;
  selectedEmotion?: CharacterEmotion;
  getAudioLevel?: () => number;
  getLipSyncFrame?: () => LipSyncFrame;
  theme?: 'light' | 'dark';
  isWebSearchActive?: boolean;
  isThinkingMode?: boolean;
  isImageGenActive?: boolean;
  onToggleWebSearch?: () => void;
  onToggleThinkingMode?: () => void;
  onToggleImageGen?: () => void;
  onSwitchCharacter?: (next: CharacterId) => void;
  onSelectEmotion?: (nextEmotion: CharacterEmotion) => void;
  onStartVoiceTalk?: () => void;
  onOpenMemory?: () => void;
  onQuickPrompt?: (prompt: string) => void;
}

const STARTER_PROMPTS = [
  'Explain quantum computing in simple Hindi + English',
  'Write a clean React component with Tailwind CSS',
  'Help me plan a focused 7-day study schedule',
  'Create a cinematic futuristic wallpaper image',
];

/**
 * Clean, Character-Free NOVA 2.1 Pro Welcome Canvas:
 * - Zero on-screen character figures or clutter.
 * - Focused typography, subtle radial atmosphere, 1-tap Live Voice (Tara · ElevenLabs),
 *   capability toggles, and starter suggestions.
 */
export const EmptyState: React.FC<EmptyStateProps> = ({
  userFirstName,
  isWebSearchActive = false,
  isThinkingMode = false,
  isImageGenActive = false,
  onToggleWebSearch,
  onToggleThinkingMode,
  onToggleImageGen,
  onStartVoiceTalk,
  onOpenMemory,
  onQuickPrompt,
}) => {
  const greeting = userFirstName
    ? `Hi ${userFirstName}, what can I help with?`
    : 'What can I help you with today?';

  return (
    <div
      data-testid="nova-empty-state"
      className="relative flex flex-1 flex-col items-center justify-center px-4 sm:px-6 py-6 select-none"
    >
      <div className="w-full max-w-[680px] flex flex-col items-center text-center">
        {/* Minimal Brand Wordmark */}
        <div className="inline-flex items-center gap-2 text-[12px] font-semibold tracking-[0.22em] uppercase text-[#0284C7] dark:text-cyan-300/90 mb-3">
          <span className="h-2 w-2 rounded-full bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.85)]" />
          <span>NOVA 2.1 Pro</span>
        </div>

        <h1 className="text-[24px] sm:text-[32px] font-semibold tracking-tight text-[#18181B] dark:text-white leading-tight max-w-[540px]">
          {greeting}
        </h1>

        <p className="mt-2.5 text-[13.5px] sm:text-[14px] text-[#71717A] dark:text-slate-400 max-w-[460px] leading-relaxed">
          Switch between Fast, Balanced, Thinking, Emotional, and Pro modes anytime from the top bar — or start a live voice chat with Tara.
        </p>

        {/* Primary Action Bar (Voice + Core Capabilities) */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          {onStartVoiceTalk && (
            <button
              type="button"
              data-testid="home-start-voice-btn"
              onClick={() => {
                triggerHaptic(HAPTIC_PATTERNS.micStart);
                onStartVoiceTalk();
              }}
              className="nova-accent-bg inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold shadow-sm hover:opacity-95 active:scale-[0.98] transition-all cursor-pointer"
            >
              <Mic className="h-3.5 w-3.5" />
              <span>Voice Chat · Tara</span>
            </button>
          )}

          {onToggleWebSearch && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                onToggleWebSearch();
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium border transition-all cursor-pointer ${
                isWebSearchActive
                  ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                  : 'border-black/[0.08] dark:border-white/[0.1] bg-white/70 dark:bg-white/[0.04] text-[#3F3F46] dark:text-slate-200 hover:bg-black/[0.04] dark:hover:bg-white/[0.08]'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>Web Search</span>
              {isWebSearchActive && <Check className="h-3 w-3" />}
            </button>
          )}

          {onToggleThinkingMode && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                onToggleThinkingMode();
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium border transition-all cursor-pointer ${
                isThinkingMode
                  ? 'border-violet-500/40 bg-violet-500/12 text-violet-700 dark:text-violet-300'
                  : 'border-black/[0.08] dark:border-white/[0.1] bg-white/70 dark:bg-white/[0.04] text-[#3F3F46] dark:text-slate-200 hover:bg-black/[0.04] dark:hover:bg-white/[0.08]'
              }`}
            >
              <Brain className="h-3.5 w-3.5" />
              <span>Thinking</span>
              {isThinkingMode && <Check className="h-3 w-3" />}
            </button>
          )}

          {onToggleImageGen && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                onToggleImageGen();
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium border transition-all cursor-pointer ${
                isImageGenActive
                  ? 'border-fuchsia-500/40 bg-fuchsia-500/12 text-fuchsia-700 dark:text-fuchsia-300'
                  : 'border-black/[0.08] dark:border-white/[0.1] bg-white/70 dark:bg-white/[0.04] text-[#3F3F46] dark:text-slate-200 hover:bg-black/[0.04] dark:hover:bg-white/[0.08]'
              }`}
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span>Create Image</span>
              {isImageGenActive && <Check className="h-3 w-3" />}
            </button>
          )}

          {onOpenMemory && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                onOpenMemory();
              }}
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium border border-black/[0.08] dark:border-white/[0.1] bg-white/70 dark:bg-white/[0.04] text-[#3F3F46] dark:text-slate-200 hover:bg-black/[0.04] dark:hover:bg-white/[0.08] transition-all cursor-pointer"
            >
              <Database className="h-3.5 w-3.5" />
              <span>Memory</span>
            </button>
          )}
        </div>

        {/* Clean Starter Prompt Grid */}
        {onQuickPrompt && (
          <div className="mt-7 grid w-full grid-cols-1 sm:grid-cols-2 gap-2 text-left">
            {STARTER_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => {
                  triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                  onQuickPrompt(prompt);
                }}
                className="group flex items-start gap-2.5 rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-white/60 dark:bg-white/[0.03] hover:bg-white dark:hover:bg-white/[0.07] px-3.5 py-3 text-[12.5px] text-[#3F3F46] dark:text-slate-300 transition-all cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 mt-0.5 shrink-0 text-sky-500 dark:text-cyan-400 opacity-80 group-hover:opacity-100" />
                <span className="leading-snug">{prompt}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
