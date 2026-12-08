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
      className="relative flex flex-1 flex-col items-center justify-center px-5 sm:px-6 py-8 select-none"
    >
      <div className="nova-empty-enter w-full max-w-[540px] flex flex-col items-center text-center">
        <div className="inline-flex items-center gap-2 text-[11px] font-semibold tracking-[0.22em] uppercase nova-accent-text mb-2.5">
          <span>Xenosh 2.1 Pro</span>
        </div>

        <h1 className="text-[24px] sm:text-[32px] font-semibold tracking-tight text-[#18181B] dark:text-white leading-tight">
          {greeting}
        </h1>

        <p className="mt-2.5 text-[13.5px] sm:text-[14px] text-[#71717A] dark:text-slate-400 max-w-[440px] leading-relaxed">
          Switch between Fast, Balanced, Thinking, Emotional, and Pro modes anytime from the top bar — or start a live voice conversation.
        </p>
      </div>
    </div>
  );
};

export const EmptyState = React.memo(EmptyStateInner);
