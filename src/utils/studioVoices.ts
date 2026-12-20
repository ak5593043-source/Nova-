export type StudioVoiceURI = `elevenlabs:${string}`;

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

// Placeholder default markers resolved dynamically on the server from the user's own ElevenLabs account
export const DEFAULT_BOY_VOICE_URI: StudioVoiceURI = 'elevenlabs:auto-boy';
export const DEFAULT_GIRL_VOICE_URI: StudioVoiceURI = 'elevenlabs:auto-girl';

export const STUDIO_BOY_VOICES: ReadonlyArray<StudioVoiceMeta> = [];
export const STUDIO_GIRL_VOICES: ReadonlyArray<StudioVoiceMeta> = [];

const ELEVENLABS_URI_RE = /^elevenlabs:([A-Za-z0-9_-]{8,64})$/i;

export function parseStudioVoiceMeta(uri?: string | null): StudioVoiceMeta | null {
  const clean = typeof uri === 'string' ? uri.trim() : '';
  const match = ELEVENLABS_URI_RE.exec(clean);
  if (!match) return null;
  const voiceId = match[1];
  return {
    id: voiceId.toLowerCase() === 'auto-boy' ? 'jarvis-male' : 'jarvis-female',
    voiceName: voiceId,
    uri: `elevenlabs:${voiceId}`,
    shortName: voiceId.toLowerCase().startsWith('auto-') ? 'Auto Best' : voiceId.slice(0, 12),
    tag: 'ElevenLabs',
    settingsListName: `ElevenLabs · ${voiceId}`,
  };
}

export function isValidStudioVoiceURI(uri?: string | null): uri is StudioVoiceURI {
  return parseStudioVoiceMeta(uri) !== null;
}

export function isValidMaleStudioVoiceURI(uri?: string | null): uri is StudioVoiceURI {
  const clean = typeof uri === 'string' ? uri.trim() : '';
  return ELEVENLABS_URI_RE.test(clean) && clean.toLowerCase() !== 'elevenlabs:auto-girl';
}

export function isValidFemaleStudioVoiceURI(uri?: string | null): uri is StudioVoiceURI {
  const clean = typeof uri === 'string' ? uri.trim() : '';
  return ELEVENLABS_URI_RE.test(clean) && clean.toLowerCase() !== 'elevenlabs:auto-boy';
}

export function normalizeStudioVoiceURIForCharacter(
  characterId?: string | null,
  requestedURI?: string | null
): StudioVoiceURI {
  const isMale = characterId === 'jarvis-male';
  const clean = typeof requestedURI === 'string' ? requestedURI.trim() : '';
  if (isMale && isValidMaleStudioVoiceURI(clean)) {
    return clean;
  }
  if (!isMale && isValidFemaleStudioVoiceURI(clean)) {
    return clean;
  }
  return isMale ? DEFAULT_BOY_VOICE_URI : DEFAULT_GIRL_VOICE_URI;
}

export function getStudioVoiceShortName(
  characterId?: string | null,
  voiceURI?: string | null
): string {
  const isMale = characterId === 'jarvis-male';
  const clean = typeof voiceURI === 'string' ? voiceURI.trim() : '';
  if (!clean || clean.toLowerCase().includes('auto-')) {
    return isMale ? 'ElevenLabs Boy' : 'ElevenLabs Girl';
  }
  return isMale ? 'Boy Voice' : 'Girl Voice';
}

export function getStudioVoiceDisplayLabel(
  characterId?: string | null,
  voiceURI?: string | null
): string {
  const isMale = characterId === 'jarvis-male';
  const short = getStudioVoiceShortName(characterId, voiceURI);
  return isMale ? `Xenosh · ${short}` : `Xenosh · ${short}`;
}

export function getNextStudioVoiceURI(
  characterId?: string | null,
  _currentURI?: string | null
): StudioVoiceURI {
  return characterId === 'jarvis-male' ? DEFAULT_BOY_VOICE_URI : DEFAULT_GIRL_VOICE_URI;
}
