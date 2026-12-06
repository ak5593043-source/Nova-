import React, { useEffect, useRef } from 'react';
import { Mic, MicOff, X, Pause, Play, VolumeX } from 'lucide-react';
import { PlaybackState } from '../hooks/useSpeech.ts';
import { AccentColor } from '../types/chat.ts';
import type {
  CharacterAnimationState,
  CharacterEmotion,
  CharacterId,
  LipSyncFrame,
} from '../types/character.ts';
import { NovaOrb } from './NovaOrb.tsx';
import type { NovaOrbState } from '../utils/novaOrbMath.ts';
import { triggerHaptic, HAPTIC_PATTERNS } from '../utils/haptics.ts';

interface JarvisSphereProps {
  isOpen: boolean;
  onClose: () => void;
  isListening: boolean;
  isMicMuted?: boolean;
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
  onToggleMic: () => void;
  onPauseSpeaking: () => void;
  onResumeSpeaking: () => void;
  onStopSpeaking: () => void;
  speechError?: string | null;
}

/**
 * Clean Character-Free NOVA 2.1 Pro Live Voice Mode:
 * - Luminous soundwave orb (NovaOrb) with zero on-screen character.
 * - ElevenLabs Tara voice playback with auto-scrolling live typewriter caption.
 * - Automatic hands-free microphone listening + manual mute/pause/stop controls.
 */
export const JarvisSphere: React.FC<JarvisSphereProps> = ({
  isOpen,
  onClose,
  isListening,
  isMicMuted = false,
  isStreaming,
  playbackState,
  transcript,
  interimTranscript,
  lastAssistantText,
  activeVoiceName,
  getAudioLevel,
  theme = 'dark',
  accentColor = 'cyan',
  onToggleMic,
  onPauseSpeaking,
  onResumeSpeaking,
  onStopSpeaking,
  speechError,
}) => {
  const captionScrollRef = useRef<HTMLDivElement>(null);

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

  const userLiveWords = (transcript || interimTranscript || '').trim();

  useEffect(() => {
    const el = captionScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [cleanAssistantPreview, userLiveWords]);

  if (!isOpen) return null;

  const isDark = theme === 'dark';
  const isSpeaking = playbackState === 'playing' || playbackState === 'loading';
  const isPaused = playbackState === 'paused';

  const orbState: NovaOrbState = isSpeaking
    ? 'speaking'
    : isStreaming
    ? 'thinking'
    : isListening
    ? 'listening'
    : 'idle';

  const statusLabel = isListening
    ? 'Listening...'
    : isStreaming
    ? 'Thinking...'
    : playbackState === 'loading'
    ? 'Preparing Tara voice...'
    : isSpeaking
    ? 'Speaking...'
    : isPaused
    ? 'Paused'
    : isMicMuted
    ? 'Mic muted'
    : 'Tap to speak';

  const handleOrbTap = () => {
    triggerHaptic(isListening ? HAPTIC_PATTERNS.micStop : HAPTIC_PATTERNS.micStart);
    onToggleMic();
  };

  return (
    <div
      data-testid="voice-mode-overlay"
      className="fixed inset-0 z-50 flex h-[100dvh] flex-col items-center justify-between bg-[#F4F7FB] dark:bg-[#02050A] text-[#0F172A] dark:text-white px-5 pt-[max(1.5rem,calc(env(safe-area-inset-top)+0.75rem))] pb-[max(1.75rem,calc(env(safe-area-inset-bottom)+1rem))] select-none transition-colors overflow-hidden"
    >
      {/* Top Bar: NOVA 2.1 Pro Live Voice + Close */}
      <div className="relative z-10 w-full max-w-2xl flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.85)] animate-pulse" />
          <div className="min-w-0">
            <div className="text-[15px] font-bold tracking-tight text-[#0F172A] dark:text-white truncate">
              NOVA 2.1 Pro
            </div>
            <div className="text-[11px] text-[#64748B] dark:text-slate-400 truncate">
              {activeVoiceName || 'NOVA · Tara (ElevenLabs)'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(HAPTIC_PATTERNS.voiceModeOff);
            onClose();
          }}
          aria-label="Exit Live Voice Mode"
          className="nova-header-glass flex h-11 w-11 items-center justify-center rounded-full text-[#334155] dark:text-white/90 hover:scale-105 active:scale-95 transition-all cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Centerpiece: Clean Luminous Soundwave Orb (Zero Character) + Auto-Scrolling Live Caption */}
      <div className="relative z-10 flex flex-col items-center justify-center flex-1 w-full max-w-xl min-h-0">
        <div
          role="button"
          tabIndex={0}
          onClick={handleOrbTap}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleOrbTap();
            }
          }}
          aria-label={isListening ? 'Stop listening' : 'Start listening'}
          className="relative flex items-center justify-center cursor-pointer focus:outline-none"
        >
          <NovaOrb
            state={orbState}
            getAudioLevel={getAudioLevel}
            theme={theme}
            accentColor={accentColor}
            size={268}
          />
        </div>

        {/* Live Auto-Scrolling Reply / Transcript Caption */}
        <div className="mt-2 text-center w-full max-w-xl px-3 flex flex-col items-center justify-start">
          {speechError ? (
            <div className="mb-1.5 rounded-full bg-rose-500/15 px-3.5 py-1.5 text-xs font-medium text-rose-500 dark:text-rose-300">
              {speechError}
            </div>
          ) : null}

          <div
            ref={captionScrollRef}
            className="w-full max-h-[22vh] min-h-[42px] overflow-y-auto px-2 py-1 text-center select-text"
          >
            {userLiveWords ? (
              <p className="text-[14.5px] text-[#475569] dark:text-slate-300 leading-relaxed">
                “{userLiveWords}
                {isListening ? ' …' : ''}”
              </p>
            ) : cleanAssistantPreview ? (
              <p className="text-[14.5px] font-medium leading-relaxed whitespace-pre-wrap text-[#0E7490] dark:text-cyan-200">
                {cleanAssistantPreview}
              </p>
            ) : (
              <p className="text-[13px] text-[#64748B] dark:text-slate-400">
                Speak naturally in Hindi, Hinglish, or English — NOVA replies automatically when you pause
              </p>
            )}
          </div>

          <h2 className="mt-2 text-[22px] sm:text-[26px] font-light tracking-tight text-[#0F172A] dark:text-white/95">
            {statusLabel}
          </h2>
        </div>
      </div>

      {/* Bottom Controls: Centered Circular Mic Ring + Pause/Stop */}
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
            onClick={handleOrbTap}
            aria-label={isListening ? 'Mute microphone' : 'Activate microphone'}
            className={`flex h-[64px] w-[64px] items-center justify-center rounded-full transition-all hover:scale-105 active:scale-95 cursor-pointer ${
              isListening
                ? isDark
                  ? 'nova-voice-mic-ring text-white ring-2 ring-cyan-400/70'
                  : 'nova-voice-mic-ring-light nova-accent-text'
                : isDark
                ? 'nova-voice-mic-ring text-white/90 opacity-95'
                : 'nova-voice-mic-ring-light nova-accent-text'
            }`}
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
          {activeVoiceName || 'NOVA · Tara (ElevenLabs)'} · Live Voice
        </p>
      </div>
    </div>
  );
};
