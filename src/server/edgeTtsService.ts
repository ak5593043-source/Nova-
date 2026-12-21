import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { detectSpeechLanguage, type SpeechEmotion, type SpeechLanguageCode } from './ttsHelper.ts';

export interface EdgeProsody {
  rate: string;
  pitch: string;
  volume: string;
}

const EDGE_VOICE_MAP: Record<SpeechLanguageCode, { female: string; male: string }> = {
  hi: {
    female: 'hi-IN-SwaraNeural',
    male: 'hi-IN-MadhurNeural',
  },
  hinglish: {
    female: 'en-IN-NeerjaExpressiveNeural',
    male: 'hi-IN-MadhurNeural',
  },
  en: {
    female: 'en-US-AvaMultilingualNeural',
    male: 'en-US-AndrewMultilingualNeural',
  },
};

export function pickEdgeNeuralVoice(
  gender: 'female' | 'male',
  language: SpeechLanguageCode
): string {
  const pair = EDGE_VOICE_MAP[language] || EDGE_VOICE_MAP.hinglish;
  return gender === 'male' ? pair.male : pair.female;
}

export function buildEdgeEmotionProsody(
  emotion: SpeechEmotion = 'neutral',
  voiceTone?: string
): EdgeProsody {
  let ratePct = 0;
  let pitchHz = 0;
  let volPct = 0;

  switch (emotion) {
    case 'excited':
      ratePct = 8;
      pitchHz = 12;
      volPct = 6;
      break;
    case 'playful':
      ratePct = 6;
      pitchHz = 10;
      volPct = 4;
      break;
    case 'warm':
      ratePct = 0;
      pitchHz = 5;
      volPct = 2;
      break;
    case 'empathetic':
      ratePct = -8;
      pitchHz = -6;
      volPct = -4;
      break;
    case 'calm':
      ratePct = -6;
      pitchHz = -4;
      volPct = -2;
      break;
    case 'curious':
      ratePct = 2;
      pitchHz = 7;
      volPct = 2;
      break;
    case 'urgent':
      ratePct = 10;
      pitchHz = 4;
      volPct = 10;
      break;
    default:
      ratePct = 0;
      pitchHz = 0;
      volPct = 0;
      break;
  }

  if (voiceTone === 'nova-calm') {
    ratePct -= 5;
    pitchHz -= 3;
  } else if (voiceTone === 'nova-expressive') {
    pitchHz += 4;
  }

  const fmt = (n: number, suffix: string) => `${n >= 0 ? '+' : ''}${n}${suffix}`;
  return {
    rate: fmt(Math.max(-25, Math.min(25, ratePct)), '%'),
    pitch: fmt(Math.max(-20, Math.min(20, pitchHz)), 'Hz'),
    volume: fmt(Math.max(-15, Math.min(15, volPct)), '%'),
  };
}

function getEdgeDisplayName(voiceId: string): string {
  switch (voiceId) {
    case 'hi-IN-SwaraNeural':
      return 'Swara Neural (Free)';
    case 'hi-IN-MadhurNeural':
      return 'Madhur Neural (Free)';
    case 'en-IN-NeerjaExpressiveNeural':
      return 'Neerja Expressive (Free)';
    case 'en-IN-PrabhatNeural':
      return 'Prabhat Neural (Free)';
    case 'en-US-AvaMultilingualNeural':
      return 'Ava Multilingual (Free)';
    case 'en-US-AndrewMultilingualNeural':
      return 'Andrew Multilingual (Free)';
    default:
      return 'Neural Voice (Free)';
  }
}

function escapeXmlForSsml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function synthesizeWithSingleVoice(
  voiceId: string,
  text: string,
  prosody: EdgeProsody,
  timeoutMs = 10000
): Promise<Buffer> {
  const tts = new MsEdgeTTS();
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    await tts.setMetadata(voiceId, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(escapeXmlForSsml(text), prosody);

    const audio = await new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      let settled = false;
      const done = (err?: Error, buf?: Buffer) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (err) reject(err);
        else resolve(buf || Buffer.alloc(0));
      };

      timer = setTimeout(() => {
        try {
          audioStream.destroy();
        } catch {}
        done(new Error('Edge Neural TTS timed out'));
      }, timeoutMs);

      audioStream.on('data', (chunk: Buffer | Uint8Array) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      audioStream.on('end', () => done(undefined, Buffer.concat(chunks)));
      audioStream.on('close', () => {
        if (chunks.length > 0) done(undefined, Buffer.concat(chunks));
      });
      audioStream.on('error', (err: Error) => done(err));
    });

    if (audio.length < 256) {
      throw new Error('Edge Neural TTS returned empty audio');
    }
    return audio;
  } finally {
    if (timer) clearTimeout(timer);
    try {
      tts.close();
    } catch {}
  }
}

/**
 * Free, unlimited, key-less expressive Neural TTS fallback powered by Microsoft Edge Neural Voices.
 * Automatically activates when ElevenLabs is missing a key, hits free-tier quota, or fails.
 */
export async function synthesizeEdgeNeuralSpeech(params: {
  text: string;
  gender: 'female' | 'male';
  emotion?: SpeechEmotion;
  voiceTone?: string;
}): Promise<
  | {
      ok: true;
      audio: Buffer;
      format: 'audio/mpeg';
      provider: 'edge-neural';
      model: 'msedge-neural';
      engineVoice: string;
      displayLabel: string;
    }
  | {
      ok: false;
      code: 'edge_tts_error';
      message: string;
    }
> {
  const language = detectSpeechLanguage(params.text);
  const primary = pickEdgeNeuralVoice(params.gender, language);
  const secondary =
    params.gender === 'male'
      ? primary === 'hi-IN-MadhurNeural'
        ? 'en-IN-PrabhatNeural'
        : 'hi-IN-MadhurNeural'
      : primary === 'hi-IN-SwaraNeural'
        ? 'en-IN-NeerjaExpressiveNeural'
        : 'hi-IN-SwaraNeural';

  const prosody = buildEdgeEmotionProsody(params.emotion, params.voiceTone);
  const candidates = [primary, secondary];

  let lastErr = 'Neural voice temporarily unavailable.';
  for (const voiceId of candidates) {
    try {
      const audio = await synthesizeWithSingleVoice(voiceId, params.text, prosody);
      return {
        ok: true,
        audio,
        format: 'audio/mpeg',
        provider: 'edge-neural',
        model: 'msedge-neural',
        engineVoice: voiceId,
        displayLabel: getEdgeDisplayName(voiceId),
      };
    } catch (err: any) {
      lastErr = String(err?.message || lastErr);
    }
  }

  return {
    ok: false,
    code: 'edge_tts_error',
    message: lastErr,
  };
}
