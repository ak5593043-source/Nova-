import test from 'node:test';
import assert from 'node:assert/strict';
import { computeOrbDynamics, evaluateHarmonicRadius } from './novaOrbMath.ts';

test('computeOrbDynamics scales reactivity monotonically with live audio level', () => {
  const quietSpeak = computeOrbDynamics('speaking', 0);
  const loudSpeak = computeOrbDynamics('speaking', 0.9);
  assert.ok(loudSpeak.scale > quietSpeak.scale);
  assert.ok(loudSpeak.wobbleAmp > quietSpeak.wobbleAmp);
  assert.ok(loudSpeak.ringExpand > quietSpeak.ringExpand);

  const idle = computeOrbDynamics('idle', 0);
  assert.equal(idle.scale, 1);
  assert.ok(idle.wobbleAmp < quietSpeak.wobbleAmp);

  // Clamps out-of-range or NaN levels safely
  const clamped = computeOrbDynamics('listening', Number.NaN);
  assert.equal(clamped.scale, 1);
});

test('evaluateHarmonicRadius stays smooth, positive, and bounded across full circle', () => {
  const base = 85;
  for (let i = 0; i <= 36; i++) {
    const theta = (i / 36) * Math.PI * 2;
    const r = evaluateHarmonicRadius(base, theta, 1.5, 0.14, 1);
    assert.ok(Number.isFinite(r));
    assert.ok(r >= base * 0.55 && r <= base * 1.25);
  }
});
