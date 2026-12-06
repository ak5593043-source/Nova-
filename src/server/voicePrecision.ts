/**
 * Auto Voice Precision Engine
 * Automatically repairs phonetically misheard Hindi, Hinglish, and English speech-to-text transcripts
 * before displaying or sending them to NOVA 2.1 Pro.
 */

const DETERMINISTIC_VOICE_FIXES: Array<[RegExp, string]> = [
  [/\b(?:jarvish|jarvis\s+ai|charvis|garvis|jarves)\b/gi, 'Jarvis'],
  [/\b(?:nobah|nowa|no\s+va|noba)\b/gi, 'NOVA'],
  [/\b(?:11\s*labs?|eleven\s*lab)\b/gi, 'ElevenLabs'],
  [/\b(?:fire\s*base|fair\s*base)\b/gi, 'Firebase'],
  [/\b(?:git\s*hub|get\s*hub)\b/gi, 'GitHub'],
  [/\b(?:chat\s*gbt|chat\s*g\s*p\s*t)\b/gi, 'ChatGPT'],
  [/\b(?:whats?\s*up\s+app|watsapp|whatsap)\b/gi, 'WhatsApp'],
  [/\b(?:you\s*tube)\b/gi, 'YouTube'],
  [/\b(?:pythan|paithan)\b/gi, 'Python'],
  [/\b(?:presizing|presising|pre\s*sizing|presizion)\b/gi, 'precision'],
  [/\b(?:aallaw|alaw|alaau)\b/gi, 'allow'],
  [/\b(?:prewiv|prevew|priview)\b/gi, 'preview'],
  [/\b(?:key\s*bord|kibord|keybord)\b/gi, 'keyboard'],
  [/\b(?:of\s*line|off\s*line)\b/gi, 'offline'],
  [/\b(?:on\s*line)\b/gi, 'online'],
];

/**
 * Fast local deterministic cleanup for obvious ASR phonetic slips, stutters, and spacing.
 */
export function applyLocalVoicePrecision(rawText: string): string {
  let text = String(rawText || '')
    .replace(/\u200B/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) return '';

  // Collapse 3+ consecutive identical words caused by mic stutter (e.g. "haan haan haan" -> "haan")
  text = text.replace(/\b(\S+)(?:\s+\1){2,}\b/gi, '$1');

  for (const [pattern, replacement] of DETERMINISTIC_VOICE_FIXES) {
    text = text.replace(pattern, replacement);
  }

  return text.replace(/\s+([,?.!।])/g, '$1').replace(/\s+/g, ' ').trim();
}

function isSafePrecisionOutput(original: string, candidate: string): boolean {
  const cleaned = candidate.trim();
  if (!cleaned) return false;
  // Reject if the model tried to answer the prompt instead of editing the transcript
  if (/^(sure|here is|corrected|the corrected|transcript:|output:|i understand|as an ai)/i.test(cleaned)) {
    return false;
  }
  // Reject runaway expansions (transcript repair should stay close in length to original)
  if (cleaned.length > Math.max(original.length * 2.1 + 24, 60)) {
    return false;
  }
  // Reject if candidate dropped almost everything from a multi-word sentence
  if (original.length >= 16 && cleaned.length < original.length * 0.35) {
    return false;
  }
  return true;
}

function stripWrappingQuotes(text: string): string {
  const t = text.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1).trim();
  }
  return t;
}

export interface VoicePrecisionOptions {
  rawText: string;
  language?: string;
  groq?: any;
  gemini?: any;
}

export interface VoicePrecisionResult {
  text: string;
  rawText: string;
  precisionApplied: boolean;
}

/**
 * Context-aware AI Voice Precision repair pass:
 * Repairs badly misheard Hinglish, Hindi, and English ASR words using sentence context
 * while preserving the user's exact language and intent.
 */
export async function refineVoiceTranscriptWithAI({
  rawText,
  language,
  groq,
  gemini,
}: VoicePrecisionOptions): Promise<VoicePrecisionResult> {
  const localFixed = applyLocalVoicePrecision(rawText);
  if (!localFixed || localFixed.length < 4) {
    return {
      text: localFixed,
      rawText: String(rawText || '').trim(),
      precisionApplied: localFixed !== String(rawText || '').trim(),
    };
  }

  const systemInstruction = `You are NOVA Auto Voice Precision — a strict speech-to-text transcript corrector for Indian speakers (Hindi, Hinglish, and English).
Phone speech recognition often mishears words phonetically or garbles homophones.
Your ONLY job is to edit obvious speech-recognition mistakes so the transcript reads accurately as what the speaker clearly meant to say.

STRICT RULES:
1. Keep the EXACT same language and script as the speaker (if Hinglish, keep Hinglish; if Devanagari Hindi, keep Hindi; if English, keep English). NEVER translate.
2. NEVER answer the user's question, NEVER add explanations, NEVER add prefixes or quotes.
3. Preserve names and terms accurately (NOVA, Tara, Jarvis, Jagjit, Firebase, ElevenLabs, GitHub, Android, Python, etc.).
4. If the transcript is already clear and accurate, return it unchanged.
5. Output ONLY the cleaned transcript text.`;

  const userPrompt = `Language hint: ${language || 'auto (Hindi/Hinglish/English)'}\nRaw speech transcript:\n${localFixed}`;

  // Priority #1: Ultra-fast Groq Llama 3.1 8B Instant (~150-300ms)
  if (groq) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2400);
      try {
        const completion = await groq.chat.completions.create(
          {
            model: 'llama-3.1-8b-instant',
            temperature: 0.05,
            max_tokens: Math.min(320, Math.max(80, Math.ceil(localFixed.length * 1.5))),
            messages: [
              { role: 'system', content: systemInstruction },
              { role: 'user', content: userPrompt },
            ],
          },
          { signal: controller.signal }
        );
        const candidate = stripWrappingQuotes(completion?.choices?.[0]?.message?.content || '');
        if (isSafePrecisionOutput(localFixed, candidate)) {
          const finalCleaned = applyLocalVoicePrecision(candidate);
          return {
            text: finalCleaned,
            rawText: String(rawText || '').trim(),
            precisionApplied: true,
          };
        }
      } finally {
        clearTimeout(timeoutId);
      }
    } catch {
      // Fall through to Gemini or deterministic local cleanup
    }
  }

  // Priority #2: Gemini 2.5 Flash fallback
  if (gemini) {
    try {
      const result = await gemini.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: `${systemInstruction}\n\n${userPrompt}`,
        config: {
          temperature: 0.05,
          maxOutputTokens: Math.min(320, Math.max(80, Math.ceil(localFixed.length * 1.5))),
        },
      });
      const candidate = stripWrappingQuotes(result?.text || '');
      if (isSafePrecisionOutput(localFixed, candidate)) {
        const finalCleaned = applyLocalVoicePrecision(candidate);
        return {
          text: finalCleaned,
          rawText: String(rawText || '').trim(),
          precisionApplied: true,
        };
      }
    } catch {
      // Fall through cleanly to local cleanup
    }
  }

  return {
    text: localFixed,
    rawText: String(rawText || '').trim(),
    precisionApplied: localFixed !== String(rawText || '').trim(),
  };
}
