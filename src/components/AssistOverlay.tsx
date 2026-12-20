import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  Maximize2,
  Minimize2,
  X,
  Plus,
  CornerDownRight,
  ScanEye,
  Sparkles,
  CheckCircle2,
  Loader2,
  Send,
  FileText,
} from 'lucide-react';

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
  accessibilityEnabled?: boolean;
  accentColor?: string;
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

/**
 * Iconic sparkle-waveform live orb icon matching the Gemini-style dynamic overlay.
 */
const LiveSparkWaveform: React.FC<{ active: boolean; listening: boolean }> = ({
  active,
  listening,
}) => {
  const heights = [7, 14, 18, 12];
  const delays = ['0ms', '110ms', '220ms', '85ms'];
  return (
    <span className="relative inline-flex items-center justify-center h-6 w-6">
      <span className="inline-flex items-center gap-[2.5px]">
        {heights.map((px, i) => (
          <span
            key={i}
            className={`w-[2.5px] rounded-full transition-colors ${
              active ? 'xenosh-wave-bar' : ''
            } ${listening ? 'bg-sky-200' : 'bg-white'}`}
            style={{ height: `${px}px`, animationDelay: delays[i] }}
          />
        ))}
      </span>
      <Sparkles
        className={`absolute -top-0.5 -right-1 h-2.5 w-2.5 ${
          active ? 'text-sky-200 animate-pulse' : 'text-white/85'
        }`}
      />
    </span>
  );
};

/**
 * Floating bottom Dynamic-Orb / Rainbow-Aura Blur-Glass Assistant Capsule.
 * - Real-time color adapts automatically to Listening state, Accessibility status,
 *   and the user's active Appearance accent color.
 * - Shrinks with 1 tap into a draggable tiny circular floating Dynamic Orb ("chota gola")
 *   and expands right back on tap.
 */
export const AssistOverlay: React.FC<AssistOverlayProps> = ({
  open,
  isListening,
  isSpeaking,
  isThinking = false,
  isScreenBusy = false,
  accessibilityEnabled,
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
  const [isMiniOrb, setIsMiniOrb] = useState(false);
  const [draft, setDraft] = useState('');
  const [orbPos, setOrbPos] = useState<{ x: number; y: number } | null>(null);
  const [barSwipeOffset, setBarSwipeOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const barGestureRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const dragRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const orbRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      setIsMiniOrb(false);
      setShowTextInput(false);
      setBarSwipeOffset({ x: 0, y: 0 });
    }
  }, [open]);

  if (!open) return null;

  const active = isListening || isSpeaking || isThinking || isScreenBusy;
  const displayCaption = (transcriptText || replyText || '').trim();
  const hasSteps = steps.length > 0;

  // Choose live aura class dynamically from listening state, Accessibility status & Appearance palette
  const auraVariantClass = isListening
    ? 'xenosh-aura-listening'
    : accessibilityEnabled === true
    ? 'xenosh-aura-access-ok'
    : accessibilityEnabled === false
    ? 'xenosh-aura-access-off'
    : 'xenosh-aura-appearance';

  const handleTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned || !onSendText) return;
    onSendText(cleaned);
    setDraft('');
    setShowTextInput(false);
  };

  // Tiny draggable floating Dynamic Orb ("chota gola") mode
  if (isMiniOrb) {
    const orbStyle: React.CSSProperties = orbPos
      ? { left: `${orbPos.x}px`, top: `${orbPos.y}px` }
      : { right: '18px', bottom: '86px' };

    return (
      <div
        ref={orbRef}
        style={orbStyle}
        onPointerDown={(e) => {
          if (!orbRef.current) return;
          const r = orbRef.current.getBoundingClientRect();
          dragRef.current = {
            id: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            originX: r.left,
            originY: r.top,
            moved: false,
          };
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d || d.id !== e.pointerId) return;
          const dx = e.clientX - d.startX;
          const dy = e.clientY - d.startY;
          if (Math.abs(dx) > 4 || Math.abs(dy) > 4) d.moved = true;
          if (!d.moved) return;
          const maxX = Math.max(8, window.innerWidth - 68);
          const maxY = Math.max(12, window.innerHeight - 68);
          setOrbPos({
            x: Math.min(Math.max(8, d.originX + dx), maxX),
            y: Math.min(Math.max(12, d.originY + dy), maxY),
          });
        }}
        onPointerUp={(e) => {
          const d = dragRef.current;
          dragRef.current = null;
          e.currentTarget.releasePointerCapture?.(e.pointerId);
          if (d && !d.moved) {
            setIsMiniOrb(false);
          }
        }}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
        className="fixed z-[128] touch-none select-none cursor-grab active:cursor-grabbing xenosh-panel-enter"
        role="button"
        tabIndex={0}
        aria-label="Expand Xenosh orb"
        title="Tap to expand Xenosh assistant (drag to move)"
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') setIsMiniOrb(false);
        }}
      >
        <div className="relative h-[58px] w-[58px]">
          <div
            className={`xenosh-rainbow-halo ${active ? 'xenosh-rainbow-halo-active' : ''}`}
            aria-hidden="true"
          >
            <div
              className={`xenosh-rainbow-conic xenosh-mini-orb-ring ${auraVariantClass} ${
                active ? 'xenosh-rainbow-conic-fast' : ''
              }`}
            />
          </div>
          <div className="xenosh-mini-orb-shell h-full w-full">
            <div
              className={`xenosh-rainbow-conic xenosh-mini-orb-ring ${auraVariantClass} ${
                active ? 'xenosh-rainbow-conic-fast' : ''
              }`}
              aria-hidden="true"
            />
            <div className="xenosh-mini-orb-core relative z-[1] h-full w-full rounded-full flex items-center justify-center">
              <LiveSparkWaveform active={active} listening={isListening} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[120] flex flex-col justify-end bg-black/15 transition-opacity duration-200"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Xenosh Assistant Capsule"
    >
      <div
        className="relative w-full max-w-[540px] mx-auto px-3.5 pb-4 sm:pb-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Slim live step-by-step execution tray */}
        {hasSteps && (
          <div className="mb-2.5 mx-0.5 rounded-[22px] xenosh-liquid-glass px-4 py-3 xenosh-panel-enter">
            <div className="flex flex-col gap-1.5">
              {steps.map((step, idx) => (
                <div
                  key={step.id}
                  className="flex items-center gap-2.5 text-[12.5px] leading-snug"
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
                        ? 'text-emerald-200/95'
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

        {/* Quick-action chips (left) + Mini Orb / See Screen / Full App / Close controls (right) */}
        <div className="mb-2.5 flex items-end justify-between gap-2 px-0.5">
          <div className="flex flex-col items-start gap-2">
            {onSeeScreen && (
              <button
                type="button"
                onClick={onSeeScreen}
                disabled={isScreenBusy}
                className="xenosh-quick-chip inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-[13px] font-medium text-white/95 hover:bg-white/15 transition-colors disabled:opacity-60"
              >
                {isScreenBusy ? (
                  <Loader2 className="h-3.5 w-3.5 text-sky-300 animate-spin" />
                ) : (
                  <FileText className="h-3.5 w-3.5 text-white/85" />
                )}
                <span>Summarize screen</span>
              </button>
            )}
            {onSeeScreen && (
              <button
                type="button"
                onClick={onSeeScreen}
                disabled={isScreenBusy}
                className="xenosh-quick-chip inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-[13px] font-medium text-white/95 hover:bg-white/15 transition-colors disabled:opacity-60"
              >
                <CornerDownRight className="h-3.5 w-3.5 text-white/85" />
                <span>Ask about screen</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {onSeeScreen && (
              <button
                type="button"
                onClick={onSeeScreen}
                disabled={isScreenBusy}
                className="xenosh-quick-chip flex h-9 w-9 items-center justify-center rounded-full text-sky-200 hover:text-white transition-colors"
                title="See screen"
                aria-label="See screen"
              >
                <ScanEye className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsMiniOrb(true)}
              className="xenosh-quick-chip flex h-9 w-9 items-center justify-center rounded-full text-sky-200 hover:text-white transition-colors"
              title="Shrink to small floating orb"
              aria-label="Shrink to small floating orb"
            >
              <Minimize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onExpandFullApp}
              className="xenosh-quick-chip flex h-9 w-9 items-center justify-center rounded-full text-slate-200 hover:text-white transition-colors"
              title="Open full Xenosh app"
              aria-label="Open full Xenosh app"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="xenosh-quick-chip flex h-9 w-9 items-center justify-center rounded-full text-slate-200 hover:text-white transition-colors"
              aria-label="Close assistant capsule"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Dynamic State- & Appearance-Reactive Frosted Glass Pill (Swipe L/R -> Orb, Swipe Up -> Full App) */}
        <div
          className="relative touch-pan-y select-none transition-transform duration-150 ease-out"
          style={{
            transform: `translate3d(${barSwipeOffset.x}px, ${barSwipeOffset.y}px, 0) scale(${
              Math.abs(barSwipeOffset.x) > 12 || Math.abs(barSwipeOffset.y) > 12 ? 0.97 : 1
            })`,
          }}
          onPointerDown={(e) => {
            if ((e.target as HTMLElement)?.closest('input')) return;
            barGestureRef.current = {
              id: e.pointerId,
              startX: e.clientX,
              startY: e.clientY,
              moved: false,
            };
          }}
          onPointerMove={(e) => {
            const g = barGestureRef.current;
            if (!g || g.id !== e.pointerId) return;
            const dx = e.clientX - g.startX;
            const dy = e.clientY - g.startY;
            if (Math.abs(dx) > 10 || Math.abs(dy) > 10) g.moved = true;
            if (!g.moved) return;
            setBarSwipeOffset({
              x: Math.max(-72, Math.min(72, dx * 0.55)),
              y: Math.max(-68, Math.min(18, dy * 0.55)),
            });
          }}
          onPointerUp={(e) => {
            const g = barGestureRef.current;
            barGestureRef.current = null;
            setBarSwipeOffset({ x: 0, y: 0 });
            if (!g || g.id !== e.pointerId) return;
            const dx = e.clientX - g.startX;
            const dy = e.clientY - g.startY;
            if (Math.abs(dx) >= 56 && Math.abs(dx) > Math.abs(dy)) {
              setIsMiniOrb(true);
            } else if (dy <= -56 && Math.abs(dy) > Math.abs(dx)) {
              onExpandFullApp();
            }
          }}
          onPointerCancel={() => {
            barGestureRef.current = null;
            setBarSwipeOffset({ x: 0, y: 0 });
          }}
        >
          {/* Seamless perimeter edge-glow halo hugging the pill */}
          <div
            className={`xenosh-rainbow-halo ${active ? 'xenosh-rainbow-halo-active' : ''}`}
            aria-hidden="true"
          >
            <div
              className={`xenosh-rainbow-conic ${auraVariantClass} ${
                active ? 'xenosh-rainbow-conic-fast' : ''
              }`}
            />
          </div>

          {/* Crisp 1.5px glowing glass rim */}
          <div className="xenosh-rainbow-shell">
            <div
              className={`xenosh-rainbow-conic ${auraVariantClass} ${
                active ? 'xenosh-rainbow-conic-fast' : ''
              }`}
              aria-hidden="true"
            />

            {/* Transparent frosted blur-glass capsule body matching app interior */}
            <div className="xenosh-blur-pill px-3.5 pt-2 pb-2.5">
              {/* Centered top grab handle (tap/click to shrink into floating orb!) */}
              <button
                type="button"
                onClick={() => setIsMiniOrb(true)}
                className="w-full flex justify-center pb-1.5"
                title="Shrink to mini orb"
                aria-label="Shrink to mini orb"
              >
                <span className="h-[3.5px] w-9 rounded-full bg-white/40 hover:bg-white/65 transition-colors" />
              </button>

              {showTextInput && onSendText ? (
                <form
                  onSubmit={handleTextSubmit}
                  className="flex items-center gap-2 min-h-[42px]"
                >
                  <button
                    type="button"
                    onClick={() => setShowTextInput(false)}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
                    aria-label="Close text input"
                  >
                    <X className="h-4 w-4" />
                  </button>
                  <input
                    type="text"
                    autoFocus
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Ask Xenosh..."
                    className="flex-1 min-w-0 bg-transparent text-[15px] text-white placeholder:text-slate-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!draft.trim()}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 text-white disabled:opacity-35 transition-colors"
                    aria-label="Send command"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              ) : (
                <div className="flex items-center gap-2 min-h-[42px]">
                  <button
                    type="button"
                    onClick={() => {
                      if (onSendText) {
                        setShowTextInput(true);
                      } else if (onSeeScreen) {
                        onSeeScreen();
                      }
                    }}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/85 hover:text-white hover:bg-white/10 transition-colors"
                    title="Type a task or question"
                    aria-label="Type a task or question"
                  >
                    <Plus className="h-5 w-5 stroke-[1.75]" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (onSendText) setShowTextInput(true);
                    }}
                    className="min-w-0 flex-1 text-left py-0.5"
                  >
                    <p
                      className={`text-[15px] leading-snug truncate ${
                        displayCaption ? 'text-white/95' : 'text-slate-300/80'
                      }`}
                    >
                      {displayCaption || 'Ask Xenosh'}
                    </p>
                    {(active || displayCaption) && (
                      <p className="text-[10.5px] tracking-wide text-sky-200/85 truncate flex items-center gap-1">
                        {isThinking && (
                          <Loader2 className="h-2.5 w-2.5 shrink-0 animate-spin text-sky-300" />
                        )}
                        <span>{statusLabel}</span>
                      </p>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={onMicTap}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                      isListening
                        ? 'bg-sky-400/20 text-sky-200'
                        : 'text-white/85 hover:text-white hover:bg-white/10'
                    }`}
                    aria-label={isListening ? 'Pause microphone' : 'Start listening'}
                    title={isListening ? 'Pause microphone' : 'Start listening'}
                  >
                    <Mic className="h-[19px] w-[19px]" />
                  </button>

                  <button
                    type="button"
                    onClick={onMicTap}
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-all ${
                      active
                        ? 'bg-white/14 shadow-[0_0_16px_rgba(56,189,248,0.4)]'
                        : 'hover:bg-white/10'
                    }`}
                    aria-label="Toggle live voice orb"
                    title="Toggle live voice orb"
                  >
                    <LiveSparkWaveform active={active} listening={isListening} />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
