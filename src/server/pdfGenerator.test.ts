import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPrintablePdfHtml,
  generatePdfBuffer,
  generatePdfBufferFallback,
} from './pdfGenerator.ts';
import { extractPdfPayload } from '../utils/pdfParser.ts';

test('buildPrintablePdfHtml renders multi-line $$, \\[...\\], \\(...\\), % signs, and aligned environments via KaTeX without fallback errors', () => {
  const content = [
    '# गणित के सूत्र (Math Formulas)',
    '',
    '1. द्विघात सूत्र: \\(x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\\)',
    '2. प्रतिशत सूत्र: $$\\text{Profit} = \\frac{25% \\times 400}{100} = 100$$',
    '',
    '\\[',
    '\\begin{align*}',
    '(a + b)^2 &= a^2 + 2ab + b^2 \\\\',
    '\\int_{0}^{\\pi} \\sin(x) \\, dx &= 2',
    '\\end{align*}',
    '\\]',
  ].join('\n');

  const html = buildPrintablePdfHtml({ title: 'Math Formulas', content });
  const mainBody = html.match(/<main>[\s\S]*<\/main>/)?.[0] || '';

  assert.ok(mainBody.includes('class="katex"'), 'Expected rendered KaTeX markup in PDF HTML');
  assert.equal(mainBody.includes('class="math-fallback"'), false, 'Expected zero KaTeX fallback errors');
  assert.equal(mainBody.includes('$$'), false, 'Expected zero raw $$ markers in rendered PDF HTML');
  assert.equal(mainBody.includes('\\frac'), false, 'Expected zero raw \\frac text in rendered PDF HTML');
});

test('extractPdfPayload preserves LaTeX commands inside single-escaped JSON [PDF:{...}]', () => {
  const llmText =
    'Here is your PDF.\n[PDF:{"filename":"algebra.pdf","title":"Algebra Formulas","content":"## Formula\\n\\n$$\\n\\boxed{x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}}\\n$$\\n\\nNote: $a \\neq 0$ and $\\theta = 90^\\circ$"}]';
  const { pdf } = extractPdfPayload(llmText);
  assert.ok(pdf, 'Expected PDF payload to be extracted');
  assert.ok(pdf.content.includes('\\boxed{'), 'Expected \\boxed to survive JSON parsing');
  assert.ok(pdf.content.includes('\\frac{'), 'Expected \\frac to survive JSON parsing');
  assert.ok(pdf.content.includes('\\neq'), 'Expected \\neq to survive JSON parsing');
  assert.ok(pdf.content.includes('\\theta'), 'Expected \\theta to survive JSON parsing');
});

test('generatePdfBuffer and generatePdfBufferFallback both produce valid binary PDFs for complex math content', async () => {
  const sample = {
    title: 'Trigonometry & Algebra',
    content: [
      '## Key Identities',
      '',
      '$$',
      'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
      '$$',
      '',
      'Pythagorean identity: $\\sin^2\\theta + \\cos^2\\theta = 1$',
    ].join('\n'),
  };

  const primaryPdf = await generatePdfBuffer(sample);
  assert.ok(primaryPdf.length > 1000, 'Primary PDF should be non-trivial');
  assert.equal(primaryPdf.subarray(0, 5).toString('utf8'), '%PDF-');

  const fallbackPdf = await generatePdfBufferFallback(sample);
  assert.ok(fallbackPdf.length > 1000, 'Fallback PDFKit PDF should be non-trivial');
  assert.equal(fallbackPdf.subarray(0, 5).toString('utf8'), '%PDF-');
});
