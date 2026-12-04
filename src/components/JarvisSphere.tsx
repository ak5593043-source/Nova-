import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, X, Pause, Play, VolumeX } from 'lucide-react';
import { PlaybackState } from '../hooks/useSpeech.ts';
import { AccentColor } from '../types/chat.ts';
import type {
  CharacterAnimationState,
  CharacterEmotion,
  CharacterId,
  LipSyncFrame,
} from '../types/character.ts';
import { CHARACTER_PROFILES, getCharacterEmotionConfig } from '../types/character.ts';
import { ANIMATION_STATE_LABELS } from '../utils/characterAnimationStateMachine.ts';
import { LivingCharacterCanvas } from './character/LivingCharacterCanvas.tsx';
import { triggerHaptic, HAPTIC_PATTERNS } from '../utils/haptics.ts';

interface JarvisSphereProps {
  isOpen: boolean;
  onClose: () => void;
  isListening: boolean;
  isStreaming: boolean;
  playbackState: PlaybackState;
  transcript: string;
  interimTranscript: string;
  lastAssistantText: string;
  activeVoiceName: string;
  getAudioLevel: () => number;
  getLipSyncFrame?: () => LipSyncFrame;
  characterId?: CharacterId;
  animationState?: CharacterAnimationState;
  emotion?: CharacterEmotion;
  onSwitchCharacter?: (next: CharacterId) => void;
  theme?: 'light' | 'dark';
  accentColor?: AccentColor;
  onStartListening: () => void;
  onStopListening: () => void;
  onPauseSpeaking: () => void;
  onResumeSpeaking: () => void;
  onStopSpeaking: () => void;
  speechError?: string | null;
}

/**
 * Full-Screen Stonic-Inspired Ethereal Live Voice Channel.
 * Renders Jarvis Female or Jarvis Male as a volumetric bioluminescent mist presence
 * reacting in real time to emotion, audio loudness, lip-sync, and voice character switching.
 */
export const JarvisSphere: React.FC<JarvisSphereProps> = ({
  isOpen,
  onClose,
  isListening,
  isStreaming,
  playbackState,
  transcript,
  interimTranscript,
  lastAssistantText,
  activeVoiceName,
  getAudioLevel,
  getLipSyncFrame,
  characterId = 'jarvis-male',
  animationState,
  emotion = 'calm',
  onSwitchCharacter,
  theme = 'dark',
  onStartListening,
  onStopListening,
  onPauseSpeaking,
  onResumeSpeaking,
  onStopSpeaking,
  speechError,
}) => {
  const cleanAssistantPreview = lastAssistantText
    .replace(/\[PDF:\s*\{[\s\S]*$/gi, '')
    .replace(/\[FOLLOWUPS:\s*\[[\s\S]*$/gi, '')
    .replace(/\[ACTION:\s*\{[\s\S]*$/gi, '')
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[a-z]*\n?/gi, '').trim())
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();

  const [typedLen, setTypedLen] = useState<number>(cleanAssistantPreview.length);
  const prevReplyRef = useRef<string>(cleanAssistantPreview);
  const typedFloatRef = useRef<number>(cleanAssistantPreview.length);
  const captionScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prev = prevReplyRef.current;
    prevReplyRef.current = cleanAssistantPreview;

    if (!cleanAssistantPreview) {
      typedFloatRef.current = 0;
      setTypedLen(0);
      return;
    }

    const prefixCheckLen = Math.min(prev.length, 24);
    const isSameTurnGrowth =
      prefixCheckLen > 0 &&
      cleanAssistantPreview.length >= prev.length &&
      cleanAssistantPreview.slice(0, prefixCheckLen) === prev.slice(0, prefixCheckLen);

    if (!isSameTurnGrowth && prev !== cleanAssistantPreview) {
      typedFloatRef.current = 0;
      setTypedLen(0);
    }
  }, [cleanAssistantPreview]);

  useEffect(() => {
    if (!isOpen || !cleanAssistantPreview || typedLen >= cleanAssistantPreview.length) return;
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.08, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;
      const remaining = cleanAssistantPreview.length - typedFloatRef.current;
      const charsPerSec = remaining > 180 ? 105 : remaining > 80 ? 74 : 48;
      typedFloatRef.current = Math.min(
        cleanAssistantPreview.length,
        typedFloatRef.current + charsPerSec * dt
      );
      const nextInt = Math.floor(typedFloatRef.current);
      setTypedLen((prev) => (nextInt !== prev ? nextInt : prev));

      if (typedFloatRef.current < cleanAssistantPreview.length) {
        rafId = window.requestAnimationFrame(step);
      } else {
        setTypedLen(cleanAssistantPreview.length);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [isOpen, cleanAssistantPreview, typedLen]);

  const userLiveWords = (transcript || interimTranscript || '').trim();
  const displayedReply = cleanAssistantPreview.slice(0, typedLen);
  const isTypewriting =
    !userLiveWords && Boolean(cleanAssistantPreview) && (typedLen < cleanAssistantPreview.length || isStreaming);

  useEffect(() => {
    const el = captionScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [displayedReply, userLiveWords]);

  if (!isOpen) return null;

  const isDark = theme === 'dark';
  const isSpeaking = playbackState === 'playing' || playbackState === 'loading';
  const isPaused = playbackState === 'paused';
  const profile = CHARACTER_PROFILES[characterId];
  const emoCfg = getCharacterEmotionConfig(characterId, emotion);

  const effectiveAnimationState: CharacterAnimationState =
    animationState ??
    (isSpeaking
      ? 'SPEAKING'
      : isStreaming
      ? 'THINKING'
      : isListening
      ? 'LISTENING'
      : 'IDLE');

  const statusLabel =
    effectiveAnimationState === 'CHARACTER_SWITCH'
      ? `Switching to ${profile.name}...`
      : isListening
      ? 'Listening...'
      : isStreaming
      ? 'Thinking...'
      : playbackState === 'loading'
      ? 'Preparing voice...'
      : isSpeaking
      ? 'Speaking...'
      : isPaused
      ? 'Paused'
      : effectiveAnimationState === 'HAPPY'
      ? ANIMATION_STATE_LABELS.HAPPY.label
      : 'Tap to speak';

  const handleCharacterTap = () => {
    if (isListening) {
      triggerHaptic(HAPTIC_PATTERNS.micStop);
      onStopListening();
    } else if (isSpeaking) {
      triggerHaptic(HAPTIC_PATTERNS.micStart);
      onStopSpeaking();
      onStartListening();
    } else {
      triggerHaptic(HAPTIC_PATTERNS.micStart);
      onStartListening();
    }
  };

  return (
    <div
      data-testid="voice-mode-overlay"
      className="fixed inset-0 z-50 flex h-[100dvh] flex-col items-center justify-between bg-[#F4F7FB] dark:bg-[#02050A] text-[#0F172A] dark:text-white px-5 pt-[max(1.75rem,calc(env(safe-area-inset-top)+0.75rem))] pb-[max(1.75rem,calc(env(safe-area-inset-bottom)+1rem))] select-none transition-colors overflow-hidden"
    >
      {/* Emotion-Synced Cosmic Nebula Spotlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-all duration-700"
        style={{
          background: isDark
            ? `radial-gradient(circle at 50% 42%, ${emoCfg.primaryHex}26 0%, ${emoCfg.secondaryHex}10 38%, rgba(2,5,10,1) 74%)`
            : `radial-gradient(circle at 50% 42%, ${emoCfg.primaryHex}1c 0%, rgba(244,247,251,1) 72%)`,
        }}
      />

      {/* Top HUD Bar: Companion + Live Emotion Pill + Male/Female Switch + Close */}
      <div className="relative z-10 w-full max-w-2xl flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full animate-pulse"
            style={{
              backgroundColor: emoCfg.primaryHex,
              boxShadow: `0 0 12px ${emoCfg.primaryHex}`,
            }}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[15px] font-bold tracking-tight text-[#0F172A] dark:text-white truncate">
                {profile.name}
              </span>
              <span
                className="rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide"
                style={{
                  borderColor: `${emoCfg.primaryHex}55`,
                  backgroundColor: `${emoCfg.primaryHex}18`,
                  color: isDark ? emoCfg.sparkHex : '#0F172A',
                }}
              >
                {emoCfg.label}
              </span>
            </div>
            <div className="text-[11px] text-[#64748B] dark:text-slate-400 truncate">
              {profile.tagline}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onSwitchCharacter && (
            <div className="inline-flex items-center rounded-full border border-black/10 dark:border-cyan-400/20 bg-white/80 dark:bg-[#07121E]/85 p-0.5 backdrop-blur-xl">
              <button
                type="button"
                data-testid="voice-switch-male"
                onClick={() => {
                  triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                  onSwitchCharacter('jarvis-male');
                }}
                className={`min-h-[34px] rounded-full px-3 text-[11px] font-semibold transition-all cursor-pointer ${
                  characterId === 'jarvis-male'
                    ? 'bg-[#18B6E8] text-[#020617]'
                    : 'text-[#475569] dark:text-white/70 hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                Jarvis
              </button>
              <button
                type="button"
                data-testid="voice-switch-female"
                onClick={() => {
                  triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                  onSwitchCharacter('jarvis-female');
                }}
                className={`min-h-[34px] rounded-full px-3 text-[11px] font-semibold transition-all cursor-pointer ${
                  characterId === 'jarvis-female'
                    ? 'bg-[#5CE1E6] text-[#020617]'
                    : 'text-[#475569] dark:text-white/70 hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                NOVA
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              triggerHaptic(HAPTIC_PATTERNS.voiceModeOff);
              onStopSpeaking();
              onStopListening();
              onClose();
            }}
            aria-label="Exit Live Voice Mode"
            className="nova-header-glass flex h-11 w-11 items-center justify-center rounded-full text-[#334155] dark:text-white/90 hover:scale-105 active:scale-95 transition-all cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Centerpiece: Full-Presence Ethereal 3D Character + Live Captions */}
      <div className="relative z-10 flex flex-col items-center justify-center flex-1 w-full max-w-xl min-h-0">
        <div
          role="button"
          tabIndex={0}
          onClick={handleCharacterTap}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleCharacterTap();
            }
          }}
          aria-label={isListening ? 'Stop listening' : 'Start listening'}
          className="relative flex items-center justify-center w-full max-w-[420px] h-[54vh] max-h-[410px] min-h-[250px] cursor-pointer focus:outline-none"
        >
          <LivingCharacterCanvas
            characterId={characterId}
            animationState={effectiveAnimationState}
            emotion={emotion}
            theme={theme}
            getAudioLevel={getAudioLevel}
            getLipSyncFrame={getLipSyncFrame}
            className="h-full w-full"
          />
        </div>

        {/* Live Full-Reply Typewriter Caption + Crisp Status Headline */}
        <div className="mt-1 text-center w-full max-w-xl px-3 flex flex-col items-center justify-start">
          {speechError ? (
            <div className="mb-1.5 rounded-full bg-rose-500/15 px-3.5 py-1.5 text-xs font-medium text-rose-500 dark:text-rose-300">
              {speechError}
            </div>
          ) : null}

          {userLiveWords && (
            <p className="mb-1 max-w-md text-center text-xs sm:text-sm italic text-[#64748B] dark:text-slate-400 line-clamp-2">
              “{userLiveWords}
              {isListening ? ' …' : ''}”
            </p>
          )}

          <div
            ref={captionScrollRef}
            data-testid="voice-mode-typewriter-reply"
            className="w-full max-h-[24vh] min-h-[44px] overflow-y-auto px-2 py-1 text-center select-text"
          >
            {displayedReply || isStreaming ? (
              <p
                className="text-[14.5px] sm:text-[15.5px] font-medium leading-relaxed whitespace-pre-wrap"
                style={{ color: isDark ? emoCfg.sparkHex : '#0E7490' }}
              >
                {displayedReply}
                {isTypewriting && (
                  <span
                    aria-hidden="true"
                    className="inline-block ml-0.5 h-[1.05em] w-[2px] align-text-bottom rounded-full bg-current animate-pulse"
                  />
                )}
              </p>
            ) : !userLiveWords ? (
              <p className="text-[13px] text-[#64748B] dark:text-slate-400">
                Boliye &ldquo;NOVA ko bulao&rdquo; ya &ldquo;Jarvis ko bulao&rdquo; — ya kuch bhi poochiye
              </p>
            ) : null}
          </div>

          <h2 className="mt-1 text-[22px] sm:text-[26px] font-light tracking-tight text-[#0F172A] dark:text-white/95">
            {statusLabel}
          </h2>
        </div>
      </div>

      {/* Bottom Controls: Centered Glowing Circular Mic Ring + Pause/Stop */}
      <div className="relative z-10 w-full max-w-md flex flex-col items-center gap-3">
        <div className="flex items-center gap-5">
          {(isSpeaking || isPaused) && (
            <button
              type="button"
              onClick={isSpeaking ? onPauseSpeaking : onResumeSpeaking}
              aria-label={isSpeaking ? 'Pause speech' : 'Resume speech'}
              className="nova-header-glass flex h-12 w-12 items-center justify-center rounded-full text-[#0F172A] dark:text-white transition-transform hover:scale-105 active:scale-95 cursor-pointer"
            >
              {isSpeaking ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 ml-0.5" />}
            </button>
          )}

          <button
            type="button"
            onClick={handleCharacterTap}
            aria-label={isListening ? 'Stop microphone' : 'Activate microphone'}
            className={`flex h-[64px] w-[64px] items-center justify-center rounded-full transition-all hover:scale-105 active:scale-95 cursor-pointer ${
              isListening
                ? isDark
                  ? 'nova-voice-mic-ring text-white ring-2 ring-cyan-400/70'
                  : 'nova-voice-mic-ring-light nova-accent-text'
                : isDark
                ? 'nova-voice-mic-ring text-white/90 opacity-95'
                : 'nova-voice-mic-ring-light nova-accent-text'
            }`}
            style={
              isListening && isDark
                ? { boxShadow: `0 0 32px ${emoCfg.primaryHex}80` }
                : undefined
            }
          >
            {isListening ? (
              <Mic className="h-6 w-6" />
            ) : (
              <MicOff className="h-6 w-6 opacity-80" />
            )}
          </button>

          {(isSpeaking || isPaused) && (
            <button
              type="button"
              onClick={onStopSpeaking}
              aria-label="Stop speaking"
              className="nova-header-glass flex h-12 w-12 items-center justify-center rounded-full text-[#475569] dark:text-white/85 hover:text-red-500 transition-transform hover:scale-105 active:scale-95 cursor-pointer"
            >
              <VolumeX className="h-5 w-5" />
            </button>
          )}
        </div>

        <p className="text-[11px] text-[#64748B] dark:text-slate-400 tracking-wide">
          {activeVoiceName} · Live Voice Channel
        </p>
      </div>
    </div>
  );
};
