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
 * - Zero rectangular frames or boxes: NOVA (Female) / Jarvis (Male) emerges directly
 *   out of the main app background with soft ambient atmospheric blending.
 * - No bottom writing bar: hands-free mic activates automatically on entry.
 * - AI's full response types out smoothly like a live typewriter at the bottom.
 */
export const ConversationStage: React.FC<ConversationStageProps> = ({
  characterId,
  animationState,
  emotion,
  theme,
  isListening,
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

  const cleanReply = formatLiveReplyText(lastAssistantText);
  const liveUserSpeech = (interimTranscript || transcript || '').trim();
  const isSpeaking = playbackState === 'playing' || playbackState === 'loading';

  // Smooth full-reply typewriter state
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
      return;
    }

    // If cleanReply is a new turn (does not extend previous reply prefix), start typing from 0
    const prefixCheckLen = Math.min(prev.length, 24);
    const isSameTurnGrowth =
      prefixCheckLen > 0 &&
      cleanReply.length >= prev.length &&
      cleanReply.slice(0, prefixCheckLen) === prev.slice(0, prefixCheckLen);

    if (!isSameTurnGrowth && prev !== cleanReply) {
      typedFloatRef.current = 0;
      setTypedLen(0);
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
      // Adaptive smooth typewriter pace: crisp 48 chars/s normally, gently faster if a long reply is buffered
      const charsPerSec = remaining > 180 ? 105 : remaining > 80 ? 74 : 48;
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

  // Auto-scroll live AI typewriter response smoothly as new lines appear at the bottom
  useEffect(() => {
    const el = replyScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [displayedReply, liveUserSpeech]);

  const statusLabel = isStreaming
    ? `${profile.name} is replying…`
    : isSpeaking
      ? `${profile.name} is speaking`
      : isListening
        ? 'Listening… speak naturally'
        : 'Tap mic to talk';

  return (
    <div
      data-testid="nova-conversation-stage"
      className="relative flex flex-1 flex-col items-center justify-between overflow-hidden select-none px-4 sm:px-8 pt-1 pb-[calc(env(safe-area-inset-bottom)+14px)]"
    >
      {/* Seamless Ambient Page-Wide Atmospheric Glow (melts character directly into main UI) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 transition-all duration-700"
        style={{
          background: isDark
            ? `radial-gradient(ellipse 68% 48% at 50% 34%, ${emoCfg.primaryHex}24 0%, ${emoCfg.secondaryHex}0e 42%, transparent 78%)`
            : `radial-gradient(ellipse 68% 48% at 50% 34%, ${emoCfg.primaryHex}18 0%, rgba(14,165,233,0.06) 44%, transparent 78%)`,
        }}
      />

      {/* Top Subtle Open Controls: Character Switcher (Zero heavy cards) */}
      <div className="relative z-10 flex w-full max-w-xl items-center justify-center gap-2 pt-1">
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
      </div>

      {/* CENTER-TOP: Large Open Seamless Character Stage (ZERO rectangular box, attached to main page) */}
      <div
        className="relative z-10 flex flex-1 w-full items-center justify-center min-h-[220px] max-h-[390px] -my-2 cursor-pointer"
        onClick={() => {
          triggerHaptic(HAPTIC_PATTERNS.sendOrb);
          if (isSpeaking) {
            onStopSpeaking();
          } else {
            onToggleListening();
          }
        }}
        title={isSpeaking ? 'Tap to interrupt and speak' : 'Tap to toggle microphone'}
      >
        <div className="relative w-[min(86vw,350px)] h-[min(42vh,350px)]">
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

      {/* BOTTOM: Live Spoken Transcript + Full-Reply Typewriter Area + Minimal Mic Control (NO writing bar) */}
      <div className="relative z-10 flex w-full max-w-2xl flex-col items-center gap-3">
        {/* Speech Error Notice (if mic permission denied) */}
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

        {/* User's Live Spoken Words */}
        {(liveUserSpeech || (isStreaming && lastUserText)) && (
          <p className="max-w-lg text-center text-xs sm:text-sm italic text-[#52525B] dark:text-[#A1A1AA] line-clamp-2 px-2">
            “{liveUserSpeech || lastUserText}”
          </p>
        )}

        {/* Full AI Response Written Live Like a Typewriter at the Bottom */}
        <div
          ref={replyScrollRef}
          data-testid="conversation-live-response"
          className="w-full max-h-[32vh] overflow-y-auto px-3 py-1.5 text-center select-text"
        >
          {displayedReply || isStreaming ? (
            <p className="text-[15px] sm:text-[16.5px] leading-relaxed font-medium text-[#18181B] dark:text-[#F4F4F5] whitespace-pre-wrap">
              {displayedReply}
              {isTypewriting && (
                <span
                  aria-hidden="true"
                  className="inline-block ml-0.5 h-[1.05em] w-[2px] align-text-bottom rounded-full bg-current animate-pulse"
                />
              )}
            </p>
          ) : (
            <p className="text-sm text-[#71717A] dark:text-[#9CA3AF]">
              {isListening
                ? `${profile.name} sun ${characterId === 'jarvis-female' ? 'rahi' : 'raha'} hai… jo bolna hai bolo.`
                : `Tap the mic below to start talking with ${profile.name}.`}
            </p>
          )}
        </div>

        {/* Minimal Floating Voice Controls (No input bar!) */}
        <div className="flex items-center justify-center gap-3 pt-0.5">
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
            aria-label={isListening ? 'Mute microphone' : 'Start listening'}
            className={`relative flex h-14 w-14 items-center justify-center rounded-full transition-all cursor-pointer ${
              isListening
                ? 'bg-[#0E7490] dark:bg-[#5CE1E6] text-white dark:text-[#020617] shadow-[0_0_28px_rgba(92,225,230,0.45)] scale-105'
                : 'bg-black/[0.07] dark:bg-white/[0.09] text-[#18181B] dark:text-white hover:bg-black/[0.12] dark:hover:bg-white/[0.14]'
            }`}
          >
            {isListening && (
              <span className="pointer-events-none absolute inset-0 rounded-full animate-ping opacity-25 bg-current" />
            )}
            {isListening ? <Mic className="h-6 w-6" /> : <MicOff className="h-5 w-5" />}
          </button>

          <div className="flex items-center gap-1.5 min-w-[116px] text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
            {isSpeaking ? (
              <Volume2 className="h-3.5 w-3.5 text-sky-500 shrink-0 animate-pulse" />
            ) : isStreaming ? (
              <Sparkles className="h-3.5 w-3.5 text-amber-500 shrink-0 animate-spin" />
            ) : (
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${
                  isListening ? 'bg-emerald-500 animate-pulse' : 'bg-zinc-400'
                }`}
              />
            )}
            <span className="truncate">{statusLabel}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
