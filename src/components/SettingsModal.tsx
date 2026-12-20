import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  X,
  ChevronRight,
  ChevronLeft,
  Palette,
  Cpu,
  Volume2,
  Sliders,
  Brain,
  Lock,
  Info,
  Cloud,
  LogIn,
  LogOut,
  RefreshCw,
  Loader2,
  Sun,
  Moon,
  Monitor,
  Check,
  Play,
  Plus,
  Trash2,
  Pin,
  Unlock,
  Zap,
  Sparkles,
  Heart,
  Crown,
  UserCheck,
  ShieldCheck,
  AlertCircle,
  Edit2,
  KeyRound,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  DEFAULT_BOY_VOICE_URI,
  DEFAULT_GIRL_VOICE_URI,
  getStudioVoiceShortName,
} from '../utils/studioVoices.ts';
import {
  UserSettings,
  VoiceTonePreset,
  AccentColor,
  ThemeMode,
  ReasoningMode,
  RoutingMode,
  ProviderId,
  ResponseLength,
  ResponseStyle,
  LearningPreference,
  SmartMemoryItem,
  SmartMemoryCategory,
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
  verifyVaultAccess,
} from '../utils/chatVault.ts';
import { getAuthHeaders } from '../firebase.ts';
import {
  SOLID_ACCENT_THEMES,
  MIXED_ACCENT_THEMES,
  getAccentThemeMeta,
} from '../utils/accentThemes.ts';
import { apiUrl } from '../utils/apiBase.ts';
import { upsertSmartMemory, normalizeSmartMemories } from '../utils/smartMemory.ts';
import type { CloudSyncState, AccountUsageInfo } from '../hooks/useCloudSync.ts';
import type { CharacterId } from '../types/character.ts';
import { NovaLogo } from './NovaLogo.tsx';

export type SettingsTabId = 'general' | 'account' | 'voice' | 'privacy' | 'about';

type SettingsPage =
  | 'root'
  | 'account'
  | 'appearance'
  | 'intelligence'
  | 'voice'
  | 'personalization'
  | 'memory'
  | 'security'
  | 'about';

interface ProviderStatusEntry {
  id: string;
  name: string;
  role: string;
  engineRoleLabel?: string;
  configured: boolean;
  verified?: boolean;
  status: string;
  lastLatencyMs: number | null;
  lastTestMessage?: string | null;
  lastError?: string | null;
  cooldownRemainingSec?: number;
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
  onDeleteAllCloudMemories?: (ids: string[]) => void;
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

const REASONING_MODES: Array<{
  id: ReasoningMode;
  label: string;
  desc: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'fast', label: 'Fast', desc: 'Instant lightweight responses', icon: Zap },
  { id: 'balanced', label: 'Balanced', desc: 'Fast & accurate everyday assistant', icon: Sparkles },
  { id: 'thinking', label: 'Thinking', desc: 'Step-by-step deeper reasoning', icon: Brain },
  { id: 'emotional', label: 'Emotional', desc: 'Warm, empathetic conversation', icon: Heart },
  { id: 'pro', label: 'Pro', desc: 'Maximum depth for hard problems', icon: Crown },
];

const PROVIDER_CHOICES: Array<{ id: ProviderId | 'auto'; label: string }> = [
  { id: 'auto', label: 'Auto (Recommended)' },
  { id: 'gemini', label: 'Google Gemini' },
  { id: 'groq', label: 'Groq' },
  { id: 'mistral', label: 'Mistral' },
  { id: 'pollinations', label: 'Pollinations' },
];

const PAGE_TITLES: Record<SettingsPage, string> = {
  root: 'Settings',
  account: 'Account & Sync',
  appearance: 'Appearance',
  intelligence: 'Intelligence & Models',
  voice: 'Voice & Speech',
  personalization: 'Personalization',
  memory: 'Smart Memory',
  security: 'Security & Chat Lock',
  about: 'About Xenosh',
};

function mapInitialTabToPage(tab?: SettingsTabId): SettingsPage {
  if (tab === 'account') return 'account';
  if (tab === 'voice') return 'voice';
  if (tab === 'privacy') return 'memory';
  if (tab === 'about') return 'about';
  return 'root';
}

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
}> = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 cursor-pointer ${
      checked ? 'nova-accent-bg' : 'bg-black/15 dark:bg-white/15'
    }`}
  >
    <span
      className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition-transform duration-150 ${
        checked ? 'translate-x-5.5' : 'translate-x-0.5'
      }`}
    />
  </button>
);

const MenuRow: React.FC<{
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  trailing?: React.ReactNode;
  onClick: () => void;
}> = ({ icon, title, subtitle, trailing, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-white/35 dark:hover:bg-white/[0.06] active:bg-white/50 dark:active:bg-white/[0.09] transition-colors cursor-pointer"
  >
    <div className="flex items-center gap-3 min-w-0">
      <div className="nova-settings-icon-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-[#3F3F46] dark:text-[#E4E4E7]">
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-[14px] font-medium text-[#18181B] dark:text-[#F4F4F5] truncate">
          {title}
        </div>
        {subtitle && (
          <div className="text-[12px] text-[#71717A] dark:text-[#9CA3AF] truncate">{subtitle}</div>
        )}
      </div>
    </div>
    <div className="flex items-center gap-2 shrink-0">
      {trailing}
      <ChevronRight className="h-4 w-4 text-[#A1A1AA] dark:text-[#71717A]" />
    </div>
  </button>
);

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  initialTab = 'general',
  onClose,
  settings,
  onSaveSettings,
  onPreviewAppearance,
  onTestVoice,
  onResetChatLockPin,
  onUpsertCloudMemory,
  onDeleteCloudMemory,
  onDeleteAllCloudMemories,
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
  const [page, setPage] = useState<SettingsPage>('root');
  const [draft, setDraft] = useState<UserSettings>(settings);
  const [providers, setProviders] = useState<ProviderStatusEntry[]>([]);
  const [loadingProviders, setLoadingProviders] = useState(false);

  // Smart Memory 2.0 state (add, filter, inline review/edit, sensitive-data warning)
  const [newMemoryText, setNewMemoryText] = useState('');
  const [newMemoryCategory, setNewMemoryCategory] = useState<SmartMemoryCategory>('fact');
  const [memoryFilter, setMemoryFilter] = useState<'all' | SmartMemoryCategory>('all');
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editingMemoryText, setEditingMemoryText] = useState('');
  const [editingMemoryCategory, setEditingMemoryCategory] = useState<SmartMemoryCategory>('fact');
  const [memoryFeedback, setMemoryFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [memoryVaultUnlocked, setMemoryVaultUnlocked] = useState(false);
  const [vaultPinInput, setVaultPinInput] = useState('');
  const [vaultPinError, setVaultPinError] = useState<string | null>(null);

  // Chat Lock Security state
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [securityQuestion, setSecurityQuestion] = useState(
    settings.chatLockSecurityQuestion || PRESET_SECURITY_QUESTIONS[0]
  );
  const [securityAnswer, setSecurityAnswer] = useState('');
  const [pinStatusMsg, setPinStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const wasOpenRef = React.useRef(false);
  const customInstructionsDirtyRef = React.useRef(false);
  const customInstructionsTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftRef = React.useRef<UserSettings>(draft);
  draftRef.current = draft;

  const [cacheClearing, setCacheClearing] = useState(false);
  const [cacheClearMsg, setCacheClearMsg] = useState<string | null>(null);

  const flushCustomInstructions = useCallback(() => {
    if (customInstructionsTimerRef.current) {
      clearTimeout(customInstructionsTimerRef.current);
      customInstructionsTimerRef.current = null;
    }
    if (!customInstructionsDirtyRef.current) return;
    customInstructionsDirtyRef.current = false;
    onSaveSettings(draftRef.current);
  }, [onSaveSettings]);

  const handleModalClose = useCallback(() => {
    flushCustomInstructions();
    onClose();
  }, [flushCustomInstructions, onClose]);

  useEffect(() => {
    return () => {
      if (customInstructionsTimerRef.current) {
        clearTimeout(customInstructionsTimerRef.current);
      }
    };
  }, []);

  // Only reset active page & transient PIN/vault fields when the modal transitions from closed -> open
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      customInstructionsDirtyRef.current = false;
      setDraft(settings);
      setPage(mapInitialTabToPage(initialTab));
      setMemoryVaultUnlocked(!settings.chatLockPinHash);
      setVaultPinInput('');
      setVaultPinError(null);
      setPinStatusMsg(null);
      setCacheClearMsg(null);
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setSecurityQuestion(settings.chatLockSecurityQuestion || PRESET_SECURITY_QUESTIONS[0]);
      setSecurityAnswer('');
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, initialTab, settings]);

  // Keep draft synced to committed settings while open without clobbering active Custom Instructions typing
  useEffect(() => {
    if (isOpen) {
      setDraft((prev) =>
        customInstructionsDirtyRef.current
          ? { ...settings, customInstructions: prev.customInstructions }
          : settings
      );
    }
  }, [isOpen, settings]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        flushCustomInstructions();
        if (page !== 'root') setPage('root');
        else handleModalClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, page, handleModalClose, flushCustomInstructions]);

  const [testingProviders, setTestingProviders] = useState(false);
  const [testingProviderId, setTestingProviderId] = useState<string | null>(null);
  const hasAutoTestedRef = React.useRef(false);

  const testProvidersLive = useCallback(
    async (providerId: string = 'all') => {
      if (!isOnline) return;
      if (providerId === 'all') setTestingProviders(true);
      else setTestingProviderId(providerId);
      try {
        const headers = await getAuthHeaders();
        const res = await fetch(apiUrl('/api/providers/test'), {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ providerId }),
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.providers)) {
            setProviders(data.providers);
          }
        }
      } catch {
        // Keep current snapshot on transient error
      } finally {
        if (providerId === 'all') setTestingProviders(false);
        else setTestingProviderId(null);
      }
    },
    [isOnline]
  );

  const fetchProviders = useCallback(
    async (autoVerifyIfUnchecked = false) => {
      if (!isOnline) return;
      setLoadingProviders(true);
      try {
        const headers = await getAuthHeaders();
        const res = await fetch(apiUrl('/api/providers/status'), { headers });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.providers)) {
            setProviders(data.providers);
            const hasUnverifiedConfigured = data.providers.some(
              (p: ProviderStatusEntry) =>
                p.configured && !p.verified && p.status !== 'failed' && p.status !== 'unavailable'
            );
            if (autoVerifyIfUnchecked && hasUnverifiedConfigured && !hasAutoTestedRef.current) {
              hasAutoTestedRef.current = true;
              void testProvidersLive('all');
            }
          }
        }
      } catch {
        // Ignore silent status fetch errors
      } finally {
        setLoadingProviders(false);
      }
    },
    [isOnline, testProvidersLive]
  );

  // ElevenLabs API Key & Live Discovered Voices State (key is never stored in localStorage)
  interface ElevenVoiceItem {
    voiceId: string;
    uri: string;
    name: string;
    gender: 'male' | 'female';
    accent: string;
    description: string;
    isHindiFriendly: boolean;
  }
  const [elevenKeyInput, setElevenKeyInput] = useState('');
  const [showElevenKey, setShowElevenKey] = useState(false);
  const [elevenConfigured, setElevenConfigured] = useState(false);
  const [elevenVerified, setElevenVerified] = useState(false);
  const [elevenMaskedKey, setElevenMaskedKey] = useState<string | null>(null);
  const [elevenSource, setElevenSource] = useState<'env' | 'vault' | null>(null);
  const [elevenGirlVoices, setElevenGirlVoices] = useState<ElevenVoiceItem[]>([]);
  const [elevenBoyVoices, setElevenBoyVoices] = useState<ElevenVoiceItem[]>([]);
  const [elevenRecGirlId, setElevenRecGirlId] = useState<string | null>(null);
  const [elevenRecBoyId, setElevenRecBoyId] = useState<string | null>(null);
  const [elevenLoading, setElevenLoading] = useState(false);
  const [elevenSaving, setElevenSaving] = useState(false);
  const [elevenError, setElevenError] = useState<string | null>(null);
  const [elevenNotice, setElevenNotice] = useState<string | null>(null);

  // Stable ref for commitPatch so ElevenLabs hooks stay above `if (!isOpen) return null;`
  const commitPatchRef = useRef<(patch: Partial<UserSettings>) => void>(() => {});

  const applyElevenStatusPayload = useCallback(
    (data: any, autoPickDefaults = false) => {
      setElevenConfigured(Boolean(data?.configured));
      setElevenVerified(Boolean(data?.verified));
      setElevenMaskedKey(data?.maskedKey || null);
      setElevenSource(data?.source || null);
      const girls: ElevenVoiceItem[] = Array.isArray(data?.voices?.girl) ? data.voices.girl : [];
      const boys: ElevenVoiceItem[] = Array.isArray(data?.voices?.boy) ? data.voices.boy : [];
      setElevenGirlVoices(girls);
      setElevenBoyVoices(boys);
      setElevenRecGirlId(data?.recommendedGirlVoiceId || girls[0]?.voiceId || null);
      setElevenRecBoyId(data?.recommendedBoyVoiceId || boys[0]?.voiceId || null);
      setElevenError(data?.error || null);

      if (autoPickDefaults && data?.verified) {
        const bestGirlUri = data?.recommendedGirlVoiceId
          ? `elevenlabs:${data.recommendedGirlVoiceId}`
          : girls[0]?.uri;
        const bestBoyUri = data?.recommendedBoyVoiceId
          ? `elevenlabs:${data.recommendedBoyVoiceId}`
          : boys[0]?.uri;
        const patch: Partial<UserSettings> = {};
        if (bestGirlUri) patch.femaleVoiceURI = bestGirlUri;
        if (bestBoyUri) patch.maleVoiceURI = bestBoyUri;
        if (bestGirlUri) {
          patch.activeCharacter = 'jarvis-female';
          patch.voiceURI = bestGirlUri;
          patch.selectedVoiceId = bestGirlUri;
        }
        if (Object.keys(patch).length > 0) {
          commitPatchRef.current(patch);
        }
      }
    },
    []
  );

  const fetchElevenLabsStatus = useCallback(
    async (refresh = false) => {
      if (!isOnline) return;
      setElevenLoading(true);
      setElevenError(null);
      try {
        const headers = await getAuthHeaders();
        const res = await fetch(apiUrl(`/api/tts/status${refresh ? '?refresh=1' : ''}`), { headers });
        if (res.ok) {
          const data = await res.json();
          applyElevenStatusPayload(data, false);
        }
      } catch {
        setElevenError('Could not check ElevenLabs status.');
      } finally {
        setElevenLoading(false);
      }
    },
    [isOnline, applyElevenStatusPayload]
  );

  useEffect(() => {
    if (isOpen && page === 'voice') {
      void fetchElevenLabsStatus(false);
    }
  }, [isOpen, page, fetchElevenLabsStatus]);

  const handleSaveElevenKey = useCallback(async () => {
    const trimmed = elevenKeyInput.trim();
    if (!trimmed) {
      setElevenError('Pehle apna ElevenLabs API key paste karein.');
      return;
    }
    setElevenSaving(true);
    setElevenError(null);
    setElevenNotice(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(apiUrl('/api/tts/config'), {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setElevenError(data?.error || 'ElevenLabs key verify nahi ho saka.');
        return;
      }
      setElevenKeyInput('');
      setShowElevenKey(false);
      applyElevenStatusPayload(data, true);
      const pickedGirl = data?.voices?.girl?.[0]?.name;
      setElevenNotice(
        pickedGirl
          ? `Connected! Best Girl voice "${pickedGirl}" select kar di gayi hai.`
          : 'ElevenLabs API key verified aur connect ho gaya!'
      );
    } catch {
      setElevenError('Server se connect nahi ho saka. Dobara try karein.');
    } finally {
      setElevenSaving(false);
    }
  }, [elevenKeyInput, applyElevenStatusPayload]);

  const handleRemoveElevenKey = useCallback(async () => {
    setElevenSaving(true);
    setElevenError(null);
    setElevenNotice(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(apiUrl('/api/tts/config'), {
        method: 'DELETE',
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setElevenError(data?.error || 'Key remove nahi ho saka.');
        return;
      }
      setElevenNotice('ElevenLabs API key aur voice cache clear kar diya gaya.');
      commitPatchRef.current({
        femaleVoiceURI: DEFAULT_GIRL_VOICE_URI,
        maleVoiceURI: DEFAULT_BOY_VOICE_URI,
        voiceURI: DEFAULT_GIRL_VOICE_URI,
        selectedVoiceId: DEFAULT_GIRL_VOICE_URI,
      });
      await fetchElevenLabsStatus(true);
    } catch {
      setElevenError('Key remove karne mein dikkat aayi.');
    } finally {
      setElevenSaving(false);
    }
  }, [fetchElevenLabsStatus]);

  useEffect(() => {
    if (isOpen && page === 'intelligence') {
      void fetchProviders(true);
    }
    if (!isOpen) {
      hasAutoTestedRef.current = false;
    }
  }, [isOpen, page, fetchProviders]);

  const commitPatch = (patch: Partial<UserSettings>) => {
    const next: UserSettings = { ...draft, ...patch };
    setDraft(next);
    onSaveSettings(next);
  };
  commitPatchRef.current = commitPatch;

  if (!isOpen) return null;

  const smartMemories = normalizeSmartMemories(draft.smartMemories, draft.memories);
  const activeAccentMeta = getAccentThemeMeta(draft.accentColor);
  const hasChatLockPin = Boolean(draft.chatLockPinHash);
  const activeModeLabel =
    REASONING_MODES.find((m) => m.id === (draft.reasoningMode || 'balanced'))?.label || 'Balanced';

  const handleAddMemory = () => {
    setMemoryFeedback(null);
    const clean = newMemoryText.trim();
    if (!clean) return;
    const res = upsertSmartMemory(smartMemories, {
      content: clean,
      category: newMemoryCategory,
      pinned: false,
      autoExtracted: false,
    });
    if (res.action === 'rejected_sensitive') {
      setMemoryFeedback({
        type: 'err',
        text: 'Blocked for your privacy: sensitive credentials, OTPs, card numbers, or API keys are never stored in Smart Memory.',
      });
      return;
    }
    if (!res.saved) return;
    commitPatch({
      smartMemories: res.memories,
      memories: res.memories.map((m) => m.content),
    });
    onUpsertCloudMemory?.(res.saved);
    setNewMemoryText('');
    setMemoryFeedback({
      type: 'ok',
      text: res.action === 'merged' ? 'Updated existing matching memory.' : 'Saved to your private Smart Memory.',
    });
  };

  const handleStartEditMemory = (item: SmartMemoryItem) => {
    setMemoryFeedback(null);
    setEditingMemoryId(item.id);
    setEditingMemoryText(item.content);
    setEditingMemoryCategory(item.category || 'fact');
  };

  const handleSaveEditMemory = (item: SmartMemoryItem) => {
    setMemoryFeedback(null);
    const clean = editingMemoryText.trim();
    if (!clean) return;
    const res = upsertSmartMemory(smartMemories, {
      id: item.id,
      content: clean,
      category: editingMemoryCategory,
      pinned: item.pinned,
      autoExtracted: false,
      createdAt: item.createdAt,
      updatedAt: Date.now(),
    });
    if (res.action === 'rejected_sensitive') {
      setMemoryFeedback({
        type: 'err',
        text: 'Blocked: sensitive secrets/passwords cannot be saved to Smart Memory.',
      });
      return;
    }
    if (!res.saved) return;
    commitPatch({
      smartMemories: res.memories,
      memories: res.memories.map((m) => m.content),
    });
    onUpsertCloudMemory?.(res.saved);
    setEditingMemoryId(null);
    setEditingMemoryText('');
    setMemoryFeedback({ type: 'ok', text: 'Memory corrected and synced.' });
  };

  const handleTogglePinMemory = (id: string) => {
    const nextList = smartMemories.map((m) =>
      m.id === id ? { ...m, pinned: !m.pinned, updatedAt: Date.now() } : m
    );
    const updatedItem = nextList.find((m) => m.id === id);
    commitPatch({
      smartMemories: nextList,
      memories: nextList.map((m) => m.content),
    });
    if (updatedItem) onUpsertCloudMemory?.(updatedItem);
  };

  const handleDeleteMemory = (id: string) => {
    if (editingMemoryId === id) {
      setEditingMemoryId(null);
      setEditingMemoryText('');
    }
    const nextList = smartMemories.filter((m) => m.id !== id);
    commitPatch({
      smartMemories: nextList,
      memories: nextList.map((m) => m.content),
    });
    onDeleteCloudMemory?.(id);
  };

  const handleClearAllMemories = () => {
    if (smartMemories.length === 0) return;
    const ids = smartMemories.map((m) => m.id);
    setEditingMemoryId(null);
    setEditingMemoryText('');
    commitPatch({
      smartMemories: [],
      memories: [],
    });
    onDeleteAllCloudMemories?.(ids);
    setMemoryFeedback({
      type: 'ok',
      text: 'All saved memories permanently cleared.',
    });
  };

  const handleCleanCache = async () => {
    setCacheClearing(true);
    setCacheClearMsg(null);
    try {
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys().catch(() => []);
        await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)));
      }
      if (isOnline) {
        const headers = await getAuthHeaders().catch(() => ({}));
        await fetch(apiUrl('/api/cache/clear'), { method: 'POST', headers }).catch(() => null);
      }
      setCacheClearMsg('App & voice cache cleared!');
    } catch {
      setCacheClearMsg('Local cache cleared!');
    } finally {
      setCacheClearing(false);
    }
  };

  const handleUnlockVault = async () => {
    setVaultPinError(null);
    if (!draft.chatLockPinHash) {
      setMemoryVaultUnlocked(true);
      return;
    }
    const result = verifyVaultAccess({
      method: 'pin',
      pin: vaultPinInput,
      pinHash: draft.chatLockPinHash,
    });
    if (result.ok) {
      setMemoryVaultUnlocked(true);
      setVaultPinInput('');
    } else {
      setVaultPinError(result.error || 'Incorrect PIN');
    }
  };

  const handleSavePin = async () => {
    setPinStatusMsg(null);
    if (hasChatLockPin) {
      const validCurrent = await verifyChatPin(currentPin, draft.chatLockPinHash || '');
      if (!validCurrent) {
        setPinStatusMsg({ type: 'err', text: 'Current PIN is incorrect.' });
        return;
      }
    }
    if (!isValidChatPin(newPin)) {
      setPinStatusMsg({ type: 'err', text: 'PIN must be 4 to 6 digits.' });
      return;
    }
    if (newPin !== confirmPin) {
      setPinStatusMsg({ type: 'err', text: 'PINs do not match.' });
      return;
    }
    if (!isValidSecurityQuestion(securityQuestion) || !isValidSecurityAnswer(securityAnswer)) {
      setPinStatusMsg({
        type: 'err',
        text: 'Please provide a security question and answer (at least 2 characters).',
      });
      return;
    }

    const [pinHash, answerHash] = await Promise.all([
      hashChatPin(newPin),
      hashSecurityAnswer(securityAnswer),
    ]);

    commitPatch({
      chatLockPinHash: pinHash,
      chatLockSecurityQuestion: securityQuestion.trim(),
      chatLockSecurityAnswerHash: answerHash,
    });
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setSecurityAnswer('');
    setPinStatusMsg({ type: 'ok', text: 'Chat Lock PIN saved.' });
  };

  const handleRemovePin = async () => {
    setPinStatusMsg(null);
    if (hasChatLockPin) {
      const validCurrent = await verifyChatPin(currentPin, draft.chatLockPinHash || '');
      if (!validCurrent) {
        setPinStatusMsg({ type: 'err', text: 'Enter your current PIN to remove Chat Lock.' });
        return;
      }
    }
    commitPatch({
      chatLockPinHash: '',
      chatLockSecurityQuestion: '',
      chatLockSecurityAnswerHash: '',
    });
    onResetChatLockPin?.();
    setCurrentPin('');
    setPinStatusMsg({ type: 'ok', text: 'Chat Lock removed.' });
  };

  const userInitial = (cloudUser?.displayName || cloudUser?.email || 'G')[0]?.toUpperCase() || 'G';

  return (
    <div
      className="nova-backdrop-fade fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/38 dark:bg-black/48 backdrop-blur-md p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleModalClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Xenosh Settings"
        className="nova-modal-enter nova-settings-shell flex h-[88dvh] sm:h-[640px] w-full sm:max-w-[520px] flex-col overflow-hidden rounded-t-[30px] sm:rounded-[30px]"
      >
        {/* Frosted Liquid-Glass Modal Header */}
        <div className="nova-settings-header flex shrink-0 items-center justify-between px-4 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            {page !== 'root' && (
              <button
                type="button"
                onClick={() => {
                  flushCustomInstructions();
                  setPage('root');
                }}
                aria-label="Back to settings menu"
                className="nova-settings-icon-btn flex h-8 w-8 items-center justify-center rounded-full text-[#3F3F46] dark:text-[#E4E4E7] hover:scale-[1.04] active:scale-[0.96] transition-transform cursor-pointer"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}
            <h2 className="text-[16px] font-semibold tracking-tight text-[#18181B] dark:text-white truncate">
              {PAGE_TITLES[page]}
            </h2>
          </div>

          <button
            type="button"
            onClick={handleModalClose}
            aria-label="Close settings"
            className="nova-settings-icon-btn flex h-8 w-8 items-center justify-center rounded-full text-[#52525B] dark:text-[#D4D4D8] hover:text-[#18181B] dark:hover:text-white hover:scale-[1.04] active:scale-[0.96] transition-transform cursor-pointer"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto">
          {page === 'root' && (
            <div className="p-3 sm:p-4 space-y-4">
              {/* Account Entry Card */}
              <div className="nova-settings-card overflow-hidden rounded-[26px]">
                <button
                  type="button"
                  onClick={() => setPage('account')}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-white/35 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {cloudUser?.photoURL ? (
                      <img
                        src={cloudUser.photoURL}
                        alt={cloudUser.displayName || 'Account'}
                        className="h-10 w-10 rounded-full object-cover shrink-0"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="nova-accent-bg flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold">
                        {userInitial}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold text-[#18181B] dark:text-white truncate">
                        {cloudUser ? cloudUser.displayName || 'Xenosh Account' : 'Sign in with Google'}
                      </div>
                      <div className="text-[12px] text-[#71717A] dark:text-[#9CA3AF] truncate">
                        {cloudUser
                          ? cloudUser.email || 'Cloud sync enabled'
                          : 'Sync chats, settings & memory across devices'}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#A1A1AA] dark:text-[#71717A]" />
                </button>
              </div>

              {/* Main Grouped Options List */}
              <div className="nova-settings-card overflow-hidden rounded-[26px] divide-y divide-black/[0.06] dark:divide-white/[0.08]">
                <MenuRow
                  icon={<Palette className="h-4.5 w-4.5" />}
                  title="Appearance"
                  subtitle={`${draft.theme[0].toUpperCase() + draft.theme.slice(1)} · ${activeAccentMeta.name}`}
                  trailing={
                    <span
                      className="h-3.5 w-3.5 rounded-full border border-black/15 dark:border-white/25"
                      style={{ backgroundColor: activeAccentMeta.swatchDark }}
                    />
                  }
                  onClick={() => setPage('appearance')}
                />
                <MenuRow
                  icon={<Cpu className="h-4.5 w-4.5" />}
                  title="Intelligence & Models"
                  subtitle={`${activeModeLabel} · ${draft.routingMode === 'manual' ? 'Manual' : 'Auto routing'}`}
                  onClick={() => setPage('intelligence')}
                />
                <MenuRow
                  icon={<Volume2 className="h-4.5 w-4.5" />}
                  title="Voice & Speech"
                  subtitle={`${
                    draft.activeCharacter === 'jarvis-male'
                      ? `${getStudioVoiceShortName('jarvis-male', draft.maleVoiceURI)} (Boy)`
                      : `${getStudioVoiceShortName('jarvis-female', draft.femaleVoiceURI)} (Girl)`
                  } · ${draft.autoVoicePrecision !== false ? 'Auto Precision' : 'Standard'}`}
                  onClick={() => setPage('voice')}
                />
                <MenuRow
                  icon={<Sliders className="h-4.5 w-4.5" />}
                  title="Personalization"
                  subtitle={`${draft.responseStyle[0].toUpperCase() + draft.responseStyle.slice(1)} · ${draft.responseLength[0].toUpperCase() + draft.responseLength.slice(1)}`}
                  onClick={() => setPage('personalization')}
                />
                <MenuRow
                  icon={<Brain className="h-4.5 w-4.5" />}
                  title="Smart Memory"
                  subtitle={
                    draft.memoryEnabled
                      ? `${smartMemories.length} saved ${smartMemories.length === 1 ? 'memory' : 'memories'}`
                      : 'Paused'
                  }
                  onClick={() => setPage('memory')}
                />
                <MenuRow
                  icon={<Lock className="h-4.5 w-4.5" />}
                  title="Security & Chat Lock"
                  subtitle={hasChatLockPin ? 'PIN protection enabled' : 'Not configured'}
                  onClick={() => setPage('security')}
                />
              </div>

              {/* Storage & About Group */}
              <div className="nova-settings-card overflow-hidden rounded-[26px] divide-y divide-black/[0.06] dark:divide-white/[0.08]">
                <MenuRow
                  icon={
                    cacheClearing ? (
                      <Loader2 className="h-4.5 w-4.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-4.5 w-4.5" />
                    )
                  }
                  title="Clean Cache"
                  subtitle={cacheClearMsg || 'Clear voice, search & app temp cache'}
                  onClick={() => void handleCleanCache()}
                />
                <MenuRow
                  icon={<Info className="h-4.5 w-4.5" />}
                  title="About Xenosh"
                  subtitle="Xenosh 2.1 Pro"
                  onClick={() => setPage('about')}
                />
              </div>
            </div>
          )}

          {/* 1. ACCOUNT & CLOUD SYNC */}
          {page === 'account' && (
            <div className="p-4 space-y-4">
              <div className="nova-settings-card rounded-[26px] p-4 space-y-4">
                <div className="flex items-center gap-3.5">
                  {cloudUser?.photoURL ? (
                    <img
                      src={cloudUser.photoURL}
                      alt={cloudUser.displayName || 'User'}
                      className="h-12 w-12 rounded-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="nova-accent-bg flex h-12 w-12 items-center justify-center rounded-full text-base font-semibold">
                      {userInitial}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-semibold text-[#18181B] dark:text-white truncate">
                      {cloudUser ? cloudUser.displayName || 'Signed in' : 'Guest Mode'}
                    </div>
                    <div className="text-xs text-[#71717A] dark:text-[#9CA3AF] truncate">
                      {cloudUser?.email || 'Sign in to back up chats & preferences'}
                    </div>
                  </div>
                </div>

                {cloudSyncError && (
                  <div className="flex items-start gap-2 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 p-3 text-xs text-red-700 dark:text-red-300">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{cloudSyncError}</span>
                  </div>
                )}

                {!cloudUser ? (
                  <button
                    type="button"
                    disabled={authBusy || !isOnline}
                    onClick={onSignInWithGoogle}
                    className="nova-accent-bg flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {authBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
                    <span>Continue with Google</span>
                  </button>
                ) : (
                  <div className="space-y-2.5">
                    <div className="nova-settings-tile flex items-center justify-between rounded-2xl px-3.5 py-2.5 text-xs">
                      <span className="flex items-center gap-2 text-[#52525B] dark:text-[#A1A1AA]">
                        <Cloud className="h-4 w-4 nova-accent-text" />
                        <span>
                          {cloudSyncState === 'syncing'
                            ? 'Syncing...'
                            : cloudSyncState === 'synced'
                            ? `Synced · ${cloudChatCount} chats`
                            : 'Ready'}
                        </span>
                      </span>
                      {lastSyncedAt && (
                        <span className="text-[11px] text-[#71717A]">
                          {new Date(lastSyncedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      )}
                    </div>

                    {accountUsage && (
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="nova-settings-tile rounded-2xl px-3.5 py-2.5">
                          <div className="text-[11px] text-[#71717A] dark:text-[#9CA3AF]">Requests today</div>
                          <div className="mt-0.5 font-semibold text-[#18181B] dark:text-white">
                            {accountUsage.requestsToday} / {accountUsage.dailyLimit}
                          </div>
                        </div>
                        <div className="nova-settings-tile rounded-2xl px-3.5 py-2.5">
                          <div className="text-[11px] text-[#71717A] dark:text-[#9CA3AF]">Rate headroom</div>
                          <div className="mt-0.5 font-semibold text-[#18181B] dark:text-white">
                            {accountUsage.minuteRemaining} / {accountUsage.minuteLimit} min
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={onSyncNow}
                        disabled={cloudSyncState === 'syncing' || !isOnline}
                        className="nova-settings-tile flex flex-1 items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium text-[#18181B] dark:text-white cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${cloudSyncState === 'syncing' ? 'animate-spin' : ''}`}
                        />
                        <span>Sync Now</span>
                      </button>
                      <button
                        type="button"
                        onClick={onSwitchAccount}
                        disabled={authBusy || !isOnline}
                        className="nova-settings-tile flex flex-1 items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium text-[#18181B] dark:text-white cursor-pointer disabled:opacity-50"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        <span>Switch</span>
                      </button>
                      <button
                        type="button"
                        onClick={onSignOut}
                        disabled={authBusy}
                        className="flex items-center justify-center gap-1.5 rounded-full border border-red-500/25 bg-red-500/12 backdrop-blur-md px-3.5 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/20 cursor-pointer"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 2. APPEARANCE */}
          {page === 'appearance' && (
            <div className="p-4 space-y-5">
              {/* Theme Mode */}
              <div className="space-y-2">
                <div className="px-1 text-xs font-medium text-[#71717A] dark:text-[#9CA3AF]">
                  Theme
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'light', label: 'Light', icon: Sun },
                      { id: 'dark', label: 'Dark', icon: Moon },
                      { id: 'system', label: 'System', icon: Monitor },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => {
                    const active = draft.theme === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => commitPatch({ theme: id })}
                        className={`flex flex-col items-center gap-1.5 rounded-2xl px-3 py-3 text-xs font-medium cursor-pointer ${
                          active
                            ? 'nova-settings-tile-active'
                            : 'nova-settings-tile text-[#3F3F46] dark:text-[#E4E4E7]'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Solid Accent Colors */}
              <div className="space-y-2.5">
                <div className="px-1 text-xs font-medium text-[#71717A] dark:text-[#9CA3AF]">
                  Single Colors
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {SOLID_ACCENT_THEMES.map((accent) => {
                    const active = draft.accentColor === accent.id;
                    return (
                      <button
                        key={accent.id}
                        type="button"
                        onClick={() => commitPatch({ accentColor: accent.id })}
                        className={`flex items-center gap-2.5 rounded-2xl px-3 py-2.5 text-left text-xs font-medium cursor-pointer ${
                          active
                            ? 'nova-settings-tile-active'
                            : 'nova-settings-tile text-[#3F3F46] dark:text-[#E4E4E7]'
                        }`}
                      >
                        <span
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full ring-1 ring-black/15 dark:ring-white/25 shadow-xs"
                          style={{ background: accent.gradientCss }}
                        >
                          {active && <Check className="h-3 w-3 text-white drop-shadow-xs" strokeWidth={3} />}
                        </span>
                        <span className="truncate">{accent.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Mixed 2-Color & 3-Color Gemini Fog Glow Palettes */}
              <div className="space-y-2.5">
                <div className="px-1 text-xs font-medium text-[#71717A] dark:text-[#9CA3AF]">
                  Mixed Colors (2–3 Color Fog Glow)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {MIXED_ACCENT_THEMES.map((accent) => {
                    const active = draft.accentColor === accent.id;
                    return (
                      <button
                        key={accent.id}
                        type="button"
                        onClick={() => commitPatch({ accentColor: accent.id })}
                        className={`flex items-center gap-2.5 rounded-2xl px-3 py-2.5 text-left text-xs font-medium cursor-pointer ${
                          active
                            ? 'nova-settings-tile-active'
                            : 'nova-settings-tile text-[#3F3F46] dark:text-[#E4E4E7]'
                        }`}
                      >
                        <span
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-1 ring-black/15 dark:ring-white/25 shadow-xs"
                          style={{ background: accent.gradientCss }}
                        >
                          {active && <Check className="h-3 w-3 text-white drop-shadow-xs" strokeWidth={3} />}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-semibold leading-tight">{accent.name}</div>
                          <div className="text-[10px] opacity-70 leading-tight mt-0.5">
                            {accent.mixLabel}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Live Surface-Attached Atmospheric Fog Glow Preview */}
                <div className="nova-settings-card relative overflow-hidden rounded-[26px] px-4 pt-9 pb-4 mt-1">
                  <div
                    aria-hidden="true"
                    className="nova-chat-bottom-fog pointer-events-none absolute inset-x-0 bottom-0 h-32 z-0"
                  />
                  <div className="nova-composer-raised relative z-10 flex items-center justify-between rounded-[24px] px-4 py-2.5 text-xs text-[#18181B] dark:text-white/95">
                    <div
                      aria-hidden="true"
                      className="nova-composer-glass-bg pointer-events-none absolute inset-0 rounded-[24px]"
                    />
                    <span className="relative z-10 font-medium">
                      Ambient fog glow · {activeAccentMeta.name}
                    </span>
                    <span
                      className="relative z-10 h-3.5 w-3.5 rounded-full shrink-0 ring-1 ring-black/10 dark:ring-white/20"
                      style={{ background: activeAccentMeta.gradientCss }}
                    />
                  </div>
                </div>
              </div>

              {/* Reduced Motion */}
              <div className="nova-settings-card flex items-center justify-between rounded-[26px] px-4 py-3.5">
                <div>
                  <div className="text-[14px] font-medium text-[#18181B] dark:text-white">
                    Reduce Motion
                  </div>
                  <div className="text-xs text-[#71717A] dark:text-[#9CA3AF]">
                    Minimize UI transitions and motion effects
                  </div>
                </div>
                <ToggleSwitch
                  checked={Boolean(draft.reducedMotion)}
                  onChange={(v) => commitPatch({ reducedMotion: v })}
                  label="Reduce Motion"
                />
              </div>
            </div>
          )}

          {/* 3. INTELLIGENCE & MODELS */}
          {page === 'intelligence' && (
            <div className="p-4 space-y-5">
              <div className="space-y-2">
                <div className="px-1 text-xs font-medium text-[#71717A] dark:text-[#9CA3AF]">
                  Response Mode
                </div>
                <div className="nova-settings-card overflow-hidden rounded-[26px] divide-y divide-black/[0.06] dark:divide-white/[0.08]">
                  {REASONING_MODES.map(({ id, label, desc, icon: Icon }) => {
                    const active = (draft.reasoningMode || 'balanced') === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() =>
                          commitPatch({
                            reasoningMode: id,
                            emotionalMode: id === 'emotional',
                          })
                        }
                        className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--nova-accent-soft)]'
                            : 'hover:bg-white/35 dark:hover:bg-white/[0.05]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Icon className={`h-4 w-4 shrink-0 ${active ? 'nova-accent-text' : 'text-[#71717A]'}`} />
                          <div>
                            <div className="text-[13.5px] font-medium text-[#18181B] dark:text-white">
                              {label}
                            </div>
                            <div className="text-[11.5px] text-[#71717A] dark:text-[#9CA3AF]">
                              {desc}
                            </div>
                          </div>
                        </div>
                        {active && <Check className="h-4 w-4 shrink-0 nova-accent-text" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Routing Mode + Preferred Engine */}
              <div className="nova-settings-card rounded-[26px] p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[13.5px] font-medium text-[#18181B] dark:text-white">
                      Engine Routing
                    </div>
                    <div className="text-[11.5px] text-[#71717A] dark:text-[#9CA3AF]">
                      Auto picks the fastest available model
                    </div>
                  </div>
                  <div className="nova-settings-tile flex rounded-full p-0.5 text-xs">
                    {(['auto', 'manual'] as RoutingMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => commitPatch({ routingMode: mode })}
                        className={`rounded-full px-3 py-1 font-medium capitalize cursor-pointer transition-colors ${
                          draft.routingMode === mode
                            ? 'nova-settings-tile-active'
                            : 'text-[#71717A] dark:text-[#A1A1AA]'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>

                {draft.routingMode === 'manual' && (
                  <div className="space-y-1.5 pt-1">
                    <label className="text-xs text-[#71717A] dark:text-[#9CA3AF]">
                      Preferred Provider
                    </label>
                    <select
                      value={draft.preferredProvider}
                      onChange={(e) =>
                        commitPatch({
                          preferredProvider: e.target.value as ProviderId | 'auto',
                        })
                      }
                      className="nova-settings-input w-full rounded-2xl px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white focus:outline-none"
                    >
                      {PROVIDER_CHOICES.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Web Search Default & Switch Notice */}
              <div className="nova-settings-card overflow-hidden rounded-[26px] divide-y divide-black/[0.06] dark:divide-white/[0.08]">
                <div className="flex items-center justify-between px-4 py-3.5">
                  <div>
                    <div className="text-[13.5px] font-medium text-[#18181B] dark:text-white">
                      Web Search by Default
                    </div>
                    <div className="text-[11.5px] text-[#71717A] dark:text-[#9CA3AF]">
                      Enable live web lookup on new chats
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={Boolean(draft.webSearchDefault)}
                    onChange={(v) => commitPatch({ webSearchDefault: v })}
                    label="Web Search by Default"
                  />
                </div>
                <div className="flex items-center justify-between px-4 py-3.5">
                  <div>
                    <div className="text-[13.5px] font-medium text-[#18181B] dark:text-white">
                      Fallback Notices
                    </div>
                    <div className="text-[11.5px] text-[#71717A] dark:text-[#9CA3AF]">
                      Show subtle note if Xenosh switches engines
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={draft.showProviderSwitchNotice !== false}
                    onChange={(v) => commitPatch({ showProviderSwitchNotice: v })}
                    label="Fallback Notices"
                  />
                </div>
              </div>

              {/* Live AI Engine Working Status */}
              <div className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-medium text-[#71717A] dark:text-[#9CA3AF]">
                    AI Engines · Live Status
                    {providers.length > 0 && (
                      <span className="ml-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        (
                        {
                          providers.filter(
                            (p) =>
                              p.configured &&
                              (p.status === 'active' || p.status === 'connected') &&
                              Boolean(p.verified)
                          ).length
                        }
                        /{providers.length} working)
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => void testProvidersLive('all')}
                    disabled={loadingProviders || testingProviders}
                    className="text-xs font-medium nova-accent-text hover:underline cursor-pointer disabled:opacity-50"
                  >
                    {testingProviders
                      ? 'Checking...'
                      : loadingProviders
                      ? 'Loading...'
                      : 'Check Working Status'}
                  </button>
                </div>
                <div className="nova-settings-card overflow-hidden rounded-[26px] divide-y divide-black/[0.05] dark:divide-white/[0.07]">
                  {providers.length === 0 ? (
                    <div className="px-4 py-3 text-xs text-[#71717A] dark:text-[#9CA3AF]">
                      {loadingProviders ? 'Checking active AI engines...' : 'Tap Check Working Status to inspect engines.'}
                    </div>
                  ) : (
                    providers.map((p) => {
                      const isWorking =
                        p.configured &&
                        (p.status === 'active' || p.status === 'connected') &&
                        Boolean(p.verified);
                      const isRateLimited = p.status === 'rate_limited' || p.status === 'cooldown';
                      const isFailed =
                        p.status === 'unavailable' ||
                        p.status === 'failed' ||
                        p.status === 'degraded';
                      const isTestingThis = testingProviders || testingProviderId === p.id;
                      const dotClass = !p.configured
                        ? 'bg-[#A1A1AA]'
                        : isWorking
                        ? 'bg-emerald-500'
                        : isRateLimited
                        ? 'bg-amber-500'
                        : isFailed
                        ? 'bg-red-500'
                        : 'bg-sky-500';
                      const badgeText = !p.configured
                        ? 'Not set'
                        : isTestingThis
                        ? 'Testing...'
                        : isWorking
                        ? p.lastLatencyMs
                          ? `Working · ${p.lastLatencyMs}ms`
                          : 'Working'
                        : isRateLimited
                        ? `Rate limited${p.cooldownRemainingSec ? ` · ${p.cooldownRemainingSec}s` : ''}`
                        : isFailed
                        ? 'Not working'
                        : 'Ready · Tap Test';
                      const badgeClass = !p.configured
                        ? 'text-[#A1A1AA]'
                        : isWorking
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : isRateLimited
                        ? 'text-amber-600 dark:text-amber-400'
                        : isFailed
                        ? 'text-red-500 dark:text-red-400'
                        : 'text-sky-600 dark:text-sky-400';

                      const detailLine =
                        (isFailed || isRateLimited) && (p.lastError || p.lastTestMessage)
                          ? p.lastError || p.lastTestMessage
                          : isWorking && p.lastTestMessage
                          ? p.lastTestMessage
                          : p.engineRoleLabel || p.role;

                      return (
                        <div key={p.id} className="flex items-center justify-between gap-2 px-4 py-3 text-xs">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className={`h-2 w-2 rounded-full shrink-0 ${dotClass}`} />
                              <span className="font-medium text-[#18181B] dark:text-white truncate">
                                {p.name}
                              </span>
                            </div>
                            <div
                              className={`text-[11px] pl-4 truncate ${
                                isFailed
                                  ? 'text-red-500/85 dark:text-red-400/85'
                                  : isRateLimited
                                  ? 'text-amber-600/85 dark:text-amber-400/85'
                                  : 'text-[#71717A] dark:text-[#9CA3AF]'
                              }`}
                            >
                              {detailLine}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className={`text-[11px] font-medium ${badgeClass}`}>
                              {badgeText}
                            </span>
                            {p.configured && (
                              <button
                                type="button"
                                onClick={() => void testProvidersLive(p.id)}
                                disabled={isTestingThis}
                                className="nova-settings-tile rounded-full px-2.5 py-0.5 text-[10.5px] font-medium text-[#3F3F46] dark:text-[#E4E4E7] cursor-pointer disabled:opacity-40"
                              >
                                Test
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 4. VOICE & SPEECH */}
          {page === 'voice' && (
            <div className="p-4 space-y-4">
              <div className="nova-settings-card overflow-hidden rounded-[26px] divide-y divide-black/[0.06] dark:divide-white/[0.08]">
                <div className="flex items-center justify-between px-4 py-3.5">
                  <div>
                    <div className="text-[13.5px] font-medium text-[#18181B] dark:text-white">
                      Auto-Speak Replies
                    </div>
                    <div className="text-[11.5px] text-[#71717A] dark:text-[#9CA3AF]">
                      Read responses aloud automatically
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={Boolean(draft.autoSpeak)}
                    onChange={(v) => commitPatch({ autoSpeak: v })}
                    label="Auto-Speak Replies"
                  />
                </div>
                <div className="flex items-center justify-between px-4 py-3.5">
                  <div>
                    <div className="text-[13.5px] font-medium text-[#18181B] dark:text-white">
                      Auto Voice Precision
                    </div>
                    <div className="text-[11.5px] text-[#71717A] dark:text-[#9CA3AF]">
                      Clean and correct misheard Hindi, Hinglish &amp; English speech
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={draft.autoVoicePrecision !== false}
                    onChange={(v) => commitPatch({ autoVoicePrecision: v })}
                    label="Auto Voice Precision"
                  />
                </div>
              </div>

              {/* ElevenLabs API Key Setup Card (Server-side AES-256-GCM Encrypted) */}
              <div className="nova-settings-card rounded-[26px] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-black/[0.06] dark:bg-white/[0.08]">
                      <KeyRound className="h-4 w-4 text-[#18181B] dark:text-white" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-semibold text-[#18181B] dark:text-white truncate">
                        ElevenLabs Voice API
                      </div>
                      <div className="text-[11px] text-[#71717A] dark:text-[#9CA3AF] truncate">
                        {elevenConfigured
                          ? elevenVerified
                            ? `Connected (${elevenMaskedKey || 'saved'}${elevenSource === 'env' ? ' · Secret' : ''})`
                            : `Key saved (${elevenMaskedKey || 'saved'}) · Verification needed`
                          : 'Not connected · Using device voice'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${
                        elevenConfigured && elevenVerified
                          ? 'bg-emerald-500'
                          : elevenConfigured
                          ? 'bg-rose-500'
                          : 'bg-zinc-400'
                      }`}
                    />
                    {elevenConfigured && (
                      <button
                        type="button"
                        onClick={() => void fetchElevenLabsStatus(true)}
                        disabled={elevenLoading}
                        className="rounded-xl p-1.5 text-[#52525B] dark:text-[#A1A1AA] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] cursor-pointer"
                        title="Refresh ElevenLabs Voices"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${elevenLoading ? 'animate-spin' : ''}`} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      type={showElevenKey ? 'text' : 'password'}
                      value={elevenKeyInput}
                      onChange={(e) => setElevenKeyInput(e.target.value)}
                      placeholder={
                        elevenConfigured
                          ? 'Enter new ElevenLabs key to replace'
                          : 'Paste ElevenLabs API key (sk_...)'
                      }
                      autoComplete="off"
                      spellCheck={false}
                      className="w-full rounded-2xl bg-black/[0.05] dark:bg-white/[0.07] px-3.5 py-2.5 pr-9 text-xs text-[#18181B] dark:text-white placeholder:text-[#71717A] outline-none focus:ring-2 focus:ring-[var(--nova-accent)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowElevenKey((s) => !s)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-[#18181B] dark:hover:text-white cursor-pointer"
                      aria-label="Toggle API key visibility"
                    >
                      {showElevenKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSaveElevenKey()}
                    disabled={elevenSaving || !elevenKeyInput.trim()}
                    className="nova-accent-bg shrink-0 rounded-2xl px-4 py-2.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {elevenSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Save'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-[#71717A] dark:text-[#9CA3AF]">
                  <span>
                    Stored encrypted on server only (never in browser).
                  </span>
                  {elevenConfigured && elevenSource === 'vault' && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveElevenKey()}
                      disabled={elevenSaving}
                      className="text-rose-500 hover:text-rose-400 font-medium cursor-pointer shrink-0"
                    >
                      Remove Key
                    </button>
                  )}
                </div>

                {elevenError && (
                  <div className="flex items-start gap-2 rounded-2xl bg-rose-500/10 px-3 py-2 text-[11.5px] text-rose-600 dark:text-rose-300">
                    <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                    <span>{elevenError}</span>
                  </div>
                )}
                {elevenNotice && (
                  <div className="flex items-start gap-2 rounded-2xl bg-emerald-500/10 px-3 py-2 text-[11.5px] text-emerald-700 dark:text-emerald-300">
                    <Check className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                    <span>{elevenNotice}</span>
                  </div>
                )}
              </div>

              {/* Discovered ElevenLabs Voices, Model Tone & Speed */}
              <div className="nova-settings-card rounded-[26px] p-4 space-y-4">
                {elevenGirlVoices.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="text-xs font-medium text-[#71717A] dark:text-[#9CA3AF]">
                      Girl Voices (Ladki · From Your ElevenLabs)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {elevenGirlVoices.slice(0, 9).map((v) => {
                        const activeUri =
                          (draft.activeCharacter || 'jarvis-female') === 'jarvis-female'
                            ? draft.femaleVoiceURI || draft.voiceURI || DEFAULT_GIRL_VOICE_URI
                            : '';
                        const selected =
                          (draft.activeCharacter || 'jarvis-female') === 'jarvis-female' &&
                          (activeUri === v.uri ||
                            (activeUri === DEFAULT_GIRL_VOICE_URI && v.voiceId === elevenRecGirlId));
                        return (
                          <button
                            key={v.voiceId}
                            type="button"
                            onClick={() =>
                              commitPatch({
                                activeCharacter: 'jarvis-female',
                                voiceURI: v.uri,
                                selectedVoiceId: v.uri,
                                femaleVoiceURI: v.uri,
                              })
                            }
                            className={`rounded-2xl px-2.5 py-2.5 text-center cursor-pointer transition-all ${
                              selected
                                ? 'nova-settings-tile-active'
                                : 'nova-settings-tile text-[#3F3F46] dark:text-[#E4E4E7]'
                            }`}
                          >
                            <div className="text-xs font-semibold leading-tight truncate">{v.name}</div>
                            <div className="text-[10px] opacity-70 mt-0.5 leading-tight truncate">
                              {v.voiceId === elevenRecGirlId
                                ? 'Best Girl'
                                : v.isHindiFriendly
                                ? 'Hindi Ready'
                                : v.accent}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {elevenBoyVoices.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="text-xs font-medium text-[#71717A] dark:text-[#9CA3AF]">
                      Boy Voices (Ladka · From Your ElevenLabs)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {elevenBoyVoices.slice(0, 9).map((v) => {
                        const activeUri =
                          draft.activeCharacter === 'jarvis-male'
                            ? draft.maleVoiceURI || draft.voiceURI || DEFAULT_BOY_VOICE_URI
                            : '';
                        const selected =
                          draft.activeCharacter === 'jarvis-male' &&
                          (activeUri === v.uri ||
                            (activeUri === DEFAULT_BOY_VOICE_URI && v.voiceId === elevenRecBoyId));
                        return (
                          <button
                            key={v.voiceId}
                            type="button"
                            onClick={() =>
                              commitPatch({
                                activeCharacter: 'jarvis-male',
                                voiceURI: v.uri,
                                selectedVoiceId: v.uri,
                                maleVoiceURI: v.uri,
                              })
                            }
                            className={`rounded-2xl px-2.5 py-2.5 text-center cursor-pointer transition-all ${
                              selected
                                ? 'nova-settings-tile-active'
                                : 'nova-settings-tile text-[#3F3F46] dark:text-[#E4E4E7]'
                            }`}
                          >
                            <div className="text-xs font-semibold leading-tight truncate">{v.name}</div>
                            <div className="text-[10px] opacity-70 mt-0.5 leading-tight truncate">
                              {v.voiceId === elevenRecBoyId
                                ? 'Best Boy'
                                : v.isHindiFriendly
                                ? 'Hindi Ready'
                                : v.accent}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {elevenGirlVoices.length === 0 && elevenBoyVoices.length === 0 && (
                  <div className="rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] px-3.5 py-3 text-xs text-[#71717A] dark:text-[#9CA3AF]">
                    {elevenLoading
                      ? 'Loading voices from ElevenLabs...'
                      : 'Upar apna ElevenLabs API key save karein — app automatically aapke account ki best Girl aur Boy voices yahan dikha dega.'}
                  </div>
                )}

                <div className="space-y-2">
                  <div className="text-xs font-medium text-[#71717A] dark:text-[#9CA3AF]">
                    Voice Model
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'nova-studio', label: 'Flash Fast' },
                        { id: 'nova-expressive', label: 'Expressive' },
                        { id: 'nova-calm', label: 'Calm Soft' },
                      ] as Array<{ id: VoiceTonePreset; label: string }>
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => commitPatch({ voiceTone: t.id })}
                        className={`rounded-2xl px-3 py-2 text-xs font-medium cursor-pointer ${
                          (draft.voiceTone || 'nova-studio') === t.id
                            ? 'nova-settings-tile-active'
                            : 'nova-settings-tile text-[#3F3F46] dark:text-[#E4E4E7]'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Speed Slider */}
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#52525B] dark:text-[#A1A1AA]">Speaking Speed</span>
                    <span className="font-medium text-[#18181B] dark:text-white">
                      {Number(draft.voiceRate || 1).toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.75"
                    max="1.2"
                    step="0.05"
                    value={Math.max(0.75, Math.min(1.2, Number(draft.voiceRate || 1)))}
                    onChange={(e) => commitPatch({ voiceRate: parseFloat(e.target.value) })}
                    className="w-full accent-[var(--nova-accent)] cursor-pointer"
                  />
                </div>

                {(() => {
                  const isMale = draft.activeCharacter === 'jarvis-male';
                  const activeUri = isMale
                    ? draft.maleVoiceURI || DEFAULT_BOY_VOICE_URI
                    : draft.femaleVoiceURI || DEFAULT_GIRL_VOICE_URI;
                  const discoveredMatch = (isMale ? elevenBoyVoices : elevenGirlVoices).find(
                    (v) => v.uri === activeUri
                  );
                  const activeName =
                    discoveredMatch?.name ||
                    (isMale ? elevenBoyVoices[0]?.name : elevenGirlVoices[0]?.name) ||
                    getStudioVoiceShortName(
                      isMale ? 'jarvis-male' : 'jarvis-female',
                      activeUri
                    );
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        onTestVoice(
                          isMale
                            ? `Namaste, main Xenosh hoon ${activeName} ki awaaz mein. Boliye, kya help kar sakta hoon?`
                            : `Namaste, main Xenosh hoon ${activeName} ki awaaz mein. Boliye, kya help kar sakti hoon?`,
                          activeUri,
                          draft.voiceTone || 'nova-studio',
                          isMale ? 'jarvis-male' : 'jarvis-female'
                        );
                      }}
                      className="nova-accent-bg flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold cursor-pointer"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      <span>Test {activeName} Voice</span>
                    </button>
                  );
                })()}
              </div>
            </div>
          )}

          {/* 5. PERSONALIZATION */}
          {page === 'personalization' && (
            <div className="p-4 space-y-4">
              <div className="nova-settings-card rounded-[26px] p-4 space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#71717A] dark:text-[#9CA3AF]">
                    How Xenosh addresses you
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'name', label: 'By Name' },
                        { id: 'sir', label: 'Sir' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => commitPatch({ addressUserAs: opt.id })}
                        className={`rounded-2xl px-3 py-2 text-xs font-medium cursor-pointer ${
                          (draft.addressUserAs || 'name') === opt.id
                            ? 'nova-settings-tile-active'
                            : 'nova-settings-tile text-[#3F3F46] dark:text-[#E4E4E7]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#71717A] dark:text-[#9CA3AF]">
                    Language
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['auto', 'en', 'hi', 'hinglish'] as const).map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => commitPatch({ language: lang })}
                        className={`rounded-2xl px-2 py-2 text-xs font-medium capitalize cursor-pointer ${
                          draft.language === lang
                            ? 'nova-settings-tile-active'
                            : 'nova-settings-tile text-[#3F3F46] dark:text-[#E4E4E7]'
                        }`}
                      >
                        {lang === 'en' ? 'English' : lang === 'hi' ? 'Hindi' : lang}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#71717A] dark:text-[#9CA3AF]">
                    Response Length
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['concise', 'balanced', 'detailed'] as ResponseLength[]).map((len) => (
                      <button
                        key={len}
                        type="button"
                        onClick={() => commitPatch({ responseLength: len })}
                        className={`rounded-2xl px-3 py-2 text-xs font-medium capitalize cursor-pointer ${
                          draft.responseLength === len
                            ? 'nova-settings-tile-active'
                            : 'nova-settings-tile text-[#3F3F46] dark:text-[#E4E4E7]'
                        }`}
                      >
                        {len}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#71717A] dark:text-[#9CA3AF]">
                    Response Tone
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['casual', 'balanced', 'formal'] as ResponseStyle[]).map((style) => (
                      <button
                        key={style}
                        type="button"
                        onClick={() => commitPatch({ responseStyle: style })}
                        className={`rounded-2xl px-3 py-2 text-xs font-medium capitalize cursor-pointer ${
                          draft.responseStyle === style
                            ? 'nova-settings-tile-active'
                            : 'nova-settings-tile text-[#3F3F46] dark:text-[#E4E4E7]'
                        }`}
                      >
                        {style}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#71717A] dark:text-[#9CA3AF]">
                    Explanation Style
                  </label>
                  <select
                    value={draft.learningPreference}
                    onChange={(e) =>
                      commitPatch({ learningPreference: e.target.value as LearningPreference })
                    }
                    className="nova-settings-input w-full rounded-2xl px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white focus:outline-none"
                  >
                    <option value="step-by-step">Step-by-step</option>
                    <option value="examples">With practical examples</option>
                    <option value="deep-theory">Deep conceptual theory</option>
                    <option value="quick-summary">Quick summary</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-medium text-[#71717A] dark:text-[#9CA3AF]">
                      Custom Instructions
                    </label>
                    {Boolean((draft.customInstructions || '').trim()) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (customInstructionsTimerRef.current) {
                            clearTimeout(customInstructionsTimerRef.current);
                            customInstructionsTimerRef.current = null;
                          }
                          customInstructionsDirtyRef.current = false;
                          commitPatch({ customInstructions: '' });
                        }}
                        className="rounded-full px-2.5 py-0.5 text-[11px] font-medium text-red-600 dark:text-red-400 hover:bg-red-500/12 cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={3}
                    value={draft.customInstructions || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      customInstructionsDirtyRef.current = true;
                      const next: UserSettings = { ...draftRef.current, customInstructions: val };
                      setDraft(next);
                      draftRef.current = next;
                      if (customInstructionsTimerRef.current) {
                        clearTimeout(customInstructionsTimerRef.current);
                      }
                      customInstructionsTimerRef.current = setTimeout(() => {
                        customInstructionsTimerRef.current = null;
                        customInstructionsDirtyRef.current = false;
                        onSaveSettings(draftRef.current);
                      }, 400);
                    }}
                    onBlur={flushCustomInstructions}
                    placeholder="Tell Xenosh how you want answers formatted or what to keep in mind..."
                    className="nova-settings-input w-full resize-none rounded-2xl px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white placeholder-[#A1A1AA] focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* 6. SMART MEMORY */}
          {page === 'memory' && (
            <div className="p-4 space-y-4">
              <div className="nova-settings-card flex items-center justify-between rounded-[26px] px-4 py-3.5">
                <div>
                  <div className="text-[13.5px] font-medium text-[#18181B] dark:text-white">
                    Remember Helpful Context
                  </div>
                  <div className="text-[11.5px] text-[#71717A] dark:text-[#9CA3AF]">
                    Personalize replies across conversations
                  </div>
                </div>
                <ToggleSwitch
                  checked={draft.memoryEnabled !== false}
                  onChange={(v) => commitPatch({ memoryEnabled: v })}
                  label="Smart Memory"
                />
              </div>

              {hasChatLockPin && !memoryVaultUnlocked ? (
                <div className="nova-settings-card rounded-[26px] p-5 text-center space-y-3">
                  <Lock className="mx-auto h-6 w-6 nova-accent-text" />
                  <div className="text-sm font-semibold text-[#18181B] dark:text-white">
                    Memory Vault Locked
                  </div>
                  <p className="text-xs text-[#71717A] dark:text-[#9CA3AF]">
                    Enter your Chat Lock PIN to view or manage saved memories.
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={vaultPinInput}
                      onChange={(e) => setVaultPinInput(e.target.value.replace(/\D/g, ''))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleUnlockVault();
                      }}
                      placeholder="PIN"
                      className="nova-settings-input w-32 rounded-full px-3.5 py-2 text-center text-sm tracking-widest text-[#18181B] dark:text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleUnlockVault()}
                      className="nova-accent-bg flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold cursor-pointer"
                    >
                      <Unlock className="h-3.5 w-3.5" />
                      <span>Unlock</span>
                    </button>
                  </div>
                  {vaultPinError && (
                    <div className="text-xs text-red-500">{vaultPinError}</div>
                  )}
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newMemoryText}
                        onChange={(e) => {
                          setNewMemoryText(e.target.value);
                          if (memoryFeedback) setMemoryFeedback(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleAddMemory();
                        }}
                        placeholder="Add a memory (e.g., I prefer concise Hinglish answers)"
                        className="nova-settings-input flex-1 rounded-full px-4 py-2.5 text-xs text-[#18181B] dark:text-white placeholder-[#A1A1AA] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleAddMemory}
                        disabled={!newMemoryText.trim()}
                        className="nova-accent-bg flex items-center gap-1 rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="h-4 w-4" />
                        <span>Add</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-[11px] text-[#71717A] dark:text-[#9CA3AF]">
                        <span>Category:</span>
                        <select
                          aria-label="New memory category"
                          value={newMemoryCategory}
                          onChange={(e) => setNewMemoryCategory(e.target.value as SmartMemoryCategory)}
                          className="nova-settings-input rounded-lg px-2 py-1 text-[11px] font-medium text-[#18181B] dark:text-white focus:outline-none"
                        >
                          <option value="fact">Fact</option>
                          <option value="preference">Preference</option>
                          <option value="project">Project</option>
                          <option value="style">Style</option>
                          <option value="instruction">Instruction</option>
                        </select>
                      </div>
                      <span className="text-[10.5px] text-[#71717A] dark:text-[#9CA3AF]">
                        Private to your account · Sensitive secrets auto-blocked
                      </span>
                    </div>

                    {memoryFeedback && (
                      <div
                        className={`rounded-2xl px-3.5 py-2 text-[11.5px] ${
                          memoryFeedback.type === 'err'
                            ? 'bg-red-500/10 text-red-600 dark:text-red-300 border border-red-500/20'
                            : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20'
                        }`}
                      >
                        {memoryFeedback.text}
                      </div>
                    )}
                  </div>

                  {smartMemories.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(
                          [
                            { id: 'all', label: `All (${smartMemories.length})` },
                            { id: 'preference', label: 'Preferences' },
                            { id: 'project', label: 'Projects' },
                            { id: 'instruction', label: 'Rules' },
                            { id: 'style', label: 'Style' },
                            { id: 'fact', label: 'Facts' },
                          ] as const
                        ).map((tab) => {
                          const active = memoryFilter === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setMemoryFilter(tab.id)}
                              className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                                active
                                  ? 'nova-accent-bg'
                                  : 'nova-settings-tile text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-white'
                              }`}
                            >
                              {tab.label}
                            </button>
                          );
                        })}
                      </div>
                      <button
                        type="button"
                        onClick={handleClearAllMemories}
                        className="flex items-center gap-1 rounded-full border border-red-500/25 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-600 dark:text-red-400 hover:bg-red-500/20 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>Clear All</span>
                      </button>
                    </div>
                  )}

                  {(() => {
                    const visibleMemories =
                      memoryFilter === 'all'
                        ? smartMemories
                        : smartMemories.filter((m) => (m.category || 'fact') === memoryFilter);
                    if (visibleMemories.length === 0) {
                      return (
                        <div className="nova-settings-card rounded-[26px] p-6 text-center text-xs text-[#71717A] dark:text-[#9CA3AF]">
                          {smartMemories.length === 0
                            ? 'No saved memories yet.'
                            : 'No memories in this category.'}
                        </div>
                      );
                    }
                    return (
                      <div className="nova-settings-card overflow-hidden rounded-[26px] divide-y divide-black/[0.06] dark:divide-white/[0.08]">
                        {visibleMemories.map((item) => {
                          const isEditing = editingMemoryId === item.id;
                          return (
                            <div key={item.id} className="px-4 py-3">
                              {isEditing ? (
                                <div className="space-y-2">
                                  <textarea
                                    rows={2}
                                    value={editingMemoryText}
                                    onChange={(e) => setEditingMemoryText(e.target.value)}
                                    className="nova-settings-input w-full rounded-2xl px-3 py-2 text-xs text-[#18181B] dark:text-white focus:outline-none"
                                  />
                                  <div className="flex items-center justify-between gap-2">
                                    <select
                                      aria-label="Edit memory category"
                                      value={editingMemoryCategory}
                                      onChange={(e) =>
                                        setEditingMemoryCategory(e.target.value as SmartMemoryCategory)
                                      }
                                      className="nova-settings-input rounded-lg px-2 py-1 text-[11px] font-medium text-[#18181B] dark:text-white focus:outline-none"
                                    >
                                      <option value="fact">Fact</option>
                                      <option value="preference">Preference</option>
                                      <option value="project">Project</option>
                                      <option value="style">Style</option>
                                      <option value="instruction">Instruction</option>
                                    </select>
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setEditingMemoryId(null)}
                                        className="rounded-full px-3 py-1 text-[11px] font-medium text-[#71717A] hover:text-[#18181B] dark:hover:text-white cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleSaveEditMemory(item)}
                                        disabled={!editingMemoryText.trim()}
                                        className="nova-accent-bg flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold disabled:opacity-40 cursor-pointer"
                                      >
                                        <Check className="h-3 w-3" />
                                        <span>Save</span>
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex items-start justify-between gap-3">
                                  <div className="min-w-0 space-y-1">
                                    <p className="text-xs leading-relaxed text-[#27272A] dark:text-[#E4E4E7] break-words">
                                      {item.content}
                                    </p>
                                    <div className="flex items-center gap-2 text-[10px] text-[#71717A] dark:text-[#9CA3AF]">
                                      <span className="uppercase tracking-wider font-medium">
                                        {item.category || 'fact'}
                                      </span>
                                      {item.autoExtracted && <span>· Learned in chat</span>}
                                      {item.pinned && <span className="nova-accent-text font-medium">· Pinned</span>}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleStartEditMemory(item)}
                                      aria-label="Edit memory"
                                      className="rounded-full p-1.5 text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-white cursor-pointer"
                                    >
                                      <Edit2 className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleTogglePinMemory(item.id)}
                                      aria-label="Pin memory"
                                      className={`rounded-full p-1.5 cursor-pointer ${
                                        item.pinned
                                          ? 'nova-accent-text'
                                          : 'text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-white'
                                      }`}
                                    >
                                      <Pin className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteMemory(item.id)}
                                      aria-label="Delete memory"
                                      className="rounded-full p-1.5 text-[#A1A1AA] hover:text-red-500 cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </>
              )}
            </div>
          )}

          {/* 7. SECURITY & CHAT LOCK */}
          {page === 'security' && (
            <div className="p-4 space-y-4">
              <div className="nova-settings-card rounded-[26px] p-4 space-y-3.5">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="h-5 w-5 nova-accent-text shrink-0" />
                  <div>
                    <div className="text-[14px] font-semibold text-[#18181B] dark:text-white">
                      {hasChatLockPin ? 'Chat Lock PIN Active' : 'Set Up Chat Lock PIN'}
                    </div>
                    <div className="text-xs text-[#71717A] dark:text-[#9CA3AF]">
                      Protect private chats and saved memories with a 4–6 digit PIN
                    </div>
                  </div>
                </div>

                {hasChatLockPin && (
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={currentPin}
                    onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="Current PIN"
                    className="nova-settings-input w-full rounded-2xl px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white focus:outline-none"
                  />
                )}

                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                    placeholder={hasChatLockPin ? 'New PIN (4–6 digits)' : 'PIN (4–6 digits)'}
                    className="nova-settings-input w-full rounded-2xl px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white focus:outline-none"
                  />
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="Confirm PIN"
                    className="nova-settings-input w-full rounded-2xl px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white focus:outline-none"
                  />
                </div>

                <div className="space-y-2">
                  <select
                    value={securityQuestion}
                    onChange={(e) => setSecurityQuestion(e.target.value)}
                    className="nova-settings-input w-full rounded-2xl px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white focus:outline-none"
                  >
                    {PRESET_SECURITY_QUESTIONS.map((q) => (
                      <option key={q} value={q}>
                        {q}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={securityAnswer}
                    onChange={(e) => setSecurityAnswer(e.target.value)}
                    placeholder="Security question answer (for PIN recovery)"
                    className="nova-settings-input w-full rounded-2xl px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white focus:outline-none"
                  />
                </div>

                {pinStatusMsg && (
                  <div
                    className={`text-xs font-medium ${
                      pinStatusMsg.type === 'ok'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-500'
                    }`}
                  >
                    {pinStatusMsg.text}
                  </div>
                )}

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleSavePin()}
                    className="nova-accent-bg flex-1 rounded-full px-4 py-2.5 text-xs font-semibold cursor-pointer"
                  >
                    {hasChatLockPin ? 'Update PIN' : 'Enable Chat Lock'}
                  </button>
                  {hasChatLockPin && (
                    <button
                      type="button"
                      onClick={() => void handleRemovePin()}
                      className="rounded-full border border-red-500/25 bg-red-500/12 backdrop-blur-md px-4 py-2.5 text-xs font-medium text-red-600 dark:text-red-400 cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 8. ABOUT XENOSH */}
          {page === 'about' && (
            <div className="p-6 flex flex-col items-center text-center space-y-4">
              <NovaLogo variant="full" size={216} className="shadow-xl ring-1 ring-white/15" />
              <div className="space-y-1">
                <div className="text-lg font-bold tracking-tight text-[#18181B] dark:text-white">
                  Xenosh 2.1 Pro
                </div>
                <div className="text-xs text-[#71717A] dark:text-[#9CA3AF]">
                  Personal AI Assistant · Web &amp; Android
                </div>
              </div>
              <p className="max-w-xs text-xs leading-relaxed text-[#71717A] dark:text-[#9CA3AF]">
                Fast multi-engine intelligence, natural live voice conversations, real-time web
                search, smart memory, and private encrypted cloud sync.
              </p>
              <div className="nova-settings-card w-full max-w-xs rounded-[26px] px-4 py-3 text-center">
                <div className="text-[11px] uppercase tracking-[0.14em] text-[#71717A] dark:text-[#9CA3AF]">
                  Created &amp; Developed by
                </div>
                <div className="mt-0.5 text-[14px] font-semibold text-[#18181B] dark:text-white">
                  Jagjit
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
