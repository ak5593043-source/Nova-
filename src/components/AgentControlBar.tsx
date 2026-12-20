import React from 'react';
import {
  Pause,
  Play,
  OctagonX,
  Check,
  X,
  ShieldAlert,
  Loader2,
  Eye,
  Brain,
  Zap,
  CheckCircle2,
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
}

const PHASE_META: Record<string, { label: string; icon: React.ReactNode }> = {
  observe: { label: 'Observe', icon: <Eye className="h-3.5 w-3.5 text-sky-400" /> },
  plan: { label: 'Plan', icon: <Brain className="h-3.5 w-3.5 text-violet-400" /> },
  act: { label: 'Act', icon: <Zap className="h-3.5 w-3.5 text-amber-400" /> },
  verify: { label: 'Verify', icon: <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> },
  confirm: { label: 'Confirm', icon: <ShieldAlert className="h-3.5 w-3.5 text-amber-400" /> },
  paused: { label: 'Paused', icon: <Pause className="h-3.5 w-3.5 text-amber-300" /> },
};

/**
 * Minimal live agent execution monitor & safety control strip.
 * Renders ONLY while an OpenRing-adapted AccessibilityService task is active,
 * paused, awaiting user confirmation, or freshly completed — keeping the
 * existing Jarvis UI completely untouched when idle.
 */
export const AgentControlBar: React.FC<AgentControlBarProps> = ({
  state,
  onPause,
  onResume,
  onEmergencyStop,
  onConfirm,
  onDismiss,
}) => {
  if (!state || state.status === 'idle') return null;

  const isRunning = state.status === 'running';
  const isPaused = state.status === 'paused';
  const isConfirming = state.status === 'awaiting_confirmation' && Boolean(state.pendingConfirmation);
  const isFinished = state.status === 'done' || state.status === 'stopped' || state.status === 'error';
  const phaseInfo = PHASE_META[state.phase || ''] || {
    label: state.status === 'error' ? 'Error' : state.status === 'done' ? 'Done' : 'Agent',
    icon: isRunning ? <Loader2 className="h-3.5 w-3.5 text-sky-400 animate-spin" /> : <Check className="h-3.5 w-3.5 text-emerald-400" />,
  };

  return (
    <div
      className="fixed top-14 inset-x-0 z-[115] px-3 pointer-events-none"
      role="status"
      aria-live="polite"
    >
      <div className="pointer-events-auto mx-auto max-w-lg rounded-2xl border border-indigo-400/35 bg-[#0b1220]/95 backdrop-blur-xl shadow-[0_12px_36px_rgba(15,23,42,0.65)] p-3 text-white">
        {/* Header: Observe -> Plan -> Act -> Verify phase + Pause/Resume/Emergency Stop */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/10">
              {phaseInfo.icon}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-sky-300">
                  {phaseInfo.label}
                </span>
                {isRunning && <Loader2 className="h-3 w-3 text-indigo-300 animate-spin" />}
              </div>
              <p className="text-[12.5px] text-slate-200 truncate">
                {state.message || state.goal || 'Running phone task...'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isRunning && (
              <button
                type="button"
                onClick={onPause}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-500/20 text-amber-200 hover:bg-amber-500/30 transition-colors"
                title="Pause agent"
                aria-label="Pause agent"
              >
                <Pause className="h-3.5 w-3.5" />
              </button>
            )}
            {isPaused && (
              <button
                type="button"
                onClick={onResume}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30 transition-colors"
                title="Resume agent"
                aria-label="Resume agent"
              >
                <Play className="h-3.5 w-3.5" />
              </button>
            )}
            {(isRunning || isPaused || isConfirming) && (
              <button
                type="button"
                onClick={onEmergencyStop}
                className="flex items-center gap-1 rounded-full bg-rose-600/90 hover:bg-rose-500 px-2.5 h-8 text-[11px] font-semibold text-white transition-colors"
                title="Emergency Stop"
                aria-label="Emergency Stop"
              >
                <OctagonX className="h-3.5 w-3.5" />
                <span>Stop</span>
              </button>
            )}
            {isFinished && (
              <button
                type="button"
                onClick={onDismiss}
                className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                aria-label="Dismiss agent status"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Mandatory User Confirmation Gate before externally visible actions */}
        {isConfirming && state.pendingConfirmation && (
          <div className="mt-2.5 rounded-xl border border-amber-400/40 bg-amber-500/10 p-2.5">
            <div className="flex items-start gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-300 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-medium text-amber-100">
                  Confirmation Required
                </p>
                <p className="text-[12px] text-amber-50/90 mt-0.5">
                  {state.pendingConfirmation.summary}
                </p>
                {state.pendingConfirmation.preview && (
                  <p className="mt-1 rounded-lg bg-black/30 px-2 py-1 text-[11.5px] text-slate-200 break-words">
                    “{state.pendingConfirmation.preview}”
                  </p>
                )}
              </div>
            </div>
            <div className="mt-2.5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => onConfirm(false)}
                className="rounded-lg bg-white/10 hover:bg-white/20 px-3 py-1.5 text-[11.5px] font-medium text-slate-100 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => onConfirm(true)}
                className="rounded-lg bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-[11.5px] font-semibold text-slate-950 transition-colors"
              >
                Approve & Continue
              </button>
            </div>
          </div>
        )}

        {/* Recent live execution steps */}
        {state.steps && state.steps.length > 0 && (
          <div className="mt-2 max-h-32 overflow-y-auto space-y-1 border-t border-white/10 pt-2">
            {state.steps.slice(-4).map((st) => (
              <div key={st.id} className="flex items-center gap-2 text-[11.5px]">
                <span className="shrink-0">
                  {st.status === 'done' ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : st.status === 'error' ? (
                    <X className="h-3 w-3 text-rose-400" />
                  ) : (
                    <Loader2 className="h-3 w-3 text-sky-400 animate-spin" />
                  )}
                </span>
                <span className="text-slate-400 shrink-0">#{st.step}</span>
                <span className="truncate text-slate-200">{st.summary}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
