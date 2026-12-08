import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeEducationalSvg,
  parseChartJsSpec,
  cleanMermaidSource,
} from './visualSanitizer.ts';

describe('visualSanitizer — XSS-hardened SVG, Chart.js & Mermaid validation', () => {
  it('strips <script>, event handlers, foreignObject, external <image>, and javascript: hrefs from SVG', () => {
    const maliciousSvg = `<svg viewBox="0 0 400 200" onload="alert(1)">
      <script>window.pwned = true;</script>
      <foreignObject width="100" height="100"><body xmlns="http://www.w3.org/1999/xhtml"><img src=x onerror=alert(2)></body></foreignObject>
      <image href="https://evil.example/tracker.png" width="50" height="50" />
      <a href="javascript:alert(3)"><rect x="10" y="10" width="80" height="40" onclick="steal()" fill="#3b82f6" /></a>
      <text x="50" y="35" fill="#ffffff">Nucleus</text>
    </svg>`;

    const sanitized = sanitizeEducationalSvg(maliciousSvg);
    assert.ok(sanitized, 'Should preserve valid SVG skeleton after sanitizing');
    assert.ok(!/<script/i.test(sanitized));
    assert.ok(!/foreignObject/i.test(sanitized));
    assert.ok(!/onload|onclick|onerror/i.test(sanitized));
    assert.ok(!/javascript:/i.test(sanitized));
    assert.ok(!/evil\.example/i.test(sanitized));
    assert.ok(sanitized.includes('Nucleus'));
    assert.ok(sanitized.includes('viewBox="0 0 400 200"'));
  });

  it('adds xmlns and viewBox cleanly to valid educational SVG diagrams', () => {
    const cleanSvg = `<svg width="640" height="360"><circle cx="320" cy="180" r="90" fill="#2563eb"/><text x="320" y="185">Cell</text></svg>`;
    const sanitized = sanitizeEducationalSvg(cleanSvg);
    assert.ok(sanitized);
    assert.ok(sanitized.includes('xmlns="http://www.w3.org/2000/svg"'));
    assert.ok(sanitized.includes('viewBox="0 0 640 360"'));
    assert.ok(sanitized.includes('Cell'));
  });

  it('rejects incomplete or non-SVG strings cleanly', () => {
    assert.equal(sanitizeEducationalSvg('<svg><rect x="0"'), null);
    assert.equal(sanitizeEducationalSvg('plain text without svg'), null);
  });

  it('validates clean Chart.js JSON specs and rejects unsupported chart types or invalid JSON', () => {
    const spec = parseChartJsSpec(
      JSON.stringify({
        type: 'line',
        title: 'Velocity vs Time',
        xLabel: 'Time (s)',
        yLabel: 'Velocity (m/s)',
        labels: ['0', '1', '2', '3'],
        datasets: [
          {
            label: 'v = u + at',
            data: [0, 9.8, 19.6, 29.4],
            borderColor: '#3b82f6',
          },
        ],
      })
    );
    assert.ok(spec);
    assert.equal(spec.type, 'line');
    assert.equal(spec.title, 'Velocity vs Time');
    assert.deepEqual(spec.labels, ['0', '1', '2', '3']);
    assert.deepEqual(spec.datasets[0].data, [0, 9.8, 19.6, 29.4]);

    assert.equal(parseChartJsSpec('{"type":"evil","datasets":[{"data":[1]}]}'), null);
    assert.equal(parseChartJsSpec('{broken json'), null);
  });

  it('cleans Mermaid diagram source safely', () => {
    const cleaned = cleanMermaidSource('```mermaid\nflowchart TD\n  A[Start] --> B[End]\n<script>alert(1)</script>\n```');
    assert.equal(cleaned, 'flowchart TD\n  A[Start] --> B[End]');
  });
});
