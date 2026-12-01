import {
  type ProviderAdapter,
  type ProviderId,
  type ReasoningMode,
  type UnifiedChatMessage,
  classifyProviderError,
} from '../providers/types.ts';
import type { AIProviderManager } from '../providers/providerManager.ts';
import type { QuestionClassification } from './questionClassifier.ts';
import { type ExpertAnswer, compareExpertResponses } from './debateEngine.ts';
import {
  buildJudgeMessages,
  fusePartialCouncilResponse,
  sanitizeCouncilOutput,
} from './answerFusion.ts';

export type CouncilStageLabel =
  | 'Analysing question'
  | 'Selecting AI experts'
  | 'Consulting experts'
  | 'Comparing answers'
  | 'Evaluating disagreements'
  | 'Preparing final answer'
  | 'Council completed'
  | 'Council partially completed';

export interface CouncilMetadata {
  activated: boolean;
  status: 'completed' | 'partial';
  category: QuestionClassification['category'];
  expertsConsulted: number;
  expertsSucceeded: number;
  judgeUsed: boolean;
  disagreementsDetected: number;
  partialNote?: string;
}

export interface RunNovaCouncilRequest {
  providerManager: AIProviderManager;
  classification: QuestionClassification;
  userQuestion: string;
  conversationMessages: UnifiedChatMessage[];
  baseSystemPrompt: string;
  webEvidenceContext?: string;
  reasoningMode: ReasoningMode;
  temperature: number;
  accountId?: string | null;
  signal?: AbortSignal;
  expertTimeoutMs?: number;
  judgeTimeoutMs?: number;
  maxExpertTokens?: number;
  maxJudgeTokens?: number;
  onStatus: (stage: CouncilStageLabel) => void;
  onDelta: (chunk: string) => void;
}

export interface RunNovaCouncilResult {
  fellBackToSingle: boolean;
  fallbackReason?: string;
  finalContent: string;
  provider?: ProviderId;
  providerLabel?: string;
  model?: string;
  council?: CouncilMetadata;
}

const COUNCIL_EXPERT_ORDER: ProviderId[] = [
  'groq',
  'gemini',
  'mistral',
  'pollinations',
];

function selectModelForCouncilProvider(
  adapter: ProviderAdapter,
  category: QuestionClassification['category'],
  role: 'expert' | 'judge'
): string {
  const needsDeepReasoning =
    role === 'judge' ||
    category === 'EXPERT' ||
    category === 'MATHEMATICS' ||
    category === 'PHYSICS' ||
    category === 'CHEMISTRY' ||
    category === 'CODING';

  if (needsDeepReasoning) {
    return adapter.defaultReasoningModel || adapter.defaultBalancedModel;
  }
  return adapter.defaultBalancedModel || adapter.defaultFastModel;
}

function buildExpertSystemPrompt(
  baseSystemPrompt: string,
  classification: QuestionClassification,
  expertAngle: 'analytical' | 'critical'
): string {
  const angleInstruction =
    expertAngle === 'analytical'
      ? 'Focus on rigorous step-by-step accuracy, complete derivations/code, and clear primary reasoning.'
      : 'Independently verify assumptions, check edge cases, spot common traps or alternative valid perspectives, and give a crisp complete solution.';

  return `${baseSystemPrompt}

=== INDEPENDENT COUNCIL EXPERT ROLE ===
Task Category: ${classification.category}
Domain Standards: ${classification.domainDirective}
Independent Perspective: ${angleInstruction}
- Answer the user's question independently and accurately without padding.
- Do NOT append [FOLLOWUPS:...] tags (the final stage handles follow-ups).
=== END EXPERT ROLE ===`;
}

/**
 * Strips the [FOLLOWUPS] protocol from expert prompts so experts stay focused
 * on pure technical/factual reasoning while the Judge produces final follow-ups.
 */
function stripFollowUpProtocol(systemPrompt: string): string {
  const idx = systemPrompt.indexOf('INTERACTIVE FOLLOW-UP SUGGESTIONS (APP UI CHIP FORMAT):');
  return idx >= 0 ? systemPrompt.slice(0, idx).trim() : systemPrompt;
}

/**
 * Runs a single bounded, timeout-protected, cancellation-aware non-streaming
 * expert collection call via an existing ProviderAdapter.
 */
async function collectExpertResponse(opts: {
  adapter: ProviderAdapter;
  expertId: string;
  model: string;
  systemPrompt: string;
  messages: UnifiedChatMessage[];
  reasoningMode: ReasoningMode;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  accountId?: string | null;
  signal?: AbortSignal;
}): Promise<ExpertAnswer> {
  const startedAt = Date.now();
  const localAbort = new AbortController();
  let timedOut = false;

  const onParentAbort = () => localAbort.abort();
  if (opts.signal) {
    if (opts.signal.aborted) {
      throw Object.assign(new Error('Request cancelled by user.'), { name: 'AbortError' });
    }
    opts.signal.addEventListener('abort', onParentAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    localAbort.abort();
  }, opts.timeoutMs);

  let collected = '';
  try {
    await opts.adapter.streamChat({
      model: opts.model,
      systemPrompt: opts.systemPrompt,
      messages: opts.messages,
      reasoningMode: opts.reasoningMode,
      temperature: opts.temperature,
      maxTokens: opts.maxTokens,
      accountId: opts.accountId,
      signal: localAbort.signal,
      onDelta: (chunk) => {
        collected += chunk;
      },
    });

    const clean = sanitizeCouncilOutput(collected);
    if (!clean) {
      return {
        expertId: opts.expertId,
        provider: opts.adapter.id,
        providerLabel: opts.adapter.name,
        model: opts.model,
        content: '',
        latencyMs: Date.now() - startedAt,
        failed: true,
        failureReason: 'Empty expert response',
      };
    }

    return {
      expertId: opts.expertId,
      provider: opts.adapter.id,
      providerLabel: opts.adapter.name,
      model: opts.model,
      content: clean,
      latencyMs: Date.now() - startedAt,
    };
  } catch (err: any) {
    if (opts.signal?.aborted) {
      throw Object.assign(new Error('Request cancelled by user.'), { name: 'AbortError' });
    }
    const classified = classifyProviderError(err);
    return {
      expertId: opts.expertId,
      provider: opts.adapter.id,
      providerLabel: opts.adapter.name,
      model: opts.model,
      content: '',
      latencyMs: Date.now() - startedAt,
      failed: true,
      failureReason: timedOut ? `Timed out after ${opts.timeoutMs}ms` : classified.kind,
    };
  } finally {
    clearTimeout(timer);
    if (opts.signal) {
      opts.signal.removeEventListener('abort', onParentAbort);
    }
  }
}

/**
 * NOVA AI COUNCIL — Automatic Multi-AI Orchestration Engine.
 *
 * Strict guarantees:
 * 1. Maximum 2 independent expert calls (concurrent) + 1 Judge call (₹0 budget cap).
 * 2. Only uses configured & healthy providers — never calls unconfigured or cooled-down providers.
 * 3. If <2 healthy providers exist, returns `fellBackToSingle: true` honestly (no fake Council!).
 * 4. If 1 expert fails, proceeds safely with the surviving expert (partial Council).
 * 5. If Judge fails, delivers fused strongest expert cleanly with honest partial status.
 * 6. Full AbortSignal cancellation support across all concurrent calls.
 */
export async function runNovaCouncil(
  req: RunNovaCouncilRequest
): Promise<RunNovaCouncilResult> {
  const {
    providerManager,
    classification,
    userQuestion,
    conversationMessages,
    baseSystemPrompt,
    webEvidenceContext,
    reasoningMode,
    temperature,
    accountId,
    signal,
    expertTimeoutMs = 28_000,
    judgeTimeoutMs = 35_000,
    maxExpertTokens = 2048,
    maxJudgeTokens = 4096,
    onStatus,
    onDelta,
  } = req;

  if (signal?.aborted) {
    throw Object.assign(new Error('Request cancelled by user.'), { name: 'AbortError' });
  }

  onStatus('Analysing question');

  // 1. Discover configured AND currently healthy providers (respecting cooldowns/rate limits)
  const availableAdapters: ProviderAdapter[] = [];
  for (const id of COUNCIL_EXPERT_ORDER) {
    const adapter = providerManager.getAdapter(id);
    if (!adapter) continue;
    if (!adapter.isConfigured(accountId)) continue;
    if (!providerManager.isProviderHealthy(id)) continue;
    availableAdapters.push(adapter);
  }

  // Honest single-provider rule: NEVER pretend a Multi-AI Council occurred with <2 distinct providers
  if (availableAdapters.length < 2) {
    return {
      fellBackToSingle: true,
      fallbackReason:
        availableAdapters.length === 1
          ? 'Only one healthy AI provider is currently available; using standard single-provider answering.'
          : 'No healthy providers available for Council.',
      finalContent: '',
    };
  }

  onStatus('Selecting AI experts');

  // Select up to TWO distinct independent experts
  const selectedExperts = availableAdapters.slice(0, 2);

  // Select Judge provider: strongly prefer a 3rd configured healthy provider NOT used as an expert
  const expertIds = new Set(selectedExperts.map((a) => a.id));
  const freshJudgeCandidate = availableAdapters.find((a) => !expertIds.has(a.id));
  const judgeAdapter: ProviderAdapter = freshJudgeCandidate || selectedExperts[0];

  // Bound conversation context passed to experts to keep token usage lean (last 8 turns)
  const trimmedContext = conversationMessages.slice(-8);
  const expertBasePrompt = stripFollowUpProtocol(baseSystemPrompt);

  onStatus('Consulting experts');

  // 2. Run TWO independent experts CONCURRENTLY
  const expertJobs = selectedExperts.map((adapter, idx) => {
    const model = selectModelForCouncilProvider(adapter, classification.category, 'expert');
    const expertPrompt = buildExpertSystemPrompt(
      expertBasePrompt,
      classification,
      idx === 0 ? 'analytical' : 'critical'
    );
    return collectExpertResponse({
      adapter,
      expertId: `Expert_${idx + 1}_${adapter.id}`,
      model,
      systemPrompt: expertPrompt,
      messages: trimmedContext,
      reasoningMode: reasoningMode === 'fast' ? 'balanced' : reasoningMode,
      temperature: Math.min(temperature, 0.55),
      maxTokens: maxExpertTokens,
      timeoutMs: expertTimeoutMs,
      accountId,
      signal,
    });
  });

  const settled = await Promise.allSettled(expertJobs);

  if (signal?.aborted) {
    throw Object.assign(new Error('Request cancelled by user.'), { name: 'AbortError' });
  }

  const expertAnswers: ExpertAnswer[] = [];
  for (let i = 0; i < settled.length; i++) {
    const item = settled[i];
    const adapter = selectedExperts[i];
    if (item.status === 'fulfilled') {
      expertAnswers.push(item.value);
      if (item.value.failed) {
        providerManager.recordExternalFailure?.(adapter.id, new Error(item.value.failureReason || 'Expert failed'));
      }
    } else {
      if (item.reason?.name === 'AbortError') throw item.reason;
      providerManager.recordExternalFailure?.(adapter.id, item.reason);
      expertAnswers.push({
        expertId: `Expert_${i + 1}_${adapter.id}`,
        provider: adapter.id,
        providerLabel: adapter.name,
        model: adapter.defaultBalancedModel,
        content: '',
        latencyMs: 0,
        failed: true,
        failureReason: 'Expert execution error',
      });
    }
  }

  const succeededExperts = expertAnswers.filter((e) => !e.failed && e.content.trim().length > 0);

  // If BOTH experts failed, fall back cleanly so standard error/failover pipeline can attempt recovery or show useful error
  if (succeededExperts.length === 0) {
    return {
      fellBackToSingle: true,
      fallbackReason: 'Council experts were temporarily unavailable; falling back to standard failover.',
      finalContent: '',
    };
  }

  // 3. AI Debate Engine — compare expert responses
  onStatus('Comparing answers');
  const debate = compareExpertResponses(
    userQuestion,
    succeededExperts,
    classification.category,
    Boolean(webEvidenceContext?.trim())
  );

  // If only 1 expert succeeded (partial Council failure), deliver it cleanly without wasting a Judge call
  if (succeededExperts.length === 1) {
    onStatus('Preparing final answer');
    const partial = fusePartialCouncilResponse(succeededExperts, debate, 'single_expert_only');
    if (partial.content) {
      onDelta(partial.content);
    }
    onStatus('Council partially completed');
    return {
      fellBackToSingle: false,
      finalContent: partial.content,
      provider: partial.selectedExpert?.provider,
      providerLabel: partial.selectedExpert?.providerLabel,
      model: partial.selectedExpert?.model,
      council: {
        activated: true,
        status: 'partial',
        category: classification.category,
        expertsConsulted: selectedExperts.length,
        expertsSucceeded: 1,
        judgeUsed: false,
        disagreementsDetected: 0,
        partialNote: partial.partialNote,
      },
    };
  }

  // 4. Both experts succeeded → Evaluate disagreements & invoke NOVA AI Judge (streaming final answer!)
  if (debate.hasMaterialDisagreement || debate.missingInformation.length > 0) {
    onStatus('Evaluating disagreements');
  }

  onStatus('Preparing final answer');

  const { judgeSystemPrompt, judgeUserPrompt } = buildJudgeMessages({
    userQuestion,
    classification,
    experts: succeededExperts,
    debate,
    webEvidenceContext,
    baseSystemPrompt,
  });

  // Try preferred Judge first, then backup healthy provider if preferred Judge fails BEFORE yielding tokens
  const judgeCandidates: ProviderAdapter[] = [
    judgeAdapter,
    ...availableAdapters.filter((a) => a.id !== judgeAdapter.id),
  ].slice(0, 2);

  let judgeOutput = '';
  let judgeStreamedAnyToken = false;

  for (const candidateJudge of judgeCandidates) {
    if (signal?.aborted) {
      throw Object.assign(new Error('Request cancelled by user.'), { name: 'AbortError' });
    }
    if (!providerManager.isProviderHealthy(candidateJudge.id)) continue;

    const judgeModel = selectModelForCouncilProvider(
      candidateJudge,
      classification.category,
      'judge'
    );
    const localAbort = new AbortController();
    const onParentAbort = () => localAbort.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });
    const timer = setTimeout(() => localAbort.abort(), judgeTimeoutMs);

    try {
      await candidateJudge.streamChat({
        model: judgeModel,
        systemPrompt: judgeSystemPrompt,
        messages: [{ role: 'user', content: judgeUserPrompt }],
        reasoningMode: reasoningMode === 'fast' ? 'balanced' : reasoningMode,
        temperature: Math.min(temperature, 0.4),
        maxTokens: maxJudgeTokens,
        accountId,
        signal: localAbort.signal,
        onDelta: (chunk) => {
          judgeStreamedAnyToken = true;
          judgeOutput += chunk;
          onDelta(chunk);
        },
      });

      clearTimeout(timer);
      signal?.removeEventListener('abort', onParentAbort);

      if (judgeOutput.trim().length > 0) {
        onStatus('Council completed');
        return {
          fellBackToSingle: false,
          finalContent: sanitizeCouncilOutput(judgeOutput),
          provider: candidateJudge.id,
          providerLabel: `NOVA Council (${candidateJudge.name})`,
          model: judgeModel,
          council: {
            activated: true,
            status: 'completed',
            category: classification.category,
            expertsConsulted: selectedExperts.length,
            expertsSucceeded: succeededExperts.length,
            judgeUsed: true,
            disagreementsDetected: debate.disagreements.length,
          },
        };
      }
    } catch (judgeErr: any) {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onParentAbort);
      if (signal?.aborted) {
        throw Object.assign(new Error('Request cancelled by user.'), { name: 'AbortError' });
      }
      providerManager.recordExternalFailure?.(candidateJudge.id, judgeErr);
      // Strict no-duplicate rule: if Judge already streamed tokens to user, do NOT replay
      if (judgeStreamedAnyToken) {
        onStatus('Council partially completed');
        return {
          fellBackToSingle: false,
          finalContent: sanitizeCouncilOutput(judgeOutput),
          provider: candidateJudge.id,
          providerLabel: `NOVA Council (${candidateJudge.name})`,
          model: judgeModel,
          council: {
            activated: true,
            status: 'partial',
            category: classification.category,
            expertsConsulted: selectedExperts.length,
            expertsSucceeded: succeededExperts.length,
            judgeUsed: true,
            disagreementsDetected: debate.disagreements.length,
            partialNote: 'Final synthesis stream was interrupted; partial answer preserved.',
          },
        };
      }
    }
  }

  // 5. All Judge attempts failed before emitting any token → deliver best expert cleanly with honest partial status!
  const partial = fusePartialCouncilResponse(succeededExperts, debate, 'judge_failed');
  if (partial.content) {
    onDelta(partial.content);
  }
  onStatus('Council partially completed');

  return {
    fellBackToSingle: false,
    finalContent: partial.content,
    provider: partial.selectedExpert?.provider,
    providerLabel: partial.selectedExpert?.providerLabel,
    model: partial.selectedExpert?.model,
    council: {
      activated: true,
      status: 'partial',
      category: classification.category,
      expertsConsulted: selectedExperts.length,
      expertsSucceeded: succeededExperts.length,
      judgeUsed: false,
      disagreementsDetected: debate.disagreements.length,
      partialNote: partial.partialNote,
    },
  };
}
