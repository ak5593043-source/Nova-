import { CharacterAnimationState, CharacterEmotion } from '../types/character.ts';

export interface AnimationStateInputs {
  isListening: boolean;
  isThinking: boolean;
  isSpeaking: boolean;
  isSwitching: boolean;
  happyActive: boolean;
  returningToIdle: boolean;
}

/**
 * Deterministic 7-state automatic animation state resolver.
 * Priority order ensures responsive transitions without manual selection:
 * 1. CHARACTER_SWITCH (smooth ethereal mist morph transition)
 * 2. SPEAKING (real-time audio-synced vocal light waves & gestures)
 * 3. LISTENING (attentive mic listening + audio-reactive halo)
 * 4. THINKING (deep analytical swirls + orbital stardust)
 * 5. HAPPY (warm radiant celebration / greeting / appreciation reaction)
 * 6. IDLE_RETURN (graceful damped settle back to ambient presence)
 * 7. IDLE (ethereal breathing, mist flow, subtle gaze & micro-motion)
 */
export function resolveAutomaticAnimationState(
  inputs: AnimationStateInputs
): CharacterAnimationState {
  if (inputs.isSwitching) return 'CHARACTER_SWITCH';
  if (inputs.isSpeaking) return 'SPEAKING';
  if (inputs.isListening) return 'LISTENING';
  if (inputs.isThinking) return 'THINKING';
  if (inputs.happyActive) return 'HAPPY';
  if (inputs.returningToIdle) return 'IDLE_RETURN';
  return 'IDLE';
}

const HAPPY_PATTERNS = [
  /\b(thank\s*you|thanks|thx|tysm|shukriya|dhanyavaad|dhanyawad|bahut\s*achha|bahut\s*accha|badiya|badhiya|shabaash|mast|awesome|amazing|brilliant|wonderful|fantastic|great\s*job|well\s*done|love\s*(it|you|this)|congratulations|congrats|badhai|happy\s*birthday|celebrate|yay|woohoo|haha|hehe|lol|good\s*morning|good\s*evening|namaste|namaskar)\b/i,
  /धन्यवाद|शुक्रिया|बढ़िया|शाबाश|बधाई|नमस्ते|बहुत अच्छा/u,
];

const EMPATHETIC_PATTERNS = [
  /\b(sad|lonely|tired|stressed|anxious|worried|heartbroken|hurt|cry|crying|depressed|udaas|dukhi|pareshan|tension|thak\s*gaya|thak\s*gayi|akela|akeli|dard|sorry|miss\s*you|comfort|help\s*me\s*feel|feeling\s*low|bad\s*day|bura\s*lag)\b/i,
  /उदास|दुखी|परेशान|अकेला|थक|टेंशन/u,
];

const EXCITED_PATTERNS = [
  /\b(wow|omg|incredible|unbelievable|epic|insane|launch|build|create|let'?s\s*go|super|fire|kamaal|dhamaka|zabardast|shandar|mind\s*blown|breakthrough|victory|won|jeet|jeeta|excited)\b/i,
  /कमाल|जबरदस्त|शानदार|जीत/u,
];

const CURIOUS_PATTERNS = [
  /\b(why|how\s+does|what\s+if|imagine|mystery|universe|quantum|black\s*hole|space|wonder|curious|kya\s+hota|kaise\s+kaam|batao\s+na|interesting|explore)\b/i,
  /क्यों|कैसे\s*काम|अंतरिक्ष|रहस्य/u,
];

/**
 * Detects warm, grateful, celebratory, or friendly interaction moments
 * to automatically trigger the HAPPY expression state without manual toggles.
 */
export function detectHappyInteraction(userText?: string, assistantText?: string): boolean {
  const combined = `${userText || ''} ${assistantText || ''}`.trim();
  if (!combined) return false;
  return HAPPY_PATTERNS.some((re) => re.test(combined));
}

/**
 * Automatically infers live emotional nuance from conversation context + animation state.
 * Works identically across Hindi, Hinglish, and English while allowing Male and Female
 * characters to express each emotion in their own distinct visual & kinetic signature.
 */
export function detectCharacterEmotion(params: {
  userText?: string;
  assistantText?: string;
  animationState: CharacterAnimationState;
  emotionalMode?: boolean;
}): CharacterEmotion {
  const { userText, assistantText, animationState, emotionalMode } = params;
  const combined = `${userText || ''} ${assistantText || ''}`.trim();

  if (animationState === 'THINKING') return 'focused';
  if (animationState === 'LISTENING') return 'curious';
  if (animationState === 'HAPPY') return 'happy';

  if (combined) {
    if (EMPATHETIC_PATTERNS.some((re) => re.test(combined))) return 'empathetic';
    if (EXCITED_PATTERNS.some((re) => re.test(combined))) return 'excited';
    if (HAPPY_PATTERNS.some((re) => re.test(combined))) return 'happy';
    if (CURIOUS_PATTERNS.some((re) => re.test(combined))) return 'curious';
  }

  if (animationState === 'SPEAKING') {
    return emotionalMode ? 'empathetic' : 'excited';
  }

  return emotionalMode ? 'empathetic' : 'calm';
}

export interface StateStatusDescriptor {
  label: string;
  hint: string;
}

export const ANIMATION_STATE_LABELS: Record<CharacterAnimationState, StateStatusDescriptor> = {
  IDLE: { label: 'Ready', hint: 'Open voice channel or type to talk' },
  LISTENING: { label: 'Listening', hint: 'Speak naturally in Hindi, Hinglish or English' },
  THINKING: { label: 'Thinking', hint: 'Processing your request' },
  SPEAKING: { label: 'Speaking', hint: 'Live voice & audio-reactive presence' },
  HAPPY: { label: 'Happy', hint: 'Always glad to help' },
  CHARACTER_SWITCH: { label: 'Switching', hint: 'Morphing companion presence' },
  IDLE_RETURN: { label: 'Ready', hint: 'Standing by' },
};
