import React, { useState, useEffect, useCallback } from 'react';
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
} from 'lucide-react';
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
    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-black/[0.035] dark:hover:bg-white/[0.045] active:bg-black/[0.06] dark:active:bg-white/[0.07] transition-colors cursor-pointer"
  >
    <div className="flex items-center gap-3 min-w-0">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-black/[0.045] dark:bg-white/[0.06] text-[#3F3F46] dark:text-[#D4D4D8]">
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

  // Smart Memory state
  const [newMemoryText, setNewMemoryText] = useState('');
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

  useEffect(() => {
    if (isOpen) {
      setDraft(settings);
      setPage(mapInitialTabToPage(initialTab));
      setMemoryVaultUnlocked(!settings.chatLockPinHash);
      setVaultPinInput('');
      setVaultPinError(null);
      setPinStatusMsg(null);
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setSecurityQuestion(settings.chatLockSecurityQuestion || PRESET_SECURITY_QUESTIONS[0]);
      setSecurityAnswer('');
    }
  }, [isOpen, initialTab, settings]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (page !== 'root') setPage('root');
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, page, onClose]);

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

  useEffect(() => {
    if (isOpen && page === 'intelligence') {
      void fetchProviders(true);
    }
    if (!isOpen) {
      hasAutoTestedRef.current = false;
    }
  }, [isOpen, page, fetchProviders]);

  if (!isOpen) return null;

  const commitPatch = (patch: Partial<UserSettings>) => {
    const next: UserSettings = { ...draft, ...patch };
    setDraft(next);
    if (patch.theme !== undefined || patch.accentColor !== undefined) {
      onPreviewAppearance?.(next.theme, next.accentColor);
    }
    onSaveSettings(next);
  };

  const smartMemories = normalizeSmartMemories(draft.smartMemories, draft.memories);
  const activeAccentMeta = getAccentThemeMeta(draft.accentColor);
  const hasChatLockPin = Boolean(draft.chatLockPinHash);
  const activeModeLabel =
    REASONING_MODES.find((m) => m.id === (draft.reasoningMode || 'balanced'))?.label || 'Balanced';

  const handleAddMemory = () => {
    const clean = newMemoryText.trim();
    if (!clean) return;
    const res = upsertSmartMemory(smartMemories, {
      content: clean,
      category: 'fact',
      pinned: false,
      autoExtracted: false,
    });
    if (!res.saved) return;
    commitPatch({
      smartMemories: res.memories,
      memories: res.memories.map((m) => m.content),
    });
    onUpsertCloudMemory?.(res.saved);
    setNewMemoryText('');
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
    const nextList = smartMemories.filter((m) => m.id !== id);
    commitPatch({
      smartMemories: nextList,
      memories: nextList.map((m) => m.content),
    });
    onDeleteCloudMemory?.(id);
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
      className="nova-backdrop-fade fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Xenosh Settings"
        className="nova-modal-enter flex h-[88dvh] sm:h-[640px] w-full sm:max-w-[520px] flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl bg-[#FAFAF9] dark:bg-[#0D1117] border border-black/[0.08] dark:border-white/[0.1] shadow-2xl"
      >
        {/* Clean ChatGPT-Style Modal Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-black/[0.07] dark:border-white/[0.08] px-4 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            {page !== 'root' && (
              <button
                type="button"
                onClick={() => setPage('root')}
                aria-label="Back to settings menu"
                className="flex h-8 w-8 items-center justify-center rounded-full text-[#3F3F46] dark:text-[#D4D4D8] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] cursor-pointer"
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
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#71717A] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-[#18181B] dark:hover:text-white cursor-pointer"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto">
          {page === 'root' && (
            <div className="p-3 sm:p-4 space-y-4">
              {/* Account Entry Card */}
              <div className="overflow-hidden rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#141922]">
                <button
                  type="button"
                  onClick={() => setPage('account')}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-black/[0.025] dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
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
              <div className="overflow-hidden rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#141922] divide-y divide-black/[0.06] dark:divide-white/[0.06]">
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
                  subtitle={`Xenosh Voice · ${draft.autoVoicePrecision !== false ? 'Auto Precision On' : 'Standard'}`}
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

              {/* About Group */}
              <div className="overflow-hidden rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#141922]">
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
              <div className="rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#141922] p-4 space-y-4">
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
                  <div className="flex items-start gap-2 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 p-3 text-xs text-red-700 dark:text-red-300">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{cloudSyncError}</span>
                  </div>
                )}

                {!cloudUser ? (
                  <button
                    type="button"
                    disabled={authBusy || !isOnline}
                    onClick={onSignInWithGoogle}
                    className="nova-accent-bg flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {authBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
                    <span>Continue with Google</span>
                  </button>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between rounded-xl bg-black/[0.03] dark:bg-white/[0.04] px-3.5 py-2.5 text-xs">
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
                        <div className="rounded-xl bg-black/[0.03] dark:bg-white/[0.04] px-3 py-2">
                          <div className="text-[11px] text-[#71717A] dark:text-[#9CA3AF]">Requests today</div>
                          <div className="mt-0.5 font-semibold text-[#18181B] dark:text-white">
                            {accountUsage.requestsToday} / {accountUsage.dailyLimit}
                          </div>
                        </div>
                        <div className="rounded-xl bg-black/[0.03] dark:bg-white/[0.04] px-3 py-2">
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
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-black/10 dark:border-white/12 px-3 py-2 text-xs font-medium text-[#18181B] dark:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer disabled:opacity-50"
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
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-black/10 dark:border-white/12 px-3 py-2 text-xs font-medium text-[#18181B] dark:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer disabled:opacity-50"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        <span>Switch</span>
                      </button>
                      <button
                        type="button"
                        onClick={onSignOut}
                        disabled={authBusy}
                        className="flex items-center justify-center gap-1.5 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/15 cursor-pointer"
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
                        className={`flex flex-col items-center gap-1.5 rounded-xl border px-3 py-3 text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'nova-accent-soft border-current'
                            : 'border-black/[0.08] dark:border-white/[0.09] bg-white dark:bg-[#141922] text-[#3F3F46] dark:text-[#D4D4D8]'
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
                        className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-2.5 text-left text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'border-current nova-accent-soft'
                            : 'border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#141922] text-[#3F3F46] dark:text-[#D4D4D8]'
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
                        className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'border-current nova-accent-soft'
                            : 'border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#141922] text-[#3F3F46] dark:text-[#D4D4D8]'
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
                <div className="relative overflow-hidden rounded-2xl border border-black/[0.06] dark:border-white/[0.08] bg-[#FAFAF9] dark:bg-[#030912] px-4 pt-9 pb-4 mt-1">
                  <div
                    aria-hidden="true"
                    className="nova-chat-bottom-fog pointer-events-none absolute inset-x-0 bottom-0 h-28 z-0"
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
              <div className="flex items-center justify-between rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#141922] px-4 py-3.5">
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
                <div className="overflow-hidden rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#141922] divide-y divide-black/[0.06] dark:divide-white/[0.06]">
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
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-black/[0.025] dark:hover:bg-white/[0.04] cursor-pointer"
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
              <div className="rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#141922] p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[13.5px] font-medium text-[#18181B] dark:text-white">
                      Engine Routing
                    </div>
                    <div className="text-[11.5px] text-[#71717A] dark:text-[#9CA3AF]">
                      Auto picks the fastest available model
                    </div>
                  </div>
                  <div className="flex rounded-xl bg-black/[0.05] dark:bg-white/[0.07] p-0.5 text-xs">
                    {(['auto', 'manual'] as RoutingMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => commitPatch({ routingMode: mode })}
                        className={`rounded-lg px-3 py-1 font-medium capitalize cursor-pointer ${
                          draft.routingMode === mode
                            ? 'bg-white dark:bg-[#1F2735] text-[#18181B] dark:text-white shadow-xs'
                            : 'text-[#71717A]'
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
                      className="w-full rounded-xl border border-black/10 dark:border-white/12 bg-[#FAFAF9] dark:bg-[#0D1117] px-3 py-2 text-xs text-[#18181B] dark:text-white focus:outline-none"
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
              <div className="overflow-hidden rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#141922] divide-y divide-black/[0.06] dark:divide-white/[0.06]">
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
                <div className="overflow-hidden rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#141922] divide-y divide-black/[0.05] dark:divide-white/[0.05]">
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
                                className="rounded-lg border border-black/10 dark:border-white/10 px-2 py-0.5 text-[10.5px] font-medium text-[#52525B] dark:text-[#D4D4D8] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40"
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
              <div className="overflow-hidden rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#141922] divide-y divide-black/[0.06] dark:divide-white/[0.06]">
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

              {/* Voice Selection, Tone & Speed */}
              <div className="rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#141922] p-4 space-y-4">
                <div className="space-y-2">
                  <div className="text-xs font-medium text-[#71717A] dark:text-[#9CA3AF]">
                    Voice
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        {
                          id: 'jarvis-female',
                          label: 'Tara (Girl)',
                          uri: 'elevenlabs:RDWdsTU6N02BFftbIEAp',
                        },
                        {
                          id: 'jarvis-male',
                          label: 'Samar (Boy)',
                          uri: 'elevenlabs:KWuQEGxZQtpWhRutt6g6',
                        },
                      ] as const
                    ).map((v) => {
                      const selected = (draft.activeCharacter || 'jarvis-female') === v.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() =>
                            commitPatch({
                              activeCharacter: v.id,
                              voiceURI: v.uri,
                              selectedVoiceId: v.uri,
                              ...(v.id === 'jarvis-male'
                                ? { maleVoiceURI: v.uri }
                                : { femaleVoiceURI: v.uri }),
                            })
                          }
                          className={`rounded-xl border px-3 py-2.5 text-xs font-medium cursor-pointer ${
                            selected
                              ? 'nova-accent-soft border-current'
                              : 'border-black/10 dark:border-white/10 text-[#3F3F46] dark:text-[#D4D4D8]'
                          }`}
                        >
                          {v.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-medium text-[#71717A] dark:text-[#9CA3AF]">
                    Voice Tone
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'nova-studio', label: 'Studio' },
                        { id: 'nova-expressive', label: 'Expressive' },
                        { id: 'nova-calm', label: 'Calm' },
                      ] as Array<{ id: VoiceTonePreset; label: string }>
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => commitPatch({ voiceTone: t.id })}
                        className={`rounded-xl border px-3 py-2 text-xs font-medium cursor-pointer ${
                          (draft.voiceTone || 'nova-studio') === t.id
                            ? 'nova-accent-soft border-current'
                            : 'border-black/10 dark:border-white/10 text-[#3F3F46] dark:text-[#D4D4D8]'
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
                    min="0.7"
                    max="1.4"
                    step="0.05"
                    value={draft.voiceRate || 1}
                    onChange={(e) => commitPatch({ voiceRate: parseFloat(e.target.value) })}
                    className="w-full accent-[var(--nova-accent)] cursor-pointer"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const isMale = draft.activeCharacter === 'jarvis-male';
                    onTestVoice(
                      isMale
                        ? 'Hi, main Xenosh hoon Samar ki awaaz mein. Boliye, kya help kar sakta hoon?'
                        : 'Hi, main Xenosh hoon Tara ki awaaz mein. Boliye, kya help kar sakti hoon?',
                      isMale
                        ? draft.maleVoiceURI || 'elevenlabs:KWuQEGxZQtpWhRutt6g6'
                        : draft.femaleVoiceURI || 'elevenlabs:RDWdsTU6N02BFftbIEAp',
                      draft.voiceTone || 'nova-studio',
                      isMale ? 'jarvis-male' : 'jarvis-female'
                    );
                  }}
                  className="nova-accent-bg flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>
                    Test {draft.activeCharacter === 'jarvis-male' ? 'Samar' : 'Tara'} Voice
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* 5. PERSONALIZATION */}
          {page === 'personalization' && (
            <div className="p-4 space-y-4">
              <div className="rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#141922] p-4 space-y-4">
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
                        className={`rounded-xl border px-3 py-2 text-xs font-medium cursor-pointer ${
                          (draft.addressUserAs || 'name') === opt.id
                            ? 'nova-accent-soft border-current'
                            : 'border-black/10 dark:border-white/10 text-[#3F3F46] dark:text-[#D4D4D8]'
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
                        className={`rounded-xl border px-2 py-2 text-xs font-medium capitalize cursor-pointer ${
                          draft.language === lang
                            ? 'nova-accent-soft border-current'
                            : 'border-black/10 dark:border-white/10 text-[#3F3F46] dark:text-[#D4D4D8]'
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
                        className={`rounded-xl border px-3 py-2 text-xs font-medium capitalize cursor-pointer ${
                          draft.responseLength === len
                            ? 'nova-accent-soft border-current'
                            : 'border-black/10 dark:border-white/10 text-[#3F3F46] dark:text-[#D4D4D8]'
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
                        className={`rounded-xl border px-3 py-2 text-xs font-medium capitalize cursor-pointer ${
                          draft.responseStyle === style
                            ? 'nova-accent-soft border-current'
                            : 'border-black/10 dark:border-white/10 text-[#3F3F46] dark:text-[#D4D4D8]'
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
                    className="w-full rounded-xl border border-black/10 dark:border-white/12 bg-[#FAFAF9] dark:bg-[#0D1117] px-3 py-2 text-xs text-[#18181B] dark:text-white focus:outline-none"
                  >
                    <option value="step-by-step">Step-by-step</option>
                    <option value="examples">With practical examples</option>
                    <option value="deep-theory">Deep conceptual theory</option>
                    <option value="quick-summary">Quick summary</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#71717A] dark:text-[#9CA3AF]">
                    Custom Instructions
                  </label>
                  <textarea
                    rows={3}
                    value={draft.customInstructions || ''}
                    onChange={(e) => commitPatch({ customInstructions: e.target.value })}
                    placeholder="Tell Xenosh how you want answers formatted or what to keep in mind..."
                    className="w-full resize-none rounded-xl border border-black/10 dark:border-white/12 bg-[#FAFAF9] dark:bg-[#0D1117] px-3 py-2 text-xs text-[#18181B] dark:text-white placeholder-[#A1A1AA] focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* 6. SMART MEMORY */}
          {page === 'memory' && (
            <div className="p-4 space-y-4">
              <div className="flex items-center justify-between rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#141922] px-4 py-3.5">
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
                <div className="rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#141922] p-5 text-center space-y-3">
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
                      className="w-32 rounded-xl border border-black/12 dark:border-white/15 bg-[#FAFAF9] dark:bg-[#0D1117] px-3 py-2 text-center text-sm tracking-widest focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleUnlockVault()}
                      className="nova-accent-bg flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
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
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newMemoryText}
                      onChange={(e) => setNewMemoryText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleAddMemory();
                      }}
                      placeholder="Add a memory (e.g., I prefer concise Hinglish answers)"
                      className="flex-1 rounded-xl border border-black/10 dark:border-white/12 bg-white dark:bg-[#141922] px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white placeholder-[#A1A1AA] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddMemory}
                      disabled={!newMemoryText.trim()}
                      className="nova-accent-bg flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Add</span>
                    </button>
                  </div>

                  {smartMemories.length === 0 ? (
                    <div className="rounded-2xl border border-black/[0.06] dark:border-white/[0.07] bg-white dark:bg-[#141922] p-6 text-center text-xs text-[#71717A] dark:text-[#9CA3AF]">
                      No saved memories yet.
                    </div>
                  ) : (
                    <div className="overflow-hidden rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#141922] divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                      {smartMemories.map((item) => (
                        <div key={item.id} className="flex items-start justify-between gap-3 px-4 py-3">
                          <p className="text-xs leading-relaxed text-[#27272A] dark:text-[#E4E4E7]">
                            {item.content}
                          </p>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleTogglePinMemory(item.id)}
                              aria-label="Pin memory"
                              className={`rounded-lg p-1.5 cursor-pointer ${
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
                              className="rounded-lg p-1.5 text-[#A1A1AA] hover:text-red-500 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* 7. SECURITY & CHAT LOCK */}
          {page === 'security' && (
            <div className="p-4 space-y-4">
              <div className="rounded-2xl border border-black/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#141922] p-4 space-y-3.5">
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
                    className="w-full rounded-xl border border-black/10 dark:border-white/12 bg-[#FAFAF9] dark:bg-[#0D1117] px-3 py-2 text-xs text-[#18181B] dark:text-white focus:outline-none"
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
                    className="w-full rounded-xl border border-black/10 dark:border-white/12 bg-[#FAFAF9] dark:bg-[#0D1117] px-3 py-2 text-xs text-[#18181B] dark:text-white focus:outline-none"
                  />
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="Confirm PIN"
                    className="w-full rounded-xl border border-black/10 dark:border-white/12 bg-[#FAFAF9] dark:bg-[#0D1117] px-3 py-2 text-xs text-[#18181B] dark:text-white focus:outline-none"
                  />
                </div>

                <div className="space-y-2">
                  <select
                    value={securityQuestion}
                    onChange={(e) => setSecurityQuestion(e.target.value)}
                    className="w-full rounded-xl border border-black/10 dark:border-white/12 bg-[#FAFAF9] dark:bg-[#0D1117] px-3 py-2 text-xs text-[#18181B] dark:text-white focus:outline-none"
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
                    className="w-full rounded-xl border border-black/10 dark:border-white/12 bg-[#FAFAF9] dark:bg-[#0D1117] px-3 py-2 text-xs text-[#18181B] dark:text-white focus:outline-none"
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
                    className="nova-accent-bg flex-1 rounded-xl px-4 py-2.5 text-xs font-semibold cursor-pointer"
                  >
                    {hasChatLockPin ? 'Update PIN' : 'Enable Chat Lock'}
                  </button>
                  {hasChatLockPin && (
                    <button
                      type="button"
                      onClick={() => void handleRemovePin()}
                      className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-2.5 text-xs font-medium text-red-600 dark:text-red-400 cursor-pointer"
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
              <NovaLogo variant="full" size={216} className="shadow-xl ring-1 ring-white/10" />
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
              <div className="w-full max-w-xs rounded-2xl border border-[#E7E5E4] dark:border-white/10 bg-white/70 dark:bg-white/[0.03] px-4 py-3 text-center">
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
