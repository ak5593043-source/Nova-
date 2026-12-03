import { CharacterId } from '../types/character.ts';

export interface CharacterSwitchIntent {
  /** Target character to switch to */
  targetCharacter: CharacterId;
  /** True if the user ONLY asked to switch characters (no extra question attached) */
  isPureSwitchCommand: boolean;
  /** Remaining question/request if the user combined switching with a prompt */
  remainingPrompt: string;
  /** Detected user language for greeting */
  languageHint: 'hi' | 'en';
}

const SWITCH_TO_FEMALE_PATTERNS: RegExp[] = [
  /\b(?:switch|change|swap|turn|shift)\s+(?:to|into)?\s*(?:the\s+)?(?:female|girl|woman|lady|nova)\s*(?:assistant|jarvis|character|avatar|ai|voice|mode)?\b/i,
  /\b(?:talk|speak)\s+(?:to|with)\s+(?:the\s+)?(?:female|girl|lady|nova)\s*(?:assistant|jarvis|character|ai)?\b/i,
  /\b(?:call|bring|summon|activate|enable|open|use)\s+(?:the\s+)?(?:female|girl|lady|nova)\s*(?:assistant|jarvis|character|ai|voice|mode)?\b/i,
  /\b(?:jarvis\s+female|female\s+jarvis|female|ladki|girl|mahila|nova)\s*(?:wale|wali|ka|ki)?\s*(?:assistant|jarvis|character|ai|voice|awaz)?\s*(?:ko\s*bulao|ko\s*lao|lao|laao|bulao|se\s*baat\s*kar\w*(?:\s*hai)?|chahiye|laga\w*|on\s*karo|karo)\b/i,
  /\b(?:ladki|female|girl|nova)\s+(?:se|wale\s+se|wali\s+se|ko)\s+(?:baat\s+kar\w*(?:\s*hai)?|bulao|lao|laao)\b/i,
  /(?:फीमेल|लड़की|नोवा)\s*(?:असिस्टेंट|जार्विस|कैरेक्टर)?\s*(?:से\s*बात|को\s*बुलाओ|लाओ|बुलाओ|ऑन\s*करो)/u,
  /\b(?:jarvis\s+female|female\s+jarvis|female\s+assistant|female\s+character|female\s+mode|female\s+ai|nova\s+mode)\b/i,
];

const SWITCH_TO_MALE_PATTERNS: RegExp[] = [
  /\b(?:switch|change|swap|turn|shift)\s+(?:to|into)?\s*(?:the\s+)?(?:male|boy|man|guy|jarvis)\s*(?:assistant|jarvis|character|avatar|ai|voice|mode)?\b/i,
  /\b(?:talk|speak)\s+(?:to|with)\s+(?:the\s+)?(?:male|boy|man|guy|jarvis)\s*(?:assistant|jarvis|character|ai)?\b/i,
  /\b(?:call|bring|summon|activate|enable|open|use)\s+(?:the\s+)?(?:male|boy|man|jarvis)\s*(?:assistant|jarvis|character|ai|voice|mode)?\b/i,
  /\b(?:jarvis\s+male|male\s+jarvis|male|ladke|ladka|boy|purush|jarvis)\s*(?:wale|wala|ka|ki)?\s*(?:assistant|jarvis|character|ai|voice|awaz)?\s*(?:ko\s*bulao|ko\s*lao|lao|laao|bulao|se\s*baat\s*kar\w*(?:\s*hai)?|chahiye|laga\w*|on\s*karo|karo)\b/i,
  /\b(?:ladke|ladka|male|boy|jarvis)\s+(?:se|wale\s+se|wala\s+se|ko)\s+(?:baat\s+kar\w*(?:\s*hai)?|bulao|lao|laao)\b/i,
  /(?:मेल|लड़के|लड़का|जार्विस)\s*(?:असिस्टेंट|जार्विस|कैरेक्टर)?\s*(?:से\s*बात|को\s*बुलाओ|लाओ|बुलाओ|ऑन\s*करो)/u,
  /\b(?:jarvis\s+male|male\s+jarvis|male\s+assistant|male\s+character|male\s+mode|male\s+ai|jarvis\s+mode)\b/i,
];

const TOGGLE_CHARACTER_PATTERNS: RegExp[] = [
  /\b(?:switch|change|swap|toggle)\s+(?:the\s+)?(?:character|assistant|avatar|ai\s+character|companion)\b/i,
  /\b(?:character|assistant|avatar)\s+(?:switch|change|badlo|badal\s*do|badal\s*de|change\s*karo|change\s*kar\s*do)\b/i,
  /\b(?:dusre|doosre|other)\s+(?:assistant|character)\s*(?:ko\s*bulao|se\s*baat\s*kar\w*|lao)\b/i,
  /(?:कैरेक्टर|असिस्टेंट)\s*(?:बदलो|चेंज\s*करो|स्विच\s*करो)/u,
];

function detectHindiOrHinglish(text: string): 'hi' | 'en' {
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (
    /\b(karni|karna|karo|bulao|baat|ladki|ladke|ladka|wale|wali|se|ko|hai|hain|badlo|badal|chahiye|dusre|doosre|mujhe|mera|aap)\b/i.test(
      text
    )
  ) {
    return 'hi';
  }
  return 'en';
}

function extractRemainingPrompt(raw: string, matchedPattern: RegExp): string {
  const stripped = raw
    .replace(matchedPattern, ' ')
    .replace(/^(?:[\s,.;:!?-]+|(?:and|aur|or|please|plz|bro|yaar|hey|hi|hello|jarvis|nova|mujhe|ab|abhi|toh|to)\b)+/gi, '')
    .replace(/(?:[\s,.;:!?-]+|(?:please|plz|hai|hain|kar\s*do|karo|yaar)\b)+$/gi, '')
    .trim();
  return stripped.length >= 6 ? stripped : '';
}

/**
 * Detects natural Hindi, Hinglish, and English voice/text commands to switch
 * between Jarvis Male and Jarvis Female without disturbing normal queries.
 */
export function detectCharacterSwitchIntent(
  rawText: string,
  currentCharacter: CharacterId
): CharacterSwitchIntent | null {
  const text = (rawText || '').trim();
  if (!text || text.length > 260) return null;

  const languageHint = detectHindiOrHinglish(text);

  for (const pattern of SWITCH_TO_FEMALE_PATTERNS) {
    if (pattern.test(text)) {
      const remainingPrompt = extractRemainingPrompt(text, pattern);
      return {
        targetCharacter: 'jarvis-female',
        isPureSwitchCommand: remainingPrompt.length === 0,
        remainingPrompt,
        languageHint,
      };
    }
  }

  for (const pattern of SWITCH_TO_MALE_PATTERNS) {
    if (pattern.test(text)) {
      const remainingPrompt = extractRemainingPrompt(text, pattern);
      return {
        targetCharacter: 'jarvis-male',
        isPureSwitchCommand: remainingPrompt.length === 0,
        remainingPrompt,
        languageHint,
      };
    }
  }

  for (const pattern of TOGGLE_CHARACTER_PATTERNS) {
    if (pattern.test(text)) {
      const remainingPrompt = extractRemainingPrompt(text, pattern);
      const nextChar: CharacterId =
        currentCharacter === 'jarvis-male' ? 'jarvis-female' : 'jarvis-male';
      return {
        targetCharacter: nextChar,
        isPureSwitchCommand: remainingPrompt.length === 0,
        remainingPrompt,
        languageHint,
      };
    }
  }

  return null;
}
