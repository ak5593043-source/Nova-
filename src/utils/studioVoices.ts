export type StudioVoiceURI = `nova:${string}`;

export interface StudioVoiceMeta {
  id: 'jarvis-male' | 'jarvis-female';
  voiceName: string;
  uri: StudioVoiceURI;
  shortName: string;
  tag: string;
  settingsListName: string;
  isHindiFriendly?: boolean;
  accent?: string;
}

export const DEFAULT_GIRL_VOICE_URI: StudioVoiceURI = 'nova:gemini-kore';
export const DEFAULT_BOY_VOICE_URI: StudioVoiceURI = 'nova:gemini-puck';

export const STUDIO_GIRL_VOICES: ReadonlyArray<StudioVoiceMeta> = [
  {
    id: 'jarvis-female',
    voiceName: 'Zoya',
    uri: 'nova:gemini-kore',
    shortName: 'Zoya',
    tag: 'Default · Warm',
    settingsListName: 'Zoya · Warm & Clear',
    isHindiFriendly: true,
    accent: 'Hindi / Hinglish',
  },
  {
    id: 'jarvis-female',
    voiceName: 'Diya',
    uri: 'nova:gemini-zephyr',
    shortName: 'Diya',
    tag: 'Bright & Sweet',
    settingsListName: 'Diya · Bright & Sweet',
    isHindiFriendly: true,
    accent: 'Hindi / Hinglish',
  },
  {
    id: 'jarvis-female',
    voiceName: 'Aanya',
    uri: 'nova:gemini-aoede',
    shortName: 'Aanya',
    tag: 'Breezy Sweet',
    settingsListName: 'Aanya · Breezy & Melodic',
    isHindiFriendly: true,
    accent: 'Hindi / Hinglish',
  },
  {
    id: 'jarvis-female',
    voiceName: 'Kiara',
    uri: 'nova:gemini-leda',
    shortName: 'Kiara',
    tag: 'Youthful Cute',
    settingsListName: 'Kiara · Youthful & Cute',
    isHindiFriendly: true,
    accent: 'Hindi / Hinglish',
  },
  {
    id: 'jarvis-female',
    voiceName: 'Riya',
    uri: 'nova:gemini-callirrhoe',
    shortName: 'Riya',
    tag: 'Natural Easy',
    settingsListName: 'Riya · Easy & Natural',
    isHindiFriendly: true,
    accent: 'Hindi / Hinglish',
  },
  {
    id: 'jarvis-female',
    voiceName: 'Tara',
    uri: 'nova:gemini-despina',
    shortName: 'Tara',
    tag: 'Smooth Soft',
    settingsListName: 'Tara · Smooth & Soft',
    isHindiFriendly: true,
    accent: 'Hindi / Hinglish',
  },
  {
    id: 'jarvis-female',
    voiceName: 'Anaya',
    uri: 'nova:gemini-sulafat',
    shortName: 'Anaya',
    tag: 'Caring Warm',
    settingsListName: 'Anaya · Caring & Warm',
    isHindiFriendly: true,
    accent: 'Hindi / Hinglish',
  },
  {
    id: 'jarvis-female',
    voiceName: 'Naina',
    uri: 'nova:gemini-laomedeia',
    shortName: 'Naina',
    tag: 'Upbeat Lively',
    settingsListName: 'Naina · Upbeat & Lively',
    isHindiFriendly: true,
    accent: 'Hindi / Hinglish',
  },
];

export const STUDIO_BOY_VOICES: ReadonlyArray<StudioVoiceMeta> = [
  {
    id: 'jarvis-male',
    voiceName: 'Arjun',
    uri: 'nova:gemini-puck',
    shortName: 'Arjun',
    tag: 'Default · Bright',
    settingsListName: 'Arjun · Friendly & Bright',
    isHindiFriendly: true,
    accent: 'Hindi / Hinglish',
  },
  {
    id: 'jarvis-male',
    voiceName: 'Kabir',
    uri: 'nova:gemini-charon',
    shortName: 'Kabir',
    tag: 'Deep & Calm',
    settingsListName: 'Kabir · Deep & Calm',
    isHindiFriendly: true,
    accent: 'Hindi / Hinglish',
  },
  {
    id: 'jarvis-male',
    voiceName: 'Rohan',
    uri: 'nova:gemini-fenrir',
    shortName: 'Rohan',
    tag: 'Bold Energy',
    settingsListName: 'Rohan · Bold & Energetic',
    isHindiFriendly: true,
    accent: 'Hindi / Hinglish',
  },
  {
    id: 'jarvis-male',
    voiceName: 'Vikram',
    uri: 'nova:gemini-orus',
    shortName: 'Vikram',
    tag: 'Steady Clear',
    settingsListName: 'Vikram · Steady & Clear',
    isHindiFriendly: true,
    accent: 'Hindi / Hinglish',
  },
];

const ALL_VOICES: ReadonlyArray<StudioVoiceMeta> = [...STUDIO_GIRL_VOICES, ...STUDIO_BOY_VOICES];

export function parseStudioVoiceMeta(uri?: string | null): StudioVoiceMeta | null {
  const clean = typeof uri === 'string' ? uri.trim().toLowerCase() : '';
  return ALL_VOICES.find((v) => v.uri === clean) || null;
}

export function isValidStudioVoiceURI(uri?: string | null): uri is StudioVoiceURI {
  return parseStudioVoiceMeta(uri) !== null;
}

export function isValidMaleStudioVoiceURI(uri?: string | null): uri is StudioVoiceURI {
  const meta = parseStudioVoiceMeta(uri);
  return meta !== null && meta.id === 'jarvis-male';
}

export function isValidFemaleStudioVoiceURI(uri?: string | null): uri is StudioVoiceURI {
  const meta = parseStudioVoiceMeta(uri);
  return meta !== null && meta.id === 'jarvis-female';
}

export function normalizeStudioVoiceURIForCharacter(
  characterId?: string | null,
  requestedURI?: string | null
): StudioVoiceURI {
  const isMale = characterId === 'jarvis-male';
  if (isMale && isValidMaleStudioVoiceURI(requestedURI)) return requestedURI.trim() as StudioVoiceURI;
  if (!isMale && isValidFemaleStudioVoiceURI(requestedURI)) return requestedURI.trim() as StudioVoiceURI;
  return isMale ? DEFAULT_BOY_VOICE_URI : DEFAULT_GIRL_VOICE_URI;
}

export function getStudioVoiceShortName(
  characterId?: string | null,
  voiceURI?: string | null
): string {
  const meta = parseStudioVoiceMeta(voiceURI);
  if (meta) return meta.shortName;
  return characterId === 'jarvis-male' ? 'Arjun' : 'Zoya';
}

export function getStudioVoiceDisplayLabel(
  characterId?: string | null,
  voiceURI?: string | null
): string {
  return `Xenosh · ${getStudioVoiceShortName(characterId, voiceURI)}`;
}

export function getNextStudioVoiceURI(
  characterId?: string | null,
  currentURI?: string | null
): StudioVoiceURI {
  const pool = characterId === 'jarvis-male' ? STUDIO_BOY_VOICES : STUDIO_GIRL_VOICES;
  const idx = pool.findIndex((v) => v.uri === currentURI);
  return pool[(idx + 1) % pool.length].uri;
}
