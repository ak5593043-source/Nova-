import { type Conversation, type UserSettings, DEFAULT_SETTINGS } from '../types/chat.ts';
import { resolveAccentColor } from './accentThemes.ts';
import { normalizeSmartMemories } from './smartMemory.ts';
import { extractInstantTopicTitle } from './chatTopicTitle.ts';
import {
  DEFAULT_BOY_VOICE_URI,
  DEFAULT_GIRL_VOICE_URI,
  isValidFemaleStudioVoiceURI,
  isValidMaleStudioVoiceURI,
  isValidStudioVoiceURI,
} from './studioVoices.ts';
import {
  getDeletedConversationIds,
  isMemoryDeleted,
} from './deletionTombstones.ts';

const CONVERSATIONS_KEY = 'jarvis_conversations_v1';
const ACTIVE_CONV_KEY = 'jarvis_active_conv_v1';
const SETTINGS_KEY = 'jarvis_settings_v1';

const VALID_NOVA_VOICE_TONES = ['nova-studio', 'nova-expressive', 'nova-calm'];

function scopedKey(baseKey: string, accountId?: string | null): string {
  return accountId ? `nova_uid_${accountId}_${baseKey}` : baseKey;
}

export function loadConversations(accountId?: string | null): Conversation[] {
  try {
    const key = scopedKey(CONVERSATIONS_KEY, accountId);
    const raw =
      localStorage.getItem(key) ||
      (!accountId ? localStorage.getItem('edith_guest_conversations_v1') : null);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const deletedIds = getDeletedConversationIds(accountId);
    // Never keep empty 0-message "New Conversation" shells or deleted chats in history
    return parsed.filter(
      (c: Conversation) =>
        c &&
        Array.isArray(c.messages) &&
        c.messages.length > 0 &&
        !deletedIds.has(c.id)
    );
  } catch (err) {
    console.error('Failed to load conversations from localStorage:', err);
    return [];
  }
}

export function saveConversations(conversations: Conversation[], accountId?: string | null): void {
  try {
    const key = scopedKey(CONVERSATIONS_KEY, accountId);
    localStorage.setItem(key, JSON.stringify(conversations));
  } catch (err) {
    console.error('Failed to save conversations to localStorage:', err);
  }
}

export function loadActiveConversationId(accountId?: string | null): string | null {
  try {
    const key = scopedKey(ACTIVE_CONV_KEY, accountId);
    return (
      localStorage.getItem(key) ||
      (!accountId ? localStorage.getItem('edith_guest_active_conv_v1') : null)
    );
  } catch {
    return null;
  }
}

export function saveActiveConversationId(id: string | null, accountId?: string | null): void {
  try {
    const key = scopedKey(ACTIVE_CONV_KEY, accountId);
    if (id) {
      localStorage.setItem(key, id);
    } else {
      localStorage.removeItem(key);
    }
  } catch (err) {
    console.error('Failed to save active conversation id:', err);
  }
}

export function loadSettings(accountId?: string | null): UserSettings {
  try {
    const key = scopedKey(SETTINGS_KEY, accountId);
    const raw =
      localStorage.getItem(key) ||
      (!accountId ? localStorage.getItem('edith_guest_settings_v1') : null);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    const merged: UserSettings = { ...DEFAULT_SETTINGS, ...parsed };

    // Auto-migrate stale legacy models
    if (
      merged.model === 'llama-3.1-8b-instant' ||
      merged.model === 'llama-3.3-70b-versatile' ||
      merged.model === 'gpt-4o' ||
      merged.model === 'gpt-4o-mini' ||
      merged.model === 'o3-mini' ||
      merged.model === 'llama-3.3-70b' ||
      merged.model === 'llama3.1-8b' ||
      merged.model === 'qwen-3-235b-a22b' ||
      merged.model === 'gpt-oss-120b' ||
      merged.model === 'qwen-3.8-27b' ||
      merged.model.includes(':fastest')
    ) {
      merged.model = DEFAULT_SETTINGS.model;
    }

    // Ensure preferredProvider only uses the 4 active engines (gemini, groq, mistral, pollinations, or auto)
    if (
      merged.preferredProvider !== 'auto' &&
      merged.preferredProvider !== 'gemini' &&
      merged.preferredProvider !== 'groq' &&
      merged.preferredProvider !== 'mistral' &&
      merged.preferredProvider !== 'pollinations'
    ) {
      merged.preferredProvider = 'auto';
    }

    // Ensure theme is valid ('dark' | 'light' | 'system')
    if (merged.theme !== 'light' && merged.theme !== 'dark' && merged.theme !== 'system') {
      merged.theme = DEFAULT_SETTINGS.theme;
    }

    // Ensure accentColor is one of the 12 curated NOVA colors
    merged.accentColor = resolveAccentColor(merged.accentColor);

    // Ensure routing & reasoning modes are valid
    if (merged.routingMode !== 'auto' && merged.routingMode !== 'manual') {
      merged.routingMode = 'auto';
    }
    // Always start every fresh app open in Balanced mode (never stay stuck on previous Fast/Deep/etc. mode)
    merged.reasoningMode = 'balanced';
    merged.emotionalMode = false;
    if (typeof merged.autoVoicePrecision !== 'boolean') {
      merged.autoVoicePrecision = true;
    }

    // Normalize & migrate legacy string[] memories ONLY if smartMemories array doesn't exist yet,
    // and strip any tombstoned/deleted memories.
    const rawSmartMemories = Array.isArray(parsed.smartMemories)
      ? merged.smartMemories
      : undefined;
    merged.smartMemories = normalizeSmartMemories(rawSmartMemories, merged.memories).filter(
      (m) => !isMemoryDeleted(m.id, accountId, m.updatedAt)
    );
    merged.memories = merged.smartMemories.map((m) => m.content).slice(0, 200);

    // Normalize active living character and purge all obsolete Gemini/legacy voice cache keys cleanly
    if (merged.activeCharacter !== 'jarvis-male' && merged.activeCharacter !== 'jarvis-female') {
      merged.activeCharacter = DEFAULT_SETTINGS.activeCharacter;
    }
    const voiceMigKey = scopedKey('xenosh_elevenlabs_clean_v13', accountId);
    if (!localStorage.getItem(voiceMigKey)) {
      try {
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (
            k &&
            /xenosh_aistudio_|xenosh_studio_|xenosh_neural_|nova_voice_|jarvis_voice_|gemini.*tts|elevenlabs_cache/i.test(k)
          ) {
            keysToRemove.push(k);
          }
        }
        keysToRemove.forEach((k) => localStorage.removeItem(k));
      } catch {}
      merged.maleVoiceURI = DEFAULT_BOY_VOICE_URI;
      merged.femaleVoiceURI = DEFAULT_GIRL_VOICE_URI;
      merged.maleVoiceLabel = 'Liam';
      merged.femaleVoiceLabel = 'Jessica';
      merged.elevenLabsModel = 'eleven_multilingual_v2';
      const defaultUri =
        merged.activeCharacter === 'jarvis-male' ? DEFAULT_BOY_VOICE_URI : DEFAULT_GIRL_VOICE_URI;
      merged.voiceURI = defaultUri;
      merged.selectedVoiceId = defaultUri;
      merged.voiceTone = 'nova-studio';
      merged.voiceRate = 1.0;
      merged.voicePitch = 1.0;
      try {
        localStorage.setItem(voiceMigKey, '1');
      } catch {}
    }
    if (
      merged.elevenLabsModel !== 'eleven_multilingual_v2' &&
      merged.elevenLabsModel !== 'eleven_v3' &&
      merged.elevenLabsModel !== 'eleven_flash_v2_5'
    ) {
      merged.elevenLabsModel = 'eleven_multilingual_v2';
    }
    if (!isValidMaleStudioVoiceURI(merged.maleVoiceURI)) {
      merged.maleVoiceURI = DEFAULT_BOY_VOICE_URI;
      merged.maleVoiceLabel = 'Liam';
    }
    if (!isValidFemaleStudioVoiceURI(merged.femaleVoiceURI)) {
      merged.femaleVoiceURI = DEFAULT_GIRL_VOICE_URI;
      merged.femaleVoiceLabel = 'Jessica';
    }
    if (merged.addressUserAs !== 'sir' && merged.addressUserAs !== 'name') {
      merged.addressUserAs = 'name';
    }

    // Migrate legacy voice presets cleanly
    if (!merged.voiceTone || !VALID_NOVA_VOICE_TONES.includes(merged.voiceTone)) {
      merged.voiceTone = 'nova-studio';
      merged.voicePitch = 1.0;
    }

    const activeValidUri =
      merged.activeCharacter === 'jarvis-male'
        ? merged.maleVoiceURI || DEFAULT_SETTINGS.maleVoiceURI!
        : merged.femaleVoiceURI || DEFAULT_SETTINGS.femaleVoiceURI!;
    if (!isValidStudioVoiceURI(merged.voiceURI)) {
      merged.voiceURI = activeValidUri;
      merged.selectedVoiceId = activeValidUri;
    }

    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: UserSettings, accountId?: string | null): void {
  try {
    const key = scopedKey(SETTINGS_KEY, accountId);
    localStorage.setItem(key, JSON.stringify(settings));
  } catch (err) {
    console.error('Failed to save settings:', err);
  }
}

export function createNewConversation(model = DEFAULT_SETTINGS.model): Conversation {
  const now = Date.now();
  return {
    id: `conv_${now}_${Math.random().toString(36).substring(2, 7)}`,
    title: 'New Conversation',
    createdAt: now,
    updatedAt: now,
    messages: [],
    model,
    locked: false,
    archived: false,
  };
}

export function generateTitleFromMessage(content: string): string {
  return extractInstantTopicTitle(content);
}
