import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractPromptBoxesPayload,
  stripPromptBoxTags,
  NEXUS_JARVIS_PRIME_MASTER_PROMPT,
} from './promptBoxParser.ts';

test('extractPromptBoxesPayload parses [PROMPT_BOX:{...}] cleanly and strips tag from cleanText', () => {
  const raw =
    'Here is your ready-to-copy Master Prompt.\n\n[PROMPT_BOX:{"title":"NEXUS-JARVIS PRIME — MASTER PROMPT","subtitle":"Complete system instructions · Universal AI · Family & Personal Assistant","ctaLabel":"Copy Complete Master Prompt","content":"You are NEXUS-JARVIS PRIME.\\n## **CORE IDENTITY**\\n- **Important:** Adapt to every user."}]';

  const { cleanText, promptBoxes } = extractPromptBoxesPayload(raw);

  assert.equal(cleanText, 'Here is your ready-to-copy Master Prompt.');
  assert.equal(promptBoxes.length, 1);
  assert.equal(promptBoxes[0].title, 'NEXUS-JARVIS PRIME — MASTER PROMPT');
  assert.equal(promptBoxes[0].ctaLabel, 'Copy Complete Master Prompt');
  assert.equal(promptBoxes[0].statusLabel, 'Ready to copy');
  assert.equal(promptBoxes[0].kind, 'master_prompt');
  assert.ok(promptBoxes[0].content.includes('## **CORE IDENTITY**'));
  assert.ok(promptBoxes[0].content.includes('\n'));
});

test('extractPromptBoxesPayload hides partial streaming [PROMPT_BOX:... tail so raw JSON never flashes', () => {
  const streaming =
    'Preparing your master prompt now.\n[PROMPT_BOX:{"title":"NEXUS-JARVIS PRIME","content":"You are an advanced';

  const { cleanText, promptBoxes } = extractPromptBoxesPayload(streaming);

  assert.equal(cleanText, 'Preparing your master prompt now.');
  assert.equal(promptBoxes.length, 0);
});

test('extractPromptBoxesPayload converts fenced ```prompt and ```master-prompt blocks into interactive cards', () => {
  const raw = `Use this prompt anytime:

\`\`\`master-prompt NEXUS-JARVIS PRIME — MASTER PROMPT | Complete system instructions · Universal AI
You are NEXUS-JARVIS PRIME.
## **MAIN HEADLINE**
- **Important:** Always be accurate.
\`\`\`
`;

  const { cleanText, promptBoxes } = extractPromptBoxesPayload(raw);

  assert.equal(cleanText, 'Use this prompt anytime:');
  assert.equal(promptBoxes.length, 1);
  assert.equal(promptBoxes[0].title, 'NEXUS-JARVIS PRIME — MASTER PROMPT');
  assert.equal(promptBoxes[0].subtitle, 'Complete system instructions · Universal AI');
  assert.equal(promptBoxes[0].ctaLabel, 'Copy Complete Master Prompt');
  assert.ok(promptBoxes[0].content.includes('**Important:**'));
});

test('stripPromptBoxTags removes complete and incomplete prompt box tags for speech synthesis', () => {
  const complete =
    'Your prompt is ready.\n[PROMPT_BOX:{"title":"Test","content":"Secret JSON {nested}"}]';
  const partial = 'Working on it.\n[PROMPT_BOX:{"title":"Incomplete';

  assert.equal(stripPromptBoxTags(complete), 'Your prompt is ready.');
  assert.equal(stripPromptBoxTags(partial), 'Working on it.');
});

test('NEXUS_JARVIS_PRIME_MASTER_PROMPT contains core universal assistant pillars and bold formatting rules', () => {
  assert.ok(NEXUS_JARVIS_PRIME_MASTER_PROMPT.includes('NEXUS-JARVIS PRIME'));
  assert.ok(NEXUS_JARVIS_PRIME_MASTER_PROMPT.includes('UNIVERSAL PERSONALIZATION'));
  assert.ok(NEXUS_JARVIS_PRIME_MASTER_PROMPT.includes('SMART MEMORY 2.0'));
  assert.ok(NEXUS_JARVIS_PRIME_MASTER_PROMPT.includes('Bold Main Headlines'));
});
