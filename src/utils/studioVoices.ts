export type StudioVoiceURI = `el:${string}`;

export type ElevenLabsModelId =
  | 'eleven_multilingual_v2'
  | 'eleven_v3'
  | 'eleven_flash_v2_5';

export interface ElevenLabsModelOption {
  id: ElevenLabsModelId;
  label: string;
  tag: string;
  description: string;
}

export interface StudioVoiceMeta {
  id: 'jarvis-male' | 'jarvis-female';
  voiceName: string;
  uri: StudioVoiceURI;
  shortName: string;
  tag: string;
  settingsListName: string;
  isHindiFriendly?: boolean;
  isCustom?: boolean;
  accent?: string;
  description?: string;
  previewUrl?: string;
}

export const DEFAULT_GIRL_VOICE_URI: StudioVoiceURI = 'el:cgSgspJ2msm6clMCkdW9'; // Jessica
export const DEFAULT_BOY_VOICE_URI: StudioVoiceURI = 'el:TX3LPaxmHKxFdv7VOQHJ'; // Liam
export const DEFAULT_ELEVENLABS_MODEL: ElevenLabsModelId = 'eleven_multilingual_v2';

export const ELEVENLABS_MODEL_OPTIONS: ReadonlyArray<ElevenLabsModelOption> = [
  {
    id: 'eleven_multilingual_v2',
    label: 'Studio Natural',
    tag: 'Web Parity',
    description: 'Matches ElevenLabs web player warmth & clarity for Hindi, Hinglish & English.',
  },
  {
    id: 'eleven_v3',
    label: 'Expressive v3',
    tag: 'Emotion',
    description: 'Flagship expressive tone with natural Hinglish code-switching.',
  },
  {
    id: 'eleven_flash_v2_5',
    label: 'Fast Flash',
    tag: 'Low Latency',
    description: 'Ultra-fast response (~75ms) with lower credit usage per reply.',
  },
];

export const STUDIO_GIRL_VOICES: ReadonlyArray<StudioVoiceMeta> = [
  {
    id: 'jarvis-female',
    voiceName: 'Jessica',
    uri: 'el:cgSgspJ2msm6clMCkdW9',
    shortName: 'Jessica',
    tag: 'Default · Warm',
    settingsListName: 'Jessica · Playful & Warm',
    isHindiFriendly: true,
    accent: 'Hindi / Multilingual',
  },
  {
    id: 'jarvis-female',
    voiceName: 'Sarah',
    uri: 'el:EXAVITQu4vr4xnSDxMaL',
    shortName: 'Sarah',
    tag: 'Soft & Clear',
    settingsListName: 'Sarah · Soft & Clear',
    isHindiFriendly: true,
    accent: 'Hindi / Multilingual',
  },
  {
    id: 'jarvis-female',
    voiceName: 'Laura',
    uri: 'el:FGY2WhTYpPnrIDTdsKH5',
    shortName: 'Laura',
    tag: 'Upbeat Sweet',
    settingsListName: 'Laura · Upbeat & Sweet',
    isHindiFriendly: true,
    accent: 'Hindi / Multilingual',
  },
  {
    id: 'jarvis-female',
    voiceName: 'Alice',
    uri: 'el:Xb7hH8MSUJpSbSDYk0k2',
    shortName: 'Alice',
    tag: 'Crisp Clear',
    settingsListName: 'Alice · Crisp & Polished',
    isHindiFriendly: true,
    accent: 'Hindi / Multilingual',
  },
  {
    id: 'jarvis-female',
    voiceName: 'Matilda',
    uri: 'el:XrExE9yKIg1WjnnlVkGX',
    shortName: 'Matilda',
    tag: 'Friendly Calm',
    settingsListName: 'Matilda · Friendly & Calm',
    isHindiFriendly: true,
    accent: 'Hindi / Multilingual',
  },
];

export const STUDIO_BOY_VOICES: ReadonlyArray<StudioVoiceMeta> = [
  {
    id: 'jarvis-male',
    voiceName: 'Liam',
    uri: 'el:TX3LPaxmHKxFdv7VOQHJ',
    shortName: 'Liam',
    tag: 'Default · Natural',
    settingsListName: 'Liam · Natural & Bright',
    isHindiFriendly: true,
    accent: 'Hindi / Multilingual',
  },
  {
    id: 'jarvis-male',
    voiceName: 'Adam',
    uri: 'el:pNInz6obpgDQGcFmaJgB',
    shortName: 'Adam',
    tag: 'Deep Smooth',
    settingsListName: 'Adam · Deep & Smooth',
    isHindiFriendly: true,
    accent: 'Hindi / Multilingual',
  },
  {
    id: 'jarvis-male',
    voiceName: 'George',
    uri: 'el:JBFqnCBsd6RMkjVDRZzb',
    shortName: 'George',
    tag: 'Warm Classic',
    settingsListName: 'George · Warm Storyteller',
    isHindiFriendly: true,
    accent: 'Hindi / Multilingual',
  },
  {
    id: 'jarvis-male',
    voiceName: 'Brian',
    uri: 'el:nPczCjzI2devNBz1zQrb',
    shortName: 'Brian',
    tag: 'Rich Calm',
    settingsListName: 'Brian · Rich & Resonant',
    isHindiFriendly: true,
    accent: 'Hindi / Multilingual',
  },
  {
    id: 'jarvis-male',
    voiceName: 'Eric',
    uri: 'el:cjVigY5qzO86Huf0OWal',
    shortName: 'Eric',
    tag: 'Smooth Friendly',
    settingsListName: 'Eric · Friendly & Smooth',
    isHindiFriendly: true,
    accent: 'Hindi / Multilingual',
  },
  {
    id: 'jarvis-male',
    voiceName: 'Will',
    uri: 'el:bIHbv24MWmeRgasZH58o',
    shortName: 'Will',
    tag: 'Casual Friendly',
    settingsListName: 'Will · Casual & Friendly',
    isHindiFriendly: true,
    accent: 'Hindi / Multilingual',
  },
  {
    id: 'jarvis-male',
    voiceName: 'Charlie',
    uri: 'el:IKne3meq5aSn9XLyUdCD',
    shortName: 'Charlie',
    tag: 'Conversational',
    settingsListName: 'Charlie · Conversational',
    isHindiFriendly: true,
    accent: 'Hindi / Multilingual',
  },
];

const ALL_VOICES: ReadonlyArray<StudioVoiceMeta> = [...STUDIO_GIRL_VOICES, ...STUDIO_BOY_VOICES];
const EL_URI_REGEX = /^el:[A-Za-z0-9]{10,40}$/;

export function parseStudioVoiceMeta(uri?: string | null): StudioVoiceMeta | null {
  const clean = typeof uri === 'string' ? uri.trim() : '';
  return ALL_VOICES.find((v) => v.uri === clean) || null;
}

export function isValidStudioVoiceURI(uri?: string | null): uri is StudioVoiceURI {
  const clean = typeof uri === 'string' ? uri.trim() : '';
  return EL_URI_REGEX.test(clean);
}

export function isValidMaleStudioVoiceURI(uri?: string | null): uri is StudioVoiceURI {
  const clean = typeof uri === 'string' ? uri.trim() : '';
  if (!EL_URI_REGEX.test(clean)) return false;
  const curated = parseStudioVoiceMeta(clean);
  if (curated) return curated.id === 'jarvis-male';
  // Allow dynamic ElevenLabs account voice IDs selected by the user
  return true;
}

export function isValidFemaleStudioVoiceURI(uri?: string | null): uri is StudioVoiceURI {
  const clean = typeof uri === 'string' ? uri.trim() : '';
  if (!EL_URI_REGEX.test(clean)) return false;
  const curated = parseStudioVoiceMeta(clean);
  if (curated) return curated.id === 'jarvis-female';
  // Allow dynamic ElevenLabs account voice IDs selected by the user (e.g., Akshita)
  return true;
}

export function normalizeStudioVoiceURIForCharacter(
  characterId?: string | null,
  requestedURI?: string | null
): StudioVoiceURI {
  const isMale = characterId === 'jarvis-male';
  if (typeof requestedURI === 'string') {
    const clean = requestedURI.trim();
    if (isMale && isValidMaleStudioVoiceURI(clean)) return clean;
    if (!isMale && isValidFemaleStudioVoiceURI(clean)) return clean;
  }
  return isMale ? DEFAULT_BOY_VOICE_URI : DEFAULT_GIRL_VOICE_URI;
}

export function getStudioVoiceShortName(
  characterId?: string | null,
  voiceURI?: string | null,
  customLabel?: string | null
): string {
  if (typeof customLabel === 'string' && customLabel.trim()) {
    return customLabel.trim();
  }
  const meta = parseStudioVoiceMeta(voiceURI);
  if (meta) return meta.shortName;
  return characterId === 'jarvis-male' ? 'Liam' : 'Jessica';
}

export function getStudioVoiceDisplayLabel(
  characterId?: string | null,
  voiceURI?: string | null,
  customLabel?: string | null
): string {
  return `Xenosh · ${getStudioVoiceShortName(characterId, voiceURI, customLabel)}`;
}

export function getNextStudioVoiceURI(
  characterId?: string | null,
  currentURI?: string | null
): StudioVoiceURI {
  const pool = characterId === 'jarvis-male' ? STUDIO_BOY_VOICES : STUDIO_GIRL_VOICES;
  const idx = pool.findIndex((v) => v.uri === currentURI);
  return pool[(idx + 1) % pool.length].uri;
}
