import { repairLatexControlChars } from './pdfParser.ts';

const LATEX_MATH_CMD_REGEX =
  /\\(?:frac|dfrac|tfrac|cfrac|sqrt|sum|int|iint|iiint|oint|prod|lim|partial|nabla|pm|mp|times|div|cdot|leq|le|geq|ge|neq|ne|approx|equiv|sim|propto|alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|varphi|chi|psi|omega|Delta|Gamma|Theta|Lambda|Xi|Pi|Sigma|Phi|Psi|Omega|binom|vec|hat|bar|overline|underline|boxed|sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|log|ln|exp|left|right|begin|end|infty|rightarrow|Rightarrow|leftarrow|Leftarrow|leftrightarrow|Leftrightarrow|implies|iff|therefore|because|in|notin|subset|subseteq|cup|cap|forall|exists|mathbb|mathrm|mathbf|mathcal)\b/;

const BARE_ENV_NAMES =
  'aligned|align\\*?|cases|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|equation\\*?|gather\\*?|split|array';

/**
 * Cleans and normalizes raw LaTeX expressions inside math delimiters
 * so KaTeX renders them cleanly without syntax errors.
 */
export function normalizeMathExpression(rawExpr: string): string {
  let expr = repairLatexControlChars(rawExpr || '').trim();
  if (!expr) return '';

  // Convert environments unsupported directly inside $$...$$ in KaTeX
  expr = expr
    .replace(/\\begin\{align\*?\}/g, '\\begin{aligned}')
    .replace(/\\end\{align\*?\}/g, '\\end{aligned}')
    .replace(/\\begin\{eqnarray\*?\}/g, '\\begin{aligned}')
    .replace(/\\end\{eqnarray\*?\}/g, '\\end{aligned}')
    .replace(/\\begin\{equation\*?\}/g, '')
    .replace(/\\end\{equation\*?\}/g, '')
    .replace(/\\begin\{gather\*?\}/g, '\\begin{gathered}')
    .replace(/\\end\{gather\*?\}/g, '\\end{gathered}');

  // Normalize mhchem \ce{...} chemical formulas into standard KaTeX \mathrm{...}
  expr = expr.replace(/\\ce\{([^{}]+)\}/g, (_m, chem: string) => {
    const converted = chem
      .trim()
      .replace(/<=>/g, ' \\rightleftharpoons ')
      .replace(/<->/g, ' \\leftrightarrow ')
      .replace(/->/g, ' \\rightarrow ')
      .replace(/([A-Za-z)\]])(\d+)/g, '$1_{$2}');
    return `\\mathrm{${converted}}`;
  });

  // Normalize common Unicode math symbols mixed into LaTeX by LLMs
  expr = expr
    .replace(/\\degree\b/g, '^{\\circ}')
    .replace(/°/g, '^{\\circ}')
    .replace(/²/g, '^{2}')
    .replace(/³/g, '^{3}')
    .replace(/⁴/g, '^{4}')
    .replace(/±/g, '\\pm ')
    .replace(/×/g, '\\times ')
    .replace(/÷/g, '\\div ')
    .replace(/≤/g, '\\le ')
    .replace(/≥/g, '\\ge ')
    .replace(/≠/g, '\\neq ')
    .replace(/≈/g, '\\approx ')
    .replace(/∞/g, '\\infty ')
    .replace(/π/g, '\\pi ')
    .replace(/θ/g, '\\theta ')
    .replace(/Δ/g, '\\Delta ')
    .replace(/∑/g, '\\sum ')
    .replace(/∫/g, '\\int ')
    .replace(/⇒/g, '\\Rightarrow ')
    .replace(/→/g, '\\rightarrow ')
    .replace(/⇔/g, '\\Leftrightarrow ')
    .replace(/∴/g, '\\therefore ')
    .replace(/∵/g, '\\because ')
    .replace(/√\(([^()]+)\)/g, '\\sqrt{$1}')
    .replace(/√([0-9a-zA-Z]+)/g, '\\sqrt{$1}');

  // Fix common LLM brace omissions like \frac12 -> \frac{1}{2} or \sqrt2 -> \sqrt{2}
  expr = expr
    .replace(/\\(d|t)?frac\s*([0-9a-zA-Z])\s*([0-9a-zA-Z])(?![0-9a-zA-Z{])/g, '\\$1frac{$2}{$3}')
    .replace(/\\sqrt\s*([0-9a-zA-Z])(?![0-9a-zA-Z{[])/g, '\\sqrt{$1}');

  // Balance mildly unclosed curly braces (1-2 missing at end)
  let depth = 0;
  for (let i = 0; i < expr.length; i++) {
    if (expr[i] === '\\') {
      i++;
      continue;
    }
    if (expr[i] === '{') depth++;
    else if (expr[i] === '}' && depth > 0) depth--;
  }
  if (depth > 0 && depth <= 2) {
    expr += '}'.repeat(depth);
  }

  return expr.trim();
}

function isCurrencyDollarSpan(rawInner: string, charAfterClosing: string): boolean {
  const trimmed = rawInner.trim();
  if (!trimmed) return true;

  // Explicit LaTeX command or math syntax is definitely math
  if (/[\\^_{}=<>]/.test(trimmed)) return false;

  // Pure numeric value followed by text, e.g. "$500" or "$19.99"
  if (/^\d+(?:[.,]\d+)?$/.test(trimmed)) return true;

  // Currency range / sentence between two dollar amounts: "$5 and discount is $2"
  if (charAfterClosing && /\d/.test(charAfterClosing)) {
    return true;
  }

  // Multi-word prose without math operators caught between two currency $ signs
  if (
    /^\d+(?:[.,]\d+)?\s+[a-zA-Z]/.test(trimmed) ||
    (/[a-zA-Z]{3,}\s+[a-zA-Z]{2,}\s+[a-zA-Z]{3,}/.test(trimmed) && !/[+\-*/=<>]/.test(trimmed))
  ) {
    return true;
  }

  return false;
}

function formatDisplayBlock(expr: string): string {
  const normalized = normalizeMathExpression(expr);
  if (!normalized) return '';
  return `\n\n$$\n${normalized}\n$$\n\n`;
}

const EXPLICIT_CODE_LANGUAGES = new Set([
  'js',
  'javascript',
  'jsx',
  'ts',
  'typescript',
  'tsx',
  'py',
  'python',
  'java',
  'c',
  'cpp',
  'cxx',
  'cc',
  'h',
  'hpp',
  'cs',
  'csharp',
  'go',
  'golang',
  'rs',
  'rust',
  'rb',
  'ruby',
  'php',
  'swift',
  'kt',
  'kotlin',
  'dart',
  'scala',
  'r',
  'matlab',
  'lua',
  'perl',
  'groovy',
  'solidity',
  'sol',
  'asm',
  'verilog',
  'vhdl',
  'html',
  'htm',
  'xml',
  'svg',
  'css',
  'scss',
  'sass',
  'less',
  'sql',
  'mysql',
  'postgres',
  'postgresql',
  'sqlite',
  'graphql',
  'gql',
  'bash',
  'sh',
  'zsh',
  'shell',
  'powershell',
  'ps1',
  'bat',
  'cmd',
  'json',
  'jsonc',
  'yaml',
  'yml',
  'toml',
  'ini',
  'env',
  'dockerfile',
  'docker',
  'makefile',
  'cmake',
  'gradle',
  'nginx',
  'apache',
  'diff',
  'patch',
  'regex',
  'http',
  'curl',
  'mermaid',
  'csv',
]);

const EXPLICIT_TEXT_BLOCK_REQUEST_RE =
  /\b(text\s*box|txt\s*(?:me|mein|box|format|block)|text\s*(?:block|format)\s*(?:me|mein)\s*(?:likho|do|de)|code\s*block|copy\s*(?:karne|option|button|box|able|template|text|kar\s*sak)|copyable|raw\s*(?:text|markdown|latex)|as\s*(?:a\s*)?(?:code|text)\s*block|in\s*(?:a\s*)?(?:code|text)\s*box|markdown\s*source|latex\s*code|ascii\s*(?:art|diagram)|terminal\s*output|write\s*(?:a\s*)?(?:code|program|script)|template\s*(?:to\s*copy|for\s*copy))\b|कॉपी\s*(?:करने|ऑप्शन|बॉक्स)|टेक्स्ट\s*बॉक्स|कोड\s*ब्लॉक/i;

/**
 * Returns true ONLY when the user explicitly asked for a copyable plain-text box / code block.
 * Normal educational, math, and conversational answers must NEVER render `text [Copy]` boxes.
 */
export function shouldAllowPlainTextCodeBlock(userPrompt: string | undefined | null): boolean {
  const q = String(userPrompt || '').trim();
  if (!q) return false;
  return EXPLICIT_TEXT_BLOCK_REQUEST_RE.test(q);
}

/**
 * Normalizes LLM Markdown output so `remark-math` + `rehype-katex` render every
 * math solution cleanly:
 * - Converts `\[ ... \]` -> `$$\n...\n$$`
 * - Converts `\( ... \)` -> `$...$`
 * - Wraps bare `\begin{aligned}...\end{aligned}`, `\begin{cases}...`, matrices, etc. in `$$...$$`
 * - Trims internal spaces inside `$ ... $` so remark-math always recognizes inline math
 * - Ensures `$$...$$` blocks sit on clean separated lines (works inside numbered steps too)
 * - Wraps standalone bare LaTeX equation lines (e.g. `x = \frac{-b \pm \sqrt{b^2-4ac}}{2a}`)
 * - Unwraps accidental plain `text` / bare fenced code blocks unless explicitly requested
 * - Prevents CommonMark 4-space indented lines after display formulas from turning into `text [Copy]` code blocks
 * - Preserves real programming language fenced code blocks, inline code, and currency dollar amounts (`$5 to $10`)
 */
export function normalizeMathMarkdown(
  rawMarkdown: string,
  isStreaming = false,
  options: { allowPlainTextCodeBlocks?: boolean } = {}
): string {
  if (!rawMarkdown) return '';
  const allowPlainTextCodeBlocks = Boolean(options.allowPlainTextCodeBlocks);

  let text = repairLatexControlChars(rawMarkdown).replace(/\r\n/g, '\n');

  // 1. Protect genuine programming/markup fenced code blocks (```lang...```) and inline code (`...`).
  //    Unwrap accidental plain `text` / unlabeled fences into clean Markdown prose unless explicitly requested.
  const protectedTokens: string[] = [];
  const stash = (value: string): string => {
    const idx = protectedTokens.length;
    protectedTokens.push(value);
    return `@@NOVA_CODE_${idx}@@`;
  };

  text = text.replace(/```([a-zA-Z0-9_+-]*)[ \t]*\n([\s\S]*?)(?:\n```[ \t]*(?=\n|$)|```|$)/g, (full, rawLang: string, body: string) => {
    const lang = String(rawLang || '').trim().toLowerCase();
    const isExplicitCodeLang = lang.length > 0 && EXPLICIT_CODE_LANGUAGES.has(lang);

    if (isExplicitCodeLang) {
      return stash(full);
    }

    // If an LLM put math inside ```math or ```latex without user asking for raw LaTeX source, render as KaTeX!
    if ((lang === 'math' || lang === 'latex' || lang === 'tex') && !allowPlainTextCodeBlocks) {
      return formatDisplayBlock(body);
    }

    // Plain ```text / ```txt / bare ``` block: unwrap unless user explicitly requested a text/copy box
    if (!allowPlainTextCodeBlocks) {
      const cleanedBody = body.replace(/^\n+|\n+$/g, '');
      return cleanedBody ? `\n${cleanedBody}\n` : '';
    }

    return stash(full);
  });

  text = text.replace(/`[^`\n]+`/g, (inlineCode) => stash(inlineCode));

  // Protect escaped literal dollar signs (\$5)
  text = text.replace(/\\\$/g, '@@NOVA_ESCAPED_DOLLAR@@');

  // 2. Convert \[ ... \] display math delimiters (multi-line or single-line) -> $$ ... $$
  text = text.replace(/\\\[([\s\S]+?)\\\]/g, (_m, inner: string) => formatDisplayBlock(inner));

  // 3. Convert \( ... \) inline math delimiters -> $...$
  text = text.replace(/\\\(([\s\S]+?)\\\)/g, (_m, inner: string) => {
    const normalized = normalizeMathExpression(inner);
    if (!normalized) return '';
    // If multi-line inside \(...\), upgrade to display block so KaTeX renders cleanly
    if (normalized.includes('\n')) {
      return formatDisplayBlock(normalized);
    }
    return `$${normalized}$`;
  });

  // 4. Stash already-valid $$ ... $$ blocks (normalizing inner LaTeX & line separation)
  const displayBlocks: string[] = [];
  const stashDisplay = (expr: string): string => {
    const idx = displayBlocks.length;
    displayBlocks.push(formatDisplayBlock(expr));
    return `@@NOVA_DISPLAY_${idx}@@`;
  };

  text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_m, inner: string) => stashDisplay(inner));

  // During active streaming, avoid letting an incomplete trailing $$ corrupt rendering
  if (isStreaming) {
    const danglingIdx = text.lastIndexOf('$$');
    if (danglingIdx !== -1) {
      text = text.slice(0, danglingIdx) + text.slice(danglingIdx + 2);
    }
  }

  // 5. Wrap bare top-level LaTeX math environments (\begin{aligned}...\end{aligned}, etc.)
  const bareEnvRegex = new RegExp(
    `\\\\begin\\{(${BARE_ENV_NAMES})\\}([\\s\\S]*?)\\\\end\\{\\1\\}`,
    'g'
  );
  text = text.replace(bareEnvRegex, (fullMatch: string) => stashDisplay(fullMatch));

  // 6. Normalize inline $ ... $ spans (trim internal boundary spaces & guard currency)
  text = text.replace(/(?<!\$)\$([^$\n]+?)\$(?!\$)/g, (full, inner: string, offset: number, whole: string) => {
    const charAfter = whole[offset + full.length] || '';
    if (isCurrencyDollarSpan(inner, charAfter)) {
      return full.replace(/\$/g, '@@NOVA_ESCAPED_DOLLAR@@');
    }
    const normalized = normalizeMathExpression(inner);
    if (!normalized) return full;
    return `$${normalized}$`;
  });

  // 7. Prevent CommonMark 4-space indented code blocks on non-code prose/bullets/math
  //    (fixes nested bullets like "    - For Hydrogen ($Z=1$)" right after $$...$$ turning into `text [Copy]` boxes)
  //    AND wrap standalone lines containing bare unwrapped LaTeX commands.
  const lines = text.split('\n');
  const fixedLines = lines.map((rawLine) => {
    // Expand leading tabs to spaces outside fenced code blocks
    let line = rawLine.replace(/^\t+/, (tabs) => '  '.repeat(tabs.length));

    // Clamp 4+ leading spaces outside fenced code blocks so CommonMark NEVER parses them as <pre><code>
    if (/^ {4,}/.test(line) && !line.trim().startsWith('@@NOVA_CODE_')) {
      const indentedListMatch = line.match(/^ {4,}((?:[-*+]|\d+\.)\s+.*)$/);
      if (indentedListMatch) {
        line = `  ${indentedListMatch[1]}`;
      } else {
        line = line.replace(/^ {4,}/, '');
      }
    }

    const trimmed = line.trim();
    if (
      !trimmed ||
      trimmed.includes('$') ||
      trimmed.includes('@@NOVA_DISPLAY_') ||
      trimmed.includes('@@NOVA_CODE_') ||
      !LATEX_MATH_CMD_REGEX.test(trimmed)
    ) {
      return line;
    }

    // Case A: "Formula: x = \frac{-b \pm \sqrt{b^2-4ac}}{2a}" -> keep prefix prose, wrap RHS
    const colonMatch = line.match(/^(\s*(?:[-*+]|\d+\.)?\s*[^:\\]{2,55}:\s+)(.+)$/);
    if (colonMatch) {
      const prefix = colonMatch[1];
      const rhs = colonMatch[2].trim();
      if (LATEX_MATH_CMD_REGEX.test(rhs) && !rhs.includes('$')) {
        const normalized = normalizeMathExpression(rhs);
        return `${prefix}$${normalized}$`;
      }
    }

    // Case B: Pure equation line without prose sentences
    const withoutCmds = trimmed.replace(/\\[a-zA-Z]+/g, '');
    const looksLikeProseSentence = /[a-zA-Z]{4,}\s+[a-zA-Z]{3,}\s+[a-zA-Z]{4,}/.test(withoutCmds);
    if (!looksLikeProseSentence) {
      // Preserve optional list prefix like "- " or "1. "
      const listPrefixMatch = line.match(/^(\s*(?:[-*+]|\d+\.)\s+)(.+)$/);
      if (listPrefixMatch) {
        return `${listPrefixMatch[1]}$${normalizeMathExpression(listPrefixMatch[2])}$`;
      }
      return stashDisplay(trimmed);
    }

    return line;
  });
  text = fixedLines.join('\n');

  // 8. Restore display blocks, escaped dollars, and protected code blocks
  text = text.replace(/@@NOVA_DISPLAY_(\d+)@@/g, (_m, idx) => displayBlocks[Number(idx)] || '');
  text = text.replace(/@@NOVA_ESCAPED_DOLLAR@@/g, '\\$');
  text = text.replace(/@@NOVA_CODE_(\d+)@@/g, (_m, idx) => protectedTokens[Number(idx)] || '');

  // Collapse excessive blank lines while keeping display math cleanly separated
  text = text.replace(/\n{3,}/g, '\n\n');

  return text;
}

export const KATEX_REHYPE_OPTIONS = {
  strict: false,
  throwOnError: false,
  macros: {
    '\\degree': '^{\\circ}',
    '\\R': '\\mathbb{R}',
    '\\N': '\\mathbb{N}',
    '\\Z': '\\mathbb{Z}',
    '\\Q': '\\mathbb{Q}',
    '\\C': '\\mathbb{C}',
  },
} as const;
