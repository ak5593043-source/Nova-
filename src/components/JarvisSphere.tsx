import React from 'react';
import { Mic, MicOff, X, Pause, Play, VolumeX } from 'lucide-react';
import { PlaybackState } from '../hooks/useSpeech.ts';
import { AccentColor } from '../types/chat.ts';
import { NovaOrb } from './NovaOrb.tsx';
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
  theme?: 'light' | 'dark';
  accentColor?: AccentColor;
  onStartListening: () => void;
  onStopListening: () => void;
  onPauseSpeaking: () => void;
  onResumeSpeaking: () => void;
  onStopSpeaking: () => void;
}

/**
 * NOVA 2.0 Full-Screen Live Voice Mode Overlay.
 * Deep luminous glass backdrop, glowing soundwave ring sphere, live cyan transcript,
 * crisp large status label ("Listening..." / "Thinking..." / "Speaking..."),
 * and glowing circular translucent Mic ring control.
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
  theme = 'dark',
  accentColor = 'teal',
  onStartListening,
  onStopListening,
  onPauseSpeaking,
  onResumeSpeaking,
  onStopSpeaking,
}) => {
  if (!isOpen) return null;

  const isDark = theme === 'dark';
  const isSpeaking = playbackState === 'playing' || playbackState === 'loading';
  const isPaused = playbackState === 'paused';

  const orbState = isSpeaking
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
    ? 'Preparing...'
    : isSpeaking
    ? 'Speaking...'
    : isPaused
    ? 'Paused'
    : 'Tap to speak';

  const cleanAssistantPreview = lastAssistantText
    .replace(/\[PDF:\s*\{[\s\S]*$/gi, '')
    .replace(/\[FOLLOWUPS:\s*\[[\s\S]*$/gi, '')
    .replace(/```[\s\S]*?```/g, '[Code]')
    .replace(/[*#_`]/g, '')
    .trim();

  const liveCaption =
    transcript || interimTranscript
      ? `${transcript || interimTranscript}${isListening ? ' ...' : ''}`
      : cleanAssistantPreview;

  const handleOrbClick = () => {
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
      className="nova-ambient-backdrop fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#F4F7FB] dark:bg-[#050816] text-[#0F172A] dark:text-white px-6 pt-10 pb-[max(2.25rem,calc(env(safe-area-inset-bottom)+1.5rem))] sm:py-10 select-none transition-colors"
    >
      {/* Top Header: NOVA 2.0 + Translucent Glass Close Button */}
      <div className="w-full max-w-2xl flex items-center justify-between">
        <div className="flex items-baseline gap-2">
          <span className="text-[20px] font-bold tracking-tight nova-accent-text">
            NOVA
          </span>
          <span className="text-[19px] font-medium tracking-tight text-[#0F172A] dark:text-white/95">
            2.0 Pro
          </span>
        </div>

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

      {/* Centerpiece: Glowing Soundwave Ring Sphere + Live Transcript + Large Status */}
      <div className="flex flex-col items-center justify-center flex-1 w-full max-w-xl -mt-2">
        <button
          type="button"
          onClick={handleOrbClick}
          aria-label={isListening ? 'Stop listening' : 'Start listening'}
          className="relative flex items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nova-accent)] cursor-pointer active:scale-[0.985] transition-transform"
        >
          <NovaOrb
            state={orbState}
            getAudioLevel={getAudioLevel}
            theme={theme}
            accentColor={accentColor}
            size={316}
          />
        </button>

        {/* Live Glowing Cyan/Accent Caption + Crisp Large Status Headline */}
        <div className="mt-3 text-center max-w-md px-3 flex flex-col items-center justify-start">
          <div className="min-h-[44px] flex items-center justify-center">
            {liveCaption ? (
              <p className="text-[15px] sm:text-base font-medium nova-accent-text leading-relaxed line-clamp-2">
                {liveCaption}
              </p>
            ) : (
              <p className="text-[13.5px] text-[#64748B] dark:text-white/45">
                Ask anything naturally in Hindi, Hinglish, or English
              </p>
            )}
          </div>

          <h2 className="mt-2.5 text-[30px] sm:text-[34px] font-light tracking-tight text-[#0F172A] dark:text-white/95">
            {statusLabel}
          </h2>
        </div>
      </div>

      {/* Bottom Controls: Centered Glowing Circular Translucent Mic Ring */}
      <div className="w-full max-w-md flex flex-col items-center gap-3.5">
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
            onClick={handleOrbClick}
            aria-label={isListening ? 'Stop microphone' : 'Activate microphone'}
            className={`flex h-[60px] w-[60px] items-center justify-center rounded-full transition-all hover:scale-105 active:scale-95 cursor-pointer ${
              isListening
                ? isDark
                  ? 'nova-voice-mic-ring text-white'
                  : 'nova-voice-mic-ring-light nova-accent-text'
                : isDark
                ? 'nova-voice-mic-ring text-white/90 opacity-90'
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

        <p className="text-[11px] text-[#64748B] dark:text-white/45 tracking-wide">
          {activeVoiceName} · Live Voice
        </p>
      </div>
    </div>
  );
};
