import React from 'react';

interface EmptyStateProps {
  userFirstName?: string | null;
}

/**
 * Ultra-Clean Xenosh 2.1 Pro Welcome Canvas:
 * - Pure typography-only minimal home canvas (no logo on the main screen).
 * - Zero cluttered pills, badges, or prompt card grids below the description.
 */
const EmptyStateInner: React.FC<EmptyStateProps> = ({ userFirstName }) => {
  const greeting = userFirstName
    ? `Hi ${userFirstName}, what can I help with?`
    : 'What can I help you with today?';

  return (
    <div
      data-testid="nova-empty-state"
      className="relative flex flex-1 flex-col items-center justify-center px-5 sm:px-8 py-10 select-none overflow-hidden"
    >
      {/* Soft concentric optical aura matching active accent palette */}
      <div aria-hidden="true" className="nova-empty-aura" />

      <div className="nova-empty-enter relative z-10 w-full max-w-[600px] flex flex-col items-center text-center">
        <div className="inline-flex items-center gap-3 mb-4">
          <span
            aria-hidden="true"
            className="h-px w-8 bg-gradient-to-r from-transparent to-[var(--nova-accent-border)]"
          />
          <span className="text-[12px] font-semibold tracking-[0.14em] nova-accent-text whitespace-nowrap">
            Xenosh 2.1 Pro
          </span>
          <span
            aria-hidden="true"
            className="h-px w-8 bg-gradient-to-l from-transparent to-[var(--nova-accent-border)]"
          />
        </div>

        <h1 className="text-[28px] sm:text-[38px] lg:text-[42px] font-semibold tracking-[-0.025em] text-[#18181B] dark:text-white leading-[1.12] [text-wrap:balance]">
          {greeting}
        </h1>

        <p className="mt-3.5 text-[14px] sm:text-[15px] text-[#52525B] dark:text-slate-300/80 max-w-[460px] leading-relaxed">
          Switch intelligence modes anytime from the top bar, upload files, or tap the glowing orb to start a natural voice conversation.
        </p>

        <div
          aria-hidden="true"
          className="mt-7 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[12px] font-medium text-[#71717A] dark:text-slate-400/90"
        >
          <span>Fast</span>
          <span className="opacity-45">·</span>
          <span>Balanced</span>
          <span className="opacity-45">·</span>
          <span>Thinking</span>
          <span className="opacity-45">·</span>
          <span>Emotional</span>
          <span className="opacity-45">·</span>
          <span>Pro</span>
          <span className="opacity-45">·</span>
          <span>Live Voice</span>
        </div>
      </div>
    </div>
  );
};

export const EmptyState = React.memo(EmptyStateInner);
