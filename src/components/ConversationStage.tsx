import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Square, Volume2, Sparkles } from 'lucide-react';
import { LivingCharacterCanvas } from './character/LivingCharacterCanvas.tsx';
import {
  CharacterAnimationState,
  CharacterEmotion,
  CharacterId,
  CHARACTER_PROFILES,
  getCharacterEmotionConfig,
  LipSyncFrame,
} from '../types/character.ts';
import { triggerHaptic, HAPTIC_PATTERNS } from '../utils/haptics.ts';

interface ConversationStageProps {
  characterId: CharacterId;
  animationState: CharacterAnimationState;
  emotion: CharacterEmotion;
  theme: 'light' | 'dark';
  isListening: boolean;
  isMicMuted?: boolean;
  isStreaming: boolean;
  playbackState: 'idle' | 'loading' | 'playing' | 'paused';
  transcript: string;
  interimTranscript: string;
  lastUserText: string;
  lastAssistantText: string;
  speechError: string | null;
  getAudioLevel?: () => number;
  getLipSyncFrame?: () => LipSyncFrame;
  onSwitchCharacter: (next: CharacterId) => void;
  onToggleListening: () => void;
  onStopSpeaking: () => void;
  onStopStreaming: () => void;
  onClearSpeechError: () => void;
}

/**
 * Strip heavy markdown formatting symbols so spoken AI replies read cleanly as live typewriter text.
 */
function formatLiveReplyText(raw: string): string {
  return String(raw || '')
    .replace(/\[(FOLLOWUPS|ACTION|PDF)\s*:[\s\S]*$/i, '')
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[a-z]*\n?/gi, '').trim())
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

/**
 * Open-Canvas Live Conversation Mode Stage:
 * - Character (NOVA / Jarvis) is pinned cleanly at the TOP with zero rectangular box,
 *   seamlessly blended into the main app surface.
 * - Full AI reply writes out below like a live typewriter and automatically scrolls
 *   the page smoothly for replies of any length.
 * - ChatGPT-style automatic Mic ON/OFF dock at the bottom (zero text input bar).
 */
export const ConversationStage: React.FC<ConversationStageProps> = ({
  characterId,
  animationState,
  emotion,
  theme,
  isListening,
  isMicMuted = false,
  isStreaming,
  playbackState,
  transcript,
  interimTranscript,
  lastUserText,
  lastAssistantText,
  speechError,
  getAudioLevel,
  getLipSyncFrame,
  onSwitchCharacter,
  onToggleListening,
  onStopSpeaking,
  onStopStreaming,
  onClearSpeechError,
}) => {
  const isDark = theme === 'dark';
  const profile = CHARACTER_PROFILES[characterId];
  const emoCfg = getCharacterEmotionConfig(characterId, emotion);
  const replyScrollRef = useRef<HTMLDivElement>(null);
  const userScrolledUpRef = useRef<boolean>(false);

  const cleanReply = formatLiveReplyText(lastAssistantText);
  const liveUserSpeech = (interimTranscript || transcript || '').trim();
  const isSpeaking = playbackState === 'playing' || playbackState === 'loading';

  // Smooth full-reply typewriter state synced gently with NOVA's calm emotional speaking speed
  const [typedLen, setTypedLen] = useState<number>(cleanReply.length);
  const prevReplyRef = useRef<string>(cleanReply);
  const typedFloatRef = useRef<number>(cleanReply.length);

  // Detect brand-new reply vs streaming append
  useEffect(() => {
    const prev = prevReplyRef.current;
    prevReplyRef.current = cleanReply;

    if (!cleanReply) {
      typedFloatRef.current = 0;
      setTypedLen(0);
      userScrolledUpRef.current = false;
      return;
    }

    const prefixCheckLen = Math.min(prev.length, 24);
    const isSameTurnGrowth =
      prefixCheckLen > 0 &&
      cleanReply.length >= prev.length &&
      cleanReply.slice(0, prefixCheckLen) === prev.slice(0, prefixCheckLen);

    if (!isSameTurnGrowth && prev !== cleanReply) {
      typedFloatRef.current = 0;
      setTypedLen(0);
      userScrolledUpRef.current = false;
    }
  }, [cleanReply]);

  // Smooth rAF character-by-character reveal until the entire reply is written
  useEffect(() => {
    if (!cleanReply || typedLen >= cleanReply.length) return;

    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.08, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;

      const remaining = cleanReply.length - typedFloatRef.current;
      // Smooth, natural typewriter pace synced with NOVA's calmer emotional speech
      const charsPerSec = remaining > 240 ? 92 : remaining > 100 ? 64 : 40;
      typedFloatRef.current = Math.min(cleanReply.length, typedFloatRef.current + charsPerSec * dt);
      const nextInt = Math.floor(typedFloatRef.current);

      setTypedLen((prev) => (nextInt !== prev ? nextInt : prev));

      if (typedFloatRef.current < cleanReply.length) {
        rafId = window.requestAnimationFrame(step);
      } else {
        setTypedLen(cleanReply.length);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [cleanReply, typedLen]);

  const displayedReply = cleanReply.slice(0, typedLen);
  const isTypewriting = Boolean(cleanReply) && (typedLen < cleanReply.length || isStreaming);

  // Track if user manually scrolled up; re-enable auto-scroll when they return near the bottom
  const handleReplyScroll = () => {
    const el = replyScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    userScrolledUpRef.current = distanceFromBottom > 48;
  };

  // Automatically scroll the reply page smoothly as every new line is written
  useEffect(() => {
    const el = replyScrollRef.current;
    if (!el || userScrolledUpRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [displayedReply, liveUserSpeech]);

  const statusLabel = isStreaming
    ? `${profile.name} soch ${characterId === 'jarvis-female' ? 'rahi' : 'raha'} hai…`
    : isSpeaking
      ? `${profile.name} bol ${characterId === 'jarvis-female' ? 'rahi' : 'raha'} hai`
      : isListening
        ? 'Listening… speak naturally'
        : isMicMuted
          ? 'Mic muted · Tap to talk'
          : 'Auto mic ready…';

  return (
    <div
      data-testid="nova-conversation-stage"
      className="relative flex flex-1 min-h-0 flex-col items-center overflow-hidden select-none px-4 sm:px-8 pt-1 pb-[calc(env(safe-area-inset-bottom)+14px)]"
    >
      {/* Seamless Ambient Page-Wide Atmospheric Glow (melts character directly into main UI) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 transition-all duration-700"
        style={{
          background: isDark
            ? `radial-gradient(ellipse 68% 42% at 50% 22%, ${emoCfg.primaryHex}24 0%, ${emoCfg.secondaryHex}0e 42%, transparent 78%)`
            : `radial-gradient(ellipse 68% 42% at 50% 22%, ${emoCfg.primaryHex}18 0%, rgba(14,165,233,0.06) 44%, transparent 78%)`,
        }}
      />

      {/* TOP SECTION: Subtle Character Switcher + Borderless Character Pinned at Top */}
      <div className="relative z-10 flex shrink-0 w-full max-w-xl flex-col items-center">
        <div className="inline-flex items-center rounded-full bg-black/[0.045] dark:bg-white/[0.055] p-0.5 backdrop-blur-md">
          <button
            type="button"
            data-testid="conv-switch-male"
            onClick={() => {
              triggerHaptic(HAPTIC_PATTERNS.sendOrb);
              onSwitchCharacter('jarvis-male');
            }}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
              characterId === 'jarvis-male'
                ? 'bg-[#0369A1] dark:bg-[#38BDF8] text-white dark:text-[#020617]'
                : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-white'
            }`}
          >
            Jarvis
          </button>
          <button
            type="button"
            data-testid="conv-switch-female"
            onClick={() => {
              triggerHaptic(HAPTIC_PATTERNS.sendOrb);
              onSwitchCharacter('jarvis-female');
            }}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
              characterId === 'jarvis-female'
                ? 'bg-[#0E7490] dark:bg-[#5CE1E6] text-white dark:text-[#020617]'
                : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-white'
            }`}
          >
            NOVA
          </button>
        </div>

        {/* Character pinned neatly at TOP — zero rectangular border, attached directly to main surface */}
        <div
          className="relative flex items-center justify-center w-[196px] h-[182px] sm:w-[230px] sm:h-[212px] -mt-1 cursor-pointer"
          onClick={() => {
            triggerHaptic(HAPTIC_PATTERNS.sendOrb);
            onToggleListening();
          }}
          title={
            isSpeaking
              ? 'Tap to interrupt and speak'
              : isListening
                ? 'Tap to mute microphone'
                : 'Tap to start listening'
          }
        >
          <LivingCharacterCanvas
            characterId={characterId}
            animationState={animationState}
            emotion={emotion}
            theme={theme}
            getAudioLevel={getAudioLevel}
            getLipSyncFrame={getLipSyncFrame}
            className="w-full h-full"
          />
        </div>
      </div>

      {/* MIDDLE SCROLLABLE SECTION: User's Live Words + Full Auto-Scrolling Typewriter Reply */}
      <div
        ref={replyScrollRef}
        onScroll={handleReplyScroll}
        data-testid="conversation-live-response"
        className="relative z-10 flex-1 min-h-0 w-full max-w-2xl overflow-y-auto px-3 sm:px-5 py-2 text-center select-text scroll-smooth"
      >
        <div className="mx-auto flex min-h-full flex-col items-center justify-start gap-2.5 pb-6">
          {speechError && (
            <div className="flex items-center gap-2 text-xs text-rose-600 dark:text-rose-400 text-center">
              <span>{speechError}</span>
              <button
                type="button"
                onClick={onClearSpeechError}
                className="underline font-semibold cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {(liveUserSpeech || (isStreaming && lastUserText)) && (
            <p className="max-w-xl text-center text-xs sm:text-sm italic text-[#52525B] dark:text-[#A1A1AA] px-2">
              “{liveUserSpeech || lastUserText}”
            </p>
          )}

          {displayedReply || isStreaming ? (
            <p className="w-full text-[15.5px] sm:text-[17px] leading-relaxed font-medium text-[#18181B] dark:text-[#F4F4F5] whitespace-pre-wrap">
              {displayedReply}
              {isTypewriting && (
                <span
                  aria-hidden="true"
                  className="inline-block ml-0.5 h-[1.05em] w-[2px] align-text-bottom rounded-full bg-current animate-pulse"
                />
              )}
            </p>
          ) : (
            <p className="mt-4 text-sm text-[#71717A] dark:text-[#9CA3AF]">
              {isListening
                ? `${profile.name} sun ${characterId === 'jarvis-female' ? 'rahi' : 'raha'} hai… aaram se bolo.`
                : isMicMuted
                  ? `Mic muted hai — baat karne ke liye mic dabao.`
                  : `${profile.name} ready hai — jo bolna hai bolo.`}
            </p>
          )}
        </div>
      </div>

      {/* BOTTOM DOCK: ChatGPT-Style Auto Mic ON/OFF Control (Zero writing bar!) */}
      <div className="relative z-10 shrink-0 flex w-full max-w-2xl items-center justify-center gap-3 pt-2">
        {(isSpeaking || isStreaming) && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(HAPTIC_PATTERNS.stopOrb);
              if (isStreaming) onStopStreaming();
              if (isSpeaking) onStopSpeaking();
            }}
            aria-label="Stop response"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.08] text-[#18181B] dark:text-white hover:bg-rose-500/15 hover:text-rose-500 transition-colors cursor-pointer"
            title="Stop"
          >
            <Square className="h-4 w-4 fill-current" />
          </button>
        )}

        <button
          type="button"
          data-testid="conversation-mic-btn"
          onClick={() => {
            triggerHaptic(isListening ? HAPTIC_PATTERNS.micStop : HAPTIC_PATTERNS.micStart);
            onToggleListening();
          }}
          aria-label={isListening ? 'Mute microphone' : 'Unmute and talk'}
          className={`relative flex h-14 w-14 items-center justify-center rounded-full transition-all cursor-pointer ${
            isListening
              ? 'bg-[#0E7490] dark:bg-[#5CE1E6] text-white dark:text-[#020617] shadow-[0_0_28px_rgba(92,225,230,0.45)] scale-105'
              : isMicMuted
                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 hover:bg-rose-500/25'
                : 'bg-black/[0.07] dark:bg-white/[0.09] text-[#18181B] dark:text-white hover:bg-black/[0.12] dark:hover:bg-white/[0.14]'
          }`}
        >
          {isListening && (
            <span className="pointer-events-none absolute inset-0 rounded-full animate-ping opacity-25 bg-current" />
          )}
          {isListening ? <Mic className="h-6 w-6" /> : <MicOff className="h-5 w-5" />}
        </button>

        <div className="flex items-center gap-1.5 min-w-[132px] text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
          {isSpeaking ? (
            <Volume2 className="h-3.5 w-3.5 text-sky-500 shrink-0 animate-pulse" />
          ) : isStreaming ? (
            <Sparkles className="h-3.5 w-3.5 text-amber-500 shrink-0 animate-spin" />
          ) : (
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${
                isListening
                  ? 'bg-emerald-500 animate-pulse'
                  : isMicMuted
                    ? 'bg-rose-500'
                    : 'bg-zinc-400'
              }`}
            />
          )}
          <span className="truncate">{statusLabel}</span>
        </div>
      </div>
    </div>
  );
};
