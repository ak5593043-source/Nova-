import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ClipboardPaste,
  Copy,
  Eye,
  EyeOff,
  Heading2,
  Bold,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  SendHorizontal,
} from 'lucide-react';
import type { PromptBoxPayload } from '../utils/promptBoxParser.ts';

interface PromptCopyCardProps {
  promptBox: PromptBoxPayload;
  onPasteToChat?: (text: string) => void;
}

export const PromptCopyCard: React.FC<PromptCopyCardProps> = ({
  promptBox,
  onPasteToChat,
}) => {
  const [editableText, setEditableText] = useState(promptBox.content);
  const [copied, setCopied] = useState(false);
  const [pastedToChat, setPastedToChat] = useState(false);
  const [isCustomizing, setIsCustomizing] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setEditableText(promptBox.content);
  }, [promptBox.content]);

  const isEdited = editableText.trim() !== promptBox.content.trim();

  const handleCopy = async () => {
    const textToCopy = editableText.trim() || promptBox.content;
    try {
      await navigator.clipboard.writeText(textToCopy);
    } catch {
      const fallback = document.createElement('textarea');
      fallback.value = textToCopy;
      fallback.style.position = 'fixed';
      fallback.style.opacity = '0';
      document.body.appendChild(fallback);
      fallback.select();
      try {
        document.execCommand('copy');
      } catch {
        // Ignore clipboard fallback errors
      }
      document.body.removeChild(fallback);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handlePasteToChat = () => {
    if (!onPasteToChat) return;
    const textToSend = editableText.trim() || promptBox.content;
    onPasteToChat(textToSend);
    setPastedToChat(true);
    window.setTimeout(() => setPastedToChat(false), 1800);
  };

  const handlePasteFromClipboard = async () => {
    setPasteNotice(null);
    if (!isCustomizing) {
      setIsCustomizing(true);
    }
    try {
      if (navigator.clipboard?.readText) {
        const clip = await navigator.clipboard.readText();
        if (clip && clip.trim()) {
          const el = editorRef.current;
          if (el && document.activeElement === el) {
            const start = el.selectionStart ?? editableText.length;
            const end = el.selectionEnd ?? editableText.length;
            const next = `${editableText.slice(0, start)}${clip}${editableText.slice(end)}`;
            setEditableText(next);
          } else {
            setEditableText(clip);
          }
          setPasteNotice('Pasted from clipboard');
          window.setTimeout(() => setPasteNotice(null), 2000);
          return;
        }
      }
      setPasteNotice('Tap inside the box & press Paste (Ctrl+V)');
      window.setTimeout(() => editorRef.current?.focus(), 60);
    } catch {
      setPasteNotice('Tap inside the box & press Paste (Ctrl+V)');
      window.setTimeout(() => editorRef.current?.focus(), 60);
    }
  };

  const applyFormatHelper = (mode: 'headline' | 'bold' | 'important') => {
    const el = editorRef.current;
    if (!el) {
      if (mode === 'headline') {
        setEditableText((prev) => `${prev}\n\n## **MAIN HEADLINE**`);
      } else if (mode === 'bold') {
        setEditableText((prev) => `${prev} **important text**`);
      } else {
        setEditableText((prev) => `${prev}\n- **Important:** `);
      }
      return;
    }

    const start = el.selectionStart ?? editableText.length;
    const end = el.selectionEnd ?? editableText.length;
    const selected = editableText.slice(start, end);

    let replacement = '';
    if (mode === 'headline') {
      const target = selected.trim() || 'MAIN HEADLINE';
      replacement = `\n## **${target}**\n`;
    } else if (mode === 'bold') {
      const target = selected.trim() || 'important detail';
      replacement = `**${target}**`;
    } else {
      const target = selected.trim() || 'Key point to remember';
      replacement = `\n- **Important:** ${target}`;
    }

    const updated = `${editableText.slice(0, start)}${replacement}${editableText.slice(end)}`;
    setEditableText(updated);
    window.requestAnimationFrame(() => {
      el.focus();
      const cursor = start + replacement.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const statusText = copied
    ? 'Copied'
    : isEdited
    ? 'Customized'
    : promptBox.statusLabel || 'Ready to copy';

  const subtitleText =
    promptBox.subtitle ||
    (promptBox.kind === 'master_prompt'
      ? 'Complete system instructions · Universal AI · Personal & Family Assistant'
      : 'Prompt box · Copy, paste, or adjust to your style');

  return (
    <div
      data-testid="prompt-copy-card"
      className="my-3.5 w-full max-w-xl rounded-[24px] border border-black/[0.10] dark:border-white/[0.12] bg-white/95 dark:bg-[#14171D]/95 p-4 sm:p-5 shadow-[0_8px_28px_-14px_rgba(0,0,0,0.22)] dark:shadow-[0_12px_32px_-16px_rgba(0,0,0,0.65)] transition-colors"
    >
      {/* Header Row: Bold Title + Quiet Ready Status */}
      <div className="flex items-start justify-between gap-3">
        <h4 className="text-[15.5px] sm:text-[16.5px] font-bold tracking-tight leading-snug text-[#111317] dark:text-[#F8FAFC]">
          {promptBox.title}
        </h4>
        <span
          className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold leading-none whitespace-nowrap ${
            copied
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : isEdited
              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
              : 'bg-emerald-500/[0.12] text-emerald-700 dark:text-emerald-300'
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isEdited && !copied ? 'bg-amber-500' : 'bg-emerald-500'
            }`}
          />
          {statusText}
        </span>
      </div>

      {/* Subtitle Metadata with Clean · Separators */}
      <p className="mt-2 text-[12.5px] sm:text-[13px] leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
        {subtitleText}
      </p>

      {/* Primary Full-Width Copy CTA (46px touch target) */}
      <button
        type="button"
        onClick={() => void handleCopy()}
        className="mt-4 flex w-full min-h-[46px] items-center justify-center gap-2 rounded-full bg-[#111317] text-white hover:bg-[#1F232B] dark:bg-[#F4F4F5] dark:text-[#111317] dark:hover:bg-white px-5 py-2.5 text-[14px] font-semibold tracking-tight transition-all active:scale-[0.985] cursor-pointer"
      >
        {copied ? (
          <>
            <Check className="h-4 w-4 text-emerald-400 dark:text-emerald-600 shrink-0" />
            <span>Copied to Clipboard</span>
          </>
        ) : (
          <>
            <Copy className="h-4 w-4 shrink-0" />
            <span>{promptBox.ctaLabel || 'Copy Complete Prompt'}</span>
          </>
        )}
      </button>

      {/* Secondary Action Row: Paste to Chat · Paste Clipboard · Adjust · Preview */}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {onPasteToChat && (
          <button
            type="button"
            onClick={handlePasteToChat}
            className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-full border border-black/[0.09] dark:border-white/[0.12] bg-black/[0.025] dark:bg-white/[0.04] hover:bg-black/[0.06] dark:hover:bg-white/[0.09] px-3.5 py-2 text-[12.5px] font-medium text-[#18181B] dark:text-[#E4E4E7] whitespace-nowrap transition-colors active:scale-[0.98] cursor-pointer"
          >
            {pastedToChat ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                <span>Pasted to Chat</span>
              </>
            ) : (
              <>
                <SendHorizontal className="h-3.5 w-3.5 shrink-0" />
                <span>Paste to Chat</span>
              </>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => void handlePasteFromClipboard()}
          className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-full border border-black/[0.09] dark:border-white/[0.12] bg-black/[0.025] dark:bg-white/[0.04] hover:bg-black/[0.06] dark:hover:bg-white/[0.09] px-3.5 py-2 text-[12.5px] font-medium text-[#18181B] dark:text-[#E4E4E7] whitespace-nowrap transition-colors active:scale-[0.98] cursor-pointer"
        >
          <ClipboardPaste className="h-3.5 w-3.5 shrink-0" />
          <span>Paste Here</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setIsCustomizing((prev) => !prev);
            if (!isCustomizing) setShowPreview(false);
          }}
          className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full border px-3.5 py-2 text-[12.5px] font-medium whitespace-nowrap transition-colors active:scale-[0.98] cursor-pointer ${
            isCustomizing
              ? 'border-[var(--nova-accent)]/50 bg-[var(--nova-accent)]/12 text-[#111317] dark:text-white'
              : 'border-black/[0.09] dark:border-white/[0.12] bg-black/[0.025] dark:bg-white/[0.04] hover:bg-black/[0.06] dark:hover:bg-white/[0.09] text-[#18181B] dark:text-[#E4E4E7]'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
          <span>{isCustomizing ? 'Done' : 'Adjust'}</span>
        </button>

        {!isCustomizing && (
          <button
            type="button"
            onClick={() => setShowPreview((prev) => !prev)}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full border border-black/[0.09] dark:border-white/[0.12] bg-transparent hover:bg-black/[0.05] dark:hover:bg-white/[0.07] px-3 py-2 text-[12.5px] font-medium text-[#52525B] dark:text-[#A1A1AA] whitespace-nowrap transition-colors cursor-pointer"
            title={showPreview ? 'Hide prompt text' : 'View prompt text'}
          >
            {showPreview ? (
              <>
                <EyeOff className="h-3.5 w-3.5 shrink-0" />
                <span>Hide</span>
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5 shrink-0" />
                <span>View</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Collapsible Clean Read-Only Preview */}
      {showPreview && !isCustomizing && (
        <div className="mt-3 max-h-64 overflow-y-auto rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-[#F8F9FA] dark:bg-[#0D1015] p-3.5 text-[12.5px] leading-relaxed text-[#27272A] dark:text-[#D4D4D8] whitespace-pre-wrap font-mono">
          {editableText}
        </div>
      )}

      {/* Interactive Customize / Adjust Editor with Bold Headline & Bold Importance Helpers */}
      {isCustomizing && (
        <div className="mt-3 space-y-2.5 rounded-2xl border border-black/[0.08] dark:border-white/[0.10] bg-[#F8F9FA] dark:bg-[#0D1015] p-3">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => applyFormatHelper('headline')}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-black/[0.08] dark:border-white/[0.10] bg-white dark:bg-[#171B22] px-2.5 py-1 text-[11.5px] font-semibold text-[#18181B] dark:text-[#E4E4E7] hover:border-[var(--nova-accent)]/50 transition-colors cursor-pointer"
                title="Wrap selected text as a bold main headline"
              >
                <Heading2 className="h-3.5 w-3.5 shrink-0" />
                <span>Bold Headline</span>
              </button>
              <button
                type="button"
                onClick={() => applyFormatHelper('bold')}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-black/[0.08] dark:border-white/[0.10] bg-white dark:bg-[#171B22] px-2.5 py-1 text-[11.5px] font-semibold text-[#18181B] dark:text-[#E4E4E7] hover:border-[var(--nova-accent)]/50 transition-colors cursor-pointer"
                title="Make selected text bold"
              >
                <Bold className="h-3.5 w-3.5 shrink-0" />
                <span>Bold</span>
              </button>
              <button
                type="button"
                onClick={() => applyFormatHelper('important')}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-black/[0.08] dark:border-white/[0.10] bg-white dark:bg-[#171B22] px-2.5 py-1 text-[11.5px] font-semibold text-amber-700 dark:text-amber-300 hover:border-amber-500/50 transition-colors cursor-pointer"
                title="Insert a bold Important callout line"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>Important</span>
              </button>
            </div>

            {isEdited && (
              <button
                type="button"
                onClick={() => setEditableText(promptBox.content)}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-xl px-2 py-1 text-[11.5px] font-medium text-[#71717A] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-white transition-colors cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset</span>
              </button>
            )}
          </div>

          {pasteNotice && (
            <div className="text-[11.5px] font-medium text-emerald-700 dark:text-emerald-300 px-1">
              {pasteNotice}
            </div>
          )}

          <textarea
            ref={editorRef}
            rows={7}
            value={editableText}
            onChange={(e) => setEditableText(e.target.value)}
            placeholder="Paste or customize your prompt here..."
            className="w-full resize-y rounded-xl border border-black/[0.08] dark:border-white/[0.10] bg-white dark:bg-[#14171D] p-3 text-[12.5px] leading-relaxed text-[#18181B] dark:text-[#F4F4F5] placeholder-[#A1A1AA] focus:outline-none focus:border-[var(--nova-accent)]/60 font-mono"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <span className="text-[11px] text-[#71717A] dark:text-[#9CA3AF] tabular-nums">
              {editableText.trim().length.toLocaleString()} chars
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
