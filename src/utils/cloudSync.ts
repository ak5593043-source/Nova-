import {
  type Conversation,
  type Message,
  type SmartMemoryItem,
  type UserSettings,
  DEFAULT_SETTINGS,
} from '../types/chat.ts';
import { resolveAccentColor } from './accentThemes.ts';
import { resolveCharacterId } from '../types/character.ts';

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export function sanitizeFirestoreId(rawId: string, prefix = 'conv'): string {
  const cleaned = String(rawId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  if (cleaned && VALID_ID_RE.test(cleaned)) {
    return cleaned;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
}

/**
 * Sanitizes a single message for Firestore storage:
 * - Strips raw base64 image payloads (attachedFiles & generatedImages stay local-only) to stay well under 1MB doc limits.
 * - Caps content and snippet lengths safely.
 */
export function sanitizeMessageForCloud(msg: Message): Record<string, any> {
  const out: Record<string, any> = {
    id: String(msg.id || `msg_${Date.now()}`).slice(0, 128),
    role: msg.role === 'user' || msg.role === 'assistant' || msg.role === 'system' ? msg.role : 'user',
    content: String(msg.content || '').slice(0, 24000),
    timestamp: typeof msg.timestamp === 'number' && Number.isFinite(msg.timestamp) ? msg.timestamp : Date.now(),
  };

  if (msg.modelUsed && typeof msg.modelUsed === 'string') {
    out.modelUsed = msg.modelUsed.slice(0, 100);
  }
  if (msg.providerUsed && typeof msg.providerUsed === 'string') {
    out.providerUsed = msg.providerUsed.slice(0, 40);
  }
  if (msg.error && typeof msg.error === 'string') {
    out.error = msg.error.slice(0, 500);
  }
  if (Array.isArray(msg.sources) && msg.sources.length > 0) {
    out.sources = msg.sources.slice(0, 8).map((s) => ({
      title: String(s.title || '').slice(0, 200),
      url: String(s.url || '').slice(0, 600),
      snippet: String(s.snippet || '').slice(0, 400),
    }));
  }
  if (Array.isArray(msg.products) && msg.products.length > 0) {
    out.products = msg.products.slice(0, 6).map((p) => ({
      id: String(p.id || '').slice(0, 80),
      name: String(p.name || '').slice(0, 180),
      ...(p.brand ? { brand: String(p.brand).slice(0, 60) } : {}),
      ...(p.price ? { price: String(p.price).slice(0, 40) } : {}),
      ...(p.rating ? { rating: String(p.rating).slice(0, 20) } : {}),
      ...(p.reviewCount ? { reviewCount: String(p.reviewCount).slice(0, 40) } : {}),
      ...(p.badge ? { badge: p.badge } : {}),
      ...(p.variantInfo ? { variantInfo: String(p.variantInfo).slice(0, 120) } : {}),
      ...(p.imageUrl ? { imageUrl: String(p.imageUrl).slice(0, 600) } : {}),
      productUrl: String(p.productUrl || '').slice(0, 600),
      platform: String(p.platform || 'Store').slice(0, 40),
      ...(p.snippet ? { snippet: String(p.snippet).slice(0, 240) } : {}),
    }));
  }
  if (Array.isArray(msg.visualImages) && msg.visualImages.length > 0) {
    out.visualImages = msg.visualImages.slice(0, 4).map((v) => ({
      id: String(v.id || '').slice(0, 80),
      title: String(v.title || '').slice(0, 160),
      imageUrl: String(v.imageUrl || '').slice(0, 600),
      ...(v.thumbnailUrl ? { thumbnailUrl: String(v.thumbnailUrl).slice(0, 600) } : {}),
      sourceUrl: String(v.sourceUrl || '').slice(0, 600),
      sourceName: String(v.sourceName || 'Web').slice(0, 80),
    }));
  }
  if (Array.isArray(msg.followUps) && msg.followUps.length > 0) {
    out.followUps = msg.followUps
      .filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      .slice(0, 4)
      .map((f) => f.trim().slice(0, 120));
  }
  if (Array.isArray(msg.attachedFiles) && msg.attachedFiles.length > 0) {
    out.attachedFiles = msg.attachedFiles.slice(0, 6).map((f) => ({
      id: String(f.id || '').slice(0, 80),
      name: String(f.name || 'file').slice(0, 160),
      type: String(f.type || 'application/octet-stream').slice(0, 100),
      size: typeof f.size === 'number' && Number.isFinite(f.size) ? f.size : 0,
      isImage: Boolean(f.isImage),
      category: String(f.category || 'other').slice(0, 32),
      // Never upload raw base64 blobs to Firestore documents
      text: typeof f.text === 'string' ? f.text.slice(0, 1500) : '',
    }));
  }

  return out;
}

/**
 * Prepares a Conversation payload strictly adhering to firebase-blueprint.json & firestore.rules.
 */
export function buildCloudConversationFields(conv: Conversation, userId: string): Record<string, any> {
  const safeId = sanitizeFirestoreId(conv.id, 'conv');
  const cappedMessages = (Array.isArray(conv.messages) ? conv.messages : [])
    .filter((m) => !m.isStreaming)
    .slice(-200)
    .map(sanitizeMessageForCloud);

  return {
    id: safeId,
    userId,
    title: String(conv.title || 'New Conversation').slice(0, 160),
    model: String(conv.model || DEFAULT_SETTINGS.model).slice(0, 100),
    locked: Boolean(conv.locked),
    archived: Boolean(conv.archived),
    messages: cappedMessages,
    clientCreatedAt:
      typeof conv.createdAt === 'number' && Number.isFinite(conv.createdAt) && conv.createdAt >= 0
        ? conv.createdAt
        : Date.now(),
    clientUpdatedAt:
      typeof conv.updatedAt === 'number' && Number.isFinite(conv.updatedAt) && conv.updatedAt >= 0
        ? conv.updatedAt
        : Date.now(),
  };
}

/**
 * Prepares a SmartMemory document strictly adhering to firebase-blueprint.json & firestore.rules.
 */
export function buildCloudMemoryFields(mem: SmartMemoryItem, userId: string): Record<string, any> {
  const safeId = sanitizeFirestoreId(mem.id, 'mem');
  const validCategory = ['preference', 'style', 'instruction', 'project', 'fact'].includes(mem.category)
    ? mem.category
    : 'fact';

  return {
    id: safeId,
    userId,
    content: String(mem.content || '').trim().slice(0, 20000),
    category: validCategory,
    pinned: Boolean(mem.pinned),
    autoExtracted: Boolean(mem.autoExtracted),
    clientCreatedAt:
      typeof mem.createdAt === 'number' && Number.isFinite(mem.createdAt) && mem.createdAt >= 0
        ? mem.createdAt
        : Date.now(),
    clientUpdatedAt:
      typeof mem.updatedAt === 'number' && Number.isFinite(mem.updatedAt) && mem.updatedAt >= 0
        ? mem.updatedAt
        : Date.now(),
  };
}

export function cloudDocToSmartMemory(docData: Record<string, any>): SmartMemoryItem {
  const validCategory = ['preference', 'style', 'instruction', 'project', 'fact'].includes(docData.category)
    ? docData.category
    : 'fact';
  return {
    id: String(docData.id || ''),
    content: String(docData.content || '').trim(),
    category: validCategory,
    pinned: Boolean(docData.pinned),
    autoExtracted: Boolean(docData.autoExtracted),
    createdAt: Number(docData.clientCreatedAt) || Date.now(),
    updatedAt: Number(docData.clientUpdatedAt) || Date.now(),
  };
}

export function mergeCloudAndLocalMemories(
  cloudMems: SmartMemoryItem[],
  localMems: SmartMemoryItem[],
  deletedIds?: Set<string>
): SmartMemoryItem[] {
  const byId = new Map<string, SmartMemoryItem>();
  for (const m of localMems) {
    if (deletedIds && (deletedIds.has(m.id) || deletedIds.has(sanitizeFirestoreId(m.id, 'mem')))) {
      continue;
    }
    byId.set(m.id, m);
  }
  for (const cm of cloudMems) {
    if (deletedIds && (deletedIds.has(cm.id) || deletedIds.has(sanitizeFirestoreId(cm.id, 'mem')))) {
      continue;
    }
    const existing = byId.get(cm.id);
    if (!existing || cm.updatedAt >= existing.updatedAt) {
      byId.set(cm.id, cm);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 200);
}

/**
 * Prepares UserProfile preferences strictly adhering to firebase-blueprint.json & firestore.rules.
 */
export function buildCloudUserProfileFields(
  user: { uid: string; email?: string | null; displayName?: string | null; photoURL?: string | null },
  settings: UserSettings
): Record<string, any> {
  const validTheme = settings.theme === 'light' || settings.theme === 'system' ? settings.theme : 'dark';
  const validLang = ['auto', 'en', 'hi', 'hinglish'].includes(settings.language)
    ? settings.language
    : 'auto';
  const validRouting = settings.routingMode === 'manual' ? 'manual' : 'auto';
  const validReasoning = ['fast', 'balanced', 'thinking', 'emotional', 'pro'].includes(settings.reasoningMode)
    ? settings.reasoningMode
    : 'balanced';
  const validProvider = [
    'auto',
    'groq',
    'openrouter',
    'gemini',
    'nvidia',
    'mistral',
    'pollinations',
    'sambanova',
    'cerebras',
    'huggingface',
    'custom',
  ].includes(settings.preferredProvider)
    ? settings.preferredProvider
    : 'auto';
  const validLength = ['concise', 'balanced', 'detailed'].includes(settings.responseLength)
    ? settings.responseLength
    : 'balanced';
  const validStyle = ['casual', 'balanced', 'formal'].includes(settings.responseStyle)
    ? settings.responseStyle
    : 'balanced';
  const validLearning = ['step-by-step', 'examples', 'deep-theory', 'quick-summary'].includes(
    settings.learningPreference
  )
    ? settings.learningPreference
    : 'step-by-step';
  const validVoice = ['nova-studio', 'nova-expressive', 'nova-calm'].includes(settings.voiceTone || '')
    ? settings.voiceTone!
    : 'nova-studio';
  const validEmotional = ['empathetic', 'happy', 'calm', 'curious', 'focused', 'excited', 'cheerful', 'poetic'].includes(
    settings.emotionalTone || ''
  )
    ? settings.emotionalTone!
    : 'empathetic';

  // Keep legacy profile summary memories safely within Firestore's 1MB doc budget;
  // full 20,000-char entries are always stored individually in /users/{uid}/memories/{memoryId}.
  // If smartMemories is an array (including [] after clearing), always use it as the authoritative list.
  const rawMemoryStrings = (Array.isArray(settings.smartMemories)
    ? settings.smartMemories.map((m) => m.content)
    : Array.isArray(settings.memories)
    ? settings.memories
    : []
  )
    .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
    .slice(0, 200);

  const cleanMemories: string[] = [];
  let totalMemChars = 0;
  const PROFILE_MEMORIES_BUDGET = 200_000;
  for (const m of rawMemoryStrings) {
    const trimmed = m.trim().slice(0, 20000);
    if (totalMemChars + trimmed.length > PROFILE_MEMORIES_BUDGET) {
      const remaining = PROFILE_MEMORIES_BUDGET - totalMemChars;
      if (remaining >= 100) {
        cleanMemories.push(trimmed.slice(0, remaining));
      }
      break;
    }
    cleanMemories.push(trimmed);
    totalMemChars += trimmed.length;
  }

  const parsedVoiceRate = Number(settings.voiceRate);
  const safeVoiceRate = Number.isFinite(parsedVoiceRate)
    ? Math.max(0.5, Math.min(2.0, parsedVoiceRate))
    : 1.0;
  const parsedVoiceVolume = Number(settings.voiceVolume ?? 1.0);
  const safeVoiceVolume = Number.isFinite(parsedVoiceVolume)
    ? Math.max(0.0, Math.min(1.0, parsedVoiceVolume))
    : 1.0;

  return {
    uid: user.uid,
    displayName: String(user.displayName || 'NOVA User').slice(0, 120),
    email: String(user.email || '').slice(0, 254),
    photoURL: String(user.photoURL || '').slice(0, 1000),
    theme: validTheme,
    accentColor: resolveAccentColor(settings.accentColor),
    language: validLang,
    model: String(settings.model || DEFAULT_SETTINGS.model).slice(0, 100),
    routingMode: validRouting,
    reasoningMode: validReasoning,
    preferredProvider: validProvider,
    responseLength: validLength,
    responseStyle: validStyle,
    learningPreference: validLearning,
    memoryEnabled: settings.memoryEnabled !== false,
    reducedMotion: Boolean(settings.reducedMotion),
    showProviderSwitchNotice: settings.showProviderSwitchNotice !== false,
    activeCharacter: resolveCharacterId(settings.activeCharacter),
    maleVoiceURI: String(settings.maleVoiceURI || DEFAULT_SETTINGS.maleVoiceURI || 'gemini:Charon').slice(0, 120),
    femaleVoiceURI: String(settings.femaleVoiceURI || DEFAULT_SETTINGS.femaleVoiceURI || 'gemini:Zephyr').slice(0, 120),
    voiceTone: validVoice,
    voiceRate: safeVoiceRate,
    voiceVolume: safeVoiceVolume,
    autoSpeak: Boolean(settings.autoSpeak),
    webSearchDefault: Boolean(settings.webSearchDefault),
    customInstructions: String(settings.customInstructions || '').slice(0, 50000),
    memories: cleanMemories,
    emotionalMode: Boolean(settings.emotionalMode),
    emotionalTone: validEmotional,
    addressUserAs: settings.addressUserAs === 'sir' ? 'sir' : 'name',
    offlineMode: false,
    chatLockPinHash: String(settings.chatLockPinHash || '').slice(0, 64),
    chatLockSecurityQuestion: String(settings.chatLockSecurityQuestion || '').slice(0, 200),
    chatLockSecurityAnswerHash: String(settings.chatLockSecurityAnswerHash || '').slice(0, 64),
  };
}

export const USER_PROFILE_ALLOWED_KEYS = new Set<string>([
  'uid', 'displayName', 'email', 'photoURL',
  'theme', 'accentColor', 'language', 'model',
  'routingMode', 'reasoningMode', 'preferredProvider',
  'responseLength', 'responseStyle', 'learningPreference',
  'memoryEnabled', 'reducedMotion', 'showProviderSwitchNotice',
  'activeCharacter', 'maleVoiceURI', 'femaleVoiceURI',
  'voiceTone', 'voiceRate', 'voiceVolume',
  'autoSpeak', 'webSearchDefault', 'customInstructions',
  'memories', 'emotionalMode', 'emotionalTone',
  'addressUserAs', 'appMode', 'offlineMode',
  'chatLockPinHash', 'chatLockSecurityQuestion', 'chatLockSecurityAnswerHash',
  'createdAt', 'updatedAt',
]);

/**
 * Converts a Firestore conversation document back into a local Conversation object.
 */
export function cloudDocToConversation(docData: Record<string, any>): Conversation {
  return {
    id: String(docData.id || ''),
    title: String(docData.title || 'New Conversation'),
    createdAt: Number(docData.clientCreatedAt) || Date.now(),
    updatedAt: Number(docData.clientUpdatedAt) || Date.now(),
    model: typeof docData.model === 'string' ? docData.model : DEFAULT_SETTINGS.model,
    locked: Boolean(docData.locked),
    archived: Boolean(docData.archived),
    messages: Array.isArray(docData.messages)
      ? docData.messages.map((m: any) => ({
          id: String(m.id || `msg_${Date.now()}`),
          role: m.role === 'assistant' || m.role === 'system' ? m.role : 'user',
          content: String(m.content || ''),
          timestamp: Number(m.timestamp) || Date.now(),
          ...(m.modelUsed ? { modelUsed: String(m.modelUsed) } : {}),
          ...(m.providerUsed ? { providerUsed: String(m.providerUsed) } : {}),
          ...(m.error ? { error: String(m.error) } : {}),
          ...(Array.isArray(m.sources) ? { sources: m.sources } : {}),
          ...(Array.isArray(m.products) && m.products.length > 0 ? { products: m.products } : {}),
          ...(Array.isArray(m.followUps) && m.followUps.length > 0 ? { followUps: m.followUps } : {}),
          ...(Array.isArray(m.attachedFiles) ? { attachedFiles: m.attachedFiles } : {}),
        }))
      : [],
  };
}

/**
 * Merges cloud and local conversations deterministically by `updatedAt` (newest wins,
 * preserving local-only image previews, product cards, follow-ups & generated images when messages match).
 */
export function mergeCloudAndLocalConversations(
  cloudConvs: Conversation[],
  localConvs: Conversation[],
  deletedIds?: Set<string>
): Conversation[] {
  const byId = new Map<string, Conversation>();

  for (const c of localConvs) {
    if (deletedIds && (deletedIds.has(c.id) || deletedIds.has(sanitizeFirestoreId(c.id, 'conv')))) {
      continue;
    }
    byId.set(c.id, c);
  }

  for (const cloud of cloudConvs) {
    if (deletedIds && (deletedIds.has(cloud.id) || deletedIds.has(sanitizeFirestoreId(cloud.id, 'conv')))) {
      continue;
    }
    const existing = byId.get(cloud.id);
    if (!existing) {
      byId.set(cloud.id, cloud);
    } else if (cloud.updatedAt >= existing.updatedAt) {
      // Preserve local rich attachments & visual cards if cloud snapshot omitted them
      const mergedMsgs = cloud.messages.map((cm) => {
        const localMatch = existing.messages.find((lm) => lm.id === cm.id);
        if (!localMatch) return cm;

        const nextMsg: Message = { ...cm };

        if ((!nextMsg.products || nextMsg.products.length === 0) && localMatch.products && localMatch.products.length > 0) {
          nextMsg.products = localMatch.products;
        }
        if ((!nextMsg.visualImages || nextMsg.visualImages.length === 0) && localMatch.visualImages && localMatch.visualImages.length > 0) {
          nextMsg.visualImages = localMatch.visualImages;
        }
        if ((!nextMsg.followUps || nextMsg.followUps.length === 0) && localMatch.followUps && localMatch.followUps.length > 0) {
          nextMsg.followUps = localMatch.followUps;
        }
        if ((!nextMsg.sources || nextMsg.sources.length === 0) && localMatch.sources && localMatch.sources.length > 0) {
          nextMsg.sources = localMatch.sources;
        }
        if ((!nextMsg.generatedImages || nextMsg.generatedImages.length === 0) && localMatch.generatedImages && localMatch.generatedImages.length > 0) {
          nextMsg.generatedImages = localMatch.generatedImages;
        }
        if ((!nextMsg.utilityFiles || nextMsg.utilityFiles.length === 0) && localMatch.utilityFiles && localMatch.utilityFiles.length > 0) {
          nextMsg.utilityFiles = localMatch.utilityFiles;
        }
        if (localMatch.attachedFiles && localMatch.attachedFiles.length > 0 && nextMsg.attachedFiles) {
          nextMsg.attachedFiles = nextMsg.attachedFiles.map((cf) => {
            const lf = localMatch.attachedFiles?.find((x) => x.id === cf.id || x.name === cf.name);
            if (!lf) return cf;
            const keepLocalText =
              typeof lf.text === 'string' && lf.text.length > (typeof cf.text === 'string' ? cf.text.length : 0);
            return {
              ...cf,
              ...(lf.base64Data ? { base64Data: lf.base64Data } : {}),
              ...(keepLocalText ? { text: lf.text } : {}),
            };
          });
        }
        return nextMsg;
      });
      byId.set(cloud.id, { ...cloud, messages: mergedMsgs });
    }
  }

  return Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt);
}
