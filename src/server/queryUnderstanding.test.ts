import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeQueryUnderstanding,
  buildCompleteAnswerDirective,
  deriveConversationTopicTitle,
} from './queryUnderstanding.ts';
import { extractInstantTopicTitle, isGenericConversationTitle } from '../utils/chatTopicTitle.ts';

describe('NOVA 2.0 Advanced Query Understanding, Curriculum & Topic Naming', () => {
  it('identifies NCERT Class 12 Physics Chapter 12 accurately as Atoms (never Electromagnetic Induction)', () => {
    const result = analyzeQueryUnderstanding([
      { role: 'user', content: 'Class 12 Physics Chapter 12 explain karo' },
    ]);

    assert.equal(result.intent, 'educational');
    assert.equal(result.academic.classLevel, 'Class 12');
    assert.equal(result.academic.subject, 'Physics');
    assert.equal(result.academic.chapterNumber, 12);
    assert.equal(result.academic.verifiedChapterTitle, 'Atoms');
    assert.equal(result.needsClarification, false);

    const directive = buildCompleteAnswerDirective(result);
    assert.ok(directive.includes('Atoms'));
    assert.ok(directive.includes('NEVER confuse this with any other chapter'));

    const title = deriveConversationTopicTitle([
      { role: 'user', content: 'Class 12 Physics Chapter 12 explain karo' },
    ]);
    assert.equal(title, 'Class 12 Physics: Atoms');
  });

  it('resolves follow-up questions using prior conversation topic context', () => {
    const result = analyzeQueryUnderstanding([
      { role: 'user', content: 'Atoms chapter samjhao' },
      { role: 'assistant', content: 'Atoms chapter covers Rutherford model, Bohr model, atomic spectra...' },
      { role: 'user', content: 'Neutron kisne discover kiya?' },
    ]);

    assert.equal(result.isFollowUp, true);
    assert.ok(result.resolvedContextTopic);
    assert.ok(result.resolvedContextTopic!.toLowerCase().includes('atoms'));

    const directive = buildCompleteAnswerDirective(result);
    assert.ok(directive.includes('CONVERSATION CONTEXT CONTINUITY (ACTIVE)'));
  });

  it('asks one short clarification when chapter number is given without subject or class', () => {
    const ambiguous = analyzeQueryUnderstanding([
      { role: 'user', content: 'Chapter 12 explain karo' },
    ]);

    assert.equal(ambiguous.needsClarification, true);
    assert.ok(ambiguous.clarificationHint && ambiguous.clarificationHint.length > 10);
  });

  it('activates automatic deep research & official portals for voter list queries without fabricating records', () => {
    const voter = analyzeQueryUnderstanding([
      { role: 'user', content: 'Bihar Patna Danapur block village voter list 2025 check karna hai' },
    ]);

    assert.equal(voter.voter.isVoterList, true);
    assert.equal(voter.isGovernmentInfo, true);
    assert.equal(voter.shouldAutoDeepResearch, true);
    assert.equal(voter.voter.state, 'Bihar');
    assert.equal(voter.voter.year, '2025');
    assert.ok(voter.voter.officialPortals.some((p) => p.url.includes('voters.eci.gov.in')));
    assert.ok(voter.voter.officialPortals.some((p) => p.url.includes('ceobihar.nic.in')));

    const directive = buildCompleteAnswerDirective(voter);
    assert.ok(directive.includes('STRICT ANTI-HALLUCINATION RULE'));
    assert.ok(directive.includes('voters.eci.gov.in'));
  });

  it('names chats by real conversation topic instead of generic greetings or raw first messages', () => {
    assert.equal(
      deriveConversationTopicTitle([{ role: 'user', content: 'Hi' }]),
      null
    );
    assert.equal(extractInstantTopicTitle('Hello bhai kaise ho'), 'New Conversation');
    assert.equal(isGenericConversationTitle('New Conversation'), true);

    const atomsTitle = extractInstantTopicTitle('Class 12 Physics Chapter 12 explain karo');
    assert.equal(atomsTitle, 'Class 12 Physics: Atoms');

    const followUpTopicTitle = deriveConversationTopicTitle([
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello! How can I help you today?' },
      { role: 'user', content: 'React useEffect cleanup aur memory leak kaise fix kare?' },
    ]);
    assert.ok(followUpTopicTitle && !isGenericConversationTitle(followUpTopicTitle));
    assert.ok(followUpTopicTitle!.toLowerCase().includes('react'));
  });
});
