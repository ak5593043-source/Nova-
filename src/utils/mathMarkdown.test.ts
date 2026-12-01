import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import katex from 'katex';
import {
  normalizeMathExpression,
  normalizeMathMarkdown,
  shouldAllowPlainTextCodeBlock,
  KATEX_REHYPE_OPTIONS,
} from './mathMarkdown.ts';

describe('mathMarkdown normalizer & KaTeX compatibility', () => {
  it('converts \\[ ... \\] and \\( ... \\) delimiters into remark-math $$ and $ blocks', () => {
    const input =
      'Step 1: Solve \\( x^2 - 5x + 6 = 0 \\).\n\\[ x = \\frac{5 \\pm \\sqrt{25 - 24}}{2} \\]';
    const out = normalizeMathMarkdown(input);

    assert.ok(out.includes('$x^2 - 5x + 6 = 0$'));
    assert.ok(out.includes('$$\nx = \\frac{5 \\pm \\sqrt{25 - 24}}{2}\n$$'));
    assert.equal(out.includes('\\['), false);
    assert.equal(out.includes('\\('), false);
  });

  it('trims internal boundary spaces in $ ... $ while preserving currency spans', () => {
    const input =
      'Quadratic root is $ x = 3 $ and $ y = \\frac{1}{2} $, while cost goes from $5 to $10.';
    const out = normalizeMathMarkdown(input);

    assert.ok(out.includes('$x = 3$'));
    assert.ok(out.includes('$y = \\frac{1}{2}$'));
    assert.ok(out.includes('\\$5 to \\$10'));
  });

  it('wraps bare aligned and cases environments and converts align* to KaTeX-safe aligned', () => {
    const input = `Step by step:
\\begin{align*}
2x + 4 &= 10 \\\\
2x &= 6 \\\\
x &= 3
\\end{align*}`;

    const out = normalizeMathMarkdown(input);
    assert.ok(out.includes('$$\n\\begin{aligned}'));
    assert.ok(out.includes('\\end{aligned}\n$$'));

    const match = out.match(/\$\$\n([\s\S]+?)\n\$\$/);
    assert.ok(match);
    const rendered = katex.renderToString(match[1], {
      displayMode: true,
      throwOnError: true,
      strict: false,
      macros: { ...KATEX_REHYPE_OPTIONS.macros },
    });
    assert.ok(rendered.includes('katex-display'));
  });

  it('wraps bare unwrapped LaTeX equations on standalone or labeled lines', () => {
    const input =
      'द्विघात सूत्र: x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\n\\int_0^1 x^2 \\, dx = \\frac{1}{3}';
    const out = normalizeMathMarkdown(input);

    assert.ok(out.includes('द्विघात सूत्र: $x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$'));
    assert.ok(out.includes('$$\n\\int_0^1 x^2 \\, dx = \\frac{1}{3}\n$$'));
  });

  it('normalizes Unicode math symbols and shorthand \\frac12 inside math expressions', () => {
    const expr = normalizeMathExpression('x² + 2×x - √(9) ≥ 0, θ = 45°, \\frac12');
    assert.ok(expr.includes('x^{2}'));
    assert.ok(expr.includes('\\times'));
    assert.ok(expr.includes('\\sqrt{9}'));
    assert.ok(expr.includes('\\ge'));
    assert.ok(expr.includes('45^{\\circ}'));
    assert.ok(expr.includes('\\frac{1}{2}'));

    const html = katex.renderToString(expr, {
      throwOnError: true,
      strict: false,
      macros: { ...KATEX_REHYPE_OPTIONS.macros },
    });
    assert.ok(html.includes('katex'));
  });

  it('never alters fenced code blocks or inline code containing $ or \\[', () => {
    const input = 'Run `$HOME/app` or:\n```bash\necho "\\[ $PRICE \\]"\n```';
    const out = normalizeMathMarkdown(input);
    assert.ok(out.includes('`$HOME/app`'));
    assert.ok(out.includes('echo "\\[ $PRICE \\]"'));
  });

  it('prevents 4-space indented lines after $$ formulas from becoming CommonMark code blocks', () => {
    const input = `- **Radius of nth orbit:**
  $$r_n = \\frac{n^2 h^2 \\epsilon_0}{\\pi m e^2 Z}$$
    For Hydrogen ($Z=1$), $r_1 = 0.529 \\, \\text{Å}$
    - $r_n = n^2 r_1$`;

    const out = normalizeMathMarkdown(input);
    const lines = out.split('\n');
    // No line may start with 4+ spaces (which CommonMark turns into a `text [Copy]` code block)
    assert.equal(lines.some((l) => /^ {4,}/.test(l)), false);
    assert.ok(out.includes('For Hydrogen ($Z=1$), $r_1 = 0.529 \\, \\text{Å}$'));
    assert.ok(out.includes('  - $r_n = n^2 r_1$'));
  });

  it('unwraps unwanted ```text blocks by default and keeps them only when explicitly requested', () => {
    const input = 'Explanation:\n```text\nGround state ($n=1$) = $-13.6 \\, \\text{eV}$\n```';

    const defaultOut = normalizeMathMarkdown(input, false, { allowPlainTextCodeBlocks: false });
    assert.equal(defaultOut.includes('```'), false);
    assert.ok(defaultOut.includes('Ground state ($n=1$) = $-13.6 \\, \\text{eV}$'));

    const explicitOut = normalizeMathMarkdown(input, false, { allowPlainTextCodeBlocks: true });
    assert.ok(explicitOut.includes('```text'));

    assert.equal(shouldAllowPlainTextCodeBlock('Class 12 Physics Chapter 12 explain karo'), false);
    assert.equal(shouldAllowPlainTextCodeBlock('Ise text box me likho aur copy ka option do'), true);
  });
});
