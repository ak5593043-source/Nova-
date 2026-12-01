import type { ProviderId } from '../providers/types.ts';
import type { QuestionCategory } from './questionClassifier.ts';

export interface ExpertAnswer {
  expertId: string;
  provider: ProviderId;
  providerLabel: string;
  model: string;
  content: string;
  latencyMs: number;
  failed?: boolean;
  failureReason?: string;
}

export interface ExpertScoreBreakdown {
  expertId: string;
  providerLabel: string;
  factualSignals: number;
  logicalConsistency: number;
  relevance: number;
  completeness: number;
  mathematicalAccuracy: number;
  technicalAccuracy: number;
  evidenceQuality: number;
  overallScore: number;
}

export interface DebateComparisonResult {
  scores: ExpertScoreBreakdown[];
  disagreements: string[];
  missingInformation: string[];
  strongerExpertId: string | null;
  hasMaterialDisagreement: boolean;
  summaryForJudge: string;
}

const STOP_WORDS = new Set([
  'the', 'is', 'at', 'which', 'on', 'a', 'an', 'and', 'or', 'for', 'to', 'in', 'of',
  'with', 'by', 'from', 'as', 'that', 'this', 'it', 'be', 'are', 'was', 'were', 'how',
  'what', 'why', 'when', 'where', 'can', 'you', 'me', 'my', 'please', 'explain', 'give',
  'tell', 'about', 'kya', 'hai', 'mein', 'aur', 'ko', 'ka', 'ki', 'ke', 'se', 'par',
  'batao', 'samjhao', 'karo', 'ek', 'ye', 'woh', 'ho',
]);

function extractContentTokens(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
  return new Set(tokens);
}

function extractKeyNumbers(text: string): string[] {
  // Capture numbers with optional units/exponents (e.g., 9.8 m/s^2, 42%, 10^-3, 3.14)
  const matches = text.match(/-?\d+(?:\.\d+)?(?:\s*(?:×|x|\*)\s*10\^?-?\d+|\s*(?:%|ms|s|m\/s²?|m\/s2?|kg|g|mol|j|kj|ev|v|a|w|hz|pa|k|°c|nm|km|cm|mm|n))?/gi) || [];
  const normalized = matches
    .map((m) => m.replace(/\s+/g, '').toLowerCase())
    .filter((m) => m.length >= 1 && !/^(1|2|3|4|5)$/.test(m));
  return Array.from(new Set(normalized)).slice(0, 14);
}

function extractHeadingsOrKeyClaims(text: string): string[] {
  const lines = text.split('\n');
  const claims: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (/^#{1,4}\s+/.test(line)) {
      claims.push(line.replace(/^#{1,4}\s+/, '').replace(/[*_`]/g, '').trim());
    } else if (/^\*\*[^*]{4,60}\*\*/.test(line)) {
      const m = line.match(/^\*\*([^*]{4,60})\*\*/);
      if (m?.[1]) claims.push(m[1].trim());
    }
  }
  return claims.slice(0, 8);
}

function detectPolarity(text: string): 'affirmative' | 'negative' | 'nuanced' {
  const firstParagraph = text.split(/\n\n/)[0]?.slice(0, 320).toLowerCase() || '';
  const hasYes = /\b(yes|true|correct|valid|possible|recommended|definitely|haan|sahi)\b/.test(firstParagraph);
  const hasNo = /\b(no\b|false|incorrect|invalid|impossible|not recommended|cannot|nahi|galat)\b/.test(firstParagraph);
  if (hasYes && !hasNo) return 'affirmative';
  if (hasNo && !hasYes) return 'negative';
  return 'nuanced';
}

function scoreSingleExpert(
  expert: ExpertAnswer,
  question: string,
  category: QuestionCategory,
  hasWebEvidence: boolean
): ExpertScoreBreakdown {
  const text = expert.content.trim();
  const qTokens = extractContentTokens(question);
  const aTokens = extractContentTokens(text);

  // 1. Relevance: overlap with user query concepts
  let overlap = 0;
  for (const qt of qTokens) {
    if (aTokens.has(qt)) overlap += 1;
  }
  const relevance = qTokens.size > 0 ? Math.min(10, Math.round(4 + (overlap / qTokens.size) * 6)) : 7;

  // 2. Completeness: length & structured substance (capped so verbosity isn't rewarded over clarity)
  const charLen = text.length;
  const hasStructure = /(^#{1,3}\s+|^\s*[-*]\s+|\n\n)/m.test(text);
  const completeness = Math.min(
    10,
    (charLen >= 250 ? 5 : charLen >= 100 ? 3 : 1) +
      (charLen >= 650 ? 2 : charLen >= 350 ? 1 : 0) +
      (hasStructure ? 2 : 0) +
      (charLen <= 9000 ? 1 : 0)
  );

  // 3. Logical consistency: step progression, transitions, absence of self-contradiction/refusal boilerplate
  const hasSteps = /\b(step|therefore|hence|because|implies|thus|first|second|finally|isliye|kyunki)\b/i.test(text);
  const isTruncated = /(?:\.\.\.|…)$/.test(text) && charLen < 120;
  const logicalConsistency = Math.max(
    2,
    Math.min(10, 6 + (hasSteps ? 2 : 0) + (hasStructure ? 1 : 0) + (!isTruncated ? 1 : -3))
  );

  // 4. Factual signals: penalize obvious hallucinated verification or refusal deflections
  const hasRefusal = /\b(as an ai language model|i cannot browse|i don'?t have access to real-time)\b/i.test(text);
  const acknowledgesUncertainty = /\b(uncertain|depends on|assuming|approximately|note that|caveat|edge case)\b/i.test(text);
  const factualSignals = Math.max(
    2,
    Math.min(10, 7 + (acknowledgesUncertainty ? 1 : 0) + (hasRefusal ? -3 : 1))
  );

  // 5. Mathematical accuracy signals (equations, LaTeX, units, step-by-step substitution)
  const hasMathNotation = /(\$\$|\$[^$]+\$|\\frac|\\int|\\sum|\\sqrt|=|\^)/.test(text);
  const hasUnits = /\b(m\/s|kg|mol|joule|watt|volt|ohm|kelvin|pascal|newton|hz|rad|sec)\b/i.test(text);
  const isStem = category === 'MATHEMATICS' || category === 'PHYSICS' || category === 'CHEMISTRY';
  const mathematicalAccuracy = isStem
    ? Math.min(10, 4 + (hasMathNotation ? 3 : 0) + (hasSteps ? 2 : 0) + (hasUnits ? 1 : 0))
    : 8;

  // 6. Technical accuracy signals (code blocks, error handling, complexity/edge cases)
  const hasCodeBlock = /```[\w-]*\n[\s\S]+?```/.test(text);
  const hasTechDepth = /\b(o\([n1log\s*]+\)|complexity|edge case|async|error|type|interface|thread|lock|memory)\b/i.test(text);
  const technicalAccuracy =
    category === 'CODING'
      ? Math.min(10, 4 + (hasCodeBlock ? 3 : 0) + (hasTechDepth ? 2 : 0) + (hasStructure ? 1 : 0))
      : 8;

  // 7. Evidence quality (citations if web search was active, no fabricated verification)
  const hasCitations = /\[\d+\]/.test(text);
  const evidenceQuality = hasWebEvidence
    ? Math.min(10, 5 + (hasCitations ? 4 : 0) + (!hasRefusal ? 1 : -2))
    : Math.min(10, 7 + (acknowledgesUncertainty ? 1 : 0) + (hasSteps ? 1 : 0));

  const overallScore = Number(
    (
      (factualSignals * 1.2 +
        logicalConsistency * 1.1 +
        relevance * 1.2 +
        completeness * 1.0 +
        mathematicalAccuracy * (isStem ? 1.4 : 0.6) +
        technicalAccuracy * (category === 'CODING' ? 1.4 : 0.6) +
        evidenceQuality * (hasWebEvidence ? 1.3 : 0.8)) /
      (1.2 + 1.1 + 1.2 + 1.0 + (isStem ? 1.4 : 0.6) + (category === 'CODING' ? 1.4 : 0.6) + (hasWebEvidence ? 1.3 : 0.8))
    ).toFixed(2)
  );

  return {
    expertId: expert.expertId,
    providerLabel: expert.providerLabel,
    factualSignals,
    logicalConsistency,
    relevance,
    completeness,
    mathematicalAccuracy,
    technicalAccuracy,
    evidenceQuality,
    overallScore,
  };
}

/**
 * AI Debate & Answer Comparison Engine.
 * Compares independent expert responses without assuming majority opinion is right,
 * surfaces concrete disagreements & missing coverage for the AI Judge.
 */
export function compareExpertResponses(
  question: string,
  experts: ExpertAnswer[],
  category: QuestionCategory,
  hasWebEvidence = false
): DebateComparisonResult {
  const validExperts = experts.filter((e) => !e.failed && e.content.trim().length > 0);
  const scores = validExperts.map((e) => scoreSingleExpert(e, question, category, hasWebEvidence));
  const sortedScores = [...scores].sort((a, b) => b.overallScore - a.overallScore);
  const strongerExpertId = sortedScores[0]?.expertId || null;

  const disagreements: string[] = [];
  const missingInformation: string[] = [];

  if (validExperts.length >= 2) {
    const [a, b] = validExperts;

    // 1. Polarity / conclusion conflict
    const polA = detectPolarity(a.content);
    const polB = detectPolarity(b.content);
    if (
      (polA === 'affirmative' && polB === 'negative') ||
      (polA === 'negative' && polB === 'affirmative')
    ) {
      disagreements.push(
        `Direct conclusion conflict: ${a.expertId} leans ${polA} while ${b.expertId} leans ${polB}. Verify which conclusion is logically and factually sound.`
      );
    }

    // 2. Mathematical / numerical value discrepancies
    const numsA = new Set(extractKeyNumbers(a.content));
    const numsB = new Set(extractKeyNumbers(b.content));
    const onlyInA = [...numsA].filter((n) => !numsB.has(n));
    const onlyInB = [...numsB].filter((n) => !numsA.has(n));
    if (onlyInA.length > 0 && onlyInB.length > 0) {
      disagreements.push(
        `Numerical/quantitative divergence: ${a.expertId} reports values [${onlyInA.slice(0, 4).join(', ')}] not present in ${b.expertId}, while ${b.expertId} reports [${onlyInB.slice(0, 4).join(', ')}]. Independently verify calculations and units.`
      );
    }

    // 3. Lexical / conceptual divergence check
    const tokA = extractContentTokens(a.content);
    const tokB = extractContentTokens(b.content);
    let shared = 0;
    for (const t of tokA) if (tokB.has(t)) shared += 1;
    const unionSize = tokA.size + tokB.size - shared;
    const jaccard = unionSize > 0 ? shared / unionSize : 1;
    if (jaccard < 0.22) {
      disagreements.push(
        `Substantial reasoning divergence between ${a.expertId} and ${b.expertId} (low conceptual overlap). Evaluate both approaches carefully and preserve valid alternative interpretations.`
      );
    }

    // 4. Missing sections / unique coverage check
    const headingsA = extractHeadingsOrKeyClaims(a.content);
    const headingsB = extractHeadingsOrKeyClaims(b.content);
    const bLower = b.content.toLowerCase();
    const aLower = a.content.toLowerCase();

    for (const h of headingsA) {
      const hKey = h.toLowerCase().split(/\s+/).find((w) => w.length >= 5);
      if (hKey && !bLower.includes(hKey)) {
        missingInformation.push(`${a.expertId} covers "${h}" which ${b.expertId} omits.`);
      }
    }
    for (const h of headingsB) {
      const hKey = h.toLowerCase().split(/\s+/).find((w) => w.length >= 5);
      if (hKey && !aLower.includes(hKey)) {
        missingInformation.push(`${b.expertId} covers "${h}" which ${a.expertId} omits.`);
      }
    }

    // 5. Code or equation coverage asymmetry
    const codeA = /```[\s\S]+?```/.test(a.content);
    const codeB = /```[\s\S]+?```/.test(b.content);
    if (category === 'CODING' && codeA !== codeB) {
      missingInformation.push(
        `${codeA ? a.expertId : b.expertId} includes a concrete code implementation whereas ${codeA ? b.expertId : a.expertId} does not.`
      );
    }

    const eqA = /(\$\$|\\frac|\\int|\\sum|=)/.test(a.content);
    const eqB = /(\$\$|\\frac|\\int|\\sum|=)/.test(b.content);
    if ((category === 'MATHEMATICS' || category === 'PHYSICS' || category === 'CHEMISTRY') && eqA !== eqB) {
      missingInformation.push(
        `${eqA ? a.expertId : b.expertId} provides explicit equations/derivations whereas ${eqA ? b.expertId : a.expertId} is mostly qualitative.`
      );
    }
  }

  const trimmedMissing = missingInformation.slice(0, 6);
  const hasMaterialDisagreement = disagreements.length > 0;

  const summaryLines: string[] = [];
  if (disagreements.length > 0) {
    summaryLines.push('IDENTIFIED DISAGREEMENTS:');
    disagreements.forEach((d, idx) => summaryLines.push(`${idx + 1}. ${d}`));
  } else {
    summaryLines.push(
      'IDENTIFIED DISAGREEMENTS: No obvious surface contradiction detected — STILL verify every step, formula, and claim independently (do NOT assume agreement equals correctness).'
    );
  }

  if (trimmedMissing.length > 0) {
    summaryLines.push('\nCOVERAGE DIFFERENCES / POTENTIALLY MISSING POINTS:');
    trimmedMissing.forEach((m, idx) => summaryLines.push(`${idx + 1}. ${m}`));
  }

  return {
    scores,
    disagreements,
    missingInformation: trimmedMissing,
    strongerExpertId,
    hasMaterialDisagreement,
    summaryForJudge: summaryLines.join('\n'),
  };
}
