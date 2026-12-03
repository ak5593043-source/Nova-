import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { detectCharacterSwitchIntent } from './characterSwitchIntent.ts';

describe('detectCharacterSwitchIntent (Hindi / Hinglish / English)', () => {
  it('switches to Jarvis Female on natural Hinglish voice commands', () => {
    const cases = [
      'Female assistant se baat karni hai',
      'ladki wale assistant ko bulao',
      'ladki ko bulao',
      'female lao',
      'female se baat karni hai',
      'Jarvis female se baat karo',
      'ab female voice chahiye',
      'switch to female assistant',
      'girl assistant ko bulao',
    ];
    for (const input of cases) {
      const res = detectCharacterSwitchIntent(input, 'jarvis-male');
      assert.ok(res, `Expected match for: ${input}`);
      assert.equal(res.targetCharacter, 'jarvis-female');
      assert.equal(res.isPureSwitchCommand, true);
    }
  });

  it('switches to Jarvis Male on natural Hinglish & English commands', () => {
    const cases = [
      'Male assistant se baat karni hai',
      'ladke wale assistant ko bulao',
      'ladke ko bulao',
      'male lao',
      'male se baat karni hai',
      'switch to male assistant',
      'boy assistant chahiye',
      'Jarvis male se baat karo',
    ];
    for (const input of cases) {
      const res = detectCharacterSwitchIntent(input, 'jarvis-female');
      assert.ok(res, `Expected match for: ${input}`);
      assert.equal(res.targetCharacter, 'jarvis-male');
    }
  });

  it('toggles opposite character on generic character-change commands', () => {
    const toFemale = detectCharacterSwitchIntent('character change karo', 'jarvis-male');
    assert.ok(toFemale);
    assert.equal(toFemale.targetCharacter, 'jarvis-female');

    const toMale = detectCharacterSwitchIntent('switch character', 'jarvis-female');
    assert.ok(toMale);
    assert.equal(toMale.targetCharacter, 'jarvis-male');
  });

  it('preserves follow-up question when combined with a character switch request', () => {
    const res = detectCharacterSwitchIntent(
      'Female assistant se baat karni hai aur mujhe Python loops samjhao',
      'jarvis-male'
    );
    assert.ok(res);
    assert.equal(res.targetCharacter, 'jarvis-female');
    assert.equal(res.isPureSwitchCommand, false);
    assert.ok(res.remainingPrompt.toLowerCase().includes('python loops'));
  });

  it('does NOT falsely trigger on ordinary factual questions mentioning male/female', () => {
    const ordinary = [
      'What is the difference between male and female peacocks?',
      'Explain how React hooks work in TypeScript',
      'Aaj ka mausam kaisa hai?',
      'Write a poem about the ocean',
    ];
    for (const q of ordinary) {
      const res = detectCharacterSwitchIntent(q, 'jarvis-male');
      assert.equal(res, null, `Should not trigger on: ${q}`);
    }
  });
});
