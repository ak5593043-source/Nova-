import React, { useState, useEffect } from 'react';
import {
  Lock,
  X,
  ShieldCheck,
  AlertCircle,
  KeyRound,
  HelpCircle,
  Trash2,
  Unlock,
  ArrowLeft,
} from 'lucide-react';
import {
  isValidChatPin,
  isValidSecurityQuestion,
  isValidSecurityAnswer,
  PRESET_SECURITY_QUESTIONS,
} from '../utils/chatVault.ts';

export type ChatPinModalMode =
  | 'setup'
  | 'unlock'
  | 'security-remove-lock'
  | 'security-delete-chat'
  | 'security-clear-all';

interface ChatPinModalProps {
  isOpen: boolean;
  mode: ChatPinModalMode;
  chatTitle?: string;
  savedSecurityQuestion?: string;
  hasSecurityQuestion?: boolean;
  lockedCount?: number;
  errorMessage?: string | null;
  onClose: () => void;
  onSubmitPin: (pin: string) => void;
  onSetupLock: (payload: {
    pin: string;
    securityQuestion: string;
    securityAnswer: string;
  }) => void;
  onRecoverWithSecurityQuestion: (payload: {
    answer: string;
    newPin?: string;
  }) => void;
  onVerifySecurityAction: (payload: {
    answer?: string;
    pinFallback?: string;
  }) => void;
  onClearUnlockedOnly?: () => void;
}

const CUSTOM_QUESTION_VALUE = '__custom__';

export const ChatPinModal: React.FC<ChatPinModalProps> = ({
  isOpen,
  mode,
  chatTitle,
  savedSecurityQuestion,
  hasSecurityQuestion = false,
  lockedCount = 0,
  errorMessage,
  onClose,
  onSubmitPin,
  onSetupLock,
  onRecoverWithSecurityQuestion,
  onVerifySecurityAction,
  onClearUnlockedOnly,
}) => {
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [selectedQuestion, setSelectedQuestion] = useState<string>(PRESET_SECURITY_QUESTIONS[0]);
  const [customQuestion, setCustomQuestion] = useState('');
  const [securityAnswer, setSecurityAnswer] = useState('');
  const [forgotPinMode, setForgotPinMode] = useState(false);
  const [recoveryNewPin, setRecoveryNewPin] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPin('');
      setConfirmPin('');
      setSelectedQuestion(PRESET_SECURITY_QUESTIONS[0]);
      setCustomQuestion('');
      setSecurityAnswer('');
      setForgotPinMode(false);
      setRecoveryNewPin('');
      setLocalError(null);
    }
  }, [isOpen, mode]);

  if (!isOpen) return null;

  const isSecurityActionMode =
    mode === 'security-remove-lock' ||
    mode === 'security-delete-chat' ||
    mode === 'security-clear-all';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (mode === 'setup') {
      if (!isValidChatPin(pin)) {
        setLocalError('Enter a 4 to 6 digit numeric PIN.');
        return;
      }
      if (pin !== confirmPin) {
        setLocalError('PINs do not match. Please re-enter.');
        return;
      }
      const finalQuestion =
        selectedQuestion === CUSTOM_QUESTION_VALUE ? customQuestion.trim() : selectedQuestion;
      if (!isValidSecurityQuestion(finalQuestion)) {
        setLocalError('Please choose or write a Security Question (at least 5 characters).');
        return;
      }
      if (!isValidSecurityAnswer(securityAnswer)) {
        setLocalError('Please enter a Secret Answer (at least 2 characters).');
        return;
      }
      onSetupLock({
        pin: pin.trim(),
        securityQuestion: finalQuestion,
        securityAnswer: securityAnswer.trim(),
      });
      return;
    }

    if (mode === 'unlock' && forgotPinMode) {
      if (!hasSecurityQuestion) {
        setLocalError('No Security Question was set on this legacy PIN. Enter your PIN or set one in Settings.');
        return;
      }
      if (!securityAnswer.trim()) {
        setLocalError('Please enter the answer to your Security Question.');
        return;
      }
      if (recoveryNewPin.trim() && !isValidChatPin(recoveryNewPin)) {
        setLocalError('New PIN must be 4 to 6 digits (or leave blank to just unlock).');
        return;
      }
      onRecoverWithSecurityQuestion({
        answer: securityAnswer.trim(),
        newPin: recoveryNewPin.trim() || undefined,
      });
      return;
    }

    if (mode === 'unlock') {
      if (!isValidChatPin(pin)) {
        setLocalError('Enter your 4 to 6 digit Chat Lock PIN.');
        return;
      }
      onSubmitPin(pin.trim());
      return;
    }

    if (isSecurityActionMode) {
      if (hasSecurityQuestion) {
        if (!securityAnswer.trim()) {
          setLocalError('Please answer your Security Question to continue.');
          return;
        }
        onVerifySecurityAction({ answer: securityAnswer.trim() });
      } else {
        if (!isValidChatPin(pin)) {
          setLocalError('Enter your current 4 to 6 digit Chat Lock PIN to verify.');
          return;
        }
        onVerifySecurityAction({ pinFallback: pin.trim() });
      }
    }
  };

  const displayError = localError || errorMessage;

  const headerConfig = (() => {
    if (mode === 'setup') {
      return {
        icon: ShieldCheck,
        iconBox: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-300',
        title: 'Set Chat Lock & Security',
        subtitle: 'Create PIN + Security Question',
      };
    }
    if (mode === 'unlock' && forgotPinMode) {
      return {
        icon: KeyRound,
        iconBox: 'bg-amber-500/15 border-amber-500/30 text-amber-600 dark:text-amber-300',
        title: 'Recover Chat Safely',
        subtitle: 'Locked chats are never deleted',
      };
    }
    if (mode === 'security-remove-lock') {
      return {
        icon: Unlock,
        iconBox: 'bg-violet-500/15 border-violet-500/30 text-violet-600 dark:text-violet-300',
        title: 'Verify to Remove Lock',
        subtitle: chatTitle || 'Answer Security Question first',
      };
    }
    if (mode === 'security-delete-chat') {
      return {
        icon: Trash2,
        iconBox: 'bg-rose-500/15 border-rose-500/30 text-rose-600 dark:text-rose-300',
        title: 'Protected Locked Chat',
        subtitle: chatTitle || 'Verify Security Question to delete',
      };
    }
    if (mode === 'security-clear-all') {
      return {
        icon: ShieldCheck,
        iconBox: 'bg-rose-500/15 border-rose-500/30 text-rose-600 dark:text-rose-300',
        title: 'Locked Chats Protected',
        subtitle: `${lockedCount} locked ${lockedCount === 1 ? 'chat' : 'chats'} require verification`,
      };
    }
    return {
      icon: Lock,
      iconBox: 'nova-accent-soft',
      title: 'Locked Chat',
      subtitle: chatTitle || 'Enter PIN to view conversation',
    };
  })();

  const HeaderIcon = headerConfig.icon;

  return (
    <div
      data-testid="chat-pin-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 dark:bg-black/80 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl border border-[#E7E5E4] dark:border-[#252A32] bg-white dark:bg-[#131720] p-6 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border ${headerConfig.iconBox}`}>
              <HeaderIcon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[#18181B] dark:text-[#F4F4F5] truncate">
                {headerConfig.title}
              </h2>
              <p className="text-xs text-[#71717A] dark:text-[#9CA3AF] truncate">
                {headerConfig.subtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close PIN dialog"
            className="rounded-full p-1.5 text-[#71717A] hover:bg-[#F5F5F4] dark:hover:bg-[#1F242C] hover:text-[#18181B] dark:hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          {/* SETUP MODE: PIN + Confirm PIN + Mandatory Security Question & Answer */}
          {mode === 'setup' && (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
                    4–6 Digit PIN
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••"
                    autoFocus
                    data-testid="chat-pin-input"
                    className="w-full rounded-2xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0B0D11] px-3 py-2.5 text-center text-base font-mono tracking-[0.35em] text-[#18181B] dark:text-white focus:border-[var(--nova-accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
                    Confirm PIN
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••"
                    data-testid="chat-pin-confirm-input"
                    className="w-full rounded-2xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0B0D11] px-3 py-2.5 text-center text-base font-mono tracking-[0.35em] text-[#18181B] dark:text-white focus:border-[var(--nova-accent)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
                  <HelpCircle className="h-3.5 w-3.5 text-emerald-500" />
                  <span>Security Question (Required for Recovery &amp; Removal)</span>
                </label>
                <select
                  value={selectedQuestion}
                  onChange={(e) => setSelectedQuestion(e.target.value)}
                  data-testid="chat-security-question-select"
                  className="w-full rounded-2xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0B0D11] px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white focus:border-[var(--nova-accent)] focus:outline-none"
                >
                  {PRESET_SECURITY_QUESTIONS.map((q) => (
                    <option key={q} value={q}>
                      {q}
                    </option>
                  ))}
                  <option value={CUSTOM_QUESTION_VALUE}>Write my own question...</option>
                </select>
              </div>

              {selectedQuestion === CUSTOM_QUESTION_VALUE && (
                <div>
                  <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
                    Your Custom Security Question
                  </label>
                  <input
                    type="text"
                    maxLength={180}
                    value={customQuestion}
                    onChange={(e) => setCustomQuestion(e.target.value)}
                    placeholder="e.g., What is my favorite childhood movie?"
                    data-testid="chat-custom-question-input"
                    className="w-full rounded-2xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0B0D11] px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white focus:border-[var(--nova-accent)] focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
                  Secret Answer
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={securityAnswer}
                  onChange={(e) => setSecurityAnswer(e.target.value)}
                  placeholder="Enter your secret answer..."
                  data-testid="chat-security-answer-input"
                  className="w-full rounded-2xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0B0D11] px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white focus:border-[var(--nova-accent)] focus:outline-none"
                />
              </div>

              <p className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-3 py-2 text-[11px] text-emerald-800 dark:text-emerald-200 leading-relaxed">
                If you ever forget your PIN, your locked chats will <strong>never be deleted</strong> — answer this Security Question to recover safely.
              </p>
            </>
          )}

          {/* UNLOCK MODE: PIN Input + Forgot PIN toggle */}
          {mode === 'unlock' && !forgotPinMode && (
            <>
              <div>
                <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
                  Enter Chat Lock PIN
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="••••"
                  autoFocus
                  data-testid="chat-pin-input"
                  className="w-full rounded-2xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0B0D11] px-4 py-3 text-center text-lg font-mono tracking-[0.45em] text-[#18181B] dark:text-white focus:border-[var(--nova-accent)] focus:outline-none"
                />
              </div>

              <div className="flex justify-center">
                <button
                  type="button"
                  data-testid="forgot-pin-btn"
                  onClick={() => {
                    setForgotPinMode(true);
                    setLocalError(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>Forgot PIN? Recover with Security Question</span>
                </button>
              </div>
            </>
          )}

          {/* FORGOT PIN RECOVERY MODE (NO CHAT DELETION!) */}
          {mode === 'unlock' && forgotPinMode && (
            <>
              <button
                type="button"
                onClick={() => {
                  setForgotPinMode(false);
                  setLocalError(null);
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#71717A] hover:text-[#18181B] dark:hover:text-white cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to PIN entry</span>
              </button>

              {hasSecurityQuestion ? (
                <>
                  <div className="rounded-2xl border border-amber-300/60 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 p-3.5">
                    <div className="text-[10.5px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                      Your Security Question
                    </div>
                    <p className="mt-1 text-xs font-medium text-[#18181B] dark:text-white">
                      {savedSecurityQuestion}
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
                      Secret Answer
                    </label>
                    <input
                      type="text"
                      value={securityAnswer}
                      onChange={(e) => setSecurityAnswer(e.target.value)}
                      placeholder="Type your secret answer..."
                      autoFocus
                      data-testid="recovery-security-answer-input"
                      className="w-full rounded-2xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0B0D11] px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white focus:border-[var(--nova-accent)] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
                      Set New 4–6 Digit PIN (Optional)
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      value={recoveryNewPin}
                      onChange={(e) =>
                        setRecoveryNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder="Leave blank to just unlock"
                      data-testid="recovery-new-pin-input"
                      className="w-full rounded-2xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0B0D11] px-3.5 py-2.5 text-center text-sm font-mono tracking-[0.25em] text-[#18181B] dark:text-white focus:border-[var(--nova-accent)] focus:outline-none"
                    />
                  </div>
                </>
              ) : (
                <div className="rounded-2xl border border-amber-300/60 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                  No Security Question was configured on this earlier PIN. Your locked chats remain completely safe and will never be deleted. Enter your PIN to unlock, then add a Security Question in Settings &rarr; Memory &amp; Privacy.
                </div>
              )}
            </>
          )}

          {/* SECURITY QUESTION VERIFICATION FOR REMOVE LOCK / DELETE LOCKED CHAT / CLEAR ALL */}
          {isSecurityActionMode && (
            <>
              <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                {mode === 'security-remove-lock'
                  ? 'To protect your privacy, answer your Security Question before removing the lock from this chat.'
                  : mode === 'security-delete-chat'
                  ? 'This chat is locked. Answer your Security Question to confirm permanent deletion.'
                  : 'You have locked conversations. You can clear only unlocked chats (keeping locked chats safe), or verify your Security Question to clear everything.'}
              </p>

              {mode === 'security-clear-all' && onClearUnlockedOnly && (
                <button
                  type="button"
                  data-testid="clear-unlocked-only-btn"
                  onClick={onClearUnlockedOnly}
                  className="w-full rounded-2xl border border-emerald-300 dark:border-emerald-500/35 bg-emerald-50 dark:bg-emerald-500/12 px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 transition-colors cursor-pointer"
                >
                  Clear Unlocked Chats Only (Keep Locked Chats Safe)
                </button>
              )}

              {hasSecurityQuestion ? (
                <>
                  <div className="rounded-2xl border border-violet-300/60 dark:border-violet-500/30 bg-violet-50/70 dark:bg-violet-500/10 p-3.5">
                    <div className="text-[10.5px] font-semibold uppercase tracking-wider text-violet-700 dark:text-violet-300">
                      Security Question
                    </div>
                    <p className="mt-1 text-xs font-medium text-[#18181B] dark:text-white">
                      {savedSecurityQuestion}
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
                      Enter Secret Answer
                    </label>
                    <input
                      type="text"
                      value={securityAnswer}
                      onChange={(e) => setSecurityAnswer(e.target.value)}
                      placeholder="Your secret answer..."
                      autoFocus
                      data-testid="security-verify-answer-input"
                      className="w-full rounded-2xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0B0D11] px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white focus:border-[var(--nova-accent)] focus:outline-none"
                    />
                  </div>
                </>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
                    Enter Current Chat Lock PIN
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••"
                    autoFocus
                    data-testid="chat-pin-input"
                    className="w-full rounded-2xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0B0D11] px-4 py-3 text-center text-lg font-mono tracking-[0.45em] text-[#18181B] dark:text-white focus:border-[var(--nova-accent)] focus:outline-none"
                  />
                </div>
              )}
            </>
          )}

          {displayError && (
            <div
              data-testid="chat-pin-error"
              className="flex items-center gap-2 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 px-3 py-2 text-xs text-red-700 dark:text-red-300"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{displayError}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full px-4 py-2 text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:bg-[#F5F5F4] dark:hover:bg-[#1F242C] transition-colors cursor-pointer"
            >
              Cancel
            </button>
            {!(mode === 'unlock' && forgotPinMode && !hasSecurityQuestion) && (
              <button
                type="submit"
                data-testid="chat-pin-submit-btn"
                className={`rounded-full px-5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  mode === 'security-delete-chat' || mode === 'security-clear-all'
                    ? 'bg-rose-600 hover:bg-rose-500 text-white'
                    : 'nova-accent-bg'
                }`}
              >
                {mode === 'setup'
                  ? 'Save PIN & Lock'
                  : mode === 'unlock' && forgotPinMode
                  ? recoveryNewPin.trim()
                    ? 'Reset PIN & Unlock'
                    : 'Verify & Unlock'
                  : mode === 'security-remove-lock'
                  ? 'Verify & Remove Lock'
                  : mode === 'security-delete-chat'
                  ? 'Verify & Delete Chat'
                  : mode === 'security-clear-all'
                  ? 'Verify & Clear All'
                  : 'Unlock Chat'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
