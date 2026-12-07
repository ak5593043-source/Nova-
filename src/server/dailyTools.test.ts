import test from 'node:test';
import assert from 'node:assert/strict';
import { decideWebSearchNeed } from './search.ts';
import { runDeterministicDailyCalculator } from './dailyTools.ts';
import { extractDailyActionsPayload } from '../utils/dailyActionParser.ts';

test('decideWebSearchNeed auto-triggers live search for voice ID lookups, dhundhne, and daily codes', () => {
  const voiceLookup = decideWebSearchNeed('ElevenLabs Samar voice ID dhundh ke do', {
    enableWebSearch: false,
  });
  assert.equal(voiceLookup.shouldSearch, true);

  const dhundhne = decideWebSearchNeed('Samar ki voice id dhundhne me help karo', {
    enableWebSearch: false,
  });
  assert.equal(dhundhne.shouldSearch, true);

  const ifsc = decideWebSearchNeed('SBI Patna main branch IFSC code kya hai', {
    enableWebSearch: false,
  });
  assert.equal(ifsc.shouldSearch, true);
});

test('runDeterministicDailyCalculator computes exact unit conversions and EMI', () => {
  const kmToMi = runDeterministicDailyCalculator('10 km to miles');
  assert.ok(kmToMi);
  assert.equal(kmToMi?.toolName, 'unit_converter');
  assert.ok(kmToMi?.contextBlock.includes('6.2137'));

  const cToF = runDeterministicDailyCalculator('37 c to f');
  assert.ok(cToF);
  assert.ok(cToF?.contextBlock.includes('98.6'));

  const emi = runDeterministicDailyCalculator('5 lakh loan EMI at 9% for 5 years');
  assert.ok(emi);
  assert.equal(emi?.toolName, 'emi_calculator');
  assert.ok(emi?.contextBlock.includes('10,379'));
});

test('extractDailyActionsPayload parses safe daily action cards, hides streaming partials, and blocks unsafe URLs', () => {
  const text =
    'Reminder set kar diya hai!\n[DAILY_ACTION:{"type":"calendar","label":"Gym Reminder","title":"Gym","startIso":"2026-12-08T01:30:00Z"}]\n[DAILY_ACTION:{"type":"link","label":"Bad","url":"javascript:alert(1)"}]';
  const parsed = extractDailyActionsPayload(text);
  assert.equal(parsed.cleanText, 'Reminder set kar diya hai!');
  assert.equal(parsed.actions.length, 1);
  assert.equal(parsed.actions[0].type, 'calendar');

  const partial = 'Message ready:\n[DAILY_ACTION:{"type":"whatsapp","label":"Send';
  const parsedPartial = extractDailyActionsPayload(partial);
  assert.equal(parsedPartial.cleanText, 'Message ready:');
  assert.equal(parsedPartial.actions.length, 0);
});
