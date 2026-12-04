const WHISPER_SILENCE_ARTIFACTS = new Set([
  'thank you',
  'thank you.',
  'thank you!',
  'thanks',
  'thanks.',
  'thanks for watching',
  'thanks for watching.',
  'thank you for watching',
  'thank you for watching.',
  'thanks for listening',
  'thanks for listening.',
  'thank you for listening',
  'thank you for listening.',
  'subscribe',
  'like and subscribe',
  'please subscribe',
  'you',
  'you.',
  'bye',
  'bye.',
  'bye-bye',
  '...',
  '..',
  '.',
  'mbc',
  'subtitles by the amara.org community',
  'amara.org',
  'nova, jarvis, jagjit.',
  'nova, jarvis, jagjit',
  'धन्यवाद',
  'धन्यवाद।',
  'शुक्रिया',
  'शुक्रिया।',
  'देखने के लिए धन्यवाद',
  'देखने के लिए धन्यवाद।',
]);

/**
 * Strips known Whisper hallucination artifacts on silent audio clips and trims whitespace.
 */
export function sanitizeWhisperTranscript(rawText: string): string {
  const cleaned = (rawText || '')
    .replace(/\[(?:music|silence|applause|blank_audio|inaudible|laughter|noise)\]/gi, ' ')
    .replace(/\((?:music|silence|applause|inaudible|laughter|noise)\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';
  if (cleaned.length <= 1 && !/[a-zA-Z0-9\u0900-\u097F]/.test(cleaned)) {
    return '';
  }

  const lower = cleaned.toLowerCase();
  if (WHISPER_SILENCE_ARTIFACTS.has(lower)) {
    return '';
  }
  if (/^(?:subtitles by|transcribed by|captioned by|amara\.org)/i.test(lower)) {
    return '';
  }
  return cleaned;
}

/**
 * Checks verbose Whisper JSON segments to reject clips that are overwhelmingly non-speech noise.
 */
export function hasOnlySilentWhisperSegments(
  segments?: Array<{ no_speech_prob?: number; avg_logprob?: number; text?: string }>
): boolean {
  if (!Array.isArray(segments) || segments.length === 0) return false;
  return segments.every((seg) => {
    const noSpeech = typeof seg.no_speech_prob === 'number' ? seg.no_speech_prob : 0;
    const avgLogProb = typeof seg.avg_logprob === 'number' ? seg.avg_logprob : 0;
    return noSpeech >= 0.72 || (noSpeech >= 0.55 && avgLogProb <= -1.15);
  });
}

/**
 * Maps browser MediaRecorder MIME strings to clean file extensions for Whisper uploads.
 */
export function extensionForAudioMime(mimeType?: string): string {
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a') || lower.includes('aac')) return 'm4a';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  return 'webm';
}
