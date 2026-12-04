import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Header } from './components/Header.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { ChatMessage } from './components/ChatMessage.tsx';
import { ChatInput, type ImageAspectOption } from './components/ChatInput.tsx';
import { EmptyState } from './components/EmptyState.tsx';
import { ConversationStage } from './components/ConversationStage.tsx';
import { SettingsModal, type SettingsTabId } from './components/SettingsModal.tsx';
import { JarvisSphere } from './components/JarvisSphere.tsx';
import { LivingCharacterCanvas } from './components/character/LivingCharacterCanvas.tsx';
import { ChatPinModal, type ChatPinModalMode } from './components/ChatPinModal.tsx';
import { SourcesDrawer } from './components/SourcesDrawer.tsx';
import { useSpeech } from './hooks/useSpeech.ts';
import { useCameraMood } from './hooks/useCameraMood.ts';
import { useOnlineStatus } from './hooks/useOnlineStatus.ts';
import { useCloudSync } from './hooks/useCloudSync.ts';
import { getAuthHeaders } from './firebase.ts';
import {
  Conversation,
  Message,
  AttachedFile,
  GeneratedImage,
  VisualReferenceImage,
  UserSettings,
  SearchSource,
  ProductCardItem,
  ThemeMode,
  AccentColor,
  AppMode,
} from './types/chat.ts';
import {
  offlineAiController,
  type OfflineModelState,
} from './utils/offlineAiEngine.ts';
import { extractFollowUpsPayload } from './utils/followUpParser.ts';
import {
  loadConversations,
  saveConversations,
  saveActiveConversationId,
  loadSettings,
  saveSettings,
  createNewConversation,
  generateTitleFromMessage,
} from './utils/storage.ts';
import { isGenericConversationTitle } from './utils/chatTopicTitle.ts';
import {
  hashChatPin,
  verifyChatPin,
  hashSecurityAnswer,
  verifySecurityAnswer,
} from './utils/chatVault.ts';
import { optimizeImageFile, isImageFile } from './utils/imageOptimizer.ts';
import { resolveAccentColor } from './utils/accentThemes.ts';
import { apiUrl, getBundledBackendConfigError, syncNativeSystemBars } from './utils/apiBase.ts';
import { consumeSseChunk, validateChatStreamResponse } from './utils/chatStream.ts';
import {
  extractCandidateMemoryFromMessage,
  extractLearnedLanguagePreference,
  retrieveRelevantMemories,
  retrieveRelevantPastChatContext,
  upsertLearnedLanguageMemory,
  upsertSmartMemory,
} from './utils/smartMemory.ts';
import {
  resolveCharacterId,
  CHARACTER_PROFILES,
  type CharacterId,
  type CharacterEmotion,
} from './types/character.ts';
import {
  resolveAutomaticAnimationState,
  detectHappyInteraction,
  detectCharacterEmotion,
} from './utils/characterAnimationStateMachine.ts';
import { detectCharacterSwitchIntent } from './utils/characterSwitchIntent.ts';
import { detectAddressPreferenceChange } from './utils/addressPreference.ts';
import {
  ArrowDown,
  AlertTriangle,
  Volume2,
  Pause,
  Play,
  Square,
  Lock,
  WifiOff,
} from 'lucide-react';

function isAssistantQueryLaunch(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('assistant') === '1' || params.get('voice') === '1';
}

export default function App() {
  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [settings, setSettings] = useState<UserSettings>(() => loadSettings());
  const [previewAppearance, setPreviewAppearance] = useState<{
    theme: ThemeMode;
    accentColor: AccentColor;
  } | null>(null);

  const [input, setInput] = useState('');
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isWebSearchActive, setIsWebSearchActive] = useState<boolean>(settings.webSearchDefault);
  const [isStreaming, setIsStreaming] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTabId>('general');
  const [activeSources, setActiveSources] = useState<SearchSource[] | null>(null);

  const [sphereModeOpen, setSphereModeOpen] = useState<boolean>(() => isAssistantQueryLaunch());
  const sphereModeOpenRef = useRef(sphereModeOpen);
  sphereModeOpenRef.current = sphereModeOpen;
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  // Chat Lock state (session-unlocked IDs + Security Question protected PIN modal)
  const [unlockedChatIds, setUnlockedChatIds] = useState<Set<string>>(() => new Set());
  const [pinModalState, setPinModalState] = useState<{
    open: boolean;
    mode: ChatPinModalMode;
    targetChatId: string | null;
    error: string | null;
  }>({
    open: false,
    mode: 'unlock',
    targetChatId: null,
    error: null,
  });

  const [imageGenActive, setImageGenActive] = useState(false);
  const [imageAspectRatio, setImageAspectRatio] = useState<ImageAspectOption>('1:1');
  const [providerNotice, setProviderNotice] = useState<string | null>(null);
  const [isSwitchingCharacter, setIsSwitchingCharacter] = useState(false);
  const [happyUntil, setHappyUntil] = useState(0);
  const [returningToIdle, setReturningToIdle] = useState(false);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true
  );

  const abortControllerRef = useRef<AbortController | null>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const lastInputModeRef = useRef<'voice' | 'text'>('text');
  const activeRequestSeqRef = useRef(0);
  const switchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const happyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleReturnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevBusyRef = useRef(false);
  const isOnline = useOnlineStatus();

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    setSystemPrefersDark(mq.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  const effectiveTheme = previewAppearance?.theme ?? settings.theme;
  const resolvedTheme: 'light' | 'dark' =
    effectiveTheme === 'system' ? (systemPrefersDark ? 'dark' : 'light') : effectiveTheme;
  const effectiveAccent = resolveAccentColor(previewAppearance?.accentColor ?? settings.accentColor);

  // Sync Tri-Mode Theme (Light / Dark AMOLED / System), 12-Color Accent & Reduced Motion
  useEffect(() => {
    const isDark = resolvedTheme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.setAttribute('data-accent', effectiveAccent);
    document.documentElement.setAttribute(
      'data-reduced-motion',
      settings.reducedMotion ? 'true' : 'false'
    );
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#000000' : '#FAFAF9');
    }
    syncNativeSystemBars(isDark);
  }, [resolvedTheme, effectiveAccent, settings.reducedMotion]);

  // Multi-Device Cloud Sync + Strict Per-Account Workspace Isolation
  const activeAccountUidRef = useRef<string | null>(null);
  const settingsRef = useRef<UserSettings>(settings);
  settingsRef.current = settings;

  const handleReceiveCloudConversations = useCallback((merged: Conversation[]) => {
    setConversations(merged.filter((c) => Array.isArray(c.messages) && c.messages.length > 0));
  }, []);

  const handleReceiveCloudSettings = useCallback((partial: Partial<UserSettings>) => {
    setSettings((prev) => {
      // Never let an empty cloud customInstructions or empty cloud memories wipe non-empty local personalization
      const safeCustomInstructions =
        typeof partial.customInstructions === 'string'
          ? partial.customInstructions.trim().length > 0 || prev.customInstructions.trim().length === 0
            ? partial.customInstructions
            : prev.customInstructions
          : prev.customInstructions;

      const safeSmartMemories =
        Array.isArray(partial.smartMemories) && partial.smartMemories.length > 0
          ? partial.smartMemories
          : prev.smartMemories;

      const safeLegacyMemories =
        Array.isArray(partial.memories) && partial.memories.length > 0
          ? partial.memories
          : prev.memories;

      const next: UserSettings = {
        ...prev,
        ...partial,
        customInstructions: safeCustomInstructions,
        smartMemories: safeSmartMemories,
        memories: safeLegacyMemories,
        accentColor: resolveAccentColor(partial.accentColor ?? prev.accentColor),
      };
      settingsRef.current = next;
      saveSettings(next, activeAccountUidRef.current);
      return next;
    });
  }, []);

  const handleAccountChange = useCallback((nextUid: string | null) => {
    activeAccountUidRef.current = nextUid;
    // Load strictly this account's private local cache & reset open chat/PIN unlock state
    const scopedConvs = loadConversations(nextUid);
    const scopedSettings = loadSettings(nextUid);
    settingsRef.current = scopedSettings;
    setConversations(scopedConvs);
    setSettings(scopedSettings);
    setActiveId(null);
    setUnlockedChatIds(new Set());
  }, []);

  const {
    user: cloudUser,
    authBusy,
    syncState: cloudSyncState,
    syncError: cloudSyncError,
    lastSyncedAt,
    cloudChatCount,
    accountUsage,
    refreshAccountUsage,
    signInWithGoogle,
    signOut,
    switchAccount,
    syncNow,
    syncSettingsToCloud,
    deleteCloudConversation,
    deleteAllCloudConversations,
    upsertCloudMemory,
    deleteCloudMemory,
  } = useCloudSync({
    isOnline,
    conversations,
    settings,
    onReceiveCloudConversations: handleReceiveCloudConversations,
    onReceiveCloudSettings: handleReceiveCloudSettings,
    onAccountChange: handleAccountChange,
  });

  const activeCharacter: CharacterId = resolveCharacterId(settings.activeCharacter);
  const appMode: AppMode = settings.appMode || 'chat';
  const isConversationModeRef = useRef(appMode === 'conversation');
  isConversationModeRef.current = appMode === 'conversation';
  const effectiveOfflineMode = Boolean(settings.offlineMode) || !isOnline;
  const [offlineModelState, setOfflineModelState] = useState<OfflineModelState>(() =>
    offlineAiController.getState()
  );

  useEffect(() => {
    return offlineAiController.subscribe(setOfflineModelState);
  }, []);

  const handleChangeAppMode = useCallback(
    (nextMode: AppMode) => {
      if (nextMode === 'conversation') {
        unlockAudioPlaybackRef.current();
      }
      const updated: UserSettings = { ...settingsRef.current, appMode: nextMode };
      settingsRef.current = updated;
      setSettings(updated);
      saveSettings(updated, activeAccountUidRef.current);
      void syncSettingsToCloud(updated);
    },
    [syncSettingsToCloud]
  );

  const handleToggleOfflineMode = useCallback(() => {
    const nextOffline = !Boolean(settingsRef.current.offlineMode);
    const updated: UserSettings = { ...settingsRef.current, offlineMode: nextOffline };
    settingsRef.current = updated;
    setSettings(updated);
    saveSettings(updated, activeAccountUidRef.current);
    void syncSettingsToCloud(updated);
    setProviderNotice(
      nextOffline
        ? 'Offline Mode ON — chatting & voice run locally on your device.'
        : 'Online Mode restored — cloud AI & studio voices active.'
    );
  }, [syncSettingsToCloud]);

  const activeCharacterVoiceURI =
    activeCharacter === 'jarvis-female'
      ? settings.femaleVoiceURI || 'elevenlabs:RDWdsTU6N02BFftbIEAp'
      : settings.maleVoiceURI || 'elevenlabs:EYuRJHRGEiUhUtCLc33A';

  // Background real-time facial expression / mood sensing (active in Conversation Mode & Voice Mode; zero extra UI buttons)
  const { moodRef } = useCameraMood((sphereModeOpen || appMode === 'conversation') && !effectiveOfflineMode);

  // Living Dual-Character Neural Voice Hook (Voice Mode + Lip-Sync + Read Aloud + Offline TTS)
  const {
    isListening,
    startListening,
    stopListening,
    transcript,
    interimTranscript,
    playbackState,
    activeMessageId,
    activeVoiceName,
    getAudioLevel,
    getLipSyncFrame,
    play,
    beginSpeechStream,
    enqueueSpeechChunk,
    endSpeechStream,
    pause,
    resume,
    stop,
    verifiedVoices,
    speechError,
    clearError: clearSpeechError,
    unlockAudioPlayback,
  } = useSpeech({
    language: settings.language,
    voiceURI: activeCharacterVoiceURI,
    voiceTone: settings.voiceTone || 'nova-studio',
    characterId: activeCharacter,
    rate: settings.voiceRate,
    pitch: settings.voicePitch,
    volume: settings.voiceVolume ?? 1.0,
    preferNeuralVoice: settings.preferNeuralVoice ?? true,
    isOnline,
    offlineMode: effectiveOfflineMode,
    onTranscriptComplete: (text) => {
      if (text && text.trim()) {
        const spokenText = text.trim();
        lastInputModeRef.current = 'voice';
        setInput('');
        setTimeout(() => {
          handleSendTrigger(spokenText, 'voice');
        }, 10);
      }
    },
    onEmptyTranscript: () => {
      if ((isConversationModeRef.current || sphereModeOpenRef.current) && !isStreamingRef.current) {
        setTimeout(() => {
          if ((isConversationModeRef.current || sphereModeOpenRef.current) && !isStreamingRef.current) {
            startListeningRef.current();
          }
        }, 220);
      }
    },
  });

  const unlockAudioPlaybackRef = useRef<() => void>(() => {});
  unlockAudioPlaybackRef.current = unlockAudioPlayback;
  const isStreamingRef = useRef(isStreaming);
  isStreamingRef.current = isStreaming;

  // Trigger HAPPY state automatically for warm / positive turns
  const triggerHappyState = useCallback((durationMs = 3000) => {
    const until = Date.now() + durationMs;
    setHappyUntil(until);
    if (happyTimerRef.current) clearTimeout(happyTimerRef.current);
    happyTimerRef.current = setTimeout(() => {
      setHappyUntil(0);
    }, durationMs);
  }, []);

  // Automatically settle through IDLE_RETURN -> IDLE after interaction completes
  useEffect(() => {
    const isBusyNow =
      isListening ||
      isStreaming ||
      playbackState === 'playing' ||
      playbackState === 'loading';

    if (prevBusyRef.current && !isBusyNow) {
      setReturningToIdle(true);
      if (idleReturnTimerRef.current) clearTimeout(idleReturnTimerRef.current);
      idleReturnTimerRef.current = setTimeout(() => {
        setReturningToIdle(false);
      }, 950);
    } else if (isBusyNow && returningToIdle) {
      setReturningToIdle(false);
    }
    prevBusyRef.current = isBusyNow;
  }, [isListening, isStreaming, playbackState, returningToIdle]);

  useEffect(() => {
    return () => {
      if (switchTimerRef.current) clearTimeout(switchTimerRef.current);
      if (happyTimerRef.current) clearTimeout(happyTimerRef.current);
      if (idleReturnTimerRef.current) clearTimeout(idleReturnTimerRef.current);
    };
  }, []);

  const characterAnimationState = resolveAutomaticAnimationState({
    isSwitching: isSwitchingCharacter,
    isSpeaking: playbackState === 'playing' || playbackState === 'loading',
    isThinking: isStreaming,
    isListening,
    happyActive: happyUntil > Date.now(),
    returningToIdle,
  });

  // Smoothly switch between Jarvis Male & Jarvis Female while preserving active conversation & Smart Memory
  const handleSwitchCharacter = useCallback(
    (
      nextCharacter: CharacterId,
      options?: { announce?: boolean; fromVoice?: boolean }
    ) => {
      const current = resolveCharacterId(settingsRef.current.activeCharacter);
      const nextVoiceURI =
        nextCharacter === 'jarvis-female'
          ? settingsRef.current.femaleVoiceURI || 'elevenlabs:RDWdsTU6N02BFftbIEAp'
          : settingsRef.current.maleVoiceURI || 'elevenlabs:EYuRJHRGEiUhUtCLc33A';

      const nextProfile = CHARACTER_PROFILES[nextCharacter];

      if (current !== nextCharacter) {
        stop();
        setIsSwitchingCharacter(true);
        if (switchTimerRef.current) clearTimeout(switchTimerRef.current);
        switchTimerRef.current = setTimeout(() => {
          setIsSwitchingCharacter(false);
          triggerHappyState(2200);
        }, 720);

        const nextSettings: UserSettings = {
          ...settingsRef.current,
          activeCharacter: nextCharacter,
          voiceURI: nextVoiceURI,
        };
        settingsRef.current = nextSettings;
        setSettings(nextSettings);
        saveSettings(nextSettings, activeAccountUidRef.current);
        void syncSettingsToCloud(nextSettings);
        setProviderNotice(`Switched to ${nextProfile.name} — conversation & memory preserved.`);
      }

      if (options?.announce) {
        const shouldSpeakNow =
          options.fromVoice ||
          sphereModeOpenRef.current ||
          isConversationModeRef.current ||
          settingsRef.current.autoSpeak;
        const callName = settingsRef.current.addressUserAs === 'sir' ? 'Sir' : 'Jagjit';
        const greetingLine =
          nextCharacter === 'jarvis-female'
            ? `Hey ${callName}! Main NOVA hoon. Bolo, aaj dil kaisa hai aur kya baat karni hai?`
            : `Hey ${callName}! Main Jarvis hoon. Bolo, kya haal hai aur aaj kis cheez mein saath doon?`;

        if (shouldSpeakNow) {
          const reopenMic =
            sphereModeOpenRef.current || isConversationModeRef.current
              ? () => {
                  setTimeout(() => {
                    if (sphereModeOpenRef.current || isConversationModeRef.current) {
                      startListeningRef.current();
                    }
                  }, 60);
                }
              : undefined;
          setTimeout(() => {
            play(
              greetingLine,
              `switch_${Date.now()}`,
              reopenMic,
              nextVoiceURI,
              settingsRef.current.voiceTone || 'nova-studio',
              true,
              nextCharacter
            );
          }, current !== nextCharacter ? 360 : 40);
        }
      }
    },
    [play, stop, syncSettingsToCloud, triggerHappyState]
  );

  const startListeningRef = useRef<() => void>(() => {});
  startListeningRef.current = startListening;

  const playVoiceGreetingAndListen = useCallback(() => {
    const charId = resolveCharacterId(settingsRef.current.activeCharacter);
    const voiceUri =
      charId === 'jarvis-female'
        ? settingsRef.current.femaleVoiceURI || 'elevenlabs:RDWdsTU6N02BFftbIEAp'
        : settingsRef.current.maleVoiceURI || 'elevenlabs:EYuRJHRGEiUhUtCLc33A';
    const callName = settingsRef.current.addressUserAs === 'sir' ? 'Sir' : 'Jagjit';

    // If background facial mood recently noticed sadness/tiredness/stress, greet with genuine empathy
    const liveMood = moodRef.current;
    const isMoodFresh = liveMood.updatedAt > 0 && Date.now() - liveMood.updatedAt < 45_000;
    let greetingText: string;

    if (isMoodFresh && liveMood.confidence >= 0.5 && (liveMood.mood === 'sad' || liveMood.mood === 'stressed')) {
      greetingText =
        charId === 'jarvis-female'
          ? `${callName}, aaj tum thode udas lag rahe ho... sab theek hai na? Bolo kya hua, main sun rahi hoon.`
          : `${callName}, aaj tum thode udas lag rahe ho... sab theek hai na? Bolo kya baat hai, main yahin hoon.`;
    } else if (isMoodFresh && liveMood.confidence >= 0.5 && liveMood.mood === 'tired') {
      greetingText =
        charId === 'jarvis-female'
          ? `Hey ${callName}, tum thode thake hue lag rahe ho... bolo, aaj kaisa raha din?`
          : `Hey ${callName}, thode thake hue lag rahe ho yaar... bolo, aaj kya hua?`;
    } else {
      greetingText =
        charId === 'jarvis-female'
          ? `Hey ${callName}! Main NOVA hoon, dil se sun rahi hoon... bolo kya baat karni hai?`
          : `Hey ${callName}! Main Jarvis hoon, bolo kya scene hai aaj?`;
    }

    play(
      greetingText,
      `voice_greet_${Date.now()}`,
      () => {
        if (sphereModeOpenRef.current) {
          setTimeout(() => {
            if (sphereModeOpenRef.current) {
              startListeningRef.current();
            }
          }, 55);
        }
      },
      voiceUri,
      settingsRef.current.voiceTone || 'nova-studio',
      true,
      charId
    );
  }, [play, moodRef]);

  const openVoiceModeWithMic = useCallback(() => {
    unlockAudioPlaybackRef.current();
    sphereModeOpenRef.current = true;
    setSphereModeOpen(true);
    if (!isListening && playbackState === 'idle') {
      playVoiceGreetingAndListen();
    }
  }, [isListening, playbackState, playVoiceGreetingAndListen]);

  // Auto-start microphone whenever Conversation Mode is opened or switched ON, and stop cleanly in Chat Mode
  const prevAppModeRef = useRef<AppMode | null>(null);
  useEffect(() => {
    const prev = prevAppModeRef.current;
    prevAppModeRef.current = appMode;

    if (appMode === 'conversation') {
      clearSpeechError();
      const timer = setTimeout(() => {
        if (isConversationModeRef.current) {
          startListeningRef.current();
        }
      }, 120);
      return () => clearTimeout(timer);
    } else if (prev === 'conversation' && appMode === 'chat') {
      stopListening();
      stop();
    }
  }, [appMode, clearSpeechError, stopListening, stop]);

  // Auto-open voice mode if launched via /?assistant=1 or /?voice=1
  useEffect(() => {
    if (isAssistantQueryLaunch()) {
      sphereModeOpenRef.current = true;
      setSphereModeOpen(true);
      const timer = setTimeout(() => {
        playVoiceGreetingAndListen();
      }, 240);
      return () => clearTimeout(timer);
    }
  }, [playVoiceGreetingAndListen]);

  // Persist conversations locally per active account UID
  useEffect(() => {
    saveConversations(conversations, cloudUser?.uid ?? null);
  }, [conversations, cloudUser?.uid]);

  // Persist active ID locally per active account UID
  useEffect(() => {
    saveActiveConversationId(activeId, cloudUser?.uid ?? null);
  }, [activeId, cloudUser?.uid]);

  const activeConversation = conversations.find((c) => c.id === activeId) || null;
  const isActiveLockedAndBlocked = Boolean(
    activeConversation?.locked && !unlockedChatIds.has(activeConversation.id)
  );

  // Reset activeId if conversation was deleted
  useEffect(() => {
    if (activeId && !conversations.some((c) => c.id === activeId)) {
      setActiveId(null);
    }
  }, [conversations, activeId]);

  const scrollToBottom = useCallback((smooth = true) => {
    messagesEndRef.current?.scrollIntoView({
      behavior: smooth ? 'smooth' : 'auto',
    });
  }, []);

  useEffect(() => {
    if (isStreaming) {
      scrollToBottom(false);
    }
  }, [activeConversation?.messages, isStreaming, scrollToBottom]);

  const showScrollBottomRef = useRef(false);

  const handleScroll = () => {
    if (chatContainerRef.current) {
      const { scrollTop, scrollHeight, clientHeight } = chatContainerRef.current;
      const atBottom = scrollHeight - scrollTop - clientHeight < 100;
      showScrollBottomRef.current = !atBottom;
      setShowScrollBottom(!atBottom);
    }
  };

  const handleTypewriterProgress = useCallback(() => {
    if (!showScrollBottomRef.current) {
      scrollToBottom(false);
    }
  }, [scrollToBottom]);

  const handleToggleTheme = () => {
    const nextTheme: ThemeMode = resolvedTheme === 'dark' ? 'light' : 'dark';
    const nextSettings: UserSettings = { ...settings, theme: nextTheme };
    setSettings(nextSettings);
    saveSettings(nextSettings, activeAccountUidRef.current);
    void syncSettingsToCloud(nextSettings);
  };

  const handleToggleThinkingMode = () => {
    const nextReasoning = settings.reasoningMode === 'thinking' ? 'balanced' : 'thinking';
    const nextSettings: UserSettings = { ...settings, reasoningMode: nextReasoning };
    setSettings(nextSettings);
    saveSettings(nextSettings, activeAccountUidRef.current);
    void syncSettingsToCloud(nextSettings);
  };

  const handleOpenSettings = (tab: SettingsTabId = 'general') => {
    setSettingsInitialTab(tab);
    setSettingsOpen(true);
  };

  const handleNewChat = () => {
    if (isStreaming && abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsStreaming(false);
    }
    stop();
    // Stay on a single clean New Conversation screen without creating empty duplicate items in history
    setActiveId(null);
    setInput('');
    setAttachedFiles([]);
    setUploadError(null);
  };

  const handleSelectConversation = (id: string) => {
    const target = conversations.find((c) => c.id === id);
    if (!target) return;

    if (target.locked && !unlockedChatIds.has(id)) {
      setPinModalState({
        open: true,
        mode: 'unlock',
        targetChatId: id,
        error: null,
      });
      return;
    }

    if (isStreaming && abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsStreaming(false);
    }
    stop();
    setActiveId(id);
    setAttachedFiles([]);
  };

  const hasSecurityQuestion = Boolean(
    settings.chatLockSecurityQuestion && settings.chatLockSecurityAnswerHash
  );

  const closePinModal = () => {
    setPinModalState({ open: false, mode: 'unlock', targetChatId: null, error: null });
  };

  const executeDeleteConversation = (id: string) => {
    setConversations((prev) => {
      const updated = prev.filter((c) => c.id !== id);
      if (activeId === id) {
        setActiveId(null);
      }
      return updated;
    });
    setUnlockedChatIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    void deleteCloudConversation(id);
  };

  const executeClearAllConversations = () => {
    const existingIds = conversations.map((c) => c.id);
    if (isStreaming && abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsStreaming(false);
    }
    stop();
    setConversations([]);
    setActiveId(null);
    setUnlockedChatIds(new Set());
    setInput('');
    setAttachedFiles([]);
    saveConversations([], activeAccountUidRef.current);
    saveActiveConversationId(null, activeAccountUidRef.current);
    void deleteAllCloudConversations(existingIds);
  };

  const handleClearUnlockedOnly = () => {
    const unlockedIds = conversations.filter((c) => !c.locked).map((c) => c.id);
    const remaining = conversations.filter((c) => c.locked);
    if (isStreaming && abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsStreaming(false);
    }
    stop();
    setConversations(remaining);
    if (activeId && unlockedIds.includes(activeId)) {
      setActiveId(null);
    }
    saveConversations(remaining, activeAccountUidRef.current);
    unlockedIds.forEach((id) => {
      void deleteCloudConversation(id);
    });
    closePinModal();
    setProviderNotice(
      `Cleared ${unlockedIds.length} unlocked ${unlockedIds.length === 1 ? 'chat' : 'chats'}. Your ${remaining.length} locked ${remaining.length === 1 ? 'chat remains' : 'chats remain'} safe.`
    );
  };

  const handleToggleLockConversation = (id: string) => {
    const target = conversations.find((c) => c.id === id);
    if (!target) return;

    if (target.locked) {
      // ALWAYS verify Security Question before removing lock from a locked chat
      setPinModalState({
        open: true,
        mode: 'security-remove-lock',
        targetChatId: id,
        error: null,
      });
      return;
    }

    if (!settings.chatLockPinHash || !settings.chatLockSecurityAnswerHash) {
      setPinModalState({
        open: true,
        mode: 'setup',
        targetChatId: id,
        error: null,
      });
      return;
    }

    setConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, locked: true, updatedAt: Date.now() } : c))
    );
    setUnlockedChatIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    if (activeId === id) {
      setActiveId(null);
    }
  };

  const handleSetupLock = ({
    pin,
    securityQuestion,
    securityAnswer,
  }: {
    pin: string;
    securityQuestion: string;
    securityAnswer: string;
  }) => {
    const { targetChatId } = pinModalState;
    const nextSettings: UserSettings = {
      ...settingsRef.current,
      chatLockPinHash: hashChatPin(pin),
      chatLockSecurityQuestion: securityQuestion.trim(),
      chatLockSecurityAnswerHash: hashSecurityAnswer(securityAnswer),
    };
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    saveSettings(nextSettings, activeAccountUidRef.current);
    void syncSettingsToCloud(nextSettings);

    if (targetChatId) {
      setConversations((prev) =>
        prev.map((c) => (c.id === targetChatId ? { ...c, locked: true, updatedAt: Date.now() } : c))
      );
      setUnlockedChatIds((prev) => {
        const next = new Set(prev);
        next.delete(targetChatId);
        return next;
      });
      if (activeId === targetChatId) {
        setActiveId(null);
      }
    }

    closePinModal();
    setProviderNotice('Chat Lock PIN & Security Question saved. Your locked chat is protected.');
  };

  const handlePinModalSubmit = (pin: string) => {
    const { targetChatId } = pinModalState;

    if (!verifyChatPin(pin, settingsRef.current.chatLockPinHash)) {
      setPinModalState((prev) => ({ ...prev, error: 'Incorrect PIN. Try again or use Forgot PIN below.' }));
      return;
    }

    if (targetChatId) {
      setUnlockedChatIds((prev) => {
        const next = new Set(prev);
        next.add(targetChatId);
        return next;
      });
      if (isStreaming && abortControllerRef.current) {
        abortControllerRef.current.abort();
        setIsStreaming(false);
      }
      stop();
      setActiveId(targetChatId);
      setAttachedFiles([]);
    }

    closePinModal();
  };

  const handleRecoverWithSecurityQuestion = ({
    answer,
    newPin,
  }: {
    answer: string;
    newPin?: string;
  }) => {
    const { targetChatId } = pinModalState;
    const current = settingsRef.current;

    if (!verifySecurityAnswer(answer, current.chatLockSecurityAnswerHash)) {
      setPinModalState((prev) => ({
        ...prev,
        error: 'Incorrect Security Question answer. Locked chats were not touched.',
      }));
      return;
    }

    if (newPin) {
      const nextSettings: UserSettings = {
        ...current,
        chatLockPinHash: hashChatPin(newPin),
      };
      settingsRef.current = nextSettings;
      setSettings(nextSettings);
      saveSettings(nextSettings, activeAccountUidRef.current);
      void syncSettingsToCloud(nextSettings);
    }

    if (targetChatId) {
      setUnlockedChatIds((prev) => {
        const next = new Set(prev);
        next.add(targetChatId);
        return next;
      });
      if (isStreaming && abortControllerRef.current) {
        abortControllerRef.current.abort();
        setIsStreaming(false);
      }
      stop();
      setActiveId(targetChatId);
      setAttachedFiles([]);
    }

    closePinModal();
    setProviderNotice(
      newPin
        ? 'Security verified! PIN reset & chat unlocked safely (zero chats deleted).'
        : 'Security verified! Chat unlocked safely without deleting any messages.'
    );
  };

  const handleVerifySecurityAction = ({
    answer,
    pinFallback,
  }: {
    answer?: string;
    pinFallback?: string;
  }) => {
    const { mode, targetChatId } = pinModalState;
    const current = settingsRef.current;
    const secQuestionConfigured = Boolean(
      current.chatLockSecurityQuestion && current.chatLockSecurityAnswerHash
    );

    if (secQuestionConfigured) {
      if (!verifySecurityAnswer(answer || '', current.chatLockSecurityAnswerHash)) {
        setPinModalState((prev) => ({
          ...prev,
          error: 'Incorrect Security Question answer. Action blocked to protect your locked chats.',
        }));
        return;
      }
    } else if (current.chatLockPinHash) {
      if (!verifyChatPin(pinFallback || '', current.chatLockPinHash)) {
        setPinModalState((prev) => ({
          ...prev,
          error: 'Incorrect Chat Lock PIN. Action blocked.',
        }));
        return;
      }
    }

    if (mode === 'security-remove-lock' && targetChatId) {
      setConversations((prev) =>
        prev.map((c) => (c.id === targetChatId ? { ...c, locked: false, updatedAt: Date.now() } : c))
      );
      closePinModal();
      setProviderNotice('Security verified. Lock removed from conversation.');
      return;
    }

    if (mode === 'security-delete-chat' && targetChatId) {
      executeDeleteConversation(targetChatId);
      closePinModal();
      return;
    }

    if (mode === 'security-clear-all') {
      executeClearAllConversations();
      closePinModal();
      return;
    }

    closePinModal();
  };

  const handleToggleArchiveConversation = (id: string) => {
    setConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, archived: !c.archived, updatedAt: Date.now() } : c))
    );
    const target = conversations.find((c) => c.id === id);
    if (target && !target.archived && activeId === id) {
      setActiveId(null);
    }
  };

  const handleRenameConversation = (id: string, newTitle: string) => {
    setConversations((prev) =>
      prev.map((c) =>
        c.id === id ? { ...c, title: newTitle, customTitle: true, updatedAt: Date.now() } : c
      )
    );
  };

  const handleDeleteConversation = (id: string) => {
    const target = conversations.find((c) => c.id === id);
    if (target?.locked) {
      // Deleting a locked chat ALWAYS requires Security Question verification
      setPinModalState({
        open: true,
        mode: 'security-delete-chat',
        targetChatId: id,
        error: null,
      });
      return;
    }
    executeDeleteConversation(id);
  };

  const handleClearAllConversations = () => {
    const hasLocked = conversations.some((c) => c.locked);
    if (hasLocked) {
      // Never wipe locked chats without Security Question verification
      setPinModalState({
        open: true,
        mode: 'security-clear-all',
        targetChatId: null,
        error: null,
      });
      return;
    }
    executeClearAllConversations();
  };

  const handleResetChatLockPin = () => {
    setConversations((prev) =>
      prev.map((c) => (c.locked ? { ...c, locked: false, updatedAt: Date.now() } : c))
    );
    setUnlockedChatIds(new Set());
  };

  // Universal File Upload & Parsing
  const handleAddFiles = async (fileList: FileList) => {
    setIsUploadingFile(true);
    setUploadError(null);
    const filesArray = Array.from(fileList);

    try {
      await Promise.all(
        filesArray.map(async (file) => {
          if (file.size > 30 * 1024 * 1024) {
            setUploadError(`File "${file.name}" exceeds maximum allowed limit (30MB).`);
            return;
          }

          try {
            if (isImageFile(file)) {
              const optimized = await optimizeImageFile(file);
              const newImage: AttachedFile = {
                id: `file_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                name: optimized.name,
                type: optimized.type,
                size: optimized.size,
                category: 'image',
                isImage: true,
                base64Data: optimized.base64Data,
                text: `[Attached Image: ${optimized.name} (${(optimized.size / 1024).toFixed(1)} KB)]`,
                metadata: { width: optimized.width, height: optimized.height },
              };
              setAttachedFiles((prev) => [...prev, newImage]);
              return;
            }

            const base64 = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result as string);
              reader.onerror = reject;
              reader.readAsDataURL(file);
            });

            if (!isOnline) {
              setUploadError(`Offline: connect to the internet to parse "${file.name}".`);
              return;
            }

            const res = await fetch(apiUrl('/api/extract-file'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                filename: file.name,
                mimetype: file.type,
                base64,
              }),
            });

            if (!res.ok) {
              const errData = await res.json().catch(() => ({}));
              throw new Error(errData.error || `Server failed to parse ${file.name}`);
            }

            const data = await res.json();
            const parsed = data.file;

            const newAttached: AttachedFile = {
              id: `file_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              name: parsed.name,
              type: parsed.type,
              size: parsed.size,
              text: parsed.text,
              category: parsed.category,
              isImage: parsed.isImage,
              base64Data: parsed.base64Data,
              metadata: parsed.metadata,
            };

            setAttachedFiles((prev) => [...prev, newAttached]);
          } catch (err: any) {
            console.error('File extraction error:', err);
            setUploadError(`Failed to process "${file.name}": ${err.message}`);
          }
        })
      );
    } finally {
      setIsUploadingFile(false);
    }
  };

  const handleRemoveFile = (fileId: string) => {
    setAttachedFiles((prev) => prev.filter((f) => f.id !== fileId));
  };

  // Core chat SSE streaming request
  const executeChatRequest = async (
    targetConvId: string,
    historyMessages: Message[],
    userMessage: Message,
    options?: { forceImageGen?: boolean; imageAspectRatio?: ImageAspectOption }
  ) => {
    setIsStreaming(true);
    setProviderNotice(null);
    // Cancel any lingering previous stream so stale responses cannot collide with newer turns
    if (abortControllerRef.current) {
      try {
        abortControllerRef.current.abort();
      } catch {
        // ignore
      }
    }
    const requestSeq = ++activeRequestSeqRef.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Smart Memory 2.0 + Self-Learning Language Preference:
    // Read freshest settingsRef so newly learned preferences apply IMMEDIATELY on this turn and all future chats
    let latestSettings = settingsRef.current;
    let currentSmartMemories = latestSettings.smartMemories || [];

    if (userMessage.content) {
      // 1. Self-learning language preference (e.g., "Mujhse English mein baat karna", "Talk to me in English", "Ab se Hindi me baat karo")
      const learnedLang = extractLearnedLanguagePreference(userMessage.content);
      if (learnedLang) {
        let nextMemories = currentSmartMemories;
        let savedLangMemory = null;
        if (latestSettings.memoryEnabled !== false) {
          const langRes = upsertLearnedLanguageMemory(currentSmartMemories, learnedLang);
          nextMemories = langRes.memories;
          savedLangMemory = langRes.saved;
          currentSmartMemories = nextMemories;
        }
        const updatedSettings: UserSettings = {
          ...latestSettings,
          language: learnedLang.language,
          smartMemories: nextMemories,
          memories: nextMemories.map((m) => m.content).slice(0, 200),
        };
        latestSettings = updatedSettings;
        settingsRef.current = updatedSettings;
        setSettings(updatedSettings);
        saveSettings(updatedSettings, activeAccountUidRef.current);
        if (savedLangMemory) {
          void upsertCloudMemory(savedLangMemory);
        }
        void syncSettingsToCloud(updatedSettings);
        setProviderNotice(
          learnedLang.language === 'auto'
            ? 'NOVA learned your preference: replies will now auto-match your language.'
            : `NOVA learned your preference: replies will now be in ${learnedLang.label}.`
        );
      }

      // 1b. Dynamic "Sir" vs "Jagjit" address preference (persists for this reply & all future turns)
      const nextAddressPref = detectAddressPreferenceChange(userMessage.content);
      if (nextAddressPref && nextAddressPref !== (latestSettings.addressUserAs || 'name')) {
        const updatedSettings: UserSettings = {
          ...latestSettings,
          addressUserAs: nextAddressPref,
        };
        latestSettings = updatedSettings;
        settingsRef.current = updatedSettings;
        setSettings(updatedSettings);
        saveSettings(updatedSettings, activeAccountUidRef.current);
        void syncSettingsToCloud(updatedSettings);
        setProviderNotice(
          nextAddressPref === 'sir'
            ? 'Got it — NOVA & Jarvis will now address you as Sir.'
            : 'Got it — NOVA & Jarvis will now address you as Jagjit.'
        );
      }

      // 2. General Smart Memory extraction (name, role, style, ongoing projects, etc.)
      if (latestSettings.memoryEnabled !== false) {
        const candidate = extractCandidateMemoryFromMessage(userMessage.content);
        if (candidate) {
          const res = upsertSmartMemory(currentSmartMemories, {
            content: candidate.content,
            category: candidate.category,
            autoExtracted: true,
          });
          if (res.saved) {
            currentSmartMemories = res.memories;
            const updatedSettings: UserSettings = {
              ...latestSettings,
              smartMemories: res.memories,
              memories: res.memories.map((m) => m.content).slice(0, 200),
            };
            latestSettings = updatedSettings;
            settingsRef.current = updatedSettings;
            setSettings(updatedSettings);
            saveSettings(updatedSettings, activeAccountUidRef.current);
            void upsertCloudMemory(res.saved);
            void syncSettingsToCloud(updatedSettings);
          }
        }
      }
    }

    const assistantMsgId = `asst_${Date.now()}`;
    const initialAssistantMsg: Message = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      timestamp: Date.now(),
      isStreaming: true,
      isImageGenerating: Boolean(options?.forceImageGen),
    };

    setConversations((prev) =>
      prev.map((c) => {
        if (c.id === targetConvId) {
          const shouldSetProvisionalTitle =
            !c.customTitle && (c.messages.length === 0 || isGenericConversationTitle(c.title));
          return {
            ...c,
            title: shouldSetProvisionalTitle ? generateTitleFromMessage(userMessage.content) : c.title,
            updatedAt: Date.now(),
            messages: [...historyMessages, userMessage, initialAssistantMsg],
          };
        }
        return c;
      })
    );

    let assistantContent = '';
    let sources: SearchSource[] = [];
    let products: ProductCardItem[] = [];
    let visualImages: VisualReferenceImage[] = [];
    let generatedImages: GeneratedImage[] = [];

    try {
      const imagesToSend: Array<{ mimeType: string; base64: string; name?: string }> = [];
      const currentImages = (userMessage.attachedFiles || []).filter((f) => f.isImage && f.base64Data);
      if (currentImages.length > 0) {
        for (const f of currentImages.slice(0, 4)) {
          const cleanBase64 = f.base64Data!.includes(',') ? f.base64Data!.split(',')[1] : f.base64Data!;
          imagesToSend.push({
            mimeType: f.type || 'image/jpeg',
            base64: cleanBase64,
            name: f.name,
          });
        }
      } else {
        for (let i = historyMessages.length - 1; i >= Math.max(0, historyMessages.length - 3); i--) {
          const prevImgs = (historyMessages[i].attachedFiles || []).filter((f) => f.isImage && f.base64Data);
          if (prevImgs.length > 0) {
            for (const f of prevImgs.slice(0, 2)) {
              const cleanBase64 = f.base64Data!.includes(',') ? f.base64Data!.split(',')[1] : f.base64Data!;
              imagesToSend.push({
                mimeType: f.type || 'image/jpeg',
                base64: cleanBase64,
                name: f.name,
              });
            }
            break;
          }
        }
      }

      const formattedMessages = [...historyMessages, userMessage].map((m) => {
        let textContent = m.content;
        if (m.attachedFiles && m.attachedFiles.length > 0) {
          const filesSummary = m.attachedFiles
            .map((f) => {
              if (f.isImage) return `\n[ATTACHED IMAGE: ${f.name}]\n`;
              return `\n[ATTACHED FILE: ${f.name} (${f.type}, category: ${f.category || 'file'})]\n${f.text || '[Document content]'}\n`;
            })
            .join('\n');
          textContent = `${textContent}\n\n${filesSummary}`;
        }
        return { role: m.role, content: textContent };
      });

      const activeSendSettings = settingsRef.current;
      const relevantMemories =
        activeSendSettings.memoryEnabled !== false
          ? retrieveRelevantMemories(currentSmartMemories, userMessage.content, 20).map(
              (m) => `[${m.category}] ${m.content}`
            )
          : [];
      const pastChatContext =
        activeSendSettings.memoryEnabled !== false
          ? retrieveRelevantPastChatContext(conversations, targetConvId, userMessage.content, 3)
          : [];

      const authHeaders = isOnline ? await getAuthHeaders().catch(() => ({})) : {};

      // Live ultra-low-latency clause-by-clause streaming TTS for ChatGPT-fast Voice Mode replies
      let voiceStreamStarted = false;
      let voiceFirstChunkSent = false;
      let voiceSpokenCursor = 0;

      const isLiveVoiceChannel = () =>
        sphereModeOpenRef.current || isConversationModeRef.current;

      const scheduleMicReopen = () => {
        if (isLiveVoiceChannel()) {
          setTimeout(() => {
            if (isLiveVoiceChannel()) {
              startListeningRef.current();
            }
          }, 50);
        }
      };

      const ensureVoiceStreamStarted = () => {
        if (!voiceStreamStarted) {
          voiceStreamStarted = true;
          beginSpeechStream(assistantMsgId, scheduleMicReopen);
        }
      };

      const flushVoiceSentences = (fullText: string, flushRemainder: boolean) => {
        const shouldVocalizeNow =
          settingsRef.current.autoSpeak ||
          isLiveVoiceChannel() ||
          lastInputModeRef.current === 'voice';
        if (!shouldVocalizeNow) return;

        // Never vocalize internal protocol tags ([FOLLOWUPS:...], [ACTION:...], [PDF:...])
        const tagMatch = /\[(FOLLOWUPS|ACTION|PDF)\s*:/i.exec(fullText);
        const safeUpperBound = tagMatch ? tagMatch.index : fullText.length;

        // Also pause if a trailing '[' might be the start of a protocol tag during streaming
        let scanEnd = safeUpperBound;
        if (!flushRemainder) {
          const openBracketIdx = fullText.lastIndexOf('[', safeUpperBound - 1);
          if (openBracketIdx >= voiceSpokenCursor && safeUpperBound - openBracketIdx < 20) {
            const tail = fullText.slice(openBracketIdx, safeUpperBound);
            if (/^\[(F|FO|FOL|A|AC|ACT|P|PD)/i.test(tail)) {
              scanEnd = openBracketIdx;
            }
          }
        }

        if (scanEnd <= voiceSpokenCursor) return;

        let remaining = fullText.slice(voiceSpokenCursor, scanEnd);

        while (remaining.length > 0) {
          const sentenceMatch = flushRemainder
            ? /[.!?।\n]+(?=\s|$)/.exec(remaining)
            : /[.!?।\n]+(?=\s)/.exec(remaining);
          if (sentenceMatch) {
            const cutIdx = sentenceMatch.index + sentenceMatch[0].length;
            const segment = remaining.slice(0, cutIdx).trim();
            voiceSpokenCursor += cutIdx;
            remaining = remaining.slice(cutIdx);

            if (segment.length >= 2) {
              ensureVoiceStreamStarted();
              voiceFirstChunkSent = true;
              enqueueSpeechChunk(segment);
            }
            continue;
          }

          // Ultra-low-latency FIRST-CLAUSE flush so Voice Mode begins speaking almost instantly!
          if (!flushRemainder && !voiceFirstChunkSent && remaining.length >= 20) {
            const firstClauseMatch = /[,;:—–-]\s/.exec(remaining.slice(12));
            if (firstClauseMatch) {
              const cutIdx = 12 + firstClauseMatch.index + firstClauseMatch[0].length;
              const segment = remaining.slice(0, cutIdx).trim();
              voiceSpokenCursor += cutIdx;
              remaining = remaining.slice(cutIdx);
              if (segment.length >= 2) {
                ensureVoiceStreamStarted();
                voiceFirstChunkSent = true;
                enqueueSpeechChunk(segment);
              }
              continue;
            }
            if (remaining.length >= 42) {
              const spaceIdx = remaining.lastIndexOf(' ', 42);
              if (spaceIdx >= 18) {
                const cutIdx = spaceIdx + 1;
                const segment = remaining.slice(0, cutIdx).trim();
                voiceSpokenCursor += cutIdx;
                remaining = remaining.slice(cutIdx);
                if (segment.length >= 2) {
                  ensureVoiceStreamStarted();
                  voiceFirstChunkSent = true;
                  enqueueSpeechChunk(segment);
                }
                continue;
              }
            }
          }

          if (!flushRemainder && remaining.length >= 90) {
            const softMatch = /[,;:]\s/.exec(remaining.slice(36));
            if (softMatch) {
              const cutIdx = 36 + softMatch.index + softMatch[0].length;
              const segment = remaining.slice(0, cutIdx).trim();
              voiceSpokenCursor += cutIdx;
              remaining = remaining.slice(cutIdx);
              if (segment.length >= 2) {
                ensureVoiceStreamStarted();
                voiceFirstChunkSent = true;
                enqueueSpeechChunk(segment);
              }
              continue;
            }
          }

          break;
        }

        if (flushRemainder && remaining.trim().length > 0) {
          const tailSegment = remaining.trim();
          voiceSpokenCursor = scanEnd;
          ensureVoiceStreamStarted();
          voiceFirstChunkSent = true;
          enqueueSpeechChunk(tailSegment);
        }
      };

      // OFFLINE AI PIPELINE: Runs automatically when internet is off OR when user turns Offline Mode ON
      const runOfflineNow = Boolean(activeSendSettings.offlineMode) || !isOnline;
      if (runOfflineNow) {
        setConversations((prev) =>
          prev.map((c) =>
            c.id === targetConvId
              ? {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? {
                          ...m,
                          streamingPhase:
                            offlineAiController.getState().status === 'ready' ||
                            offlineAiController.getState().status === 'cached'
                              ? 'Thinking locally with Qwen 2.5 Offline...'
                              : 'Thinking in Offline Mode...',
                          streamingPhaseKind: 'thinking',
                        }
                      : m
                  ),
                }
              : c
          )
        );

        const offlineRes = await offlineAiController.generateReply({
          messages: formattedMessages,
          characterId: resolveCharacterId(activeSendSettings.activeCharacter),
          addressUserAs: latestSettings.addressUserAs || 'name',
          emotionalMode: Boolean(activeSendSettings.emotionalMode),
          language: activeSendSettings.language,
          memories: relevantMemories,
          signal: controller.signal,
          onToken: (delta) => {
            if (activeRequestSeqRef.current !== requestSeq) return;
            assistantContent += delta;
            flushVoiceSentences(assistantContent, false);
            const currentText = assistantContent;
            setConversations((prev) =>
              prev.map((c) =>
                c.id === targetConvId
                  ? {
                      ...c,
                      messages: c.messages.map((m) =>
                        m.id === assistantMsgId
                          ? {
                              ...m,
                              content: currentText,
                              streamingPhase: undefined,
                              streamingPhaseKind: undefined,
                            }
                          : m
                      ),
                    }
                  : c
              )
            );
          },
        });

        if (activeRequestSeqRef.current !== requestSeq) return;
        const cleanFinalOffline = (assistantContent || offlineRes.text).trim();
        setConversations((prev) =>
          prev.map((c) =>
            c.id === targetConvId
              ? {
                  ...c,
                  updatedAt: Date.now(),
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? {
                          ...m,
                          content: cleanFinalOffline,
                          isStreaming: false,
                          streamingPhase: undefined,
                          streamingPhaseKind: undefined,
                          modelUsed: offlineRes.modelLabel,
                          providerUsed:
                            offlineRes.engine === 'on-device-llm' ? 'On-Device LLM' : 'Offline Mode',
                        }
                      : m
                  ),
                }
              : c
          )
        );

        if (detectHappyInteraction(userMessage.content, cleanFinalOffline)) {
          triggerHappyState(2800);
        }

        const shouldVocalizeOffline =
          settingsRef.current.autoSpeak ||
          isLiveVoiceChannel() ||
          lastInputModeRef.current === 'voice';

        if (shouldVocalizeOffline && cleanFinalOffline) {
          flushVoiceSentences(cleanFinalOffline, true);
          if (voiceStreamStarted) {
            endSpeechStream();
          } else {
            play(cleanFinalOffline, assistantMsgId, scheduleMicReopen, undefined, undefined, true);
          }
        } else if (voiceStreamStarted) {
          endSpeechStream();
        } else if (isLiveVoiceChannel()) {
          scheduleMicReopen();
        }
        return;
      }

      const backendConfigError = getBundledBackendConfigError();
      if (backendConfigError) {
        throw new Error(backendConfigError);
      }

      const liveVoiceActive = isLiveVoiceChannel() || lastInputModeRef.current === 'voice';
      const needsRealtimeSearchInVoice =
        /\b(today|aaj|latest|news|weather|mausam|price|score|live|stock|bitcoin|ipl|match|current)\b/i.test(
          userMessage.content
        );

      const response = await fetch(apiUrl('/api/chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        signal: controller.signal,
        body: JSON.stringify({
          messages: formattedMessages,
          model: activeSendSettings.model,
          routingMode: activeSendSettings.routingMode || 'auto',
          // Ultra-fast routing in Conversation / Voice Mode for near-instant reply latency
          reasoningMode: liveVoiceActive ? 'fast' : activeSendSettings.reasoningMode || 'balanced',
          preferredProvider: activeSendSettings.preferredProvider || 'auto',
          enableWebSearch: liveVoiceActive
            ? isWebSearchActive && needsRealtimeSearchInVoice
            : isWebSearchActive,
          language: activeSendSettings.language,
          responseLength: activeSendSettings.responseLength || 'balanced',
          responseStyle: activeSendSettings.responseStyle || 'balanced',
          learningPreference: activeSendSettings.learningPreference || 'step-by-step',
          customInstructions: activeSendSettings.customInstructions,
          memories: relevantMemories,
          pastChatContext,
          images: imagesToSend,
          isVoiceMode: liveVoiceActive,
          characterId: resolveCharacterId(activeSendSettings.activeCharacter),
          emotionalMode: Boolean(activeSendSettings.emotionalMode),
          emotionalTone: activeSendSettings.emotionalTone || 'empathetic',
          addressUserAs: latestSettings.addressUserAs || 'name',
          detectedUserMood:
            isLiveVoiceChannel() &&
            moodRef.current.updatedAt > 0 &&
            Date.now() - moodRef.current.updatedAt < 90_000 &&
            moodRef.current.confidence >= 0.45
              ? {
                  mood: moodRef.current.mood,
                  confidence: moodRef.current.confidence,
                  observation: moodRef.current.observation,
                }
              : undefined,
          forceImageGen: Boolean(options?.forceImageGen),
          imageAspectRatio: options?.imageAspectRatio,
        }),
      });

      await validateChatStreamResponse(response);

      void refreshAccountUsage();

      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';
      let currentEvent = 'message';
      let doneReceived = false;

      const handleSseEvent = (eventType: string, rawData: string) => {
        if (!rawData) return;
        let data: any;
        try {
          data = JSON.parse(rawData);
        } catch {
          return;
        }
        if (activeRequestSeqRef.current !== requestSeq) return;

        if (eventType === 'status') {
          const phase = data.phase;
          const phaseKind: Message['streamingPhaseKind'] =
            phase === 'understanding'
              ? 'understanding'
              : phase === 'writing'
              ? 'writing'
              : phase === 'council'
              ? 'council'
              : phase === 'search' || phase === 'search_unavailable'
              ? 'search'
              : phase === 'thinking'
              ? 'thinking'
              : 'generating';
          setConversations((prev) =>
            prev.map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId
                        ? {
                            ...m,
                            streamingPhase: data.message,
                            streamingPhaseKind: phaseKind,
                            isImageGenerating: phase === 'image_gen' ? true : m.isImageGenerating,
                          }
                        : m
                    ),
                  }
                : c
            )
          );
        } else if (eventType === 'provider') {
          if (data.switchedFrom && settings.showProviderSwitchNotice !== false) {
            setProviderNotice(
              `Switched from ${data.switchedFromLabel || data.switchedFrom} to ${
                data.providerLabel || data.provider
              } automatically.`
            );
          }
          setConversations((prev) =>
            prev.map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId
                        ? {
                            ...m,
                            providerUsed: data.providerLabel || data.provider,
                            switchedFromProvider: data.switchedFromLabel || data.switchedFrom,
                            switchReason: data.reason,
                          }
                        : m
                    ),
                  }
                : c
            )
          );
        } else if (eventType === 'delta') {
          const chunk = typeof data.content === 'string' ? data.content : '';
          if (!chunk) return;
          assistantContent += chunk;
          flushVoiceSentences(assistantContent, false);
          setConversations((prev) =>
            prev.map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId
                        ? {
                            ...m,
                            content: assistantContent,
                            isStreaming: true,
                            isImageGenerating: false,
                            streamingPhase: 'Writing...',
                            streamingPhaseKind: 'writing',
                          }
                        : m
                    ),
                  }
                : c
            )
          );
        } else if (eventType === 'sources') {
          sources = Array.isArray(data.sources) ? data.sources : [];
          setConversations((prev) =>
            prev.map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId ? { ...m, sources } : m
                    ),
                  }
                : c
            )
          );
        } else if (eventType === 'products') {
          products = Array.isArray(data.products) ? data.products : [];
          setConversations((prev) =>
            prev.map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId ? { ...m, products } : m
                    ),
                  }
                : c
            )
          );
        } else if (eventType === 'visual_images') {
          visualImages = Array.isArray(data.images) ? data.images : [];
          setConversations((prev) =>
            prev.map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId ? { ...m, visualImages } : m
                    ),
                  }
                : c
            )
          );
        } else if (eventType === 'image_progress') {
          const progress = typeof data.progress === 'number' ? data.progress : 0;
          const stage = typeof data.stage === 'string' ? data.stage : 'Generating image...';
          const engine = typeof data.engine === 'string' ? data.engine : undefined;
          setConversations((prev) =>
            prev.map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId
                        ? {
                            ...m,
                            isImageGenerating: true,
                            imageProgress: progress,
                            imageProgressStage: stage,
                            imageProgressEngine: engine || m.imageProgressEngine,
                            streamingPhase: stage,
                            streamingPhaseKind: 'generating',
                          }
                        : m
                    ),
                  }
                : c
            )
          );
        } else if (eventType === 'image') {
          generatedImages = Array.isArray(data.images) ? data.images : [];
          setConversations((prev) =>
            prev.map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId
                        ? {
                            ...m,
                            generatedImages,
                            isStreaming: true,
                            isImageGenerating: false,
                            imageProgress: 100,
                            imageProgressStage: undefined,
                          }
                        : m
                    ),
                  }
                : c
            )
          );
        } else if (eventType === 'done') {
          doneReceived = true;
          const parsedClean = extractFollowUpsPayload(data.content || assistantContent);
          const cleanFinalContent = parsedClean.cleanText;
          const finalProducts =
            products.length > 0
              ? products
              : Array.isArray(data.products) && data.products.length > 0
              ? data.products
              : undefined;
          const finalVisualImages =
            visualImages.length > 0
              ? visualImages
              : Array.isArray(data.visualImages) && data.visualImages.length > 0
              ? data.visualImages
              : undefined;
          const finalFollowUps =
            Array.isArray(data.followUps) && data.followUps.length > 0
              ? data.followUps
              : parsedClean.followUps.length > 0
              ? parsedClean.followUps
              : undefined;

          const councilInfo = data.council;
          const resolvedCouncilStatus: Message['councilStatus'] =
            councilInfo?.activated &&
            (councilInfo.status === 'completed' || councilInfo.status === 'partial')
              ? councilInfo.status
              : undefined;

          const serverTopicTitle =
            typeof data.topicTitle === 'string' && data.topicTitle.trim().length >= 3
              ? data.topicTitle.trim()
              : null;

          const updatedAt = Date.now();
          setConversations((prev) =>
            prev.map((c) => {
              if (c.id !== targetConvId) return c;
              const shouldApplyTopicTitle =
                Boolean(serverTopicTitle) &&
                !c.customTitle &&
                (isGenericConversationTitle(c.title) || c.messages.length <= 4);

              return {
                ...c,
                title: shouldApplyTopicTitle && serverTopicTitle ? serverTopicTitle : c.title,
                updatedAt,
                messages: c.messages.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        content: cleanFinalContent,
                        isStreaming: false,
                        isImageGenerating: false,
                        imageProgress: undefined,
                        imageProgressStage: undefined,
                        imageProgressEngine: undefined,
                        streamingPhase: undefined,
                        streamingPhaseKind: undefined,
                        councilStatus: resolvedCouncilStatus,
                        councilCategory: resolvedCouncilStatus ? councilInfo?.category : undefined,
                        councilNote: resolvedCouncilStatus ? councilInfo?.partialNote : undefined,
                        modelUsed: data.model,
                        providerUsed: data.providerLabel || data.provider || m.providerUsed,
                        sources: sources.length > 0 ? sources : m.sources,
                        products: finalProducts ?? m.products,
                        visualImages: finalVisualImages ?? m.visualImages,
                        followUps: finalFollowUps ?? m.followUps,
                        generatedImages:
                          generatedImages.length > 0 ? generatedImages : m.generatedImages,
                      }
                    : m
                ),
              };
            })
          );

          if (detectHappyInteraction(userMessage.content, cleanFinalContent)) {
            triggerHappyState(3200);
          }

          const shouldVocalize =
            settingsRef.current.autoSpeak ||
            isLiveVoiceChannel() ||
            lastInputModeRef.current === 'voice';

          if (shouldVocalize && cleanFinalContent) {
            flushVoiceSentences(assistantContent || cleanFinalContent, true);
            if (voiceStreamStarted) {
              endSpeechStream();
            } else {
              play(cleanFinalContent, assistantMsgId, scheduleMicReopen, undefined, undefined, true);
            }
          } else if (voiceStreamStarted) {
            endSpeechStream();
          } else if (isLiveVoiceChannel()) {
            scheduleMicReopen();
          }
        } else if (eventType === 'error') {
          throw new Error(data.error || data.message || 'AI engine error');
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        const parsedChunk = consumeSseChunk(
          sseBuffer,
          currentEvent,
          decoder.decode(value, { stream: true })
        );
        sseBuffer = parsedChunk.remainingBuffer;
        currentEvent = parsedChunk.nextEvent;

        for (const evt of parsedChunk.events) {
          handleSseEvent(evt.event, evt.data);
        }
      }

      if (sseBuffer.trim().length > 0) {
        const flushed = consumeSseChunk(sseBuffer, currentEvent, '\n');
        for (const evt of flushed.events) {
          handleSseEvent(evt.event, evt.data);
        }
      }

      if (!doneReceived && activeRequestSeqRef.current === requestSeq) {
        if (!assistantContent.trim() && generatedImages.length === 0) {
          throw new Error(
            'NOVA backend closed the connection without sending a reply. Please verify your internet connection and backend deployment.'
          );
        }
        handleSseEvent('done', JSON.stringify({ content: assistantContent }));
      }
    } catch (err: any) {
      stop();
      if (err.name === 'AbortError') {
        setConversations((prev) =>
          prev.map((c) =>
            c.id === targetConvId
              ? {
                  ...c,
                  updatedAt: Date.now(),
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? {
                          ...m,
                          content: assistantContent
                            ? `${assistantContent}\n\n*[Generation stopped]*`
                            : '*[Generation stopped]*',
                          isStreaming: false,
                        }
                      : m
                  ),
                }
              : c
          )
        );
      } else {
        setConversations((prev) =>
          prev.map((c) =>
            c.id === targetConvId
              ? {
                  ...c,
                  updatedAt: Date.now(),
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? {
                          ...m,
                          error: err.message || 'Failed to communicate with NOVA AI engine.',
                          isStreaming: false,
                        }
                      : m
                  ),
                }
              : c
          )
        );
      }
    } finally {
      setIsStreaming(false);
      abortControllerRef.current = null;
    }
  };

  const handleSendTrigger = (customText?: string, source: 'voice' | 'text' = 'text') => {
    lastInputModeRef.current = source;
    let textToSend = (customText !== undefined ? customText : input).trim();
    if (!textToSend && attachedFiles.length === 0) return;

    // Natural Hindi / Hinglish / English voice & text character switching
    if (textToSend) {
      const currentChar = resolveCharacterId(settingsRef.current.activeCharacter);
      const switchIntent = detectCharacterSwitchIntent(textToSend, currentChar);
      if (switchIntent && switchIntent.targetCharacter) {
        const targetChar = switchIntent.targetCharacter;
        const hasFollowUpPrompt = !switchIntent.isPureSwitchCommand && switchIntent.remainingPrompt.length > 0;
        handleSwitchCharacter(targetChar, {
          announce: !hasFollowUpPrompt,
          fromVoice: source === 'voice',
        });

        if (!hasFollowUpPrompt) {
          setInput('');
          // If user is already inside an active conversation, keep a clean in-character handoff message
          if (activeId && activeConversation && !isActiveLockedAndBlocked) {
            const handoffText =
              targetChar === 'jarvis-female'
                ? 'Namaste Sir! 😊✨ Ab main NOVA aapke saath hoon — aapki pichhli conversation aur memory bilkul safe hai. Bataiye Sir, aage kya baat karni hai? 💛'
                : 'Namaste Sir! 😄✨ Ab main Jarvis aapke saath hoon — aapki pichhli conversation aur memory bilkul safe hai. Bataiye Sir, kis cheez mein help karun? 💪';
            const now = Date.now();
            setConversations((prev) =>
              prev.map((c) =>
                c.id === activeId
                  ? {
                      ...c,
                      updatedAt: now,
                      messages: [
                        ...c.messages,
                        {
                          id: `user_${now}`,
                          role: 'user',
                          content: textToSend,
                          timestamp: now,
                        },
                        {
                          id: `asst_${now + 1}`,
                          role: 'assistant',
                          content: handoffText,
                          timestamp: now + 1,
                        },
                      ],
                    }
                  : c
              )
            );
          }
          return;
        }

        // Combined command (e.g. "Female assistant ko bulao aur Python samjhao"): switch first, then send the rest!
        textToSend = switchIntent.remainingPrompt;
      }
    }

    let convId = activeId;
    let existingMessages: Message[] = [];

    if (!convId || !activeConversation || isActiveLockedAndBlocked) {
      const newConv = createNewConversation(settings.model);
      setConversations((prev) => [newConv, ...prev]);
      setActiveId(newConv.id);
      convId = newConv.id;
    } else {
      existingMessages = activeConversation.messages;
    }

    const userMessage: Message = {
      id: `user_${Date.now()}`,
      role: 'user',
      content: textToSend,
      timestamp: Date.now(),
      attachedFiles: [...attachedFiles],
    };

    const useImageGen = imageGenActive;
    const useAspect = imageAspectRatio;
    setInput('');
    setAttachedFiles([]);
    setUploadError(null);
    setImageGenActive(false);

    executeChatRequest(convId, existingMessages, userMessage, {
      forceImageGen: useImageGen,
      imageAspectRatio: useAspect,
    });
  };

  const handleStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsStreaming(false);
    }
  };

  const handleRegenerate = (msgIndex: number) => {
    if (!activeConversation || isStreaming) return;
    const messages = activeConversation.messages;
    let userMsg: Message | null = null;
    let history: Message[] = [];

    for (let i = msgIndex - 1; i >= 0; i--) {
      if (messages[i].role === 'user') {
        userMsg = messages[i];
        history = messages.slice(0, i);
        break;
      }
    }

    if (userMsg) {
      executeChatRequest(activeConversation.id, history, userMsg);
    }
  };

  const handleEditMessage = (msgIndex: number, newContent: string) => {
    if (!activeConversation || isStreaming) return;
    const history = activeConversation.messages.slice(0, msgIndex);
    const originalMsg = activeConversation.messages[msgIndex];
    const updatedUserMsg: Message = {
      ...originalMsg,
      content: newContent,
      timestamp: Date.now(),
    };
    executeChatRequest(activeConversation.id, history, updatedUserMsg);
  };

  const handleSaveSettings = (newSettings: UserSettings) => {
    setPreviewAppearance(null);
    settingsRef.current = newSettings;
    setSettings(newSettings);
    saveSettings(newSettings, activeAccountUidRef.current);
    void syncSettingsToCloud(newSettings);
  };

  const isAudioActive =
    playbackState === 'playing' || playbackState === 'paused' || playbackState === 'loading';

  const lastAssistantMsg = activeConversation?.messages
    .slice()
    .reverse()
    .find((m) => m.role === 'assistant');

  const lastUserMsg = activeConversation?.messages
    .slice()
    .reverse()
    .find((m) => m.role === 'user');

  const selectedEmotionFromSettings: CharacterEmotion =
    settings.emotionalTone === 'happy' || settings.emotionalTone === 'cheerful'
      ? 'happy'
      : settings.emotionalTone === 'calm' || settings.emotionalTone === 'poetic'
        ? 'calm'
        : settings.emotionalTone === 'curious'
          ? 'curious'
          : settings.emotionalTone === 'focused'
            ? 'focused'
            : settings.emotionalTone === 'excited'
              ? 'excited'
              : 'empathetic';

  const handleSelectEmotion = useCallback(
    (nextEmotion: CharacterEmotion) => {
      const nextSettings: UserSettings = {
        ...settingsRef.current,
        emotionalMode: true,
        emotionalTone: nextEmotion,
      };
      settingsRef.current = nextSettings;
      setSettings(nextSettings);
      saveSettings(nextSettings, activeAccountUidRef.current);
      void syncSettingsToCloud(nextSettings);
      if (nextEmotion === 'happy' || nextEmotion === 'excited') {
        triggerHappyState(1800);
      }
    },
    [syncSettingsToCloud, triggerHappyState]
  );

  const detectedLiveEmotion = detectCharacterEmotion({
    userText: transcript || interimTranscript || lastUserMsg?.content,
    assistantText: lastAssistantMsg?.content,
    animationState: characterAnimationState,
    emotionalMode: Boolean(settings.emotionalMode),
  });

  const characterEmotion: CharacterEmotion =
    !activeConversation || activeConversation.messages.length === 0
      ? selectedEmotionFromSettings
      : characterAnimationState === 'IDLE' || characterAnimationState === 'IDLE_RETURN'
        ? selectedEmotionFromSettings
        : detectedLiveEmotion;

  const pinTargetChat = pinModalState.targetChatId
    ? conversations.find((c) => c.id === pinModalState.targetChatId)
    : null;

  return (
    <div className="flex h-[100dvh] w-full bg-[#FAFAF9] dark:bg-[#030912] text-[#18181B] dark:text-[#F4F4F5] overflow-hidden select-text transition-colors">
      {/* ChatGPT-Style Three-Line Slide-Out Menu Drawer */}
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        conversations={conversations}
        activeId={activeId}
        unlockedIds={unlockedChatIds}
        theme={resolvedTheme}
        onToggleTheme={handleToggleTheme}
        onSelectConversation={handleSelectConversation}
        onNewChat={handleNewChat}
        onRenameConversation={handleRenameConversation}
        onToggleLockConversation={handleToggleLockConversation}
        onToggleArchiveConversation={handleToggleArchiveConversation}
        onDeleteConversation={handleDeleteConversation}
        onOpenSettings={(tab) => handleOpenSettings(tab || 'general')}
        onClearAllConversations={handleClearAllConversations}
        cloudUser={cloudUser}
        cloudSyncState={cloudSyncState}
        activeCharacter={activeCharacter}
        onSwitchCharacter={(next) => handleSwitchCharacter(next, { announce: false })}
        offlineMode={Boolean(settings.offlineMode)}
        isOnline={isOnline}
        offlineModelState={offlineModelState}
        onToggleOfflineMode={handleToggleOfflineMode}
      />

      {/* Main Chat Workspace */}
      <div className="flex flex-1 flex-col h-full min-w-0 bg-[#FAFAF9] dark:bg-[#030912] relative transition-colors">
        {/* Soft bottom-of-chat ambient fog glow synced to active multi-color accent */}
        <div
          aria-hidden="true"
          className="nova-chat-bottom-fog pointer-events-none absolute inset-x-0 bottom-0 z-0 h-40 sm:h-48 transition-all duration-300"
        />

        {/* Minimal Three-Zone Top Header (Menu Drawer + Chat|Conversation Switcher + New Chat) */}
        <Header
          onNewChat={handleNewChat}
          onOpenSidebar={() => setSidebarOpen(true)}
          appMode={appMode}
          onChangeAppMode={handleChangeAppMode}
          reasoningMode={settings.reasoningMode || 'balanced'}
          onChangeReasoningMode={(mode) => {
            const updated: UserSettings = { ...settingsRef.current, reasoningMode: mode };
            settingsRef.current = updated;
            setSettings(updated);
            saveSettings(updated, activeAccountUidRef.current);
            void syncSettingsToCloud(updated);
          }}
          activeCharacter={activeCharacter}
          onSwitchCharacter={(next) => handleSwitchCharacter(next, { announce: false })}
          chatTitle={activeConversation?.title}
        />

        {/* Messages Scroll Container */}
        <div
          ref={chatContainerRef}
          onScroll={handleScroll}
          className={`relative z-10 flex-1 overflow-x-hidden flex flex-col pt-[68px] sm:pt-[84px] ${
            appMode === 'conversation' ? 'overflow-hidden pb-2' : 'overflow-y-auto pb-36'
          }`}
        >
          {/* Compact Offline Mode Indicator (Shown only when Offline Mode is ON or device is offline) */}
          {effectiveOfflineMode && (
            <div
              data-testid="offline-indicator-banner"
              className="mx-auto mb-2 flex flex-wrap items-center justify-center gap-2 text-[11px] font-medium text-amber-700 dark:text-amber-300/90 px-3"
            >
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
              <span>
                Offline Mode ·{' '}
                {offlineModelState.status === 'ready' || offlineModelState.status === 'cached'
                  ? `${offlineModelState.activeModelName} + Offline Voice`
                  : 'Instant Offline AI + Offline Voice'}
              </span>
              {isOnline && settings.offlineMode && (
                <button
                  type="button"
                  onClick={handleToggleOfflineMode}
                  className="underline font-semibold hover:opacity-80 cursor-pointer"
                >
                  Switch Online
                </button>
              )}
            </div>
          )}

          {/* Optional Subtle Provider / Companion Notice */}
          {providerNotice && (
            <div className="mx-auto mb-2 flex items-center gap-2 rounded-full border border-[#E7E5E4] dark:border-[#252A32] bg-white/90 dark:bg-[#0D1320] px-3.5 py-1 text-[11px] text-[#52525B] dark:text-[#A1A1AA] shadow-xs">
              <span>{providerNotice}</span>
              <button
                type="button"
                onClick={() => setProviderNotice(null)}
                className="font-semibold nova-accent-text hover:underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Voice Error Banner (Chat Mode only; ConversationStage displays its own cleanly) */}
          {speechError && appMode === 'chat' && (
            <div className="mx-4 sm:mx-auto mb-2 flex max-w-2xl items-center justify-between gap-3 rounded-2xl bg-red-50/90 dark:bg-red-950/70 backdrop-blur-md border border-red-200 dark:border-red-900/60 px-4 py-2 text-xs text-red-700 dark:text-red-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{speechError}</span>
              </div>
              <button onClick={clearSpeechError} className="font-semibold hover:underline cursor-pointer">
                Dismiss
              </button>
            </div>
          )}

          {/* Compact Voice Playback Bar (Chat Mode only) */}
          {isAudioActive && !sphereModeOpen && appMode === 'chat' && (
            <div className="nova-glass-surface mx-4 sm:mx-auto mb-2 flex w-full max-w-2xl items-center justify-between rounded-2xl px-4 py-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="nova-accent-soft flex h-8 w-8 shrink-0 items-center justify-center rounded-full border">
                  <Volume2 className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{activeVoiceName}</div>
                  <div className="text-[11px] text-[#71717A] dark:text-[#9CA3AF]">
                    {playbackState === 'loading'
                      ? 'Preparing speech...'
                      : playbackState === 'playing'
                      ? 'Speaking'
                      : 'Paused'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {playbackState === 'playing' ? (
                  <button
                    onClick={pause}
                    aria-label="Pause speech"
                    className="nova-accent-bg flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
                  >
                    <Pause className="h-3.5 w-3.5 fill-current" />
                  </button>
                ) : (
                  <button
                    onClick={resume}
                    aria-label="Resume speech"
                    className="nova-accent-bg flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                  </button>
                )}
                <button
                  onClick={stop}
                  aria-label="Stop speech"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.08] text-[#71717A] hover:text-red-500 cursor-pointer"
                >
                  <Square className="h-3 w-3 fill-current" />
                </button>
              </div>
            </div>
          )}

          {isActiveLockedAndBlocked ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
              <div className="nova-accent-soft flex h-12 w-12 items-center justify-center rounded-2xl border mb-3">
                <Lock className="h-5 w-5" />
              </div>
              <h2 className="text-lg font-semibold">This conversation is locked</h2>
              <p className="mt-1 text-sm text-[#71717A] dark:text-[#9CA3AF]">
                Enter your Chat Lock PIN to view these messages.
              </p>
              <button
                onClick={() =>
                  setPinModalState({
                    open: true,
                    mode: 'unlock',
                    targetChatId: activeConversation?.id || null,
                    error: null,
                  })
                }
                className="nova-accent-bg mt-4 rounded-full px-5 py-2 text-xs font-semibold cursor-pointer"
              >
                Unlock with PIN
              </button>
            </div>
          ) : appMode === 'conversation' ? (
            <ConversationStage
              characterId={activeCharacter}
              animationState={characterAnimationState}
              emotion={characterEmotion}
              theme={resolvedTheme}
              isListening={isListening}
              isStreaming={isStreaming}
              playbackState={playbackState}
              transcript={transcript}
              interimTranscript={interimTranscript}
              lastUserText={
                [...(activeConversation?.messages || [])]
                  .reverse()
                  .find((m) => m.role === 'user')?.content || ''
              }
              lastAssistantText={lastAssistantMsg?.content || ''}
              speechError={speechError}
              getAudioLevel={getAudioLevel}
              getLipSyncFrame={getLipSyncFrame}
              onSwitchCharacter={(next) =>
                handleSwitchCharacter(next, { announce: true, fromVoice: true })
              }
              onToggleListening={() => {
                if (isListening) stopListening();
                else void startListening();
              }}
              onStopSpeaking={stop}
              onStopStreaming={handleStop}
              onClearSpeechError={clearSpeechError}
            />
          ) : !activeConversation || activeConversation.messages.length === 0 ? (
            <EmptyState
              appMode={appMode}
              emotionalMode={Boolean(settings.emotionalMode)}
              userFirstName={cloudUser?.displayName?.trim().split(/\s+/)[0] || null}
              characterId={activeCharacter}
              animationState={characterAnimationState}
              emotion={characterEmotion}
              selectedEmotion={selectedEmotionFromSettings}
              getAudioLevel={getAudioLevel}
              getLipSyncFrame={getLipSyncFrame}
              theme={resolvedTheme}
              isWebSearchActive={isWebSearchActive}
              isThinkingMode={settings.reasoningMode === 'thinking'}
              isImageGenActive={imageGenActive}
              onToggleWebSearch={() => setIsWebSearchActive((prev) => !prev)}
              onToggleThinkingMode={handleToggleThinkingMode}
              onToggleImageGen={() => setImageGenActive((prev) => !prev)}
              onSwitchCharacter={(next) => handleSwitchCharacter(next, { announce: false })}
              onSelectEmotion={handleSelectEmotion}
              onStartVoiceTalk={openVoiceModeWithMic}
              onOpenMemory={() => handleOpenSettings('privacy')}
              onQuickPrompt={(prompt) => handleSendTrigger(prompt, 'text')}
            />
          ) : (
            <div className="flex flex-col py-2">
              {/* Chat Mode: Ethereal fog character (Female NOVA / Male Jarvis) seamlessly melted at the top */}
              <div className="flex justify-center pb-1 select-none">
                <div
                  className="w-[144px] h-[144px] sm:w-[170px] sm:h-[170px] -mt-2 cursor-pointer"
                  onClick={() =>
                    handleSwitchCharacter(
                      activeCharacter === 'jarvis-male' ? 'jarvis-female' : 'jarvis-male',
                      { announce: false }
                    )
                  }
                  title="Tap to switch between NOVA (Female) and Jarvis (Male)"
                >
                  <LivingCharacterCanvas
                    characterId={activeCharacter}
                    animationState={characterAnimationState}
                    emotion={characterEmotion}
                    theme={resolvedTheme}
                    getAudioLevel={getAudioLevel}
                    getLipSyncFrame={getLipSyncFrame}
                    className="w-full h-full"
                  />
                </div>
              </div>
              {activeConversation.messages.map((message, idx) => (
                <ChatMessage
                  key={message.id ? `${message.id}-${idx}` : `msg-${idx}`}
                  message={message}
                  previousUserPrompt={
                    idx > 0 && activeConversation.messages[idx - 1]?.role === 'user'
                      ? activeConversation.messages[idx - 1].content
                      : ''
                  }
                  isStreaming={message.isStreaming}
                  theme={resolvedTheme}
                  onTypewriterProgress={
                    message.role === 'assistant' ? handleTypewriterProgress : undefined
                  }
                  onRegenerate={
                    message.role === 'assistant' ? () => handleRegenerate(idx) : undefined
                  }
                  onEditMessage={
                    message.role === 'user'
                      ? (newContent) => handleEditMessage(idx, newContent)
                      : undefined
                  }
                  onOpenSources={(sources) => setActiveSources(sources)}
                  onPlay={(text, id) => play(text, id)}
                  onPause={pause}
                  onResume={resume}
                  onStop={stop}
                  playbackState={playbackState}
                  activeSpeakingId={activeMessageId}
                  isLatestAssistant={
                    message.role === 'assistant' && idx === activeConversation.messages.length - 1
                  }
                  onSelectFollowUp={
                    message.role === 'assistant'
                      ? (suggestion) => handleSendTrigger(suggestion, 'text')
                      : undefined
                  }
                  disableFollowUps={isStreaming}
                />
              ))}
              <div ref={messagesEndRef} className="h-4" />
            </div>
          )}
        </div>

        {/* Scroll To Bottom Button (Chat Mode only) */}
        {showScrollBottom && appMode === 'chat' && (
          <button
            onClick={() => scrollToBottom(true)}
            aria-label="Scroll to bottom"
            className="nova-glass-surface absolute bottom-34 right-5 z-20 flex h-9 w-9 items-center justify-center rounded-full text-[#18181B] dark:text-white hover:scale-105 transition-transform cursor-pointer"
          >
            <ArrowDown className="h-4 w-4" />
          </button>
        )}

        {/* Bottom Writing Bar — shown ONLY in Chat Mode (hidden completely in Conversation Mode) */}
        {appMode === 'chat' && (
          <ChatInput
            input={input}
            setInput={setInput}
            onSend={() => handleSendTrigger(undefined, 'text')}
            onStop={handleStop}
            isStreaming={isStreaming}
            attachedFiles={attachedFiles}
            onAddFiles={handleAddFiles}
            onRemoveFile={handleRemoveFile}
            isUploadingFile={isUploadingFile}
            uploadError={uploadError}
            onClearUploadError={() => setUploadError(null)}
            isWebSearchActive={isWebSearchActive}
            onToggleWebSearch={() => setIsWebSearchActive((prev) => !prev)}
            isListening={isListening}
            interimTranscript={interimTranscript}
            onToggleListening={() => {
              if (isListening) stopListening();
              else void startListening();
            }}
            onOpenVoiceMode={openVoiceModeWithMic}
            imageGenActive={imageGenActive}
            imageAspectRatio={imageAspectRatio}
            onToggleImageGen={setImageGenActive}
            onChangeImageAspectRatio={setImageAspectRatio}
            reasoningMode={settings.reasoningMode || 'balanced'}
            onToggleThinkingMode={handleToggleThinkingMode}
            suppressAutoFocus={settingsOpen || sidebarOpen || sphereModeOpen || pinModalState.open}
            focusTrigger={activeId ?? 'new-chat'}
          />
        )}
      </div>

      {/* ChatGPT-Style Slide-Over Citations Drawer */}
      <SourcesDrawer sources={activeSources} onClose={() => setActiveSources(null)} />

      {/* Settings Modal (AI Control Center, Smart Memory 2.0, Personalization, Voice, Account) */}
      <SettingsModal
        isOpen={settingsOpen}
        initialTab={settingsInitialTab}
        onClose={() => {
          setPreviewAppearance(null);
          setSettingsOpen(false);
        }}
        settings={settings}
        onSaveSettings={handleSaveSettings}
        onPreviewAppearance={(theme, accentColor) => setPreviewAppearance({ theme, accentColor })}
        verifiedVoices={verifiedVoices}
        onTestVoice={(text, uri, tone, cid) =>
          play(text, 'voice-test', undefined, uri, tone, false, cid)
        }
        onResetChatLockPin={handleResetChatLockPin}
        onUpsertCloudMemory={(mem) => void upsertCloudMemory(mem)}
        onDeleteCloudMemory={(memId) => void deleteCloudMemory(memId)}
        cloudUser={cloudUser}
        authBusy={authBusy}
        cloudSyncState={cloudSyncState}
        cloudSyncError={cloudSyncError}
        cloudChatCount={cloudChatCount}
        lastSyncedAt={lastSyncedAt}
        accountUsage={accountUsage}
        onSignInWithGoogle={() => void signInWithGoogle()}
        onSignOut={() => void signOut()}
        onSwitchAccount={() => void switchAccount()}
        onSyncNow={() => void syncNow()}
        isOnline={isOnline}
      />

      {/* Chat Lock PIN & Security Question Modal */}
      <ChatPinModal
        isOpen={pinModalState.open}
        mode={pinModalState.mode}
        chatTitle={pinTargetChat?.title}
        savedSecurityQuestion={settings.chatLockSecurityQuestion}
        hasSecurityQuestion={hasSecurityQuestion}
        lockedCount={conversations.filter((c) => c.locked).length}
        errorMessage={pinModalState.error}
        onClose={closePinModal}
        onSubmitPin={handlePinModalSubmit}
        onSetupLock={handleSetupLock}
        onRecoverWithSecurityQuestion={handleRecoverWithSecurityQuestion}
        onVerifySecurityAction={handleVerifySecurityAction}
        onClearUnlockedOnly={handleClearUnlockedOnly}
      />

      {/* Stonic-Inspired Living 3D Character Voice Stage */}
      <JarvisSphere
        isOpen={sphereModeOpen}
        onClose={() => {
          setSphereModeOpen(false);
          clearSpeechError();
        }}
        isListening={isListening}
        isStreaming={isStreaming}
        playbackState={playbackState}
        transcript={transcript}
        interimTranscript={interimTranscript}
        lastAssistantText={lastAssistantMsg?.content || ''}
        activeVoiceName={activeVoiceName}
        getAudioLevel={getAudioLevel}
        getLipSyncFrame={getLipSyncFrame}
        characterId={activeCharacter}
        animationState={characterAnimationState}
        emotion={characterEmotion}
        onSwitchCharacter={(next) =>
          handleSwitchCharacter(next, { announce: true, fromVoice: true })
        }
        theme={resolvedTheme}
        accentColor={effectiveAccent}
        speechError={speechError}
        onStartListening={() => void startListening()}
        onStopListening={stopListening}
        onPauseSpeaking={pause}
        onResumeSpeaking={resume}
        onStopSpeaking={stop}
      />
    </div>
  );
}
