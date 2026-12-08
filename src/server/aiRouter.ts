import type {
  ProviderId,
  ReasoningMode,
  RouteTaskCategory,
  RoutingMode,
  UnifiedChatMessage,
} from './providers/types.ts';
import type { ExecutionCandidate } from './providers/providerManager.ts';
import { analyzeCodingTask } from './codingHelper.ts';
import { analyzeMathTask } from './mathHelper.ts';
import { analyzeImageGenTask } from './imageHelper.ts';

export interface SmartRouteInput {
  messages: UnifiedChatMessage[];
  hasImages: boolean;
  routingMode: RoutingMode;
  reasoningMode: ReasoningMode;
  preferredProvider?: ProviderId | 'auto';
  selectedModel?: string;
  isVoiceMode?: boolean;
  forceImageGen?: boolean;
  isDeepResearch?: boolean;
  totalContextChars?: number;
}

export interface SmartRouteDecision {
  category: RouteTaskCategory;
  effectiveReasoningMode: ReasoningMode;
  candidates: ExecutionCandidate[];
  routingReason: string;
  recommendedTemperature: number;
  codingAnalysis: ReturnType<typeof analyzeCodingTask>;
  mathAnalysis: ReturnType<typeof analyzeMathTask>;
  imageGenAnalysis: ReturnType<typeof analyzeImageGenTask>;
}

const COMPLEX_PROMPT_RE =
  /\b(analyze|compare|contrast|architecture|design system|prove|derivation|theorem|research|deep dive|comprehensive|trade-?offs?|strategy|explain in detail|step[- ]by[- ]step|critique|evaluate|mechanism|quantum|relativity|organic chemistry|thermodynamics|electromagnetism|stoichiometry|chemical equation|reaction mechanism)\b|विस्तार से|गहराई से|सिद्ध कीजिए|व्युत्पत्ति/i;

const SIMPLE_PROMPT_RE =
  /^(hi|hello|hey|hii+|namaste|good morning|good evening|good night|thanks|thank you|ok|okay|bye|who are you|tum kaun ho|kaise ho|kya haal|what is your name|who created you|tumhe kisne banaya|define\s+\w+|meaning of\s+\w+)[\s?!.]*$/i;

const LONG_CONTEXT_THRESHOLD_CHARS = 12_000;

export function inferProviderFromModelId(modelId?: string): ProviderId | null {
  if (!modelId || modelId === 'auto') return null;
  const lower = modelId.toLowerCase();
  if (lower.startsWith('gemini-')) {
    return 'gemini';
  }
  if (modelId === 'openai-fast' || lower.includes('pollinations')) {
    return 'pollinations';
  }
  if (
    modelId.startsWith('mistral-') ||
    modelId.startsWith('pixtral-') ||
    lower.includes('mistral')
  ) {
    return 'mistral';
  }
  if (
    modelId === 'llama-3.3-70b-versatile' ||
    modelId === 'llama-3.1-8b-instant' ||
    modelId === 'openai/gpt-oss-120b' ||
    modelId === 'openai/gpt-oss-20b' ||
    modelId === 'qwen/qwen3.8-27b' ||
    modelId === 'qwen/qwen3-32b' ||
    modelId.startsWith('meta-llama/llama-4-') ||
    lower.includes('groq')
  ) {
    return 'groq';
  }
  return null;
}

const ACTIVE_PROVIDERS = new Set<ProviderId>([
  'groq',
  'gemini',
  'mistral',
  'pollinations',
]);

function buildCandidatesForTier(
  tier: 'voice' | 'fast' | 'balanced' | 'reasoning' | 'vision',
  primaryProvider: ProviderId = 'gemini'
): ExecutionCandidate[] {
  const tierMap: Partial<Record<ProviderId, string>> = {
    gemini:
      tier === 'reasoning' || tier === 'vision'
        ? 'gemini-4-hydrogen'
        : 'gemini-3.1-flash-lite',
    groq:
      tier === 'vision'
        ? 'qwen/qwen3.8-27b'
        : tier === 'voice' || tier === 'fast'
        ? 'openai/gpt-oss-20b'
        : 'openai/gpt-oss-120b',
    mistral: tier === 'vision' ? 'pixtral-12b-2409' : 'mistral-small-latest',
    pollinations: 'openai-fast',
  };

  // Automatic Free Multi-Engine Failover Order (only 1 engine executes; backups trigger ONLY on failure):
  // - Primary Intelligence / Multimodal / Balanced / Complex / Deep Research / Vision: Gemini -> Groq -> Mistral -> Pollinations
  // - Fast / Simple / Live Voice: Groq -> Gemini -> Mistral -> Pollinations
  const baseOrder: ProviderId[] =
    tier === 'vision'
      ? ['gemini', 'groq', 'mistral']
      : primaryProvider === 'groq'
      ? ['groq', 'gemini', 'mistral', 'pollinations']
      : ['gemini', 'groq', 'mistral', 'pollinations'];

  const safePrimary = ACTIVE_PROVIDERS.has(primaryProvider) ? primaryProvider : 'gemini';
  const prioritized = baseOrder.includes(safePrimary)
    ? [safePrimary, ...baseOrder.filter((p) => p !== safePrimary)]
    : baseOrder;

  return prioritized.map((provider) => ({
    provider,
    model: tierMap[provider] || 'gemini-4-hydrogen',
  }));
}

/**
 * Pure deterministic Smart AI Auto Router 2.0 (0 extra LLM API calls).
 * Selects the single best engine per task (Groq for fast everyday/voice,
 * Gemini for complex reasoning / deep research / long context / vision)
 * with automatic failover across all configured engines.
 */
export function routeChatRequest(input: SmartRouteInput): SmartRouteDecision {
  const {
    messages,
    hasImages,
    routingMode,
    reasoningMode,
    preferredProvider = 'auto',
    selectedModel,
    isVoiceMode = false,
    forceImageGen = false,
    isDeepResearch = false,
    totalContextChars,
  } = input;

  const lastUserText = String(messages[messages.length - 1]?.content || '').trim();
  const computedContextChars =
    typeof totalContextChars === 'number'
      ? totalContextChars
      : messages.reduce((sum, m) => sum + String(m?.content || '').length, 0);
  const isLongContext = computedContextChars >= LONG_CONTEXT_THRESHOLD_CHARS;

  const codingAnalysis = analyzeCodingTask(messages);
  const mathAnalysis = analyzeMathTask(messages);
  const imageGenAnalysis = forceImageGen
    ? {
        isImageGen: true,
        isEdit: hasImages,
        prompt: lastUserText || 'Create a high quality detailed visual artwork',
        model: /\b(4k|2k|ultra\s*hd|high\s*res|pro\s*image|nano\s*banana\s*2\.1)\b/i.test(lastUserText)
          ? ('gemini-nano-banana-2.1' as const)
          : ('gemini-3.1-flash-lite-image' as const),
        aspectRatio: /\b(16:9|landscape|wide|youtube|banner|wallpaper)\b/i.test(lastUserText)
          ? ('16:9' as const)
          : /\b(9:16|portrait|vertical|reel|story|phone)\b/i.test(lastUserText)
          ? ('9:16' as const)
          : ('1:1' as const),
      }
    : analyzeImageGenTask(messages, hasImages);

  // 1. Image Generation Route (100% Free Zero-Key: Pollinations Primary → SD 3.5 Turbo → Z-Image Turbo → AI Horde)
  if (imageGenAnalysis.isImageGen) {
    return {
      category: 'image_gen',
      effectiveReasoningMode: reasoningMode,
      candidates: [{ provider: 'pollinations', model: 'pollinations-turbo-image' }],
      routingReason:
        'Image generation detected → Pollinations Free HD (auto-failover: SD 3.5 Turbo → Z-Image Turbo → AI Horde)',
      recommendedTemperature: 0.7,
      codingAnalysis,
      mathAnalysis,
      imageGenAnalysis,
    };
  }

  // 2. Vision Route (Google Gemini Multimodal Vision first → Groq Vision → Mistral Pixtral)
  if (hasImages) {
    const visionPrimary: ProviderId =
      preferredProvider && preferredProvider !== 'auto' && ACTIVE_PROVIDERS.has(preferredProvider)
        ? preferredProvider
        : 'gemini';
    return {
      category: 'vision',
      effectiveReasoningMode: reasoningMode === 'thinking' ? 'thinking' : 'balanced',
      candidates: buildCandidatesForTier('vision', visionPrimary),
      routingReason: 'Image understanding → Gemini Multimodal Vision (auto-failover: Groq → Mistral)',
      recommendedTemperature: mathAnalysis.isMath || codingAnalysis.isCoding ? 0.2 : 0.45,
      codingAnalysis,
      mathAnalysis,
      imageGenAnalysis,
    };
  }

  // 3. Determine task category without extra API calls
  const isExplicitComplexTask = COMPLEX_PROMPT_RE.test(lastUserText);
  const isFastVoiceConversation =
    isVoiceMode &&
    reasoningMode !== 'thinking' &&
    reasoningMode !== 'pro' &&
    reasoningMode !== 'emotional' &&
    !codingAnalysis.isCoding &&
    !mathAnalysis.isMath &&
    !isExplicitComplexTask &&
    !isDeepResearch;

  let category: RouteTaskCategory = 'complex';
  if (codingAnalysis.isCoding) {
    category = 'coding';
  } else if (mathAnalysis.isMath) {
    category = 'math_science';
  } else if (isFastVoiceConversation) {
    category = 'simple';
  } else if (
    reasoningMode !== 'thinking' &&
    reasoningMode !== 'pro' &&
    reasoningMode !== 'emotional' &&
    !isDeepResearch &&
    !isLongContext &&
    SIMPLE_PROMPT_RE.test(lastUserText)
  ) {
    category = 'simple';
  } else {
    category = 'complex';
  }

  // 4. Determine effective reasoning mode (respects all 5 NOVA 2.1 Pro modes end-to-end)
  const effectiveReasoningMode: ReasoningMode =
    reasoningMode === 'pro'
      ? 'pro'
      : reasoningMode === 'emotional'
      ? 'emotional'
      : reasoningMode === 'thinking'
      ? 'thinking'
      : reasoningMode === 'fast'
      ? 'fast'
      : isFastVoiceConversation
      ? 'fast'
      : isDeepResearch ||
        category === 'math_science' ||
        codingAnalysis.isHardCoding ||
        isExplicitComplexTask
      ? 'thinking'
      : category === 'simple'
      ? 'fast'
      : 'balanced';

  const tier: 'voice' | 'fast' | 'balanced' | 'reasoning' =
    effectiveReasoningMode === 'pro' || effectiveReasoningMode === 'thinking'
      ? 'reasoning'
      : effectiveReasoningMode === 'emotional'
      ? 'balanced'
      : isFastVoiceConversation
      ? 'voice'
      : effectiveReasoningMode === 'fast'
      ? 'fast'
      : 'balanced';

  // 5. Smart AI Router 3.0 — Multimodal Primary vs Ultra-Fast Routing:
  //    - Primary Intelligence, Multimodal, Balanced, Complex, Math, Hard Coding, Deep Research, PDF/Long-Context: Gemini first
  //    - Ultra-Fast Responses (`fast` mode, simple greetings, Live Voice, quick coding snippets): Groq first
  //    - Automatic Fallback Chain: Mistral -> Pollinations
  const shouldPreferGroqForFastTask =
    isFastVoiceConversation ||
    effectiveReasoningMode === 'fast' ||
    category === 'simple' ||
    (category === 'coding' && !codingAnalysis.isHardCoding && !isLongContext && !isDeepResearch);

  const explicitProvider =
    preferredProvider && preferredProvider !== 'auto'
      ? preferredProvider
      : inferProviderFromModelId(selectedModel);

  let candidates: ExecutionCandidate[];
  let routingReason: string;

  if (routingMode === 'manual' && selectedModel && selectedModel !== 'auto') {
    const rawTarget: ProviderId = explicitProvider || 'gemini';
    const targetProvider: ProviderId = ACTIVE_PROVIDERS.has(rawTarget) ? rawTarget : 'gemini';
    const normalizedModel = ACTIVE_PROVIDERS.has(rawTarget) ? selectedModel : 'gemini-4-hydrogen';
    const fallbackChain = buildCandidatesForTier(tier, targetProvider).filter(
      (c) => c.provider !== targetProvider
    );
    candidates = [{ provider: targetProvider, model: normalizedModel }, ...fallbackChain];
    routingReason = `Manual selection → ${normalizedModel} (${targetProvider}) with automatic failover`;
  } else {
    const primaryProvider: ProviderId =
      preferredProvider && preferredProvider !== 'auto' && ACTIVE_PROVIDERS.has(preferredProvider)
        ? preferredProvider
        : shouldPreferGroqForFastTask
        ? 'groq'
        : 'gemini';
    candidates = buildCandidatesForTier(tier, primaryProvider);

    if (effectiveReasoningMode === 'pro') {
      routingReason =
        'Xenosh Pro Mode → Gemini Primary Intelligence (auto-failover: Groq → Mistral → Pollinations)';
    } else if (effectiveReasoningMode === 'emotional') {
      routingReason =
        'Emotional Companion Mode → Gemini Expressive Engine (auto-failover: Groq → Mistral → Pollinations)';
    } else {
      const reasonMap: Record<RouteTaskCategory, string> = {
        simple: isFastVoiceConversation
          ? 'Voice mode → Ultra-Fast Groq Instant (auto-failover: Gemini → Mistral → Pollinations)'
          : 'Fast quick query → Groq (auto-failover: Gemini → Mistral → Pollinations)',
        complex: isDeepResearch
          ? 'Deep research synthesis → Gemini Primary (auto-failover: Groq → Mistral → Pollinations)'
          : isLongContext
          ? 'Long-context / PDF analysis → Gemini 1M Context (auto-failover: Groq → Mistral → Pollinations)'
          : effectiveReasoningMode === 'fast'
          ? 'Fast mode → Groq Ultra-Fast (auto-failover: Gemini → Mistral → Pollinations)'
          : 'Primary multimodal intelligence → Gemini (auto-failover: Groq → Mistral → Pollinations)',
        math_science:
          'Math & Science reasoning → Gemini Primary (auto-failover: Groq → Mistral → Pollinations)',
        coding: codingAnalysis.isHardCoding
          ? 'Complex coding → Gemini Primary (auto-failover: Groq → Mistral → Pollinations)'
          : 'Fast coding → Groq (auto-failover: Gemini → Mistral → Pollinations)',
        vision: 'Vision understanding → Gemini Multimodal (auto-failover: Groq → Mistral)',
        image_gen: 'Image generation → Pollinations Free HD (auto-failover: SD 3.5 Turbo → Z-Image Turbo → AI Horde)',
      };
      routingReason = reasonMap[category];
    }
  }

  const recommendedTemperature = codingAnalysis.isCoding
    ? Math.min(codingAnalysis.recommendedTemperature, 0.25)
    : mathAnalysis.isMath
    ? mathAnalysis.recommendedTemperature
    : effectiveReasoningMode === 'emotional'
    ? 0.84
    : effectiveReasoningMode === 'pro'
    ? 0.42
    : effectiveReasoningMode === 'thinking' || isDeepResearch
    ? 0.32
    : effectiveReasoningMode === 'fast'
    ? 0.55
    : 0.7;

  return {
    category,
    effectiveReasoningMode,
    candidates,
    routingReason,
    recommendedTemperature,
    codingAnalysis,
    mathAnalysis,
    imageGenAnalysis,
  };
}
