import React from 'react';

interface EmptyStateProps {
  emotionalMode?: boolean;
  userFirstName?: string | null;
}

/**
 * Clean, distraction-free NOVA Empty State inspired by minimal conversational typography.
 * Intentionally keeps the voice sphere exclusive to Voice Mode (zero sphere on the main chat canvas).
 */
export const EmptyState: React.FC<EmptyStateProps> = ({
  emotionalMode = false,
  userFirstName,
}) => {
  const greeting = userFirstName ? `Hello ${userFirstName}` : 'Hello';

  return (
    <div
      data-testid="nova-empty-state"
      className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center select-none"
    >
      <p className="text-[15px] sm:text-base font-medium tracking-normal text-[#71717A] dark:text-white/55 mb-2.5">
        {greeting}
      </p>
      <h1
        className="text-[32px] sm:text-[40px] font-semibold tracking-[-0.028em] text-[#18181B] dark:text-white max-w-[340px] sm:max-w-[440px] leading-[1.15]"
        style={{ textWrap: 'balance' }}
      >
        {emotionalMode ? (
          <>
            How are you
            <br />
            feeling today?
          </>
        ) : (
          <>
            How can I help
            <br />
            you today?
          </>
        )}
      </h1>
    </div>
  );
};
