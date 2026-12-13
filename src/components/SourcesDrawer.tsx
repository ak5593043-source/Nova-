import React, { useEffect, useState } from 'react';
import { X, Globe, ExternalLink } from 'lucide-react';
import { SearchSource } from '../types/chat.ts';

interface SourcesDrawerProps {
  sources: SearchSource[] | null;
  onClose: () => void;
}

export function extractDomainName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export const SourceFavicon: React.FC<{ url: string; size?: 'sm' | 'md' }> = ({
  url,
  size = 'sm',
}) => {
  const [failed, setFailed] = useState(false);
  const domain = extractDomainName(url);
  const letter = (domain[0] || 'W').toUpperCase();
  const dim = size === 'sm' ? 'h-4 w-4 text-[9px]' : 'h-6 w-6 text-[11px]';

  if (failed || !domain || domain === url) {
    return (
      <span
        className={`inline-flex ${dim} shrink-0 items-center justify-center rounded-full font-semibold border border-[#E7E5E4] dark:border-[#2E3540] bg-[#F5F5F4] dark:bg-[#1E232B] text-[#3F3F46] dark:text-[#E4E4E7]`}
      >
        {letter}
      </span>
    );
  }

  return (
    <img
      src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`}
      alt={domain}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${dim} shrink-0 rounded-full object-cover border border-[#E7E5E4] dark:border-[#2E3540] bg-white`}
    />
  );
};

/**
 * ChatGPT-Style Slide-Over Citations Panel (desktop right drawer / mobile bottom sheet).
 * Keeps the chat conversation clean while letting users inspect every web source in detail.
 */
export const SourcesDrawer: React.FC<SourcesDrawerProps> = ({ sources, onClose }) => {
  useEffect(() => {
    if (!sources) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sources, onClose]);

  if (!sources || sources.length === 0) return null;

  return (
    <div
      data-testid="sources-drawer"
      className="nova-backdrop-fade fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-black/35 dark:bg-black/52 backdrop-blur-sm sm:p-3"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="nova-glass-drawer nova-modal-enter w-full sm:w-[390px] max-h-[82vh] sm:max-h-full sm:h-full flex flex-col rounded-t-3xl sm:rounded-3xl overflow-hidden text-[#18181B] dark:text-[#F4F4F5]"
      >
        {/* Mobile grab handle */}
        <div className="flex justify-center pt-2.5 sm:hidden">
          <div className="h-1 w-10 rounded-full bg-black/20 dark:bg-white/25" />
        </div>

        {/* Drawer Header */}
        <div className="nova-settings-header flex items-center justify-between px-5 py-4">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 nova-accent-text" />
            <h2 className="text-sm font-semibold">Sources · स्रोत</h2>
            <span className="text-xs text-[#71717A] dark:text-[#9CA3AF]">
              · {sources.length} {sources.length === 1 ? 'source' : 'sources'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sources"
            data-testid="sources-drawer-close"
            className="nova-settings-icon-btn flex h-8 w-8 items-center justify-center rounded-full text-[#71717A] hover:text-[#18181B] dark:hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Source Cards List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {sources.map((src, idx) => {
            const domain = extractDomainName(src.url);
            return (
              <a
                key={`${src.url}-${idx}`}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="nova-settings-card group block rounded-2xl hover:border-[var(--nova-accent-border)] p-3.5 transition-all"
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <SourceFavicon url={src.url} size="md" />
                    <span className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] truncate">
                      {src.source || domain}
                    </span>
                    {src.isOfficialSource && (
                      <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                        Official
                      </span>
                    )}
                    {src.publishedAt && (
                      <span className="text-[11px] text-[#71717A] dark:text-[#9CA3AF]">
                        · {src.publishedAt}
                      </span>
                    )}
                  </div>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#A1A1AA] group-hover:text-[var(--nova-accent-text)] transition-colors" />
                </div>

                <h3 className="text-sm font-semibold text-[#18181B] dark:text-[#F4F4F5] group-hover:text-[var(--nova-accent-text)] leading-snug line-clamp-2 transition-colors">
                  {src.title || domain}
                </h3>

                <p className="mt-1 text-[11px] text-[#71717A] dark:text-[#9CA3AF] truncate">
                  {src.url}
                </p>

                {src.snippet && (
                  <p className="mt-1.5 text-xs text-[#71717A] dark:text-[#9CA3AF] leading-relaxed line-clamp-3">
                    {src.snippet}
                  </p>
                )}
              </a>
            );
          })}
        </div>
      </div>
    </div>
  );
};
