import { useState, useEffect, useRef, useCallback } from 'react';
import { Header } from './components/Header.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { ChatMessage } from './components/ChatMessage.tsx';
import { ChatInput, type ImageAspectOption } from './components/ChatInput.tsx';
import { EmptyState } from './components/EmptyState.tsx';
import { SettingsModal, type SettingsTabId } from './components/SettingsModal.tsx';
import { JarvisSphere } from './components/JarvisSphere.tsx';
import { AssistOverlay, type AssistStepItem } from './components/AssistOverlay.tsx';
import { AgentControlBar, type AgentLiveState } from './components/AgentControlBar.tsx';
import { ChatPinModal, type ChatPinModalMode } from './components/ChatPinModal.tsx';
import { SourcesDrawer } from './components/SourcesDrawer.tsx';
import { ProjectsModal } from './components/ProjectsModal.tsx';
import { useSpeech } from './hooks/useSpeech.ts';
import { useOnlineStatus } from './hooks/useOnlineStatus.ts';
import { useCloudSync } from './hooks/useCloudSync.ts';
import { getAuthHeaders } from './firebase.ts';
import {
  DEFAULT_BOY_VOICE_URI,
  DEFAULT_GIRL_VOICE_URI,
  getNextStudioVoiceURI,
  getStudioVoiceShortName,
} from './utils/studioVoices.ts';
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
import type { ProjectItem } from './types/project.ts';
import {
  loadUserProjects,
  saveUserProjects,
  buildProjectContextForChat,
  computeProjectHealth,
} from './utils/projectIntelligence.ts';
import { extractFollowUpsPayload } from './utils/followUpParser.ts';
import { findSafeStreamingScanEnd, splitTextForSpeech } from './utils/speechChunker.ts';
import {
  parsePhoneCommand,
  isMultiStepDeviceAgentCommand,
  executePhoneCommand,
  formatTimeFriendly,
} from './utils/phoneControl.ts';
import {
  addReminder,
  clearAllReminders,
  getUpcomingReminders,
  checkAndMarkDueReminders,
} from './utils/reminderEngine.ts';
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
  clearSessionFiles,
  bindSessionFilesToConversation,
  findLatestSessionFiles,
} from './utils/sessionFileStore.ts';
import {
  markConversationDeleted,
  markConversationsDeleted,
  markMemoryDeleted,
  markAllMemoriesCleared,
  getDeletedConversationIds,
  isMemoryDeleted,
  markCustomInstructionsSavedLocally,
  getCustomInstructionsMutationState,
} from './utils/deletionTombstones.ts';
import {
  detectMediaUtilityRequest,
  resizePhotoAccuratelyInBrowser,
  convertImageToSpecialFormatInBrowser,
  compressPdfViaServer,
  convertImagesToPdfViaServer,
  convertPdfToImagesViaServer,
  convertPdfToFormatViaServer,
  convertDocumentToFormat,
  formatBytesExact,
} from './utils/mediaUtilityEngine.ts';
import { resolveAccentColor } from './utils/accentThemes.ts';
import { startMixedAccentCycle } from './utils/mixedAccentCycler.ts';
import {
  attachInstaMessageScrollEngine,
  type InstaScrollController,
} from './utils/instaMessageGradient.ts';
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
  MessageCircleDashed,
} from 'lucide-react';

function isAssistantQueryLaunch(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('assistant') === '1' || params.get('voice') === '1';
}

export default function App() {
  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [isTemporaryChat, setIsTemporaryChat] = useState<boolean>(false);
  const [tempConversation, setTempConversation] = useState<Conversation | null>(null);
  const [settings, setSettings] = useState<UserSettings>(() => loadSettings());
  const [previewAppearance, setPreviewAppearance] = useState<{
    theme: ThemeMode;
    accentColor: AccentColor;
  } | null>(null);

  const [clearInputSignal, setClearInputSignal] = useState(0);
  const [externalComposerDraft, setExternalComposerDraft] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isWebSearchActive, setIsWebSearchActive] = useState<boolean>(settings.webSearchDefault);
  const [isStreaming, setIsStreaming] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTabId>('general');
  const [activeSources, setActiveSources] = useState<SearchSource[] | null>(null);

  const [sphereModeOpen, setSphereModeOpen] = useState<boolean>(false);
  const sphereModeOpenRef = useRef(sphereModeOpen);
  sphereModeOpenRef.current = sphereModeOpen;
  const [assistOverlayOpen, setAssistOverlayOpen] = useState<boolean>(() => isAssistantQueryLaunch());
  const assistOverlayOpenRef = useRef(assistOverlayOpen);
  assistOverlayOpenRef.current = assistOverlayOpen;
  const [assistReplyText, setAssistReplyText] = useState<string>('');
  const [assistSteps, setAssistSteps] = useState<AssistStepItem[]>([]);
  const [assistScreenBusy, setAssistScreenBusy] = useState<boolean>(false);
  const [agentLiveState, setAgentLiveState] = useState<AgentLiveState>({ status: 'idle' });
  const [showAccessibilityConsent, setShowAccessibilityConsent] = useState<boolean>(false);
  const [pendingAgentGoal, setPendingAgentGoal] = useState<string | null>(null);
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

  const [projectsOpen, setProjectsOpen] = useState(false);
  const [projects, setProjects] = useState<ProjectItem[]>(() => loadUserProjects(null));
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

  // Sync Tri-Mode Theme (Light / Dark AMOLED / System), 26-Color Accent & Reduced Motion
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

  // Smooth automatic color cycling whenever a Mixed color palette is active
  useEffect(() => {
    return startMixedAccentCycle(
      effectiveAccent,
      resolvedTheme === 'dark',
      Boolean(settings.reducedMotion)
    );
  }, [effectiveAccent, resolvedTheme, settings.reducedMotion]);

  // Sync active Appearance accent hex palette to native Android floating overlay
  useEffect(() => {
    try {
      const bridge = (window as any)?.NovaAndroidBridge;
      if (typeof bridge?.setAccentColors === 'function') {
        const cs = getComputedStyle(document.documentElement);
        const c1 = cs.getPropertyValue('--nova-accent').trim() || '#38BDF8';
        const c2 = cs.getPropertyValue('--nova-accent-secondary').trim() || '#8B5CF6';
        const c3 = cs.getPropertyValue('--nova-accent-tertiary').trim() || '#06B6D4';
        bridge.setAccentColors(c1, c2, c3);
      }
    } catch {}
  }, [effectiveAccent, resolvedTheme]);

  // Lightweight scroll-reactive slow color shift strictly for visible user bubbles
  const instaScrollRef = useRef<InstaScrollController | null>(null);
  useEffect(() => {
    const container = chatContainerRef.current;
    if (!container) return;
    const ctrl = attachInstaMessageScrollEngine(
      container,
      Boolean(settings.reducedMotion)
    );
    instaScrollRef.current = ctrl;
    return () => {
      ctrl.destroy();
      if (instaScrollRef.current === ctrl) {
        instaScrollRef.current = null;
      }
    };
  }, [settings.reducedMotion]);

  // Multi-Device Cloud Sync + Strict Per-Account Workspace Isolation
  const activeAccountUidRef = useRef<string | null>(null);
  const settingsRef = useRef<UserSettings>(settings);
  settingsRef.current = settings;

  const handleReceiveCloudConversations = useCallback((merged: Conversation[]) => {
    const uid = activeAccountUidRef.current;
    const deletedIds = getDeletedConversationIds(uid);
    setConversations(
      merged.filter(
        (c) => Array.isArray(c.messages) && c.messages.length > 0 && !deletedIds.has(c.id)
      )
    );
  }, []);

  const handleReceiveCloudSettings = useCallback((partial: Partial<UserSettings>) => {
    const uid = activeAccountUidRef.current;
    setSettings((prev) => {
      const ciState = getCustomInstructionsMutationState(uid);
      const userRecentlyClearedCi =
        ciState.clearedAt > 0 &&
        Date.now() - ciState.clearedAt < 60_000 &&
        prev.customInstructions.trim().length === 0;
      const userRecentlyEditedCi =
        ciState.updatedAt > ciState.clearedAt &&
        Date.now() - ciState.updatedAt < 30_000 &&
        prev.customInstructions.trim().length > 0;

      const safeCustomInstructions =
        typeof partial.customInstructions === 'string'
          ? userRecentlyClearedCi
            ? prev.customInstructions
            : userRecentlyEditedCi && partial.customInstructions.trim().length === 0
              ? prev.customInstructions
              : partial.customInstructions
          : prev.customInstructions;

      const safeSmartMemories = Array.isArray(partial.smartMemories)
        ? partial.smartMemories.filter((m) => !isMemoryDeleted(m.id, uid, m.updatedAt))
        : prev.smartMemories;

      // Always keep legacy memories[] strictly synced with smartMemories (never resurrect deleted items)
      const safeLegacyMemories = Array.isArray(partial.smartMemories)
        ? safeSmartMemories.map((m) => m.content).slice(0, 200)
        : Array.isArray(partial.memories) && (!Array.isArray(prev.smartMemories) || prev.smartMemories.length === 0)
        ? partial.memories
        : prev.memories;

      const next: UserSettings = {
        ...prev,
        ...partial,
        // Keep session reasoningMode (starts in Balanced on every app open) immune to cloud override
        reasoningMode: prev.reasoningMode,
        emotionalMode: prev.emotionalMode,
        customInstructions: safeCustomInstructions,
        smartMemories: safeSmartMemories,
        memories: safeLegacyMemories,
        accentColor: resolveAccentColor(partial.accentColor ?? prev.accentColor),
      };
      settingsRef.current = next;
      saveSettings(next, uid);
      return next;
    });
  }, []);

  const handleReceiveCloudProjects = useCallback((merged: ProjectItem[]) => {
    setProjects(merged);
    saveUserProjects(activeAccountUidRef.current, merged);
  }, []);

  const handleAccountChange = useCallback((nextUid: string | null) => {
    activeAccountUidRef.current = nextUid;
    // Immediately wipe previous account's in-memory uploaded files & chat lock unlocks
    clearSessionFiles();
    // Load strictly this account's private local cache & reset open chat/PIN unlock state
    const scopedConvs = loadConversations(nextUid);
    const scopedSettings = loadSettings(nextUid);
    const scopedProjects = loadUserProjects(nextUid);
    settingsRef.current = scopedSettings;
    setConversations(scopedConvs);
    setSettings(scopedSettings);
    setProjects(scopedProjects);
    setAttachedFiles([]);
    setActiveId(null);
    setIsTemporaryChat(false);
    setTempConversation(null);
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
    deleteAllCloudMemories,
    upsertCloudProject,
    deleteCloudProject,
  } = useCloudSync({
    isOnline,
    conversations,
    settings,
    projects,
    onReceiveCloudConversations: handleReceiveCloudConversations,
    onReceiveCloudSettings: handleReceiveCloudSettings,
    onReceiveCloudProjects: handleReceiveCloudProjects,
    onAccountChange: handleAccountChange,
  });

  const handleSaveProject = useCallback(
    (nextProject: ProjectItem) => {
      setProjects((prev) => {
        const exists = prev.some((p) => p.id === nextProject.id);
        const updated = exists
          ? prev.map((p) => (p.id === nextProject.id ? nextProject : p))
          : [nextProject, ...prev];
        const sorted = [...updated].sort((a, b) => b.updatedAt - a.updatedAt);
        saveUserProjects(activeAccountUidRef.current, sorted);
        return sorted;
      });
      void upsertCloudProject(nextProject);
    },
    [upsertCloudProject]
  );

  const handleDeleteProject = useCallback(
    (projectId: string) => {
      setProjects((prev) => {
        const updated = prev.filter((p) => p.id !== projectId);
        saveUserProjects(activeAccountUidRef.current, updated);
        return updated;
      });
      void deleteCloudProject(projectId);
    },
    [deleteCloudProject]
  );

  const hasProjectAlert = projects.some((p) => {
    if (p.status === 'completed') return false;
    const h = computeProjectHealth(p);
    return h.overdueTasks.length > 0 || h.dueSoonTasks.length > 0;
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

  // Connect Studio Boy or Girl voice as active Xenosh Studio voice
  const activeCharacterVoiceURI =
    activeCharacter === 'jarvis-male'
      ? settings.maleVoiceURI || DEFAULT_BOY_VOICE_URI
      : settings.femaleVoiceURI || DEFAULT_GIRL_VOICE_URI;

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
          (sphereModeOpenRef.current || assistOverlayOpenRef.current) &&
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
    voiceLabel:
      activeCharacter === 'jarvis-male'
        ? settings.maleVoiceLabel
        : settings.femaleVoiceLabel,
    modelId: settings.elevenLabsModel || 'eleven_multilingual_v2',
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
        // Hands-free dismiss command inside the floating capsule
        if (
          assistOverlayOpenRef.current &&
          /^(bye|good\s*bye|close|exit|stop|band\s*karo|band\s*kar\s*do|ruk\s*jao|bas\s*karo|chup\s*ho\s*jao|alvida)\b[.!?]*$/i.test(
            spokenText
          )
        ) {
          assistOverlayOpenRef.current = false;
          setAssistOverlayOpen(false);
          setAssistSteps([]);
          setAssistReplyText('');
          clearMicReopenTimer();
          cancelListening();
          stop();
          return;
        }
        // Voice trigger for Display/Screen View inside the floating capsule
        if (
          assistOverlayOpenRef.current &&
          /\b(screen|display|isme|is\s*screen|ye\s*kya|yeh\s*kya)\b/i.test(spokenText) &&
          /\b(dekho|dekh|read|padho|batao|explain|what|analyze|kya\s*hai|dikhao|check)\b/i.test(spokenText)
        ) {
          setClearInputSignal((n) => n + 1);
          void handleAssistSeeScreenRef.current(spokenText);
          return;
        }
        setClearInputSignal((n) => n + 1);
        setTimeout(() => {
          handleSendTriggerRef.current(spokenText, 'voice');
        }, 10);
      }
    },
    onEmptyTranscript: () => {
      if (
        (sphereModeOpenRef.current || assistOverlayOpenRef.current) &&
        !userMutedMicRef.current &&
        !isStreamingRef.current
      ) {
        scheduleAutoMicListen(260);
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
        ? settingsRef.current.maleVoiceURI || DEFAULT_BOY_VOICE_URI
        : settingsRef.current.femaleVoiceURI || DEFAULT_GIRL_VOICE_URI;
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

  const getPreferredCallName = useCallback((): string => {
    if (settingsRef.current.addressUserAs === 'sir') return 'Sir';
    const googleFirst = cloudUser?.displayName?.trim().split(/\s+/)[0];
    if (googleFirst && googleFirst.length >= 2) return googleFirst;
    return 'Jagjit';
  }, [cloudUser?.displayName]);

  // Keep Android native floating capsule synced with the user's preferred name
  useEffect(() => {
    try {
      const bridge = (window as any)?.NovaAndroidBridge;
      if (bridge && typeof bridge.setUserName === 'function') {
        bridge.setUserName(getPreferredCallName());
      }
    } catch {
      // Non-fatal on web browsers
    }
  }, [getPreferredCallName]);

  const playAssistGreetingAndListen = useCallback(() => {
    const activeChar: CharacterId =
      settingsRef.current.activeCharacter === 'jarvis-male' ? 'jarvis-male' : 'jarvis-female';
    const voiceUri =
      activeChar === 'jarvis-male'
        ? settingsRef.current.maleVoiceURI || DEFAULT_BOY_VOICE_URI
        : settingsRef.current.femaleVoiceURI || DEFAULT_GIRL_VOICE_URI;
    const callName = getPreferredCallName();
    const greetingText = `Hi ${callName}, kaise ho?`;

    setAssistReplyText(greetingText);
    setAssistSteps([]);
    play(
      greetingText,
      `assist_greet_${Date.now()}`,
      () => {
        if (assistOverlayOpenRef.current && !userMutedMicRef.current && !isStreamingRef.current) {
          scheduleAutoMicListen(220);
        }
      },
      voiceUri,
      settingsRef.current.voiceTone || 'nova-studio',
      true,
      activeChar
    );
  }, [getPreferredCallName, play, scheduleAutoMicListen]);

  // Single-frame Display Vision for the floating capsule (uses official browser getDisplayMedia API)
  const handleAssistSeeScreen = useCallback(
    async (spokenPrompt?: string) => {
      if (assistScreenBusy) return;
      const navDevices = navigator?.mediaDevices as
        | (MediaDevices & { getDisplayMedia?: (opts: any) => Promise<MediaStream> })
        | undefined;
      if (!navDevices || typeof navDevices.getDisplayMedia !== 'function') {
        const msg =
          'Is browser me screen sharing available nahi hai. Android app ke floating capsule me Screen button use karein.';
        setAssistReplyText(msg);
        play(msg, `screen_na_${Date.now()}`, () => {
          if (assistOverlayOpenRef.current && !userMutedMicRef.current) scheduleAutoMicListen(260);
        }, undefined, undefined, true);
        return;
      }

      setAssistScreenBusy(true);
      setAssistReplyText('Screen dekh rahi hoon...');
      stop();
      clearMicReopenTimer();
      cancelListening();

      let stream: MediaStream | null = null;
      try {
        stream = await navDevices.getDisplayMedia({ video: { width: 1280 }, audio: false });
        const video = document.createElement('video');
        video.srcObject = stream;
        video.muted = true;
        await video.play();
        await new Promise((r) => setTimeout(r, 120));

        const maxW = 1024;
        const scale = video.videoWidth > maxW ? maxW / video.videoWidth : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((video.videoWidth || 640) * scale));
        canvas.height = Math.max(1, Math.round((video.videoHeight || 360) * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);

        // Immediately release the screen-share stream after grabbing 1 snapshot frame
        stream.getTracks().forEach((t) => t.stop());
        stream = null;

        const promptText =
          (spokenPrompt && spokenPrompt.trim()) ||
          'Mere display par abhi jo dikh raha hai use simple Hinglish mein short me batao.';
        setAssistReplyText('Screen analyze kar rahi hoon...');
        handleSendTriggerRef.current(promptText, 'voice', [
          {
            id: `screen_${Date.now()}`,
            name: 'screen-snapshot.jpg',
            type: 'image/jpeg',
            size: Math.round((dataUrl.length * 3) / 4),
            category: 'image',
            isImage: true,
            base64Data: dataUrl,
            text: '[Shared Screen Snapshot]',
          },
        ]);
      } catch {
        const msg = 'Screen capture cancel ho gaya. Jab chahein dubara Screen icon tap karein.';
        setAssistReplyText(msg);
        if (assistOverlayOpenRef.current && !userMutedMicRef.current) {
          scheduleAutoMicListen(400);
        }
      } finally {
        if (stream) stream.getTracks().forEach((t) => t.stop());
        setAssistScreenBusy(false);
      }
    },
    [assistScreenBusy, stop, clearMicReopenTimer, cancelListening, play, scheduleAutoMicListen]
  );

  const handleAssistSeeScreenRef = useRef(handleAssistSeeScreen);
  handleAssistSeeScreenRef.current = handleAssistSeeScreen;

  // Auto-open floating bottom Assistant Capsule if launched via /?assistant=1, /?voice=1, or Android Digital Assistant
  useEffect(() => {
    const wakeStraightIntoOverlay = () => {
      unlockAudioPlaybackRef.current();
      clearSpeechError();
      clearMicReopenTimer();
      userMutedMicRef.current = false;
      setIsMicMuted(false);
      sphereModeOpenRef.current = false;
      setSphereModeOpen(false);
      assistOverlayOpenRef.current = true;
      setAssistOverlayOpen(true);
      stop();
      setTimeout(() => {
        if (assistOverlayOpenRef.current && !userMutedMicRef.current) {
          playAssistGreetingAndListen();
        }
      }, 180);
    };

    const handleNativeOverlayPrompt = (rawPrompt: string) => {
      const clean = String(rawPrompt || '').trim();
      if (!clean) return;
      lastInputModeRef.current = 'voice';
      assistOverlayOpenRef.current = true;
      setAssistOverlayOpen(true);
      setTimeout(() => {
        handleSendTriggerRef.current(clean, 'voice');
      }, 120);
    };

    const onAgentEvent = (payload: any) => {
      if (payload && typeof payload === 'object' && typeof payload.status === 'string') {
        setAgentLiveState(payload as AgentLiveState);
      }
    };
    (window as any).__onNovaAgentEvent = onAgentEvent;

    (window as any).__onNovaAssistLaunch = wakeStraightIntoOverlay;
    (window as any).__onNovaAssistPrompt = handleNativeOverlayPrompt;

    let timer: ReturnType<typeof setTimeout> | null = null;
    if (isAssistantQueryLaunch()) {
      userMutedMicRef.current = false;
      setIsMicMuted(false);
      assistOverlayOpenRef.current = true;
      setAssistOverlayOpen(true);
      timer = setTimeout(() => {
        if (assistOverlayOpenRef.current && !userMutedMicRef.current) {
          playAssistGreetingAndListen();
        }
      }, 240);
    }

    return () => {
      if (timer) clearTimeout(timer);
      if ((window as any).__onNovaAssistLaunch === wakeStraightIntoOverlay) {
        delete (window as any).__onNovaAssistLaunch;
      }
      if ((window as any).__onNovaAssistPrompt === handleNativeOverlayPrompt) {
        delete (window as any).__onNovaAssistPrompt;
      }
      if ((window as any).__onNovaAgentEvent === onAgentEvent) {
        delete (window as any).__onNovaAgentEvent;
      }
    };
  }, [clearSpeechError, clearMicReopenTimer, stop, playAssistGreetingAndListen]);

  // Persist conversations locally per active account UID (debounced during streaming to keep 60–120fps silky smooth)
  const latestConversationsRef = useRef(conversations);
  latestConversationsRef.current = conversations;
  const latestUidRef = useRef<string | null>(cloudUser?.uid ?? null);
  latestUidRef.current = cloudUser?.uid ?? null;

  useEffect(() => {
    const delayMs = isStreaming ? 1600 : 350;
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

  // Persistent background reminder checker (speaks aloud + browser notification + Android toast; zero extra UI buttons)
  const playReminderRef = useRef(play);
  playReminderRef.current = play;
  useEffect(() => {
    const checkDue = () => {
      const due = checkAndMarkDueReminders(activeAccountUidRef.current);
      if (due.length === 0) return;
      for (const rem of due) {
        const msg = `Reminder: ${rem.title}`;
        try {
          (window as any)?.NovaAndroidBridge?.showToast?.(msg);
        } catch {}
        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
          try {
            new Notification('Xenosh Reminder', { body: rem.title });
          } catch {}
        }
        try {
          playReminderRef.current?.(
            `Reminder hai! ${rem.title}`,
            `reminder_due_${rem.id}`,
            undefined,
            undefined,
            undefined,
            true
          );
        } catch {}
      }
    };
    checkDue();
    const interval = setInterval(checkDue, 15_000);
    document.addEventListener('visibilitychange', checkDue);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', checkDue);
    };
  }, [cloudUser?.uid]);

  const activeConversation = isTemporaryChat
    ? tempConversation
    : conversations.find((c) => c.id === activeId) || null;
  const effectiveActiveConvId = isTemporaryChat ? (tempConversation?.id ?? null) : activeId;
  const isActiveLockedAndBlocked = Boolean(
    !isTemporaryChat && activeConversation?.locked && !unlockedChatIds.has(activeConversation.id)
  );

  // Unified updater: Temporary chats stay strictly in RAM (zero localStorage / zero Firestore cloud sync)
  const updateConversationById = useCallback(
    (targetId: string, updater: (conv: Conversation) => Conversation) => {
      if (targetId.startsWith('temp_')) {
        setTempConversation((prev) => (prev && prev.id === targetId ? updater(prev) : prev));
        return;
      }
      setConversations((prev) => prev.map((c) => (c.id === targetId ? updater(c) : c)));
    },
    []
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

  // Re-sync Instagram per-message colors when switching chats or appending new messages
  const activeMsgCount = activeConversation?.messages.length ?? 0;
  useEffect(() => {
    instaScrollRef.current?.refresh();
  }, [effectiveActiveConvId, activeMsgCount]);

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
    if (isTemporaryChat) {
      setTempConversation(null);
    } else {
      // Stay on a single clean New Conversation screen without creating empty duplicate items in history
      setActiveId(null);
    }
    setClearInputSignal((n) => n + 1);
    setAttachedFiles([]);
    setUploadError(null);
  };

  const handleToggleTemporaryChat = () => {
    if (isStreaming && abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsStreaming(false);
    }
    stop();
    setAttachedFiles([]);
    setUploadError(null);
    setClearInputSignal((n) => n + 1);
    setIsTemporaryChat((prev) => {
      const next = !prev;
      setTempConversation(null);
      return next;
    });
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
    setIsTemporaryChat(false);
    setTempConversation(null);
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
    const uid = activeAccountUidRef.current ?? cloudUser?.uid ?? null;
    markConversationDeleted(id, uid);
    setConversations((prev) => {
      const updated = prev.filter((c) => c.id !== id);
      saveConversations(updated, uid);
      if (activeId === id) {
        setActiveId(null);
        saveActiveConversationId(null, uid);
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
    const uid = activeAccountUidRef.current ?? cloudUser?.uid ?? null;
    const existingIds = conversations.map((c) => c.id);
    markConversationsDeleted(existingIds, uid);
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
    saveConversations([], uid);
    saveActiveConversationId(null, uid);
    void deleteAllCloudConversations(existingIds);
  };

  const handleClearUnlockedOnly = () => {
    const uid = activeAccountUidRef.current ?? cloudUser?.uid ?? null;
    const unlockedIds = conversations.filter((c) => !c.locked).map((c) => c.id);
    markConversationsDeleted(unlockedIds, uid);
    const remaining = conversations.filter((c) => c.locked);
    if (isStreaming && abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsStreaming(false);
    }
    stop();
    setConversations(remaining);
    if (activeId && unlockedIds.includes(activeId)) {
      setActiveId(null);
      saveActiveConversationId(null, uid);
    }
    saveConversations(remaining, uid);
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

              // Keep full-resolution original in RAM for exact photo resizing & format conversion
              saveSessionFile({
                id: fileId,
                accountId: activeAccountUidRef.current,
                conversationId: effectiveActiveConvId,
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
            const isPlainTextReadable =
              !looksLikePdf &&
              (/\.(txt|md|markdown|html?|css|js|ts|tsx|jsx|json|csv|xml|yaml|yml|py|java|c|cpp|sql|log)$/i.test(
                file.name
              ) ||
                file.type.startsWith('text/') ||
                file.type.includes('json') ||
                file.type.includes('xml'));
            const localTextFallback = isPlainTextReadable
              ? await file.text().catch(() => '')
              : '';

            if (looksLikePdf) {
              saveSessionFile({
                id: fileId,
                accountId: activeAccountUidRef.current,
                conversationId: effectiveActiveConvId,
                name: file.name.toLowerCase().endsWith('.pdf') ? file.name : `${file.name}.pdf`,
                mimeType: 'application/pdf',
                size: file.size,
                dataUrl: base64,
                isImage: false,
                isPdf: true,
                uploadedAt: Date.now(),
              });
            } else {
              saveSessionFile({
                id: fileId,
                accountId: activeAccountUidRef.current,
                conversationId: effectiveActiveConvId,
                name: file.name || 'document.txt',
                mimeType: file.type || 'text/plain',
                size: file.size,
                dataUrl: base64,
                textContent: localTextFallback || undefined,
                isImage: false,
                isPdf: false,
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
                    text: `[PDF attached offline: ${file.name} (${formatBytesExact(file.size)}). Connect to the internet to extract text, convert format, or compress to target KB.]`,
                  },
                ]);
                return;
              }
              if (localTextFallback) {
                setAttachedFiles((prev) => [
                  ...prev,
                  {
                    id: fileId,
                    name: file.name,
                    type: file.type || 'text/plain',
                    size: file.size,
                    category: 'document',
                    isImage: false,
                    text: localTextFallback.slice(0, 20000),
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
              // Refresh RAM session file with extracted text for accurate PDF/document format conversion
              saveSessionFile({
                id: fileId,
                accountId: activeAccountUidRef.current,
                conversationId: effectiveActiveConvId,
                name: parsed.name || file.name,
                mimeType: parsed.type || (looksLikePdf ? 'application/pdf' : file.type || 'text/plain'),
                size: parsed.size || file.size,
                dataUrl: base64,
                textContent:
                  typeof parsed.text === 'string' && parsed.text.trim().length > 0
                    ? parsed.text
                    : localTextFallback || undefined,
                isImage: Boolean(parsed.isImage),
                isPdf: looksLikePdf,
                uploadedAt: Date.now(),
              });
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
              // Never fail PDF upload even if text extraction timed out — keep PDF attached for conversion, compression & Q&A
              const fallbackPdf: AttachedFile = {
                id: fileId,
                name: file.name.toLowerCase().endsWith('.pdf') ? file.name : `${file.name}.pdf`,
                type: 'application/pdf',
                size: file.size,
                category: 'document',
                isImage: false,
                text: `[PDF File Uploaded: ${file.name} (${formatBytesExact(file.size)}). Ready for format conversion, target-KB PDF compression, or follow-up questions.]`,
              };
              setAttachedFiles((prev) => [...prev, fallbackPdf]);
            } else if (localTextFallback) {
              const fallbackDoc: AttachedFile = {
                id: fileId,
                name: file.name,
                type: file.type || 'text/plain',
                size: file.size,
                category: 'document',
                isImage: false,
                text: localTextFallback.slice(0, 20000),
              };
              setAttachedFiles((prev) => [...prev, fallbackDoc]);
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

    const isTempSession = targetConvId.startsWith('temp_');

    // Smart Memory 2.0 + Self-Learning Language Preference:
    // Disabled completely in Temporary Chat Mode so nothing is persisted to settings, memories, or cloud
    let latestSettings = settingsRef.current;
    let currentSmartMemories = latestSettings.smartMemories || [];

    if (!isTempSession && userMessage.content) {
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

    // Check deterministic high-accuracy Universal File & Format Converter tasks:
    // Image <-> PDF/PNG/JPG/WEBP/BMP/ICO/SVG/HTML, PDF <-> Image/HTML/TXT/MD/JSON/Compressed PDF,
    // and Document/HTML/TXT/MD/CSV/JSON <-> PDF/HTML/TXT/MD/JSON/CSV
    const latestPdfs = findLatestSessionFiles({
      attachedIds: currentAttachedIds,
      conversationId: targetConvId,
      accountId: activeAccountUidRef.current,
      kind: 'pdf',
      maxCount: 1,
    });
    const latestImages = findLatestSessionFiles({
      attachedIds: currentAttachedIds,
      conversationId: targetConvId,
      accountId: activeAccountUidRef.current,
      kind: 'image',
      maxCount: 12,
    });
    const latestDocs = findLatestSessionFiles({
      attachedIds: currentAttachedIds,
      conversationId: targetConvId,
      accountId: activeAccountUidRef.current,
      kind: 'document',
      maxCount: 1,
    });
    const utilityReq = detectMediaUtilityRequest(userMessage.content || '', {
      hasPdf: latestPdfs.length > 0,
      hasImage: latestImages.length > 0,
      hasDocument: latestDocs.length > 0,
    });

    if (utilityReq) {
      const processingLabel =
        utilityReq.kind === 'photo-resize'
          ? 'Resizing & converting photo with exact accuracy...'
          : utilityReq.kind === 'image-to-format'
          ? `Converting image to ${utilityReq.targetFormat.toUpperCase()}...`
          : utilityReq.kind === 'pdf-compress'
          ? 'Compressing PDF to target KB...'
          : utilityReq.kind === 'pdf-to-images'
          ? `Rendering PDF pages to ${utilityReq.format.toUpperCase()} images...`
          : utilityReq.kind === 'pdf-to-format'
          ? `Converting PDF to ${utilityReq.targetFormat.toUpperCase()}...`
          : utilityReq.kind === 'file-to-format'
          ? `Converting document to ${utilityReq.targetFormat.toUpperCase()}...`
          : 'Converting photo(s) into PDF...';

      const utilityInitialMsg: Message = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        timestamp: Date.now(),
        isStreaming: true,
        streamingPhase: processingLabel,
        streamingPhaseKind: 'generating',
      };

      updateConversationById(targetConvId, (c) => {
        const shouldSetProvisionalTitle =
          !isTempSession &&
          !c.customTitle &&
          (c.messages.length === 0 || isGenericConversationTitle(c.title));
        return {
          ...c,
          title: shouldSetProvisionalTitle ? generateTitleFromMessage(userMessage.content) : c.title,
          updatedAt: Date.now(),
          messages: [...historyMessages, userMessage, utilityInitialMsg],
        };
      });

      try {
        let outputFiles: UtilityFileOutput[] = [];
        let summaryText = '';

        if (utilityReq.kind === 'photo-resize') {
          const targetPhoto = latestImages[0];
          const outputFile = await resizePhotoAccuratelyInBrowser(
            targetPhoto.dataUrl,
            targetPhoto.name,
            targetPhoto.size,
            utilityReq
          );
          outputFiles = [outputFile];
          const dimText =
            outputFile.width && outputFile.height ? ` (${outputFile.width}×${outputFile.height} px)` : '';
          summaryText = `Photo ready hai! **${outputFile.filename}**${dimText} ko **${formatBytesExact(
            outputFile.originalSizeBytes || targetPhoto.size
          )}** se **${formatBytesExact(outputFile.finalSizeBytes)}** me accurately convert/resize kar diya hai.${
            outputFile.targetSizeKb
              ? outputFile.targetMet
                ? ` Target **${outputFile.targetSizeKb} KB** verified hai.`
                : ` Best possible size achieve kiya gaya hai.`
              : ''
          }`;
        } else if (utilityReq.kind === 'image-to-format') {
          const targetPhoto = latestImages[0];
          let outputFile: UtilityFileOutput;
          if (
            utilityReq.targetFormat === 'png' ||
            utilityReq.targetFormat === 'jpeg' ||
            utilityReq.targetFormat === 'webp'
          ) {
            outputFile = await resizePhotoAccuratelyInBrowser(
              targetPhoto.dataUrl,
              targetPhoto.name,
              targetPhoto.size,
              {
                kind: 'photo-resize',
                widthPx: utilityReq.widthPx,
                heightPx: utilityReq.heightPx,
                targetKb: utilityReq.targetKb,
                minKb: utilityReq.minKb,
                format:
                  utilityReq.targetFormat === 'png'
                    ? 'image/png'
                    : utilityReq.targetFormat === 'webp'
                    ? 'image/webp'
                    : 'image/jpeg',
                cropMode: utilityReq.cropMode,
              }
            );
          } else {
            outputFile = await convertImageToSpecialFormatInBrowser(
              targetPhoto.dataUrl,
              targetPhoto.name,
              targetPhoto.size,
              utilityReq
            );
          }
          outputFiles = [outputFile];
          summaryText = `Format change ho gaya! **${targetPhoto.name}** ko **${utilityReq.targetFormat.toUpperCase()}** (**${outputFile.filename}**, ${formatBytesExact(
            outputFile.finalSizeBytes
          )}) me convert kar diya hai.`;
        } else if (utilityReq.kind === 'pdf-compress') {
          const targetPdf = latestPdfs[0];
          const outputFile = await compressPdfViaServer(
            targetPdf.dataUrl,
            targetPdf.name,
            utilityReq.targetKb,
            utilityReq.minKb
          );
          outputFiles = [outputFile];
          summaryText = `PDF ready hai! **${outputFile.filename}** ko **${formatBytesExact(
            outputFile.originalSizeBytes || targetPdf.size
          )}** se **${formatBytesExact(outputFile.finalSizeBytes)}** me compress kar diya hai${
            outputFile.targetSizeKb ? ` (target: ${outputFile.targetSizeKb} KB)` : ''
          }.${
            outputFile.targetSizeKb && !outputFile.targetMet
              ? ' Minimum possible lossless/raster size achieve kar diya gaya hai.'
              : ''
          }`;
        } else if (utilityReq.kind === 'pdf-to-images') {
          const targetPdf = latestPdfs[0];
          const result = await convertPdfToImagesViaServer(
            targetPdf.dataUrl,
            targetPdf.name,
            utilityReq.format
          );
          outputFiles = result.files;
          summaryText = `PDF se image ready hai! **${targetPdf.name}** ke **${outputFiles.length}** page${
            outputFiles.length > 1 ? 's' : ''
          }${
            result.totalPages > outputFiles.length ? ` (out of ${result.totalPages})` : ''
          } ko **${utilityReq.format.toUpperCase()}** me convert kar diya hai. Neeche se download kar sakte ho.`;
        } else if (utilityReq.kind === 'pdf-to-format') {
          const targetPdf = latestPdfs[0];
          const outputFile = await convertPdfToFormatViaServer(
            targetPdf.dataUrl,
            targetPdf.name,
            utilityReq.targetFormat,
            targetPdf.textContent
          );
          outputFiles = [outputFile];
          summaryText = `PDF convert ho gaya! **${targetPdf.name}** ko **${utilityReq.targetFormat.toUpperCase()}** (**${outputFile.filename}**, ${formatBytesExact(
            outputFile.finalSizeBytes
          )}) me accurately convert kar diya hai.`;
        } else if (utilityReq.kind === 'file-to-format') {
          const targetDoc = latestDocs[0];
          const outputFile = await convertDocumentToFormat(targetDoc, utilityReq.targetFormat, {
            targetKb: utilityReq.targetKb,
            minKb: utilityReq.minKb,
          });
          outputFiles = [outputFile];
          summaryText = `Document convert ho gaya! **${targetDoc.name}** ko **${utilityReq.targetFormat.toUpperCase()}** (**${outputFile.filename}**, ${formatBytesExact(
            outputFile.finalSizeBytes
          )}) me convert kar diya hai.`;
        } else {
          // images-to-pdf
          const selectedImgs = latestImages.slice(0, 12);
          const outputFile = await convertImagesToPdfViaServer(
            selectedImgs.map((img) => ({
              name: img.name,
              mimeType: img.mimeType,
              dataUrl: img.dataUrl,
            })),
            utilityReq.targetKb,
            utilityReq.minKb
          );
          outputFiles = [outputFile];
          summaryText = `PDF ban gaya hai! ${selectedImgs.length} photo${
            selectedImgs.length > 1 ? 's' : ''
          } se **${outputFile.filename}** (**${formatBytesExact(outputFile.finalSizeBytes)}**) ready hai${
            outputFile.targetSizeKb ? ` (target: ${outputFile.targetSizeKb} KB)` : ''
          }.`;
        }

        updateConversationById(targetConvId, (c) => ({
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
                  utilityFiles: outputFiles,
                }
              : m
          ),
        }));

        const shouldSpeakUtility =
          settingsRef.current.autoSpeak ||
          sphereModeOpenRef.current ||
          assistOverlayOpenRef.current ||
          lastInputModeRef.current === 'voice';
        if (assistOverlayOpenRef.current) {
          setAssistReplyText(summaryText.slice(0, 180));
        }
        if (shouldSpeakUtility) {
          play(
            summaryText,
            assistantMsgId,
            () => {
              if ((sphereModeOpenRef.current || assistOverlayOpenRef.current) && !userMutedMicRef.current) {
                scheduleAutoMicListen(260);
              }
            },
            undefined,
            undefined,
            true
          );
        }
      } catch (utilErr: any) {
        updateConversationById(targetConvId, (c) => ({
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
        }));
      } finally {
        setIsStreaming(false);
        abortControllerRef.current = null;
      }
      return;
    }

    // Instant zero-extra-button Phone Control, WhatsApp & Reminder handler (works online & offline!)
    const phoneCmd =
      !options?.forceImageGen && (userMessage.attachedFiles?.length || 0) === 0
        ? parsePhoneCommand(userMessage.content)
        : null;
    if (
      !phoneCmd &&
      !options?.forceImageGen &&
      (userMessage.attachedFiles?.length || 0) === 0 &&
      isMultiStepDeviceAgentCommand(userMessage.content)
    ) {
      const bridge = (window as any)?.NovaAndroidBridge;
      if (typeof bridge?.startAgentTask === 'function') {
        const hasConsented = (() => {
          try {
            return localStorage.getItem('xenosh_accessibility_consent_v1') === 'accepted';
          } catch {
            return false;
          }
        })();
        const accEnabled =
          typeof bridge?.isAccessibilityEnabled === 'function'
            ? Boolean(bridge.isAccessibilityEnabled())
            : true;
        let replyMsg = `Theek hai! Screen par step-by-step start kar raha hoon: "${userMessage.content}".`;
        if (!hasConsented || !accEnabled) {
          setPendingAgentGoal(userMessage.content);
          setShowAccessibilityConsent(true);
          replyMsg = !hasConsented
            ? 'Step-by-step automation chalane ke liye pehle screen par Accessibility permission allow karo.'
            : 'Xenosh Accessibility ON nahi hai — settings khol ke ek baar ON karo, phir ye task saare steps automatically karega.';
        } else {
          try {
            bridge.startAgentTask(userMessage.content);
          } catch {
            replyMsg = 'Automation start karne mein issue aaya — Accessibility OFF/ON karke dubara try karo.';
          }
        }
        const agentAssistantMsg: Message = {
          id: assistantMsgId,
          role: 'assistant',
          content: replyMsg,
          timestamp: Date.now(),
          isStreaming: false,
        };
        updateConversationById(targetConvId, (c) => ({
          ...c,
          title:
            !isTempSession &&
            !c.customTitle &&
            (c.messages.length === 0 || isGenericConversationTitle(c.title))
              ? generateTitleFromMessage(userMessage.content)
              : c.title,
          updatedAt: Date.now(),
          messages: [...historyMessages, userMessage, agentAssistantMsg],
        }));
        if (assistOverlayOpenRef.current) {
          setAssistReplyText(replyMsg);
        }
        setIsStreaming(false);
        abortControllerRef.current = null;
        return;
      }
    }
    if (phoneCmd) {
      let finalReplyText = phoneCmd.replyText;
      if (phoneCmd.type === 'chain' && Array.isArray(phoneCmd.steps) && phoneCmd.steps.length > 0 && assistOverlayOpenRef.current) {
        // Step-by-step live visual execution inside the floating capsule
        const stepList = phoneCmd.steps;
        const initialItems: AssistStepItem[] = stepList.map((s, idx) => ({
          id: `st_${Date.now()}_${idx}`,
          label: s.replyText.slice(0, 56),
          status: idx === 0 ? 'running' : 'pending',
        }));
        setAssistSteps(initialItems);
        for (let i = 0; i < stepList.length; i++) {
          const step = stepList[i];
          setAssistSteps((prev) =>
            prev.map((item, idx) => ({
              ...item,
              status: idx < i ? 'done' : idx === i ? 'running' : 'pending',
            }))
          );
          setAssistReplyText(`Step ${i + 1}/${stepList.length}: ${step.replyText}`);
          executePhoneCommand(
            step,
            (title, triggerAtMs) => addReminder(title, triggerAtMs, activeAccountUidRef.current),
            () => clearAllReminders(activeAccountUidRef.current)
          );
          await new Promise((r) => setTimeout(r, 260));
          setAssistSteps((prev) =>
            prev.map((item, idx) => (idx <= i ? { ...item, status: 'done' } : item))
          );
        }
        finalReplyText = stepList.map((s) => s.replyText).join(' ');
      } else if (phoneCmd.type === 'list_reminders') {
        const upcoming = getUpcomingReminders(activeAccountUidRef.current);
        finalReplyText =
          upcoming.length === 0
            ? 'Abhi koi active reminder set nahi hai. Bol do jaise: "7 baje padhai ka reminder lagao".'
            : `Aapke active reminders:\n${upcoming
                .map((r, i) => `${i + 1}. **${r.title}** — ${formatTimeFriendly(r.triggerAtMs)}`)
                .join('\n')}`;
      } else {
        if (assistOverlayOpenRef.current) {
          setAssistSteps([{ id: `st_${Date.now()}_0`, label: phoneCmd.replyText.slice(0, 56), status: 'running' }]);
        }
        const execResult = executePhoneCommand(
          phoneCmd,
          (title, triggerAtMs) => {
            addReminder(title, triggerAtMs, activeAccountUidRef.current);
          },
          () => {
            clearAllReminders(activeAccountUidRef.current);
          }
        );
        if (!execResult.executed && execResult.detail && !phoneCmd.needsFollowUp) {
          finalReplyText = execResult.detail;
        }
        if (assistOverlayOpenRef.current) {
          setAssistSteps([{ id: `st_${Date.now()}_0`, label: finalReplyText.slice(0, 56), status: 'done' }]);
        }
      }

      const instantAssistantMsg: Message = {
        id: assistantMsgId,
        role: 'assistant',
        content: finalReplyText,
        timestamp: Date.now(),
        isStreaming: false,
      };
      updateConversationById(targetConvId, (c) => ({
        ...c,
        title:
          !isTempSession &&
          !c.customTitle &&
          (c.messages.length === 0 || isGenericConversationTitle(c.title))
            ? generateTitleFromMessage(userMessage.content)
            : c.title,
        updatedAt: Date.now(),
        messages: [...historyMessages, userMessage, instantAssistantMsg],
      }));

      if (assistOverlayOpenRef.current) {
        setAssistReplyText(finalReplyText);
      }

      const shouldSpeakPhoneCmd =
        settingsRef.current.autoSpeak ||
        sphereModeOpenRef.current ||
        assistOverlayOpenRef.current ||
        lastInputModeRef.current === 'voice';
      if (shouldSpeakPhoneCmd) {
        play(
          finalReplyText,
          assistantMsgId,
          () => {
            if ((sphereModeOpenRef.current || assistOverlayOpenRef.current) && !userMutedMicRef.current) {
              scheduleAutoMicListen(220);
            }
          },
          undefined,
          undefined,
          true
        );
      }
      setIsStreaming(false);
      abortControllerRef.current = null;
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

    updateConversationById(targetConvId, (c) => {
      const shouldSetProvisionalTitle =
        !isTempSession &&
        !c.customTitle &&
        (c.messages.length === 0 || isGenericConversationTitle(c.title));
      return {
        ...c,
        title: shouldSetProvisionalTitle ? generateTitleFromMessage(userMessage.content) : c.title,
        updatedAt: Date.now(),
        messages: [...historyMessages, userMessage, initialAssistantMsg],
      };
    });

    let assistantContent = '';
    let sources: SearchSource[] = [];
    let searchNotice: string | undefined;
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
        !isTempSession && activeSendSettings.memoryEnabled !== false
          ? retrieveRelevantMemories(currentSmartMemories, userMessage.content, 20).map(
              (m) => `[${m.category}] ${m.content}`
            )
          : [];
      const pastChatContext =
        !isTempSession && activeSendSettings.memoryEnabled !== false
          ? retrieveRelevantPastChatContext(conversations, targetConvId, userMessage.content, 3)
          : [];
      const projectContext = !isTempSession
        ? buildProjectContextForChat(projects, userMessage.content, 4)
        : [];

      const authHeaders = isOnline ? await getAuthHeaders().catch(() => ({})) : {};

      // Live ultra-low-latency clause-by-clause streaming TTS for ChatGPT-fast Voice Mode replies
      let voiceStreamStarted = false;
      let voiceFirstChunkSent = false;
      let voiceSpokenCursor = 0;

      const isLiveVoiceChannel = () => sphereModeOpenRef.current || assistOverlayOpenRef.current;

      const scheduleMicReopen = () => {
        if (isLiveVoiceChannel() && !userMutedMicRef.current) {
          scheduleAutoMicListen(140);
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

        // Never vocalize unclosed trailing protocol tags, while keeping any reply text after a closed tag intact.
        const scanEnd = findSafeStreamingScanEnd(fullText, voiceSpokenCursor, flushRemainder);
        if (scanEnd <= voiceSpokenCursor) return;

        let remaining = fullText.slice(voiceSpokenCursor, scanEnd);

        // Start synthesizing the VERY FIRST sentence immediately (~45+ chars) so Voice Mode
        // starts speaking WHILE the AI is still generating sentence 2 & 3 (cuts "Preparing voice..." wait dramatically!).
        while (!flushRemainder) {
          if (!voiceFirstChunkSent && remaining.length >= 48) {
            const firstMatch = /[.!?।\n]+(?=\s)/.exec(remaining.slice(32));
            if (firstMatch) {
              const firstCut = 32 + firstMatch.index + firstMatch[0].length;
              const firstSegment = remaining.slice(0, firstCut).trim();
              if (firstSegment.length >= 12) {
                voiceSpokenCursor += firstCut;
                remaining = remaining.slice(firstCut);
                ensureVoiceStreamStarted();
                voiceFirstChunkSent = true;
                enqueueSpeechChunk(firstSegment);
                continue;
              }
            }
          }

          if (remaining.length < 300) break;
          const cutMatch = /[.!?।\n]+(?=\s)/.exec(remaining.slice(160));
          const cutIdx = cutMatch
            ? 160 + cutMatch.index + cutMatch[0].length
            : remaining.lastIndexOf(' ', 320) + 1;
          if (cutIdx <= 100) break;
          const segment = remaining.slice(0, cutIdx).trim();
          voiceSpokenCursor += cutIdx;
          remaining = remaining.slice(cutIdx);
          if (segment.length >= 2) {
            ensureVoiceStreamStarted();
            voiceFirstChunkSent = true;
            enqueueSpeechChunk(segment);
          }
        }

        // On stream completion, split any remaining long tail into safe sequential chunks
        // so the entire reply speaks end-to-end with zero truncation.
        if (flushRemainder && remaining.trim().length > 0) {
          const tailChunks = splitTextForSpeech(remaining, {
            firstChunkMaxChars: 240,
            maxChunkChars: 420,
          });
          voiceSpokenCursor = scanEnd;
          if (tailChunks.length > 0) {
            ensureVoiceStreamStarted();
            voiceFirstChunkSent = true;
            for (const tailPart of tailChunks) {
              enqueueSpeechChunk(tailPart);
            }
          }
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
          textEmphasisMode: activeSendSettings.textEmphasisMode || 'auto',
          customInstructions: activeSendSettings.customInstructions,
          memories: relevantMemories,
          pastChatContext,
          projectContext,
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
          if (phase === 'search_unavailable' && typeof data.message === 'string' && data.message.trim()) {
            searchNotice = data.message.trim();
          }
          updateConversationById(targetConvId, (c) => ({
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
          }));
        } else if (eventType === 'provider') {
          if (data.switchedFrom && settings.showProviderSwitchNotice !== false) {
            setProviderNotice(
              `Switched from ${data.switchedFromLabel || data.switchedFrom} to ${
                data.providerLabel || data.provider
              } automatically.`
            );
          }
          updateConversationById(targetConvId, (c) => ({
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
          }));
        } else if (eventType === 'delta') {
          const chunk = typeof data.content === 'string' ? data.content : '';
          if (!chunk) return;
          assistantContent += chunk;
          // Synthesize once at reply completion (saves 3–5× Gemini TTS quota & avoids chunk cut-ins).
          updateConversationById(targetConvId, (c) => ({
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
          }));
        } else if (eventType === 'sources') {
          sources = Array.isArray(data.sources) ? data.sources : [];
          if (sources.length > 0) {
            searchNotice = undefined;
          }
          updateConversationById(targetConvId, (c) => ({
            ...c,
            messages: c.messages.map((m) => (m.id === assistantMsgId ? { ...m, sources } : m)),
          }));
        } else if (eventType === 'products') {
          products = Array.isArray(data.products) ? data.products : [];
          updateConversationById(targetConvId, (c) => ({
            ...c,
            messages: c.messages.map((m) => (m.id === assistantMsgId ? { ...m, products } : m)),
          }));
        } else if (eventType === 'visual_images') {
          visualImages = Array.isArray(data.images) ? data.images : [];
          updateConversationById(targetConvId, (c) => ({
            ...c,
            messages: c.messages.map((m) =>
              m.id === assistantMsgId ? { ...m, visualImages } : m
            ),
          }));
        } else if (eventType === 'image_progress') {
          const progress = typeof data.progress === 'number' ? data.progress : 0;
          const stage = typeof data.stage === 'string' ? data.stage : 'Generating image...';
          const engine = typeof data.engine === 'string' ? data.engine : undefined;
          updateConversationById(targetConvId, (c) => ({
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
          }));
        } else if (eventType === 'image') {
          generatedImages = Array.isArray(data.images) ? data.images : [];
          updateConversationById(targetConvId, (c) => ({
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
          }));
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
          updateConversationById(targetConvId, (c) => {
            const shouldApplyTopicTitle =
              !isTempSession &&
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
                      searchNotice:
                        sources.length > 0 || (m.sources && m.sources.length > 0)
                          ? undefined
                          : typeof data.searchNotice === 'string' && data.searchNotice.trim()
                          ? data.searchNotice.trim()
                          : searchNotice,
                      products: finalProducts ?? m.products,
                      visualImages: finalVisualImages ?? m.visualImages,
                      followUps: finalFollowUps ?? m.followUps,
                      generatedImages:
                        generatedImages.length > 0 ? generatedImages : m.generatedImages,
                    }
                  : m
              ),
            };
          });

          const shouldVocalize =
            settingsRef.current.autoSpeak ||
            isLiveVoiceChannel() ||
            lastInputModeRef.current === 'voice';

          if (assistOverlayOpenRef.current && cleanFinalContent) {
            setAssistReplyText(cleanFinalContent.replace(/\s+/g, ' ').slice(0, 180));
            setAssistSteps([]);
          }

          if (shouldVocalize && cleanFinalContent) {
            play(cleanFinalContent, assistantMsgId, scheduleMicReopen, undefined, undefined, true);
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
        updateConversationById(targetConvId, (c) => ({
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
        }));
      } else {
        updateConversationById(targetConvId, (c) => ({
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
        }));
      }
    } finally {
      setIsStreaming(false);
      abortControllerRef.current = null;
    }
  };

  const handleSendTrigger = (
    customText?: string,
    source: 'voice' | 'text' = 'text',
    extraFiles?: AttachedFile[]
  ) => {
    lastInputModeRef.current = source;
    const textToSend = (customText ?? '').trim();
    const mergedFiles = [...attachedFiles, ...(extraFiles || [])];
    if (!textToSend && mergedFiles.length === 0) return;

    let convId = effectiveActiveConvId;
    let existingMessages: Message[] = [];

    if (isTemporaryChat) {
      if (!tempConversation) {
        const newTemp: Conversation = {
          ...createNewConversation(settings.model),
          id: `temp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          title: 'Temporary Chat',
        };
        setTempConversation(newTemp);
        convId = newTemp.id;
      } else {
        convId = tempConversation.id;
        existingMessages = tempConversation.messages;
      }
    } else if (!convId || !activeConversation || isActiveLockedAndBlocked) {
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
      attachedFiles: mergedFiles,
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
    const uid = activeAccountUidRef.current ?? cloudUser?.uid ?? null;
    const prev = settingsRef.current;

    if ((newSettings.customInstructions || '') !== (prev.customInstructions || '')) {
      markCustomInstructionsSavedLocally(newSettings.customInstructions || '', uid);
    }

    const prevMems = Array.isArray(prev.smartMemories) ? prev.smartMemories : [];
    const nextMems = Array.isArray(newSettings.smartMemories) ? newSettings.smartMemories : [];
    if (prevMems.length > 0 && nextMems.length === 0) {
      markAllMemoriesCleared(
        prevMems.map((m) => m.id),
        uid
      );
    } else if (prevMems.length > nextMems.length) {
      const nextIds = new Set(nextMems.map((m) => m.id));
      for (const oldMem of prevMems) {
        if (!nextIds.has(oldMem.id)) {
          markMemoryDeleted(oldMem.id, uid);
        }
      }
    }

    const normalizedNext: UserSettings = {
      ...newSettings,
      smartMemories: nextMems,
      memories: nextMems.map((m) => m.content).slice(0, 200),
    };

    setPreviewAppearance(null);
    settingsRef.current = normalizedNext;
    setSettings(normalizedNext);
    saveSettings(normalizedNext, uid);
    void syncSettingsToCloud(normalizedNext);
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
  const handleChangeReasoningMode = useCallback((mode: UserSettings['reasoningMode']) => {
    // Session-scoped mode switch (always resets back to Balanced on next app open)
    const updated: UserSettings = {
      ...settingsRef.current,
      reasoningMode: mode,
      emotionalMode: mode === 'emotional',
    };
    settingsRef.current = updated;
    setSettings(updated);
  }, []);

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
        onOpenProjects={() => setProjectsOpen(true)}
        projectCount={projects.length}
        hasProjectAlert={hasProjectAlert}
        onClearAllConversations={handleClearAllConversations}
        cloudUser={cloudUser}
        cloudSyncState={cloudSyncState}
        isOnline={isOnline}
      />

      {/* Main Chat Workspace */}
      <div className="flex flex-1 flex-col h-full min-w-0 bg-[#FAFAF9] dark:bg-[#030912] relative transition-colors">
        {/* Subtle luminous ambient mesh softly refracting through all Liquid Glass surfaces */}
        <div
          aria-hidden="true"
          className="nova-ambient-mesh pointer-events-none absolute inset-0 z-0"
        />

        {/* Seamless rising volumetric atmospheric fog anchored flush to the bottom edge (zero cutoff line) */}
        <div
          aria-hidden="true"
          className={`nova-chat-bottom-fog ${
            isStreaming ? 'nova-chat-bottom-fog-working' : ''
          } pointer-events-none absolute inset-x-0 bottom-0 z-0 h-48 sm:h-56`}
        />

        {/* Top Floating Header: Menu · Xenosh 2.1 Pro (5-Mode Dropdown) · Temporary Chat · New Chat */}
        <Header
          onNewChat={handleNewChat}
          onOpenSidebar={handleOpenSidebar}
          reasoningMode={settings.reasoningMode || 'balanced'}
          onChangeReasoningMode={handleChangeReasoningMode}
          activeCharacter={activeCharacter}
          chatTitle={activeConversation?.title}
          isTemporaryChat={isTemporaryChat}
          onToggleTemporaryChat={handleToggleTemporaryChat}
        />

        {/* Messages Scroll Container — runs full edge-to-edge height BEHIND and BENEATH the floating bar right through the bottom fog area */}
        <div
          ref={chatContainerRef}
          onScroll={handleScroll}
          className={`nova-scroll-smooth absolute inset-0 z-10 overflow-x-hidden overflow-y-auto flex flex-col pt-[calc(max(env(safe-area-inset-top,0px),var(--nova-status-bar-top,0px))+62px)] ${
            isKeyboardOpen
              ? 'pb-[96px]'
              : 'pb-[calc(max(env(safe-area-inset-bottom,0px),var(--nova-nav-bar-bottom,0px))+132px)]'
          }`}
        >
          {/* Active Temporary Chat Indicator */}
          {isTemporaryChat && (
            <div className="nova-glass-popover nova-pop-in mx-auto mb-2 flex items-center gap-2 rounded-full border-dashed px-3.5 py-1 text-[11px] text-[#52525B] dark:text-[#D4D4D8]">
              <MessageCircleDashed className="h-3.5 w-3.5 shrink-0 nova-accent-text" />
              <span>Temporary Chat · Not saved to history or memory</span>
              <button
                type="button"
                onClick={handleToggleTemporaryChat}
                className="font-semibold nova-accent-text hover:underline cursor-pointer"
              >
                Exit
              </button>
            </div>
          )}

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
            isTemporaryChat ? (
              <div className="nova-empty-enter flex flex-1 flex-col items-center justify-center px-6 text-center select-none">
                <div className="nova-header-glass nova-temp-chat-btn-active flex h-14 w-14 items-center justify-center rounded-full mb-4">
                  <MessageCircleDashed className="h-7 w-7 nova-accent-text" strokeWidth={1.8} />
                </div>
                <h2 className="text-[22px] sm:text-[26px] font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5]">
                  Temporary Chat
                </h2>
                <p className="mt-2 max-w-sm text-[13px] leading-relaxed text-[#71717A] dark:text-[#9CA3AF]">
                  This chat won&apos;t appear in your history, sync to the cloud, or update Xenosh&apos;s memory.
                </p>
              </div>
            ) : (
              <EmptyState
                userFirstName={cloudUser?.displayName?.trim().split(/\s+/)[0] || null}
              />
            )
          ) : (
            <div className="flex flex-col py-2">
              {activeConversation.messages.map((message, idx) => (
                <ChatMessage
                  key={message.id || `msg-${idx}`}
                  message={message}
                  messageIndex={idx}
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
                  textEmphasisMode={settings.textEmphasisMode || 'auto'}
                  onPasteToChat={
                    message.role === 'assistant'
                      ? (promptText) =>
                          setExternalComposerDraft({ id: Date.now(), text: promptText })
                      : undefined
                  }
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
          externalDraft={externalComposerDraft}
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
          focusTrigger={
            isTemporaryChat
              ? (tempConversation?.id ?? 'temp-chat')
              : (activeId ?? 'new-chat')
          }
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
        onDeleteAllCloudMemories={(ids) => void deleteAllCloudMemories(ids)}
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

      {/* Autonomous Project Manager & Proactive Intelligence Dashboard */}
      <ProjectsModal
        isOpen={projectsOpen}
        onClose={() => setProjectsOpen(false)}
        projects={projects}
        conversations={conversations}
        isSignedIn={Boolean(cloudUser)}
        onSaveProject={handleSaveProject}
        onDeleteProject={handleDeleteProject}
        onLaunchChatPrompt={(prompt) => {
          setProjectsOpen(false);
          handleSendTrigger(prompt, 'text');
        }}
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
              ? settingsRef.current.maleVoiceURI || DEFAULT_BOY_VOICE_URI
              : settingsRef.current.femaleVoiceURI || DEFAULT_GIRL_VOICE_URI;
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
          const switchedLabel = getStudioVoiceShortName(nextChar, nextUri);
          const confirmText = `Haan, ab ${switchedLabel} ki awaaz active hai. Boliye!`;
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
        onCycleVoice={() => {
          stop();
          const curChar = activeCharacter;
          const curUri =
            curChar === 'jarvis-male'
              ? settingsRef.current.maleVoiceURI || DEFAULT_BOY_VOICE_URI
              : settingsRef.current.femaleVoiceURI || DEFAULT_GIRL_VOICE_URI;
          const nextUri = getNextStudioVoiceURI(curChar, curUri);
          const updated: UserSettings = {
            ...settingsRef.current,
            voiceURI: nextUri,
            selectedVoiceId: nextUri,
            ...(curChar === 'jarvis-male'
              ? { maleVoiceURI: nextUri }
              : { femaleVoiceURI: nextUri }),
          };
          settingsRef.current = updated;
          setSettings(updated);
          saveSettings(updated, activeAccountUidRef.current);
          void syncSettingsToCloud(updated);
          const nextLabel = getStudioVoiceShortName(curChar, nextUri);
          play(
            `Namaste! Main ${nextLabel} hoon, ab aap is awaaz mein baat kar sakte hain.`,
            `voice_cycle_${Date.now()}`,
            () => {
              if (sphereModeOpenRef.current && !userMutedMicRef.current) {
                scheduleAutoMicListen(260);
              }
            },
            nextUri,
            updated.voiceTone || 'nova-studio',
            true,
            curChar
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
      <AssistOverlay
        open={assistOverlayOpen}
        isListening={isListening}
        isSpeaking={playbackState === 'playing' || playbackState === 'loading'}
        isThinking={isStreaming}
        isScreenBusy={assistScreenBusy}
        accessibilityEnabled={(() => {
          try {
            const bridge = (window as any)?.NovaAndroidBridge;
            return typeof bridge?.isAccessibilityEnabled === 'function'
              ? Boolean(bridge.isAccessibilityEnabled())
              : undefined;
          } catch {
            return undefined;
          }
        })()}
        accentColor={effectiveAccent}
        transcriptText={interimTranscript || transcript}
        replyText={assistReplyText}
        steps={assistSteps}
        statusLabel={
          assistScreenBusy
            ? 'Seeing screen...'
            : isStreaming
            ? 'Working...'
            : isListening
            ? 'Live · Listening'
            : playbackState === 'playing'
            ? 'Live · Speaking'
            : 'Xenosh Live'
        }
        onMicTap={handleToggleLiveMic}
        onSeeScreen={() => {
          void handleAssistSeeScreen();
        }}
        onSendText={(text) => {
          lastInputModeRef.current = 'text';
          setAssistReplyText('');
          handleSendTriggerRef.current(text, 'text');
        }}
        onExpandFullApp={() => {
          assistOverlayOpenRef.current = false;
          setAssistOverlayOpen(false);
          setAssistSteps([]);
        }}
        onClose={() => {
          assistOverlayOpenRef.current = false;
          setAssistOverlayOpen(false);
          setAssistSteps([]);
          setAssistReplyText('');
          clearMicReopenTimer();
          cancelListening();
          stop();
        }}
      />
      <AgentControlBar
        state={agentLiveState}
        isListening={isListening}
        isSpeaking={playbackState === 'playing' || playbackState === 'loading'}
        accessibilityEnabled={(() => {
          try {
            const bridge = (window as any)?.NovaAndroidBridge;
            return typeof bridge?.isAccessibilityEnabled === 'function'
              ? Boolean(bridge.isAccessibilityEnabled())
              : true;
          } catch {
            return true;
          }
        })()}
        showConsent={showAccessibilityConsent}
        onAcceptConsent={() => {
          try {
            localStorage.setItem('xenosh_accessibility_consent_v1', 'accepted');
          } catch {}
          setShowAccessibilityConsent(false);
          const goalToRun = pendingAgentGoal || agentLiveState.goal;
          setPendingAgentGoal(null);
          if (goalToRun) {
            try {
              (window as any)?.NovaAndroidBridge?.startAgentTask?.(goalToRun);
            } catch {}
          }
        }}
        onDismissConsent={() => {
          setShowAccessibilityConsent(false);
          setPendingAgentGoal(null);
        }}
        onOpenAccessibilitySettings={() => {
          try {
            (window as any)?.NovaAndroidBridge?.openAccessibilitySettings?.();
          } catch {}
        }}
        onOpenAppInfo={() => {
          try {
            (window as any)?.NovaAndroidBridge?.openAppInfoSettings?.();
          } catch {}
        }}
        onMicTap={handleToggleLiveMic}
        onSendCommand={(command) => {
          const bridge = (window as any)?.NovaAndroidBridge;
          const hasConsented = (() => {
            try {
              return localStorage.getItem('xenosh_accessibility_consent_v1') === 'accepted';
            } catch {
              return false;
            }
          })();
          if (typeof bridge?.startAgentTask === 'function' && !hasConsented) {
            setPendingAgentGoal(command);
            setShowAccessibilityConsent(true);
            return;
          }
          if (typeof bridge?.startAgentTask === 'function') {
            try {
              bridge.startAgentTask(command);
              return;
            } catch {}
          }
          lastInputModeRef.current = 'text';
          handleSendTriggerRef.current(command, 'text');
        }}
        onRetry={() => {
          const goal = agentLiveState.goal;
          if (!goal) return;
          try {
            const bridge = (window as any)?.NovaAndroidBridge;
            if (typeof bridge?.isAccessibilityEnabled === 'function' && !bridge.isAccessibilityEnabled()) {
              setPendingAgentGoal(goal);
              setShowAccessibilityConsent(true);
              return;
            }
            bridge?.startAgentTask?.(goal);
          } catch {}
        }}
        onPause={() => {
          try {
            (window as any)?.NovaAndroidBridge?.pauseAgentTask?.();
          } catch {}
        }}
        onResume={() => {
          try {
            (window as any)?.NovaAndroidBridge?.resumeAgentTask?.();
          } catch {}
        }}
        onEmergencyStop={() => {
          try {
            (window as any)?.NovaAndroidBridge?.stopAgentTask?.();
          } catch {}
        }}
        onConfirm={(approved) => {
          try {
            (window as any)?.NovaAndroidBridge?.confirmAgentAction?.(approved);
          } catch {}
        }}
        onDismiss={() => setAgentLiveState({ status: 'idle' })}
      />
    </div>
  );
}
