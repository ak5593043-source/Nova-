export type StudioBoyVoiceName = 'Charon' | 'Orus' | 'Alnilam' | 'Puck' | 'Fenrir';
export type StudioGirlVoiceName = 'Aoede' | 'Sulafat' | 'Leda' | 'Zephyr' | 'Kore';
export type GeminiPrebuiltVoiceName = StudioBoyVoiceName | StudioGirlVoiceName;
export type StudioVoiceURI = `gemini:${GeminiPrebuiltVoiceName}`;

export interface StudioVoiceMeta {
  id: 'jarvis-male' | 'jarvis-female';
  voiceName: GeminiPrebuiltVoiceName;
  uri: StudioVoiceURI;
  shortName: string;
  tag: string;
  settingsListName: string;
  style: string;
}

export const DEFAULT_BOY_VOICE_URI: StudioVoiceURI = 'gemini:Charon';
export const DEFAULT_GIRL_VOICE_URI: StudioVoiceURI = 'gemini:Aoede';

export const STUDIO_BOY_VOICES: ReadonlyArray<StudioVoiceMeta> = [
  {
    id: 'jarvis-male',
    voiceName: 'Charon',
    uri: 'gemini:Charon',
    shortName: 'Arjun',
    tag: 'Smooth Studio',
    settingsListName: 'Arjun (Boy · Smooth Studio)',
    style:
      'Deep, charismatic, warm young Indian male voice speaking natural, effortless Hindi, Hinglish, and English',
  },
  {
    id: 'jarvis-male',
    voiceName: 'Orus',
    uri: 'gemini:Orus',
    shortName: 'Rohan',
    tag: 'Calm Confident',
    settingsListName: 'Rohan (Boy · Calm Confident)',
    style:
      'Composed, reassuring, velvety young Indian male companion voice with crystal-clear Hindi, Hinglish, and English diction',
  },
  {
    id: 'jarvis-male',
    voiceName: 'Alnilam',
    uri: 'gemini:Alnilam',
    shortName: 'Vikram',
    tag: 'Rich Natural',
    settingsListName: 'Vikram (Boy · Rich Natural)',
    style:
      'Rich, grounded, conversational young Indian male voice speaking warm, fluent Hindi, Hinglish, and English',
  },
  {
    id: 'jarvis-male',
    voiceName: 'Puck',
    uri: 'gemini:Puck',
    shortName: 'Aarav',
    tag: 'Friendly Young',
    settingsListName: 'Aarav (Boy · Friendly Young)',
    style:
      'Friendly, lively young Indian male companion voice speaking effortless Hindi, Hinglish, and English like a close smart friend',
  },
  {
    id: 'jarvis-male',
    voiceName: 'Fenrir',
    uri: 'gemini:Fenrir',
    shortName: 'Kabir',
    tag: 'Bold Expressive',
    settingsListName: 'Kabir (Boy · Bold Expressive)',
    style:
      'Bold, confident young Indian male voice with rich energy speaking fluent Hindi, Hinglish, and English',
  },
];

export const STUDIO_GIRL_VOICES: ReadonlyArray<StudioVoiceMeta> = [
  {
    id: 'jarvis-female',
    voiceName: 'Aoede',
    uri: 'gemini:Aoede',
    shortName: 'Meera',
    tag: 'Warm Melodic',
    settingsListName: 'Meera (Girl · Warm Melodic)',
    style:
      'Warm, melodic, affectionate young Indian female companion voice speaking soft, natural, expressive Hindi, Hinglish, and English',
  },
  {
    id: 'jarvis-female',
    voiceName: 'Sulafat',
    uri: 'gemini:Sulafat',
    shortName: 'Tara',
    tag: 'Gentle Soothing',
    settingsListName: 'Tara (Girl · Gentle Soothing)',
    style:
      'Gentle, soothing, caring young Indian female voice speaking silky-smooth, calm Hindi, Hinglish, and English',
  },
  {
    id: 'jarvis-female',
    voiceName: 'Leda',
    uri: 'gemini:Leda',
    shortName: 'Diya',
    tag: 'Bright Youthful',
    settingsListName: 'Diya (Girl · Bright Youthful)',
    style:
      'Bright, cheerful, natural young Indian female companion voice speaking crisp, friendly Hindi, Hinglish, and English',
  },
  {
    id: 'jarvis-female',
    voiceName: 'Zephyr',
    uri: 'gemini:Zephyr',
    shortName: 'Zoya',
    tag: 'Sweet Studio',
    settingsListName: 'Zoya (Girl · Sweet Studio)',
    style:
      'Sweet, affectionate young Indian female companion voice speaking effortless, modern Hindi, Hinglish, and English',
  },
  {
    id: 'jarvis-female',
    voiceName: 'Kore',
    uri: 'gemini:Kore',
    shortName: 'Ananya',
    tag: 'Soft Clear',
    settingsListName: 'Ananya (Girl · Soft Clear)',
    style:
      'Gentle, graceful young Indian female studio voice speaking crystal-clear Hindi, Hinglish, and English',
  },
];

const ALL_STUDIO_VOICES: ReadonlyArray<StudioVoiceMeta> = [
  ...STUDIO_BOY_VOICES,
  ...STUDIO_GIRL_VOICES,
];

const VOICE_BY_LOWER_NAME = new Map<string, StudioVoiceMeta>(
  ALL_STUDIO_VOICES.map((v) => [v.voiceName.toLowerCase(), v])
);

export function parseStudioVoiceMeta(uri?: string | null): StudioVoiceMeta | null {
  const clean = typeof uri === 'string' ? uri.trim() : '';
  const match = /^gemini:([a-z]+)$/i.exec(clean);
  if (!match) return null;
  return VOICE_BY_LOWER_NAME.get(match[1].toLowerCase()) || null;
}

export function isValidMaleStudioVoiceURI(uri?: string | null): uri is StudioVoiceURI {
  const meta = parseStudioVoiceMeta(uri);
  return meta?.id === 'jarvis-male';
}

export function isValidFemaleStudioVoiceURI(uri?: string | null): uri is StudioVoiceURI {
  const meta = parseStudioVoiceMeta(uri);
  return meta?.id === 'jarvis-female';
}

export function isValidStudioVoiceURI(uri?: string | null): uri is StudioVoiceURI {
  return parseStudioVoiceMeta(uri) !== null;
}

export function normalizeStudioVoiceURIForCharacter(
  characterId?: string | null,
  requestedURI?: string | null
): StudioVoiceURI {
  const isMale = characterId === 'jarvis-male';
  const parsed = parseStudioVoiceMeta(requestedURI);
  if (parsed && parsed.id === (isMale ? 'jarvis-male' : 'jarvis-female')) {
    return parsed.uri;
  }
  return isMale ? DEFAULT_BOY_VOICE_URI : DEFAULT_GIRL_VOICE_URI;
}

export function getStudioVoiceShortName(
  characterId?: string | null,
  voiceURI?: string | null
): string {
  const normalized = normalizeStudioVoiceURIForCharacter(characterId, voiceURI);
  const meta = parseStudioVoiceMeta(normalized);
  if (meta) return meta.shortName;
  return characterId === 'jarvis-male' ? 'Arjun' : 'Meera';
}

export function getStudioVoiceDisplayLabel(
  characterId?: string | null,
  voiceURI?: string | null
): string {
  const isMale = characterId === 'jarvis-male';
  const shortName = getStudioVoiceShortName(characterId, voiceURI);
  return isMale ? `Xenosh · ${shortName} (Boy)` : `Xenosh · ${shortName} (Girl)`;
}

export function getNextStudioVoiceURI(
  characterId?: string | null,
  currentURI?: string | null
): StudioVoiceURI {
  const list = characterId === 'jarvis-male' ? STUDIO_BOY_VOICES : STUDIO_GIRL_VOICES;
  const currentNorm = normalizeStudioVoiceURIForCharacter(characterId, currentURI);
  const idx = list.findIndex((v) => v.uri === currentNorm);
  return list[(idx + 1) % list.length].uri;
}
