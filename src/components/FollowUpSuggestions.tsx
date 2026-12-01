import React, { useState } from 'react';
import { Lightbulb, ArrowUpRight, X } from 'lucide-react';

interface FollowUpSuggestionsProps {
  suggestions: string[];
  onSelect: (suggestion: string) => void;
  disabled?: boolean;
}

export const FollowUpSuggestions: React.FC<FollowUpSuggestionsProps> = ({
  suggestions,
  onSelect,
  disabled = false,
}) => {
  const [dismissed, setDismissed] = useState(false);

  if (dismissed || !Array.isArray(suggestions) || suggestions.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="followup-suggestions"
      className="mt-4 pt-3 border-t border-[#E7E5E4]/70 dark:border-[#222730] space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
          <Lightbulb className="h-3.5 w-3.5 nova-accent-text shrink-0" />
          <span>What would you like to do next?</span>
        </div>
        <button
          type="button"
          data-testid="followup-skip-btn"
          onClick={() => setDismissed(true)}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium text-[#71717A] dark:text-[#9CA3AF] hover:bg-[#F5F5F4] dark:hover:bg-[#1F242C] hover:text-[#18181B] dark:hover:text-white transition-colors cursor-pointer"
        >
          <X className="h-3 w-3" />
          <span>Skip for now</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {suggestions.slice(0, 3).map((text, idx) => (
          <button
            key={`${text}-${idx}`}
            type="button"
            disabled={disabled}
            data-testid={`followup-chip-${idx}`}
            onClick={() => onSelect(text)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-white/90 dark:bg-[#11151B] hover:border-[var(--nova-accent-border)] hover:text-[var(--nova-accent-text)] px-3 py-2 text-[13px] font-medium text-[#18181B] dark:text-[#E4E4E7] text-left transition-all active:scale-[0.98] disabled:opacity-50 cursor-pointer"
          >
            <span>{text}</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
          </button>
        ))}
      </div>
    </div>
  );
};
