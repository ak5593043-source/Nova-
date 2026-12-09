import { useState, useEffect, useRef, useCallback } from 'react';
import { Header } from './components/Header.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { ChatMessage } from './components/ChatMessage.tsx';
import { ChatInput, type ImageAspectOption } from './components/ChatInput.tsx';
import { EmptyState } from './components/EmptyState.tsx';
import { SettingsModal, type SettingsTabId } from './components/SettingsModal.tsx';
import { JarvisSphere } from './components/JarvisSphere.tsx';
import { ChatPinModal, type ChatPinModalMode } from './components/ChatPinModal.tsx';
import { SourcesDrawer } from './components/SourcesDrawer.tsx';
import { useSpeech } from './hooks/useSpeech.ts';
import { useOnlineStatus } from './hooks/useOnlineStatus.ts';
import { useCloudSync } from './hooks/useCloudSync.ts';
import { getAuthHeaders } from './firebase.ts';
import {
  Conversation,
  Message,
  AttachedFile,
  GeneratedImage,
  VisualReferenceImage,
  UtilityFileOutput,
  UserSettings,
  SearchSource,
  ProductCardItem,
  ThemeMode,
  AccentColor,
} from './types/chat.ts';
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
import {
  saveSessionFile,
  bindSessionFilesToConversation,
  findLatestSessionFiles,
} from './utils/sessionFileStore.ts';
import {
  detectMediaUtilityRequest,
  resizePhotoAccuratelyInBrowser,
  compressPdfViaServer,
  convertImagesToPdfViaServer,
  formatBytesExact,
} from './utils/mediaUtilityEngine.ts';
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
import type { CharacterId, CharacterEmotion } from './types/character.ts';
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
  Maximize2,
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

  const [clearInputSignal, setClearInputSignal] = useState(0);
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

  const activeCharacter: CharacterId =
    settings.activeCharacter === 'jarvis-male' ? 'jarvis-male' : 'jarvis-female';

  const prevOnlineRef = useRef<boolean>(isOnline);
  useEffect(() => {
    if (prevOnlineRef.current === isOnline) return;
    prevOnlineRef.current = isOnline;
    if (isOnline) {
      setProviderNotice(null);
    }
  }, [isOnline]);

  // Connect ElevenLabs Samar (Boy) or Tara (Girl) as active Xenosh voice
  const activeCharacterVoiceURI =
    activeCharacter === 'jarvis-male'
      ? settings.maleVoiceURI || 'elevenlabs:KWuQEGxZQtpWhRutt6g6'
      : settings.femaleVoiceURI || 'elevenlabs:RDWdsTU6N02BFftbIEAp';

  // Mobile & Android Keyboard-Aware Viewport Height:
  // - Inside the native Android APK, MainActivity's parent FrameLayout physically resizes the
  //   WebView above the keyboard natively at 60fps. JS NEVER overrides `height` or fights
  //   `visualViewport.scroll`, completely eliminating bottom chat bar jumping/jitter!
  // - On mobile web browsers (Chrome/Safari preview), tracks clean `visualViewport.resize` deltas.
  const [viewportHeightPx, setViewportHeightPx] = useState<number | null>(null);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isApk = Boolean(window.NovaAndroidBridge);

    if (isApk) {
      const prevStateCb = window.__onNovaKeyboardState;
      const prevHeightCb = window.__onNovaKeyboardHeight;
      window.__onNovaKeyboardState = (open: boolean, navBottomPx: number) => {
        if (typeof navBottomPx === 'number' && navBottomPx >= 0) {
          document.documentElement.style.setProperty('--nova-nav-bar-bottom', `${Math.round(navBottomPx)}px`);
        }
        setIsKeyboardOpen(Boolean(open));
        setViewportHeightPx(null);
        prevStateCb?.(open, navBottomPx);
      };
      window.__onNovaKeyboardHeight = (imePx: number) => {
        setIsKeyboardOpen((Number(imePx) || 0) > 60);
        setViewportHeightPx(null);
        prevHeightCb?.(imePx);
      };
      return () => {
        window.__onNovaKeyboardState = prevStateCb;
        window.__onNovaKeyboardHeight = prevHeightCb;
      };
    }

    let lastWidth = window.innerWidth || 0;
    let baseUnshrunkHeight = Math.max(
      window.innerHeight || 0,
      window.visualViewport?.height || 0
    );

    const syncBrowserViewport = () => {
      const vv = window.visualViewport;
      const curWidth = window.innerWidth || 0;
      const curInnerH = window.innerHeight || 0;
      const curVvH = vv && vv.height > 120 ? vv.height : curInnerH;

      if (Math.abs(curWidth - lastWidth) > 40) {
        lastWidth = curWidth;
        baseUnshrunkHeight = Math.max(curInnerH, curVvH);
      } else if (curVvH > baseUnshrunkHeight) {
        baseUnshrunkHeight = curVvH;
      }

      if (vv && vv.height > 120) {
        const vvShrunk =
          curInnerH - vv.height > 110 || baseUnshrunkHeight - vv.height > 110;
        setIsKeyboardOpen(vvShrunk);
        setViewportHeightPx((prev) => {
          const next = vvShrunk ? Math.round(vv.height) : null;
          if (prev !== null && next !== null && Math.abs(prev - next) < 16) return prev;
          return next;
        });
        return;
      }

      setIsKeyboardOpen(false);
      setViewportHeightPx(null);
    };

    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncBrowserViewport);
    window.addEventListener('resize', syncBrowserViewport);
    syncBrowserViewport();

    return () => {
      vv?.removeEventListener('resize', syncBrowserViewport);
      window.removeEventListener('resize', syncBrowserViewport);
    };
  }, []);

  // Live Voice Mode Mic state (tracks explicit user mute so mic stays off when muted)
  const [isMicMuted, setIsMicMuted] = useState(false);
  const userMutedMicRef = useRef(false);
  const micReopenTimerRef = useRef<any>(null);
  const activeEmotionRef = useRef<CharacterEmotion>(
    (settings.emotionalTone as CharacterEmotion) || 'empathetic'
  );

  const clearMicReopenTimer = useCallback(() => {
    if (micReopenTimerRef.current) {
      clearTimeout(micReopenTimerRef.current);
      micReopenTimerRef.current = null;
    }
  }, []);

  const scheduleAutoMicListen = useCallback(
    (delayMs = 280) => {
      clearMicReopenTimer();
      micReopenTimerRef.current = setTimeout(() => {
        micReopenTimerRef.current = null;
        if (
          sphereModeOpenRef.current &&
          !userMutedMicRef.current &&
          !isStreamingRef.current
        ) {
          startListeningRef.current();
        }
      }, delayMs);
    },
    [clearMicReopenTimer]
  );

  // Living Dual-Character Neural Voice Hook (Voice Mode + Lip-Sync + Read Aloud + Offline TTS)
  const {
    isListening,
    startListening,
    stopListening,
    cancelListening,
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
    getEmotion: () => activeEmotionRef.current,
    rate: settings.voiceRate,
    pitch: settings.voicePitch,
    volume: settings.voiceVolume ?? 1.0,
    preferNeuralVoice: settings.preferNeuralVoice ?? true,
    autoVoicePrecision: settings.autoVoicePrecision !== false,
    isOnline,
    onTranscriptComplete: (text) => {
      if (text && text.trim()) {
        const spokenText = text.trim();
        lastInputModeRef.current = 'voice';
        setClearInputSignal((n) => n + 1);
        setTimeout(() => {
          handleSendTrigger(spokenText, 'voice');
        }, 10);
      }
    },
    onEmptyTranscript: () => {
      if (
        sphereModeOpenRef.current &&
        !userMutedMicRef.current &&
        !isStreamingRef.current
      ) {
        scheduleAutoMicListen(280);
      }
    },
  });

  const unlockAudioPlaybackRef = useRef<() => void>(() => {});
  unlockAudioPlaybackRef.current = unlockAudioPlayback;
  const isStreamingRef = useRef(isStreaming);
  isStreamingRef.current = isStreaming;

  useEffect(() => {
    return () => {
      if (micReopenTimerRef.current) clearTimeout(micReopenTimerRef.current);
    };
  }, []);

  const startListeningRef = useRef<() => void>(() => {});
  startListeningRef.current = startListening;

  const playVoiceGreetingAndListen = useCallback(() => {
    const activeChar: CharacterId =
      settingsRef.current.activeCharacter === 'jarvis-male' ? 'jarvis-male' : 'jarvis-female';
    const voiceUri =
      activeChar === 'jarvis-male'
        ? settingsRef.current.maleVoiceURI || 'elevenlabs:KWuQEGxZQtpWhRutt6g6'
        : settingsRef.current.femaleVoiceURI || 'elevenlabs:RDWdsTU6N02BFftbIEAp';
    const callName = settingsRef.current.addressUserAs === 'sir' ? 'Sir' : 'Jagjit';
    const greetingText =
      activeChar === 'jarvis-male'
        ? `Hi ${callName}, main Xenosh hoon. Boliye, kya help kar sakta hoon?`
        : `Hi ${callName}, main Xenosh hoon. Boliye, kya help kar sakti hoon?`;

    play(
      greetingText,
      `voice_greet_${Date.now()}`,
      () => {
        if (sphereModeOpenRef.current && !userMutedMicRef.current) {
          scheduleAutoMicListen(260);
        }
      },
      voiceUri,
      settingsRef.current.voiceTone || 'nova-studio',
      true,
      activeChar
    );
  }, [play, scheduleAutoMicListen]);

  // Live Mic toggle: tap while listening -> Mute (stays OFF); tap while muted/speaking -> interrupt & listen
  const handleToggleLiveMic = useCallback(() => {
    unlockAudioPlaybackRef.current();
    clearSpeechError();
    if (isListening) {
      userMutedMicRef.current = true;
      setIsMicMuted(true);
      clearMicReopenTimer();
      cancelListening();
    } else {
      userMutedMicRef.current = false;
      setIsMicMuted(false);
      clearMicReopenTimer();
      stop();
      void startListening();
    }
  }, [isListening, clearSpeechError, clearMicReopenTimer, cancelListening, stop, startListening]);

  // Open Full-Screen Stonic Voice Mode
  const openVoiceModeWithMic = useCallback(() => {
    unlockAudioPlaybackRef.current();
    clearSpeechError();
    clearMicReopenTimer();
    userMutedMicRef.current = false;
    setIsMicMuted(false);
    sphereModeOpenRef.current = true;
    setSphereModeOpen(true);
    if (!isListening && playbackState === 'idle') {
      playVoiceGreetingAndListen();
    }
  }, [isListening, playbackState, clearSpeechError, clearMicReopenTimer, playVoiceGreetingAndListen]);

  // Auto-open voice mode if launched via /?assistant=1 or /?voice=1
  useEffect(() => {
    if (isAssistantQueryLaunch()) {
      userMutedMicRef.current = false;
      setIsMicMuted(false);
      sphereModeOpenRef.current = true;
      setSphereModeOpen(true);
      const timer = setTimeout(() => {
        playVoiceGreetingAndListen();
      }, 240);
      return () => clearTimeout(timer);
    }
  }, [playVoiceGreetingAndListen]);

  // Persist conversations locally per active account UID (debounced during streaming to keep 60–120fps silky smooth)
  const latestConversationsRef = useRef(conversations);
  latestConversationsRef.current = conversations;
  const latestUidRef = useRef<string | null>(cloudUser?.uid ?? null);
  latestUidRef.current = cloudUser?.uid ?? null;

  useEffect(() => {
    const delayMs = isStreaming ? 900 : 120;
    const timer = window.setTimeout(() => {
      saveConversations(latestConversationsRef.current, latestUidRef.current);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [conversations, cloudUser?.uid, isStreaming]);

  useEffect(() => {
    const flushNow = () => {
      saveConversations(latestConversationsRef.current, latestUidRef.current);
    };
    window.addEventListener('pagehide', flushNow);
    window.addEventListener('beforeunload', flushNow);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      window.removeEventListener('beforeunload', flushNow);
    };
  }, []);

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

  const scrollRafRef = useRef<number>(0);
  const showScrollBottomRef = useRef(false);

  const scrollToBottom = useCallback((smooth = true) => {
    const container = chatContainerRef.current;
    if (!container) return;
    if (smooth) {
      container.scrollTo({
        top: container.scrollHeight,
        behavior: 'smooth',
      });
      return;
    }
    if (scrollRafRef.current) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = 0;
      const el = chatContainerRef.current;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    });
  }, []);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isStreaming && !showScrollBottomRef.current) {
      scrollToBottom(false);
    }
  }, [activeConversation?.messages, isStreaming, scrollToBottom]);

  const handleScroll = useCallback(() => {
    const el = chatContainerRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 100;
    const shouldShow = !atBottom;
    if (showScrollBottomRef.current !== shouldShow) {
      showScrollBottomRef.current = shouldShow;
      setShowScrollBottom(shouldShow);
    }
  }, []);

  const handleTypewriterProgress = useCallback(() => {
    if (!showScrollBottomRef.current) {
      scrollToBottom(false);
    }
  }, [scrollToBottom]);

  const handleToggleTheme = () => {
    const nextTheme: ThemeMode = resolvedTheme === 'dark' ? 'light' : 'dark';
    const nextSettings: UserSettings = { ...settingsRef.current, theme: nextTheme };
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    saveSettings(nextSettings, activeAccountUidRef.current ?? cloudUser?.uid ?? null);
    void syncSettingsToCloud(nextSettings);
  };

  const handleToggleThinkingMode = () => {
    const nextReasoning = settingsRef.current.reasoningMode === 'thinking' ? 'balanced' : 'thinking';
    const nextSettings: UserSettings = { ...settingsRef.current, reasoningMode: nextReasoning };
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    saveSettings(nextSettings, activeAccountUidRef.current ?? cloudUser?.uid ?? null);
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
    setClearInputSignal((n) => n + 1);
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
    setClearInputSignal((n) => n + 1);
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

  // Universal File Upload & Parsing (reliable PDF + full-resolution photo preservation)
  const handleAddFiles = async (fileList: FileList) => {
    setIsUploadingFile(true);
    setUploadError(null);
    const filesArray = Array.from(fileList);

    const readFileAsDataUrl = (file: File): Promise<string> =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve((reader.result as string) || '');
        reader.onerror = () => reject(new Error(`Could not read "${file.name}"`));
        reader.readAsDataURL(file);
      });

    try {
      await Promise.all(
        filesArray.map(async (file) => {
          if (file.size > 30 * 1024 * 1024) {
            setUploadError(`File "${file.name}" exceeds maximum allowed limit (30MB).`);
            return;
          }

          try {
            const fileId = `file_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

            if (isImageFile(file)) {
              const [rawOriginalDataUrl, optimized] = await Promise.all([
                readFileAsDataUrl(file).catch(() => ''),
                optimizeImageFile(file),
              ]);

              // Keep full-resolution original in RAM for exact photo resizing & photo-to-PDF conversion
              saveSessionFile({
                id: fileId,
                conversationId: activeId,
                name: file.name || optimized.name,
                mimeType: file.type || optimized.type || 'image/jpeg',
                size: file.size || optimized.size,
                dataUrl: rawOriginalDataUrl || optimized.base64Data,
                isImage: true,
                isPdf: false,
                uploadedAt: Date.now(),
              });

              const newImage: AttachedFile = {
                id: fileId,
                name: optimized.name,
                type: optimized.type,
                size: file.size || optimized.size,
                category: 'image',
                isImage: true,
                base64Data: optimized.base64Data,
                text: `[Attached Image: ${optimized.name} (${formatBytesExact(file.size || optimized.size)}, ${optimized.width || '?'}x${optimized.height || '?'}px)]`,
                metadata: { width: optimized.width, height: optimized.height },
              };
              setAttachedFiles((prev) => [...prev, newImage]);
              return;
            }

            const base64 = await readFileAsDataUrl(file);
            const rawB64Payload = base64.includes(',') ? base64.split(',')[1] : base64;
            const looksLikePdf =
              file.type === 'application/pdf' ||
              file.name.toLowerCase().endsWith('.pdf') ||
              rawB64Payload.startsWith('JVBERi0'); // "%PDF-" magic bytes

            if (looksLikePdf) {
              saveSessionFile({
                id: fileId,
                conversationId: activeId,
                name: file.name.toLowerCase().endsWith('.pdf') ? file.name : `${file.name}.pdf`,
                mimeType: 'application/pdf',
                size: file.size,
                dataUrl: base64,
                isImage: false,
                isPdf: true,
                uploadedAt: Date.now(),
              });
            }

            if (!isOnline) {
              if (looksLikePdf) {
                setAttachedFiles((prev) => [
                  ...prev,
                  {
                    id: fileId,
                    name: file.name,
                    type: 'application/pdf',
                    size: file.size,
                    category: 'document',
                    isImage: false,
                    text: `[PDF attached offline: ${file.name} (${formatBytesExact(file.size)}). Connect to the internet to extract text or compress to target KB.]`,
                  },
                ]);
                return;
              }
              setUploadError(`Offline: connect to the internet to parse "${file.name}".`);
              return;
            }

            const controller = new AbortController();
            const timeout = window.setTimeout(() => controller.abort(), 28000);
            let parsed: any = null;
            let parseErrMsg: string | null = null;
            try {
              const res = await fetch(apiUrl('/api/extract-file'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: controller.signal,
                body: JSON.stringify({
                  filename: file.name || (looksLikePdf ? 'document.pdf' : 'uploaded_file'),
                  mimetype: looksLikePdf ? 'application/pdf' : file.type,
                  base64,
                }),
              });

              if (res.ok) {
                const data = await res.json();
                parsed = data?.file || null;
              } else {
                const errData = await res.json().catch(() => ({}));
                parseErrMsg = errData.error || `Server failed to parse ${file.name}`;
              }
            } catch (fetchErr: any) {
              parseErrMsg =
                fetchErr?.name === 'AbortError'
                  ? 'Parsing timed out'
                  : fetchErr?.message || 'Upload error';
            } finally {
              window.clearTimeout(timeout);
            }

            if (parsed) {
              const newAttached: AttachedFile = {
                id: fileId,
                name: parsed.name || file.name,
                type: parsed.type || (looksLikePdf ? 'application/pdf' : file.type),
                size: parsed.size || file.size,
                text: parsed.text,
                category: parsed.category || (looksLikePdf ? 'document' : 'other'),
                isImage: Boolean(parsed.isImage),
                base64Data: parsed.base64Data,
                metadata: parsed.metadata,
              };
              setAttachedFiles((prev) => [...prev, newAttached]);
            } else if (looksLikePdf) {
              // Never fail PDF upload even if text extraction timed out — keep PDF attached for compression & Q&A
              const fallbackPdf: AttachedFile = {
                id: fileId,
                name: file.name.toLowerCase().endsWith('.pdf') ? file.name : `${file.name}.pdf`,
                type: 'application/pdf',
                size: file.size,
                category: 'document',
                isImage: false,
                text: `[PDF File Uploaded: ${file.name} (${formatBytesExact(file.size)}). Ready for target-KB PDF compression or follow-up questions.]`,
              };
              setAttachedFiles((prev) => [...prev, fallbackPdf]);
            } else {
              throw new Error(parseErrMsg || `Failed to process "${file.name}"`);
            }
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
            ? 'Xenosh learned your preference: replies will now auto-match your language.'
            : `Xenosh learned your preference: replies will now be in ${learnedLang.label}.`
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
            ? 'Got it — Xenosh will now address you as Sir.'
            : 'Got it — Xenosh will now address you as Jagjit.'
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

    // Bind newly attached file IDs to this conversation in RAM sessionFileStore
    const currentAttachedIds = (userMessage.attachedFiles || []).map((f) => f.id).filter(Boolean);
    if (currentAttachedIds.length > 0) {
      bindSessionFilesToConversation(currentAttachedIds, targetConvId);
    }

    // Check deterministic high-accuracy File Utility tasks:
    // 1. Photo resizing / exact target-KB image compression (passport, signature, PAN, UPSC, custom KB/px)
    // 2. Uploaded PDF compression to exact target KB
    // 3. Photo(s) to target-KB PDF conversion
    const latestPdfs = findLatestSessionFiles({
      attachedIds: currentAttachedIds,
      conversationId: targetConvId,
      kind: 'pdf',
      maxCount: 1,
    });
    const latestImages = findLatestSessionFiles({
      attachedIds: currentAttachedIds,
      conversationId: targetConvId,
      kind: 'image',
      maxCount: 12,
    });
    const utilityReq = detectMediaUtilityRequest(userMessage.content || '', {
      hasPdf: latestPdfs.length > 0,
      hasImage: latestImages.length > 0,
    });

    if (utilityReq) {
      const processingLabel =
        utilityReq.kind === 'photo-resize'
          ? 'Resizing photo with exact accuracy...'
          : utilityReq.kind === 'pdf-compress'
          ? 'Compressing PDF to target KB...'
          : 'Converting photo(s) into target-KB PDF...';

      const utilityInitialMsg: Message = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        timestamp: Date.now(),
        isStreaming: true,
        streamingPhase: processingLabel,
        streamingPhaseKind: 'generating',
      };

      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== targetConvId) return c;
          const shouldSetProvisionalTitle =
            !c.customTitle && (c.messages.length === 0 || isGenericConversationTitle(c.title));
          return {
            ...c,
            title: shouldSetProvisionalTitle ? generateTitleFromMessage(userMessage.content) : c.title,
            updatedAt: Date.now(),
            messages: [...historyMessages, userMessage, utilityInitialMsg],
          };
        })
      );

      try {
        let outputFile: UtilityFileOutput;
        let summaryText = '';

        if (utilityReq.kind === 'photo-resize') {
          const targetPhoto = latestImages[0];
          outputFile = await resizePhotoAccuratelyInBrowser(
            targetPhoto.dataUrl,
            targetPhoto.name,
            targetPhoto.size,
            utilityReq
          );
          const dimText =
            outputFile.width && outputFile.height ? ` (${outputFile.width}×${outputFile.height} px)` : '';
          summaryText = `Photo ready hai! **${outputFile.filename}**${dimText} ko **${formatBytesExact(
            outputFile.originalSizeBytes || targetPhoto.size
          )}** se **${formatBytesExact(outputFile.finalSizeBytes)}** me accurately resize kar diya hai.${
            outputFile.targetSizeKb
              ? outputFile.targetMet
                ? ` Target **${outputFile.targetSizeKb} KB** verified hai.`
                : ` Best possible size achieve kiya gaya hai.`
              : ''
          }`;
        } else if (utilityReq.kind === 'pdf-compress') {
          const targetPdf = latestPdfs[0];
          outputFile = await compressPdfViaServer(
            targetPdf.dataUrl,
            targetPdf.name,
            utilityReq.targetKb,
            utilityReq.minKb
          );
          summaryText = `PDF ready hai! **${outputFile.filename}** ko **${formatBytesExact(
            outputFile.originalSizeBytes || targetPdf.size
          )}** se **${formatBytesExact(outputFile.finalSizeBytes)}** me compress kar diya hai${
            outputFile.targetSizeKb ? ` (target: ${outputFile.targetSizeKb} KB)` : ''
          }.${
            outputFile.targetSizeKb && !outputFile.targetMet
              ? ' Minimum possible lossless/raster size achieve kar diya gaya hai.'
              : ''
          }`;
        } else {
          // images-to-pdf
          const selectedImgs = latestImages.slice(0, 12);
          outputFile = await convertImagesToPdfViaServer(
            selectedImgs.map((img) => ({
              name: img.name,
              mimeType: img.mimeType,
              dataUrl: img.dataUrl,
            })),
            utilityReq.targetKb,
            utilityReq.minKb
          );
          summaryText = `PDF ban gaya hai! ${selectedImgs.length} photo${
            selectedImgs.length > 1 ? 's' : ''
          } se **${outputFile.filename}** (**${formatBytesExact(outputFile.finalSizeBytes)}**) ready hai${
            outputFile.targetSizeKb ? ` (target: ${outputFile.targetSizeKb} KB)` : ''
          }.`;
        }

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
                          content: summaryText,
                          isStreaming: false,
                          streamingPhase: undefined,
                          streamingPhaseKind: undefined,
                          utilityFiles: [outputFile],
                        }
                      : m
                  ),
                }
              : c
          )
        );

        const shouldSpeakUtility =
          settingsRef.current.autoSpeak ||
          sphereModeOpenRef.current ||
          lastInputModeRef.current === 'voice';
        if (shouldSpeakUtility) {
          play(
            summaryText,
            assistantMsgId,
            () => {
              if (sphereModeOpenRef.current && !userMutedMicRef.current) {
                scheduleAutoMicListen(280);
              }
            },
            undefined,
            undefined,
            true
          );
        }
      } catch (utilErr: any) {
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
                          error: utilErr?.message || 'Could not process the file accurately. Please try again.',
                          isStreaming: false,
                          streamingPhase: undefined,
                          streamingPhaseKind: undefined,
                        }
                      : m
                  ),
                }
              : c
          )
        );
      } finally {
        setIsStreaming(false);
        abortControllerRef.current = null;
      }
      return;
    }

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

      const isLiveVoiceChannel = () => sphereModeOpenRef.current;

      const scheduleMicReopen = () => {
        if (isLiveVoiceChannel() && !userMutedMicRef.current) {
          scheduleAutoMicListen(280);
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

      if (!isOnline) {
        throw new Error('No internet connection. Please connect to the internet to chat with Xenosh.');
      }

      const backendConfigError = getBundledBackendConfigError();
      if (backendConfigError) {
        throw new Error(backendConfigError);
      }

      // Collect active non-image uploaded documents from this conversation so follow-up Q&A (in Text Chat & Speak Mode) answers strictly from the uploaded document
      const documentContext: Array<{ name: string; category?: string; text: string }> = [];
      const seenDocKeys = new Set<string>();
      const allTurnMessages = [...historyMessages, userMessage];
      for (let i = allTurnMessages.length - 1; i >= 0 && documentContext.length < 3; i--) {
        const files = allTurnMessages[i].attachedFiles || [];
        for (let j = files.length - 1; j >= 0 && documentContext.length < 3; j--) {
          const f = files[j];
          if (f.isImage) continue;
          const docText = (f.text || '').trim();
          if (!docText) continue;
          const key = `${f.name}:${f.size}`;
          if (seenDocKeys.has(key)) continue;
          seenDocKeys.add(key);
          documentContext.unshift({
            name: f.name,
            category: f.category || 'document',
            text: docText.slice(0, 16000),
          });
        }
      }

      const liveVoiceActive = isLiveVoiceChannel() || lastInputModeRef.current === 'voice';
      const needsRealtimeSearchInVoice =
        /\b(today|aaj|latest|news|weather|mausam|price|rate|cost|score|live|stock|bitcoin|ipl|match|current|search|google|online|web|internet|result|exam|cutoff|date|kaun|kon|kab|kitna|batao|2025|2026|2027|pm|cm|president|ceo)\b/i.test(
          userMessage.content
        );
      const resolvedCharacterId: CharacterId =
        activeSendSettings.activeCharacter === 'jarvis-male' ? 'jarvis-male' : 'jarvis-female';

      const response = await fetch(apiUrl('/api/chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        signal: controller.signal,
        body: JSON.stringify({
          messages: formattedMessages,
          documentContext,
          model: activeSendSettings.model,
          routingMode: activeSendSettings.routingMode || 'auto',
          // Respect all 5 NOVA 2.1 Pro modes (fast, balanced, thinking, emotional, pro);
          // in Voice Mode only default balanced -> fast so emotional/thinking/pro remain genuinely active
          reasoningMode:
            liveVoiceActive && (!activeSendSettings.reasoningMode || activeSendSettings.reasoningMode === 'balanced')
              ? 'fast'
              : activeSendSettings.reasoningMode || 'balanced',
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
          characterId: resolvedCharacterId,
          emotionalMode:
            activeSendSettings.reasoningMode === 'emotional' || Boolean(activeSendSettings.emotionalMode),
          emotionalTone: activeSendSettings.emotionalTone || 'empathetic',
          addressUserAs: latestSettings.addressUserAs || 'name',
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
            'Xenosh backend closed the connection without sending a reply. Please verify your internet connection and backend deployment.'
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
                          error: err.message || 'Failed to communicate with Xenosh AI engine.',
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
    const textToSend = (customText ?? '').trim();
    if (!textToSend && attachedFiles.length === 0) return;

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
    saveSettings(newSettings, activeAccountUidRef.current ?? cloudUser?.uid ?? null);
    void syncSettingsToCloud(newSettings);
  };

  const isAudioActive =
    playbackState === 'playing' || playbackState === 'paused' || playbackState === 'loading';

  const lastAssistantMsg = activeConversation?.messages
    .slice()
    .reverse()
    .find((m) => m.role === 'assistant');

  const characterEmotion: CharacterEmotion =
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
  activeEmotionRef.current = characterEmotion;

  const pinTargetChat = pinModalState.targetChatId
    ? conversations.find((c) => c.id === pinModalState.targetChatId)
    : null;

  // Stable refs + memoized callbacks so React.memo(ChatInput/Header/Sidebar) NEVER re-renders during streaming tokens
  const handleSendTriggerRef = useRef(handleSendTrigger);
  handleSendTriggerRef.current = handleSendTrigger;
  const isListeningRef = useRef(isListening);
  isListeningRef.current = isListening;
  const startListeningRefCb = useRef(startListening);
  startListeningRefCb.current = startListening;
  const stopListeningRefCb = useRef(stopListening);
  stopListeningRefCb.current = stopListening;

  const handleComposerSend = useCallback((text: string) => {
    handleSendTriggerRef.current(text, 'text');
  }, []);
  const handleClearUploadError = useCallback(() => setUploadError(null), []);
  const handleToggleWebSearch = useCallback(() => setIsWebSearchActive((prev) => !prev), []);
  const handleToggleListening = useCallback(() => {
    if (isListeningRef.current) stopListeningRefCb.current();
    else void startListeningRefCb.current();
  }, []);
  const handleOpenSidebar = useCallback(() => setSidebarOpen(true), []);
  const handleCloseSidebar = useCallback(() => setSidebarOpen(false), []);
  const handleChangeReasoningMode = useCallback(
    (mode: UserSettings['reasoningMode']) => {
      const updated: UserSettings = {
        ...settingsRef.current,
        reasoningMode: mode,
        emotionalMode: mode === 'emotional',
      };
      settingsRef.current = updated;
      setSettings(updated);
      saveSettings(updated, activeAccountUidRef.current);
      void syncSettingsToCloud(updated);
    },
    [syncSettingsToCloud]
  );

  return (
    <div
      style={isKeyboardOpen && viewportHeightPx ? { height: `${viewportHeightPx}px` } : undefined}
      className="fixed inset-0 flex h-full w-full bg-[#FAFAF9] dark:bg-[#030912] text-[#18181B] dark:text-[#F4F4F5] overflow-hidden select-text transition-colors"
    >
      {/* ChatGPT-Style Three-Line Slide-Out Menu Drawer */}
      <Sidebar
        isOpen={sidebarOpen}
        onClose={handleCloseSidebar}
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
        isOnline={isOnline}
      />

      {/* Main Chat Workspace */}
      <div className="flex flex-1 flex-col h-full min-w-0 bg-[#FAFAF9] dark:bg-[#030912] relative transition-colors">
        {/* Surface-bonded velvety moving atmospheric fog anchored behind the bottom chat bar */}
        <div
          aria-hidden="true"
          className={`nova-chat-bottom-fog ${
            isStreaming ? 'nova-chat-bottom-fog-working' : ''
          } pointer-events-none absolute inset-x-0 bottom-0 z-0 h-36 sm:h-44`}
        />

        {/* Top Floating Header: Menu · NOVA 2.1 Pro (5-Mode Dropdown) · New Chat */}
        <Header
          onNewChat={handleNewChat}
          onOpenSidebar={handleOpenSidebar}
          reasoningMode={settings.reasoningMode || 'balanced'}
          onChangeReasoningMode={handleChangeReasoningMode}
          activeCharacter={activeCharacter}
          chatTitle={activeConversation?.title}
        />

        {/* Messages Scroll Container — runs full-height BEHIND and BENEATH the floating frosted-glass ChatInput */}
        <div
          ref={chatContainerRef}
          onScroll={handleScroll}
          className={`nova-scroll-smooth relative z-10 flex-1 min-h-0 overflow-x-hidden overflow-y-auto flex flex-col pt-[calc(max(env(safe-area-inset-top,0px),var(--nova-status-bar-top,0px))+62px)] ${
            isKeyboardOpen
              ? 'pb-[76px]'
              : 'pb-[calc(max(env(safe-area-inset-bottom,0px),var(--nova-nav-bar-bottom,0px))+88px)]'
          }`}
        >
          {/* Subtle Offline Network Notice */}
          {!isOnline && (
            <div className="mx-auto mb-2 flex items-center justify-center gap-2 text-[11px] font-medium text-amber-700 dark:text-amber-300/90 px-3">
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
              <span>You are offline — connect to the internet to chat with Xenosh</span>
            </div>
          )}

          {/* Optional Subtle Provider / Companion Notice */}
          {providerNotice && (
            <div className="nova-glass-popover mx-auto mb-2 flex items-center gap-2 rounded-full px-3.5 py-1 text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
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

          {/* Voice Error Banner */}
          {speechError && (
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

          {/* Compact Background Voice Playback Bar (tap to return to Speak Mode) */}
          {isAudioActive && !sphereModeOpen && (
            <div className="nova-glass-popover mx-4 sm:mx-auto mb-2 flex w-full max-w-2xl items-center justify-between gap-2 rounded-2xl px-4 py-2">
              <button
                type="button"
                onClick={() => {
                  sphereModeOpenRef.current = true;
                  setSphereModeOpen(true);
                }}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
              >
                <div className="nova-accent-soft flex h-8 w-8 shrink-0 items-center justify-center rounded-full border">
                  <Volume2 className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{activeVoiceName}</div>
                  <div className="text-[11px] text-[#71717A] dark:text-[#9CA3AF]">
                    {playbackState === 'loading'
                      ? 'Preparing speech...'
                      : playbackState === 'playing'
                      ? 'Speaking in background · Tap to open'
                      : 'Paused · Tap to open'}
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    sphereModeOpenRef.current = true;
                    setSphereModeOpen(true);
                  }}
                  aria-label="Open Speak Mode"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.08] text-[#52525B] dark:text-[#D4D4D8] cursor-pointer"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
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
              <div className="nova-settings-card flex w-full max-w-sm flex-col items-center rounded-3xl p-6">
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
            </div>
          ) : !activeConversation || activeConversation.messages.length === 0 ? (
            <EmptyState
              userFirstName={cloudUser?.displayName?.trim().split(/\s+/)[0] || null}
            />
          ) : (
            <div className="flex flex-col py-2">
              {activeConversation.messages.map((message, idx) => (
                <ChatMessage
                  key={message.id || `msg-${idx}`}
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
              <div ref={messagesEndRef} className="h-2" />
            </div>
          )}
        </div>

        {/* Scroll To Bottom Button */}
        {showScrollBottom && (
          <button
            onClick={() => scrollToBottom(true)}
            aria-label="Scroll to bottom"
            className={`nova-liquid-glass-btn nova-pop-in nova-press absolute ${
              isKeyboardOpen ? 'bottom-24' : 'bottom-36'
            } right-5 z-20 flex h-10 w-10 items-center justify-center rounded-full text-[#18181B] dark:text-white hover:scale-105 cursor-pointer`}
          >
            <ArrowDown className="h-4 w-4" />
          </button>
        )}

        {/* Glowing Liquid-Glass Bottom Composer */}
        <ChatInput
          onSend={handleComposerSend}
          onStop={handleStop}
          clearSignal={clearInputSignal}
          isStreaming={isStreaming}
          attachedFiles={attachedFiles}
          onAddFiles={handleAddFiles}
          onRemoveFile={handleRemoveFile}
          isUploadingFile={isUploadingFile}
          uploadError={uploadError}
          onClearUploadError={handleClearUploadError}
          isWebSearchActive={isWebSearchActive}
          onToggleWebSearch={handleToggleWebSearch}
          isListening={isListening}
          interimTranscript={interimTranscript}
          onToggleListening={handleToggleListening}
          onOpenVoiceMode={openVoiceModeWithMic}
          imageGenActive={imageGenActive}
          imageAspectRatio={imageAspectRatio}
          onToggleImageGen={setImageGenActive}
          onChangeImageAspectRatio={setImageAspectRatio}
          reasoningMode={settings.reasoningMode || 'balanced'}
          isKeyboardOpen={isKeyboardOpen}
          onToggleThinkingMode={handleToggleThinkingMode}
          suppressAutoFocus={settingsOpen || sidebarOpen || sphereModeOpen || pinModalState.open}
          focusTrigger={activeId ?? 'new-chat'}
        />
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
          clearMicReopenTimer();
          userMutedMicRef.current = false;
          setIsMicMuted(false);
          sphereModeOpenRef.current = false;
          setSphereModeOpen(false);
          cancelListening();
          stop();
          clearSpeechError();
        }}
        onMinimize={() => {
          clearMicReopenTimer();
          cancelListening();
          sphereModeOpenRef.current = false;
          setSphereModeOpen(false);
          // Intentionally keep audio playing smoothly in the background!
        }}
        isListening={isListening}
        isMicMuted={isMicMuted}
        isStreaming={isStreaming}
        playbackState={playbackState}
        transcript={transcript}
        interimTranscript={interimTranscript}
        lastAssistantText={lastAssistantMsg?.content || ''}
        activeVoiceName={activeVoiceName}
        getAudioLevel={getAudioLevel}
        getLipSyncFrame={getLipSyncFrame}
        characterId={activeCharacter}
        onSwitchCharacter={(nextChar) => {
          stop();
          const nextUri =
            nextChar === 'jarvis-male'
              ? settingsRef.current.maleVoiceURI || 'elevenlabs:KWuQEGxZQtpWhRutt6g6'
              : settingsRef.current.femaleVoiceURI || 'elevenlabs:RDWdsTU6N02BFftbIEAp';
          const updated: UserSettings = {
            ...settingsRef.current,
            activeCharacter: nextChar,
            voiceURI: nextUri,
            selectedVoiceId: nextUri,
            ...(nextChar === 'jarvis-male'
              ? { maleVoiceURI: nextUri }
              : { femaleVoiceURI: nextUri }),
          };
          settingsRef.current = updated;
          setSettings(updated);
          saveSettings(updated, activeAccountUidRef.current);
          void syncSettingsToCloud(updated);
          const switchedLabel =
            nextUri === 'gemini:Charon'
              ? 'Arjun'
              : nextUri === 'gemini:Fenrir'
              ? 'Kabir'
              : nextUri === 'gemini:Kore'
              ? 'Ananya'
              : nextChar === 'jarvis-male'
              ? 'Samar'
              : 'Tara';
          const confirmText =
            nextChar === 'jarvis-male'
              ? `Haan, ab ${switchedLabel} ki awaaz active hai. Boliye!`
              : `Haan, ab ${switchedLabel} ki awaaz active hai. Boliye!`;
          play(
            confirmText,
            `voice_switch_${Date.now()}`,
            () => {
              if (sphereModeOpenRef.current && !userMutedMicRef.current) {
                scheduleAutoMicListen(260);
              }
            },
            nextUri,
            updated.voiceTone || 'nova-studio',
            true,
            nextChar
          );
        }}
        emotion={characterEmotion}
        theme={resolvedTheme}
        accentColor={effectiveAccent}
        speechError={speechError}
        onToggleMic={handleToggleLiveMic}
        onPauseSpeaking={pause}
        onResumeSpeaking={resume}
        onStopSpeaking={stop}
      />
    </div>
  );
}
