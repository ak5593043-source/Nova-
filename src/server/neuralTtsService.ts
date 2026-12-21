/**
 * Clean ElevenLabs-only TTS facade.
 * All obsolete Gemini TTS multi-model cooldown loops, PCM/WAV headers, and legacy presets removed.
 */
export {
  type ElevenLabsModelId,
  type ElevenLabsModelMeta,
  type ElevenLabsVoiceSettings,
  type NovaVoicePreset,
  ELEVENLABS_CURATED_VOICES as NOVA_VOICE_PRESETS,
  ELEVENLABS_VOICE_MODELS,
  DEFAULT_ELEVENLABS_MODEL,
  DEFAULT_GIRL_ELEVENLABS_ID,
  DEFAULT_BOY_ELEVENLABS_ID,
  hasElevenLabsKey,
  validateElevenLabsVoiceId,
  resolveElevenLabsModel,
  buildElevenLabsVoiceSettings,
  getElevenLabsVoiceModels,
  clearElevenLabsCache as clearTtsModelCooldowns,
  resolveElevenLabsVoicePreset as resolveNovaVoicePreset,
  fetchElevenLabsAccountVoices,
  synthesizeElevenLabsSpeech as synthesizeNovaSpeech,
} from './elevenLabsService.ts';

import {
  DEFAULT_BOY_ELEVENLABS_ID,
  DEFAULT_GIRL_ELEVENLABS_ID,
  ELEVENLABS_CURATED_VOICES,
  hasElevenLabsKey,
} from './elevenLabsService.ts';

export function getNovaVoiceCatalog() {
  return {
    girl: ELEVENLABS_CURATED_VOICES.filter((v) => v.gender === 'female'),
    boy: ELEVENLABS_CURATED_VOICES.filter((v) => v.gender === 'male'),
    recommendedGirlVoiceId: DEFAULT_GIRL_ELEVENLABS_ID,
    recommendedBoyVoiceId: DEFAULT_BOY_ELEVENLABS_ID,
    configured: hasElevenLabsKey(),
  };
}
