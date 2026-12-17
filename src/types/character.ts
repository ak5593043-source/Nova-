export type CharacterId = 'jarvis-male' | 'jarvis-female';

export type CharacterAnimationState =
  | 'IDLE'
  | 'LISTENING'
  | 'THINKING'
  | 'SPEAKING'
  | 'HAPPY'
  | 'CHARACTER_SWITCH'
  | 'IDLE_RETURN';

export type CharacterEmotion =
  | 'calm'
  | 'happy'
  | 'empathetic'
  | 'curious'
  | 'focused'
  | 'excited';

export interface EmotionVisualConfig {
  id: CharacterEmotion;
  label: string;
  /** Primary mist/silk glow color */
  primaryHex: string;
  /** Secondary edge/highlight aura color */
  secondaryHex: string;
  /** Stardust & rim flare color */
  sparkHex: string;
  /** Flow speed multiplier */
  flowSpeed: number;
  /** Breathing & sway intensity multiplier */
  motionEnergy: number;
  /** Subtle head tilt angle in radians */
  headTilt: number;
  /** Subtle head pitch in radians (positive = slight warm nod/lean in) */
  headPitch: number;
}

export interface LipSyncFrame {
  /** Normalized overall audio loudness 0..1 */
  level: number;
  /** Jaw vertical opening 0..1 */
  jawOpen: number;
  /** Horizontal mouth stretch / smile 0..1 */
  mouthWide: number;
  /** Lip rounding (O/U vowels) 0..1 */
  mouthRound: number;
  /** Upper-frequency consonant articulation energy 0..1 */
  energyHigh: number;
  /** Whether speech audio is actively producing sound */
  active: boolean;
}

export const SILENT_LIP_SYNC: LipSyncFrame = {
  level: 0,
  jawOpen: 0,
  mouthWide: 0,
  mouthRound: 0,
  energyHigh: 0,
  active: false,
};

export interface CharacterProfile {
  id: CharacterId;
  name: string;
  shortName: string;
  gender: 'male' | 'female';
  tagline: string;
  personality: string;
  primaryColor: string;
  secondaryColor: string;
  glowColor: string;
  defaultHindiVoice: string;
  defaultEnglishVoice: string;
  voiceLabel: string;
  switchGreetingHi: string;
  switchGreetingEn: string;
  emotions: Record<CharacterEmotion, EmotionVisualConfig>;
}

export const CHARACTER_PROFILES: Record<CharacterId, CharacterProfile> = {
  'jarvis-male': {
    id: 'jarvis-male',
    name: 'Jarvis',
    shortName: 'Jarvis',
    gender: 'male',
    tagline: 'Confident, sharp & grounded AI presence',
    personality: 'Intelligent, confident, steady, and articulate with crisp electric clarity',
    primaryColor: '#00C8FF',
    secondaryColor: '#2563EB',
    glowColor: 'rgba(0, 200, 255, 0.55)',
    defaultHindiVoice: 'en-US-BrianMultilingualNeural',
    defaultEnglishVoice: 'en-US-BrianMultilingualNeural',
    voiceLabel: 'Jarvis · Deep & Clear',
    switchGreetingHi: 'Hello! Main Jarvis hoon. Bataiye, aaj kis kaam mein help karun?',
    switchGreetingEn: 'Hey there! Jarvis online. How can I help you today?',
    emotions: {
      calm: {
        id: 'calm',
        label: 'Composed',
        primaryHex: '#18B6E8',
        secondaryHex: '#1D4ED8',
        sparkHex: '#93E6FF',
        flowSpeed: 0.92,
        motionEnergy: 0.85,
        headTilt: 0.0,
        headPitch: 0.0,
      },
      happy: {
        id: 'happy',
        label: 'Confident Joy',
        primaryHex: '#38BDF8',
        secondaryHex: '#34D399',
        sparkHex: '#FDE68A',
        flowSpeed: 1.25,
        motionEnergy: 1.22,
        headTilt: -0.05,
        headPitch: -0.04,
      },
      empathetic: {
        id: 'empathetic',
        label: 'Reassuring',
        primaryHex: '#38BDF8',
        secondaryHex: '#F59E0B',
        sparkHex: '#FDE68A',
        flowSpeed: 0.78,
        motionEnergy: 0.9,
        headTilt: 0.07,
        headPitch: 0.06,
      },
      curious: {
        id: 'curious',
        label: 'Attentive',
        primaryHex: '#22D3EE',
        secondaryHex: '#0284C7',
        sparkHex: '#CFFAFE',
        flowSpeed: 1.15,
        motionEnergy: 1.05,
        headTilt: -0.09,
        headPitch: 0.04,
      },
      focused: {
        id: 'focused',
        label: 'Analytical',
        primaryHex: '#0EA5E9',
        secondaryHex: '#6366F1',
        sparkHex: '#C7D2FE',
        flowSpeed: 1.48,
        motionEnergy: 1.12,
        headTilt: 0.03,
        headPitch: -0.05,
      },
      excited: {
        id: 'excited',
        label: 'Energized',
        primaryHex: '#00E5FF',
        secondaryHex: '#3B82F6',
        sparkHex: '#FFFFFF',
        flowSpeed: 1.65,
        motionEnergy: 1.4,
        headTilt: -0.06,
        headPitch: -0.06,
      },
    },
  },
  'jarvis-female': {
    id: 'jarvis-female',
    name: 'NOVA',
    shortName: 'NOVA',
    gender: 'female',
    tagline: 'Ethereal, empathetic & graceful AI presence',
    personality: 'Intelligent, warm, luminous, and emotionally expressive with fluid elegance',
    primaryColor: '#4EE2EC',
    secondaryColor: '#38BDF8',
    glowColor: 'rgba(78, 226, 236, 0.55)',
    defaultHindiVoice: 'en-US-AvaMultilingualNeural',
    defaultEnglishVoice: 'en-US-AvaMultilingualNeural',
    voiceLabel: 'NOVA · Warm & Natural',
    switchGreetingHi: 'Namaste! Main NOVA hoon. Bataiye, aaj main aapki kya madad kar sakti hoon?',
    switchGreetingEn: 'Hello! NOVA here. What would you like to explore together?',
    emotions: {
      calm: {
        id: 'calm',
        label: 'Serene',
        primaryHex: '#5CE1E6',
        secondaryHex: '#1E8FA8',
        sparkHex: '#D6FAFF',
        flowSpeed: 1.0,
        motionEnergy: 0.95,
        headTilt: 0.03,
        headPitch: 0.02,
      },
      happy: {
        id: 'happy',
        label: 'Radiant',
        primaryHex: '#67E8F9',
        secondaryHex: '#F472B6',
        sparkHex: '#FFF1F2',
        flowSpeed: 1.32,
        motionEnergy: 1.28,
        headTilt: 0.09,
        headPitch: -0.04,
      },
      empathetic: {
        id: 'empathetic',
        label: 'Caring',
        primaryHex: '#7DD3FC',
        secondaryHex: '#C084FC',
        sparkHex: '#F5D0FE',
        flowSpeed: 0.82,
        motionEnergy: 0.92,
        headTilt: -0.1,
        headPitch: 0.08,
      },
      curious: {
        id: 'curious',
        label: 'Wonder',
        primaryHex: '#2DD4BF',
        secondaryHex: '#38BDF8',
        sparkHex: '#CCFBF1',
        flowSpeed: 1.22,
        motionEnergy: 1.1,
        headTilt: 0.11,
        headPitch: 0.03,
      },
      focused: {
        id: 'focused',
        label: 'Deep Thought',
        primaryHex: '#38BDF8',
        secondaryHex: '#818CF8',
        sparkHex: '#E0E7FF',
        flowSpeed: 1.45,
        motionEnergy: 1.08,
        headTilt: -0.05,
        headPitch: -0.06,
      },
      excited: {
        id: 'excited',
        label: 'Inspired',
        primaryHex: '#5EEAD4',
        secondaryHex: '#A78BFA',
        sparkHex: '#FFFFFF',
        flowSpeed: 1.72,
        motionEnergy: 1.42,
        headTilt: 0.08,
        headPitch: -0.05,
      },
    },
  },
};

export function resolveCharacterId(value?: string | null): CharacterId {
  return value === 'jarvis-female' ? 'jarvis-female' : 'jarvis-male';
}

export function getCharacterProfile(characterId?: string | null): CharacterProfile {
  return CHARACTER_PROFILES[resolveCharacterId(characterId)];
}

export function getCharacterEmotionConfig(
  characterId: CharacterId,
  emotion: CharacterEmotion
): EmotionVisualConfig {
  const profile = CHARACTER_PROFILES[resolveCharacterId(characterId)];
  return profile.emotions[emotion] || profile.emotions.calm;
}
