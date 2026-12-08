import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import katex from 'katex';
import PDFDocument from 'pdfkit';
import {
  extractTopLevelFraction,
  formatInlineMathInText,
  formatMathExpression,
} from './mathPdfFormatter.ts';
import { repairLatexControlChars } from '../utils/pdfParser.ts';
import { normalizeMathMarkdown } from '../utils/mathMarkdown.ts';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface PdfGenerationInput {
  title?: string;
  filename?: string;
  content: string;
  author?: string;
}

const FONT_PATHS = {
  sansRegular: '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  sansBold: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  notoRegular: '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf',
  notoBold: '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf',
  devaRegular: '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf',
  devaBold: '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf',
  mathRegular: '/usr/share/fonts/truetype/noto/NotoSansMath-Regular.ttf',
  monoRegular: '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf',
};

function findChromiumPdfBinary(): string | null {
  const candidates = [
    process.env.CHROMIUM_PATH,
    '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean) as string[];

  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }

  // Dynamic lookup inside /ms-playwright if version folder shifts
  try {
    if (fs.existsSync('/ms-playwright')) {
      for (const dir of fs.readdirSync('/ms-playwright')) {
        const shell = path.join('/ms-playwright', dir, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
        if (fs.existsSync(shell)) return shell;
        const chrome = path.join('/ms-playwright', dir, 'chrome-linux', 'chrome');
        if (fs.existsSync(chrome)) return chrome;
      }
    }
  } catch {
    // ignore scan errors
  }

  return null;
}

export function sanitizePdfFilename(rawName?: string, fallbackTitle?: string): string {
  const base = (rawName || fallbackTitle || 'nova-document')
    .replace(/\.pdf$/i, '')
    .replace(/[^a-zA-Z0-9_\-\s]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .toLowerCase();

  const safe = base.length > 0 ? base.slice(0, 64) : 'nova-document';
  return `${safe}.pdf`;
}

export function containsDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const LATEX_COMMAND_HINT_REGEX =
  /\\(?:frac|dfrac|tfrac|sqrt|sum|int|oint|prod|lim|partial|nabla|pm|mp|times|div|cdot|leq|le|geq|ge|neq|ne|approx|equiv|alpha|beta|gamma|delta|epsilon|theta|lambda|mu|nu|pi|rho|sigma|tau|phi|psi|omega|Delta|Gamma|Theta|Lambda|Sigma|Omega|binom|vec|hat|bar|overline|underline)\b/;

function normalizeLatexForKatex(rawLatex: string): string {
  let expr = repairLatexControlChars(rawLatex || '').trim();
  if (!expr) return '';

  // Convert environments unsupported directly inside KaTeX display mode
  expr = expr
    .replace(/\\begin\{align\*?\}/g, '\\begin{aligned}')
    .replace(/\\end\{align\*?\}/g, '\\end{aligned}')
    .replace(/\\begin\{eqnarray\*?\}/g, '\\begin{aligned}')
    .replace(/\\end\{eqnarray\*?\}/g, '\\end{aligned}')
    .replace(/\\begin\{equation\*?\}/g, '')
    .replace(/\\end\{equation\*?\}/g, '')
    .replace(/\\begin\{gather\*?\}/g, '\\begin{gathered}')
    .replace(/\\end\{gather\*?\}/g, '\\end{gathered}');

  // Normalize chemical equations \ce{...} and common LaTeX macros unsupported out-of-the-box in plain KaTeX
  expr = expr
    .replace(/\\ce\{([^{}]+)\}/g, (_m, chem: string) => {
      const formattedChem = chem
        .replace(/<=>|<->/g, ' \\rightleftharpoons ')
        .replace(/->/g, ' \\rightarrow ')
        .replace(/([A-Za-z)\]])(\d+)/g, '$1_{$2}');
      return `\\mathrm{${formattedChem}}`;
    })
    .replace(/\\cancel\{([^{}]+)\}/g, '\\not{$1}')
    .replace(/\\degree\b/g, '^{\\circ}')
    .replace(/\\implies\b/g, '\\Rightarrow ')
    .replace(/\\iff\b/g, '\\Leftrightarrow ')
    .replace(/²/g, '^{2}')
    .replace(/³/g, '^{3}')
    .replace(/⁴/g, '^{4}')
    .replace(/°/g, '^{\\circ}')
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
    .replace(/√([0-9a-zA-Z]+)/g, '\\sqrt{$1}')
    .replace(/\\(d|t)?frac\s*([0-9a-zA-Z])\s*([0-9a-zA-Z])(?![0-9a-zA-Z{])/g, '\\$1frac{$2}{$3}')
    .replace(/\\sqrt\s*([0-9a-zA-Z])(?![0-9a-zA-Z{[])/g, '\\sqrt{$1}')
    // Escape bare % signs so KaTeX does not treat the remainder of the formula as a LaTeX comment
    .replace(/(^|[^\\])%/g, '$1\\%');

  // Balance mildly missing trailing closing braces (common in generated LaTeX)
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

type SemanticTone = 'formula' | 'important' | 'concept' | 'example' | 'warning' | 'neutral';

function classifyTopicTone(rawText: string): SemanticTone {
  const s = (rawText || '').trim();
  if (!s) return 'neutral';
  if (/^(?:formula|formulas|equation|equations|derivation|theorem|law|laws|identity|identities|relation|unit|si\s*unit|सूत्र|समीकरण|प्रमेय|नियम)\b/i.test(s) || /\b(?:formula|equation|theorem|derivation|सूत्र|समीकरण)\b/i.test(s)) {
    return 'formula';
  }
  if (/^(?:warning|caution|mistake|common\s*mistake|exception|exceptions|disadvantage|cons|limitation|सावधानी|गलती|अपवाद|नुकसान)\b/i.test(s)) {
    return 'warning';
  }
  if (/^(?:important|imp|vvi|very\s*important|exam\s*tip|exam\s*point|must\s*remember|remember|note|key\s*takeaway|summary|takeaway|highlight|महत्वपूर्ण|खास\s*बात|ध्यान\s*दें|याद\s*रखें|जरूरी)\b/i.test(s) || /\b(?:important|exam\s*tip|vvi|महत्वपूर्ण|खास\s*बात)\b/i.test(s)) {
    return 'important';
  }
  if (/^(?:example|examples|solved\s*example|solution|answer|tip|tips|trick|shortcut|advantage|pros|benefit|application|applications|real[- ]world|उदाहरण|हल|उत्तर|फायदा|ट्रिक|उपयोग)\b/i.test(s) || /\b(?:example|solution|trick|application|उदाहरण)\b/i.test(s)) {
    return 'example';
  }
  if (/^(?:definition|meaning|concept|key\s*point|key\s*points|overview|introduction|topic|principle|types|classification|working|mechanism|steps|परिभाषा|मुख्य\s*बिंदु|अर्थ|सिद्धांत|प्रकार|परिचय)\b/i.test(s)) {
    return 'concept';
  }
  return 'neutral';
}

function isLikelyInlineMath(rawExpr: string, charAfterClosingDollar: string): boolean {
  const trimmed = rawExpr.trim();
  if (!trimmed) return false;
  // Pure number e.g. $500 or $19.99 is currency
  if (/^\d+(?:[.,]\d+)?$/.test(trimmed)) return false;

  const hasExplicitLatexSyntax = /[\\^_{}]/.test(trimmed);
  // Currency span e.g. "$5 to $10" -> next char right after second '$' is a digit
  if (charAfterClosingDollar && /\d/.test(charAfterClosingDollar) && !hasExplicitLatexSyntax) {
    return false;
  }
  // Multi-word English prose caught between two currency $ signs without math operators/LaTeX
  if (
    /[a-zA-Z]{3,}\s+[a-zA-Z]{2,}\s+[a-zA-Z]{3,}/.test(trimmed) &&
    !/[\\^_{}=<>]/.test(trimmed)
  ) {
    return false;
  }
  return true;
}

function renderKatexSafe(latex: string, displayMode: boolean): string {
  const normalized = normalizeLatexForKatex(latex);
  if (!normalized) return '';
  try {
    return katex.renderToString(normalized, {
      displayMode,
      throwOnError: false,
      strict: false,
      output: 'html',
      macros: {
        '\\degree': '^\\circ',
        '\\R': '\\mathbb{R}',
        '\\N': '\\mathbb{N}',
        '\\Z': '\\mathbb{Z}',
        '\\Q': '\\mathbb{Q}',
        '\\C': '\\mathbb{C}',
      },
    });
  } catch {
    const cleanUnicode = formatMathExpression(normalized);
    return `<span class="math-fallback">${escapeHtml(cleanUnicode || normalized)}</span>`;
  }
}

let cachedInlineKatexCss: string | null = null;
function loadInlinedKatexCss(): string {
  if (cachedInlineKatexCss !== null) return cachedInlineKatexCss;
  const projectRootCandidates = [path.resolve(__dirname, '../..'), process.cwd()];
  for (const rootDir of projectRootCandidates) {
    const katexCssPath = path.resolve(rootDir, 'node_modules/katex/dist/katex.min.css');
    const katexFontsDir = path.resolve(rootDir, 'node_modules/katex/dist/fonts');
    if (fs.existsSync(katexCssPath)) {
      const rawCss = fs.readFileSync(katexCssPath, 'utf8');
      // Embed KaTeX .woff2 font files directly as base64 data URIs so Chromium headless renders
      // textbook-sharp fractions, roots, integrals, and Greek symbols with zero font loading failures.
      cachedInlineKatexCss = rawCss.replace(
        /url\((['"]?)fonts\/([^)'"]+)\1\)/g,
        (fullMatch, _q, fontFile: string) => {
          const fontPath = path.join(katexFontsDir, fontFile);
          if (fontFile.endsWith('.woff2') && fs.existsSync(fontPath)) {
            const b64 = fs.readFileSync(fontPath).toString('base64');
            return `url("data:font/woff2;base64,${b64}")`;
          }
          if (fs.existsSync(fontPath)) {
            return `url("file://${fontPath}")`;
          }
          return fullMatch;
        }
      );
      return cachedInlineKatexCss;
    }
  }
  cachedInlineKatexCss = '';
  return cachedInlineKatexCss;
}

/**
 * Renders inline Markdown formatting + inline KaTeX math ($...$, $$...$$, \(...\), bare LaTeX) into safe HTML.
 */
export function renderInlineMarkdownToHtml(rawLine: string): string {
  if (!rawLine) return '';

  const mathTokens: string[] = [];
  const pushMath = (expr: string, display = false): string => {
    const idx = mathTokens.length;
    mathTokens.push(renderKatexSafe(expr, display));
    return `@@MATH_${idx}@@`;
  };

  // Protect escaped literal dollar signs (\$5) before math tokenization
  let tokenized = rawLine.replace(/\\\$/g, '@@ESCAPED_DOLLAR@@');

  // Tokenize inline $$...$$, \[...\], \(...\) first
  tokenized = tokenized
    .replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr) => pushMath(expr, false))
    .replace(/\\\[([\s\S]+?)\\\]/g, (_m, expr) => pushMath(expr, false))
    .replace(/\\\(([\s\S]+?)\\\)/g, (_m, expr) => pushMath(expr, false))
    .replace(/\$([^$\n]+?)\$/g, (full, expr, offset: number, whole: string) => {
      const charAfter = whole[offset + full.length] || '';
      if (!isLikelyInlineMath(expr, charAfter)) {
        return full;
      }
      return pushMath(expr, false);
    });

  // Fallback for unwrapped LaTeX equations embedded inside a text line (e.g. "Formula: x = \frac{1}{2}")
  if (!tokenized.includes('`') && !tokenized.includes('@@MATH_') && LATEX_COMMAND_HINT_REGEX.test(tokenized)) {
    const colonIdx = tokenized.lastIndexOf(':');
    if (colonIdx !== -1 && colonIdx < tokenized.length - 3) {
      const prefix = tokenized.slice(0, colonIdx + 1);
      const rhs = tokenized.slice(colonIdx + 1).trim();
      if (LATEX_COMMAND_HINT_REGEX.test(rhs)) {
        tokenized = `${prefix} ${pushMath(rhs, false)}`;
      }
    } else if (!/[a-zA-Z]{4,}\s+[a-zA-Z]{4,}\s+[a-zA-Z]{4,}/.test(tokenized.replace(/\\[a-zA-Z]+/g, ''))) {
      tokenized = pushMath(tokenized, false);
    }
  }

  // Tokenize inline code spans
  const codeTokens: string[] = [];
  tokenized = tokenized.replace(/`([^`]+)`/g, (_m, code) => {
    const idx = codeTokens.length;
    codeTokens.push(`<code class="inline-code">${escapeHtml(code)}</code>`);
    return `@@CODE_${idx}@@`;
  });

  // Escape raw HTML in regular prose
  let html = escapeHtml(tokenized);

  // Links [label](url)
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2">$1</a>');
  // Highlighted ==key phrase==
  html = html.replace(/==([^=\n]+)==/g, '<mark class="topic-mark">$1</mark>');
  // Bold **...** and __...__ with automatic semantic topic color badges
  html = html.replace(/\*\*([^*]+)\*\*/g, (_m, inner: string) => {
    const tone = classifyTopicTone(inner);
    if (tone !== 'neutral') {
      return `<strong class="topic-label tone-${tone}">${inner}</strong>`;
    }
    return `<strong>${inner}</strong>`;
  });
  html = html.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  // Italic *...*
  html = html.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');

  // Restore escaped $, code spans, and KaTeX HTML tokens
  html = html.replace(/@@ESCAPED_DOLLAR@@/g, '$');
  html = html.replace(/@@CODE_(\d+)@@/g, (_m, idx) => codeTokens[Number(idx)] || '');
  html = html.replace(/@@MATH_(\d+)@@/g, (_m, idx) => mathTokens[Number(idx)] || '');

  return html;
}

/**
 * Converts rich Markdown + LaTeX + Code + Tables into printable publication HTML.
 */
export function buildPrintablePdfHtml(input: PdfGenerationInput): string {
  const title = (input.title || 'NOVA Document').trim();
  const rawContent = repairLatexControlChars((input.content || '').trim());

  // Strip internal [ACTION:...] and [PDF:...] tags, then run full math markdown normalization
  // so \[...\], \(...\), \begin{align*}, bare formulas, and inline $$ blocks render crisply via KaTeX.
  const strippedTags = rawContent
    .replace(/\[ACTION:[\s\S]*$/g, (m) => (m.endsWith(']') ? '' : m))
    .replace(/\[ACTION:[\s\S]*?\]/g, '')
    .replace(/\[PDF:[\s\S]*$/g, '')
    .trim();

  const cleanedContent = normalizeMathMarkdown(strippedTags, false)
    .split('\n')
    .map((line) => {
      const t = line.trim();
      if (t.endsWith('$$') && t.length > 2 && t.indexOf('$$') === t.length - 2) {
        return `${t.slice(0, -2).trimEnd()}\n$$`;
      }
      return line;
    })
    .join('\n')
    .trim();

  const lines = cleanedContent.split(/\r?\n/);
  const htmlBlocks: string[] = [];

  let inCodeBlock = false;
  let codeLang = '';
  let codeLines: string[] = [];

  let inMathBlock = false;
  let mathLines: string[] = [];

  let tableLines: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let listItems: string[] = [];

  const flushList = () => {
    if (listType && listItems.length > 0) {
      htmlBlocks.push(`<${listType}>${listItems.join('')}</${listType}>`);
    }
    listType = null;
    listItems = [];
  };

  const flushTable = () => {
    if (tableLines.length === 0) return;
    const dataRows = tableLines
      .filter((l) => !/^\|?\s*[:\-| ]+\s*\|?$/.test(l.trim()))
      .map((l) =>
        l
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => renderInlineMarkdownToHtml(c.trim()))
      )
      .filter((r) => r.length > 0);

    if (dataRows.length > 0) {
      const [header, ...body] = dataRows;
      const thead = `<thead><tr>${header.map((c) => `<th>${c}</th>`).join('')}</tr></thead>`;
      const tbody = body.length
        ? `<tbody>${body
            .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
            .join('')}</tbody>`
        : '';
      htmlBlocks.push(`<table class="doc-table">${thead}${tbody}</table>`);
    }
    tableLines = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();

    if (inMathBlock) {
      if (trimmed.endsWith('$$')) {
        const lastPart = trimmed.slice(0, -2).trim();
        if (lastPart) mathLines.push(lastPart);
        const latex = mathLines.join('\n').trim();
        if (latex) {
          htmlBlocks.push(`<div class="formula-card">${renderKatexSafe(latex, true)}</div>`);
        }
        inMathBlock = false;
        mathLines = [];
      } else {
        mathLines.push(rawLine);
      }
      continue;
    }

    if (inCodeBlock) {
      if (trimmed.startsWith('```')) {
        htmlBlocks.push(
          `<div class="code-card">${
            codeLang ? `<div class="code-lang">${escapeHtml(codeLang)}</div>` : ''
          }<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre></div>`
        );
        inCodeBlock = false;
        codeLang = '';
        codeLines = [];
      } else {
        codeLines.push(rawLine);
      }
      continue;
    }

    if (trimmed.startsWith('```')) {
      flushList();
      flushTable();
      inCodeBlock = true;
      codeLang = trimmed.slice(3).trim();
      codeLines = [];
      continue;
    }

    // Single-line $$ ... $$ block
    if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4 && trimmed.indexOf('$$', 2) === trimmed.length - 2) {
      flushList();
      flushTable();
      const latex = trimmed.slice(2, -2).trim();
      htmlBlocks.push(`<div class="formula-card">${renderKatexSafe(latex, true)}</div>`);
      continue;
    }

    // Multi-line $$ block open (only when no closing $$ exists on this line)
    if (trimmed.startsWith('$$') && trimmed.indexOf('$$', 2) === -1) {
      flushList();
      flushTable();
      inMathBlock = true;
      const firstPart = trimmed.slice(2).trim();
      mathLines = firstPart ? [firstPart] : [];
      continue;
    }

    // Table accumulation
    if (trimmed.startsWith('|') && trimmed.includes('|')) {
      flushList();
      tableLines.push(trimmed);
      continue;
    } else {
      flushTable();
    }

    if (!trimmed) {
      flushList();
      continue;
    }

    // Horizontal rule
    if (/^[-*_]{3,}$/.test(trimmed)) {
      flushList();
      htmlBlocks.push('<hr class="section-rule" />');
      continue;
    }

    // Headings (color-coded by topic semantics for clear scannability)
    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      flushList();
      const level = Math.min(4, hMatch[1].length);
      const tone = classifyTopicTone(hMatch[2]);
      const cls = tone !== 'neutral' ? ` class="heading-tone-${tone}"` : '';
      htmlBlocks.push(`<h${level}${cls}>${renderInlineMarkdownToHtml(hMatch[2])}</h${level}>`);
      continue;
    }

    // Blockquote (color-coded callout card)
    if (trimmed.startsWith('> ')) {
      flushList();
      const body = trimmed.slice(2);
      const tone = classifyTopicTone(body);
      const cls = tone !== 'neutral' ? ` class="callout-${tone}"` : '';
      htmlBlocks.push(`<blockquote${cls}>${renderInlineMarkdownToHtml(body)}</blockquote>`);
      continue;
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      if (listType !== 'ul') {
        flushList();
        listType = 'ul';
      }
      listItems.push(`<li>${renderInlineMarkdownToHtml(trimmed.replace(/^[-*•]\s+/, ''))}</li>`);
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      if (listType !== 'ol') {
        flushList();
        listType = 'ol';
      }
      listItems.push(`<li>${renderInlineMarkdownToHtml(trimmed.replace(/^\d+\.\s+/, ''))}</li>`);
      continue;
    }

    // Paragraph
    flushList();
    htmlBlocks.push(`<p>${renderInlineMarkdownToHtml(trimmed)}</p>`);
  }

  if (inMathBlock && mathLines.length > 0) {
    htmlBlocks.push(`<div class="formula-card">${renderKatexSafe(mathLines.join('\n'), true)}</div>`);
  }
  if (inCodeBlock && codeLines.length > 0) {
    htmlBlocks.push(`<div class="code-card"><pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre></div>`);
  }
  flushList();
  flushTable();

  // Inline local KaTeX CSS with base64-embedded .woff2 fonts so every formula renders crisply
  const katexCss = loadInlinedKatexCss();

  const fontFaces: string[] = [];
  if (fs.existsSync(FONT_PATHS.notoRegular)) {
    fontFaces.push(`@font-face { font-family: 'EdithSans'; src: url('file://${FONT_PATHS.notoRegular}') format('truetype'); font-weight: 400; }`);
  }
  if (fs.existsSync(FONT_PATHS.notoBold)) {
    fontFaces.push(`@font-face { font-family: 'EdithSans'; src: url('file://${FONT_PATHS.notoBold}') format('truetype'); font-weight: 700; }`);
  }
  if (fs.existsSync(FONT_PATHS.devaRegular)) {
    fontFaces.push(`@font-face { font-family: 'EdithDeva'; src: url('file://${FONT_PATHS.devaRegular}') format('truetype'); font-weight: 400; }`);
  }
  if (fs.existsSync(FONT_PATHS.devaBold)) {
    fontFaces.push(`@font-face { font-family: 'EdithDeva'; src: url('file://${FONT_PATHS.devaBold}') format('truetype'); font-weight: 700; }`);
  }
  if (fs.existsSync(FONT_PATHS.monoRegular)) {
    fontFaces.push(`@font-face { font-family: 'EdithMono'; src: url('file://${FONT_PATHS.monoRegular}') format('truetype'); font-weight: 400; }`);
  }

  const dateLabel = new Date().toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  return `<!doctype html>
<html lang="hi">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
${fontFaces.join('\n')}
${katexCss}

@page {
  size: A4;
  margin: 16mm 15mm 18mm 15mm;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  padding: 0;
  color: #1e293b;
  background: #ffffff;
  font-family: 'EdithSans', 'EdithDeva', 'Noto Sans', 'Noto Sans Devanagari', 'DejaVu Sans', sans-serif;
  font-size: 11.2pt;
  line-height: 1.62;
  -webkit-font-smoothing: antialiased;
}

.doc-header {
  border-bottom: 1.5px solid #cbd5e1;
  padding-bottom: 10px;
  margin-bottom: 18px;
}

.doc-title {
  margin: 0 0 4px 0;
  font-size: 20pt;
  font-weight: 700;
  color: #0f172a;
  line-height: 1.25;
}

.doc-meta {
  font-size: 9pt;
  color: #64748b;
}

h1 { font-size: 15.5pt; color: #0369a1; margin: 18px 0 8px 0; font-weight: 700; break-after: avoid; border-bottom: 1.5px solid #e0f2fe; padding-bottom: 4px; }
h2 { font-size: 13.5pt; color: #0f766e; margin: 15px 0 6px 0; font-weight: 700; break-after: avoid; padding-left: 8px; border-left: 3.5px solid #14b8a6; }
h3 { font-size: 11.8pt; color: #4338ca; margin: 12px 0 5px 0; font-weight: 700; break-after: avoid; }
h4 { font-size: 11pt; color: #334155; margin: 10px 0 4px 0; font-weight: 700; break-after: avoid; }

h2.heading-tone-formula, h3.heading-tone-formula { color: #5b21b6; border-left-color: #7c3aed; }
h2.heading-tone-important, h3.heading-tone-important { color: #b45309; border-left-color: #d97706; }
h2.heading-tone-example, h3.heading-tone-example { color: #047857; border-left-color: #10b981; }
h2.heading-tone-warning, h3.heading-tone-warning { color: #be123c; border-left-color: #e11d48; }
h2.heading-tone-concept, h3.heading-tone-concept { color: #0369a1; border-left-color: #0284c7; }

.topic-label {
  display: inline;
  padding: 1px 5px;
  border-radius: 4px;
  font-weight: 700;
}
.topic-label.tone-formula { background: #ede9fe; color: #5b21b6; }
.topic-label.tone-important { background: #fef3c7; color: #b45309; }
.topic-label.tone-concept { background: #e0f2fe; color: #0369a1; }
.topic-label.tone-example { background: #d1fae5; color: #047857; }
.topic-label.tone-warning { background: #ffe4e6; color: #be123c; }

.topic-mark {
  background: #fef08a;
  color: #713f12;
  padding: 1px 4px;
  border-radius: 3px;
  font-weight: 600;
}

p {
  margin: 0 0 9px 0;
  word-wrap: break-word;
}

ul, ol {
  margin: 6px 0 11px 0;
  padding-left: 22px;
}

li {
  margin: 4px 0;
}

blockquote {
  margin: 10px 0;
  padding: 8px 12px;
  border-left: 3.5px solid #0284c7;
  background: #f0f9ff;
  color: #1e293b;
  border-radius: 0 6px 6px 0;
}
blockquote.callout-formula { border-left-color: #7c3aed; background: #f5f3ff; }
blockquote.callout-important { border-left-color: #d97706; background: #fffbeb; }
blockquote.callout-example { border-left-color: #059669; background: #ecfdf5; }
blockquote.callout-warning { border-left-color: #e11d48; background: #fff1f2; }

.formula-card {
  margin: 12px 0;
  padding: 12px 14px;
  background: #f5f3ff;
  border: 1px solid #ddd6fe;
  border-left: 4px solid #6d28d9;
  border-radius: 7px;
  text-align: center;
  break-inside: avoid;
  overflow-x: auto;
}

.math-fallback {
  font-family: 'EdithSans', 'DejaVu Sans', serif;
  font-style: italic;
  color: #0f172a;
}

.katex-display {
  margin: 0.25em 0 !important;
}

.katex .text,
.katex .mord.text {
  font-family: 'EdithSans', 'EdithDeva', 'Noto Sans', 'Noto Sans Devanagari', 'DejaVu Sans', sans-serif !important;
}

.inline-code {
  font-family: 'EdithMono', 'DejaVu Sans Mono', monospace;
  font-size: 9.5pt;
  background: #f1f5f9;
  color: #0f172a;
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid #e2e8f0;
}

.code-card {
  margin: 11px 0;
  background: #0f172a;
  color: #f8fafc;
  border-radius: 8px;
  overflow: hidden;
  break-inside: avoid;
}

.code-lang {
  background: #1e293b;
  color: #94a3b8;
  font-family: 'EdithMono', monospace;
  font-size: 8.5pt;
  padding: 4px 10px;
  text-transform: uppercase;
}

.code-card pre {
  margin: 0;
  padding: 10px 12px;
  font-family: 'EdithMono', 'DejaVu Sans Mono', monospace;
  font-size: 9pt;
  line-height: 1.48;
  white-space: pre-wrap;
  word-break: break-word;
}

.doc-table {
  width: 100%;
  border-collapse: collapse;
  margin: 12px 0;
  font-size: 10pt;
}

.doc-table th,
.doc-table td {
  border: 1px solid #cbd5e1;
  padding: 7px 9px;
  text-align: left;
  vertical-align: top;
}

.doc-table thead th {
  background: #e2e8f0;
  color: #0f172a;
  font-weight: 700;
}

.doc-table tbody tr:nth-child(even) td {
  background: #f8fafc;
}

.doc-table tr {
  break-inside: avoid;
}

.section-rule {
  border: none;
  border-top: 1px solid #cbd5e1;
  margin: 14px 0;
}

.doc-footer {
  margin-top: 22px;
  padding-top: 8px;
  border-top: 1px solid #e2e8f0;
  text-align: center;
  font-size: 8.5pt;
  color: #94a3b8;
}
</style>
</head>
<body>
  <div class="doc-header">
    <h1 class="doc-title">${renderInlineMarkdownToHtml(title)}</h1>
    <div class="doc-meta">Generated by Xenosh • ${escapeHtml(dateLabel)}</div>
  </div>
  <main>
    ${htmlBlocks.join('\n')}
  </main>
  <div class="doc-footer">Xenosh Personal AI Assistant • Developed by Jagjit</div>
</body>
</html>`;
}

/**
 * Draws a clean formula block in PDFKit (including visual stacked fractions with horizontal divider bars)
 * so formulas remain legible and mathematical even if headless Chromium is unavailable.
 */
function renderPdfKitFormulaBlock(
  doc: PDFKit.PDFDocument,
  rawLatex: string,
  mathFont: string,
  bodyFont: string
): void {
  const latex = normalizeLatexForKatex(rawLatex);
  if (!latex) return;

  // Split multi-line aligned/gathered environments into clean equation rows
  const equationRows = latex
    .replace(/\\begin\{(?:aligned|gathered|cases)\}/g, '')
    .replace(/\\end\{(?:aligned|gathered|cases)\}/g, '')
    .split(/\\\\/)
    .map((r) => r.replace(/&/g, ' ').trim())
    .filter(Boolean);

  const rows = equationRows.length > 0 ? equationRows : [latex];
  const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const startX = doc.page.margins.left;

  doc.moveDown(0.25);

  for (const row of rows) {
    const stacked = extractTopLevelFraction(row);
    if (stacked) {
      const boxY = doc.y;
      const boxHeight = 42;
      if (boxY + boxHeight > doc.page.height - doc.page.margins.bottom) {
        doc.addPage();
      }
      const topY = doc.y;

      // Subtle shaded formula card background + left teal accent bar
      doc.save();
      doc.roundedRect(startX, topY, contentWidth, boxHeight, 5).fill('#F8FAFC');
      doc.rect(startX, topY, 3, boxHeight).fill('#0F766E');
      doc.restore();

      const useMath = !containsDevanagari(row);
      const activeFont = useMath ? mathFont : bodyFont;
      doc.font(activeFont).fontSize(11).fillColor('#0F172A');

      const prefixText = stacked.prefix ? `${stacked.prefix} ` : '';
      const suffixText = stacked.suffix ? ` ${stacked.suffix}` : '';
      const prefixW = prefixText ? doc.widthOfString(prefixText) : 0;
      const numW = doc.widthOfString(stacked.numerator);
      const denW = doc.widthOfString(stacked.denominator);
      const fracW = Math.max(numW, denW, 26) + 12;
      const suffixW = suffixText ? doc.widthOfString(suffixText) : 0;
      const totalW = prefixW + fracW + suffixW;

      const baseX = Math.max(startX + 14, startX + (contentWidth - totalW) / 2);
      const midY = topY + boxHeight / 2;

      if (prefixText) {
        doc.text(prefixText, baseX, midY - 6, { lineBreak: false });
      }

      const fracX = baseX + prefixW;
      doc.text(stacked.numerator, fracX, topY + 5, { width: fracW, align: 'center', lineBreak: false });
      doc.save();
      doc
        .moveTo(fracX + 2, midY)
        .lineTo(fracX + fracW - 2, midY)
        .lineWidth(0.9)
        .strokeColor('#0F172A')
        .stroke();
      doc.restore();
      doc.text(stacked.denominator, fracX, midY + 4, { width: fracW, align: 'center', lineBreak: false });

      if (suffixText) {
        doc.text(suffixText, fracX + fracW, midY - 6, { lineBreak: false });
      }

      doc.x = startX;
      doc.y = topY + boxHeight + 6;
    } else {
      const formatted = formatMathExpression(row);
      if (!formatted) continue;
      const useMath = !containsDevanagari(formatted);
      const activeFont = useMath ? mathFont : bodyFont;
      doc.font(activeFont).fontSize(11.5);
      const textHeight = doc.heightOfString(formatted, { width: contentWidth - 28 });
      const boxHeight = Math.max(28, textHeight + 14);
      if (doc.y + boxHeight > doc.page.height - doc.page.margins.bottom) {
        doc.addPage();
      }
      const topY = doc.y;

      doc.save();
      doc.roundedRect(startX, topY, contentWidth, boxHeight, 5).fill('#F8FAFC');
      doc.rect(startX, topY, 3, boxHeight).fill('#0F766E');
      doc.restore();

      doc.fillColor('#0F172A').text(formatted, startX + 14, topY + 7, {
        width: contentWidth - 28,
        align: 'center',
        lineGap: 2,
      });

      doc.x = startX;
      doc.y = topY + boxHeight + 6;
    }
  }
}

/**
 * Fallback PDFKit generator if Chromium headless binary is unavailable.
 * Supports multi-line $$...$$ display math blocks, visual stacked fractions, headings, lists, and Devanagari.
 */
export async function generatePdfBufferFallback(input: PdfGenerationInput): Promise<Buffer> {
  const title = formatInlineMathInText(repairLatexControlChars((input.title || 'NOVA Document').trim()))
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1');
  const rawContent = repairLatexControlChars((input.content || '').trim());
  const author = input.author || 'NOVA (Developed by Jagjit)';

  return new Promise<Buffer>((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margins: { top: 52, bottom: 52, left: 52, right: 52 },
        bufferPages: true,
        info: { Title: title, Author: author, Creator: 'NOVA Personal AI Assistant' },
      });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      if (fs.existsSync(FONT_PATHS.sansRegular)) doc.registerFont('Sans', FONT_PATHS.sansRegular);
      if (fs.existsSync(FONT_PATHS.sansBold)) doc.registerFont('SansBold', FONT_PATHS.sansBold);
      if (fs.existsSync(FONT_PATHS.devaRegular)) doc.registerFont('Deva', FONT_PATHS.devaRegular);
      if (fs.existsSync(FONT_PATHS.mathRegular)) doc.registerFont('Math', FONT_PATHS.mathRegular);

      const useDeva = containsDevanagari(rawContent + title) && fs.existsSync(FONT_PATHS.devaRegular);
      const bodyFont = useDeva ? 'Deva' : fs.existsSync(FONT_PATHS.sansRegular) ? 'Sans' : 'Helvetica';
      const boldFont = fs.existsSync(FONT_PATHS.sansBold) && !useDeva ? 'SansBold' : bodyFont;
      const mathFont = fs.existsSync(FONT_PATHS.sansRegular)
        ? 'Sans'
        : fs.existsSync(FONT_PATHS.mathRegular)
        ? 'Math'
        : bodyFont;

      doc.font(boldFont).fontSize(18).fillColor('#0F172A').text(title);
      doc.moveDown(0.5);

      const stripped = rawContent
        .replace(/\[ACTION:[\s\S]*?\]/g, '')
        .replace(/\[PDF:[\s\S]*$/g, '')
        .trim();
      const cleaned = normalizeMathMarkdown(stripped, false)
        .split('\n')
        .map((line) => {
          const t = line.trim();
          if (t.endsWith('$$') && t.length > 2 && t.indexOf('$$') === t.length - 2) {
            return `${t.slice(0, -2).trimEnd()}\n$$`;
          }
          return line;
        })
        .join('\n');

      let inMathBlock = false;
      let mathBuffer: string[] = [];

      for (const rawLine of cleaned.split(/\r?\n/)) {
        const trimmed = rawLine.trim();

        if (inMathBlock) {
          if (trimmed.endsWith('$$')) {
            const tail = trimmed.slice(0, -2).trim();
            if (tail) mathBuffer.push(tail);
            renderPdfKitFormulaBlock(doc, mathBuffer.join('\n'), mathFont, bodyFont);
            inMathBlock = false;
            mathBuffer = [];
          } else {
            mathBuffer.push(rawLine);
          }
          continue;
        }

        if (!trimmed) {
          doc.moveDown(0.35);
          continue;
        }

        // Single-line $$...$$ display block
        if (
          trimmed.startsWith('$$') &&
          trimmed.endsWith('$$') &&
          trimmed.length > 4 &&
          trimmed.indexOf('$$', 2) === trimmed.length - 2
        ) {
          renderPdfKitFormulaBlock(doc, trimmed.slice(2, -2), mathFont, bodyFont);
          continue;
        }

        // Multi-line $$ block open
        if (trimmed.startsWith('$$') && trimmed.indexOf('$$', 2) === -1) {
          inMathBlock = true;
          const head = trimmed.slice(2).trim();
          mathBuffer = head ? [head] : [];
          continue;
        }

        // Headings (semantic multi-color styling in PDFKit fallback too)
        const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
        if (hMatch) {
          const level = hMatch[1].length;
          const size = level === 1 ? 15 : level === 2 ? 13 : 11.5;
          const headingText = formatInlineMathInText(hMatch[2])
            .replace(/\*\*([^*]+)\*\*/g, '$1')
            .replace(/==([^=]+)==/g, '$1')
            .replace(/`([^`]+)`/g, '$1');
          const tone = classifyTopicTone(headingText);
          const headingColor =
            tone === 'formula'
              ? '#5B21B6'
              : tone === 'important'
              ? '#B45309'
              : tone === 'example'
              ? '#047857'
              : tone === 'warning'
              ? '#BE123C'
              : level === 1
              ? '#0369A1'
              : '#0F766E';
          doc.moveDown(0.3);
          doc.font(containsDevanagari(headingText) ? bodyFont : boldFont).fontSize(size).fillColor(headingColor).text(headingText, { lineGap: 3 });
          doc.moveDown(0.15);
          continue;
        }

        const formatted = formatInlineMathInText(trimmed)
          .replace(/\*\*([^*]+)\*\*/g, '$1')
          .replace(/==([^=]+)==/g, '$1')
          .replace(/`([^`]+)`/g, '$1');
        const lineTone = classifyTopicTone(formatted);
        const lineColor =
          lineTone === 'important'
            ? '#92400E'
            : lineTone === 'formula'
            ? '#4C1D95'
            : lineTone === 'warning'
            ? '#9F1239'
            : lineTone === 'example'
            ? '#065F46'
            : '#1F2937';
        const lineFont = containsDevanagari(formatted) ? bodyFont : mathFont;
        doc.font(lineFont).fontSize(11).fillColor(lineColor).text(formatted, { lineGap: 3.5 });
      }

      if (inMathBlock && mathBuffer.length > 0) {
        renderPdfKitFormulaBlock(doc, mathBuffer.join('\n'), mathFont, bodyFont);
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Generates a real binary PDF buffer using Chromium + KaTeX + Noto HarfBuzz text shaping
 * (with automatic PDFKit fallback), supporting complex Hindi, English, Code, Tables, and Math.
 */
export async function generatePdfBuffer(input: PdfGenerationInput): Promise<Buffer> {
  const title = (input.title || 'NOVA Document').trim();
  const content = (input.content || '').trim();

  if (!content) {
    throw new Error('PDF content cannot be empty.');
  }

  const chromiumBin = findChromiumPdfBinary();
  if (chromiumBin) {
    const tmpId = `nova-pdf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const htmlPath = path.join(os.tmpdir(), `${tmpId}.html`);
    const pdfPath = path.join(os.tmpdir(), `${tmpId}.pdf`);

    try {
      const html = buildPrintablePdfHtml({ ...input, title, content });
      fs.writeFileSync(htmlPath, html, 'utf8');

      await execFileAsync(
        chromiumBin,
        [
          '--headless',
          '--no-sandbox',
          '--disable-gpu',
          '--disable-dev-shm-usage',
          `--print-to-pdf=${pdfPath}`,
          '--no-pdf-header-footer',
          `file://${htmlPath}`,
        ],
        { timeout: 15000 }
      );

      if (fs.existsSync(pdfPath)) {
        const pdfBytes = fs.readFileSync(pdfPath);
        if (pdfBytes.length > 500 && pdfBytes.subarray(0, 5).toString('utf8') === '%PDF-') {
          return pdfBytes;
        }
      }
    } catch (err: any) {
      console.warn('Chromium PDF render fallback triggered:', err.message);
    } finally {
      try { if (fs.existsSync(htmlPath)) fs.unlinkSync(htmlPath); } catch {}
      try { if (fs.existsSync(pdfPath)) fs.unlinkSync(pdfPath); } catch {}
    }
  }

  return generatePdfBufferFallback({ ...input, title, content });
}
