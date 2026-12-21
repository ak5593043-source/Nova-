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
      className="relative z-10 mt-4 pt-3 border-t border-black/[0.07] dark:border-white/[0.09] space-y-2.5"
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
          className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium text-[#71717A] dark:text-[#9CA3AF] hover:bg-white/55 dark:hover:bg-white/[0.08] hover:text-[#18181B] dark:hover:text-white transition-colors cursor-pointer"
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
            className="group nova-settings-tile inline-flex items-center gap-2 rounded-2xl hover:border-[var(--nova-accent-border)] hover:text-[var(--nova-accent-text)] px-3.5 py-2.5 text-[13px] font-medium text-[#18181B] dark:text-[#E4E4E7] text-left transition-all active:scale-[0.98] disabled:opacity-50 cursor-pointer"
          >
            <span>{text}</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-60 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" />
          </button>
        ))}
      </div>
    </div>
  );
};
