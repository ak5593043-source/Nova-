import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pause,
  Play,
  OctagonX,
  CheckCircle2,
  X,
  ShieldAlert,
  Loader2,
  Eye,
  Brain,
  Zap,
  ChevronDown,
  ChevronUp,
  Minimize2,
  Maximize2,
  GripVertical,
  Mic,
  Send,
  RotateCcw,
  Settings,
  ShieldCheck,
  AlertTriangle,
  Circle,
} from 'lucide-react';

export interface AgentStepEntry {
  id: string;
  step: number;
  phase: string;
  tool: string;
  summary: string;
  status: 'pending' | 'running' | 'done' | 'error';
}

export interface AgentPendingConfirmation {
  summary: string;
  target?: string;
  preview?: string;
  reason?: string;
}

export interface AgentLiveState {
  status: 'idle' | 'running' | 'paused' | 'awaiting_confirmation' | 'done' | 'stopped' | 'error';
  phase?: string;
  goal?: string;
  message?: string;
  progressPct?: number;
  steps?: AgentStepEntry[];
  pendingConfirmation?: AgentPendingConfirmation;
}

interface AgentControlBarProps {
  state: AgentLiveState;
  onPause: () => void;
  onResume: () => void;
  onEmergencyStop: () => void;
  onConfirm: (approved: boolean) => void;
  onDismiss: () => void;
  isListening?: boolean;
  isSpeaking?: boolean;
  onMicTap?: () => void;
  onSendCommand?: (command: string) => void;
  onRetry?: () => void;
  onOpenAccessibilitySettings?: () => void;
  onOpenAppInfo?: () => void;
  accessibilityEnabled?: boolean;
  showConsent?: boolean;
  onAcceptConsent?: () => void;
  onDismissConsent?: () => void;
}

interface WorkflowStage {
  key: string;
  label: string;
  status: 'done' | 'current' | 'pending' | 'error';
  detail?: string;
}

const PHASE_META: Record<string, { label: string; icon: React.ReactNode }> = {
  observe: { label: 'Observe', icon: <Eye className="h-3.5 w-3.5 text-sky-300" /> },
  plan: { label: 'Plan', icon: <Brain className="h-3.5 w-3.5 text-violet-300" /> },
  show: { label: 'Show Steps', icon: <ShieldCheck className="h-3.5 w-3.5 text-cyan-300" /> },
  confirm: { label: 'User Approval', icon: <ShieldAlert className="h-3.5 w-3.5 text-amber-300" /> },
  act: { label: 'Execute', icon: <Zap className="h-3.5 w-3.5 text-sky-300" /> },
  verify: { label: 'Verify', icon: <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" /> },
  paused: { label: 'Paused', icon: <Pause className="h-3.5 w-3.5 text-amber-300" /> },
  blocked: { label: 'Blocked', icon: <ShieldAlert className="h-3.5 w-3.5 text-rose-300" /> },
  cancelled: { label: 'Cancelled', icon: <OctagonX className="h-3.5 w-3.5 text-slate-300" /> },
  error: { label: 'Error', icon: <AlertTriangle className="h-3.5 w-3.5 text-rose-300" /> },
  done: { label: 'Completed', icon: <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" /> },
};

const BASE_WORKFLOW: Array<{ key: string; label: string }> = [
  { key: 'observe', label: 'Observe screen state' },
  { key: 'plan', label: 'Plan next safe step' },
  { key: 'show', label: 'Show steps to user' },
  { key: 'confirm', label: 'User approval if sensitive' },
  { key: 'act', label: 'Execute approved action' },
  { key: 'verify', label: 'Verify screen result' },
  { key: 'complete', label: 'Task completed' },
];

const WORKFLOW_ORDER = ['observe', 'plan', 'show', 'confirm', 'act', 'verify', 'complete'];

function deriveWorkflowStages(state: AgentLiveState): WorkflowStage[] {
  const phase = (state.phase || '').toLowerCase();
  const status = state.status;
  const steps = state.steps || [];

  let activeIdx = 0;
  if (status === 'done') {
    activeIdx = WORKFLOW_ORDER.length;
  } else if (phase === 'observe') {
    activeIdx = 0;
  } else if (phase === 'plan') {
    activeIdx = 1;
  } else if (phase === 'show') {
    activeIdx = 2;
  } else if (status === 'awaiting_confirmation' || phase === 'confirm') {
    activeIdx = 3;
  } else if (phase === 'act') {
    activeIdx = 4;
  } else if (phase === 'verify') {
    activeIdx = 5;
  } else if (steps.length > 0) {
    activeIdx = 4;
  }

  const hasError = status === 'error' || phase === 'blocked' || phase === 'error';
  const latestAction = steps.length > 0 ? steps[steps.length - 1] : undefined;

  return BASE_WORKFLOW.map((item, idx) => {
    if (status === 'done') {
      return {
        ...item,
        status: 'done' as const,
        detail: idx === BASE_WORKFLOW.length - 1 ? state.message : undefined,
      };
    }
    if (hasError && idx === activeIdx) {
      return { ...item, status: 'error' as const, detail: state.message };
    }
    if (idx < activeIdx) {
      return { ...item, status: 'done' as const };
    }
    if (idx === activeIdx) {
      return {
        ...item,
        status: 'current' as const,
        detail: state.message || latestAction?.summary,
      };
    }
    return { ...item, status: 'pending' as const };
  });
}

function computeHonestProgress(state: AgentLiveState, stages: WorkflowStage[]): number {
  if (state.status === 'done') return 100;
  if (typeof state.progressPct === 'number' && Number.isFinite(state.progressPct)) {
    return Math.max(0, Math.min(99, Math.round(state.progressPct)));
  }
  const doneStages = stages.filter((s) => s.status === 'done').length;
  const basePct = Math.round((doneStages / stages.length) * 100);
  // Never falsely report 100% until status is genuinely 'done'
  return Math.max(state.status === 'running' ? 6 : 0, Math.min(95, basePct));
}

const VoiceWaveform: React.FC<{ active: boolean; violet?: boolean }> = ({ active, violet }) => {
  const heights = [0.45, 0.9, 0.65, 1.0, 0.55];
  const delays = ['0ms', '110ms', '220ms', '90ms', '180ms'];
  return (
    <span className="inline-flex items-center gap-[2.5px] h-4" aria-hidden="true">
      {heights.map((h, i) => (
        <span
          key={i}
          className={`w-[2.5px] rounded-full transition-opacity duration-150 ${
            active ? 'xenosh-wave-bar' : 'opacity-40'
          } ${violet ? 'bg-violet-300' : 'bg-sky-300'}`}
          style={{
            height: `${Math.round(h * 14)}px`,
            animationDelay: delays[i],
          }}
        />
      ))}
    </span>
  );
};

/**
 * Premium Liquid Glass Upper-Left Floating Live Task Tracker.
 * - Positioned near the upper-left edge so center/bottom app controls stay clear.
 * - Drag-to-reposition, Expand/Collapse, Minimize to small capsule, Close.
 * - Honest OBSERVE → PLAN → SHOW STEPS → USER APPROVAL → EXECUTE → VERIFY → COMPLETE
 *   progress synced strictly to real Android task state (never fakes completion).
 * - Explicit Accessibility disclosure & user consent card with legitimate Android 16 guidance.
 */
export const AgentControlBar: React.FC<AgentControlBarProps> = ({
  state,
  onPause,
  onResume,
  onEmergencyStop,
  onConfirm,
  onDismiss,
  isListening = false,
  isSpeaking = false,
  onMicTap,
  onSendCommand,
  onRetry,
  onOpenAccessibilitySettings,
  onOpenAppInfo,
  accessibilityEnabled = true,
  showConsent = false,
  onAcceptConsent,
  onDismissConsent,
}) => {
  const [viewMode, setViewMode] = useState<'expanded' | 'collapsed' | 'minimized'>('expanded');
  const [commandInput, setCommandInput] = useState('');
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const visible = Boolean(showConsent || (state && state.status !== 'idle'));

  useEffect(() => {
    if (showConsent || state.status === 'awaiting_confirmation' || state.status === 'error') {
      setViewMode('expanded');
    }
  }, [showConsent, state.status]);

  useEffect(() => {
    const onResize = () => {
      setPos((prev) => {
        if (!prev || !panelRef.current) return prev;
        const rect = panelRef.current.getBoundingClientRect();
        const maxX = Math.max(8, window.innerWidth - rect.width - 8);
        const maxY = Math.max(12, window.innerHeight - rect.height - 12);
        return {
          x: Math.min(Math.max(8, prev.x), maxX),
          y: Math.min(Math.max(12, prev.y), maxY),
        };
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const stages = useMemo(() => deriveWorkflowStages(state), [state]);
  const progressPct = useMemo(() => computeHonestProgress(state, stages), [state, stages]);
  const completedStages = stages.filter((s) => s.status === 'done');
  const pendingStages = stages.filter((s) => s.status === 'pending');
  const currentStage = stages.find((s) => s.status === 'current' || s.status === 'error');

  if (!visible) return null;

  const isRunning = state.status === 'running';
  const isPaused = state.status === 'paused';
  const isConfirming =
    state.status === 'awaiting_confirmation' && Boolean(state.pendingConfirmation);
  const isFinished =
    state.status === 'done' || state.status === 'stopped' || state.status === 'error';
  const isError = state.status === 'error' || state.phase === 'blocked';
  const isBusyVisual = isRunning || isSpeaking || isListening;
  const phaseInfo = PHASE_META[state.phase || ''] || {
    label: state.status === 'error' ? 'Error' : state.status === 'done' ? 'Completed' : 'Ready',
    icon: isRunning ? (
      <Loader2 className="h-3.5 w-3.5 text-sky-300 animate-spin" />
    ) : (
      <ShieldCheck className="h-3.5 w-3.5 text-sky-300" />
    ),
  };

  const handleDragStart = (e: React.PointerEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, input, textarea')) return;
    if (!panelRef.current) return;
    const rect = panelRef.current.getBoundingClientRect();
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handleDragMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !panelRef.current) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.moved = true;
    if (!drag.moved) return;
    const rect = panelRef.current.getBoundingClientRect();
    const maxX = Math.max(8, window.innerWidth - rect.width - 8);
    const maxY = Math.max(12, window.innerHeight - rect.height - 12);
    setPos({
      x: Math.min(Math.max(8, drag.originX + dx), maxX),
      y: Math.min(Math.max(12, drag.originY + dy), maxY),
    });
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    }
  };

  const handleSubmitCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commandInput.trim();
    if (!trimmed || !onSendCommand) return;
    onSendCommand(trimmed);
    setCommandInput('');
  };

  const positionStyle: React.CSSProperties = pos
    ? { left: `${pos.x}px`, top: `${pos.y}px` }
    : { left: '12px', top: 'calc(max(env(safe-area-inset-top, 0px), var(--nova-status-bar-top, 0px)) + 56px)' };

  const handleClosePanel = () => {
    if (showConsent && onDismissConsent) {
      onDismissConsent();
    } else if (isRunning || isPaused || isConfirming) {
      setViewMode('minimized');
    } else {
      onDismiss();
    }
  };

  // Mode 1: Minimized tiny floating capsule (upper-left draggable)
  if (viewMode === 'minimized') {
    return (
      <div
        ref={panelRef}
        style={positionStyle}
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        onPointerCancel={handleDragEnd}
        onDoubleClick={() => setPos(null)}
        className="fixed z-[125] touch-none select-none xenosh-panel-enter"
        role="region"
        aria-label="Xenosh minimized live task tracker"
      >
        <div className="xenosh-liquid-capsule relative overflow-hidden rounded-full pl-2.5 pr-1.5 py-1.5 flex items-center gap-2 text-white">
          <span className="pointer-events-none xenosh-liquid-aura absolute inset-0 rounded-full" />
          <div className="relative flex items-center gap-2">
            {isListening || isSpeaking ? (
              <VoiceWaveform active violet={isSpeaking && !isListening} />
            ) : (
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  isError
                    ? 'bg-rose-400'
                    : state.status === 'done'
                    ? 'bg-emerald-400'
                    : 'bg-sky-400 animate-pulse'
                }`}
              />
            )}
            <span className="text-[11.5px] font-semibold tabular-nums text-sky-100">
              {showConsent ? 'Consent' : `${progressPct}%`}
            </span>
            <button
              type="button"
              onClick={() => setViewMode('expanded')}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-sky-100 transition-colors"
              aria-label="Expand task tracker"
              title="Expand task tracker"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            {(isRunning || isPaused || isConfirming) && (
              <button
                type="button"
                onClick={onEmergencyStop}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-rose-500/85 hover:bg-rose-500 text-white transition-colors"
                aria-label="Emergency stop"
                title="Emergency stop"
              >
                <OctagonX className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={panelRef}
      style={positionStyle}
      className="fixed z-[125] w-[min(324px,calc(100vw-24px))] max-h-[calc(100dvh-110px)] flex flex-col xenosh-panel-enter"
      role="region"
      aria-live="polite"
      aria-label="Xenosh Live Task Tracker"
    >
      <div className="xenosh-liquid-glass relative overflow-hidden rounded-[22px] text-white flex flex-col max-h-[calc(100dvh-110px)]">
        {/* Soft electric blue & violet ambient glow layer */}
        <div className="pointer-events-none xenosh-liquid-aura absolute -inset-6" />

        {/* Subtle animated top specular edge */}
        <div className="pointer-events-none relative h-[1.5px] w-full overflow-hidden bg-white/10">
          {isBusyVisual ? (
            <div className="xenosh-response-beam" />
          ) : (
            <div
              className="h-full bg-gradient-to-r from-sky-400/70 via-violet-400/70 to-emerald-400/70 transition-[width] duration-300"
              style={{ width: `${showConsent ? 100 : progressPct}%` }}
            />
          )}
        </div>

        {/* Draggable header bar */}
        <div
          onPointerDown={handleDragStart}
          onPointerMove={handleDragMove}
          onPointerUp={handleDragEnd}
          onPointerCancel={handleDragEnd}
          onDoubleClick={() => setPos(null)}
          className="relative flex items-center justify-between gap-1.5 px-3 pt-2.5 pb-2 cursor-grab active:cursor-grabbing touch-none select-none"
        >
          <div className="flex items-center gap-2 min-w-0">
            <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-400/80" />
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 border border-white/15">
              {showConsent ? (
                <ShieldCheck className="h-3.5 w-3.5 text-sky-300" />
              ) : (
                phaseInfo.icon
              )}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-sky-200/95">
                <span className="truncate">
                  {showConsent ? 'Access Disclosure' : phaseInfo.label}
                </span>
                {!showConsent && (
                  <>
                    <span className="text-slate-500">·</span>
                    <span className="tabular-nums text-white">{progressPct}%</span>
                  </>
                )}
              </div>
              <p className="text-[12px] text-slate-200/90 truncate leading-tight">
                {showConsent
                  ? 'Explicit consent required'
                  : state.goal || state.message || 'Live task monitor'}
              </p>
            </div>
          </div>

          {/* Window controls */}
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                setViewMode((prev) => (prev === 'collapsed' ? 'expanded' : 'collapsed'))
              }
              className="flex h-7 w-7 items-center justify-center rounded-full text-slate-300 hover:text-white hover:bg-white/12 transition-colors"
              aria-label={viewMode === 'collapsed' ? 'Expand steps' : 'Collapse steps'}
              title={viewMode === 'collapsed' ? 'Expand steps' : 'Collapse steps'}
            >
              {viewMode === 'collapsed' ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('minimized')}
              className="flex h-7 w-7 items-center justify-center rounded-full text-slate-300 hover:text-white hover:bg-white/12 transition-colors"
              aria-label="Minimize to capsule"
              title="Minimize to capsule"
            >
              <Minimize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleClosePanel}
              className="flex h-7 w-7 items-center justify-center rounded-full text-slate-300 hover:text-white hover:bg-white/12 transition-colors"
              aria-label={isRunning || isPaused ? 'Hide task tracker' : 'Close task tracker'}
              title={isRunning || isPaused ? 'Hide task tracker' : 'Close task tracker'}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Progress track & live action readout */}
        {!showConsent && (
          <div className="relative px-3 pb-2">
            <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full rounded-full transition-[width] duration-300 ${
                  isError
                    ? 'bg-gradient-to-r from-rose-500 to-amber-400'
                    : state.status === 'done'
                    ? 'bg-gradient-to-r from-emerald-400 to-sky-400'
                    : 'bg-gradient-to-r from-sky-400 via-indigo-400 to-violet-400'
                }`}
                style={{ width: `${progressPct}%` }}
              />
              {isRunning && <div className="xenosh-response-beam opacity-70" />}
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-300">
              <span className="truncate">
                {state.message || currentStage?.label || 'Syncing live state...'}
              </span>
              {(isListening || isSpeaking) && (
                <VoiceWaveform active violet={isSpeaking && !isListening} />
              )}
            </div>
          </div>
        )}

        {/* Expanded body: Consent Disclosure, Confirmation Gate, Workflow Steps & Action Log */}
        {viewMode === 'expanded' && (
          <div className="relative flex-1 overflow-y-auto px-3 pb-2.5 space-y-2.5 border-t border-white/10 pt-2.5">
            {/* Explicit Accessibility Disclosure & User Consent */}
            {showConsent && (
              <div className="space-y-2.5 text-[12px] text-slate-200 leading-relaxed">
                <p className="font-medium text-white">
                  Allow screen-reading only for tasks you start?
                </p>
                <ul className="space-y-1.5 text-[11.5px] text-slate-300">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400 mt-0.5" />
                    <span>Reads visible screen layout solely while an active task runs.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400 mt-0.5" />
                    <span>Zero hidden monitoring when idle; live Stop notification always visible.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-sky-300 mt-0.5" />
                    <span>
                      Passwords, PINs, OTPs, banking, UPI, and authentication screens are strictly blocked.
                    </span>
                  </li>
                </ul>
                <div className="rounded-xl border border-sky-400/25 bg-sky-500/10 px-2.5 py-2 text-[11px] text-sky-100/95">
                  On Android 16 (sideloaded APK), if Xenosh shows
                  <span className="font-medium text-white"> “Controlled by Restricted Setting”</span>:
                  <span className="block mt-1 font-medium text-white">
                    1. Open App Info → tap ⋮ → Allow restricted settings
                  </span>
                  <span className="block mt-0.5 text-sky-200/85">
                    2. Return to Accessibility → turn Xenosh on manually.
                  </span>
                  {onOpenAppInfo && (
                    <button
                      type="button"
                      onClick={onOpenAppInfo}
                      className="mt-2 w-full min-h-[36px] rounded-lg bg-white/12 hover:bg-white/20 text-[11.5px] font-medium text-white transition-colors"
                    >
                      Step 1: Open Xenosh App Info (⋮)
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2 pt-0.5">
                  {onDismissConsent && (
                    <button
                      type="button"
                      onClick={onDismissConsent}
                      className="flex-1 min-h-[40px] rounded-xl bg-white/10 hover:bg-white/18 text-[12px] font-medium text-slate-100 transition-colors"
                    >
                      Not now
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (accessibilityEnabled) {
                        onAcceptConsent?.();
                      } else if (onOpenAccessibilitySettings) {
                        onAcceptConsent?.();
                        onOpenAccessibilitySettings();
                      } else {
                        onAcceptConsent?.();
                      }
                    }}
                    className="flex-1 min-h-[40px] rounded-xl bg-gradient-to-r from-sky-500 to-violet-500 hover:from-sky-400 hover:to-violet-400 text-[12px] font-semibold text-white transition-opacity"
                  >
                    {accessibilityEnabled ? 'Agree & Continue' : 'Agree & Open Settings'}
                  </button>
                </div>
              </div>
            )}

            {/* Mandatory User Confirmation Gate */}
            {!showConsent && isConfirming && state.pendingConfirmation && (
              <div className="rounded-2xl border border-amber-400/40 bg-amber-500/12 p-2.5">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-amber-300 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-semibold text-amber-100">
                      Approval required
                    </p>
                    <p className="text-[11.5px] text-amber-50/90 mt-0.5 leading-snug">
                      {state.pendingConfirmation.summary}
                    </p>
                    {state.pendingConfirmation.preview && (
                      <p className="mt-1.5 rounded-lg bg-black/35 px-2 py-1 text-[11px] text-slate-200 break-words">
                        “{state.pendingConfirmation.preview}”
                      </p>
                    )}
                  </div>
                </div>
                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onConfirm(false)}
                    className="flex-1 min-h-[38px] rounded-xl bg-white/10 hover:bg-white/20 text-[12px] font-medium text-slate-100 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => onConfirm(true)}
                    className="flex-1 min-h-[38px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[12px] font-semibold text-slate-950 transition-colors"
                  >
                    Approve
                  </button>
                </div>
              </div>
            )}

            {/* Real-time workflow stages: Completed, Active, Pending */}
            {!showConsent && (
              <div className="space-y-2">
                {completedStages.length > 0 && (
                  <div className="space-y-1">
                    {completedStages.map((stage) => (
                      <div
                        key={stage.key}
                        className="flex items-center gap-2 text-[11.5px] text-emerald-200/90"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        <span className="truncate">{stage.label}</span>
                      </div>
                    ))}
                  </div>
                )}

                {currentStage && (
                  <div
                    className={`rounded-xl border px-2.5 py-2 flex items-start gap-2 ${
                      currentStage.status === 'error'
                        ? 'border-rose-400/40 bg-rose-500/12 text-rose-100'
                        : 'border-sky-400/40 bg-sky-500/12 text-white'
                    }`}
                  >
                    {currentStage.status === 'error' ? (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-300 mt-0.5" />
                    ) : isRunning ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 text-sky-300 animate-spin mt-0.5" />
                    ) : (
                      <Pause className="h-3.5 w-3.5 shrink-0 text-amber-300 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-semibold leading-tight">
                        {currentStage.label}
                      </p>
                      {currentStage.detail && (
                        <p className="text-[11px] text-slate-200/85 mt-0.5 break-words leading-snug">
                          {currentStage.detail}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {pendingStages.length > 0 && (
                  <div className="pt-1 border-t border-white/10 space-y-1">
                    <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                      Pending
                    </p>
                    {pendingStages.map((stage) => (
                      <div
                        key={stage.key}
                        className="flex items-center gap-2 text-[11px] text-slate-400"
                      >
                        <Circle className="h-3 w-3 shrink-0 text-slate-500/80" />
                        <span className="truncate">{stage.label}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Concrete executed Android actions */}
                {state.steps && state.steps.length > 0 && (
                  <div className="pt-1.5 border-t border-white/10 space-y-1">
                    <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                      Actions ({state.steps.filter((s) => s.status === 'done').length}/{state.steps.length})
                    </p>
                    <div className="max-h-24 overflow-y-auto space-y-1 pr-0.5">
                      {state.steps.slice(-5).map((st) => (
                        <div key={st.id} className="flex items-center gap-1.5 text-[11px]">
                          {st.status === 'done' ? (
                            <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400" />
                          ) : st.status === 'error' ? (
                            <AlertTriangle className="h-3 w-3 shrink-0 text-rose-400" />
                          ) : (
                            <Loader2 className="h-3 w-3 shrink-0 text-sky-300 animate-spin" />
                          )}
                          <span className="tabular-nums text-slate-400 shrink-0">
                            {st.step}.
                          </span>
                          <span className="truncate text-slate-200">{st.summary}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Error recovery options */}
                {isError && (onRetry || onOpenAccessibilitySettings || onOpenAppInfo) && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {onRetry && (
                      <button
                        type="button"
                        onClick={onRetry}
                        className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/12 hover:bg-white/20 text-[11.5px] font-medium text-white transition-colors"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Retry</span>
                      </button>
                    )}
                    {onOpenAppInfo && !accessibilityEnabled && (
                      <button
                        type="button"
                        onClick={onOpenAppInfo}
                        className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-violet-500/22 hover:bg-violet-500/32 border border-violet-400/35 text-[11.5px] font-medium text-violet-100 transition-colors"
                      >
                        <Settings className="h-3.5 w-3.5" />
                        <span>App Info (⋮)</span>
                      </button>
                    )}
                    {onOpenAccessibilitySettings && (
                      <button
                        type="button"
                        onClick={onOpenAccessibilitySettings}
                        className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 text-[11.5px] font-medium text-sky-100 transition-colors"
                      >
                        <Settings className="h-3.5 w-3.5" />
                        <span>Accessibility</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Control footer: Pause / Resume / Emergency Stop + compact Voice / Text input */}
        {!showConsent && (
          <div className="relative border-t border-white/10 px-3 py-2 space-y-2">
            <div className="flex items-center gap-1.5">
              {isRunning && (
                <button
                  type="button"
                  onClick={onPause}
                  className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500/18 hover:bg-amber-500/28 border border-amber-400/30 text-[12px] font-medium text-amber-100 transition-colors"
                >
                  <Pause className="h-3.5 w-3.5" />
                  <span>Pause</span>
                </button>
              )}
              {isPaused && (
                <button
                  type="button"
                  onClick={onResume}
                  className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-[12px] font-medium text-emerald-100 transition-colors"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Resume</span>
                </button>
              )}
              {(isRunning || isPaused || isConfirming) && (
                <button
                  type="button"
                  onClick={onEmergencyStop}
                  className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600/90 hover:bg-rose-500 text-[12px] font-semibold text-white transition-colors"
                >
                  <OctagonX className="h-3.5 w-3.5" />
                  <span>Stop</span>
                </button>
              )}
              {isFinished && (
                <button
                  type="button"
                  onClick={onDismiss}
                  className="flex-1 min-h-[36px] rounded-xl bg-white/10 hover:bg-white/18 text-[12px] font-medium text-slate-100 transition-colors"
                >
                  Done
                </button>
              )}
            </div>

            {(onSendCommand || onMicTap) && viewMode === 'expanded' && (
              <form onSubmit={handleSubmitCommand} className="flex items-center gap-1.5">
                {onSendCommand && (
                  <input
                    type="text"
                    value={commandInput}
                    onChange={(e) => setCommandInput(e.target.value)}
                    placeholder="Ask or give next task..."
                    className="flex-1 min-w-0 h-9 rounded-full bg-white/8 border border-white/12 px-3 text-[12px] text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-400/60"
                  />
                )}
                {onSendCommand && commandInput.trim() && (
                  <button
                    type="submit"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-sky-500 to-violet-500 text-white"
                    aria-label="Send command"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                )}
                {onMicTap && (
                  <button
                    type="button"
                    onClick={onMicTap}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                      isListening
                        ? 'bg-gradient-to-tr from-sky-500 to-violet-500 text-white'
                        : 'bg-white/12 hover:bg-white/20 text-sky-100'
                    }`}
                    aria-label={isListening ? 'Pause microphone' : 'Start voice command'}
                    title={isListening ? 'Pause microphone' : 'Start voice command'}
                  >
                    <Mic className="h-4 w-4" />
                  </button>
                )}
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
