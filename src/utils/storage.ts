import { Conversation, UserSettings, DEFAULT_SETTINGS } from '../types/chat.ts';
import { resolveAccentColor } from './accentThemes.ts';
import { normalizeSmartMemories } from './smartMemory.ts';
import { extractInstantTopicTitle } from './chatTopicTitle.ts';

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
    // Never keep empty 0-message "New Conversation" shells in history
    return parsed.filter(
      (c: Conversation) => c && Array.isArray(c.messages) && c.messages.length > 0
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

    // Auto-migrate stale legacy 8b default or removed OpenAI / Cerebras / Hugging Face models
    if (
      merged.model === 'llama-3.1-8b-instant' ||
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

    // Ensure preferredProvider only uses active engines (groq, openrouter, gemini, nvidia, mistral, pollinations, or auto)
    if (
      merged.preferredProvider !== 'auto' &&
      merged.preferredProvider !== 'groq' &&
      merged.preferredProvider !== 'openrouter' &&
      merged.preferredProvider !== 'gemini' &&
      merged.preferredProvider !== 'nvidia' &&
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
    if (
      merged.reasoningMode !== 'fast' &&
      merged.reasoningMode !== 'balanced' &&
      merged.reasoningMode !== 'thinking' &&
      merged.reasoningMode !== 'emotional' &&
      merged.reasoningMode !== 'pro'
    ) {
      merged.reasoningMode = 'balanced';
    }
    if (typeof merged.autoVoicePrecision !== 'boolean') {
      merged.autoVoicePrecision = true;
    }

    // Normalize & migrate legacy string[] memories into Smart Memory 2.0 items
    merged.smartMemories = normalizeSmartMemories(merged.smartMemories, merged.memories);
    merged.memories = merged.smartMemories.map((m) => m.content).slice(0, 200);

    // Normalize active living character and separate Male (Guddu) / Female (Tara) ElevenLabs voices
    if (merged.activeCharacter !== 'jarvis-male' && merged.activeCharacter !== 'jarvis-female') {
      merged.activeCharacter = DEFAULT_SETTINGS.activeCharacter;
    }
    const voiceMigKey = scopedKey('xenosh_samar_tara_voice_v4', accountId);
    if (!localStorage.getItem(voiceMigKey)) {
      merged.maleVoiceURI = 'elevenlabs:KWuQEGxZQtpWhRutt6g6';
      merged.femaleVoiceURI = 'elevenlabs:RDWdsTU6N02BFftbIEAp';
      merged.voiceURI =
        merged.activeCharacter === 'jarvis-male'
          ? merged.maleVoiceURI
          : merged.femaleVoiceURI;
      merged.selectedVoiceId = merged.voiceURI;
      try {
        localStorage.setItem(voiceMigKey, '1');
      } catch {}
    }
    if (!merged.maleVoiceURI) {
      merged.maleVoiceURI = DEFAULT_SETTINGS.maleVoiceURI;
    }
    if (!merged.femaleVoiceURI) {
      merged.femaleVoiceURI = DEFAULT_SETTINGS.femaleVoiceURI;
    }
    if (merged.addressUserAs !== 'sir' && merged.addressUserAs !== 'name') {
      merged.addressUserAs = 'name';
    }

    // Migrate legacy voice presets cleanly
    if (!merged.voiceTone || !VALID_NOVA_VOICE_TONES.includes(merged.voiceTone)) {
      merged.voiceTone = 'nova-studio';
      merged.voicePitch = 1.0;
    }

    if (!merged.voiceURI) {
      merged.voiceURI =
        merged.activeCharacter === 'jarvis-male'
          ? merged.maleVoiceURI || DEFAULT_SETTINGS.maleVoiceURI!
          : merged.femaleVoiceURI || DEFAULT_SETTINGS.femaleVoiceURI!;
      merged.selectedVoiceId = merged.voiceURI;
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
