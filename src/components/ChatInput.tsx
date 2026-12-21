import React, { useRef, useEffect, useState } from 'react';
import {
  ArrowUp,
  Square,
  Plus,
  Mic,
  MicOff,
  X,
  FileText,
  FileSpreadsheet,
  FileCode,
  FileAudio,
  FileVideo,
  FileArchive,
  Presentation,
  Globe,
  Loader2,
  AudioLines,
  ImagePlus,
  Upload,
} from 'lucide-react';
import { AttachedFile, ReasoningMode } from '../types/chat.ts';
import { triggerHaptic, HAPTIC_PATTERNS } from '../utils/haptics.ts';
import { requestNativeKeyboard } from '../utils/apiBase.ts';

export type ImageAspectOption = '1:1' | '16:9' | '9:16';

interface ChatInputProps {
  onSend: (text: string) => void;
  onStop: () => void;
  clearSignal?: number;
  externalDraft?: { id: number; text: string } | null;
  isStreaming: boolean;
  attachedFiles: AttachedFile[];
  onAddFiles: (files: FileList) => void;
  onRemoveFile: (id: string) => void;
  isUploadingFile: boolean;
  uploadError: string | null;
  onClearUploadError: () => void;
  isWebSearchActive: boolean;
  onToggleWebSearch: () => void;
  isListening: boolean;
  interimTranscript: string;
  onToggleListening: () => void;
  onOpenVoiceMode: () => void;
  imageGenActive?: boolean;
  imageAspectRatio?: ImageAspectOption;
  onToggleImageGen?: (active: boolean) => void;
  onChangeImageAspectRatio?: (ratio: ImageAspectOption) => void;
  reasoningMode?: ReasoningMode;
  onToggleThinkingMode?: () => void;
  disabled?: boolean;
  suppressAutoFocus?: boolean;
  focusTrigger?: string;
  isKeyboardOpen?: boolean;
}

/**
 * Glowing Transparent Liquid-Glass Bottom Composer + Separate Floating Action Orb.
 * Owns its own local draft text state so typing NEVER re-renders App.tsx or chat history.
 */
const ChatInputInner: React.FC<ChatInputProps> = ({
  onSend,
  onStop,
  clearSignal = 0,
  externalDraft = null,
  isStreaming,
  attachedFiles,
  onAddFiles,
  onRemoveFile,
  isUploadingFile,
  uploadError,
  onClearUploadError,
  isWebSearchActive,
  onToggleWebSearch,
  isListening,
  interimTranscript,
  onToggleListening,
  onOpenVoiceMode,
  imageGenActive = false,
  imageAspectRatio = '1:1',
  onToggleImageGen,
  onChangeImageAspectRatio,
  reasoningMode = 'balanced',
  onToggleThinkingMode,
  disabled,
  suppressAutoFocus = false,
  focusTrigger,
  isKeyboardOpen = false,
}) => {
  const [input, setInput] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const firstTapConsumedRef = useRef(false);
  const isComposingRef = useRef(false);
  const prevContentLenRef = useRef(0);

  // Clear local draft when App signals New Chat / Clear All / Voice Send
  useEffect(() => {
    if (clearSignal > 0) {
      setInput('');
    }
  }, [clearSignal]);

  // Populate composer from PromptCopyCard "Paste to Chat" without coupling normal typing to App state
  const lastExternalDraftIdRef = useRef<number>(0);
  useEffect(() => {
    if (!externalDraft || !externalDraft.id || externalDraft.id === lastExternalDraftIdRef.current) {
      return;
    }
    lastExternalDraftIdRef.current = externalDraft.id;
    setInput(externalDraft.text);
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      try {
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
      } catch {
        // Ignore focus errors
      }
    });
  }, [externalDraft]);

  const focusComposerAndOpenKeyboard = useRef<
    (opts?: { fromNative?: boolean; trustedGesture?: boolean }) => {
      ok: boolean;
      x?: number;
      y?: number;
    }
  >(() => ({ ok: false }));

  focusComposerAndOpenKeyboard.current = (opts = {}) => {
    const { fromNative = false, trustedGesture = false } = opts;
    if (disabled || suppressAutoFocus || document.hidden) return { ok: false };
    const el = textareaRef.current;
    if (!el) return { ok: false };

    // On mobile Chrome/Safari, if autoFocus already placed DOM focus without opening the
    // soft keyboard, blurring and immediately refocusing inside a trusted tap forces IME open.
    // Never blur inside Android APK WebView because blur immediately dismisses the native IME.
    const isAndroidApk = typeof window !== 'undefined' && Boolean(window.NovaAndroidBridge);
    if (!isAndroidApk && trustedGesture && document.activeElement === el) {
      try {
        el.blur();
      } catch {
        // Ignore blur errors
      }
    }

    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }

    try {
      const len = el.value.length;
      el.setSelectionRange(len, len);
    } catch {
      // Ignore selection range errors on non-focusable states
    }

    // Trigger Chromium Android VirtualKeyboard API when available
    try {
      const navWithVk = navigator as Navigator & {
        virtualKeyboard?: { show?: () => void };
      };
      navWithVk.virtualKeyboard?.show?.();
    } catch {
      // Browser may require user activation; handled on first tap
    }

    // Trigger Android WebView native InputMethodManager + WindowInsets IME when inside APK
    if (!fromNative) {
      requestNativeKeyboard();
    }

    const rect = el.getBoundingClientRect();
    const visible = rect.width > 4 && rect.height > 4;
    return {
      ok: visible,
      x: visible ? Math.round(rect.left + rect.width * 0.5) : undefined,
      y: visible ? Math.round(rect.top + rect.height * 0.5) : undefined,
    };
  };

  // Expose composer focus hook for native Android MainActivity (onPageFinished / onResume)
  useEffect(() => {
    window.__novaFocusComposer = () => focusComposerAndOpenKeyboard.current({ fromNative: true });
    return () => {
      if (window.__novaFocusComposer) {
        delete window.__novaFocusComposer;
      }
    };
  }, []);

  // Coordinate initial focus without ever fighting Android's native synthetic-tap IME launch
  const prevFocusTriggerRef = useRef<string | undefined>(focusTrigger);
  useEffect(() => {
    const isTriggerChange = prevFocusTriggerRef.current !== focusTrigger;
    prevFocusTriggerRef.current = focusTrigger;
    if (disabled || suppressAutoFocus) return;
    firstTapConsumedRef.current = false;
    const isAndroidApk = typeof window !== 'undefined' && Boolean(window.NovaAndroidBridge);

    let rafId = 0;
    if (!isAndroidApk) {
      // On web browsers, focus textarea cleanly on mount & New Chat
      rafId = window.requestAnimationFrame(() => {
        focusComposerAndOpenKeyboard.current({ fromNative: false, trustedGesture: false });
      });
    } else if (isTriggerChange && focusTrigger === 'new-chat') {
      // Inside Android APK, MainActivity handles cold-launch synthetic tap; on explicit New Chat, focus gently
      rafId = window.requestAnimationFrame(() => {
        focusComposerAndOpenKeyboard.current({ fromNative: false, trustedGesture: false });
      });
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [disabled, suppressAutoFocus, focusTrigger]);

  // Zero-freeze textarea height sync:
  // - Never mutates layout during active Android IME composition (swipe / Hinglish predictive typing)
  // - Never resets height to 'auto' when typing forward (avoids WebView layout-collapse storms that freeze Gboard)
  // - Only measures shrink when text was deleted or cleared
  const lastTextareaHeightRef = useRef<number>(36);
  const syncTextareaHeight = (content: string) => {
    const target = textareaRef.current;
    if (!target) return;
    if (!content) {
      prevContentLenRef.current = 0;
      if (lastTextareaHeightRef.current !== 36) {
        target.style.height = '36px';
        lastTextareaHeightRef.current = 36;
      }
      return;
    }
    const prevLen = prevContentLenRef.current;
    prevContentLenRef.current = content.length;

    // Fast path: short single-line input never overflows 36px — zero DOM read/write!
    if (!content.includes('\n') && content.length < 28 && lastTextareaHeightRef.current === 36) {
      return;
    }

    // Forward typing: grow cleanly from scrollHeight without collapsing to 'auto'
    if (content.length >= prevLen) {
      const needed = Math.max(36, Math.min(target.scrollHeight, 148));
      if (needed > lastTextareaHeightRef.current + 2) {
        target.style.height = `${needed}px`;
        lastTextareaHeightRef.current = needed;
      }
      return;
    }

    // Backspace/delete: allow smooth shrink back down
    const prevHeight = target.style.height;
    target.style.height = 'auto';
    const nextHeight = Math.max(36, Math.min(target.scrollHeight, 148));
    if (nextHeight !== lastTextareaHeightRef.current) {
      target.style.height = `${nextHeight}px`;
      lastTextareaHeightRef.current = nextHeight;
    } else {
      target.style.height = prevHeight || `${nextHeight}px`;
    }
  };

  useEffect(() => {
    if (isComposingRef.current) return;
    const content = input || interimTranscript;
    if (!content) {
      syncTextareaHeight('');
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      if (!isComposingRef.current) {
        syncTextareaHeight(content);
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [input, interimTranscript]);

  // Close Tools popover on outside click or Escape
  useEffect(() => {
    if (!toolsOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setToolsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setToolsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [toolsOpen]);

  const submitCurrentMessage = () => {
    const trimmed = input.trim();
    if (isStreaming || isUploadingFile || (!trimmed && attachedFiles.length === 0)) return;
    triggerHaptic(HAPTIC_PATTERNS.sendOrb);
    setInput('');
    onSend(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitCurrentMessage();
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onAddFiles(e.target.files);
      e.target.value = '';
    }
  };

  const renderFileIcon = (file: AttachedFile) => {
    switch (file.category) {
      case 'spreadsheet':
        return <FileSpreadsheet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />;
      case 'presentation':
        return <Presentation className="h-4 w-4 text-amber-600 dark:text-amber-400" />;
      case 'code':
      case 'data':
        return <FileCode className="h-4 w-4 nova-accent-text" />;
      case 'audio':
        return <FileAudio className="h-4 w-4 text-amber-600 dark:text-amber-400" />;
      case 'video':
        return <FileVideo className="h-4 w-4 text-rose-600 dark:text-rose-400" />;
      case 'archive':
        return <FileArchive className="h-4 w-4 text-stone-500 dark:text-stone-400" />;
      default:
        return <FileText className="h-4 w-4 nova-accent-text" />;
    }
  };

  const displayValue =
    isListening && interimTranscript
      ? input
        ? `${input} ${interimTranscript}`
        : interimTranscript
      : input;

  const hasTypedOrAttached = displayValue.trim().length > 0 || attachedFiles.length > 0;
  const canSend = hasTypedOrAttached && !isStreaming && !isUploadingFile;
  const isThinkingActive = reasoningMode === 'thinking' || reasoningMode === 'pro';

  const isAndroidApk = typeof window !== 'undefined' && Boolean(window.NovaAndroidBridge);

  return (
    <div
      style={{
        bottom:
          !isAndroidApk && isKeyboardOpen
            ? '12px'
            : 'calc(max(env(safe-area-inset-bottom, 0px), var(--nova-nav-bar-bottom, 0px)) + 28px)',
      }}
      className="pointer-events-none absolute inset-x-0 z-30 w-full px-3.5 sm:px-5 pt-2"
    >
      <div className="mx-auto w-full max-w-[920px]">
        {/* Upload error notice */}
        {uploadError && (
          <div className="pointer-events-auto mb-2 flex items-center justify-between rounded-full bg-red-50/90 dark:bg-red-950/75 backdrop-blur-md border border-red-200 dark:border-red-900/60 px-4 py-1.5 text-xs text-red-700 dark:text-red-300 shadow-sm">
            <span className="truncate">{uploadError}</span>
            <button
              type="button"
              onClick={onClearUploadError}
              aria-label="Dismiss error"
              className="ml-2 p-0.5 text-red-600 dark:text-red-300 hover:opacity-75 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Active Tool / Attached Files Preview Row (only rendered when active) */}
        {(attachedFiles.length > 0 || imageGenActive || isWebSearchActive) && (
          <div className="pointer-events-auto mb-2 flex flex-wrap items-center gap-1.5 px-1.5">
            {imageGenActive && (
              <div
                data-testid="active-image-mode-chip"
                className="nova-glass-surface nova-accent-soft nova-pop-in flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium"
              >
                <ImagePlus className="h-3.5 w-3.5 shrink-0" />
                <span>Create Image</span>
                <div className="flex items-center gap-1 border-l border-current/20 pl-2">
                  {(['1:1', '16:9', '9:16'] as ImageAspectOption[]).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => onChangeImageAspectRatio?.(ratio)}
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                        imageAspectRatio === ratio
                          ? 'nova-accent-bg'
                          : 'opacity-70 hover:opacity-100'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => onToggleImageGen?.(false)}
                  aria-label="Disable image creation mode"
                  className="rounded-full p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {isWebSearchActive && !imageGenActive && (
              <div
                data-testid="active-web-search-chip"
                className="nova-glass-surface nova-accent-soft flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium"
              >
                <Globe className="h-3.5 w-3.5 shrink-0" />
                <span>Web Search</span>
                <button
                  type="button"
                  onClick={onToggleWebSearch}
                  aria-label="Disable Live Web Search"
                  className="rounded-full p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {attachedFiles.map((file) => (
              <div
                key={file.id}
                className="nova-glass-surface flex items-center gap-2 rounded-full px-3 py-1 text-xs text-[#18181B] dark:text-[#F4F4F5]"
              >
                {file.isImage && file.base64Data ? (
                  <img
                    src={file.base64Data}
                    alt={file.name}
                    className="h-5 w-5 rounded-full object-cover border border-black/10 dark:border-white/15"
                  />
                ) : (
                  renderFileIcon(file)
                )}
                <span className="max-w-[140px] truncate font-medium">{file.name}</span>
                <button
                  type="button"
                  onClick={() => onRemoveFile(file.id)}
                  aria-label={`Remove ${file.name}`}
                  className="rounded-full p-0.5 text-[#71717A] hover:text-[#18181B] dark:hover:text-white transition-colors cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Glowing Transparent Liquid-Glass Composer Pill + Separate Right Glowing Orb */}
        <div className="pointer-events-auto relative flex items-end gap-1.5 sm:gap-2">
          {/* Wider, Longer Transparent Glowing Liquid-Glass Writing Bar: [+] Input [Mic] */}
          <div
            data-testid="chat-composer"
            onClick={(e) => {
              const target = e.target as HTMLElement | null;
              if (target && !target.closest('button, textarea')) {
                firstTapConsumedRef.current = true;
                focusComposerAndOpenKeyboard.current({ fromNative: false, trustedGesture: true });
              }
            }}
            className={`nova-composer-raised ${
              isStreaming ? 'nova-composer-working' : ''
            } relative flex flex-1 min-w-0 min-h-[50px] items-end gap-1.5 rounded-[26px] px-2 py-[5px] transition-[border-color,box-shadow] duration-150`}
          >
            {/* Dedicated frosted blur-glass layer behind textarea so Chromium Android IME InputConnection never stalls */}
            <div
              aria-hidden="true"
              className="nova-composer-glass-bg pointer-events-none absolute inset-0 rounded-[26px]"
            />
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,application/pdf,image/*,.doc,.docx,.xls,.xlsx,.csv,.txt,.md,.json,.zip,*/*"
              onChange={handleFileChange}
              className="hidden"
            />

            {/* Left [+] Tools Popover (Web Search, Attach File, Create Image) */}
            <div className="relative z-10 flex shrink-0 items-center pb-[1px]" ref={popoverRef}>
              <button
                type="button"
                data-testid="composer-tools-btn"
                onClick={() => setToolsOpen((prev) => !prev)}
                disabled={isUploadingFile}
                title="Tools & Attachments"
                aria-label="Open tools and attachments"
                aria-expanded={toolsOpen}
                className={`flex h-9 w-9 items-center justify-center rounded-full transition-all cursor-pointer disabled:opacity-50 ${
                  toolsOpen || imageGenActive || isWebSearchActive
                    ? 'nova-accent-soft backdrop-blur-md border'
                    : 'nova-composer-inner-btn text-[#3F3F46] dark:text-white/90 hover:text-[#18181B] dark:hover:text-white'
                }`}
              >
                {isUploadingFile ? (
                  <Loader2 className="h-[18px] w-[18px] animate-spin nova-accent-text" />
                ) : (
                  <Plus
                    className={`h-[19px] w-[19px] transition-transform duration-200 ${
                      toolsOpen ? 'rotate-45' : ''
                    }`}
                    strokeWidth={2}
                  />
                )}
              </button>

              {/* Translucent Blurred Liquid-Glass Tools Popover */}
              {toolsOpen && (
                <div
                  data-testid="composer-tools-popover"
                  className="nova-glass-popover nova-pop-in origin-bottom-left absolute bottom-[56px] left-0 z-40 w-[264px] rounded-[22px] p-2 space-y-1"
                >
                  <button
                    type="button"
                    data-testid="tool-web-search"
                    onClick={() => {
                      onToggleWebSearch();
                      setToolsOpen(false);
                      textareaRef.current?.focus();
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition-all cursor-pointer ${
                      isWebSearchActive
                        ? 'nova-settings-tile-active'
                        : 'border border-transparent text-[#18181B] dark:text-[#F4F4F5] hover:bg-white/45 dark:hover:bg-white/[0.08]'
                    }`}
                  >
                    <span className="nova-settings-icon-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-xl">
                      <Globe className="h-4 w-4 nova-accent-text" />
                    </span>
                    <div>
                      <div className="font-semibold">{isWebSearchActive ? 'Disable Web Search' : 'Live Web Search'}</div>
                      <div className="text-[10.5px] text-[#71717A] dark:text-[#9CA3AF]">
                        Real-time web &amp; source citations
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    data-testid="tool-upload-file"
                    onClick={() => {
                      setToolsOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="flex w-full items-center gap-3 rounded-xl border border-transparent px-2.5 py-2 text-left text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:bg-white/45 dark:hover:bg-white/[0.08] transition-all cursor-pointer"
                  >
                    <span className="nova-settings-icon-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-xl">
                      <Upload className="h-4 w-4 nova-accent-text" />
                    </span>
                    <div>
                      <div className="font-semibold">Upload File or Photo</div>
                      <div className="text-[10.5px] text-[#71717A] dark:text-[#9CA3AF]">
                        PDF, DOCX, Code, CSV, Image, Audio
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    data-testid="tool-create-image"
                    onClick={() => {
                      onToggleImageGen?.(!imageGenActive);
                      setToolsOpen(false);
                      textareaRef.current?.focus();
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition-all cursor-pointer ${
                      imageGenActive
                        ? 'nova-settings-tile-active'
                        : 'border border-transparent text-[#18181B] dark:text-[#F4F4F5] hover:bg-white/45 dark:hover:bg-white/[0.08]'
                    }`}
                  >
                    <span className="nova-settings-icon-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-xl">
                      <ImagePlus className="h-4 w-4 nova-accent-text" />
                    </span>
                    <div>
                      <div className="font-semibold">Create Image</div>
                      <div className="text-[10.5px] text-[#71717A] dark:text-[#9CA3AF]">
                        AI Image Generation
                      </div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            {/* Auto-Growing Message Textarea */}
            <textarea
              ref={textareaRef}
              autoFocus={!suppressAutoFocus}
              inputMode="text"
              enterKeyHint="send"
              autoCapitalize="sentences"
              rows={1}
              value={displayValue}
              onPointerDown={() => {
                firstTapConsumedRef.current = true;
              }}
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={(e) => {
                isComposingRef.current = false;
                const val = (e.target as HTMLTextAreaElement).value;
                setInput(val);
                window.requestAnimationFrame(() => syncTextareaHeight(val));
              }}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                isListening
                  ? 'Listening...'
                  : imageGenActive
                  ? 'Describe the image to create...'
                  : isThinkingActive
                  ? 'Ask a deep reasoning question...'
                  : isWebSearchActive
                  ? 'Search the live web...'
                  : 'Type a message...'
              }
              disabled={disabled}
              aria-label="Type a message"
              className="nova-no-scrollbar relative z-10 flex-1 min-w-0 resize-none appearance-none border-0 bg-transparent px-2.5 py-[7px] text-[15px] text-[#18181B] dark:text-white placeholder-[#71717A] dark:placeholder-white/55 outline-none ring-0 shadow-none focus:outline-none focus:ring-0 leading-[22px] min-h-[36px] max-h-[152px] overflow-y-auto"
            />

            {/* Right Inside Bar: Voice Dictation Mic */}
            <div className="relative z-10 flex shrink-0 items-center pb-[1px]">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(isListening ? HAPTIC_PATTERNS.micStop : HAPTIC_PATTERNS.micStart);
                  onToggleListening();
                }}
                title={isListening ? 'Stop dictation' : 'Voice dictation'}
                aria-label={isListening ? 'Stop dictation' : 'Voice dictation'}
                className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors cursor-pointer ${
                  isListening
                    ? 'bg-red-600 text-white hover:bg-red-500 shadow-sm'
                    : 'nova-composer-inner-btn text-[#3F3F46] dark:text-white/85 hover:text-[#18181B] dark:hover:text-white'
                }`}
              >
                {isListening ? (
                  <MicOff className="h-[17px] w-[17px]" />
                ) : (
                  <Mic className="h-[17px] w-[17px]" />
                )}
              </button>
            </div>
          </div>

          {/* Separate Circular Glowing Right Orb:
              - While streaming: Stop (■)
              - ONLY when user has typed text or attached a file: Send (↑)
              - When empty: Live Voice Mode (AudioLines waveform orb) */}
          {isStreaming ? (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(HAPTIC_PATTERNS.stopOrb);
                onStop();
              }}
              title="Stop generating"
              aria-label="Stop generating"
              className="nova-send-orb nova-send-orb-stop flex h-[50px] w-[50px] shrink-0 items-center justify-center cursor-pointer active:scale-95"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : hasTypedOrAttached ? (
            <button
              type="button"
              onClick={submitCurrentMessage}
              disabled={!canSend}
              title="Send message"
              aria-label="Send message"
              data-testid="send-message-btn"
              className={`nova-send-orb flex h-[50px] w-[50px] shrink-0 items-center justify-center ${
                canSend
                  ? 'nova-send-orb-active cursor-pointer'
                  : 'nova-send-orb-idle cursor-not-allowed'
              }`}
            >
              <ArrowUp className="h-[20px] w-[20px]" strokeWidth={2.5} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(HAPTIC_PATTERNS.voiceModeOn);
                onOpenVoiceMode();
              }}
              title="Open Xenosh Live Voice Mode"
              aria-label="Open Xenosh Live Voice Mode"
              data-testid="open-voice-mode-btn"
              className="nova-send-orb nova-send-orb-live flex h-[50px] w-[50px] shrink-0 items-center justify-center cursor-pointer"
            >
              <AudioLines className="h-[21px] w-[21px]" strokeWidth={2.2} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const ChatInput = React.memo(ChatInputInner);
