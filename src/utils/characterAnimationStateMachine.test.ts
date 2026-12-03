import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveAutomaticAnimationState,
  detectHappyInteraction,
  detectCharacterEmotion,
} from './characterAnimationStateMachine.ts';
import { getCharacterEmotionConfig } from '../types/character.ts';

describe('characterAnimationStateMachine', () => {
  it('follows strict 7-state automatic priority order', () => {
    assert.equal(
      resolveAutomaticAnimationState({
        isSwitching: true,
        isSpeaking: true,
        isThinking: true,
        isListening: true,
        happyActive: true,
        returningToIdle: true,
      }),
      'CHARACTER_SWITCH'
    );

    assert.equal(
      resolveAutomaticAnimationState({
        isSwitching: false,
        isSpeaking: true,
        isThinking: true,
        isListening: true,
        happyActive: true,
        returningToIdle: false,
      }),
      'SPEAKING'
    );

    assert.equal(
      resolveAutomaticAnimationState({
        isSwitching: false,
        isSpeaking: false,
        isThinking: true,
        isListening: true,
        happyActive: false,
        returningToIdle: false,
      }),
      'LISTENING'
    );

    assert.equal(
      resolveAutomaticAnimationState({
        isSwitching: false,
        isSpeaking: false,
        isThinking: true,
        isListening: false,
        happyActive: false,
        returningToIdle: false,
      }),
      'THINKING'
    );

    assert.equal(
      resolveAutomaticAnimationState({
        isSwitching: false,
        isSpeaking: false,
        isThinking: false,
        isListening: false,
        happyActive: true,
        returningToIdle: false,
      }),
      'HAPPY'
    );

    assert.equal(
      resolveAutomaticAnimationState({
        isSwitching: false,
        isSpeaking: false,
        isThinking: false,
        isListening: false,
        happyActive: false,
        returningToIdle: true,
      }),
      'IDLE_RETURN'
    );

    assert.equal(
      resolveAutomaticAnimationState({
        isSwitching: false,
        isSpeaking: false,
        isThinking: false,
        isListening: false,
        happyActive: false,
        returningToIdle: false,
      }),
      'IDLE'
    );
  });

  it('detects warm / positive Hindi, Hinglish, and English turns for HAPPY state', () => {
    assert.equal(detectHappyInteraction('Thank you so much!', 'You are welcome!'), true);
    assert.equal(detectHappyInteraction('Shukriya bhai mast kaam kiya', 'Khushi hui madad karke'), true);
    assert.equal(detectHappyInteraction('Explain TCP/IP packet headers', 'TCP headers contain...'), false);
  });

  it('detects empathetic, excited, curious, focused, and calm emotions across Hindi/Hinglish/English', () => {
    assert.equal(
      detectCharacterEmotion({ userText: 'Aaj bahut udaas aur thak gaya hoon', animationState: 'IDLE' }),
      'empathetic'
    );
    assert.equal(
      detectCharacterEmotion({ userText: 'Wow kamaal zabardast idea hai!', animationState: 'IDLE' }),
      'excited'
    );
    assert.equal(
      detectCharacterEmotion({ userText: 'How does a black hole bend light?', animationState: 'IDLE' }),
      'curious'
    );
    assert.equal(
      detectCharacterEmotion({ userText: 'Analyze this code', animationState: 'THINKING' }),
      'focused'
    );
    assert.equal(
      detectCharacterEmotion({ userText: '', animationState: 'IDLE', emotionalMode: false }),
      'calm'
    );
  });

  it('provides distinct emotional visual & personality signatures for Male vs Female companions', () => {
    const maleCalm = getCharacterEmotionConfig('jarvis-male', 'calm');
    const femaleCalm = getCharacterEmotionConfig('jarvis-female', 'calm');
    assert.notEqual(maleCalm.label, femaleCalm.label);
    assert.notEqual(maleCalm.primaryHex, femaleCalm.primaryHex);

    const maleEmp = getCharacterEmotionConfig('jarvis-male', 'empathetic');
    const femaleEmp = getCharacterEmotionConfig('jarvis-female', 'empathetic');
    assert.notEqual(maleEmp.label, femaleEmp.label);
    assert.notEqual(maleEmp.secondaryHex, femaleEmp.secondaryHex);
    assert.notEqual(Math.sign(maleEmp.headTilt), Math.sign(femaleEmp.headTilt));
  });
});
