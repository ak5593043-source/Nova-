import React, { useState } from 'react';
import {
  CalendarPlus,
  Copy,
  Check,
  ExternalLink,
  Mail,
  MapPin,
  MessageCircle,
  Music2,
  PlayCircle,
  Download,
} from 'lucide-react';
import type { DailyActionPayload } from '../utils/dailyActionParser.ts';

function formatGoogleCalDate(iso?: string, fallbackOffsetMinutes = 60): string {
  const parsed = iso ? new Date(iso) : null;
  const date =
    parsed && !Number.isNaN(parsed.getTime())
      ? parsed
      : new Date(Date.now() + fallbackOffsetMinutes * 60_000);
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

function buildActionHref(action: DailyActionPayload): string {
  switch (action.type) {
    case 'calendar': {
      const start = formatGoogleCalDate(action.startIso, 60);
      const end = formatGoogleCalDate(action.endIso || action.startIso, 120);
      const params = new URLSearchParams({
        action: 'TEMPLATE',
        text: action.title || action.label,
        dates: `${start}/${end}`,
        ...(action.details ? { details: action.details } : {}),
        ...(action.location ? { location: action.location } : {}),
      });
      return `https://calendar.google.com/calendar/render?${params.toString()}`;
    }
    case 'whatsapp': {
      const text = encodeURIComponent(action.body || action.subtitle || '');
      const cleanPhone = (action.phone || '').replace(/[^\d]/g, '');
      return cleanPhone
        ? `https://wa.me/${cleanPhone}?text=${text}`
        : `https://wa.me/?text=${text}`;
    }
    case 'email': {
      const to = encodeURIComponent(action.to || '');
      const params = new URLSearchParams();
      if (action.subject) params.set('subject', action.subject);
      if (action.body) params.set('body', action.body);
      return `mailto:${to}?${params.toString()}`;
    }
    case 'maps': {
      const q = encodeURIComponent(action.query || action.location || action.label);
      return `https://www.google.com/maps/search/?api=1&query=${q}`;
    }
    case 'youtube': {
      const q = encodeURIComponent(action.query || action.label);
      return `https://www.youtube.com/results?search_query=${q}`;
    }
    case 'spotify': {
      const q = encodeURIComponent(action.query || action.label);
      return `https://open.spotify.com/search/${q}`;
    }
    case 'link':
    default: {
      const rawUrl = (action.url || '').trim();
      return /^https?:\/\//i.test(rawUrl) ? rawUrl : '#';
    }
  }
}

function downloadIcsFile(action: DailyActionPayload) {
  const start = formatGoogleCalDate(action.startIso, 60);
  const end = formatGoogleCalDate(action.endIso || action.startIso, 120);
  const esc = (s?: string) => (s || '').replace(/\n/g, '\\n').replace(/[,;]/g, ' ');
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Xenosh AI//Daily Assistant//EN',
    'BEGIN:VEVENT',
    `UID:xenosh-${Date.now()}@xenosh.app`,
    `DTSTAMP:${formatGoogleCalDate(undefined, 0)}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${esc(action.title || action.label)}`,
    action.details ? `DESCRIPTION:${esc(action.details)}` : '',
    action.location ? `LOCATION:${esc(action.location)}` : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .filter(Boolean)
    .join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(action.title || action.label).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'reminder'}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export const DailyActionCard: React.FC<{ actions: DailyActionPayload[] }> = ({ actions }) => {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [confirmIdx, setConfirmIdx] = useState<number | null>(null);
  const [executedIdx, setExecutedIdx] = useState<number | null>(null);

  if (!actions || actions.length === 0) return null;

  const renderIcon = (type: DailyActionPayload['type']) => {
    switch (type) {
      case 'calendar':
        return <CalendarPlus className="h-4 w-4 nova-accent-text shrink-0" />;
      case 'whatsapp':
        return <MessageCircle className="h-4 w-4 text-emerald-500 shrink-0" />;
      case 'email':
        return <Mail className="h-4 w-4 text-sky-500 shrink-0" />;
      case 'maps':
        return <MapPin className="h-4 w-4 text-rose-500 shrink-0" />;
      case 'youtube':
        return <PlayCircle className="h-4 w-4 text-red-500 shrink-0" />;
      case 'spotify':
        return <Music2 className="h-4 w-4 text-emerald-500 shrink-0" />;
      default:
        return <ExternalLink className="h-4 w-4 nova-accent-text shrink-0" />;
    }
  };

  const buttonLabelFor = (type: DailyActionPayload['type']) => {
    switch (type) {
      case 'calendar':
        return 'Add to Calendar';
      case 'whatsapp':
        return 'Review & Send';
      case 'email':
        return 'Review Mail';
      case 'maps':
        return 'Open Maps';
      case 'youtube':
        return 'Open YouTube';
      case 'spotify':
        return 'Open Spotify';
      default:
        return 'Open Link';
    }
  };

  const requiresExplicitConfirm = (type: DailyActionPayload['type']) =>
    type === 'whatsapp' || type === 'email';

  return (
    <div className="mt-3 flex flex-col gap-2">
      {actions.map((action, idx) => {
        const href = buildActionHref(action);
        const copyableText = action.body || action.details || '';
        const needsConfirm = requiresExplicitConfirm(action.type);
        const isConfirming = confirmIdx === idx;
        return (
          <div
            key={`${action.type}-${idx}`}
            className="nova-settings-card relative z-10 flex flex-col gap-2 rounded-2xl px-3.5 py-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="nova-settings-icon-btn flex h-8 w-8 items-center justify-center rounded-xl shrink-0">
                  {renderIcon(action.type)}
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[#18181B] dark:text-white truncate">
                    {action.label}
                  </div>
                  {action.subtitle && (
                    <div className="text-[11.5px] text-[#71717A] dark:text-[#9CA3AF] truncate">
                      {action.subtitle}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {copyableText && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(copyableText);
                      setCopiedIdx(idx);
                      setTimeout(() => setCopiedIdx(null), 1800);
                    }}
                    className="nova-settings-tile inline-flex min-h-[36px] items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11.5px] font-medium text-[#3F3F46] dark:text-[#D4D4D8] transition-colors cursor-pointer"
                  >
                    {copiedIdx === idx ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedIdx === idx ? 'Copied' : 'Copy'}</span>
                  </button>
                )}

                {action.type === 'calendar' && (
                  <button
                    type="button"
                    onClick={() => {
                      downloadIcsFile(action);
                      setExecutedIdx(idx);
                      setTimeout(() => setExecutedIdx(null), 2200);
                    }}
                    title="Download calendar reminder (.ics)"
                    className="nova-settings-tile inline-flex min-h-[36px] items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11.5px] font-medium text-[#3F3F46] dark:text-[#D4D4D8] transition-colors cursor-pointer"
                  >
                    {executedIdx === idx ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    <span>{executedIdx === idx ? 'Saved' : '.ics'}</span>
                  </button>
                )}

                {needsConfirm ? (
                  <button
                    type="button"
                    onClick={() => setConfirmIdx(isConfirming ? null : idx)}
                    className="nova-accent-bg inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11.5px] font-semibold hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    <span>{isConfirming ? 'Cancel' : buttonLabelFor(action.type)}</span>
                  </button>
                ) : (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="nova-accent-bg inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11.5px] font-semibold hover:opacity-90 transition-opacity"
                  >
                    <span>{buttonLabelFor(action.type)}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>

            {isConfirming && (
              <div className="rounded-xl border border-black/[0.08] dark:border-white/[0.10] bg-black/[0.025] dark:bg-white/[0.04] p-2.5 space-y-2 text-xs">
                <div className="font-semibold text-[#18181B] dark:text-white">
                  Confirm external {action.type === 'whatsapp' ? 'WhatsApp' : 'Email'} action
                </div>
                {action.subject && (
                  <div className="text-[11.5px] text-[#52525B] dark:text-[#A1A1AA]">
                    <span className="font-semibold">Subject:</span> {action.subject}
                  </div>
                )}
                {copyableText && (
                  <div className="max-h-24 overflow-y-auto whitespace-pre-wrap rounded-lg bg-white/70 dark:bg-black/30 p-2 text-[11.5px] text-[#27272A] dark:text-[#E4E4E7]">
                    {copyableText}
                  </div>
                )}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmIdx(null)}
                    className="rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium text-[#71717A] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <a
                    href={href}
                    target={action.type === 'email' ? undefined : '_blank'}
                    rel={action.type === 'email' ? undefined : 'noopener noreferrer'}
                    onClick={() => setConfirmIdx(null)}
                    className="nova-accent-bg inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11.5px] font-semibold"
                  >
                    <span>Approve &amp; Open</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
