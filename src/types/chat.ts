export interface AttachedFile {
  id: string;
  name: string;
  type: string;
  size: number;
  text?: string;
  isImage?: boolean;
  base64Data?: string;
  category?:
    | 'document'
    | 'spreadsheet'
    | 'presentation'
    | 'data'
    | 'image'
    | 'audio'
    | 'video'
    | 'archive'
    | 'code'
    | 'other';
  metadata?: Record<string, any>;
}

export interface SearchSource {
  title: string;
  url: string;
  snippet: string;
  source?: string;
  publishedAt?: string;
  isOfficialSource?: boolean;
}

export interface GeneratedImage {
  dataUrl: string;
  mimeType: string;
  prompt?: string;
  model?: string;
}

export interface VisualReferenceImage {
  id: string;
  title: string;
  imageUrl: string;
  thumbnailUrl?: string;
  sourceUrl: string;
  sourceName: string;
}

export interface ProductCardItem {
  id: string;
  name: string;
  brand?: string;
  price?: string;
  rating?: string;
  reviewCount?: string;
  badge?: 'BEST PICK' | 'BEST VALUE';
  variantInfo?: string;
  imageUrl?: string;
  productUrl: string;
  platform: string;
  snippet?: string;
}

export interface UtilityFileOutput {
  id: string;
  kind: 'photo' | 'pdf' | 'html' | 'document';
  filename: string;
  mimeType: string;
  dataUrl: string;
  originalSizeBytes?: number;
  finalSizeBytes: number;
  targetSizeKb?: number;
  minTargetSizeKb?: number;
  targetMet?: boolean;
  width?: number;
  height?: number;
  pageCount?: number;
  summary?: string;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  attachedFiles?: AttachedFile[];
  generatedImages?: GeneratedImage[];
  visualImages?: VisualReferenceImage[];
  utilityFiles?: UtilityFileOutput[];
  sources?: SearchSource[];
  products?: ProductCardItem[];
  followUps?: string[];
  isStreaming?: boolean;
  isImageGenerating?: boolean;
  imageProgress?: number;
  imageProgressStage?: string;
  imageProgressEngine?: string;
  streamingPhase?: string;
  streamingPhaseKind?: 'understanding' | 'council' | 'search' | 'thinking' | 'writing' | 'generating';
  searchNotice?: string;
  councilStatus?: 'completed' | 'partial';
  councilCategory?: string;
  councilNote?: string;
  error?: string;
  modelUsed?: string;
  providerUsed?: string;
  switchedFromProvider?: string;
  switchReason?: string;
}

export interface Conversation {
  id: string;
  title: string;
  customTitle?: boolean;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
  model?: string;
  locked?: boolean;
  archived?: boolean;
}

export type ThemeMode = 'light' | 'dark' | 'system';

export type AccentColor =
  | 'teal'
  | 'rose'
  | 'violet'
  | 'ocean'
  | 'emerald'
  | 'amber'
  | 'coral'
  | 'indigo'
  | 'fuchsia'
  | 'crimson'
  | 'cyan'
  | 'gold'
  | 'electric-blue'
  | 'magenta'
  | 'lime'
  | 'sky'
  | 'aurora-mix'
  | 'sunset-mix'
  | 'neon-mix'
  | 'ocean-prism'
  | 'crimson-gold'
  | 'cosmic-mix'
  | 'gemini-aura'
  | 'northern-lights'
  | 'berry-blaze'
  | 'solar-flare';

export type VoiceTonePreset = 'nova-studio' | 'nova-expressive' | 'nova-calm';

export type EmotionalTone =
  | 'empathetic'
  | 'happy'
  | 'calm'
  | 'curious'
  | 'focused'
  | 'excited'
  | 'cheerful'
  | 'poetic';

export type ProviderId =
  | 'groq'
  | 'pollinations'
  | 'nvidia'
  | 'mistral'
  | 'gemini'
  | 'openrouter'
  | 'sambanova';

export type ReasoningMode = 'fast' | 'balanced' | 'thinking' | 'emotional' | 'pro';

export type RoutingMode = 'auto' | 'manual';

export type ResponseLength = 'concise' | 'balanced' | 'detailed';

export type ResponseStyle = 'casual' | 'balanced' | 'formal';

export type LearningPreference = 'step-by-step' | 'examples' | 'deep-theory' | 'quick-summary';

export type TextEmphasisMode = 'auto' | 'bold-highlights' | 'minimal';

export type SmartMemoryCategory = 'preference' | 'style' | 'instruction' | 'project' | 'fact';

export interface SmartMemoryItem {
  id: string;
  content: string;
  category: SmartMemoryCategory;
  pinned?: boolean;
  autoExtracted?: boolean;
  createdAt: number;
  updatedAt: number;
}

import type { CharacterId } from './character.ts';

export interface UserSettings {
  theme: ThemeMode;
  accentColor: AccentColor;
  activeCharacter?: CharacterId;
  maleVoiceURI?: string;
  femaleVoiceURI?: string;
  maleVoiceLabel?: string;
  femaleVoiceLabel?: string;
  elevenLabsModel?: 'eleven_multilingual_v2' | 'eleven_v3' | 'eleven_flash_v2_5';
  model: string;
  routingMode: RoutingMode;
  reasoningMode: ReasoningMode;
  preferredProvider: ProviderId | 'auto';
  language: 'auto' | 'en' | 'hi' | 'hinglish';
  responseLength: ResponseLength;
  responseStyle: ResponseStyle;
  learningPreference: LearningPreference;
  textEmphasisMode?: TextEmphasisMode;
  voiceURI: string;
  selectedVoiceId?: string;
  voiceTone?: VoiceTonePreset;
  voiceRate: number;
  voicePitch: number;
  voiceVolume?: number;
  preferNeuralVoice: boolean;
  autoVoicePrecision?: boolean;
  autoSpeak: boolean;
  webSearchDefault: boolean;
  customInstructions: string;
  memories: string[];
  smartMemories: SmartMemoryItem[];
  memoryEnabled: boolean;
  reducedMotion: boolean;
  showProviderSwitchNotice: boolean;
  // Normal Mode (false) vs Emotional Mode (true)
  emotionalMode?: boolean;
  emotionalTone?: EmotionalTone;
  // Dynamic addressing preference: 'name' ("Jagjit") or 'sir' ("Sir")
  addressUserAs?: 'name' | 'sir';
  // Chat Lock 4-6 digit PIN hash + mandatory Security Question recovery
  chatLockPinHash?: string;
  chatLockSecurityQuestion?: string;
  chatLockSecurityAnswerHash?: string;
}

export const DEFAULT_SETTINGS: UserSettings = {
  theme: 'dark',
  accentColor: 'ocean',
  activeCharacter: 'jarvis-female',
  maleVoiceURI: 'el:TX3LPaxmHKxFdv7VOQHJ',
  femaleVoiceURI: 'el:cgSgspJ2msm6clMCkdW9',
  maleVoiceLabel: 'Liam',
  femaleVoiceLabel: 'Jessica',
  elevenLabsModel: 'eleven_multilingual_v2',
  model: 'auto',
  routingMode: 'auto',
  reasoningMode: 'balanced',
  preferredProvider: 'auto',
  language: 'auto',
  responseLength: 'balanced',
  responseStyle: 'balanced',
  learningPreference: 'step-by-step',
  textEmphasisMode: 'auto',
  voiceURI: 'el:cgSgspJ2msm6clMCkdW9',
  selectedVoiceId: 'el:cgSgspJ2msm6clMCkdW9',
  voiceTone: 'nova-studio',
  voiceRate: 1.0,
  voicePitch: 1.0,
  voiceVolume: 1.0,
  preferNeuralVoice: true,
  autoVoicePrecision: true,
  autoSpeak: false,
  webSearchDefault: false,
  customInstructions: '',
  memories: [],
  smartMemories: [],
  memoryEnabled: true,
  reducedMotion: false,
  showProviderSwitchNotice: true,
  emotionalMode: true,
  emotionalTone: 'empathetic',
  addressUserAs: 'name',
  chatLockPinHash: '',
  chatLockSecurityQuestion: '',
  chatLockSecurityAnswerHash: '',
};
