import React from 'react';
import { Mic, Maximize2, X, ScanEye, Check, Loader2 } from 'lucide-react';

export interface AssistStepItem {
  id: string;
  label: string;
  status: 'pending' | 'running' | 'done';
}

interface AssistOverlayProps {
  open: boolean;
  isListening: boolean;
  isSpeaking: boolean;
  isThinking?: boolean;
  isScreenBusy?: boolean;
  transcriptText: string;
  replyText?: string;
  statusLabel: string;
  steps?: AssistStepItem[];
  onMicTap: () => void;
  onSeeScreen?: () => void;
  onExpandFullApp: () => void;
  onClose: () => void;
}

/**
 * Compact floating Google-AI-Assistant-style bottom capsule (`rounded-full` pill)
 * with a sweeping cyan-indigo-violet-rose aurora glow hugging the bottom edge.
 * Stays open in hands-free continuous live conversation mode without revealing
 * the full app, and renders a slim step-by-step progress tray above the capsule
 * when chained commands execute.
 */
export const AssistOverlay: React.FC<AssistOverlayProps> = ({
  open,
  isListening,
  isSpeaking,
  isThinking = false,
  isScreenBusy = false,
  transcriptText,
  replyText,
  statusLabel,
  steps = [],
  onMicTap,
  onSeeScreen,
  onExpandFullApp,
  onClose,
}) => {
  if (!open) return null;

  const active = isListening || isSpeaking || isThinking || isScreenBusy;
  const displayCaption = (transcriptText || replyText || '').trim();
  const hasSteps = steps.length > 0;

  return (
    <div
      className="fixed inset-0 z-[120] flex flex-col justify-end bg-black/15 transition-opacity duration-200"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Xenosh Assistant Capsule"
    >
      <div
        className="relative w-full max-w-[540px] mx-auto px-3 pb-4 sm:pb-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Slim live step-by-step execution tray (only visible when multi-step commands run) */}
        {hasSteps && (
          <div className="mb-2 mx-2 rounded-2xl border border-indigo-400/25 bg-[#0b1220]/90 px-3.5 py-2 shadow-[0_6px_28px_rgba(15,23,42,0.55)] backdrop-blur-md">
            <div className="flex flex-col gap-1.5">
              {steps.map((step, idx) => (
                <div
                  key={step.id}
                  className="flex items-center gap-2 text-[12px] leading-tight"
                >
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full">
                    {step.status === 'done' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : step.status === 'running' ? (
                      <Loader2 className="h-3.5 w-3.5 text-sky-400 animate-spin" />
                    ) : (
                      <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
                    )}
                  </span>
                  <span
                    className={`truncate ${
                      step.status === 'done'
                        ? 'text-emerald-200/90'
                        : step.status === 'running'
                        ? 'text-white font-medium'
                        : 'text-slate-400'
                    }`}
                  >
                    Step {idx + 1}: {step.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Main floating bottom capsule */}
        <div className="relative overflow-hidden rounded-full border border-indigo-400/40 bg-[#0b1220]/92 backdrop-blur-xl shadow-[0_8px_38px_rgba(79,70,229,0.36)] pl-3.5 pr-2 py-2 flex items-center gap-2.5">
          {/* Glowing aurora top micro-border */}
          <div
            className={`pointer-events-none absolute inset-x-4 top-0 h-[1.5px] bg-gradient-to-r from-sky-400 via-indigo-400 to-pink-400 ${
              active ? 'opacity-100 animate-pulse' : 'opacity-50'
            }`}
          />

          {/* Pulsing Assistant orb dot */}
          <div className="relative flex h-8 w-8 shrink-0 items-center justify-center">
            <span
              className={`absolute inset-0 rounded-full bg-gradient-to-tr from-sky-400 via-indigo-500 to-pink-500 blur-[6px] transition-opacity duration-300 ${
                active ? 'opacity-80 animate-pulse' : 'opacity-40'
              }`}
            />
            <span
              className={`relative h-4 w-4 rounded-full bg-gradient-to-tr from-sky-300 via-violet-400 to-pink-400 transition-transform duration-300 ${
                isListening ? 'scale-110' : isSpeaking ? 'scale-105 animate-pulse' : 'scale-95'
              }`}
            />
          </div>

          {/* Compact two-line status + live caption */}
          <div className="min-w-0 flex-1 py-0.5">
            <div className="flex items-center gap-1.5">
              <span className="text-[10.5px] font-medium tracking-wide text-sky-300/95 truncate">
                {statusLabel}
              </span>
              {isThinking && (
                <Loader2 className="h-2.5 w-2.5 shrink-0 text-indigo-300 animate-spin" />
              )}
            </div>
            <p className="text-[13.5px] leading-snug text-white/95 truncate">
              {displayCaption || 'Boliye, main sun rahi hoon...'}
            </p>
          </div>

          {/* Compact capsule controls: See Screen, Live Mic, Expand, Close */}
          <div className="flex items-center gap-1 shrink-0">
            {onSeeScreen && (
              <button
                type="button"
                onClick={onSeeScreen}
                disabled={isScreenBusy}
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-all ${
                  isScreenBusy
                    ? 'bg-emerald-500/25 text-emerald-300 animate-pulse'
                    : 'bg-white/10 text-sky-200 hover:bg-white/20 hover:text-white'
                }`}
                title="Share current screen so Xenosh can see it"
                aria-label="See screen"
              >
                <ScanEye className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={onMicTap}
              className={`flex h-9 w-9 items-center justify-center rounded-full transition-all duration-200 ${
                isListening
                  ? 'bg-gradient-to-tr from-sky-500 via-indigo-500 to-pink-500 text-white shadow-[0_0_18px_rgba(99,102,241,0.75)] scale-105'
                  : 'bg-white/12 text-indigo-100 hover:bg-white/22'
              }`}
              aria-label={isListening ? 'Mute mic' : 'Resume listening'}
            >
              <Mic className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onExpandFullApp}
              className="flex h-8 w-8 items-center justify-center rounded-full text-slate-300 hover:text-white hover:bg-white/12 transition-colors"
              title="Open full Xenosh app"
              aria-label="Open full Xenosh app"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-full text-slate-300 hover:text-white hover:bg-white/12 transition-colors"
              aria-label="Close assistant capsule"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Sweeping bottom aurora glow underneath the capsule */}
        <div className="pointer-events-none relative mx-6 -mt-1 h-2.5 rounded-b-full overflow-hidden">
          <div
            className={`absolute inset-0 bg-gradient-to-r from-sky-400 via-indigo-500 via-60% to-pink-500 blur-md transition-all duration-300 ${
              active ? 'opacity-95 animate-pulse scale-x-105' : 'opacity-55'
            }`}
          />
        </div>
      </div>
    </div>
  );
};
