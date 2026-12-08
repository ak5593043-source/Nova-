export type MathTopic =
  | 'calculus'
  | 'algebra'
  | 'trigonometry'
  | 'geometry'
  | 'linear-algebra'
  | 'probability'
  | 'arithmetic'
  | 'physics-chem'
  | 'general'
  | 'none';

export interface MathTaskAnalysis {
  isMath: boolean;
  isComplexMath: boolean;
  topic: MathTopic;
  recommendedTemperature: number;
}

const CALCULUS_REGEX =
  /\b(calculus|derivative|differentiate|differentiation|integral|integrate|integration|antiderivative|limit|limits|dy\/dx|d\/dx|partial\s+derivative|differential\s+equation|ode|pde|laplace|fourier|taylor\s+series|maclaurin|maxima|minima|avkalan|samakalan)\b|अवकलन|समाकलन|सीमा/i;

const ALGEBRA_REGEX =
  /\b(algebra|quadratic|polynomial|equation|inequality|factorize|factorise|simplify|expand|roots?|discriminant|logarithm|log\s*\(|exponent|binomial|progression|arithmetic\s+progression|geometric\s+progression|sequence|series|simultaneous|system\s+of\s+equations|samikaran|gunankhand|dvighat|bahupad|x\s*ka\s*maan|find\s+x|solve\s+for)\b|समीकरण|द्विघात|गुणनखंड|बहुपद|बीजगणित/i;

const TRIG_REGEX =
  /\b(trigonometry|trigonometric|sin|cos|tan|cot|sec|csc|cosec|arcsin|arccos|arctan|radian|identit(?:y|ies)|height\s+and\s+distance|trikonmiti)\b|त्रिकोणमिति/i;

const GEOMETRY_REGEX =
  /\b(geometry|triangle|circle|parabola|ellipse|hyperbola|conic|straight\s+line|slope|coordinate|mensuration|area\s+of|volume\s+of|surface\s+area|perimeter|circumference|pythagoras|theorem|congruent|similar\s+triangles|kshetrafal|aayatan|parimap)\b|ज्यामिति|त्रिभुज|वृत्त|क्षेत्रफल|आयतन|परिमाप/i;

const LINEAR_ALGEBRA_REGEX =
  /\b(matrix|matrices|determinant|eigenvalue|eigenvector|transpose|inverse\s+matrix|vector|dot\s+product|cross\s+product|rank\s+of\s+matrix|cramer|aavyuh|sarnik)\b|आव्यूह|सारणिक|सदिश/i;

const PROBABILITY_REGEX =
  /\b(probability|permutation|combination|bayes|conditional\s+probability|binomial\s+distribution|normal\s+distribution|mean|median|mode|variance|standard\s+deviation|prayikta|sankhyiki)\b|प्रायिकता|सांख्यिकी|क्रमचय|संचय/i;

const ARITHMETIC_REGEX =
  /\b(percentage|profit\s+and\s+loss|simple\s+interest|compound\s+interest|ratio|proportion|lcm|hcf|gcd|fraction|decimal|square\s+root|cube\s+root|time\s+and\s+work|speed\s+distance\s+time|average|pratishat|byaj|anupat|bhinn|vargmul|ghanmul|math|maths|mathematics|ganit|calculate|compute|evaluate|solve|prove\s+that|show\s+that|hal\s+karo|hal\s+kijiye|sawal)\b|\d+\s*%|गणित|प्रतिशत|ब्याज|अनुपात|भिन्न|वर्गमूल|घनमूल|हल\s*कर|सिद्ध\s*कर/i;

const PHYSICS_CHEM_NUMERICAL_REGEX =
  /\b(velocity|acceleration|momentum|force|newton|kinetic\s+energy|potential\s+energy|ohm|resistance|voltage|current|capacitor|wavelength|frequency|molarity|molality|mole\s+fraction|ph\s+of|stoichiometry|numerical)\b/i;

// Symbolic algebraic equations/polynomials e.g. "2x^2 - 5x + 3 = 0", "3x + 7 = 22"
const ALGEBRA_EXPR_REGEX =
  /(?:\b\d*[a-z]\s*\^\s*\d|\b\d+[a-z]\s*[+\-*/=]|[a-z]\s*[+\-]\s*\d+\s*=)/i;

// General numeric/LaTeX math expression pattern e.g. "3/4 + 5/6", "√144", "\frac{1}{2}"
const MATH_EXPRESSION_REGEX =
  /(?:[a-z]\s*\^\s*\d|\d+\s*[a-z]\s*[+\-*/=]|[+\-*/]\s*\d+\s*=|\d+\s*\/\s*\d+\s*[+\-*/=]|√\s*\d|\\frac|\\sqrt|\\int|\\sum|\b\d+\s*[+\-×÷*/^]\s*\d+\b)/i;

/**
 * Detects mathematics and numerical STEM problem-solving prompts in English, Hindi, or Hinglish
 * so NOVA automatically switches to low-temperature precision, strong reasoning models,
 * and a strict step-by-step verified LaTeX solution protocol.
 */
export function analyzeMathTask(
  messages: Array<{ role?: string; content?: string }>
): MathTaskAnalysis {
  const userMessages = messages.filter((m) => m.role === 'user' && typeof m.content === 'string');
  const lastUserText = (userMessages[userMessages.length - 1]?.content || '').trim();
  if (!lastUserText) {
    return { isMath: false, isComplexMath: false, topic: 'none', recommendedTemperature: 0.7 };
  }

  let topic: MathTopic = 'none';
  if (CALCULUS_REGEX.test(lastUserText)) topic = 'calculus';
  else if (LINEAR_ALGEBRA_REGEX.test(lastUserText)) topic = 'linear-algebra';
  else if (TRIG_REGEX.test(lastUserText)) topic = 'trigonometry';
  else if (PROBABILITY_REGEX.test(lastUserText)) topic = 'probability';
  else if (GEOMETRY_REGEX.test(lastUserText)) topic = 'geometry';
  else if (ALGEBRA_REGEX.test(lastUserText) || ALGEBRA_EXPR_REGEX.test(lastUserText)) topic = 'algebra';
  else if (PHYSICS_CHEM_NUMERICAL_REGEX.test(lastUserText) && /\d/.test(lastUserText)) topic = 'physics-chem';
  else if (ARITHMETIC_REGEX.test(lastUserText)) topic = 'arithmetic';
  else if (MATH_EXPRESSION_REGEX.test(lastUserText)) topic = 'general';

  if (topic === 'none') {
    return { isMath: false, isComplexMath: false, topic: 'none', recommendedTemperature: 0.7 };
  }

  const isComplexMath =
    topic === 'calculus' ||
    topic === 'linear-algebra' ||
    topic === 'trigonometry' ||
    topic === 'probability' ||
    /\b(prove|proof|derive|derivation|jee|iit|olympiad|theorem|system\s+of)\b|सिद्ध/i.test(lastUserText) ||
    lastUserText.length >= 120;

  return {
    isMath: true,
    isComplexMath,
    topic,
    recommendedTemperature: isComplexMath ? 0.1 : 0.15,
  };
}

/**
 * Selects a strong reasoning model for math solutions — never lets math run on weak 8B models.
 */
export function selectMathPreferredModel(
  requestedModel: string | undefined,
  analysis: MathTaskAnalysis
): string {
  const clean = (requestedModel || '').trim();
  if (clean === 'gemini-4-hydrogen') {
    return 'gemini-4-hydrogen';
  }
  const isDeprecatedWeak =
    !clean ||
    clean === 'llama-3.1-8b-instant' ||
    clean === 'llama3-8b-8192' ||
    clean === 'llama-3.3-70b-versatile';
  if (!analysis.isMath) {
    return isDeprecatedWeak ? 'openai/gpt-oss-20b' : clean;
  }
  if (isDeprecatedWeak) {
    return analysis.isComplexMath ? 'openai/gpt-oss-120b' : 'openai/gpt-oss-20b';
  }
  return clean;
}

/**
 * Builds a strict textbook-grade step-by-step math solving & LaTeX formatting mandate.
 */
export function buildMathSolutionMandate(analysis: MathTaskAnalysis): string {
  if (!analysis.isMath) return '';

  return `
STRICT MATHEMATICS ACCURACY & STEP-BY-STEP SOLUTION PROTOCOL (CRITICAL):
- Detected math domain: ${analysis.topic.toUpperCase()}.
- ACCURACY FIRST (ZERO ARITHMETIC OR SIGN ERRORS):
  1. Carefully read EVERY number, minus sign, power, fraction, parenthesis, and unit in the user's question before starting.
  2. Never skip algebraic steps or perform multiple mental jumps in a single line. Write one clear transformation per step.
  3. Double-check EVERY multiplication, division, LCM/fraction addition, factorization, derivative/integral rule, and sign change.
  4. VERIFY YOUR FINAL ANSWER by substituting it back into the original equation (or checking dimensions/sanity bounds) before writing the final boxed result. If your check does not match, fix the mistake BEFORE presenting the final answer.
- CLEAN TEXTBOOK STRUCTURE (Match user's language: Hindi, Hinglish, or English):
  - **Given / दिया गया है**: State the problem data clearly.
  - **Formula / सूत्र** (when applicable): Show the exact formula in a centered display block.
  - **Step-by-Step Solution / चरण-दर-चरण हल**: Number each step cleanly (**Step 1**, **Step 2**, ...). Put every key equation on its own clean display block:
    $$
    ...
    $$
  - **Verification / जाँच** (for equations/word problems): Briefly confirm the solution satisfies the original condition.
  - **Final Answer / अंतिम उत्तर**: Present the verified result clearly in a boxed display equation:
    $$
    \\boxed{...}
    $$
- STRICT KATEX FORMATTING RULES (NEVER BREAK RENDERING):
  - ALWAYS use \`$...$\` (with NO spaces right inside \`$\`, e.g. \`$x = 5$\`) for inline math and \`$$\` on its own separate blank lines for block equations.
  - NEVER use \`\\( ... \\)\` or \`\\[ ... \\]\`.
  - NEVER leave bare LaTeX commands like \`\\frac{1}{2}\`, \`\\sqrt{x}\`, \`\\theta\` outside \`$\` or \`$$\`.
  - Keep Hindi/Hinglish/English explanation words OUTSIDE \`$...$\` (do NOT put long sentences inside \`\\text{...}\`).
  - Always use complete braces: \`\\frac{numerator}{denominator}\`, \`\\sqrt{expression}\`, \`x^{2}\`.
  - For multi-line aligned derivations, use \`\\begin{aligned} ... \\end{aligned}\` inside \`$$ ... $$\` with \`&=\` alignment and \`\\\\\` line breaks.`;
}
