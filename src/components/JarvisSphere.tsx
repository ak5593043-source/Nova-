import React, { useEffect, useRef } from 'react';
import { Mic, MicOff, X, Pause, Play, VolumeX, Minimize2, RefreshCw } from 'lucide-react';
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
  onMinimize?: () => void;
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
  onCycleVoice?: () => void;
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
 * - Full-bleed luminous soundwave animation fused seamlessly into the real app interface
 *   (zero rectangular bounding box, zero square clipping edges).
 * - Studio Zoya & Arjun voice playback with softly edge-faded auto-scrolling live captions.
 * - Automatic hands-free microphone listening + natural thumb-zone mute/pause/stop controls.
 */
export const JarvisSphere: React.FC<JarvisSphereProps> = ({
  isOpen,
  onClose,
  onMinimize,
  isListening,
  isMicMuted = false,
  isStreaming,
  playbackState,
  transcript,
  interimTranscript,
  lastAssistantText,
  activeVoiceName,
  getAudioLevel,
  characterId = 'jarvis-female',
  onSwitchCharacter,
  onCycleVoice,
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
    .replace(/\[PROMPT_BOX:\s*\{[\s\S]*?\}\s*\]/gi, '')
    .replace(/\[PROMPT_BOX:\s*\{[\s\S]*$/gi, '')
    .replace(/\[PDF:\s*\{[\s\S]*$/gi, '')
    .replace(/\[FOLLOWUPS:\s*\[[\s\S]*$/gi, '')
    .replace(/\[DAILY_ACTION:\s*\{[\s\S]*?\}\s*\]/gi, '')
    .replace(/\[DAILY_ACTION:\s*\{[\s\S]*$/gi, '')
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
    ? 'Preparing voice...'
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
      className="fixed inset-0 z-50 flex h-[100dvh] flex-col items-center justify-between bg-[#FAFAF9] dark:bg-[#030912] text-[#0F172A] dark:text-white px-5 pt-[calc(env(safe-area-inset-top)+2.25rem)] pb-[calc(env(safe-area-inset-bottom)+2.5rem)] select-none transition-colors overflow-hidden"
    >
      {/* Full-Bleed Live Ambient Soundwave Canvas seamlessly fused into the interface */}
      <NovaOrb
        fullBleed
        anchorYRatio={0.36}
        state={orbState}
        getAudioLevel={getAudioLevel}
        theme={theme}
        accentColor={accentColor}
      />

      {/* Top Bar: Clean Xenosh 2.1 Pro header + Girl/Boy Live Voice Toggle + Close */}
      <div className="relative z-10 w-full max-w-2xl flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[16px] font-bold tracking-tight text-[#0F172A] dark:text-white truncate">
            Xenosh 2.1 Pro
          </div>
          {onCycleVoice ? (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(HAPTIC_PATTERNS.micStart);
                onCycleVoice();
              }}
              title="Switch Studio voice"
              className="mt-0.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-[#0E7490] dark:text-cyan-300 hover:opacity-85 active:scale-95 transition-all cursor-pointer truncate max-w-full"
            >
              <span className="truncate">
                {activeVoiceName || (characterId === 'jarvis-male' ? 'Xenosh · Arjun (Boy)' : 'Xenosh · Meera (Girl)')}
              </span>
              <RefreshCw className="h-3 w-3 shrink-0 opacity-80" />
            </button>
          ) : (
            <div className="text-[11px] font-medium text-[#64748B] dark:text-slate-400 truncate">
              {activeVoiceName || (characterId === 'jarvis-male' ? 'Xenosh · Arjun (Boy)' : 'Xenosh · Meera (Girl)')}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onSwitchCharacter && (
            <div className="flex items-center rounded-full border border-slate-300/70 dark:border-white/15 bg-white/85 dark:bg-slate-900/80 p-0.5 text-[11px] font-medium shadow-sm">
              <button
                type="button"
                onClick={() => onSwitchCharacter('jarvis-female')}
                className={`rounded-full px-2.5 py-1 transition-colors cursor-pointer ${
                  characterId !== 'jarvis-male'
                    ? 'nova-accent-bg shadow-xs'
                    : 'text-[#52525B] dark:text-white/70 hover:text-[#18181B] dark:hover:text-white'
                }`}
              >
                Girl
              </button>
              <button
                type="button"
                onClick={() => onSwitchCharacter('jarvis-male')}
                className={`rounded-full px-2.5 py-1 transition-colors cursor-pointer ${
                  characterId === 'jarvis-male'
                    ? 'nova-accent-bg shadow-xs'
                    : 'text-[#52525B] dark:text-white/70 hover:text-[#18181B] dark:hover:text-white'
                }`}
              >
                Boy
              </button>
            </div>
          )}

          {onMinimize && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(HAPTIC_PATTERNS.voiceModeOff);
                onMinimize();
              }}
              aria-label="Minimize to background"
              title="Play in background"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-300/70 dark:border-white/15 bg-white/85 dark:bg-slate-900/80 text-[#334155] dark:text-white/90 shadow-sm hover:scale-105 active:scale-95 transition-transform cursor-pointer"
            >
              <Minimize2 className="h-4.5 w-4.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              triggerHaptic(HAPTIC_PATTERNS.voiceModeOff);
              onClose();
            }}
            aria-label="Exit Live Voice Mode"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-300/70 dark:border-white/15 bg-white/85 dark:bg-slate-900/80 text-[#334155] dark:text-white/90 shadow-sm hover:scale-105 active:scale-95 transition-transform cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Interactive Circular Tap Zone aligned cleanly over the full-bleed Orb Center (anchorYRatio=0.36) */}
      <button
        type="button"
        onClick={handleOrbTap}
        aria-label={isListening ? 'Stop listening' : 'Start listening'}
        className="absolute left-1/2 top-[36%] z-10 h-56 w-56 sm:h-64 sm:w-64 -translate-x-1/2 -translate-y-1/2 rounded-full bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 cursor-pointer"
      />

      {/* Lower-Middle Seamless Live Auto-Scrolling Captions + Status */}
      <div className="relative z-10 mt-auto mb-5 w-full max-w-xl flex flex-col items-center justify-end text-center pointer-events-auto">
        {speechError ? (
          <div className="mb-2 rounded-full bg-rose-500/15 px-3.5 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-300">
            {speechError}
          </div>
        ) : null}

        <div
          ref={captionScrollRef}
          className="w-full max-h-[24vh] min-h-[48px] overflow-y-auto px-3 py-2 text-center select-text"
        >
          {userLiveWords ? (
            <p className="text-[15px] text-[#334155] dark:text-slate-200 leading-relaxed">
              “{userLiveWords}
              {isListening ? ' …' : ''}”
            </p>
          ) : cleanAssistantPreview ? (
            <p className="text-[15px] font-medium leading-relaxed whitespace-pre-wrap text-[#0E7490] dark:text-cyan-100">
              {cleanAssistantPreview}
            </p>
          ) : (
            <p className="text-[13px] text-[#64748B] dark:text-slate-400">
              Speak naturally in Hindi, Hinglish, or English — Xenosh replies automatically when you pause
            </p>
          )}
        </div>

        <h2
          className={`mt-1.5 text-[21px] sm:text-[25px] font-light tracking-tight ${
            isStreaming || playbackState === 'loading'
              ? 'nova-working-shine-text font-normal'
              : 'text-[#0F172A] dark:text-white/95'
          }`}
        >
          {statusLabel}
        </h2>
      </div>

      {/* Bottom Controls (Thumb Zone): Centered Circular Mic Ring + Pause/Stop */}
      <div className="relative z-10 w-full max-w-md flex flex-col items-center gap-2.5">
        <div className="flex items-center gap-5">
          {(isSpeaking || isPaused) && (
            <button
              type="button"
              onClick={isSpeaking ? onPauseSpeaking : onResumeSpeaking}
              aria-label={isSpeaking ? 'Pause speech' : 'Resume speech'}
              className="flex h-12 w-12 items-center justify-center rounded-full border border-slate-300/70 dark:border-white/15 bg-white/85 dark:bg-slate-900/80 text-[#0F172A] dark:text-white shadow-sm transition-transform hover:scale-105 active:scale-95 cursor-pointer"
            >
              {isSpeaking ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 ml-0.5" />}
            </button>
          )}

          <button
            type="button"
            onClick={handleOrbTap}
            aria-label={isListening ? 'Mute microphone' : 'Activate microphone'}
            className={`flex h-[64px] w-[64px] items-center justify-center rounded-full transition-transform hover:scale-105 active:scale-95 cursor-pointer ${
              isListening
                ? 'nova-accent-bg ring-4 ring-cyan-400/35 shadow-lg'
                : 'border-2 border-cyan-500/70 bg-white/90 dark:bg-slate-900/85 text-[#0F172A] dark:text-white shadow-lg'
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
              className="flex h-12 w-12 items-center justify-center rounded-full border border-slate-300/70 dark:border-white/15 bg-white/85 dark:bg-slate-900/80 text-[#475569] dark:text-white/85 hover:text-red-500 shadow-sm transition-transform hover:scale-105 active:scale-95 cursor-pointer"
            >
              <VolumeX className="h-5 w-5" />
            </button>
          )}
        </div>

        <p className="text-[11px] text-[#64748B] dark:text-slate-400 tracking-wide">
          Xenosh 2.1 Pro · Live Voice
        </p>
      </div>
    </div>
  );
};
