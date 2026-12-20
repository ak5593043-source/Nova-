import React, { useState } from 'react';
import { Mic, Maximize2, X, ScanEye, CheckCircle2, Loader2, Keyboard, Send } from 'lucide-react';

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
  onSendText?: (text: string) => void;
  onExpandFullApp: () => void;
  onClose: () => void;
}

const CapsuleWaveform: React.FC<{ active: boolean; violet?: boolean }> = ({ active, violet }) => {
  const heights = [0.45, 0.92, 0.65, 1.0, 0.5];
  const delays = ['0ms', '100ms', '200ms', '75ms', '165ms'];
  return (
    <span className="inline-flex items-center gap-[2px] h-4" aria-hidden="true">
      {heights.map((h, i) => (
        <span
          key={i}
          className={`w-[2.5px] rounded-full ${active ? 'xenosh-wave-bar' : 'opacity-45'} ${
            violet ? 'bg-violet-300' : 'bg-sky-300'
          }`}
          style={{ height: `${Math.round(h * 14)}px`, animationDelay: delays[i] }}
        />
      ))}
    </span>
  );
};

/**
 * Compact floating Liquid Glass bottom capsule (`rounded-full` pill)
 * with translucent dark glass, real backdrop blur, electric blue & violet ambient glow,
 * animated voice waveform during listening, optional inline text input, and slim step tray.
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
  onSendText,
  onExpandFullApp,
  onClose,
}) => {
  const [showTextInput, setShowTextInput] = useState(false);
  const [draft, setDraft] = useState('');

  if (!open) return null;

  const active = isListening || isSpeaking || isThinking || isScreenBusy;
  const displayCaption = (transcriptText || replyText || '').trim();
  const hasSteps = steps.length > 0;

  const handleTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned || !onSendText) return;
    onSendText(cleaned);
    setDraft('');
    setShowTextInput(false);
  };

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
        {/* Slim live step-by-step execution tray */}
        {hasSteps && (
          <div className="mb-2 mx-1.5 rounded-[20px] xenosh-liquid-glass px-3.5 py-2.5 xenosh-panel-enter">
            <div className="flex flex-col gap-1.5">
              {steps.map((step, idx) => (
                <div
                  key={step.id}
                  className="flex items-center gap-2 text-[12px] leading-tight"
                >
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full">
                    {step.status === 'done' ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    ) : step.status === 'running' ? (
                      <Loader2 className="h-3.5 w-3.5 text-sky-300 animate-spin" />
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

        {/* Optional inline Liquid Glass text input bar */}
        {showTextInput && onSendText && (
          <form
            onSubmit={handleTextSubmit}
            className="mb-2 mx-1 flex items-center gap-1.5 rounded-full xenosh-liquid-capsule pl-3.5 pr-1.5 py-1.5 xenosh-panel-enter"
          >
            <input
              type="text"
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Type a command or question..."
              className="flex-1 min-w-0 bg-transparent text-[13px] text-white placeholder:text-slate-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-sky-500 to-violet-500 text-white disabled:opacity-40 transition-opacity"
              aria-label="Send message"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        )}

        {/* Main floating bottom Liquid Glass capsule */}
        <div className="xenosh-liquid-capsule relative overflow-hidden rounded-full pl-3.5 pr-2 py-2 flex items-center gap-2.5">
          {/* Subtle animated ambient blue/violet glow inside capsule */}
          <div className="pointer-events-none xenosh-liquid-aura absolute inset-0 rounded-full" />

          {/* Animated top response beam */}
          <div className="pointer-events-none absolute inset-x-5 top-0 h-[1.5px] overflow-hidden rounded-full bg-white/10">
            {active ? (
              <div className="xenosh-response-beam" />
            ) : (
              <div className="h-full w-full bg-gradient-to-r from-sky-400/50 via-violet-400/50 to-sky-400/50" />
            )}
          </div>

          {/* Pulsing orb or live voice waveform */}
          <div className="relative flex h-8 w-8 shrink-0 items-center justify-center">
            {isListening || isSpeaking ? (
              <CapsuleWaveform active violet={isSpeaking && !isListening} />
            ) : (
              <>
                <span
                  className={`absolute inset-0 rounded-full bg-gradient-to-tr from-sky-400 via-indigo-500 to-violet-500 blur-[7px] transition-opacity duration-300 ${
                    active ? 'opacity-85 animate-pulse' : 'opacity-45'
                  }`}
                />
                <span
                  className={`relative h-4 w-4 rounded-full bg-gradient-to-tr from-sky-300 via-indigo-400 to-violet-400 transition-transform duration-300 ${
                    active ? 'scale-105' : 'scale-95'
                  }`}
                />
              </>
            )}
          </div>

          {/* Compact two-line status + live caption */}
          <div className="relative min-w-0 flex-1 py-0.5">
            <div className="flex items-center gap-1.5">
              <span className="text-[10.5px] font-medium tracking-wide text-sky-200 truncate">
                {statusLabel}
              </span>
              {isThinking && (
                <Loader2 className="h-2.5 w-2.5 shrink-0 text-violet-300 animate-spin" />
              )}
            </div>
            <p className="text-[13.5px] leading-snug text-white/95 truncate">
              {displayCaption || 'Boliye, main sun rahi hoon...'}
            </p>
          </div>

          {/* Touch-friendly capsule controls */}
          <div className="relative flex items-center gap-1 shrink-0">
            {onSendText && (
              <button
                type="button"
                onClick={() => setShowTextInput((prev) => !prev)}
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                  showTextInput
                    ? 'bg-sky-500/30 text-sky-100'
                    : 'bg-white/10 text-slate-200 hover:bg-white/20 hover:text-white'
                }`}
                title="Type a command"
                aria-label="Toggle text input"
              >
                <Keyboard className="h-3.5 w-3.5" />
              </button>
            )}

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
                  ? 'bg-gradient-to-tr from-sky-500 via-indigo-500 to-violet-500 text-white shadow-[0_0_20px_rgba(56,189,248,0.65)] scale-105'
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

        {/* Electric blue & violet bottom ambient glow */}
        <div className="pointer-events-none relative mx-6 -mt-1 h-3 rounded-b-full overflow-hidden">
          <div
            className={`absolute inset-0 bg-gradient-to-r from-sky-400 via-indigo-500 to-violet-500 blur-md transition-all duration-300 ${
              active ? 'opacity-90 animate-pulse scale-x-105' : 'opacity-50'
            }`}
          />
        </div>
      </div>
    </div>
  );
};
