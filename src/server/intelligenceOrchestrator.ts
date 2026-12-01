/**
 * Pure deterministic, zero-extra-API-call Intelligence Orchestrator.
 * Automatically activates and combines NOVA's always-available capabilities
 * (Study Intelligence, Data Analysis, File Intelligence, Deep Research,
 * Advanced Thinking) based on natural user intent without any ON/OFF switches.
 */

export interface CapabilityProfile {
  isStudy: boolean;
  studySubject: string | null;
  wantsQuizOrPractice: boolean;
  isDataAnalysis: boolean;
  hasAttachedFile: boolean;
  hasSpreadsheetFile: boolean;
  isDeepResearch: boolean;
  needsAdvancedThinking: boolean;
}

const STUDY_SUBJECT_PATTERNS: Array<{ subject: string; re: RegExp }> = [
  {
    subject: 'Physics',
    re: /\b(physics|newton'?s?\s*law|kinematics|thermodynamics|electromagnetism|optics|quantum|relativity|ohm'?s?\s*law|kirchhoff|gravitation|electrostatics|magnetism|wave\s*optics|nuclear\s*physics|projectile\s*motion|work\s*energy|bernoul+i|gauss'?s?\s*law|faraday|bhautiki)\b|भौतिकी|भौतिक\s*विज्ञान/i,
  },
  {
    subject: 'Chemistry',
    re: /\b(chemistry|organic\s*chemistry|inorganic|stoichiometry|periodic\s*table|chemical\s*(?:bond|bonding|equation|reaction)|molarity|molality|electrochemistry|equilibrium|hydrocarbon|iupac|isomerism|acid\s*base|redox|hybridization|rasayan)\b|रसायन\s*विज्ञान/i,
  },
  {
    subject: 'Biology',
    re: /\b(biology|photosynthesis|mitosis|meiosis|dna\s*replication|genetics|cell\s*structure|human\s*(?:heart|brain|digestive|nervous|respiratory)|ecology|evolution|enzymes?|hormones?|jeev\s*vigyan)\b|जीव\s*विज्ञान/i,
  },
  {
    subject: 'English & Grammar',
    re: /\b(english\s*grammar|tenses?|active\s*(?:and|to)\s*passive|direct\s*(?:and|to)\s*indirect|parts?\s*of\s*speech|figure\s*of\s*speech|essay\s*writing|letter\s*writing|comprehension|vocabulary|idioms?|synonyms?|antonyms?|spoken\s*english)\b/i,
  },
  {
    subject: 'Academic Study',
    re: /\b(ncert|cbse|icse|jee\s*(?:main|advanced)?|neet|upsc|ssc|gate\s*exam|board\s*exam|class\s*(?:6|7|8|9|10|11|12)|chapter\s*summary|revision\s*notes|important\s*questions|practice\s*questions|mcq|mcqs|quiz\s*me|mock\s*test|formula\s*sheet|derivation|explain\s*(?:like|from\s*basics|for\s*beginners)|exam\s*prep|padhai|syllabus)\b|अध्याय|नोट्स|प्रश्न|परीक्षा|तैयारी/i,
  },
];

const QUIZ_PRACTICE_RE =
  /\b(mcq|mcqs|quiz|practice\s*questions?|mock\s*test|sample\s*questions?|test\s*me|exercise|worksheet|revision\s*notes|chapter\s*summary|flashcards?)\b|क्विज़|अभ्यास\s*प्रश्न/i;

const DATA_ANALYSIS_RE =
  /\b(analyze\s*(?:this|the)?\s*(?:data|dataset|csv|excel|sheet|spreadsheet|table|numbers)|data\s*analysis|statistical\s*analysis|calculate\s*(?:average|mean|median|mode|percentage|growth|trend|variance|correlation)|trend\s*analysis|pivot|summary\s*report|excel\s*file|csv\s*file|spreadsheet)\b|डेटा\s*विश्लेषण/i;

const DEEP_RESEARCH_RE =
  /\b(deep\s*research|in[- ]depth\s*(?:research|analysis|report|guide|study)|comprehensive\s*(?:research|report|analysis|comparison|overview)|detailed\s*(?:research|report|market\s*analysis)|research\s+(?:about|on|into)\b|compare\s+.+\s+vs\.?\s+.+\s+(?:in\s+detail|thoroughly|deeply)|fact[- ]check|pros\s+and\s+cons\s+in\s+detail|full\s+research)\b|गहराई\s*से\s*रिसर्च|विस्तार\s*से\s*रिसर्च|डिटेल\s*रिपोर्ट/i;

const ADVANCED_THINKING_RE =
  /\b(step[- ]by[- ]step|prove\s+that|derive|derivation|contradiction|logical\s*fallacy|riddle|puzzle|brain\s*teaser|verify\s*(?:this|my|the)\s*(?:proof|solution|calculation|logic)|find\s*the\s*mistake|why\s+did\s+i\s+get\s+this\s+wrong|complex\s*problem|architecture\s*trade-?offs?)\b|सिद्ध\s*कीजिए|व्युत्पत्ति|गलती\s*बताओ/i;

export function analyzeCapabilities(
  messages: Array<{ role?: string; content?: string }>,
  options: { isMath?: boolean; isCoding?: boolean } = {}
): CapabilityProfile {
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
  const recentCombined = messages
    .slice(-4)
    .map((m) => String(m?.content || ''))
    .join('\n');

  let studySubject: string | null = null;
  for (const item of STUDY_SUBJECT_PATTERNS) {
    if (item.re.test(lastUserMsg)) {
      studySubject = item.subject;
      break;
    }
  }

  const wantsQuizOrPractice = QUIZ_PRACTICE_RE.test(lastUserMsg);
  const isStudy = Boolean(studySubject || wantsQuizOrPractice || options.isMath);

  const hasAttachedFile = /\[ATTACHED FILE:/i.test(recentCombined);
  const hasSpreadsheetFile =
    /\[Spreadsheet Analysis for /i.test(recentCombined) ||
    /\[ATTACHED FILE:[^\]\n]*(?:spreadsheet|\.csv|\.xlsx?|\.ods)/i.test(recentCombined);

  const isDataAnalysis = hasSpreadsheetFile || DATA_ANALYSIS_RE.test(lastUserMsg);
  const isDeepResearch = DEEP_RESEARCH_RE.test(lastUserMsg);
  const needsAdvancedThinking =
    Boolean(options.isMath) ||
    isDeepResearch ||
    ADVANCED_THINKING_RE.test(lastUserMsg) ||
    (isStudy && /\b(jee|neet|derive|derivation|prove|numerical|explain\s+why|mechanism)\b/i.test(lastUserMsg));

  return {
    isStudy,
    studySubject: studySubject || (options.isMath ? 'Mathematics' : null),
    wantsQuizOrPractice,
    isDataAnalysis,
    hasAttachedFile,
    hasSpreadsheetFile,
    isDeepResearch,
    needsAdvancedThinking,
  };
}

/**
 * Builds concise, focused prompt protocols ONLY for capabilities genuinely active on this turn.
 */
export function buildCapabilityDirectives(profile: CapabilityProfile): string {
  const blocks: string[] = [];

  if (profile.isStudy && profile.studySubject) {
    blocks.push(`STUDY INTELLIGENCE ACTIVE (${profile.studySubject}):
- Teach with crystal clarity from intuitive basics to exam-ready precision.
- Keep the explanation cohesive and easy to follow: open with the core intuition in 1–2 sentences, present the formula/rule cleanly in KaTeX if mathematical, walk through the solution or concept step by step, and give one relatable real-world example. Do not force unnecessary empty subheadings on short questions.
${profile.wantsQuizOrPractice ? '- For MCQs/Quizzes/Practice: give clear numbered questions with options (A–D) and a concise Answer Key + short explanation at the end.' : ''}`);
  }

  if (profile.hasAttachedFile) {
    blocks.push(`FILE INTELLIGENCE ACTIVE:
- Base your answer strictly on the genuinely extracted file contents provided inside [ATTACHED FILE: ...] blocks.
- Never pretend to have read pages, slides, or sheets that were not extracted. If extraction was partial or truncated, mention that honestly.
- Support summarization, Q&A, table extraction, translation, and structured revision notes cleanly.`);
  }

  if (profile.isDataAnalysis) {
    blocks.push(`DATA ANALYSIS INTELLIGENCE ACTIVE:
- Use the pre-computed column statistics (Count, Sum, Mean, Median, Min, Max, Missing) when present in the spreadsheet data — never guess arithmetic.
- Highlight key trends, percentages, outliers, top/bottom performers, and actionable takeaways in crisp Markdown tables + concise takeaways.`);
  }

  if (profile.isDeepResearch) {
    blocks.push(`DEEP RESEARCH MODE ACTIVE:
- Deliver a cohesive, ChatGPT-grade research brief with clear editorial hierarchy:
  1. **Executive Summary** (2–3 crisp sentences up front)
  2. **Key Findings** (2–4 logically grouped sections with inline source citations [1], [2])
  3. **Comparison / Trade-offs** (compact table only if genuinely comparing options)
  4. **Bottom Line** (practical takeaway + any caveats or conflicting claims)
- Ground factual claims strictly in verified live sources when provided; never fabricate citations.`);
  }

  return blocks.join('\n\n');
}
