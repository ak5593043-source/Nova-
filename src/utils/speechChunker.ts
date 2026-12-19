/**
 * Shared text sanitization and smart chunking utilities for continuous,
 * zero-truncation speech playback across short and very long replies.
 */

export interface SpeechSplitOptions {
  /** Max characters for the very first chunk so speech starts fast. */
  firstChunkMaxChars?: number;
  /** Max characters for subsequent chunks so synthesis stays fast & reliable. */
  maxChunkChars?: number;
}

const DEFAULT_FIRST_CHUNK_MAX_CHARS = 340;
const DEFAULT_MAX_CHUNK_MAX_CHARS = 420;

/**
 * Strips non-vocalizable protocol tags, markdown syntax, code fences, and URLs
 * while preserving paragraph/line pauses so long replies split on natural boundaries.
 */
export function sanitizeSpeechText(rawText: string): string {
  if (!rawText || typeof rawText !== 'string') return '';

  return rawText
    // Closed protocol tags anywhere in the message (never swallow subsequent reply text!)
    .replace(/\[PROMPT_BOX:\s*\{[\s\S]*?\}\s*\]/gi, ' ')
    .replace(/\[DAILY_ACTION:\s*\{[\s\S]*?\}\s*\]/gi, ' ')
    .replace(/\[ACTION:\s*\{[\s\S]*?\}\s*\]/gi, ' ')
    .replace(/\[PDF:\s*\{[\s\S]*?\}\s*\]/gi, ' ')
    .replace(/\[FOLLOWUPS:\s*\[[\s\S]*?\]\s*\]/gi, ' ')
    // Unclosed trailing protocol tags (e.g. mid-stream or truncated output)
    .replace(/\[PROMPT_BOX:\s*\{[\s\S]*$/gi, ' ')
    .replace(/\[DAILY_ACTION:\s*\{[\s\S]*$/gi, ' ')
    .replace(/\[ACTION:\s*\{[\s\S]*$/gi, ' ')
    .replace(/\[PDF:\s*\{[\s\S]*$/gi, ' ')
    .replace(/\[FOLLOWUPS:\s*\[[\s\S]*$/gi, ' ')
    // Code blocks, inline code, LaTeX, links, markdown symbols
    .replace(/```[\s\S]*?```/g, ' code snippet ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\$\$[\s\S]*?\$\$/g, ' formula ')
    .replace(/\$([^$]+)\$/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[*#_~>|]/g, ' ')
    // Preserve paragraph and bullet breaks as natural spoken pauses before collapsing whitespace
    .replace(/\r\n/g, '\n')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n+\s*[-•]\s+/g, '. ')
    .replace(/\n+/g, ', ')
    .replace(/([.!?।])\s*\./g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;!?।])/g, '$1')
    .trim();
}

function splitLongPieceByWords(text: string, maxChars: number): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];

  const words = trimmed.split(/\s+/);
  const parts: string[] = [];
  let current = '';

  for (const word of words) {
    if (!word) continue;
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
      continue;
    }

    if (current) {
      parts.push(current);
      current = '';
    }

    if (word.length <= maxChars) {
      current = word;
    } else {
      // Last-resort split for an unbroken token longer than maxChars
      for (let i = 0; i < word.length; i += maxChars) {
        const slice = word.slice(i, i + maxChars).trim();
        if (!slice) continue;
        if (i + maxChars >= word.length) {
          current = slice;
        } else {
          parts.push(slice);
        }
      }
    }
  }

  if (current) parts.push(current);
  return parts;
}

function splitIntoClauses(sentence: string, maxChars: number): string[] {
  const trimmed = sentence.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];

  const rawClauses = trimmed.match(/[^,;:—–]+[,;:—–]*/g) || [trimmed];
  const result: string[] = [];
  let current = '';

  for (const rawClause of rawClauses) {
    const clause = rawClause.trim();
    if (!clause) continue;

    if (clause.length > maxChars) {
      if (current) {
        result.push(current);
        current = '';
      }
      result.push(...splitLongPieceByWords(clause, maxChars));
      continue;
    }

    const candidate = current ? `${current} ${clause}` : clause;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) result.push(current);
      current = clause;
    }
  }

  if (current) result.push(current);
  return result;
}

/**
 * Splits text of ANY length into natural, sentence/clause-bounded speech chunks
 * with ZERO truncation and ZERO dropped words.
 */
export function splitTextForSpeech(
  rawText: string,
  options: SpeechSplitOptions = {}
): string[] {
  const cleaned = sanitizeSpeechText(rawText);
  if (!cleaned) return [];

  const firstMax = Math.max(40, options.firstChunkMaxChars ?? DEFAULT_FIRST_CHUNK_MAX_CHARS);
  const laterMax = Math.max(40, options.maxChunkChars ?? DEFAULT_MAX_CHUNK_MAX_CHARS);

  if (cleaned.length <= firstMax) {
    return [cleaned];
  }

  const rawSentences = cleaned.match(/[^.!?।]+[.!?।]*/g) || [cleaned];
  const chunks: string[] = [];
  let current = '';

  const getCurrentLimit = () => (chunks.length === 0 ? firstMax : laterMax);

  for (const rawSentence of rawSentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;

    const limit = getCurrentLimit();

    if (sentence.length > limit) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      const nextLimit = getCurrentLimit();
      const subParts = splitIntoClauses(sentence, nextLimit);
      for (const part of subParts) {
        if (!current) {
          current = part;
        } else if (`${current} ${part}`.length <= getCurrentLimit()) {
          current = `${current} ${part}`;
        } else {
          chunks.push(current);
          current = part;
        }
      }
      continue;
    }

    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length <= limit) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      current = sentence;
    }
  }

  if (current) chunks.push(current);
  return chunks.filter((c) => c.trim().length > 0);
}

const STREAM_PROTOCOL_TAG_START =
  /\[(FOLLOWUPS|ACTION|DAILY_ACTION|PDF|PROMPT_BOX)\s*:/gi;

/**
 * Finds the safe upper bound inside a streaming AI response so internal protocol
 * tags are skipped without silently stopping speech after a closed tag mid-reply.
 */
export function findSafeStreamingScanEnd(
  fullText: string,
  cursor: number,
  flushRemainder: boolean
): number {
  let scanEnd = fullText.length;

  // Check if there is an UNCLOSED protocol tag starting at or after cursor
  STREAM_PROTOCOL_TAG_START.lastIndex = Math.max(0, cursor);
  let match: RegExpExecArray | null;
  while ((match = STREAM_PROTOCOL_TAG_START.exec(fullText)) !== null) {
    const tagStart = match.index;
    const tagName = match[1].toUpperCase();
    const afterStart = fullText.slice(tagStart);
    const closedPattern =
      tagName === 'FOLLOWUPS'
        ? /^\[FOLLOWUPS:\s*\[[\s\S]*?\]\s*\]/i
        : new RegExp(`^\\[${tagName}:\\s*\\{[\\s\\S]*?\\}\\s*\\]`, 'i');
    if (!closedPattern.test(afterStart)) {
      // Unclosed tag (typically trailing JSON mid-stream) — stop before it.
      scanEnd = tagStart;
      break;
    }
    // Closed tag mid-reply! Skip past it when searching for further tags;
    // sanitizeSpeechText() will strip the closed tag while preserving all text after it.
    const closedMatch = closedPattern.exec(afterStart);
    if (closedMatch) {
      STREAM_PROTOCOL_TAG_START.lastIndex = tagStart + closedMatch[0].length;
    }
  }

  // While streaming, pause if a trailing '[' might be the start of a protocol tag
  if (!flushRemainder) {
    const openBracketIdx = fullText.lastIndexOf('[', scanEnd - 1);
    if (openBracketIdx >= cursor && scanEnd - openBracketIdx < 20) {
      const tail = fullText.slice(openBracketIdx, scanEnd);
      if (/^\[(F|FO|FOL|A|AC|ACT|D|DA|DAI|P|PD|PR|PRO)/i.test(tail)) {
        scanEnd = openBracketIdx;
      }
    }
  }

  return scanEnd;
}
