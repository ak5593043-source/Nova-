import test from 'node:test';
import assert from 'node:assert/strict';
import {
  tryEvaluateOfflineMath,
  generateSmartOfflineFallback,
  OFFLINE_ENGINE_CATALOG,
  DEFAULT_OFFLINE_MODEL_ID,
  getOfflineEngineSpec,
} from './offlineAiEngine.ts';

test('OFFLINE_ENGINE_CATALOG provides 3 verified free downloadable offline engines with Qwen 2.5 1.5B Pro as default', () => {
  assert.equal(OFFLINE_ENGINE_CATALOG.length, 3);
  assert.equal(DEFAULT_OFFLINE_MODEL_ID, 'onnx-community/Qwen2.5-1.5B-Instruct');
  const ids = OFFLINE_ENGINE_CATALOG.map((e) => e.id);
  assert.ok(ids.includes('onnx-community/Qwen2.5-1.5B-Instruct'));
  assert.ok(ids.includes('HuggingFaceTB/SmolLM2-1.7B-Instruct'));
  assert.ok(ids.includes('onnx-community/Qwen2.5-0.5B-Instruct'));
  assert.equal(getOfflineEngineSpec('unknown-id').id, DEFAULT_OFFLINE_MODEL_ID);
});

test('tryEvaluateOfflineMath evaluates arithmetic, percentages, roots, and unit conversions safely', () => {
  assert.equal(tryEvaluateOfflineMath('25 * 48 + 10'), '**25 * 48 + 10 = 1210**');
  assert.equal(tryEvaluateOfflineMath('15% of 2000'), '**15% of 2000 = 300**');
  assert.equal(tryEvaluateOfflineMath('2000 ka 10%'), '**2000 ka 10% = 200**');
  assert.equal(tryEvaluateOfflineMath('sqrt(144)'), '**√144 = 12**');
  assert.match(tryEvaluateOfflineMath('10 km to miles') || '', /6\.214 miles/);
  assert.match(tryEvaluateOfflineMath('100 C to F') || '', /212\.00°F/);
  assert.equal(tryEvaluateOfflineMath('hello how are you'), null);
});

test('generateSmartOfflineFallback respects NOVA vs Jarvis persona, Sir vs Jagjit addressing, and Smart Memory', () => {
  const femaleReply = generateSmartOfflineFallback({
    userText: 'aaj bahut udas lag raha hai',
    characterId: 'jarvis-female',
    addressUserAs: 'name',
  });
  assert.match(femaleReply, /Jagjit/);
  assert.match(femaleReply, /sun rahi hoon/i);

  const maleSirReply = generateSmartOfflineFallback({
    userText: 'hello kaise ho',
    characterId: 'jarvis-male',
    addressUserAs: 'sir',
  });
  assert.match(maleSirReply, /Sir/);
  assert.match(maleSirReply, /Jarvis/);

  const memReply = generateSmartOfflineFallback({
    userText: 'mere bare mein kya yaad hai',
    characterId: 'jarvis-female',
    addressUserAs: 'name',
    memories: ['[project] Building NOVA Android AI App'],
  });
  assert.match(memReply, /Building NOVA Android AI App/);
});
