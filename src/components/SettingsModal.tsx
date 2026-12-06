import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  X,
  Plus,
  Trash2,
  Cpu,
  Volume2,
  Brain,
  Info,
  Play,
  Sun,
  Moon,
  Monitor,
  Lock,
  Unlock,
  EyeOff,
  Heart,
  Sparkles,
  Check,
  Cloud,
  LogIn,
  LogOut,
  RefreshCw,
  Loader2,
  UserCheck,
  Palette,
  MessageCircle,
  AlertCircle,
  AlertTriangle,
  Pencil,
  Pin,
  Zap,
  ShieldCheck,
  Activity,
  KeyRound,
  HelpCircle,
  Sliders,
  WifiOff,
  Download,
  Crown,
} from 'lucide-react';
import {
  UserSettings,
  VoiceTonePreset,
  EmotionalTone,
  AccentColor,
  ThemeMode,
  ReasoningMode,
  RoutingMode,
  ResponseLength,
  ResponseStyle,
  LearningPreference,
  SmartMemoryCategory,
  SmartMemoryItem,
} from '../types/chat.ts';
import { VerifiedVoice } from '../hooks/useSpeech.ts';
import {
  hashChatPin,
  verifyChatPin,
  isValidChatPin,
  PRESET_SECURITY_QUESTIONS,
  isValidSecurityQuestion,
  isValidSecurityAnswer,
  hashSecurityAnswer,
  verifySecurityAnswer,
  verifyVaultAccess,
} from '../utils/chatVault.ts';
import { triggerHaptic, HAPTIC_PATTERNS } from '../utils/haptics.ts';
import { NeuralEngineHub } from './NeuralEngineHub.tsx';
import { getAuthHeaders } from '../firebase.ts';
import { ACCENT_THEMES } from '../utils/accentThemes.ts';
import { apiUrl } from '../utils/apiBase.ts';
import { upsertSmartMemory, normalizeSmartMemories } from '../utils/smartMemory.ts';
import type { CloudSyncState, AccountUsageInfo } from '../hooks/useCloudSync.ts';
import type { CharacterId } from '../types/character.ts';
import { CHARACTER_PROFILES, resolveCharacterId } from '../types/character.ts';
import {
  offlineAiController,
  OFFLINE_ENGINE_CATALOG,
  type OfflineModelState,
} from '../utils/offlineAiEngine.ts';

export type SettingsTabId = 'general' | 'account' | 'voice' | 'privacy' | 'about';

interface ProviderStatusEntry {
  id: string;
  name: string;
  role: string;
  engineRoleLabel?: string;
  optional?: boolean;
  configured: boolean;
  verified?: boolean;
  status:
    | 'active'
    | 'configured_untested'
    | 'busy'
    | 'rate_limited'
    | 'failed'
    | 'unavailable'
    | 'not_configured';
  keySource?: 'user' | 'env' | 'none';
  hasUserKey?: boolean;
  maskedKey?: string | null;
  docsUrl?: string;
  lastLatencyMs: number | null;
  lastVerifiedAt?: number | null;
  lastTestMessage?: string | null;
  lastError?: string | null;
  supportsVision: boolean;
  envHint: string;
}

interface SettingsModalProps {
  isOpen: boolean;
  initialTab?: SettingsTabId;
  onClose: () => void;
  settings: UserSettings;
  onSaveSettings: (newSettings: UserSettings) => void;
  onPreviewAppearance?: (theme: ThemeMode, accent: AccentColor) => void;
  verifiedVoices: VerifiedVoice[];
  onTestVoice: (
    text: string,
    voiceURI?: string,
    voiceTone?: VoiceTonePreset,
    characterId?: CharacterId
  ) => void;
  onResetChatLockPin?: () => void;
  onUpsertCloudMemory?: (mem: SmartMemoryItem) => void;
  onDeleteCloudMemory?: (memId: string) => void;
  cloudUser?: {
    uid: string;
    displayName?: string | null;
    email?: string | null;
    photoURL?: string | null;
  } | null;
  authBusy?: boolean;
  cloudSyncState?: CloudSyncState;
  cloudSyncError?: string | null;
  cloudChatCount?: number;
  lastSyncedAt?: number | null;
  accountUsage?: AccountUsageInfo | null;
  onSignInWithGoogle?: () => void;
  onSignOut?: () => void;
  onSwitchAccount?: () => void;
  onSyncNow?: () => void;
  isOnline?: boolean;
}

interface ModelOption {
  id: string;
  name: string;
  provider: string;
  providerLabel?: string;
  speed?: 'fast' | 'balanced' | 'reasoning';
  supportsVision?: boolean;
  description?: string;
}

const DEFAULT_MODELS: ModelOption[] = [
  {
    id: 'openai/gpt-oss-120b',
    name: 'OpenAI GPT-OSS 120B (Groq Master)',
    provider: 'groq',
    providerLabel: 'Groq',
    speed: 'reasoning',
    description: 'Primary ultra-fast flagship reasoning, chat & coding on Groq',
  },
  {
    id: 'qwen/qwen3.8-27b',
    name: 'Qwen 3.8 27B (Groq Vision + Reasoning)',
    provider: 'groq',
    providerLabel: 'Groq',
    speed: 'reasoning',
    supportsVision: true,
    description: 'Native image analysis, OCR, charts & multimodal reasoning on Groq',
  },
  {
    id: 'openai/gpt-oss-20b',
    name: 'OpenAI GPT-OSS 20B (Groq Instant)',
    provider: 'groq',
    providerLabel: 'Groq',
    speed: 'fast',
    description: 'Instant low-latency replies on Groq',
  },
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen (Google Gemini)',
    provider: 'gemini',
    providerLabel: 'Google Gemini',
    speed: 'balanced',
    supportsVision: true,
    description: 'Fast multimodal vision & deep reasoning on Google Gemini',
  },
  {
    id: 'mistral-small-latest',
    name: 'Mistral Small (Mistral Free)',
    provider: 'mistral',
    providerLabel: 'Mistral AI',
    speed: 'balanced',
    description: 'Fast free-tier chat & reasoning on Mistral AI',
  },
  {
    id: 'pixtral-12b-2409',
    name: 'Pixtral 12B (Mistral Vision)',
    provider: 'mistral',
    providerLabel: 'Mistral AI',
    speed: 'balanced',
    supportsVision: true,
    description: 'Free image analysis & visual understanding on Mistral AI',
  },
  {
    id: 'openai-fast',
    name: 'Pollinations Fast (Zero-Key Free)',
    provider: 'pollinations',
    providerLabel: 'Pollinations AI',
    speed: 'fast',
    description: 'Always-on free unlimited text backup without an API key',
  },
];

const VOICE_PRESETS: Array<{ id: VoiceTonePreset; name: string; desc: string }> = [
  {
    id: 'nova-studio',
    name: 'Natural Studio',
    desc: 'Warm, clear, well-balanced everyday cadence',
  },
  {
    id: 'nova-expressive',
    name: 'Bright & Lively',
    desc: 'Energetic, friendly, and conversational cadence',
  },
  {
    id: 'nova-calm',
    name: 'Soft & Calm',
    desc: 'Relaxed, smooth, and gentle speaking cadence',
  },
];

const EMOTIONAL_TONES: Array<{ id: EmotionalTone; label: string; desc: string }> = [
  { id: 'empathetic', label: 'Warm & Empathetic', desc: 'Caring, attentive, and deeply understanding' },
  { id: 'cheerful', label: 'Cheerful & Playful', desc: 'Upbeat, light-hearted, and encouraging' },
  { id: 'calm', label: 'Calm & Grounding', desc: 'Soothing, patient, and peaceful presence' },
  { id: 'poetic', label: 'Deep & Expressive', desc: 'Thoughtful, soulful, and reflective tone' },
];

const MEMORY_CATEGORIES: Array<{ id: SmartMemoryCategory; label: string }> = [
  { id: 'preference', label: 'Preference' },
  { id: 'style', label: 'Style' },
  { id: 'instruction', label: 'Instruction' },
  { id: 'project', label: 'Project' },
  { id: 'fact', label: 'Personal Fact' },
];

const CUSTOM_SEC_QUESTION_VALUE = '__custom__';

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  initialTab = 'general',
  onClose,
  settings,
  onSaveSettings,
  onPreviewAppearance,
  verifiedVoices,
  onTestVoice,
  onResetChatLockPin,
  onUpsertCloudMemory,
  onDeleteCloudMemory,
  cloudUser,
  authBusy = false,
  cloudSyncState = 'signed-out',
  cloudSyncError = null,
  cloudChatCount = 0,
  lastSyncedAt = null,
  accountUsage = null,
  onSignInWithGoogle,
  onSignOut,
  onSwitchAccount,
  onSyncNow,
  isOnline = true,
}) => {
  const [localSettings, setLocalSettings] = useState<UserSettings>(settings);
  const [models, setModels] = useState<ModelOption[]>(DEFAULT_MODELS);
  const [providers, setProviders] = useState<ProviderStatusEntry[]>([]);
  const [loadingProviders, setLoadingProviders] = useState(false);
  const [testingProviders, setTestingProviders] = useState<Record<string, boolean>>({});
  const [testingAllProviders, setTestingAllProviders] = useState(false);

  // Smart Memory 2.0 state
  const [newMemory, setNewMemory] = useState('');
  const [newMemoryCategory, setNewMemoryCategory] = useState<SmartMemoryCategory>('preference');
  const [memoryFeedback, setMemoryFeedback] = useState<string | null>(null);
  const [editingMemId, setEditingMemId] = useState<string | null>(null);
  const [editingMemText, setEditingMemText] = useState('');
  const [editingMemCategory, setEditingMemCategory] = useState<SmartMemoryCategory>('preference');

  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);
  const [avatarFailed, setAvatarFailed] = useState(false);

  // Hardened Chat Lock & Security Question state inside Privacy tab
  const [pinActionTab, setPinActionTab] = useState<'change-pin' | 'security-question' | 'remove-lock'>('change-pin');
  const [newPinValue, setNewPinValue] = useState('');
  const [confirmPinValue, setConfirmPinValue] = useState('');
  const [verifyAnswerInput, setVerifyAnswerInput] = useState('');
  const [verifyCurrentPinInput, setVerifyCurrentPinInput] = useState('');
  const [secQuestionChoice, setSecQuestionChoice] = useState<string>(PRESET_SECURITY_QUESTIONS[0]);
  const [secCustomQuestion, setSecCustomQuestion] = useState('');
  const [secAnswerInput, setSecAnswerInput] = useState('');
  const [pinNotice, setPinNotice] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);

  // Smart Memory Vault verification state (always resets to locked when Settings opens/closes)
  const [memoryVaultUnlocked, setMemoryVaultUnlocked] = useState(false);
  const [memoryUnlockMethod, setMemoryUnlockMethod] = useState<'pin' | 'security-question'>('pin');
  const [memoryUnlockPin, setMemoryUnlockPin] = useState('');
  const [memoryUnlockAnswer, setMemoryUnlockAnswer] = useState('');
  const [memoryUnlockError, setMemoryUnlockError] = useState<string | null>(null);
  const vaultCardRef = useRef<HTMLDivElement>(null);
  const memoryUnlockInputRef = useRef<HTMLInputElement>(null);

  const wasOpenRef = useRef(false);

  const refreshAvailableModels = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(apiUrl('/api/models'), { headers: authHeaders });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.models) && data.models.length > 0) {
        const chatOnly = data.models.filter(
          (m: ModelOption) =>
            !/whisper|orpheus|guard|tts|safeguard|playai|distil-whisper/i.test(m.id || '')
        );
        if (chatOnly.length > 0) {
          setModels(chatOnly);
        }
      }
    } catch {
      // Keep default/previous models when offline
    }
  }, []);

  const fetchProviderStatus = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    setLoadingProviders(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(apiUrl('/api/providers/status'), { headers: authHeaders });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.providers)) {
          setProviders(data.providers);
        }
      }
    } catch {
      // Ignore offline/transient fetch errors
    } finally {
      setLoadingProviders(false);
    }
  }, []);

  const handleTestProvider = useCallback(
    async (
      providerId: string,
      draftApiKey?: string
    ): Promise<{ ok: boolean; status?: string; latencyMs?: number | null; detail: string }> => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { ok: false, detail: 'Device is offline. Connect to the internet to test.' };
      }
      setTestingProviders((prev) => ({ ...prev, [providerId]: true }));
      try {
        const authHeaders = await getAuthHeaders();
        const payload: { providerId: string; apiKey?: string } = { providerId };
        if (draftApiKey && draftApiKey.trim().length > 0) {
          payload.apiKey = draftApiKey.trim();
        }
        const res = await fetch(apiUrl('/api/providers/test'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (Array.isArray(data.providers)) {
          setProviders(data.providers);
        }
        if (res.ok && data.result) {
          if (data.result.ok) {
            void refreshAvailableModels();
          }
          return {
            ok: Boolean(data.result.ok),
            status: data.result.status,
            latencyMs: data.result.latencyMs ?? null,
            detail: data.result.detail || (data.result.ok ? 'Connected' : 'Connection test failed.'),
          };
        }
        return {
          ok: false,
          detail: data.error || 'Connection test failed. Please check your API key.',
        };
      } catch {
        return { ok: false, detail: 'Could not reach the NOVA server to verify this provider.' };
      } finally {
        setTestingProviders((prev) => ({ ...prev, [providerId]: false }));
      }
    },
    [refreshAvailableModels]
  );

  const handleTestAllProviders = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    setTestingAllProviders(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(apiUrl('/api/providers/test'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ providerId: 'all' }),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.providers)) {
          setProviders(data.providers);
        }
        void refreshAvailableModels();
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setTestingAllProviders(false);
    }
  }, [refreshAvailableModels]);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      const normalizedMems = normalizeSmartMemories(settings.smartMemories, settings.memories);
      setLocalSettings({
        ...settings,
        smartMemories: normalizedMems,
        memories: normalizedMems.map((m) => m.content).slice(0, 200),
      });
      setActiveTab(initialTab);
      setPinActionTab('change-pin');
      setPinNotice(null);
      setPinError(null);
      setMemoryFeedback(null);
      setEditingMemId(null);
      setNewPinValue('');
      setConfirmPinValue('');
      setVerifyAnswerInput('');
      setVerifyCurrentPinInput('');
      setSecQuestionChoice(PRESET_SECURITY_QUESTIONS[0]);
      setSecCustomQuestion('');
      setSecAnswerInput('');
      setAvatarFailed(false);
      // Always require fresh verification every time Settings opens
      setMemoryVaultUnlocked(false);
      setMemoryUnlockMethod('pin');
      setMemoryUnlockPin('');
      setMemoryUnlockAnswer('');
      setMemoryUnlockError(null);
    } else if (!isOpen && wasOpenRef.current) {
      // Auto re-lock Memory Vault immediately upon closing Settings
      setMemoryVaultUnlocked(false);
      setMemoryUnlockPin('');
      setMemoryUnlockAnswer('');
      setMemoryUnlockError(null);
    }
    wasOpenRef.current = isOpen;
  }, [settings, isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    void fetchProviderStatus();
    void refreshAvailableModels();
  }, [isOpen, fetchProviderStatus, refreshAvailableModels]);

  if (!isOpen) return null;

  const updateTheme = (theme: ThemeMode) => {
    setLocalSettings((prev) => ({ ...prev, theme }));
    onPreviewAppearance?.(theme, localSettings.accentColor);
  };

  const updateAccent = (accentColor: AccentColor) => {
    setLocalSettings((prev) => ({ ...prev, accentColor }));
    onPreviewAppearance?.(localSettings.theme, accentColor);
  };

  const handleCancel = () => {
    onPreviewAppearance?.(settings.theme, settings.accentColor);
    onClose();
  };

  const handleSave = () => {
    let cleanSmart = normalizeSmartMemories(localSettings.smartMemories, localSettings.memories);
    if (newMemory.trim()) {
      const pendingRes = upsertSmartMemory(cleanSmart, {
        content: newMemory.trim(),
        category: newMemoryCategory,
        autoExtracted: false,
      });
      if (pendingRes.saved) {
        cleanSmart = pendingRes.memories;
        onUpsertCloudMemory?.(pendingRes.saved);
      }
      setNewMemory('');
    }
    onSaveSettings({
      ...localSettings,
      smartMemories: cleanSmart,
      memories: cleanSmart.map((m) => m.content).slice(0, 200),
    });
    onClose();
  };

  // Smart Memory 2.0 handlers
  const handleAddMemory = () => {
    if (!newMemory.trim()) return;
    const res = upsertSmartMemory(localSettings.smartMemories || [], {
      content: newMemory.trim(),
      category: newMemoryCategory,
      autoExtracted: false,
    });
    if (res.action === 'rejected_sensitive') {
      setMemoryFeedback('For your privacy, passwords, cards, OTPs, and API keys are not stored in memory.');
      return;
    }
    if (res.saved) {
      const nextSettings: UserSettings = {
        ...localSettings,
        smartMemories: res.memories,
        memories: res.memories.map((m) => m.content).slice(0, 200),
      };
      setLocalSettings(nextSettings);
      onSaveSettings(nextSettings);
      onUpsertCloudMemory?.(res.saved);
      setMemoryFeedback(
        res.action === 'merged'
          ? 'Similar memory detected and automatically merged.'
          : 'Memory saved.'
      );
      setNewMemory('');
    }
  };

  const handleStartEditMemory = (item: SmartMemoryItem) => {
    setEditingMemId(item.id);
    setEditingMemText(item.content);
    setEditingMemCategory(item.category);
    setMemoryFeedback(null);
  };

  const handleSaveEditMemory = () => {
    if (!editingMemId || !editingMemText.trim()) return;
    const res = upsertSmartMemory(localSettings.smartMemories || [], {
      id: editingMemId,
      content: editingMemText.trim(),
      category: editingMemCategory,
    });
    if (res.action === 'rejected_sensitive') {
      setMemoryFeedback('Sensitive credentials cannot be stored in Smart Memory.');
      return;
    }
    if (res.saved) {
      const nextSettings: UserSettings = {
        ...localSettings,
        smartMemories: res.memories,
        memories: res.memories.map((m) => m.content).slice(0, 200),
      };
      setLocalSettings(nextSettings);
      onSaveSettings(nextSettings);
      onUpsertCloudMemory?.(res.saved);
      setMemoryFeedback('Memory updated.');
    }
    setEditingMemId(null);
  };

  const handleTogglePinMemory = (item: SmartMemoryItem) => {
    const updated: SmartMemoryItem = { ...item, pinned: !item.pinned, updatedAt: Date.now() };
    const next = (localSettings.smartMemories || []).map((m) => (m.id === item.id ? updated : m));
    const nextSettings: UserSettings = {
      ...localSettings,
      smartMemories: next,
      memories: next.map((m) => m.content).slice(0, 200),
    };
    setLocalSettings(nextSettings);
    onSaveSettings(nextSettings);
    onUpsertCloudMemory?.(updated);
  };

  const handleRemoveMemory = (memId: string) => {
    const next = (localSettings.smartMemories || []).filter((m) => m.id !== memId);
    const nextSettings: UserSettings = {
      ...localSettings,
      smartMemories: next,
      memories: next.map((m) => m.content).slice(0, 200),
    };
    setLocalSettings(nextSettings);
    onSaveSettings(nextSettings);
    onDeleteCloudMemory?.(memId);
    setMemoryFeedback('Memory deleted.');
  };

  const hasChatLockPin = Boolean(localSettings.chatLockPinHash);
  const hasSecurityQuestion = Boolean(
    localSettings.chatLockSecurityQuestion && localSettings.chatLockSecurityAnswerHash
  );

  const handleSetupPinAndQuestion = () => {
    setPinError(null);
    setPinNotice(null);
    if (!isValidChatPin(newPinValue)) {
      setPinError('Please enter a 4 to 6 digit numeric PIN.');
      return;
    }
    if (newPinValue !== confirmPinValue) {
      setPinError('PINs do not match. Please confirm your PIN.');
      return;
    }
    const finalQuestion =
      secQuestionChoice === CUSTOM_SEC_QUESTION_VALUE
        ? secCustomQuestion.trim()
        : secQuestionChoice;
    if (!isValidSecurityQuestion(finalQuestion)) {
      setPinError('Please choose or write a Security Question (at least 5 characters).');
      return;
    }
    if (!isValidSecurityAnswer(secAnswerInput)) {
      setPinError('Please enter a Secret Answer (at least 2 characters).');
      return;
    }
    const nextSettings: UserSettings = {
      ...localSettings,
      chatLockPinHash: hashChatPin(newPinValue),
      chatLockSecurityQuestion: finalQuestion,
      chatLockSecurityAnswerHash: hashSecurityAnswer(secAnswerInput),
    };
    setLocalSettings(nextSettings);
    onSaveSettings(nextSettings);
    setNewPinValue('');
    setConfirmPinValue('');
    setSecCustomQuestion('');
    setSecAnswerInput('');
    setMemoryVaultUnlocked(false);
    setMemoryUnlockPin('');
    setMemoryUnlockAnswer('');
    setMemoryUnlockError(null);
    setPinNotice('Vault PIN & Security Question saved! Locked chats and Smart Memory are now protected.');
  };

  const handleChangePinVerified = () => {
    setPinError(null);
    setPinNotice(null);
    if (hasSecurityQuestion) {
      if (!verifySecurityAnswer(verifyAnswerInput, localSettings.chatLockSecurityAnswerHash)) {
        setPinError('Incorrect Security Question answer. PIN was not changed.');
        return;
      }
    } else {
      if (!verifyChatPin(verifyCurrentPinInput, localSettings.chatLockPinHash)) {
        setPinError('Incorrect current PIN. Please verify before changing.');
        return;
      }
    }
    if (!isValidChatPin(newPinValue)) {
      setPinError('Enter a new 4 to 6 digit numeric PIN.');
      return;
    }
    if (newPinValue !== confirmPinValue) {
      setPinError('New PINs do not match.');
      return;
    }
    const nextSettings: UserSettings = {
      ...localSettings,
      chatLockPinHash: hashChatPin(newPinValue),
    };
    setLocalSettings(nextSettings);
    onSaveSettings(nextSettings);
    setVerifyAnswerInput('');
    setVerifyCurrentPinInput('');
    setNewPinValue('');
    setConfirmPinValue('');
    setPinNotice('Chat Lock PIN updated safely. All locked chats remain intact.');
  };

  const handleUpdateSecurityQuestionVerified = () => {
    setPinError(null);
    setPinNotice(null);
    if (hasSecurityQuestion) {
      const passedAnswer = verifySecurityAnswer(
        verifyAnswerInput,
        localSettings.chatLockSecurityAnswerHash
      );
      if (!passedAnswer) {
        setPinError('Incorrect current Security Question answer.');
        return;
      }
    } else if (!verifyChatPin(verifyCurrentPinInput, localSettings.chatLockPinHash)) {
      setPinError('Please verify your current Chat Lock PIN first.');
      return;
    }

    const finalQuestion =
      secQuestionChoice === CUSTOM_SEC_QUESTION_VALUE
        ? secCustomQuestion.trim()
        : secQuestionChoice;
    if (!isValidSecurityQuestion(finalQuestion)) {
      setPinError('Please choose or write a Security Question (at least 5 characters).');
      return;
    }
    if (!isValidSecurityAnswer(secAnswerInput)) {
      setPinError('Please enter a Secret Answer (at least 2 characters).');
      return;
    }
    const nextSettings: UserSettings = {
      ...localSettings,
      chatLockSecurityQuestion: finalQuestion,
      chatLockSecurityAnswerHash: hashSecurityAnswer(secAnswerInput),
    };
    setLocalSettings(nextSettings);
    onSaveSettings(nextSettings);
    setVerifyAnswerInput('');
    setVerifyCurrentPinInput('');
    setSecCustomQuestion('');
    setSecAnswerInput('');
    setPinNotice('Security Question updated successfully.');
  };

  const handleRemoveChatLockVerified = () => {
    setPinError(null);
    setPinNotice(null);
    if (hasSecurityQuestion) {
      if (!verifySecurityAnswer(verifyAnswerInput, localSettings.chatLockSecurityAnswerHash)) {
        setPinError('Incorrect Security Question answer. Chat Lock cannot be removed.');
        return;
      }
    } else if (!verifyChatPin(verifyCurrentPinInput, localSettings.chatLockPinHash)) {
      setPinError('Incorrect current PIN. Chat Lock cannot be removed.');
      return;
    }

    const nextSettings: UserSettings = {
      ...localSettings,
      chatLockPinHash: '',
      chatLockSecurityQuestion: '',
      chatLockSecurityAnswerHash: '',
    };
    setLocalSettings(nextSettings);
    onSaveSettings(nextSettings);
    if (onResetChatLockPin) onResetChatLockPin();
    setVerifyAnswerInput('');
    setVerifyCurrentPinInput('');
    setMemoryVaultUnlocked(false);
    setPinNotice('Security verified. Vault Lock removed safely (no chats or memories deleted).');
  };

  const isMemoryVaultLocked = hasChatLockPin && !memoryVaultUnlocked;

  const handleVerifyMemoryVault = () => {
    setMemoryUnlockError(null);
    const result = verifyVaultAccess({
      method: memoryUnlockMethod,
      pin: memoryUnlockPin,
      answer: memoryUnlockAnswer,
      pinHash: localSettings.chatLockPinHash,
      answerHash: localSettings.chatLockSecurityAnswerHash,
    });

    if (!result.ok) {
      triggerHaptic(HAPTIC_PATTERNS.stopOrb);
      setMemoryUnlockError(result.error || 'Verification failed.');
      return;
    }

    triggerHaptic(HAPTIC_PATTERNS.sendOrb);
    setMemoryVaultUnlocked(true);
    setMemoryUnlockPin('');
    setMemoryUnlockAnswer('');
    setMemoryUnlockError(null);
  };

  const handleLockMemoryVault = () => {
    triggerHaptic(HAPTIC_PATTERNS.voiceModeOff);
    setMemoryVaultUnlocked(false);
    setEditingMemId(null);
    setMemoryUnlockPin('');
    setMemoryUnlockAnswer('');
    setMemoryUnlockError(null);
  };

  const tabs: Array<{
    id: SettingsTabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    activeBorder: string;
    activeText: string;
    chipClass: string;
  }> = [
    {
      id: 'general',
      label: 'General & AI',
      icon: Cpu,
      activeBorder: 'border-sky-500',
      activeText: 'text-sky-600 dark:text-sky-400',
      chipClass: 'bg-sky-500/15 text-sky-600 dark:text-sky-300',
    },
    {
      id: 'account',
      label: 'Account & Sync',
      icon: Cloud,
      activeBorder: 'border-violet-500',
      activeText: 'text-violet-600 dark:text-violet-400',
      chipClass: 'bg-violet-500/15 text-violet-600 dark:text-violet-300',
    },
    {
      id: 'voice',
      label: 'Voice',
      icon: Volume2,
      activeBorder: 'border-rose-500',
      activeText: 'text-rose-600 dark:text-rose-400',
      chipClass: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',
    },
    {
      id: 'privacy',
      label: 'Memory & Privacy',
      icon: Brain,
      activeBorder: 'border-emerald-500',
      activeText: 'text-emerald-600 dark:text-emerald-400',
      chipClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
    },
    {
      id: 'about',
      label: 'About',
      icon: Info,
      activeBorder: 'border-amber-500',
      activeText: 'text-amber-600 dark:text-amber-400',
      chipClass: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
    },
  ];

  const userInitial = (cloudUser?.displayName || cloudUser?.email || 'N')[0]?.toUpperCase() || 'N';
  const smartMemories = localSettings.smartMemories || [];
  const resolvedModalTheme: 'light' | 'dark' =
    localSettings.theme === 'dark'
      ? 'dark'
      : localSettings.theme === 'light'
        ? 'light'
        : typeof window !== 'undefined' &&
            window.matchMedia?.('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light';

  return (
    <div
      data-testid="settings-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 dark:bg-black/80 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div className="flex h-full sm:h-auto sm:max-h-[92vh] w-full max-w-2xl flex-col sm:rounded-3xl bg-[#FAFAF9] dark:bg-[#030912] shadow-2xl overflow-hidden text-[#18181B] dark:text-[#F4F4F5]">
        {/* Vibrant Top Accent Hairline */}
        <div className="h-0.5 w-full shrink-0 bg-gradient-to-r from-sky-500 via-violet-500 to-rose-500" />

        {/* Header */}
        <div className="shrink-0 flex items-center justify-between border-b border-black/[0.07] dark:border-white/[0.08] px-5 sm:px-6 py-3.5 bg-[#FAFAF9] dark:bg-[#030912]">
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 via-indigo-500 to-violet-600 text-white shadow-xs">
              <Sliders className="h-3.5 w-3.5" />
            </span>
            <span className="text-base font-bold tracking-[0.2em] bg-gradient-to-r from-sky-600 via-indigo-600 to-violet-600 dark:from-sky-400 dark:via-indigo-400 dark:to-violet-400 bg-clip-text text-transparent select-none">
              {resolveCharacterId(localSettings.activeCharacter) === 'jarvis-male'
                ? 'JARVIS'
                : 'NOVA'}
            </span>
            <span className="text-sm font-medium text-[#71717A] dark:text-[#9CA3AF]">Settings</span>
          </div>

          <button
            onClick={handleCancel}
            aria-label="Close settings"
            className="rounded-full p-2 text-[#71717A] hover:bg-[#F5F5F4] dark:hover:bg-[#1B2028] hover:text-[#18181B] dark:hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Colorful Horizontal Tabs */}
        <div className="shrink-0 flex items-center gap-1 border-b border-black/[0.07] dark:border-white/[0.08] px-3 sm:px-5 overflow-x-auto nova-no-scrollbar bg-[#FAFAF9] dark:bg-[#030912]">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                data-testid={`settings-tab-${tab.id}`}
                className={`flex min-h-[48px] items-center gap-2 px-3 py-2.5 text-[13px] sm:text-sm font-medium border-b-2 transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? `${tab.activeBorder} ${tab.activeText}`
                    : 'border-transparent text-[#71717A] dark:text-[#9CA3AF] hover:text-[#18181B] dark:hover:text-white'
                }`}
              >
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-lg transition-colors ${
                    active ? tab.chipClass : 'bg-black/[0.04] dark:bg-white/[0.05]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                </span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
          {/* GENERAL & AI CONTROL CENTER TAB */}
          {activeTab === 'general' && (
            <>
              {/* 1. Futuristic Holographic Neural Control Center + Easy API Setup Center */}
              <div data-testid="ai-control-center" className="space-y-4">
                <NeuralEngineHub
                  providers={providers}
                  loadingProviders={loadingProviders}
                  testingProviders={testingProviders}
                  testingAllProviders={testingAllProviders}
                  routingMode={localSettings.routingMode || 'auto'}
                  reasoningMode={localSettings.reasoningMode || 'balanced'}
                  activeModelLabel={
                    localSettings.routingMode === 'manual'
                      ? localSettings.model
                      : localSettings.preferredProvider && localSettings.preferredProvider !== 'auto'
                        ? `Auto (${localSettings.preferredProvider})`
                        : 'Auto (Groq → Gemini → Mistral → Pollinations)'
                  }
                  activeCharacter={resolveCharacterId(localSettings.activeCharacter)}
                  theme={resolvedModalTheme}
                  reducedMotion={localSettings.reducedMotion}
                  onTestProvider={(id) => void handleTestProvider(id)}
                  onTestAllProviders={() => void handleTestAllProviders()}
                  onRefresh={() => void fetchProviderStatus()}
                />

                {/* Automatic Offline AI & On-Device Model Manager (Activates automatically when internet is unavailable) */}
                <OfflineAiSettingsSection
                  isOnline={isOnline}
                  activeCharacter={resolveCharacterId(localSettings.activeCharacter)}
                  addressUserAs={localSettings.addressUserAs || 'name'}
                />

                {/* Routing & Speed Controls (Borderless open surface section) */}
                <div className="border-t border-black/[0.07] dark:border-white/[0.08] pt-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-300">
                        <Sliders className="h-3.5 w-3.5" />
                      </span>
                      <span className="text-xs font-semibold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                        Smart Provider &amp; Speed Selection
                      </span>
                    </div>
                    <span
                      data-testid="active-model-readout"
                      className="rounded-full border border-sky-400/30 bg-sky-500/10 px-2.5 py-0.5 text-[10.5px] font-medium text-sky-700 dark:text-sky-300 truncate max-w-[230px]"
                    >
                      Active:{' '}
                      {localSettings.routingMode === 'manual'
                        ? localSettings.model
                        : localSettings.preferredProvider && localSettings.preferredProvider !== 'auto'
                          ? `${localSettings.preferredProvider} (Auto Failover)`
                          : 'Auto Router'}
                    </span>
                  </div>

                  {/* Routing Mode: Smart Auto Router vs Manual */}
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'auto' as RoutingMode, label: 'Auto Multi-AI', desc: 'Groq → Google Gemini → Mistral AI → Pollinations AI' },
                        { id: 'manual' as RoutingMode, label: 'Manual Model', desc: 'Pin a specific provider/model with failover' },
                      ]
                    ).map((opt) => {
                      const selected = (localSettings.routingMode || 'auto') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`routing-mode-${opt.id}`}
                          onClick={() => setLocalSettings((prev) => ({ ...prev, routingMode: opt.id }))}
                          className={`rounded-xl border p-2.5 text-left transition-all cursor-pointer ${
                            selected
                              ? 'border-sky-400 dark:border-sky-500/70 bg-sky-500/10 dark:bg-sky-500/15 shadow-xs'
                              : 'border-[#E7E5E4] dark:border-[#242934] bg-white dark:bg-[#141820] hover:border-sky-300 dark:hover:border-sky-800'
                          }`}
                        >
                          <div className="text-xs font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                            {opt.label}
                          </div>
                          <div className="text-[10px] text-[#71717A] dark:text-[#9CA3AF] mt-0.5">
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Preferred Primary Provider Selection (Preserves conversation history & context) */}
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A] dark:text-[#9CA3AF] mb-1.5">
                      Preferred Engine Priority
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                      {(
                        [
                          { id: 'auto', label: 'Auto (Default)' },
                          { id: 'groq', label: 'Groq' },
                          { id: 'gemini', label: 'Gemini' },
                          { id: 'mistral', label: 'Mistral' },
                          { id: 'pollinations', label: 'Pollinations' },
                        ] as const
                      ).map((prov) => {
                        const selected = (localSettings.preferredProvider || 'auto') === prov.id;
                        return (
                          <button
                            key={prov.id}
                            type="button"
                            data-testid={`preferred-provider-${prov.id}`}
                            onClick={() =>
                              setLocalSettings((prev) => ({
                                ...prev,
                                preferredProvider: prov.id,
                              }))
                            }
                            className={`rounded-xl border px-2.5 py-2 text-[11px] font-semibold text-center transition-all cursor-pointer whitespace-nowrap ${
                              selected
                                ? 'border-sky-400 dark:border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-200'
                                : 'border-[#E7E5E4] dark:border-[#242934] bg-white dark:bg-[#141820] text-[#52525B] dark:text-[#A1A1AA] hover:border-sky-300 dark:hover:border-sky-800'
                            }`}
                          >
                            {prov.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Reasoning Mode: Fast / Balanced / Thinking */}
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A] dark:text-[#9CA3AF] mb-1.5">
                      NOVA 2.1 Pro Intelligence Mode
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {(
                        [
                          {
                            id: 'fast' as ReasoningMode,
                            label: 'Fast',
                            icon: Zap,
                            desc: 'Instant quick replies',
                            iconBg: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
                            activeCls: 'border-amber-400 dark:border-amber-500/70 bg-amber-500/10 dark:bg-amber-500/15',
                          },
                          {
                            id: 'balanced' as ReasoningMode,
                            label: 'Balanced',
                            icon: Sparkles,
                            desc: 'Everyday smart',
                            iconBg: 'bg-sky-500/15 text-sky-600 dark:text-sky-300',
                            activeCls: 'border-sky-400 dark:border-sky-500/70 bg-sky-500/10 dark:bg-sky-500/15',
                          },
                          {
                            id: 'thinking' as ReasoningMode,
                            label: 'Thinking',
                            icon: Brain,
                            desc: 'Deep STEM & code',
                            iconBg: 'bg-violet-500/15 text-violet-600 dark:text-violet-300',
                            activeCls: 'border-violet-400 dark:border-violet-500/70 bg-violet-500/10 dark:bg-violet-500/15',
                          },
                          {
                            id: 'emotional' as ReasoningMode,
                            label: 'Emotional',
                            icon: Heart,
                            desc: 'Warm human companion',
                            iconBg: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',
                            activeCls: 'border-rose-400 dark:border-rose-500/70 bg-rose-500/10 dark:bg-rose-500/15',
                          },
                          {
                            id: 'pro' as ReasoningMode,
                            label: 'Pro',
                            icon: Crown,
                            desc: 'NOVA 2.1 Pro flagship',
                            iconBg: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
                            activeCls: 'border-cyan-400 dark:border-cyan-500/70 bg-cyan-500/10 dark:bg-cyan-500/15',
                          },
                        ]
                      ).map((mode) => {
                        const ModeIcon = mode.icon;
                        const selected = (localSettings.reasoningMode || 'balanced') === mode.id;
                        return (
                          <button
                            key={mode.id}
                            type="button"
                            data-testid={`reasoning-mode-${mode.id}`}
                            onClick={() =>
                              setLocalSettings((prev) => ({
                                ...prev,
                                reasoningMode: mode.id,
                                emotionalMode: mode.id === 'emotional',
                              }))
                            }
                            className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition-all cursor-pointer ${
                              selected
                                ? mode.activeCls
                                : 'border-[#E7E5E4] dark:border-[#242934] bg-white dark:bg-[#141820]'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                              <span className={`flex h-5 w-5 items-center justify-center rounded-md ${mode.iconBg}`}>
                                <ModeIcon className="h-3 w-3" />
                              </span>
                              <span>{mode.label}</span>
                            </div>
                            <span className="text-[10px] text-[#71717A] dark:text-[#9CA3AF] mt-1">
                              {mode.desc}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Dynamic Multi-Provider Model Selector (when Manual mode is active) */}
                  {localSettings.routingMode === 'manual' && (
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A] dark:text-[#9CA3AF] mb-1.5">
                        Select Model (Active Configured Engines)
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                        {models.map((m) => {
                          const selected = localSettings.model === m.id;
                          return (
                            <button
                              key={`${m.provider}-${m.id}`}
                              type="button"
                              onClick={() =>
                                setLocalSettings((prev) => ({
                                  ...prev,
                                  model: m.id,
                                  preferredProvider:
                                    m.provider === 'groq' ||
                                    m.provider === 'gemini' ||
                                    m.provider === 'mistral' ||
                                    m.provider === 'pollinations'
                                      ? m.provider
                                      : 'auto',
                                }))
                              }
                              className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition-all cursor-pointer ${
                                selected
                                  ? 'nova-accent-soft'
                                  : 'border-[#E7E5E4] dark:border-[#242934] bg-white dark:bg-[#141820]'
                              }`}
                            >
                              <div className="flex w-full items-center justify-between gap-2">
                                <span className="text-xs font-semibold truncate text-[#18181B] dark:text-[#F4F4F5]">
                                  {m.name}
                                </span>
                                <span className="text-[10px] font-medium text-[#71717A] dark:text-[#9CA3AF] shrink-0">
                                  {m.providerLabel || m.provider}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <label className="flex items-center justify-between text-xs text-[#52525B] dark:text-[#A1A1AA] pt-1 cursor-pointer">
                    <span>Show subtle notice when failover switches provider</span>
                    <input
                      type="checkbox"
                      checked={localSettings.showProviderSwitchNotice !== false}
                      onChange={(e) =>
                        setLocalSettings((prev) => ({
                          ...prev,
                          showProviderSwitchNotice: e.target.checked,
                        }))
                      }
                      className="h-4 w-4 cursor-pointer"
                      style={{ accentColor: 'var(--nova-accent)' }}
                    />
                  </label>
                </div>
              </div>

              {/* 2. Conversation Mode: Normal Mode vs Emotional Mode */}
              <div>
                <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400 mb-2.5">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-300">
                    <Heart className="h-3.5 w-3.5" />
                  </span>
                  <span>NOVA Mode</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    data-testid="mode-option-normal"
                    onClick={() => setLocalSettings({ ...localSettings, emotionalMode: false })}
                    className={`flex items-center gap-3 rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                      !localSettings.emotionalMode
                        ? 'border-sky-400 dark:border-sky-500/70 bg-sky-500/10 dark:bg-sky-500/15'
                        : 'border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#101318] hover:border-[#A8A29E] dark:hover:border-[#3B4250]'
                    }`}
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-300 border border-sky-400/30">
                      <MessageCircle className="h-4.5 w-4.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                        <span>Normal Mode</span>
                        {!localSettings.emotionalMode && <Check className="h-3.5 w-3.5 text-sky-500" />}
                      </div>
                      <div className="text-[11px] text-[#71717A] dark:text-[#9CA3AF]">
                        Clear, smart &amp; focused everyday assistant
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    data-testid="mode-option-emotional"
                    onClick={() => setLocalSettings({ ...localSettings, emotionalMode: true })}
                    className={`flex items-center gap-3 rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                      localSettings.emotionalMode
                        ? 'border-rose-400 dark:border-rose-500/70 bg-rose-500/10 dark:bg-rose-500/15'
                        : 'border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#101318] hover:border-[#A8A29E] dark:hover:border-[#3B4250]'
                    }`}
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-400/30">
                      <Heart className="h-4.5 w-4.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                        <span>Emotional Mode</span>
                        {localSettings.emotionalMode && <Sparkles className="h-3.5 w-3.5 text-rose-500" />}
                      </div>
                      <div className="text-[11px] text-[#71717A] dark:text-[#9CA3AF]">
                        Warm, caring &amp; emotionally attuned companion
                      </div>
                    </div>
                  </button>
                </div>

                {localSettings.emotionalMode && (
                  <div
                    data-testid="emotional-tone-picker"
                    className="mt-3 border-t border-black/[0.07] dark:border-white/[0.08] pt-3.5 space-y-2.5"
                  >
                    <p className="text-xs font-semibold nova-accent-text">
                      Choose Emotional Personality
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {EMOTIONAL_TONES.map((tone) => {
                        const selected = (localSettings.emotionalTone || 'empathetic') === tone.id;
                        return (
                          <button
                            key={tone.id}
                            type="button"
                            onClick={() =>
                              setLocalSettings((prev) => ({ ...prev, emotionalTone: tone.id }))
                            }
                            className={`rounded-xl border p-2.5 text-left transition-all cursor-pointer ${
                              selected
                                ? 'border-[var(--nova-accent)] bg-white dark:bg-[#151920]'
                                : 'border-[#E7E5E4] dark:border-[#252A32] bg-white/70 dark:bg-[#11141A]/75'
                            }`}
                          >
                            <div className="flex items-center justify-between text-xs font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                              <span>{tone.label}</span>
                              {selected && <Check className="h-3.5 w-3.5 nova-accent-text" />}
                            </div>
                            <p className="text-[11px] text-[#71717A] dark:text-[#9CA3AF] mt-0.5">
                              {tone.desc}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* 3. Appearance: Light / Dark (AMOLED) / System */}
              <div className="space-y-3">
                <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300">
                    <Sun className="h-3.5 w-3.5" />
                  </span>
                  <span>Appearance</span>
                </label>
                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => updateTheme('light')}
                    data-testid="theme-option-light"
                    className={`flex flex-col sm:flex-row items-center gap-2 rounded-2xl border p-3 text-left transition-all cursor-pointer ${
                      localSettings.theme === 'light'
                        ? 'nova-accent-soft'
                        : 'border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#101318]'
                    }`}
                  >
                    <Sun className="h-4.5 w-4.5 text-amber-500 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-[#18181B] dark:text-[#F4F4F5]">Light</div>
                      <div className="text-[10px] text-[#71717A] dark:text-[#9CA3AF]">Clean daylight</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => updateTheme('dark')}
                    data-testid="theme-option-dark"
                    className={`flex flex-col sm:flex-row items-center gap-2 rounded-2xl border p-3 text-left transition-all cursor-pointer ${
                      localSettings.theme === 'dark'
                        ? 'nova-accent-soft'
                        : 'border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#101318]'
                    }`}
                  >
                    <Moon className="h-4.5 w-4.5 nova-accent-text shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-[#18181B] dark:text-[#F4F4F5]">Dark</div>
                      <div className="text-[10px] text-[#71717A] dark:text-[#9CA3AF]">AMOLED black</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => updateTheme('system')}
                    data-testid="theme-option-system"
                    className={`flex flex-col sm:flex-row items-center gap-2 rounded-2xl border p-3 text-left transition-all cursor-pointer ${
                      localSettings.theme === 'system'
                        ? 'nova-accent-soft'
                        : 'border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#101318]'
                    }`}
                  >
                    <Monitor className="h-4.5 w-4.5 nova-accent-text shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-[#18181B] dark:text-[#F4F4F5]">System</div>
                      <div className="text-[10px] text-[#71717A] dark:text-[#9CA3AF]">Follow device</div>
                    </div>
                  </button>
                </div>
              </div>

              {/* 4. Full 12-Color Theme Palette Picker */}
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-violet-600 dark:text-violet-400">
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-violet-500/15 text-violet-600 dark:text-violet-300">
                      <Palette className="h-3.5 w-3.5" />
                    </span>
                    <span>Color Theme ({ACCENT_THEMES.length} Colors)</span>
                  </label>
                  <span className="text-xs font-semibold nova-accent-text capitalize">
                    {localSettings.accentColor}
                  </span>
                </div>

                <div
                  data-testid="accent-color-picker"
                  className="grid grid-cols-3 sm:grid-cols-4 gap-2"
                >
                  {ACCENT_THEMES.map((color) => {
                    const selected = localSettings.accentColor === color.id;
                    const swatchHex =
                      localSettings.theme === 'light' ? color.swatchLight : color.swatchDark;
                    return (
                      <button
                        key={color.id}
                        type="button"
                        data-testid={`accent-option-${color.id}`}
                        onClick={() => updateAccent(color.id)}
                        className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-all cursor-pointer ${
                          selected
                            ? 'border-[var(--nova-accent)] bg-[var(--nova-accent-soft)]'
                            : 'border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#101318] hover:border-[#A8A29E] dark:hover:border-[#3B4250]'
                        }`}
                      >
                        <span
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full shadow-xs"
                          style={{
                            background: `linear-gradient(135deg, ${swatchHex}, ${color.secondaryHex})`,
                          }}
                        >
                          {selected && <Check className="h-3 w-3 text-white drop-shadow-xs" strokeWidth={3} />}
                        </span>
                        <span className="text-xs font-medium truncate text-[#18181B] dark:text-[#F4F4F5]">
                          {color.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 5. AI Personalization */}
              <div className="space-y-3">
                <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                    <Sparkles className="h-3.5 w-3.5" />
                  </span>
                  <span>AI Personalization</span>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[#71717A] dark:text-[#9CA3AF] mb-1">
                      Preferred Language
                    </label>
                    <select
                      value={localSettings.language}
                      onChange={(e) =>
                        setLocalSettings({
                          ...localSettings,
                          language: e.target.value as UserSettings['language'],
                        })
                      }
                      className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#101318] px-3 py-2 text-xs focus:border-[var(--nova-accent)] focus:outline-none"
                    >
                      <option value="auto">Auto (English / Hindi / Hinglish)</option>
                      <option value="en">English</option>
                      <option value="hi">Hindi (हिंदी)</option>
                      <option value="hinglish">Hinglish</option>
                    </select>
                    <p className="mt-1 text-[10px] text-indigo-600 dark:text-indigo-300 leading-snug">
                      Auto-learns from chat too — tell NOVA &ldquo;Talk to me in English&rdquo; or &ldquo;Mujhse Hindi me baat karo&rdquo;.
                    </p>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#71717A] dark:text-[#9CA3AF] mb-1">
                      Response Length
                    </label>
                    <select
                      value={localSettings.responseLength || 'balanced'}
                      onChange={(e) =>
                        setLocalSettings({
                          ...localSettings,
                          responseLength: e.target.value as ResponseLength,
                        })
                      }
                      className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#101318] px-3 py-2 text-xs focus:border-[var(--nova-accent)] focus:outline-none"
                    >
                      <option value="concise">Concise (Short &amp; Direct)</option>
                      <option value="balanced">Balanced</option>
                      <option value="detailed">Detailed (In-Depth)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#71717A] dark:text-[#9CA3AF] mb-1">
                      Response Style
                    </label>
                    <select
                      value={localSettings.responseStyle || 'balanced'}
                      onChange={(e) =>
                        setLocalSettings({
                          ...localSettings,
                          responseStyle: e.target.value as ResponseStyle,
                        })
                      }
                      className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#101318] px-3 py-2 text-xs focus:border-[var(--nova-accent)] focus:outline-none"
                    >
                      <option value="casual">Casual &amp; Friendly</option>
                      <option value="balanced">Balanced &amp; Clear</option>
                      <option value="formal">Formal &amp; Professional</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#71717A] dark:text-[#9CA3AF] mb-1">
                      Learning Style
                    </label>
                    <select
                      value={localSettings.learningPreference || 'step-by-step'}
                      onChange={(e) =>
                        setLocalSettings({
                          ...localSettings,
                          learningPreference: e.target.value as LearningPreference,
                        })
                      }
                      className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#101318] px-3 py-2 text-xs focus:border-[var(--nova-accent)] focus:outline-none"
                    >
                      <option value="step-by-step">Step-by-Step Explanations</option>
                      <option value="examples">Real-World Examples</option>
                      <option value="deep-theory">Deep Theory &amp; Intuition</option>
                      <option value="quick-summary">Quick Summary First</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-black/[0.07] dark:border-white/[0.08] pt-4">
                  <div>
                    <div className="text-xs font-semibold">Web Search Default</div>
                    <div className="text-[11px] text-[#71717A] dark:text-[#9CA3AF]">
                      Enable real-time web lookup automatically on new chats
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={localSettings.webSearchDefault}
                    onChange={(e) =>
                      setLocalSettings({ ...localSettings, webSearchDefault: e.target.checked })
                    }
                    className="h-4 w-4 cursor-pointer"
                    style={{ accentColor: 'var(--nova-accent)' }}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-[11px] font-medium text-[#71717A] dark:text-[#9CA3AF]">
                      Personalized AI Instructions
                    </label>
                    {!isMemoryVaultLocked && (
                      <span className="text-[10px] text-[#71717A] dark:text-[#9CA3AF] tabular-nums">
                        {(localSettings.customInstructions || '').length.toLocaleString()} / 50,000 chars
                      </span>
                    )}
                  </div>
                  {isMemoryVaultLocked && (localSettings.customInstructions || '').trim().length > 0 ? (
                    <div
                      data-testid="custom-instructions-locked-card"
                      className="border-t border-black/[0.07] dark:border-white/[0.08] pt-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
                          <Lock className="h-4 w-4" />
                        </span>
                        <div>
                          <div className="text-xs font-semibold text-[#18181B] dark:text-white">
                            Personal Instructions Hidden
                          </div>
                          <p className="text-[11px] text-[#71717A] dark:text-[#9CA3AF]">
                            Verify your Vault PIN or Security Question to view or edit.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('privacy');
                          setTimeout(() => memoryUnlockInputRef.current?.focus(), 120);
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-semibold shrink-0 cursor-pointer"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        <span>Verify to View</span>
                      </button>
                    </div>
                  ) : (
                    <textarea
                      rows={6}
                      value={localSettings.customInstructions}
                      onChange={(e) =>
                        setLocalSettings({
                          ...localSettings,
                          customInstructions: e.target.value.slice(0, 50000),
                        })
                      }
                      placeholder="Write or paste your full personalization instructions here — supports long multi-paragraph prompts..."
                      className="w-full resize-y min-h-[120px] rounded-2xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#101318] p-3 text-sm leading-relaxed placeholder-[#71717A] focus:border-[var(--nova-accent)] focus:outline-none"
                    />
                  )}
                </div>
              </div>
            </>
          )}

          {/* ACCOUNT & CLOUD SYNC TAB */}
          {activeTab === 'account' && (
            <div data-testid="account-sync-panel" className="space-y-5">
              {cloudSyncError && (
                <div
                  data-testid="account-sync-error"
                  className="flex items-start gap-2.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 p-3.5 text-xs text-red-700 dark:text-red-300"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span className="leading-relaxed break-words">{cloudSyncError}</span>
                </div>
              )}
              {cloudUser ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-4 flex-wrap">
                    <div className="flex items-center gap-3.5 min-w-0">
                      {cloudUser.photoURL && !avatarFailed ? (
                        <img
                          src={cloudUser.photoURL}
                          alt={cloudUser.displayName || 'User'}
                          referrerPolicy="no-referrer"
                          onError={() => setAvatarFailed(true)}
                          className="h-12 w-12 shrink-0 rounded-full object-cover border-2 border-white dark:border-[#1E232B] shadow-sm"
                        />
                      ) : (
                        <div className="nova-accent-bg flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-base font-bold shadow-sm">
                          {userInitial}
                        </div>
                      )}

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-base font-semibold text-[#18181B] dark:text-white truncate">
                          <span className="truncate">{cloudUser.displayName || 'NOVA Account'}</span>
                          <UserCheck className="h-4 w-4 shrink-0 nova-accent-text" />
                        </div>
                        <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] truncate">
                          {cloudUser.email}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {onSwitchAccount && (
                        <button
                          type="button"
                          disabled={authBusy}
                          onClick={onSwitchAccount}
                          data-testid="account-switch-btn"
                          className="flex items-center gap-1.5 rounded-full border border-[#E7E5E4] dark:border-[#2C3340] bg-white/85 dark:bg-[#151920] px-3.5 py-2 text-xs font-semibold text-[#18181B] dark:text-[#F4F4F5] hover:bg-white dark:hover:bg-[#1E242E] transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <span>Switch Account</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={onSignOut}
                        data-testid="account-logout-btn"
                        className="flex items-center gap-1.5 rounded-full border border-red-200 dark:border-red-900/60 bg-white/80 dark:bg-[#151920] px-4 py-2 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {authBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <LogOut className="h-3.5 w-3.5" />
                        )}
                        <span>Log Out</span>
                      </button>
                    </div>
                  </div>

                  <div className="border-t border-black/[0.07] dark:border-white/[0.08] pt-4 flex items-center justify-between gap-3 flex-wrap">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                        <Cpu className="h-4 w-4 nova-accent-text" />
                        <span>Automatic Account AI Ready</span>
                      </div>
                      <p className="text-xs text-[#71717A] dark:text-[#9CA3AF]">
                        Isolated AI session active for your account ·{' '}
                        {accountUsage
                          ? `${accountUsage.requestsToday} / ${accountUsage.dailyLimit} requests today`
                          : 'Auto-routed via Multi-AI Provider Engine'}
                      </p>
                    </div>
                    <span className="nova-accent-soft rounded-full px-3 py-1 text-[11px] font-semibold">
                      Multi-AI Auto
                    </span>
                  </div>

                  <div className="border-t border-black/[0.07] dark:border-white/[0.08] pt-4 flex items-center justify-between gap-3 flex-wrap">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                        {cloudSyncState === 'syncing' ? (
                          <Loader2 className="h-4 w-4 animate-spin nova-accent-text" />
                        ) : (
                          <Cloud className="h-4 w-4 nova-accent-text" />
                        )}
                        <span>
                          {cloudSyncState === 'syncing'
                            ? 'Syncing with Cloud...'
                            : cloudSyncState === 'offline'
                            ? 'Offline · Cached Locally'
                            : cloudSyncState === 'error'
                            ? 'Sync Attention Needed'
                            : 'Cloud Backup Active'}
                        </span>
                      </div>
                      <p className="text-xs text-[#71717A] dark:text-[#9CA3AF]">
                        {cloudSyncState === 'offline'
                          ? 'Cloud sync will resume automatically once internet returns'
                          : `${cloudChatCount} ${cloudChatCount === 1 ? 'chat' : 'chats'} synced to your private cloud${
                              lastSyncedAt
                                ? ` · Updated ${new Date(lastSyncedAt).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}`
                                : ''
                            }`}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={cloudSyncState === 'syncing' || cloudSyncState === 'offline'}
                      onClick={onSyncNow}
                      data-testid="account-sync-now-btn"
                      className="nova-accent-bg flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${cloudSyncState === 'syncing' ? 'animate-spin' : ''}`}
                      />
                      <span>Sync Now</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="py-6 text-center space-y-4">
                  <div className="nova-accent-soft mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border">
                    <Cloud className="h-6 w-6" />
                  </div>
                  <div className="max-w-sm mx-auto space-y-1.5">
                    <h3 className="text-base font-semibold">Multi-Device Cloud Sync</h3>
                    <p className="text-xs text-[#71717A] dark:text-[#9CA3AF] leading-relaxed">
                      Sign in with your Google account to automatically sync your NOVA chats,
                      Smart Memories, personalization, and settings privately across devices.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={onSignInWithGoogle}
                    data-testid="account-google-login-btn"
                    className="nova-accent-bg inline-flex items-center gap-2 rounded-full px-6 py-2.5 text-sm font-semibold shadow-sm transition-all cursor-pointer disabled:opacity-50"
                  >
                    {authBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <LogIn className="h-4 w-4" />
                    )}
                    <span>Sign in with Google</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* VOICE & LIVING AI COMPANION TAB */}
          {activeTab === 'voice' && (
            <div className="space-y-5">
              {/* Active Living 3D AI Companion Selector */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-400 mb-2.5">
                  Active 3D AI Companion
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(['jarvis-male', 'jarvis-female'] as const).map((cid) => {
                    const profile = CHARACTER_PROFILES[cid];
                    const selected = resolveCharacterId(localSettings.activeCharacter) === cid;
                    return (
                      <button
                        key={cid}
                        type="button"
                        data-testid={`settings-character-${cid}`}
                        onClick={() => {
                          const nextVoice =
                            cid === 'jarvis-female'
                              ? localSettings.femaleVoiceURI || 'elevenlabs:RDWdsTU6N02BFftbIEAp'
                              : localSettings.maleVoiceURI || 'elevenlabs:EYuRJHRGEiUhUtCLc33A';
                          setLocalSettings((prev) => ({
                            ...prev,
                            activeCharacter: cid,
                            voiceURI: nextVoice,
                          }));
                        }}
                        className={`flex flex-col items-start rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                          selected
                            ? 'border-sky-400 dark:border-sky-500/70 bg-sky-500/10 dark:bg-sky-500/15'
                            : 'border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#101318]'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between">
                          <span className="text-sm font-semibold text-[#18181B] dark:text-white">
                            {profile.name}
                          </span>
                          {selected && <Check className="h-4 w-4 text-sky-500" />}
                        </div>
                        <span className="mt-1 text-xs text-[#71717A] dark:text-[#9CA3AF] leading-relaxed">
                          {profile.personality}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] text-[#71717A] dark:text-[#9CA3AF]">
                  You can also switch anytime by voice or chat — e.g. &ldquo;Female assistant se baat karni hai&rdquo; or &ldquo;Switch to Male&rdquo;. Both share your Smart Memory and active conversation.
                </p>
              </div>

              {/* Separate Male & Female Neural Voice Selectors + Live Preview (Borderless open sections) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-black/[0.07] dark:border-white/[0.08] pt-5">
                {/* Jarvis Male Voice */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#18181B] dark:text-white">
                      Jarvis (Male) Voice
                    </span>
                    <button
                      type="button"
                      data-testid="preview-male-voice-btn"
                      onClick={() =>
                        onTestVoice(
                          localSettings.addressUserAs === 'sir'
                            ? 'Hey Sir! Main Jarvis hoon, aapka apna dost aur AI companion. Bataiye aaj kya scene hai?'
                            : 'Hey Jagjit! Main Jarvis hoon, tera dost aur AI companion. Bata aaj kya scene hai?',
                          localSettings.maleVoiceURI || 'elevenlabs:EYuRJHRGEiUhUtCLc33A',
                          localSettings.voiceTone || 'nova-studio',
                          'jarvis-male'
                        )
                      }
                      className="nova-accent-bg inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold cursor-pointer"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      <span>Preview</span>
                    </button>
                  </div>
                  <select
                    data-testid="male-voice-select"
                    value={localSettings.maleVoiceURI || 'elevenlabs:EYuRJHRGEiUhUtCLc33A'}
                    onChange={(e) =>
                      setLocalSettings((prev) => ({
                        ...prev,
                        maleVoiceURI: e.target.value,
                        ...(resolveCharacterId(prev.activeCharacter) === 'jarvis-male'
                          ? { voiceURI: e.target.value }
                          : {}),
                      }))
                    }
                    className="w-full rounded-xl border border-black/[0.1] dark:border-white/[0.12] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-2 text-xs focus:border-[var(--nova-accent)] focus:outline-none"
                  >
                    {verifiedVoices
                      .filter((v) => !v.isFemale)
                      .map((v) => (
                        <option key={v.id} value={v.voiceURI || v.id}>
                          {v.name}
                        </option>
                      ))}
                  </select>
                </div>

                {/* NOVA Female Voice */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#18181B] dark:text-white">
                      NOVA (Female) Voice
                    </span>
                    <button
                      type="button"
                      data-testid="preview-female-voice-btn"
                      onClick={() =>
                        onTestVoice(
                          localSettings.addressUserAs === 'sir'
                            ? 'Hey Sir! Main NOVA hoon, aapki apni dost. Bataiye aaj aap kaise hain?'
                            : 'Hey Jagjit! Main NOVA hoon, tumhari apni dost. Bolo aaj tum kaise ho?',
                          localSettings.femaleVoiceURI || 'elevenlabs:RDWdsTU6N02BFftbIEAp',
                          localSettings.voiceTone || 'nova-studio',
                          'jarvis-female'
                        )
                      }
                      className="nova-accent-bg inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold cursor-pointer"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      <span>Preview</span>
                    </button>
                  </div>
                  <select
                    data-testid="female-voice-select"
                    value={localSettings.femaleVoiceURI || 'elevenlabs:RDWdsTU6N02BFftbIEAp'}
                    onChange={(e) =>
                      setLocalSettings((prev) => ({
                        ...prev,
                        femaleVoiceURI: e.target.value,
                        ...(resolveCharacterId(prev.activeCharacter) === 'jarvis-female'
                          ? { voiceURI: e.target.value }
                          : {}),
                      }))
                    }
                    className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-white dark:bg-[#141820] px-3 py-2 text-xs focus:border-[var(--nova-accent)] focus:outline-none"
                  >
                    {verifiedVoices
                      .filter((v) => v.isFemale)
                      .map((v) => (
                        <option key={v.id} value={v.voiceURI || v.id}>
                          {v.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#71717A] dark:text-[#9CA3AF] mb-2.5">
                  Voice Cadence &amp; Expressiveness
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {VOICE_PRESETS.map((preset) => {
                    const selected = (localSettings.voiceTone || 'nova-studio') === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setLocalSettings({ ...localSettings, voiceTone: preset.id })}
                        className={`flex flex-col items-start rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                          selected
                            ? 'nova-accent-soft'
                            : 'border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#101318]'
                        }`}
                      >
                        <span className="text-sm font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                          {preset.name}
                        </span>
                        <span className="mt-1 text-xs text-[#71717A] dark:text-[#9CA3AF] leading-relaxed">
                          {preset.desc}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 border-t border-black/[0.07] dark:border-white/[0.08] pt-5">
                <div>
                  <div className="flex justify-between text-xs font-medium mb-2">
                    <span>Speaking Speed</span>
                    <span className="nova-accent-text">{localSettings.voiceRate.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min="0.75"
                    max="1.4"
                    step="0.05"
                    value={localSettings.voiceRate}
                    onChange={(e) =>
                      setLocalSettings({ ...localSettings, voiceRate: parseFloat(e.target.value) })
                    }
                    className="w-full"
                    style={{ accentColor: 'var(--nova-accent)' }}
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs font-medium mb-2">
                    <span>Volume</span>
                    <span className="nova-accent-text">
                      {Math.round((localSettings.voiceVolume ?? 1) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.3"
                    max="1.0"
                    step="0.05"
                    value={localSettings.voiceVolume ?? 1}
                    onChange={(e) =>
                      setLocalSettings({ ...localSettings, voiceVolume: parseFloat(e.target.value) })
                    }
                    className="w-full"
                    style={{ accentColor: 'var(--nova-accent)' }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-black/[0.07] dark:border-white/[0.08] pt-4">
                <div>
                  <div className="text-sm font-medium">Auto Voice Precision</div>
                  <div className="text-xs text-[#71717A] dark:text-[#9CA3AF]">
                    Automatically repairs misheard Hindi, Hinglish &amp; English speech errors before replying
                  </div>
                </div>
                <input
                  type="checkbox"
                  data-testid="auto-voice-precision-toggle"
                  checked={localSettings.autoVoicePrecision !== false}
                  onChange={(e) =>
                    setLocalSettings({ ...localSettings, autoVoicePrecision: e.target.checked })
                  }
                  className="h-4 w-4 cursor-pointer"
                  style={{ accentColor: 'var(--nova-accent)' }}
                />
              </div>

              <div className="flex items-center justify-between border-t border-black/[0.07] dark:border-white/[0.08] pt-4">
                <div>
                  <div className="text-sm font-medium">Auto-Speak Replies</div>
                  <div className="text-xs text-[#71717A] dark:text-[#9CA3AF]">
                    Automatically read replies aloud in text chat
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={localSettings.autoSpeak}
                  onChange={(e) =>
                    setLocalSettings({ ...localSettings, autoSpeak: e.target.checked })
                  }
                  className="h-4 w-4 cursor-pointer"
                  style={{ accentColor: 'var(--nova-accent)' }}
                />
              </div>
            </div>
          )}

          {/* MEMORY 2.0 & PRIVACY TAB */}
          {activeTab === 'privacy' && (
            <div className="space-y-6">
              {/* Hardened Vault Lock PIN & Security Question Protection (Chats + Smart Memory) */}
              <div
                ref={vaultCardRef}
                data-testid="chat-lock-security-card"
                className="space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-400/30">
                      <Lock className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="text-sm font-semibold text-[#18181B] dark:text-white">
                        Vault Lock (Chats &amp; Smart Memory)
                      </div>
                      <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-0.5 leading-relaxed">
                        {hasChatLockPin
                          ? 'Protected by PIN + Security Question. Locked chats AND Smart Memory stay hidden until you verify — forgetting your PIN never deletes chats or memories.'
                          : 'Set a 4–6 digit PIN plus a Security Question so nobody can read your Smart Memory, remove lock, or delete locked chats without verification.'}
                      </p>
                    </div>
                  </div>
                </div>

                {!hasChatLockPin ? (
                  <div className="space-y-3 rounded-xl border border-[#E7E5E4] dark:border-[#232934] bg-white/90 dark:bg-[#131720] p-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-[#71717A] dark:text-[#9CA3AF] mb-1">
                          New 4–6 Digit PIN
                        </label>
                        <input
                          type="password"
                          inputMode="numeric"
                          maxLength={6}
                          data-testid="settings-setup-pin-input"
                          value={newPinValue}
                          onChange={(e) => setNewPinValue(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="••••"
                          className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0E1117] px-3 py-2 text-xs font-mono tracking-[0.25em] focus:border-emerald-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#71717A] dark:text-[#9CA3AF] mb-1">
                          Confirm PIN
                        </label>
                        <input
                          type="password"
                          inputMode="numeric"
                          maxLength={6}
                          data-testid="settings-confirm-pin-input"
                          value={confirmPinValue}
                          onChange={(e) => setConfirmPinValue(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="••••"
                          className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0E1117] px-3 py-2 text-xs font-mono tracking-[0.25em] focus:border-emerald-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="space-y-2 pt-1 border-t border-[#E7E5E4] dark:border-[#222731]">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-600 dark:text-amber-300">
                        <HelpCircle className="h-3.5 w-3.5" />
                        <span>Mandatory Recovery Security Question</span>
                      </div>
                      <select
                        value={secQuestionChoice}
                        onChange={(e) => setSecQuestionChoice(e.target.value)}
                        data-testid="settings-security-question-select"
                        className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0E1117] px-3 py-2 text-xs focus:border-amber-500 focus:outline-none"
                      >
                        {PRESET_SECURITY_QUESTIONS.map((q) => (
                          <option key={q} value={q}>
                            {q}
                          </option>
                        ))}
                        <option value={CUSTOM_SEC_QUESTION_VALUE}>Write my own custom question...</option>
                      </select>

                      {secQuestionChoice === CUSTOM_SEC_QUESTION_VALUE && (
                        <input
                          type="text"
                          value={secCustomQuestion}
                          onChange={(e) => setSecCustomQuestion(e.target.value.slice(0, 180))}
                          placeholder="e.g., What is my childhood nickname?"
                          className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0E1117] px-3 py-2 text-xs focus:border-amber-500 focus:outline-none"
                        />
                      )}

                      <input
                        type="text"
                        value={secAnswerInput}
                        onChange={(e) => setSecAnswerInput(e.target.value.slice(0, 120))}
                        data-testid="settings-security-answer-input"
                        placeholder="Your secret answer (case-insensitive, stored hashed)"
                        className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0E1117] px-3 py-2 text-xs focus:border-amber-500 focus:outline-none"
                      />
                    </div>

                    <button
                      type="button"
                      data-testid="settings-save-lock-btn"
                      onClick={handleSetupPinAndQuestion}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>Save PIN &amp; Security Question</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* Active Security Question summary */}
                    <div className="rounded-xl border border-amber-200/80 dark:border-amber-900/45 bg-amber-50/70 dark:bg-amber-950/25 px-3.5 py-2.5 flex items-start gap-2.5">
                      <KeyRound className="h-4 w-4 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
                      <div className="min-w-0 text-xs">
                        <div className="font-semibold text-amber-800 dark:text-amber-200">
                          {hasSecurityQuestion
                            ? 'Active Security Question'
                            : 'Security Question Recommended'}
                        </div>
                        <p className="text-[11px] text-amber-700/90 dark:text-amber-200/80 mt-0.5 break-words">
                          {hasSecurityQuestion
                            ? localSettings.chatLockSecurityQuestion
                            : 'Add a Security Question below so you can recover a forgotten PIN without ever losing locked chats.'}
                        </p>
                      </div>
                    </div>

                    {/* Action Selector Tabs (No direct one-click bypass!) */}
                    <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.05] p-1">
                      {(
                        [
                          { id: 'change-pin' as const, label: 'Change PIN' },
                          { id: 'security-question' as const, label: 'Security Q' },
                          { id: 'remove-lock' as const, label: 'Remove Lock' },
                        ]
                      ).map((opt) => {
                        const active = pinActionTab === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            data-testid={`lock-action-tab-${opt.id}`}
                            onClick={() => {
                              setPinActionTab(opt.id);
                              setPinError(null);
                              setPinNotice(null);
                            }}
                            className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-all cursor-pointer ${
                              active
                                ? opt.id === 'remove-lock'
                                  ? 'bg-rose-600 text-white shadow-xs'
                                  : 'bg-white dark:bg-[#19202B] text-[#18181B] dark:text-white shadow-xs'
                                : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    {/* Verification Gate + Selected Action Form */}
                    <div className="rounded-xl border border-[#E7E5E4] dark:border-[#232934] bg-white/95 dark:bg-[#131720] p-3.5 space-y-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#52525B] dark:text-[#D4D4D8] mb-1">
                          {hasSecurityQuestion
                            ? `Verify Security Answer: "${localSettings.chatLockSecurityQuestion}"`
                            : 'Verify Current Chat Lock PIN'}
                        </label>
                        {hasSecurityQuestion ? (
                          <input
                            type="text"
                            data-testid="settings-verify-answer-input"
                            value={verifyAnswerInput}
                            onChange={(e) => setVerifyAnswerInput(e.target.value)}
                            placeholder="Enter your secret answer first..."
                            className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0E1117] px-3 py-2 text-xs focus:border-amber-500 focus:outline-none"
                          />
                        ) : (
                          <input
                            type="password"
                            inputMode="numeric"
                            maxLength={6}
                            data-testid="settings-verify-pin-input"
                            value={verifyCurrentPinInput}
                            onChange={(e) =>
                              setVerifyCurrentPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))
                            }
                            placeholder="Enter current PIN"
                            className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0E1117] px-3 py-2 text-xs font-mono tracking-[0.25em] focus:border-amber-500 focus:outline-none"
                          />
                        )}
                      </div>

                      {pinActionTab === 'change-pin' && (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="password"
                              inputMode="numeric"
                              maxLength={6}
                              value={newPinValue}
                              onChange={(e) =>
                                setNewPinValue(e.target.value.replace(/\D/g, '').slice(0, 6))
                              }
                              placeholder="New 4–6 digit PIN"
                              className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0E1117] px-3 py-2 text-xs font-mono tracking-[0.2em] focus:border-emerald-500 focus:outline-none"
                            />
                            <input
                              type="password"
                              inputMode="numeric"
                              maxLength={6}
                              value={confirmPinValue}
                              onChange={(e) =>
                                setConfirmPinValue(e.target.value.replace(/\D/g, '').slice(0, 6))
                              }
                              placeholder="Confirm new PIN"
                              className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0E1117] px-3 py-2 text-xs font-mono tracking-[0.2em] focus:border-emerald-500 focus:outline-none"
                            />
                          </div>
                          <button
                            type="button"
                            data-testid="settings-change-pin-btn"
                            onClick={handleChangePinVerified}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>Verify &amp; Update PIN</span>
                          </button>
                        </>
                      )}

                      {pinActionTab === 'security-question' && (
                        <>
                          <select
                            value={secQuestionChoice}
                            onChange={(e) => setSecQuestionChoice(e.target.value)}
                            className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0E1117] px-3 py-2 text-xs focus:border-amber-500 focus:outline-none"
                          >
                            {PRESET_SECURITY_QUESTIONS.map((q) => (
                              <option key={q} value={q}>
                                {q}
                              </option>
                            ))}
                            <option value={CUSTOM_SEC_QUESTION_VALUE}>
                              Write my own custom question...
                            </option>
                          </select>
                          {secQuestionChoice === CUSTOM_SEC_QUESTION_VALUE && (
                            <input
                              type="text"
                              value={secCustomQuestion}
                              onChange={(e) => setSecCustomQuestion(e.target.value.slice(0, 180))}
                              placeholder="Write your custom Security Question..."
                              className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0E1117] px-3 py-2 text-xs focus:border-amber-500 focus:outline-none"
                            />
                          )}
                          <input
                            type="text"
                            value={secAnswerInput}
                            onChange={(e) => setSecAnswerInput(e.target.value.slice(0, 120))}
                            placeholder="New secret answer"
                            className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#0E1117] px-3 py-2 text-xs focus:border-amber-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            data-testid="settings-update-secq-btn"
                            onClick={handleUpdateSecurityQuestionVerified}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                          >
                            <HelpCircle className="h-3.5 w-3.5" />
                            <span>Verify &amp; Save Security Question</span>
                          </button>
                        </>
                      )}

                      {pinActionTab === 'remove-lock' && (
                        <>
                          <p className="text-[11px] text-[#71717A] dark:text-[#9CA3AF] leading-relaxed">
                            Removing Chat Lock requires your verified Security Question answer. All locked chats will be safely unlocked — <strong>none will be deleted</strong>.
                          </p>
                          <button
                            type="button"
                            data-testid="settings-remove-lock-verified-btn"
                            onClick={handleRemoveChatLockVerified}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>Verify Answer &amp; Remove Chat Lock</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {pinError && (
                  <p
                    data-testid="settings-pin-error"
                    className="flex items-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300"
                  >
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{pinError}</span>
                  </p>
                )}

                {pinNotice && (
                  <p
                    data-testid="settings-pin-notice"
                    className="flex items-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    <span>{pinNotice}</span>
                  </p>
                )}
              </div>

              {/* Smart Memory 2.0 Manager (Protected by Verification Gate when Vault Lock is active) */}
              <div data-testid="smart-memory-manager" className="space-y-3">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <Brain className="h-4 w-4 nova-accent-text" />
                      <span>Smart Memory 2.0</span>
                      {hasChatLockPin && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            isMemoryVaultLocked
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-400/30'
                              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-400/30'
                          }`}
                        >
                          {isMemoryVaultLocked ? (
                            <>
                              <Lock className="h-2.5 w-2.5" />
                              <span>Locked</span>
                            </>
                          ) : (
                            <>
                              <Unlock className="h-2.5 w-2.5" />
                              <span>Verified</span>
                            </>
                          )}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#71717A] dark:text-[#9CA3AF]">
                      {isMemoryVaultLocked
                        ? 'Your saved memories are private. Verify your Vault PIN or Security Question to view or manage them.'
                        : 'Remembers preferences, style, instructions & ongoing projects. Auto-merges duplicates and blocks sensitive data.'}
                    </p>
                  </div>

                  {!isMemoryVaultLocked && (
                    <div className="flex items-center gap-2.5 shrink-0">
                      {hasChatLockPin && (
                        <button
                          type="button"
                          data-testid="memory-relock-btn"
                          onClick={handleLockMemoryVault}
                          className="inline-flex items-center gap-1 rounded-xl border border-amber-300/80 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/35 px-2.5 py-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/60 transition-colors cursor-pointer"
                        >
                          <Lock className="h-3 w-3" />
                          <span>Lock Now</span>
                        </button>
                      )}
                      <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                        <span>{localSettings.memoryEnabled !== false ? 'On' : 'Off'}</span>
                        <input
                          type="checkbox"
                          data-testid="smart-memory-toggle"
                          checked={localSettings.memoryEnabled !== false}
                          onChange={(e) =>
                            setLocalSettings((prev) => ({ ...prev, memoryEnabled: e.target.checked }))
                          }
                          className="h-4 w-4 cursor-pointer"
                          style={{ accentColor: 'var(--nova-accent)' }}
                        />
                      </label>
                    </div>
                  )}
                </div>

                {/* Locked Memory Verification Gate — ZERO memory text rendered until verified */}
                {isMemoryVaultLocked ? (
                  <div
                    data-testid="memory-vault-lock-gate"
                    className="border-t border-black/[0.07] dark:border-white/[0.08] pt-4 space-y-4"
                  >
                    <div className="flex items-start gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-600 dark:text-violet-300 border border-violet-400/30">
                        <EyeOff className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#18181B] dark:text-white">
                          Memory Vault Protected
                        </div>
                        <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-0.5 leading-relaxed">
                          {smartMemories.length > 0
                            ? `${smartMemories.length} saved ${smartMemories.length === 1 ? 'memory is' : 'memories are'} hidden for your privacy. Verify to read or edit.`
                            : 'Smart Memory is protected by your Vault Lock. Verify to view or add memories.'}
                        </p>
                      </div>
                    </div>

                    {hasSecurityQuestion && (
                      <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] p-1">
                        <button
                          type="button"
                          data-testid="memory-unlock-tab-pin"
                          onClick={() => {
                            setMemoryUnlockMethod('pin');
                            setMemoryUnlockError(null);
                          }}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                            memoryUnlockMethod === 'pin'
                              ? 'bg-white dark:bg-[#19202B] text-[#18181B] dark:text-white shadow-xs'
                              : 'text-[#52525B] dark:text-[#A1A1AA]'
                          }`}
                        >
                          Verify PIN
                        </button>
                        <button
                          type="button"
                          data-testid="memory-unlock-tab-secq"
                          onClick={() => {
                            setMemoryUnlockMethod('security-question');
                            setMemoryUnlockError(null);
                          }}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                            memoryUnlockMethod === 'security-question'
                              ? 'bg-white dark:bg-[#19202B] text-[#18181B] dark:text-white shadow-xs'
                              : 'text-[#52525B] dark:text-[#A1A1AA]'
                          }`}
                        >
                          Security Question
                        </button>
                      </div>
                    )}

                    <div className="space-y-2.5">
                      {memoryUnlockMethod === 'pin' ? (
                        <div>
                          <label className="block text-[11px] font-medium text-[#52525B] dark:text-[#D4D4D8] mb-1">
                            Enter 4–6 Digit Vault PIN
                          </label>
                          <input
                            ref={memoryUnlockInputRef}
                            type="password"
                            inputMode="numeric"
                            maxLength={6}
                            data-testid="memory-unlock-pin-input"
                            value={memoryUnlockPin}
                            onChange={(e) => {
                              setMemoryUnlockPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                              if (memoryUnlockError) setMemoryUnlockError(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleVerifyMemoryVault();
                              }
                            }}
                            placeholder="••••"
                            className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-white dark:bg-[#0E1117] px-3.5 py-2.5 text-sm font-mono tracking-[0.3em] focus:border-violet-500 focus:outline-none"
                          />
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                            {localSettings.chatLockSecurityQuestion}
                          </label>
                          <input
                            ref={memoryUnlockInputRef}
                            type="text"
                            data-testid="memory-unlock-answer-input"
                            value={memoryUnlockAnswer}
                            onChange={(e) => {
                              setMemoryUnlockAnswer(e.target.value);
                              if (memoryUnlockError) setMemoryUnlockError(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleVerifyMemoryVault();
                              }
                            }}
                            placeholder="Enter your secret answer..."
                            className="w-full rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-white dark:bg-[#0E1117] px-3.5 py-2.5 text-xs focus:border-violet-500 focus:outline-none"
                          />
                        </div>
                      )}

                      {memoryUnlockError && (
                        <p
                          data-testid="memory-unlock-error"
                          className="flex items-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300"
                        >
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{memoryUnlockError}</span>
                        </p>
                      )}

                      <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                        <button
                          type="button"
                          data-testid="memory-unlock-submit-btn"
                          onClick={handleVerifyMemoryVault}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white px-4 py-2 text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <Unlock className="h-3.5 w-3.5" />
                          <span>
                            {memoryUnlockMethod === 'pin'
                              ? 'Verify PIN & View Memories'
                              : 'Verify Answer & View Memories'}
                          </span>
                        </button>
                        <span className="text-[10px] text-[#71717A] dark:text-[#9CA3AF]">
                          Auto-locks when Settings closes
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    {!hasChatLockPin && (
                      <div
                        data-testid="memory-lock-setup-banner"
                        className="rounded-2xl border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/25 px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="flex items-start gap-2.5">
                          <Lock className="h-4 w-4 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
                          <p className="text-xs text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                            Want to hide your saved memories from others? Set a Vault PIN &amp; Security Question above so only you can unlock and read them.
                          </p>
                        </div>
                        <button
                          type="button"
                          data-testid="memory-lock-setup-cta"
                          onClick={() => {
                            vaultCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white px-3.5 py-1.5 text-xs font-semibold shrink-0 cursor-pointer"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>Set Memory Lock</span>
                        </button>
                      </div>
                    )}

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <select
                          value={newMemoryCategory}
                          onChange={(e) => setNewMemoryCategory(e.target.value as SmartMemoryCategory)}
                          className="rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#101318] px-3 py-1.5 text-xs focus:border-[var(--nova-accent)] focus:outline-none"
                        >
                          {MEMORY_CATEGORIES.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                        <span className="text-[10px] text-[#71717A] dark:text-[#9CA3AF] tabular-nums">
                          {newMemory.length.toLocaleString()} / 20,000 chars
                        </span>
                      </div>
                      <div className="flex flex-col gap-2">
                        <textarea
                          rows={3}
                          data-testid="smart-memory-input"
                          value={newMemory}
                          onChange={(e) => setNewMemory(e.target.value.slice(0, 20000))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                              e.preventDefault();
                              handleAddMemory();
                            }
                          }}
                          placeholder="Write or paste any short or long personalization memory, rule, or project context..."
                          className="w-full resize-y min-h-[76px] rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#101318] px-3.5 py-2.5 text-xs leading-relaxed focus:border-[var(--nova-accent)] focus:outline-none"
                        />
                        <div className="flex justify-end">
                          <button
                            type="button"
                            data-testid="smart-memory-add-btn"
                            onClick={handleAddMemory}
                            className="nova-accent-bg flex items-center justify-center gap-1 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                          >
                            <Plus className="h-4 w-4" />
                            <span>Add Memory</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {memoryFeedback && (
                      <p className="flex items-center gap-1.5 text-xs nova-accent-text">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                        <span>{memoryFeedback}</span>
                      </p>
                    )}

                    <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                      {smartMemories.length === 0 ? (
                        <div className="rounded-2xl border border-dashed border-[#E7E5E4] dark:border-[#252A32] py-6 text-center text-xs text-[#71717A]">
                          No saved memories yet. Add one above or tell NOVA &ldquo;Remember that...&rdquo; in chat.
                        </div>
                      ) : (
                        smartMemories.map((mem) => {
                          const isEditing = editingMemId === mem.id;
                          return (
                            <div
                              key={mem.id}
                              data-testid={`memory-item-${mem.id}`}
                              className="rounded-xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#FAFAF9] dark:bg-[#101318] px-3.5 py-2.5"
                            >
                              {isEditing ? (
                                <div className="space-y-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <select
                                      value={editingMemCategory}
                                      onChange={(e) =>
                                        setEditingMemCategory(e.target.value as SmartMemoryCategory)
                                      }
                                      className="rounded-lg border border-[#E7E5E4] dark:border-[#252A32] bg-white dark:bg-[#15191E] px-2 py-1 text-[11px]"
                                    >
                                      {MEMORY_CATEGORIES.map((c) => (
                                        <option key={c.id} value={c.id}>
                                          {c.label}
                                        </option>
                                      ))}
                                    </select>
                                    <span className="text-[10px] text-[#71717A] dark:text-[#9CA3AF] tabular-nums">
                                      {editingMemText.length.toLocaleString()} / 20,000 chars
                                    </span>
                                  </div>
                                  <textarea
                                    rows={4}
                                    value={editingMemText}
                                    onChange={(e) => setEditingMemText(e.target.value.slice(0, 20000))}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                                        e.preventDefault();
                                        handleSaveEditMemory();
                                      }
                                      if (e.key === 'Escape') setEditingMemId(null);
                                    }}
                                    autoFocus
                                    className="w-full resize-y min-h-[90px] rounded-lg border border-[var(--nova-accent)] bg-white dark:bg-[#15191E] px-2.5 py-2 text-xs leading-relaxed focus:outline-none"
                                  />
                                  <div className="flex justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setEditingMemId(null)}
                                      className="rounded-lg px-2.5 py-1 text-[11px] text-[#71717A] cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      onClick={handleSaveEditMemory}
                                      className="nova-accent-bg rounded-lg px-3 py-1 text-[11px] font-semibold cursor-pointer"
                                    >
                                      Save
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0 space-y-1">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="rounded-md bg-black/[0.06] dark:bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-medium capitalize text-[#52525B] dark:text-[#A1A1AA]">
                                        {mem.category}
                                      </span>
                                      {mem.pinned && (
                                        <span className="text-[10px] font-medium nova-accent-text">
                                          Pinned
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-xs leading-relaxed text-[#18181B] dark:text-[#F4F4F5] break-words whitespace-pre-wrap">
                                      {mem.content}
                                    </p>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleTogglePinMemory(mem)}
                                      title={mem.pinned ? 'Unpin memory' : 'Pin memory'}
                                      className={`p-1 rounded-lg cursor-pointer ${
                                        mem.pinned
                                          ? 'nova-accent-text'
                                          : 'text-[#71717A] hover:text-[#18181B] dark:hover:text-white'
                                      }`}
                                    >
                                      <Pin className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleStartEditMemory(mem)}
                                      title="Edit memory"
                                      className="p-1 rounded-lg text-[#71717A] hover:text-[#18181B] dark:hover:text-white cursor-pointer"
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveMemory(mem.id)}
                                      title="Delete memory"
                                      className="p-1 rounded-lg text-[#71717A] hover:text-red-500 cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* ABOUT TAB */}
          {activeTab === 'about' && (
            <div className="space-y-5">
              <div className="py-1">
                <p className="text-xs font-bold uppercase tracking-[0.24em] bg-gradient-to-r from-sky-600 via-violet-600 to-rose-500 dark:from-sky-400 dark:via-violet-400 dark:to-rose-400 bg-clip-text text-transparent">
                  NOVA 2.1 PRO
                </p>
                <h3 className="mt-1 text-lg font-semibold">Personal AI Assistant</h3>
                <p className="mt-2 text-sm text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                  Created and developed by <strong className="text-[#18181B] dark:text-white">Jagjit (जगजीत)</strong>.
                  Powered by NOVA 2.1 Pro with Fast, Balanced, Thinking, Emotional, and Pro modes,
                  ElevenLabs Tara natural voice with Auto Voice Precision, automatic Online ↔ Offline AI
                  switching, shared Smart Memory 2.0, Vault Lock, live web search, KaTeX math, PDF
                  creation, and private Firebase Cloud Sync.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 flex items-center justify-end gap-2.5 border-t border-black/[0.07] dark:border-white/[0.08] bg-[#FAFAF9] dark:bg-[#030912] px-6 py-4">
          <button
            type="button"
            onClick={handleCancel}
            className="rounded-full px-4 py-2 text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:bg-[#E7E5E4]/60 dark:hover:bg-[#1F242C] transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            data-testid="settings-save-btn"
            className="nova-accent-bg rounded-full px-5 py-2 text-xs font-semibold transition-colors cursor-pointer"
          >
            Save Changes
          </button>
        </div>
      </div>
    </div>
  );
};

interface OfflineAiSettingsSectionProps {
  isOnline?: boolean;
  activeCharacter: CharacterId;
  addressUserAs: 'name' | 'sir';
}

const OfflineAiSettingsSection: React.FC<OfflineAiSettingsSectionProps> = ({
  isOnline = true,
  activeCharacter,
  addressUserAs,
}) => {
  const [modelState, setModelState] = useState<OfflineModelState>(() =>
    offlineAiController.getState()
  );
  const [testingOfflineTts, setTestingOfflineTts] = useState(false);

  useEffect(() => {
    const unsubscribe = offlineAiController.subscribe(setModelState);
    void offlineAiController.syncCachedStatusFromBrowserCache();
    return unsubscribe;
  }, []);

  const downloadedCount = OFFLINE_ENGINE_CATALOG.filter((spec) => {
    const st = modelState.models?.[spec.id]?.status;
    return st === 'ready' || st === 'cached';
  }).length;

  const anyEngineBusy = OFFLINE_ENGINE_CATALOG.some((spec) => {
    const st = modelState.models?.[spec.id]?.status;
    return st === 'downloading' || st === 'loading';
  });

  const handleTestOfflineTts = () => {
    const isFemale = activeCharacter === 'jarvis-female';
    const callName = addressUserAs === 'sir' ? 'Sir' : 'Jagjit';
    const sample = isFemale
      ? `Hey ${callName}! Main NOVA hoon, aur offline mode mein bhi meri awaaz bilkul clear chal rahi hai.`
      : `Hey ${callName}! Main Jarvis hoon, aur offline mode mein bhi meri awaaz ekdum mast chal rahi hai.`;

    setTestingOfflineTts(true);

    // 1. Prefer native Android TextToSpeech when running inside the APK
    const androidBridge =
      typeof window !== 'undefined'
        ? (window as Window & {
            NovaAndroidBridge?: {
              speakOffline?: (
                text: string,
                langTag: string,
                rate: number,
                pitch: number,
                isFemale: boolean
              ) => boolean;
              stopOfflineSpeech?: () => void;
            };
          }).NovaAndroidBridge
        : undefined;

    if (androidBridge?.speakOffline) {
      try {
        const started = androidBridge.speakOffline(
          sample,
          'hi-IN',
          1.0,
          isFemale ? 1.06 : 0.9,
          isFemale
        );
        if (started) {
          window.setTimeout(() => setTestingOfflineTts(false), 4500);
          return;
        }
      } catch {
        // Fall through to Web Speech API
      }
    }

    // 2. Web Speech API offline synthesis fallback
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(sample);
        utter.lang = 'hi-IN';
        utter.rate = 1.0;
        utter.pitch = isFemale ? 1.08 : 0.88;
        const voices = window.speechSynthesis.getVoices();
        const preferred =
          voices.find(
            (v) =>
              v.lang.toLowerCase().startsWith('hi') &&
              (isFemale ? /female|swara|heera|kalpana|google हिन्दी/i.test(v.name) : /male|madhur|hemant/i.test(v.name))
          ) ||
          voices.find((v) => v.lang.toLowerCase().startsWith('hi')) ||
          voices.find((v) => v.lang.toLowerCase().startsWith('en-in')) ||
          voices[0];
        if (preferred) utter.voice = preferred;
        utter.onend = () => setTestingOfflineTts(false);
        utter.onerror = () => setTestingOfflineTts(false);
        window.speechSynthesis.speak(utter);
        return;
      } catch {
        // ignore
      }
    }

    setTestingOfflineTts(false);
  };

  return (
    <div
      data-testid="offline-ai-settings"
      className="rounded-2xl border border-black/[0.08] dark:border-white/[0.08] bg-white/80 dark:bg-[#0B1220]/70 p-4 space-y-3.5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <WifiOff className="h-4 w-4 text-amber-500 shrink-0" />
            <h4 className="text-sm font-semibold text-[#18181B] dark:text-white">
              Automatic Offline AI Engines
            </h4>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                isOnline
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
              }`}
            >
              {isOnline ? 'Online · Auto-Standby' : 'Offline Active'}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
            NOVA runs Online automatically when internet is available and switches to your downloaded
            model when internet drops ({downloadedCount}/3 downloaded). Downloaded engines stay on
            storage using <strong>0 MB RAM</strong> while you are online. For smooth, lag-free
            phone performance, use <strong>Qwen 2.5 · 0.5B Fast (~380 MB)</strong>.
          </p>
        </div>
      </div>

      {/* 3 Free Downloadable On-Device Offline AI Engines */}
      <div className="space-y-2.5">
        {OFFLINE_ENGINE_CATALOG.map((spec) => {
          const mState = modelState.models?.[spec.id] || {
            status: 'not-downloaded' as const,
            progress: 0,
            file: '',
            device: null,
            error: null,
          };
          const isSelected = modelState.selectedModelId === spec.id;
          const isBusy = mState.status === 'downloading' || mState.status === 'loading';
          const isReady = mState.status === 'ready';
          const isCached = mState.status === 'cached';
          const isBestForPhones = spec.id === 'onnx-community/Qwen2.5-0.5B-Instruct';

          const statusLine = isReady
            ? `Loaded in RAM · ${mState.device === 'webgpu' ? 'WebGPU' : 'Mobile-Safe WASM'}`
            : isBusy
              ? `${mState.file ? `Downloading ${mState.file}` : 'Preparing engine'} (${mState.progress}%)`
              : isCached
                ? isOnline
                  ? 'Saved on device · Ready offline (0 MB RAM used online)'
                  : 'Downloaded on device · Ready offline'
                : `Free one-time download · ${spec.sizeLabel}`;

          const primaryButtonLabel = isBusy
            ? `${mState.progress}%`
            : isReady && isSelected
              ? 'Active in RAM'
              : isCached && isOnline && isSelected
                ? 'Ready for Offline'
                : isCached && isOnline
                  ? 'Set as Default'
                  : isCached || isReady
                    ? 'Load & Use'
                    : `Download (${spec.sizeLabel})`;

          const primaryButtonDisabled =
            anyEngineBusy || (isReady && isSelected) || (isCached && isOnline && isSelected);

          return (
            <div
              key={spec.id}
              data-testid={`offline-engine-card-${spec.shortName.toLowerCase().replace(/\s+/g, '-')}`}
              className={`rounded-xl border p-3 space-y-2 transition-colors ${
                isSelected
                  ? 'border-sky-500/45 dark:border-cyan-400/40 bg-sky-500/[0.04] dark:bg-cyan-400/[0.05]'
                  : 'border-black/[0.07] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.025]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-xs font-semibold text-[#18181B] dark:text-white">
                      {spec.name}
                    </p>
                    <span
                      className={`text-[10.5px] font-semibold ${
                        isBestForPhones
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-sky-700 dark:text-cyan-300'
                      }`}
                    >
                      {isBestForPhones ? 'Best for Phones · Zero Lag' : spec.tag}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] mt-0.5 leading-snug">
                    {spec.description}
                  </p>
                  <p className="text-[11px] font-medium text-[#3F3F46] dark:text-[#D4D4D8] mt-1">
                    {statusLine}
                  </p>
                </div>
                <span className="text-[10.5px] font-medium text-[#71717A] dark:text-[#A1A1AA] whitespace-nowrap shrink-0">
                  {spec.languages}
                </span>
              </div>

              {isBusy && (
                <div className="w-full h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-500 to-sky-500 transition-all duration-300"
                    style={{ width: `${Math.max(5, Math.min(100, mState.progress))}%` }}
                  />
                </div>
              )}

              {mState.error && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400">
                  {mState.error}
                </p>
              )}

              <div className="flex items-center gap-2 flex-wrap pt-0.5">
                <button
                  type="button"
                  disabled={primaryButtonDisabled}
                  onClick={() => {
                    triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                    if (isCached && isOnline) {
                      // Select without loading ~1GB into phone RAM while online
                      offlineAiController.selectModel(spec.id);
                      return;
                    }
                    void offlineAiController.downloadOrLoadModel(spec.id, {
                      keepInRam: !isOnline,
                    });
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 disabled:cursor-default ${
                    (isReady && isSelected) || (isCached && isOnline && isSelected)
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#18181B] text-white dark:bg-white dark:text-[#09090B] hover:opacity-90'
                  }`}
                >
                  {isBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (isReady && isSelected) || (isCached && isOnline && isSelected) ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  <span>{primaryButtonLabel}</span>
                </button>

                {isReady && !isBusy && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                      offlineAiController.unloadFromMemory();
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-black/[0.1] dark:border-white/[0.12] px-2.5 py-2 text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap cursor-pointer"
                    title="Release RAM while keeping offline model saved on storage"
                  >
                    <span>Free RAM</span>
                  </button>
                )}

                {(isCached || isReady) && !isBusy && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                      void offlineAiController.clearCachedModel(spec.id);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors whitespace-nowrap cursor-pointer"
                    title={`Remove ${spec.name} cache`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clear</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Offline TTS Voice Test */}
      <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-black/[0.06] dark:border-white/[0.06]">
        <span className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
          Offline Text-to-Speech runs locally with Android/Browser voice
        </span>
        <button
          type="button"
          onClick={handleTestOfflineTts}
          disabled={testingOfflineTts}
          className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.1] dark:border-white/[0.12] px-3 py-2 text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
        >
          <Volume2 className="h-3.5 w-3.5" />
          <span>{testingOfflineTts ? 'Speaking Offline…' : 'Test Offline Voice'}</span>
        </button>
      </div>
    </div>
  );
};
