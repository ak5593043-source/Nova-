import React from 'react';
import { Mic, Maximize2, X } from 'lucide-react';

interface AssistOverlayProps {
  open: boolean;
  isListening: boolean;
  isSpeaking: boolean;
  transcriptText: string;
  statusLabel: string;
  getAudioLevel?: () => number;
  onMicTap: () => void;
  onExpandFullApp: () => void;
  onClose: () => void;
}

/**
 * Compact Google-AI-Assistant-style floating bottom overlay with a sweeping
 * cyan-indigo-violet-rose aurora wave hugging the bottom edge.
 * Intentionally distinct from the full-screen Voice Mode sphere animation.
 */
export const AssistOverlay: React.FC<AssistOverlayProps> = ({
  open,
  isListening,
  isSpeaking,
  transcriptText,
  statusLabel,
  onMicTap,
  onExpandFullApp,
  onClose,
}) => {
  if (!open) return null;

  const active = isListening || isSpeaking;

  return (
    <div
      className="fixed inset-0 z-[120] flex flex-col justify-end bg-black/45 backdrop-blur-[2px] transition-opacity duration-200"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Xenosh Assistant Overlay"
    >
      <div
        className="relative w-full max-w-lg mx-auto px-3 pb-6 sm:pb-8"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Floating compact translucent glass card */}
        <div className="relative overflow-hidden rounded-[26px] border border-indigo-400/35 bg-[#0b1220]/95 shadow-[0_-12px_48px_rgba(99,102,241,0.32)] px-5 pt-4 pb-5">
          {/* Top ambient shimmer strip */}
          <div
            className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-sky-400 via-indigo-500 to-pink-500 ${
              active ? 'opacity-100 animate-pulse' : 'opacity-60'
            }`}
          />

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`inline-block h-2.5 w-2.5 rounded-full bg-gradient-to-tr from-sky-400 via-violet-500 to-pink-500 ${
                  active ? 'animate-ping' : ''
                }`}
              />
              <span className="text-xs font-medium tracking-wide text-indigo-100/90 truncate">
                {statusLabel}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onExpandFullApp}
                className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:bg-white/10 transition-colors"
                title="Open full Xenosh app"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span>Open</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-full p-1 text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                aria-label="Close assistant overlay"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <p className="mt-3 text-[17px] leading-snug font-normal text-white min-h-[28px] line-clamp-3">
            {transcriptText || 'Boliye, main sun raha hoon...'}
          </p>

          <div className="mt-4 flex items-center justify-between gap-3">
            <span className="text-[11px] text-slate-400">
              Tap mic to speak · Tap outside to dismiss
            </span>
            <button
              type="button"
              onClick={onMicTap}
              className={`flex h-10 w-10 items-center justify-center rounded-full transition-all duration-200 ${
                isListening
                  ? 'bg-gradient-to-tr from-sky-500 via-indigo-500 to-pink-500 text-white shadow-[0_0_24px_rgba(99,102,241,0.7)] scale-105'
                  : 'bg-white/10 text-indigo-100 hover:bg-white/20'
              }`}
              aria-label={isListening ? 'Stop listening' : 'Start listening'}
            >
              <Mic className="h-4.5 w-4.5" />
            </button>
          </div>
        </div>

        {/* Distinct Google-AI-Assistant style bottom glowing aurora ribbon */}
        <div className="pointer-events-none relative mx-4 -mt-1.5 h-3.5 rounded-b-full overflow-hidden">
          <div
            className={`absolute inset-0 bg-gradient-to-r from-sky-400 via-indigo-500 via-60% to-pink-500 blur-md ${
              active ? 'opacity-95 animate-pulse scale-x-105' : 'opacity-65'
            } transition-all duration-300`}
          />
          <div className="absolute inset-x-2 top-0 h-[3px] rounded-full bg-gradient-to-r from-sky-300 via-violet-400 to-pink-400" />
        </div>
      </div>
    </div>
  );
};
