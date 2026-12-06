import type { UnifiedChatMessage, ReasoningMode } from '../providers/types.ts';
import { analyzeCodingTask } from '../codingHelper.ts';
import { analyzeMathTask } from '../mathHelper.ts';

export type QuestionCategory =
  | 'SIMPLE'
  | 'NORMAL'
  | 'COMPLEX'
  | 'EXPERT'
  | 'RESEARCH'
  | 'CODING'
  | 'MATHEMATICS'
  | 'PHYSICS'
  | 'CHEMISTRY'
  | 'IMAGE_ANALYSIS';

export type IntelligenceLevel =
  | 'primary_fast'
  | 'single_provider'
  | 'council_experts'
  | 'council_full'
  | 'research'
  | 'vision';

export interface QuestionClassification {
  category: QuestionCategory;
  intelligenceLevel: IntelligenceLevel;
  requiresCouncil: boolean;
  requiresJudge: boolean;
  requiresWebSearch: boolean;
  domainDirective: string;
  reason: string;
}

export interface ClassifyQuestionInput {
  messages: UnifiedChatMessage[];
  hasImages: boolean;
  reasoningMode?: ReasoningMode;
  isVoiceMode?: boolean;
  webSearchMode?: 'none' | 'web' | 'news' | 'product' | 'deep_research' | 'url_read';
}

const SIMPLE_GREETING_RE =
  /^(hi|hello|hey|hii+|hlo|namaste|namaskar|salam|good morning|good afternoon|good evening|good night|gm|gn|thanks|thank you|thx|shukriya|dhanyawad|ok|okay|hmm|accha|theek hai|bye|goodbye|see you|who are you|tum kaun ho|aap kaun ho|kaise ho|kya haal|what is your name|who created you|tumhe kisne banaya|tell me a joke|ek joke sunao)[\s?!.,]*$/i;

const SIMPLE_SHORT_FACT_RE =
  /^(what is the capital of|capital of|full form of|meaning of|define|translate|spell|convert \d+)\b/i;

const PHYSICS_RE =
  /\b(physics|relativity|relativistic|time dilation|length contraction|proper time|einstein|quantum|schrodinger|heisenberg|maxwell|thermodynamics|entropy|enthalpy|carnot|electromagnetism|coulomb|gauss'?s law|faraday|ampere|lorentz|kirchhoff|ohm'?s law|kinematics|projectile|newton'?s|momentum|torque|angular momentum|moment of inertia|gravitation|kepler|harmonic motion|shm|doppler|optics|snell'?s law|refraction|diffraction|interference|photoelectric|bohr model|nuclear fission|fusion|radioactive decay|half[- ]life|bernoulli|fluid mechanics|reynolds|hooke'?s law|capacitance|inductance|rlc circuit|wavefunction|hamiltonian|lagrangian)\b|भौतिकी|ऊष्मागतिकी|विद्युत चुंबकत्व|सापेक्षता/i;

const CHEMISTRY_RE =
  /\b(chemistry|stoichiometry|molarity|molality|normality|titration|ph\s+of|pka|pkb|buffer solution|henderson[- ]hasselbalch|equilibrium constant|le chatelier|chemical equation|balance.*equation|oxidation|reduction|redox|electrochemistry|nernst equation|gibbs free energy|arrhenius|activation energy|rate law|kinetics|hybridization|vsepr|molecular orbital|organic chemistry|sn1|sn2|e1|e2|markovnikov|aldol|cannizzaro|grignard|friedel[- ]crafts|benzene|isomerism|chirality|enantiomer|coordination compound|crystal field|periodic trend|electronegativity|enthalpy of formation|hess'?s law|ideal gas law)\b|रसायन|रासायनिक समीकरण|मोलरता/i;

const COMPLEX_MATH_RE =
  /\b(prove|proof|derive|derivation|theorem|lemma|corollary|integral|integrate|differentiate|derivative|differential equation|laplace|fourier|eigenvalue|eigenvector|determinant|matrix|linear algebra|vector calculus|stokes|divergence theorem|taylor series|maclaurin|convergence|limit of|probability distribution|bayes|markov|combinatorics|number theory|modular arithmetic|diophantine|optimization|lagrange multiplier|calculus|trigonometry|complex analysis|residue theorem|induction)\b|सिद्ध कीजिए|व्युत्पत्ति|समाकलन|अवकलन/i;

const EXPERT_COMPLEXITY_RE =
  /\b(prove|derive|derivation|rigorous|first principles|deep dive|comprehensive analysis|architecture review|system design|distributed system|consensus algorithm|trade-?offs?|compare and contrast|evaluate critically|multi[- ]step|step[- ]by[- ]step derivation|research paper|thesis|clinical|pharmacokinetics|cryptography|zero[- ]knowledge|formal verification|concurrency|deadlock|race condition|memory leak|time and space complexity|amortized|np[- ]complete|dynamic programming|quantum mechanics|general relativity|statistical mechanics|reaction mechanism)\b|विस्तार से समझाओ|गहराई से|सिद्ध कीजिए|तुलना करो/i;

const COMPLEX_GENERAL_RE =
  /\b(compare|comparison|versus|\bvs\.?\b|pros and cons|advantages and disadvantages|strategy|roadmap|business plan|architect|design a|should i choose|which is better|why does|how does .* work in detail|analyze|analyse|critique|evaluate|explain thoroughly|in depth|trade[- ]?offs?|investment|career path|legal implications|ethical implications|framework|migration plan)\b|अंतर बताओ|तुलना|फायदे और नुकसान|रणनीति/i;

const RESEARCH_RE =
  /\b(latest|current|today|2025|2026|recent|news|update|market share|benchmark|statistics|report|study shows|research on|fact[- ]check|verify|sources|citations|who won|current price|new release|state of the art)\b|ताजा|खबर|नवीनतम|रिसर्च|रिपोर्ट/i;

const TRIVIAL_ARITHMETIC_RE = /^\s*(?:what is\s+)?\d+(?:\.\d+)?\s*[+\-*/×÷^]\s*\d+(?:\.\d+)?\s*[?=]*\s*$/i;

/**
 * Pure deterministic, zero-LLM-call Question Intelligence Classifier.
 * Analyses every query in <1ms and routes to the exact right intelligence tier
 * while protecting free-tier budgets (SIMPLE/NORMAL never waste Council calls).
 */
export function classifyQuestion(input: ClassifyQuestionInput): QuestionClassification {
  const {
    messages,
    hasImages,
    reasoningMode = 'balanced',
    isVoiceMode = false,
    webSearchMode = 'none',
  } = input;

  const lastUserText = String(messages[messages.length - 1]?.content || '').trim();
  const wordCount = lastUserText ? lastUserText.split(/\s+/).length : 0;

  // 1. IMAGE_ANALYSIS — strictly preserve existing Vision integration
  if (hasImages) {
    return {
      category: 'IMAGE_ANALYSIS',
      intelligenceLevel: 'vision',
      requiresCouncil: false,
      requiresJudge: false,
      requiresWebSearch: false,
      domainDirective:
        'Analyze the attached image(s) thoroughly, read any visible text/equations accurately, and answer clearly.',
      reason: 'Image attachment detected → Vision analysis pipeline',
    };
  }

  // 2. SIMPLE — instant primary Groq model only (zero Council overhead)
  if (
    reasoningMode !== 'thinking' &&
    reasoningMode !== 'pro' &&
    webSearchMode === 'none' &&
    (SIMPLE_GREETING_RE.test(lastUserText) ||
      TRIVIAL_ARITHMETIC_RE.test(lastUserText) ||
      (wordCount <= 8 && SIMPLE_SHORT_FACT_RE.test(lastUserText)) ||
      (isVoiceMode && wordCount <= 7 && !EXPERT_COMPLEXITY_RE.test(lastUserText)))
  ) {
    return {
      category: 'SIMPLE',
      intelligenceLevel: 'primary_fast',
      requiresCouncil: false,
      requiresJudge: false,
      requiresWebSearch: false,
      domainDirective: 'Give a crisp, warm, direct answer without unnecessary filler.',
      reason: 'Simple query → Primary Groq fast model',
    };
  }

  const codingAnalysis = analyzeCodingTask(messages);
  const mathAnalysis = analyzeMathTask(messages);
  const isThinkingForced = reasoningMode === 'thinking' || reasoningMode === 'pro';
  const isExpertSignal = EXPERT_COMPLEXITY_RE.test(lastUserText) || isThinkingForced;
  const isComplexSignal =
    COMPLEX_GENERAL_RE.test(lastUserText) || wordCount >= 28 || lastUserText.includes('\n');

  // 3. PHYSICS
  if (PHYSICS_RE.test(lastUserText)) {
    const complexPhysics =
      isExpertSignal ||
      isComplexSignal ||
      /\d/.test(lastUserText) ||
      /\b(derive|calculate|find|solve|prove|explain why|mechanism|law|circuit|force|velocity|energy|field)\b/i.test(
        lastUserText
      );
    return {
      category: 'PHYSICS',
      intelligenceLevel: complexPhysics ? 'council_full' : 'single_provider',
      requiresCouncil: complexPhysics && !isVoiceMode,
      requiresJudge: complexPhysics && !isVoiceMode,
      requiresWebSearch: false,
      domainDirective:
        'Preserve exact physical laws, equations (in clean LaTeX), SI units, boundary assumptions, and step-by-step derivations. Double-check numerical substitutions and dimensional consistency.',
      reason: complexPhysics
        ? 'Complex Physics problem → Full AI Council with Judge'
        : 'Standard Physics question → Single configured provider',
    };
  }

  // 4. CHEMISTRY
  if (CHEMISTRY_RE.test(lastUserText)) {
    const complexChem =
      isExpertSignal ||
      isComplexSignal ||
      /\d/.test(lastUserText) ||
      /\b(mechanism|balance|calculate|ph|molar|equilibrium|synthesis|pathway|predict|why)\b/i.test(
        lastUserText
      );
    return {
      category: 'CHEMISTRY',
      intelligenceLevel: complexChem ? 'council_full' : 'single_provider',
      requiresCouncil: complexChem && !isVoiceMode,
      requiresJudge: complexChem && !isVoiceMode,
      requiresWebSearch: false,
      domainDirective:
        'Preserve balanced chemical equations, oxidation states, reaction conditions, mechanisms, stereochemistry, and exact molar/concentration units step-by-step.',
      reason: complexChem
        ? 'Complex Chemistry problem → Full AI Council with Judge'
        : 'Standard Chemistry question → Single configured provider',
    };
  }

  // 5. MATHEMATICS
  if (mathAnalysis.isMath || COMPLEX_MATH_RE.test(lastUserText)) {
    const complexMath =
      isExpertSignal ||
      COMPLEX_MATH_RE.test(lastUserText) ||
      wordCount >= 14 ||
      /[∫∑∏√∂∇]/.test(lastUserText);
    return {
      category: 'MATHEMATICS',
      intelligenceLevel: complexMath ? 'council_full' : 'single_provider',
      requiresCouncil: complexMath && !isVoiceMode,
      requiresJudge: complexMath && !isVoiceMode,
      requiresWebSearch: false,
      domainDirective:
        'Show rigorous step-by-step mathematical derivations in clean LaTeX, verify every algebraic transformation and edge case, and state the final boxed/bold result clearly.',
      reason: complexMath
        ? 'Complex Mathematics problem → Full AI Council with Judge'
        : 'Standard Mathematics question → Single configured provider',
    };
  }

  // 6. CODING
  if (codingAnalysis.isCoding) {
    const complexCoding =
      codingAnalysis.isHardCoding ||
      isExpertSignal ||
      isComplexSignal ||
      /\b(architect|system design|optimi[sz]e|concurrency|async|race condition|security|refactor|debug|scale|algorithm|data structure|complexity|production)\b/i.test(
        lastUserText
      );
    return {
      category: 'CODING',
      intelligenceLevel: complexCoding ? 'council_full' : 'single_provider',
      requiresCouncil: complexCoding && !isVoiceMode,
      requiresJudge: complexCoding && !isVoiceMode,
      requiresWebSearch: false,
      domainDirective:
        'Provide correct, production-safe code with clean formatting, handle edge cases, avoid deprecated or invented APIs, and explain key trade-offs concisely.',
      reason: complexCoding
        ? 'Complex Coding/Engineering task → Full AI Council with Judge'
        : 'Standard Coding question → Single configured provider',
    };
  }

  // 7. RESEARCH (web search / deep research / news / product / URL)
  if (
    webSearchMode === 'deep_research' ||
    webSearchMode === 'web' ||
    webSearchMode === 'news' ||
    webSearchMode === 'url_read' ||
    RESEARCH_RE.test(lastUserText)
  ) {
    const deepAnalyticalResearch =
      webSearchMode === 'deep_research' || (isExpertSignal && webSearchMode !== 'news');
    return {
      category: 'RESEARCH',
      intelligenceLevel: deepAnalyticalResearch ? 'council_full' : 'research',
      requiresCouncil: deepAnalyticalResearch && !isVoiceMode,
      requiresJudge: deepAnalyticalResearch && !isVoiceMode,
      requiresWebSearch: true,
      domainDirective:
        'Strictly distinguish verified facts from live search sources from your own analytical reasoning. Never fabricate citations, dates, statistics, or URLs.',
      reason: deepAnalyticalResearch
        ? 'Deep Research task → Web Search + Full AI Council with Judge'
        : 'Research/Live lookup → Web Search + primary provider',
    };
  }

  // 8. EXPERT — high-stakes multi-step reasoning or Thinking Mode
  if (isExpertSignal) {
    return {
      category: 'EXPERT',
      intelligenceLevel: 'council_full',
      requiresCouncil: !isVoiceMode,
      requiresJudge: !isVoiceMode,
      requiresWebSearch: false,
      domainDirective:
        'Provide rigorous, deeply reasoned expert analysis. Identify assumptions, edge cases, and uncertainty honestly.',
      reason: 'Expert-level analytical query → Full AI Council (2 Experts + Judge)',
    };
  }

  // 9. COMPLEX — multi-part comparisons, strategy, architecture, trade-offs
  if (isComplexSignal && wordCount >= 10) {
    return {
      category: 'COMPLEX',
      intelligenceLevel: 'council_experts',
      requiresCouncil: !isVoiceMode,
      requiresJudge: !isVoiceMode,
      requiresWebSearch: false,
      domainDirective:
        'Synthesize balanced, well-structured reasoning covering key trade-offs and practical recommendations without repetition.',
      reason: 'Complex multi-factor query → AI Council with independent experts & Judge',
    };
  }

  // 10. NORMAL — single configured provider (fast, clean, budget-efficient)
  return {
    category: 'NORMAL',
    intelligenceLevel: 'single_provider',
    requiresCouncil: false,
    requiresJudge: false,
    requiresWebSearch: false,
    domainDirective: 'Give a clear, accurate, well-structured answer in the user’s language.',
    reason: 'Normal query → Single configured provider',
  };
}
