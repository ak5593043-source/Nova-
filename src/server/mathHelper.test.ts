import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeMathTask,
  selectMathPreferredModel,
  buildMathSolutionMandate,
} from './mathHelper.ts';

describe('mathHelper detection, model routing, and precision mandate', () => {
  it('detects English, Hindi, and Hinglish math problems accurately', () => {
    const quad = analyzeMathTask([{ role: 'user', content: 'Solve 2x^2 - 5x + 3 = 0 step by step' }]);
    assert.equal(quad.isMath, true);
    assert.equal(quad.topic, 'algebra');
    assert.ok(quad.recommendedTemperature <= 0.15);

    const hindi = analyzeMathTask([{ role: 'user', content: 'समीकरण x^2 - 7x + 12 = 0 को हल करो' }]);
    assert.equal(hindi.isMath, true);

    const calc = analyzeMathTask([{ role: 'user', content: 'Find the integral of x^2 sin(x) dx' }]);
    assert.equal(calc.isMath, true);
    assert.equal(calc.isComplexMath, true);
    assert.equal(calc.topic, 'calculus');
    assert.equal(calc.recommendedTemperature, 0.1);

    const casual = analyzeMathTask([{ role: 'user', content: 'Hello NOVA, how are you today?' }]);
    assert.equal(casual.isMath, false);
    assert.equal(casual.topic, 'none');
  });

  it('upgrades weak 8B models to strong reasoning models on math questions', () => {
    const complex = analyzeMathTask([{ role: 'user', content: 'Prove that sin^2(x) + cos^2(x) = 1' }]);
    assert.equal(selectMathPreferredModel('llama-3.1-8b-instant', complex), 'openai/gpt-oss-120b');
    assert.equal(selectMathPreferredModel('gemini-4-hydrogen', complex), 'gemini-4-hydrogen');

    const basic = analyzeMathTask([{ role: 'user', content: 'Find 15% of 240' }]);
    assert.equal(selectMathPreferredModel('llama-3.1-8b-instant', basic), 'llama-3.3-70b-versatile');
  });

  it('builds a non-empty step-by-step verification mandate for math prompts', () => {
    const analysis = analyzeMathTask([{ role: 'user', content: 'Solve 3x + 7 = 22' }]);
    const mandate = buildMathSolutionMandate(analysis);
    assert.ok(mandate.includes('STRICT MATHEMATICS ACCURACY'));
    assert.ok(mandate.includes('\\boxed'));
  });
});
