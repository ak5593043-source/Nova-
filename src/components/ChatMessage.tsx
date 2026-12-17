import React, { useState, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import {
  Copy,
  Check,
  Volume2,
  Pause,
  Play,
  Square,
  RotateCcw,
  Pencil,
  FileText,
  FileSpreadsheet,
  FileCode,
  FileAudio,
  FileVideo,
  FileArchive,
  Presentation,
  AlertCircle,
  Loader2,
  FileDown,
  Download,
  Globe,
  ExternalLink,
} from 'lucide-react';
import { Message, AttachedFile, SearchSource, TextEmphasisMode } from '../types/chat.ts';
import { PlaybackState } from '../hooks/useSpeech.ts';
import {
  extractPdfPayload,
  isPdfRequestPrompt,
  repairLatexControlChars,
  PdfPayload,
} from '../utils/pdfParser.ts';
import {
  extractDailyActionsPayload,
  DailyActionPayload,
} from '../utils/dailyActionParser.ts';
import {
  extractPromptBoxesPayload,
  PromptBoxPayload,
} from '../utils/promptBoxParser.ts';
import { DailyActionCard } from './DailyActionCard.tsx';
import { PromptCopyCard } from './PromptCopyCard.tsx';
import { enhanceConversationBoldMarkdown } from '../utils/boldMarkdownEnhancer.ts';
import {
  normalizeMathMarkdown,
  shouldAllowPlainTextCodeBlock,
  KATEX_REHYPE_OPTIONS,
} from '../utils/mathMarkdown.ts';
import {
  useTypewriterStream,
  TYPEWRITER_TRAIL_DURATION_MS,
} from '../hooks/useTypewriterStream.ts';
import { rehypeTypewriterTrail } from '../utils/rehypeTypewriterTrail.ts';
import { extractFollowUpsPayload, detectFollowUpLanguage } from '../utils/followUpParser.ts';
import { PdfActionCard } from './PdfActionCard.tsx';
import { UtilityFileCard } from './UtilityFileCard.tsx';
import { parseTargetSizeKb } from '../utils/mediaUtilityEngine.ts';
import { SourceFavicon, extractDomainName } from './SourcesDrawer.tsx';
import { ProductCardsGrid } from './ProductCardsGrid.tsx';
import { VisualReferenceGallery } from './VisualReferenceGallery.tsx';
import { FollowUpSuggestions } from './FollowUpSuggestions.tsx';
import {
  MermaidDiagramBlock,
  ChartJsBlock,
  EducationalSvgBlock,
} from './RichVisualBlock.tsx';
import { getInitialUserInstaStyle } from '../utils/instaMessageGradient.ts';

function extractPlainText(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractPlainText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractPlainText(node.props.children);
  }
  return '';
}

type TopicTone = 'formula' | 'important' | 'concept' | 'example' | 'warning' | 'topic' | 'neutral';

function classifyTopicTone(rawText: string, allowGenericTopic = false): TopicTone {
  const clean = (rawText || '').trim();
  if (!clean) return 'neutral';

  if (
    /\b(formula|formulas|equation|equations|theorem|proof|derivation|identity|identities|law|rule|constant|si\s*unit|unit|reaction|chemical\s*equation)\b|सूत्र|समीकरण|प्रमेय|नियम|अभिक्रिया/i.test(
      clean
    )
  ) {
    return 'formula';
  }
  if (
    /\b(important|key\s*points?|key\s*takeaway|takeaway|exam\s*tip|tip|note|remember|highlight|summary|conclusion|vvi|imp|shortcut|trick|must\s*know|board\s*exam)\b|महत्वपूर्ण|खास\s*बात|याद\s*रखें|निष्कर्ष|सारांश|जरूरी|मुख्य\s*बिंदु/i.test(
      clean
    )
  ) {
    return 'important';
  }
  if (
    /\b(warning|caution|common\s*mistake|mistake|error|avoid|exception|limitation|limitations|disadvantage|disadvantages|cons|side\s*effects?|risk|don't)\b|सावधानी|गलती|अपवाद|सीमाएं|नुकसान|खतरा/i.test(
      clean
    )
  ) {
    return 'warning';
  }
  if (
    /\b(example|examples|solution|solved|final\s*answer|answer|output|result|case\s*study|practical|application|applications|uses|benefits|pros|advantage|advantages)\b|उदाहरण|हल|उत्तर|परिणाम|उपयोग|फायदे|लाभ/i.test(
      clean
    )
  ) {
    return 'example';
  }
  if (
    /\b(definition|meaning|concept|overview|introduction|what\s+is|mechanism|process|steps?|working|types?|classification|properties|features|structure|function|functions|difference|comparison|causes?|effects?)\b|परिभाषा|अर्थ|प्रकार|गुण|प्रक्रिया|चरण|संरचना|कार्य|अंतर|कारण/i.test(
      clean
    )
  ) {
    return 'concept';
  }
  // Point-by-point topic lead-ins like "Light Reaction:" or "Step 1:"
  if (allowGenericTopic && clean.length <= 52 && /[:—–-]\s*$/.test(clean)) {
    return 'topic';
  }
  return 'neutral';
}

const HEADING_TONE_CLASS: Record<TopicTone, string> = {
  formula: 'text-violet-700 dark:text-violet-300',
  important: 'text-amber-700 dark:text-amber-300',
  concept: 'text-sky-700 dark:text-sky-300',
  example: 'text-emerald-700 dark:text-emerald-300',
  warning: 'text-rose-700 dark:text-rose-300',
  topic: 'text-teal-700 dark:text-teal-300',
  neutral: 'text-indigo-700 dark:text-indigo-300',
};

const STRONG_TONE_CLASS: Record<TopicTone, string> = {
  formula:
    'font-bold text-violet-700 dark:text-violet-300 bg-violet-500/[0.10] dark:bg-violet-400/[0.15] rounded-md px-1.5 py-0.5',
  important:
    'font-bold text-amber-800 dark:text-amber-300 bg-amber-500/[0.14] dark:bg-amber-400/[0.16] rounded-md px-1.5 py-0.5',
  concept:
    'font-bold text-sky-700 dark:text-sky-300 bg-sky-500/[0.10] dark:bg-sky-400/[0.15] rounded-md px-1.5 py-0.5',
  example:
    'font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-500/[0.11] dark:bg-emerald-400/[0.15] rounded-md px-1.5 py-0.5',
  warning:
    'font-bold text-rose-700 dark:text-rose-300 bg-rose-500/[0.11] dark:bg-rose-400/[0.15] rounded-md px-1.5 py-0.5',
  topic: 'font-bold text-teal-700 dark:text-teal-300',
  neutral: 'font-bold text-[#111317] dark:text-white',
};

const STRONG_HIGHLIGHT_BOOST_CLASS: Record<TopicTone, string> = {
  formula:
    'font-bold text-violet-800 dark:text-violet-200 bg-violet-500/[0.16] dark:bg-violet-400/[0.22] rounded-md px-1.5 py-0.5',
  important:
    'font-bold text-amber-900 dark:text-amber-200 bg-amber-500/[0.22] dark:bg-amber-400/[0.24] rounded-md px-1.5 py-0.5',
  concept:
    'font-bold text-sky-800 dark:text-sky-200 bg-sky-500/[0.16] dark:bg-sky-400/[0.22] rounded-md px-1.5 py-0.5',
  example:
    'font-bold text-emerald-800 dark:text-emerald-200 bg-emerald-500/[0.16] dark:bg-emerald-400/[0.22] rounded-md px-1.5 py-0.5',
  warning:
    'font-bold text-rose-800 dark:text-rose-200 bg-rose-500/[0.16] dark:bg-rose-400/[0.22] rounded-md px-1.5 py-0.5',
  topic: 'font-bold text-teal-800 dark:text-teal-200 bg-teal-500/[0.10] dark:bg-teal-400/[0.15] rounded-md px-1 py-0.5',
  neutral: 'font-bold text-[#09090B] dark:text-white',
};

const BLOCKQUOTE_TONE_CLASS: Record<TopicTone, string> = {
  formula:
    'bg-violet-50/85 dark:bg-violet-950/35 border-violet-200/80 dark:border-violet-400/25 text-violet-950 dark:text-violet-100',
  important:
    'bg-amber-50/90 dark:bg-amber-950/35 border-amber-200/90 dark:border-amber-400/25 text-amber-950 dark:text-amber-100',
  concept:
    'bg-sky-50/85 dark:bg-sky-950/35 border-sky-200/80 dark:border-sky-400/25 text-sky-950 dark:text-sky-100',
  example:
    'bg-emerald-50/85 dark:bg-emerald-950/35 border-emerald-200/80 dark:border-emerald-400/25 text-emerald-950 dark:text-emerald-100',
  warning:
    'bg-rose-50/85 dark:bg-rose-950/35 border-rose-200/80 dark:border-rose-400/25 text-rose-950 dark:text-rose-100',
  topic:
    'bg-teal-50/80 dark:bg-teal-950/30 border-teal-200/80 dark:border-teal-400/25 text-teal-950 dark:text-teal-100',
  neutral:
    'bg-[#F5F5F4] dark:bg-[#15191E] border-[#E7E5E4] dark:border-[#252A32] text-[#3F3F46] dark:text-[#D4D4D8]',
};

const EXPLICIT_VISUAL_DIAGRAM_RE =
  /\b(diagram|diagrams|flowchart|flow\s*chart|sequence\s*diagram|mind\s*map|block\s*diagram|circuit\s+diagram|ray\s+diagram|architecture\s+diagram|system\s+diagram|er\s+diagram|bar\s*chart|pie\s*chart|line\s*chart|scatter\s*plot|chart|graph|plot|draw\s+(?:a|an|me)?\s*(?:diagram|chart|graph|flowchart|svg|circuit|map)|svg\s*(?:diagram|illustration)|show\s+(?:me\s+)?(?:a\s+|an\s+|the\s+)?(?:image|images|photo|photos|picture|pictures|diagram|diagrams|map|chart|visuals?)|with\s+(?:image|images|photo|photos|picture|pictures|diagram|diagrams|visuals?)|(?:image|images|photo|photos|picture|pictures|pic|pics|map|chart|diagram|visuals?)\s*(?:dikhao|dikha\s*do|bhejo|batao|banao|bana\s*do|ke\s*sath|saath|bhi|use\s*karo|chahiye|de\s*do)|visual(?:ize|ly\s+show|ly\s+explain|s?\s*dikhao)|tasveer|chitra)\b|डायग्राम|फ्लोचार्ट|ग्राफ|चार्ट|चित्र|तस्वीर|मैप\s*बना/i;

const EXPLICIT_SVG_CODE_RE =
  /\b(svg\s+code|code\s+for\s+(?:an?\s+)?svg|html\s+svg|write\s+(?:an?\s+)?svg|svg\s+icon\s+code|svg\s+snippet)\b/i;

function isExplicitDiagramOrVisualPrompt(prompt: string): boolean {
  const q = (prompt || '').trim();
  if (!q) return false;
  return EXPLICIT_VISUAL_DIAGRAM_RE.test(q);
}

function stripUnsolicitedDiagramFences(markdown: string): string {
  if (!markdown) return markdown;
  return markdown
    .replace(/```(?:mermaid|chart|chartjs|diagram)\b[^\n]*\n[\s\S]*?(?:```|$)/gi, '')
    .replace(/```svg\b[^\n]*\n[\s\S]*?(?:```|$)/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

interface ChatMessageProps {
  message: Message;
  messageIndex?: number;
  previousUserPrompt?: string;
  isStreaming?: boolean;
  theme?: 'light' | 'dark';
  onTypewriterProgress?: () => void;
  onRegenerate?: () => void;
  onEditMessage?: (newContent: string) => void;
  onOpenSources?: (sources: SearchSource[]) => void;
  onPlay: (text: string, messageId: string) => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  playbackState: PlaybackState;
  activeSpeakingId: string | null;
  isLatestAssistant?: boolean;
  onSelectFollowUp?: (suggestion: string) => void;
  disableFollowUps?: boolean;
  textEmphasisMode?: TextEmphasisMode;
  onPasteToChat?: (text: string) => void;
}

const COUNCIL_ACTIVE_STAGES = new Set([
  'Analysing question',
  'Selecting AI experts',
  'Consulting experts',
  'Comparing answers',
  'Evaluating disagreements',
  'Preparing final answer',
  'Council completed',
  'Council partially completed',
]);

const NovaCouncilStatusIndicator: React.FC<{
  label: string;
  state: 'active' | 'completed' | 'partial';
  note?: string;
}> = ({ label, state, note }) => {
  const isActive = state === 'active';
  const isPartial = state === 'partial';

  return (
    <div
      data-testid="nova-council-status"
      data-council-state={state}
      title={note || label}
      aria-live={isActive ? 'polite' : undefined}
      className={[
        'inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-[11px] font-medium tracking-[-0.01em] transition-all duration-300 max-w-full',
        isActive ? 'nova-working-shine-pill' : '',
        isPartial
          ? 'border-sky-300/80 bg-sky-50/90 text-sky-800 dark:border-sky-400/25 dark:bg-sky-500/[0.11] dark:text-sky-200'
          : 'border-blue-200/90 bg-blue-50/90 text-blue-700 dark:border-blue-400/25 dark:bg-blue-500/[0.11] dark:text-blue-200',
      ].join(' ')}
    >
      <span className="relative flex h-2 w-2 shrink-0 items-center justify-center">
        {isActive && (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-500/60 dark:bg-blue-400/60" />
        )}
        <span
          className={[
            'relative inline-flex h-1.5 w-1.5 rounded-full',
            isPartial
              ? 'bg-sky-500 dark:bg-sky-400'
              : 'bg-blue-600 dark:bg-blue-400',
          ].join(' ')}
        />
      </span>
      <span className={`truncate ${isActive ? 'nova-working-shine-text font-semibold' : ''}`}>{label}</span>
    </div>
  );
};

const NovaWritingIndicator: React.FC<{
  hasContent: boolean;
  streamingPhase?: string;
  streamingPhaseKind?: Message['streamingPhaseKind'];
  isImageGenerating?: boolean;
  imageProgress?: number;
  imageProgressStage?: string;
  imageProgressEngine?: string;
}> = ({
  hasContent,
  streamingPhase,
  streamingPhaseKind,
  isImageGenerating,
  imageProgress,
  imageProgressStage,
  imageProgressEngine,
}) => {
  if (isImageGenerating && !hasContent) {
    const pct =
      typeof imageProgress === 'number' && Number.isFinite(imageProgress)
        ? Math.max(0, Math.min(100, Math.round(imageProgress)))
        : 0;
    const blurPx = Math.max(0, Number(((100 - pct) * 0.22).toFixed(1)));
    const stageLabel = imageProgressStage || streamingPhase || 'Creating your image...';

    return (
      <div
        data-testid="nova-image-shimmer"
        className="mt-2 w-full max-w-sm rounded-2xl border border-[#E7E5E4] dark:border-[#252A32] p-3 space-y-2.5 bg-[#F5F5F4]/70 dark:bg-[#101318] shadow-sm"
      >
        {/* ChatGPT-style Progressive Clarity Canvas with Real % Readout */}
        <div className="relative h-52 w-full overflow-hidden rounded-xl border border-black/5 dark:border-white/10 bg-[#0D1117]">
          {/* Atmospheric diffusion layer that progressively clears as % rises */}
          <div
            className="nova-img-shimmer absolute inset-0 transition-all duration-500 ease-out"
            style={{
              filter: `blur(${blurPx}px)`,
              opacity: 0.45 + (pct / 100) * 0.45,
              transform: `scale(${1 + (100 - pct) * 0.0012})`,
            }}
          />
          {/* Top-to-bottom clarity reveal sweep synced to actual completion % */}
          <div
            className="absolute inset-x-0 top-0 transition-all duration-500 ease-out pointer-events-none"
            style={{
              height: `${pct}%`,
              background:
                'linear-gradient(180deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0.14) 85%, rgba(255,255,255,0.28) 100%)',
              borderBottom: pct > 0 && pct < 100 ? '1px solid rgba(255,255,255,0.45)' : 'none',
            }}
          />

          {/* Centered Crisp Live Percentage Badge */}
          <div className="relative z-10 flex h-full flex-col items-center justify-center px-4 text-center">
            <div className="rounded-2xl bg-black/55 backdrop-blur-md border border-white/15 px-4 py-2.5 shadow-lg">
              <div className="flex items-baseline justify-center gap-1 text-white">
                <span
                  data-testid="nova-image-progress-pct"
                  className="text-2xl font-bold tracking-tight tabular-nums"
                >
                  {pct}%
                </span>
                <span className="text-[11px] font-medium text-white/75 uppercase tracking-wider">
                  Clear
                </span>
              </div>
              {imageProgressEngine && (
                <div className="mt-0.5 text-[10px] font-medium text-white/70 truncate max-w-[200px]">
                  {imageProgressEngine}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* High-Precision Progress Bar + Live Stage */}
        <div className="space-y-1.5">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
            <div
              className="h-full rounded-full transition-all duration-300 ease-out"
              style={{
                width: `${Math.max(2, pct)}%`,
                background: 'linear-gradient(90deg, var(--nova-accent), var(--nova-accent-secondary, var(--nova-accent)))',
              }}
            />
          </div>
          <div className="flex items-center justify-between gap-2 text-xs font-medium">
            <span className="flex items-center gap-1.5 nova-accent-text truncate">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              <span className="nova-working-shine-text truncate font-semibold">{stageLabel}</span>
            </span>
            <span className="shrink-0 tabular-nums text-[11px] font-semibold text-[#52525B] dark:text-[#A1A1AA]">
              {pct}%
            </span>
          </div>
        </div>
      </div>
    );
  }

  const isCouncilPhase =
    streamingPhaseKind === 'council' ||
    (typeof streamingPhase === 'string' && COUNCIL_ACTIVE_STAGES.has(streamingPhase));

  if (hasContent) {
    const liveWritingLabel =
      isCouncilPhase && streamingPhase
        ? streamingPhase
        : typeof streamingPhase === 'string' && /writing/i.test(streamingPhase)
        ? streamingPhase
        : 'Writing...';

    return (
      <div
        data-testid="nova-writing-live"
        aria-label={liveWritingLabel}
        className="mt-2 inline-flex items-center gap-2"
      >
        {isCouncilPhase && streamingPhase ? (
          <NovaCouncilStatusIndicator label={streamingPhase} state="active" />
        ) : (
          <>
            <span className="inline-flex items-center gap-1 rounded-full px-1.5 py-1 nova-accent-text">
              <span
                className="h-1.5 w-1.5 rounded-full bg-current nova-typing-dot"
                style={{ animationDelay: '0ms' }}
              />
              <span
                className="h-1.5 w-1.5 rounded-full bg-current nova-typing-dot"
                style={{ animationDelay: '160ms' }}
              />
              <span
                className="h-1.5 w-1.5 rounded-full bg-current nova-typing-dot"
                style={{ animationDelay: '320ms' }}
              />
            </span>
            <span className="nova-working-shine-text text-xs font-semibold">
              {liveWritingLabel}
            </span>
          </>
        )}
      </div>
    );
  }

  if (isCouncilPhase && streamingPhase) {
    return (
      <div className="flex items-center py-1">
        <NovaCouncilStatusIndicator label={streamingPhase} state="active" />
      </div>
    );
  }

  const label =
    typeof streamingPhase === 'string' && streamingPhase.trim().length > 0
      ? streamingPhase.trim()
      : streamingPhaseKind === 'search'
      ? 'Searching the web...'
      : streamingPhaseKind === 'understanding'
      ? 'Understanding question...'
      : streamingPhaseKind === 'writing'
      ? 'Writing...'
      : 'Thinking...';

  return (
    <div
      data-testid="nova-thinking-indicator"
      aria-label={label}
      className="flex items-center gap-3 py-1.5"
    >
      <div className="nova-glass-surface nova-working-shine-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-2.5">
        <span
          className="h-2 w-2 rounded-full nova-typing-dot"
          style={{ backgroundColor: 'var(--nova-accent)', animationDelay: '0ms' }}
        />
        <span
          className="h-2 w-2 rounded-full nova-typing-dot"
          style={{ backgroundColor: 'var(--nova-accent-secondary)', animationDelay: '160ms' }}
        />
        <span
          className="h-2 w-2 rounded-full nova-typing-dot"
          style={{ backgroundColor: 'var(--nova-accent)', animationDelay: '320ms' }}
        />
      </div>
      <span className="nova-working-shine-text text-[13px] font-semibold tracking-tight">
        {label}
      </span>
    </div>
  );
};

const ChatMessageInner: React.FC<ChatMessageProps> = ({
  message,
  messageIndex = 0,
  previousUserPrompt = '',
  isStreaming,
  theme = 'dark',
  onTypewriterProgress,
  onRegenerate,
  onEditMessage,
  onOpenSources,
  onPlay,
  onPause,
  onResume,
  onStop,
  playbackState,
  activeSpeakingId,
  isLatestAssistant = false,
  onSelectFollowUp,
  disableFollowUps = false,
  textEmphasisMode = 'auto',
  onPasteToChat,
}) => {
  const [copied, setCopied] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState(message.content);
  const [manualPdfOpen, setManualPdfOpen] = useState(false);

  const isUser = message.role === 'user';
  const initialUserInstaStyle = useMemo(
    () => (isUser ? getInitialUserInstaStyle(messageIndex) : undefined),
    [messageIndex, isUser]
  );
  const driftDelayStyle = useMemo(
    () => ({ animationDelay: `${-((messageIndex % 7) * 5.8)}s` }),
    [messageIndex]
  );
  const isThisMessageActive = activeSpeakingId === message.id;
  const isPlaying = isThisMessageActive && playbackState === 'playing';
  const isPaused = isThisMessageActive && playbackState === 'paused';
  const isLoadingAudio = isThisMessageActive && playbackState === 'loading';

  const allowRichVisualDiagrams = useMemo(
    () => isExplicitDiagramOrVisualPrompt(previousUserPrompt),
    [previousUserPrompt]
  );

  const allowSvgCodeDisplay = useMemo(
    () => EXPLICIT_SVG_CODE_RE.test(previousUserPrompt || ''),
    [previousUserPrompt]
  );

  const { fullCleanText, resolvedPdf, parsedFollowUps, resolvedDailyActions, resolvedPromptBoxes } =
    useMemo(() => {
      if (isUser) {
        return {
          fullCleanText: message.content,
          resolvedPdf: null as PdfPayload | null,
          parsedFollowUps: [] as string[],
          resolvedDailyActions: [] as DailyActionPayload[],
          resolvedPromptBoxes: [] as PromptBoxPayload[],
        };
      }
      const { cleanText: withoutFollowUps, followUps } = extractFollowUpsPayload(
        message.content || ''
      );
      const { cleanText: withoutActions, actions: dailyActions } =
        extractDailyActionsPayload(withoutFollowUps);
      const { cleanText: withoutPromptBoxes, promptBoxes } =
        extractPromptBoxesPayload(withoutActions);
      const { cleanText: rawCleanText, pdf } = extractPdfPayload(withoutPromptBoxes);
      const cleanText =
        !allowRichVisualDiagrams && !allowSvgCodeDisplay
          ? stripUnsolicitedDiagramFences(rawCleanText)
          : rawCleanText;
      let finalPdf: PdfPayload | null = pdf;
      if (
        !finalPdf &&
        !isStreaming &&
        cleanText.trim().length > 40 &&
        isPdfRequestPrompt(previousUserPrompt)
      ) {
        const firstHeading = cleanText.match(/^#{1,3}\s+(.+)$/m)?.[1]?.trim();
        const title = firstHeading || 'Xenosh Document';
        const safeName = title
          .replace(/[^a-zA-Z0-9_\-\s]/g, '')
          .trim()
          .replace(/\s+/g, '-')
          .toLowerCase();
        finalPdf = {
          title,
          filename: `${safeName || 'xenosh-document'}.pdf`,
          content: cleanText,
        };
      }
      return {
        fullCleanText: cleanText,
        resolvedPdf: finalPdf,
        parsedFollowUps: followUps,
        resolvedDailyActions: dailyActions,
        resolvedPromptBoxes: promptBoxes,
      };
    }, [
      isUser,
      message.content,
      isStreaming,
      previousUserPrompt,
      allowRichVisualDiagrams,
      allowSvgCodeDisplay,
    ]);

  const resolvedFollowUps =
    message.followUps && message.followUps.length > 0 ? message.followUps : parsedFollowUps;

  const {
    visibleText,
    isTyping,
    isTrailActive,
    showCursor,
    animNow,
    revealTimesRef,
  } = useTypewriterStream({
    messageId: message.id,
    fullText: isUser ? '' : fullCleanText,
    isStreaming: Boolean(isStreaming && !isUser),
    onProgress: onTypewriterProgress,
  });

  const isActivelyWriting = Boolean(isStreaming || isTyping);

  const allowPlainTextCodeBlocks = useMemo(
    () => shouldAllowPlainTextCodeBlock(previousUserPrompt),
    [previousUserPrompt]
  );

  const displayContent = useMemo(() => {
    if (isUser) return fullCleanText;
    const normalized = normalizeMathMarkdown(repairLatexControlChars(visibleText), isActivelyWriting, {
      allowPlainTextCodeBlocks,
    });
    return enhanceConversationBoldMarkdown(normalized);
  }, [isUser, fullCleanText, visibleText, isActivelyWriting, allowPlainTextCodeBlocks]);

  const fullDisplayContent = useMemo(() => {
    if (isUser || isActivelyWriting) return fullCleanText;
    const normalized = normalizeMathMarkdown(repairLatexControlChars(fullCleanText), false, {
      allowPlainTextCodeBlocks,
    });
    return enhanceConversationBoldMarkdown(normalized);
  }, [isUser, isActivelyWriting, fullCleanText, allowPlainTextCodeBlocks]);

  const markdownRehypePlugins = useMemo(() => {
    if (!isTrailActive) {
      return [[rehypeKatex, KATEX_REHYPE_OPTIONS]] as any[];
    }
    return [
      [rehypeKatex, KATEX_REHYPE_OPTIONS],
      [
        rehypeTypewriterTrail,
        {
          enabled: true,
          showCursor,
          now: animNow,
          trailDurationMs: TYPEWRITER_TRAIL_DURATION_MS,
          revealTimes: revealTimesRef.current,
        },
      ],
    ] as any[];
  }, [isTrailActive, showCursor, animNow, revealTimesRef]);

  const handleCopy = () => {
    navigator.clipboard.writeText(fullDisplayContent || message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSaveEdit = () => {
    if (editValue.trim() && editValue !== message.content && onEditMessage) {
      onEditMessage(editValue.trim());
    }
    setIsEditing(false);
  };

  const renderAttachmentBadge = (file: AttachedFile) => {
    const getIcon = () => {
      switch (file.category) {
        case 'spreadsheet':
          return <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />;
        case 'presentation':
          return <Presentation className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />;
        case 'code':
        case 'data':
          return <FileCode className="h-3.5 w-3.5 nova-accent-text shrink-0" />;
        case 'audio':
          return <FileAudio className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />;
        case 'video':
          return <FileVideo className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400 shrink-0" />;
        case 'archive':
          return <FileArchive className="h-3.5 w-3.5 text-stone-500 dark:text-stone-400 shrink-0" />;
        default:
          return <FileText className="h-3.5 w-3.5 nova-accent-text shrink-0" />;
      }
    };

    return (
      <div
        key={file.id}
        className="nova-settings-tile flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs text-[#18181B] dark:text-[#E4E4E7]"
      >
        {file.isImage && file.base64Data ? (
          <img
            src={file.base64Data}
            alt={file.name}
            className="h-9 w-9 rounded-lg object-cover border border-[#E7E5E4] dark:border-[#252A32]"
          />
        ) : (
          getIcon()
        )}
        <div className="flex flex-col min-w-0">
          <span className="truncate max-w-[160px] font-medium">{file.name}</span>
          <span className="text-[10px] text-[#71717A] dark:text-[#9CA3AF]">
            {(file.size / 1024).toFixed(1)} KB
          </span>
        </div>
      </div>
    );
  };

  if (isUser) {
    return (
      <div className="nova-msg-enter group flex w-full justify-end px-4 sm:px-6 py-2.5">
        <div className="flex flex-col items-end max-w-[85%] sm:max-w-[74%]">
          {message.attachedFiles && message.attachedFiles.length > 0 && (
            <div className="mb-2 flex flex-wrap justify-end gap-2">
              {message.attachedFiles.map((file) => renderAttachmentBadge(file))}
            </div>
          )}

          {isEditing ? (
            <div className="nova-settings-card w-full min-w-[260px] sm:min-w-[400px] rounded-2xl p-3">
              <textarea
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                rows={3}
                className="w-full resize-none bg-transparent text-sm text-[#18181B] dark:text-[#F4F4F5] focus:outline-none"
                autoFocus
              />
              <div className="mt-2 flex justify-end gap-2">
                <button
                  onClick={() => {
                    setIsEditing(false);
                    setEditValue(message.content);
                  }}
                  className="rounded-lg px-3 py-1.5 text-xs font-medium text-[#71717A] hover:text-[#18181B] dark:hover:text-white transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSaveEdit}
                  className="nova-accent-bg rounded-lg px-3 py-1.5 text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
                >
                  Save & Submit
                </button>
              </div>
            </div>
          ) : (
            <div className="relative flex items-start gap-2">
              {onEditMessage && (
                <button
                  onClick={() => setIsEditing(true)}
                  title="Edit message"
                  aria-label="Edit message"
                  className="mt-2 opacity-0 group-hover:opacity-100 rounded-full p-1.5 text-[#71717A] hover:bg-white/60 dark:hover:bg-white/[0.10] hover:text-[#18181B] dark:hover:text-white transition-all cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
              <div
                data-insta-msg="user"
                data-insta-index={messageIndex}
                data-insta-visible="true"
                style={initialUserInstaStyle}
                className="nova-chat-user-box rounded-3xl rounded-tr-md px-4.5 py-2.5 text-[15.5px] leading-relaxed whitespace-pre-wrap break-words"
              >
                <span aria-hidden="true" className="nova-insta-user-bg" style={driftDelayStyle} />
                <span className="relative z-10">{message.content}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const hasSources = Boolean(message.sources && message.sources.length > 0);

  return (
    <div className="nova-msg-enter group flex w-full justify-start px-4 sm:px-6 py-3">
      <div className="relative flex w-full max-w-3xl mx-auto flex-col min-w-0">
        {/* Clean text-only Xenosh sender label in active Appearance color */}
        <div className="mb-1.5 flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] nova-accent-text">
            XENOSH
          </span>
        </div>

        {/* Error Box */}
        {message.error ? (
          <div className="flex items-start gap-2.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 p-3.5 text-sm text-red-700 dark:text-red-300">
            <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Unable to generate response</p>
              <p className="text-xs opacity-90 mt-0.5">{message.error}</p>
            </div>
          </div>
        ) : (
          <>
            {/* Visual Product Cards (Smart Product Research Mode) */}
            {message.products && message.products.length > 0 && (
              <ProductCardsGrid
                products={message.products}
                languageHint={detectFollowUpLanguage(previousUserPrompt)}
              />
            )}

            {/* Educational Web Diagrams & Visual Reference Strip — ONLY when user explicitly asked for visuals/diagrams */}
            {allowRichVisualDiagrams && message.visualImages && message.visualImages.length > 0 && (
              <VisualReferenceGallery images={message.visualImages} />
            )}

            {displayContent ? (
              <div className="relative z-10 prose prose-zinc dark:prose-invert max-w-none text-[15.5px] leading-7 text-[#18181B] dark:text-[#E4E4E7] break-words">
                <ReactMarkdown
                  remarkPlugins={[remarkGfm, remarkMath]}
                  rehypePlugins={markdownRehypePlugins}
                  components={{
                    pre: ({ children }) => <>{children}</>,
                    code({ className, children, ...props }) {
                      const match = /language-([a-zA-Z0-9_+-]+)/.exec(className || '');
                      const rawLang = (match ? match[1] : '').toLowerCase();
                      const codeString = extractPlainText(children).replace(/\n$/, '');
                      const isInline = !match && !codeString.includes('\n');

                      if (isInline) {
                        return (
                          <code
                            className="rounded-md bg-black/[0.045] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.12] px-1.5 py-0.5 text-[13.5px] font-mono nova-accent-text"
                            {...props}
                          >
                            {children}
                          </code>
                        );
                      }

                      if (rawLang === 'mermaid') {
                        if (!allowRichVisualDiagrams) return null;
                        return (
                          <MermaidDiagramBlock
                            code={codeString}
                            theme={theme}
                            isStreaming={isActivelyWriting}
                          />
                        );
                      }

                      if (rawLang === 'chart' || rawLang === 'chartjs') {
                        if (!allowRichVisualDiagrams) return null;
                        return (
                          <ChartJsBlock
                            code={codeString}
                            theme={theme}
                            isStreaming={isActivelyWriting}
                          />
                        );
                      }

                      if ((rawLang === 'svg' || rawLang === 'diagram') && /<svg\b/i.test(codeString)) {
                        if (allowSvgCodeDisplay && !allowRichVisualDiagrams) {
                          return (
                            <CodeBlock
                              language="svg"
                              value={codeString}
                              theme={theme}
                            >
                              {children}
                            </CodeBlock>
                          );
                        }
                        if (!allowRichVisualDiagrams) return null;
                        return (
                          <EducationalSvgBlock
                            code={codeString}
                            theme={theme}
                            isStreaming={isActivelyWriting}
                          />
                        );
                      }

                      // Safety net: never wrap plain text explanations inside a `text [Copy]` code box
                      // unless the user explicitly asked for a copyable text/code block.
                      const isPlainTextBlock =
                        !rawLang || rawLang === 'text' || rawLang === 'txt' || rawLang === 'plaintext';
                      if (isPlainTextBlock && !allowPlainTextCodeBlocks) {
                        return (
                          <p className="mb-3 last:mb-0 whitespace-pre-wrap leading-[1.72] text-[15.5px] font-sans text-[#18181B] dark:text-[#E4E4E7]">
                            {children}
                          </p>
                        );
                      }

                      return (
                        <CodeBlock
                          language={rawLang || 'text'}
                          value={codeString}
                          theme={theme}
                        >
                          {children}
                        </CodeBlock>
                      );
                    },
                    p: ({ children }) => <p className="mb-3 last:mb-0 leading-[1.72]">{children}</p>,
                    ul: ({ children }) => <ul className="mb-3 last:mb-0 list-disc pl-5 space-y-1.5">{children}</ul>,
                    ol: ({ children }) => <ol className="mb-3 last:mb-0 list-decimal pl-5 space-y-1.5">{children}</ol>,
                    li: ({ children }) => (
                      <li className="leading-[1.7] [&>p]:mb-1 [&>p:last-child]:mb-0 [&>ul]:mt-1.5 [&>ol]:mt-1.5">
                        {children}
                      </li>
                    ),
                    strong: ({ children }) => {
                      const plain = extractPlainText(children);
                      const tone = plain.length <= 72 ? classifyTopicTone(plain, true) : 'neutral';
                      const cls =
                        textEmphasisMode === 'minimal'
                          ? 'font-bold text-[#09090B] dark:text-white'
                          : textEmphasisMode === 'bold-highlights'
                          ? STRONG_HIGHLIGHT_BOOST_CLASS[tone]
                          : STRONG_TONE_CLASS[tone];
                      return <strong className={cls}>{children}</strong>;
                    },
                    hr: () => <hr className="my-4 border-t border-[#E7E5E4]/80 dark:border-white/10" />,
                    h1: ({ children }) => {
                      const tone = classifyTopicTone(extractPlainText(children));
                      const colorCls =
                        tone === 'neutral'
                          ? 'text-[#09090B] dark:text-white'
                          : HEADING_TONE_CLASS[tone];
                      return (
                        <h1
                          className={`text-[20px] font-extrabold mt-5 first:mt-0 mb-2.5 pb-1.5 border-b border-black/[0.09] dark:border-white/[0.11] tracking-tight leading-snug ${colorCls}`}
                        >
                          {children}
                        </h1>
                      );
                    },
                    h2: ({ children }) => {
                      const tone = classifyTopicTone(extractPlainText(children));
                      const colorCls =
                        tone === 'neutral'
                          ? 'text-[#09090B] dark:text-white'
                          : HEADING_TONE_CLASS[tone];
                      return (
                        <h2
                          className={`text-[18px] font-extrabold mt-4 first:mt-0 mb-2 tracking-tight leading-snug ${colorCls}`}
                        >
                          {children}
                        </h2>
                      );
                    },
                    h3: ({ children }) => {
                      const tone = classifyTopicTone(extractPlainText(children));
                      const colorCls =
                        tone === 'neutral'
                          ? 'text-[#111317] dark:text-[#F8FAFC]'
                          : HEADING_TONE_CLASS[tone];
                      return (
                        <h3 className={`text-[16.5px] font-bold mt-3.5 first:mt-0 mb-1.5 tracking-tight leading-snug ${colorCls}`}>
                          {children}
                        </h3>
                      );
                    },
                    blockquote: ({ children }) => {
                      const tone = classifyTopicTone(extractPlainText(children));
                      return (
                        <blockquote
                          className={`nova-highlight-box rounded-2xl border px-4 py-3 my-3.5 not-italic backdrop-blur-md ${BLOCKQUOTE_TONE_CLASS[tone]}`}
                        >
                          {children}
                        </blockquote>
                      );
                    },
                    table: ({ children }) => (
                      <div className="nova-glass-code-box my-3.5 overflow-x-auto rounded-2xl">
                        <table className="w-full text-left border-collapse text-[14px]">{children}</table>
                      </div>
                    ),
                    thead: ({ children }) => (
                      <thead className="bg-black/[0.04] dark:bg-white/[0.05] text-[#18181B] dark:text-[#F4F4F5] font-semibold">
                        {children}
                      </thead>
                    ),
                    th: ({ children }) => (
                      <th className="border-b border-black/[0.07] dark:border-white/[0.10] px-3.5 py-2.5">{children}</th>
                    ),
                    td: ({ children }) => (
                      <td className="border-b border-black/[0.05] dark:border-white/[0.07] px-3.5 py-2.5">{children}</td>
                    ),
                    a: ({ href, children }) => (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="nova-accent-text hover:underline underline-offset-2"
                      >
                        {children}
                      </a>
                    ),
                  }}
                >
                  {displayContent}
                </ReactMarkdown>
              </div>
            ) : null}

            {/* Gemini Generated Images */}
            {message.generatedImages && message.generatedImages.length > 0 && (
              <div
                data-testid="generated-image-gallery"
                className="mt-3 grid grid-cols-1 gap-3 max-w-lg"
              >
                {message.generatedImages.map((img, idx) => {
                  const ext = img.mimeType?.includes('jpeg')
                    ? 'jpg'
                    : img.mimeType?.includes('webp')
                    ? 'webp'
                    : 'png';
                  return (
                    <div
                      key={`gen-img-${message.id}-${idx}`}
                      className="nova-glass-code-box group/img relative overflow-hidden rounded-2xl shadow-sm"
                    >
                      <img
                        src={img.dataUrl}
                        alt={img.prompt || 'Generated by Xenosh'}
                        referrerPolicy="no-referrer"
                        className="w-full h-auto max-h-[480px] object-contain block"
                      />
                      <a
                        href={img.dataUrl}
                        download={`xenosh-image-${Date.now()}.${ext}`}
                        title="Download image"
                        aria-label="Download generated image"
                        className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-black/75 hover:bg-black/90 text-white px-3 py-1.5 text-xs font-medium backdrop-blur-sm transition-opacity"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download</span>
                      </a>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Staged Thinking / Council / Writing / Image Shimmer Animation */}
            {isActivelyWriting && (
              <NovaWritingIndicator
                hasContent={Boolean(
                  displayContent ||
                    (message.products && message.products.length > 0) ||
                    (message.visualImages && message.visualImages.length > 0) ||
                    (message.generatedImages && message.generatedImages.length > 0)
                )}
                streamingPhase={message.streamingPhase}
                streamingPhaseKind={message.streamingPhaseKind}
                isImageGenerating={Boolean(message.isImageGenerating)}
                imageProgress={message.imageProgress}
                imageProgressStage={message.imageProgressStage}
                imageProgressEngine={message.imageProgressEngine}
              />
            )}

            {/* Honest Final AI Council Status Indicator (only shown when Council actually ran) */}
            {!isActivelyWriting &&
              !message.error &&
              (message.councilStatus === 'completed' || message.councilStatus === 'partial') && (
                <div className="mt-2.5 flex items-center">
                  <NovaCouncilStatusIndicator
                    label={
                      message.councilStatus === 'completed'
                        ? 'Council completed'
                        : 'Council partially completed'
                    }
                    state={message.councilStatus}
                    note={message.councilNote}
                  />
                </div>
              )}
          </>
        )}

        {/* Interactive Copy / Paste / Customize Prompt Cards */}
        {resolvedPromptBoxes.length > 0 && !isActivelyWriting && (
          <div className="space-y-3">
            {resolvedPromptBoxes.map((pb, idx) => (
              <PromptCopyCard
                key={`prompt-box-${message.id}-${idx}`}
                promptBox={pb}
                onPasteToChat={onPasteToChat}
              />
            ))}
          </div>
        )}

        {/* 1-Tap Daily Life Action Cards (Calendar, WhatsApp, Email, Maps, YouTube, Spotify) */}
        {resolvedDailyActions.length > 0 && !isActivelyWriting && (
          <DailyActionCard actions={resolvedDailyActions} />
        )}

        {/* Real Processed Utility Files (Resized Photos, Target-KB Compressed PDFs, Photo-to-PDF) */}
        {message.utilityFiles && message.utilityFiles.length > 0 && !isActivelyWriting && (
          <div className="space-y-2">
            {message.utilityFiles.map((uf) => (
              <UtilityFileCard key={uf.id} file={uf} />
            ))}
          </div>
        )}

        {/* Real Downloadable PDF Card */}
        {resolvedPdf && !isActivelyWriting && (() => {
          const kbHint = parseTargetSizeKb(previousUserPrompt || '');
          return (
            <PdfActionCard
              pdf={{
                ...resolvedPdf,
                ...(kbHint.targetKb ? { maxSizeKb: kbHint.targetKb } : {}),
                ...(kbHint.minKb ? { minSizeKb: kbHint.minKb } : {}),
              }}
            />
          );
        })()}
        {!resolvedPdf && manualPdfOpen && !isActivelyWriting && fullDisplayContent && (() => {
          const kbHint = parseTargetSizeKb(previousUserPrompt || '');
          return (
            <PdfActionCard
              pdf={{
                title: 'Xenosh Document',
                filename: 'xenosh-document.pdf',
                content: fullDisplayContent,
                ...(kbHint.targetKb ? { maxSizeKb: kbHint.targetKb } : {}),
                ...(kbHint.minKb ? { minSizeKb: kbHint.minKb } : {}),
              }}
            />
          );
        })()}

        {/* Action Toolbar + ChatGPT-Style Compact Sources Button (No Sprawling Source Lists) */}
        {!isActivelyWriting && (fullDisplayContent || message.content) && !message.error && (
          <div className="relative z-10 mt-3 flex items-center flex-wrap gap-1.5">
            <button
              onClick={handleCopy}
              title="Copy response"
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[#71717A] dark:text-[#9CA3AF] hover:bg-white/55 dark:hover:bg-white/[0.08] hover:text-[#18181B] dark:hover:text-white transition-colors cursor-pointer"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>

            {isLoadingAudio ? (
              <div className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs nova-accent-text">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Preparing voice...</span>
              </div>
            ) : isPlaying ? (
              <div className="flex items-center gap-1">
                <button
                  onClick={onPause}
                  className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs nova-accent-text hover:opacity-80 transition-opacity cursor-pointer"
                >
                  <Pause className="h-3.5 w-3.5" />
                  <span>Pause</span>
                </button>
                <button
                  onClick={onStop}
                  className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[#71717A] hover:text-red-500 transition-colors cursor-pointer"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>Stop</span>
                </button>
              </div>
            ) : isPaused ? (
              <div className="flex items-center gap-1">
                <button
                  onClick={onResume}
                  className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs nova-accent-text hover:opacity-80 transition-opacity cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Resume</span>
                </button>
                <button
                  onClick={onStop}
                  className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[#71717A] hover:text-red-500 transition-colors cursor-pointer"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>Stop</span>
                </button>
              </div>
            ) : (
              <button
                onClick={() => onPlay(fullDisplayContent || message.content, message.id)}
                title="Listen to response"
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[#71717A] dark:text-[#9CA3AF] hover:bg-white/55 dark:hover:bg-white/[0.08] hover:text-[#18181B] dark:hover:text-white transition-colors cursor-pointer"
              >
                <Volume2 className="h-3.5 w-3.5" />
                <span>Listen</span>
              </button>
            )}

            {onRegenerate && (
              <button
                onClick={onRegenerate}
                title="Regenerate response"
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[#71717A] dark:text-[#9CA3AF] hover:bg-white/55 dark:hover:bg-white/[0.08] hover:text-[#18181B] dark:hover:text-white transition-colors cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </button>
            )}

            {!resolvedPdf && !manualPdfOpen && fullDisplayContent.length > 60 && (
              <button
                onClick={() => setManualPdfOpen(true)}
                title="Save reply as PDF"
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[#71717A] dark:text-[#9CA3AF] hover:bg-white/55 dark:hover:bg-white/[0.08] hover:text-[#18181B] dark:hover:text-white transition-colors cursor-pointer"
              >
                <FileDown className="h-3.5 w-3.5" />
                <span>PDF</span>
              </button>
            )}

            {/* ChatGPT-Style Compact Sources Trigger Button with Overlapping Favicons */}
            {hasSources && message.sources && onOpenSources && (
              <button
                type="button"
                data-testid="chatgpt-sources-btn"
                onClick={() => onOpenSources(message.sources!)}
                className="nova-settings-tile ml-1 inline-flex items-center gap-2 rounded-full hover:border-[var(--nova-accent-border)] px-3 py-1 text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] transition-all cursor-pointer"
              >
                <span className="flex items-center -space-x-1.5">
                  {message.sources.slice(0, 3).map((src, i) => (
                    <SourceFavicon key={`${src.url}-${i}`} url={src.url} size="sm" />
                  ))}
                </span>
                <span>Sources</span>
              </button>
            )}
          </div>
        )}

        {/* Clickable Inline Source Citations Section ("Sources" / "स्रोत") */}
        {!isActivelyWriting && !message.error && hasSources && message.sources && (
          <div
            data-testid="inline-sources-section"
            className="mt-3 rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-white/45 dark:bg-white/[0.03] px-3.5 py-2.5"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#52525B] dark:text-[#A1A1AA]">
                <Globe className="h-3.5 w-3.5 nova-accent-text" />
                <span>
                  {/[\u0900-\u097F]/.test(`${previousUserPrompt} ${fullDisplayContent}`)
                    ? 'स्रोत'
                    : 'Sources'}
                </span>
                <span className="font-normal opacity-75">({message.sources.length})</span>
              </div>
              {onOpenSources && (
                <button
                  type="button"
                  onClick={() => onOpenSources(message.sources!)}
                  className="text-[11px] font-medium nova-accent-text hover:underline cursor-pointer"
                >
                  View details
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {message.sources.slice(0, 5).map((src, idx) => {
                const domain = extractDomainName(src.url);
                const displayDomain = src.source || domain;
                return (
                  <a
                    key={`inline-src-${message.id}-${idx}-${src.url}`}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex items-start gap-2 rounded-xl border border-black/[0.06] dark:border-white/[0.07] bg-white/55 dark:bg-black/20 hover:border-[var(--nova-accent-border)] px-2.5 py-2 transition-all min-w-0"
                  >
                    <div className="pt-0.5 shrink-0">
                      <SourceFavicon url={src.url} size="sm" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-semibold text-[#18181B] dark:text-[#F4F4F5] group-hover:text-[var(--nova-accent-text)]">
                          {src.title || displayDomain}
                        </span>
                        <ExternalLink className="h-3 w-3 shrink-0 text-[#A1A1AA] group-hover:text-[var(--nova-accent-text)]" />
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#71717A] dark:text-[#9CA3AF] truncate">
                        <span className="truncate font-medium">{displayDomain}</span>
                        {src.publishedAt && (
                          <span className="shrink-0 opacity-85">· {src.publishedAt}</span>
                        )}
                      </div>
                      <div className="truncate text-[10px] text-[#A1A1AA] dark:text-[#71717A]">
                        {src.url}
                      </div>
                    </div>
                  </a>
                );
              })}
            </div>
          </div>
        )}

        {/* Honest Live Search Failure Notice when web search could not verify */}
        {!isActivelyWriting && !message.error && !hasSources && message.searchNotice && (
          <div
            data-testid="search-unavailable-notice"
            className="mt-2.5 flex items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/8 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
          >
            <Globe className="h-3.5 w-3.5 shrink-0" />
            <span>{message.searchNotice}</span>
          </div>
        )}

        {/* Interactive Context-Aware Follow-Up Suggestions (Latest Assistant Reply) */}
        {!isActivelyWriting &&
          !message.error &&
          isLatestAssistant &&
          onSelectFollowUp &&
          resolvedFollowUps.length > 0 && (
            <FollowUpSuggestions
              suggestions={resolvedFollowUps}
              onSelect={onSelectFollowUp}
              disabled={disableFollowUps}
            />
          )}
      </div>
    </div>
  );
};

export const ChatMessage = React.memo(ChatMessageInner, (prev, next) => {
  if (prev.message !== next.message) return false;
  if (prev.messageIndex !== next.messageIndex) return false;
  if (prev.isStreaming !== next.isStreaming) return false;
  if (prev.theme !== next.theme) return false;
  if (prev.isLatestAssistant !== next.isLatestAssistant) return false;
  if (prev.disableFollowUps !== next.disableFollowUps) return false;
  if (prev.previousUserPrompt !== next.previousUserPrompt) return false;
  if (prev.textEmphasisMode !== next.textEmphasisMode) return false;
  const prevSpeaking = prev.activeSpeakingId === prev.message.id;
  const nextSpeaking = next.activeSpeakingId === next.message.id;
  if (prevSpeaking !== nextSpeaking) return false;
  if (nextSpeaking && prev.playbackState !== next.playbackState) return false;
  return true;
});

const CodeBlock: React.FC<{
  language: string;
  value: string;
  theme: 'light' | 'dark';
  children?: React.ReactNode;
}> = ({ language, value, children }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="nova-glass-code-box my-4 rounded-2xl overflow-hidden">
      <div className="flex items-center justify-between bg-black/[0.04] dark:bg-white/[0.05] px-4 py-2 text-xs text-[#52525B] dark:text-[#9CA3AF] border-b border-black/[0.07] dark:border-white/[0.09]">
        <span className="font-mono lowercase">{language}</span>
        <button
          onClick={handleCopy}
          className="flex items-center gap-1 hover:text-[#18181B] dark:hover:text-white transition-colors cursor-pointer"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="m-0 p-4 overflow-x-auto text-[13px] leading-relaxed font-mono text-[#18181B] dark:text-[#E4E4E7]">
        <code>{children ?? value}</code>
      </pre>
    </div>
  );
};
