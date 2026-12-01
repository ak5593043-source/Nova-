import type { DebateComparisonResult, ExpertAnswer } from './debateEngine.ts';
import type { QuestionClassification } from './questionClassifier.ts';

export interface JudgePromptInput {
  userQuestion: string;
  classification: QuestionClassification;
  experts: ExpertAnswer[];
  debate: DebateComparisonResult;
  webEvidenceContext?: string;
  languageHint?: string;
  baseSystemPrompt: string;
}

/**
 * Sanitizes raw model output from any accidental judge/expert meta-chatter
 * or leaked internal scratchpad tags so the final answer always reads like
 * one unified, intelligent NOVA assistant.
 */
export function sanitizeCouncilOutput(raw: string): string {
  return String(raw || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^(?:as the (?:nova )?ai judge|final judge verdict|judge'?s? evaluation|synthesized council answer)\s*[:\-–]\s*/i, '')
    .trim();
}

/**
 * Builds the dedicated NOVA AI Judge prompt combining:
 * - Original user question
 * - Independent expert responses (bounded to protect token budget)
 * - Debate Engine's identified disagreements & coverage gaps
 * - Any verified web search evidence
 * - Strict Intelligent Answer Fusion rules
 */
export function buildJudgeMessages(input: JudgePromptInput): {
  judgeSystemPrompt: string;
  judgeUserPrompt: string;
} {
  const {
    userQuestion,
    classification,
    experts,
    debate,
    webEvidenceContext,
    baseSystemPrompt,
  } = input;

  const validExperts = experts.filter((e) => !e.failed && e.content.trim().length > 0);
  const MAX_EXPERT_CHARS = 5200;

  const expertBlocks = validExperts
    .map((exp, idx) => {
      const clipped =
        exp.content.length > MAX_EXPERT_CHARS
          ? `${exp.content.slice(0, MAX_EXPERT_CHARS)}\n[...truncated for token efficiency]`
          : exp.content;
      return `=== INDEPENDENT EXPERT ${idx + 1} (${exp.expertId}) ===\n${clipped}\n=== END EXPERT ${idx + 1} ===`;
    })
    .join('\n\n');

  const judgeSystemPrompt = `${baseSystemPrompt}

=== NOVA AI JUDGE & INTELLIGENT ANSWER FUSION PROTOCOL ===
You are the final synthesis & evaluation stage of NOVA's Multi-AI Council for a ${classification.category} task.
Your job is to evaluate the independent expert analyses provided below and produce ONE clear, authoritative, unified final answer.

STRICT EVALUATION & FUSION RULES:
1. Evaluate each expert's reasoning critically — NEVER assume consensus or majority opinion is automatically correct.
2. Identify and discard incorrect calculations, logical leaps, deprecated APIs, or unsupported claims.
3. Resolve disagreements ONLY when logic, mathematics, or verified evidence clearly settles them.
4. Preserve valid alternative interpretations or approaches when more than one method is legitimate.
5. State uncertainty honestly whenever no reliable resolution is possible — NEVER invent citations, fake prices, or false "independently verified" claims.
6. Eliminate all repetition. Combine the strongest valid reasoning into ONE cohesive, ChatGPT-grade structured answer that feels like a single brilliant assistant (NOVA).
7. NEVER mention "Expert 1", "Expert 2", "Groq", "Mistral", "Pollinations", "the Council", or internal deliberation mechanics in your reply. Speak directly to the user as NOVA.
8. Preserve exact code formatting, mathematical equations (LaTeX), derivations, and SI units. Strictly follow the user's configured or learned language preference from NOVA's system instructions; if set to Auto, match the user's language (English, Hindi, or Hinglish).
9. Domain priority: ${classification.domainDirective}
=== END JUDGE PROTOCOL ===`;

  const evidenceSection = webEvidenceContext?.trim()
    ? `\n\n=== VERIFIED AVAILABLE EVIDENCE ===\n${webEvidenceContext.trim().slice(0, 6000)}\n=== END VERIFIED EVIDENCE ===`
    : '';

  const judgeUserPrompt = `ORIGINAL USER QUESTION:
${userQuestion}

${expertBlocks}

=== DEBATE ENGINE COMPARISON NOTES ===
${debate.summaryForJudge}
=== END COMPARISON NOTES ===${evidenceSection}

Now deliver NOVA's single, cohesive, thoroughly verified final answer directly to the user.`;

  return { judgeSystemPrompt, judgeUserPrompt };
}

/**
 * Fallback Intelligent Answer Fusion used ONLY when:
 * - The Judge stage fails / times out, OR
 * - Only 1 expert succeeded after partial Council failure.
 *
 * Strictly honest: never pretends full Judge evaluation succeeded.
 */
export function fusePartialCouncilResponse(
  experts: ExpertAnswer[],
  debate: DebateComparisonResult,
  reason: 'judge_failed' | 'single_expert_only'
): {
  content: string;
  selectedExpert: ExpertAnswer | null;
  partialNote: string;
} {
  const validExperts = experts.filter((e) => !e.failed && e.content.trim().length > 0);
  if (validExperts.length === 0) {
    return {
      content: '',
      selectedExpert: null,
      partialNote: 'Council could not complete because no expert produced a valid answer.',
    };
  }

  const best =
    validExperts.find((e) => e.expertId === debate.strongerExpertId) || validExperts[0];
  const cleanBody = sanitizeCouncilOutput(best.content);

  const uncertaintyNote =
    reason === 'judge_failed' && debate.hasMaterialDisagreement
      ? '\n\n> *Note: Final cross-evaluation did not complete, and alternative interpretations existed. Please verify critical figures or decisions.*'
      : '';

  const partialNote =
    reason === 'judge_failed'
      ? 'Council evaluation was partially completed (final Judge stage unavailable; strongest expert response delivered).'
      : 'Council evaluation was partially completed (one expert was temporarily unavailable).';

  return {
    content: `${cleanBody}${uncertaintyNote}`,
    selectedExpert: best,
    partialNote,
  };
}
