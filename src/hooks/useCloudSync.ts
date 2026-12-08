import { useState, useEffect, useCallback, useRef } from 'react';
import {
  onAuthStateChanged,
  signOut as firebaseSignOut,
  User,
} from 'firebase/auth';
import {
  doc,
  collection,
  query,
  where,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  setFirestoreNetworkEnabled,
  signInWithGoogleSmart,
  getAuthHeaders,
  handleFirestoreError,
  isFirestoreOfflineError,
  isTransientWatchError,
  isSessionExpiredError,
  OperationType,
} from '../firebase.ts';
import { apiUrl } from '../utils/apiBase.ts';
import { Conversation, SmartMemoryItem, UserSettings } from '../types/chat.ts';
import {
  buildCloudConversationFields,
  buildCloudMemoryFields,
  buildCloudUserProfileFields,
  cloudDocToConversation,
  cloudDocToSmartMemory,
  mergeCloudAndLocalConversations,
  mergeCloudAndLocalMemories,
  sanitizeFirestoreId,
  USER_PROFILE_ALLOWED_KEYS,
} from '../utils/cloudSync.ts';
import { resolveAccentColor } from '../utils/accentThemes.ts';

export type CloudSyncState = 'signed-out' | 'offline' | 'syncing' | 'synced' | 'error';

export interface CachedUserProfile {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}

const LAST_USER_STORAGE_KEY = 'nova_last_user_v1';

function loadCachedUserProfile(): CachedUserProfile | null {
  try {
    const raw = localStorage.getItem(LAST_USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.uid === 'string' && parsed.uid.length > 0) {
      return {
        uid: parsed.uid,
        displayName: typeof parsed.displayName === 'string' ? parsed.displayName : null,
        email: typeof parsed.email === 'string' ? parsed.email : null,
        photoURL: typeof parsed.photoURL === 'string' ? parsed.photoURL : null,
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function saveCachedUserProfile(profile: CachedUserProfile | null): void {
  try {
    if (!profile) {
      localStorage.removeItem(LAST_USER_STORAGE_KEY);
    } else {
      localStorage.setItem(LAST_USER_STORAGE_KEY, JSON.stringify(profile));
    }
  } catch {
    // Ignore storage write errors
  }
}

export interface AccountUsageInfo {
  accountId: string;
  authenticated: boolean;
  email: string | null;
  requestsToday: number;
  dailyLimit: number;
  minuteRemaining: number;
  minuteLimit: number;
  groqKeyPoolSize: number;
  geminiKeyPoolSize: number;
  assignedSlot: number;
  activeEngine: 'groq' | 'gemini' | 'none';
}

interface UseCloudSyncOptions {
  isOnline?: boolean;
  conversations: Conversation[];
  settings: UserSettings;
  onReceiveCloudConversations: (merged: Conversation[]) => void;
  onReceiveCloudSettings: (partial: Partial<UserSettings>) => void;
  onAccountChange?: (uid: string | null) => void;
}

export function useCloudSync({
  isOnline = true,
  conversations,
  settings,
  onReceiveCloudConversations,
  onReceiveCloudSettings,
  onAccountChange,
}: UseCloudSyncOptions) {
  const [cachedUser, setCachedUser] = useState<CachedUserProfile | null>(() => loadCachedUserProfile());
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [syncState, setSyncState] = useState<CloudSyncState>(() => {
    const initialCached = loadCachedUserProfile();
    if (!initialCached) return 'signed-out';
    return isOnline ? 'syncing' : 'offline';
  });
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [cloudChatCount, setCloudChatCount] = useState<number>(0);
  const [accountUsage, setAccountUsage] = useState<AccountUsageInfo | null>(null);

  // Strictly automatic online detection — never blocked by legacy manual offlineMode flags
  const effectiveOnline = isOnline;

  // Cleanly pause/resume Firestore background transport when internet drops/returns
  useEffect(() => {
    void setFirestoreNetworkEnabled(effectiveOnline);
  }, [effectiveOnline]);

  // Active user representation: live Firebase User if hydrated, otherwise cached offline identity
  const effectiveUser: CachedUserProfile | null = firebaseUser
    ? {
        uid: firebaseUser.uid,
        displayName: firebaseUser.displayName,
        email: firebaseUser.email,
        photoURL: firebaseUser.photoURL,
      }
    : !effectiveOnline
    ? cachedUser
    : authReady
    ? null
    : cachedUser;

  const isOnlineRef = useRef(effectiveOnline);
  isOnlineRef.current = effectiveOnline;
  const conversationsRef = useRef<Conversation[]>(conversations);
  conversationsRef.current = conversations;
  const settingsRef = useRef<UserSettings>(settings);
  settingsRef.current = settings;
  const onReceiveConvsRef = useRef(onReceiveCloudConversations);
  onReceiveConvsRef.current = onReceiveCloudConversations;
  const onReceiveSettingsRef = useRef(onReceiveCloudSettings);
  onReceiveSettingsRef.current = onReceiveCloudSettings;
  const onAccountChangeRef = useRef(onAccountChange);
  onAccountChangeRef.current = onAccountChange;
  const prevAccountUidRef = useRef<string | null | undefined>(undefined);

  // Track which conversation versions have already been uploaded so we never echo-loop
  const syncedConvTimestampsRef = useRef<Map<string, number>>(new Map());
  const inFlightUploadsRef = useRef<Set<string>>(new Set());
  const profileReadyRef = useRef<boolean>(false);
  const ensureProfilePromiseRef = useRef<Promise<boolean> | null>(null);
  const lastUploadedSettingsHashRef = useRef<string>('');

  // Immediately hydrate cached user workspace on offline cold start so chats appear with zero delay
  useEffect(() => {
    if (cachedUser?.uid && prevAccountUidRef.current === undefined) {
      prevAccountUidRef.current = cachedUser.uid;
      onAccountChangeRef.current?.(cachedUser.uid);
    }
  }, [cachedUser?.uid]);

  const refreshAccountUsage = useCallback(async () => {
    if (!isOnlineRef.current) return;
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(apiUrl('/api/account-usage'), { headers });
      if (res.ok) {
        const data = await res.json();
        if (data?.usage) {
          setAccountUsage(data.usage);
        }
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  const ensureUserProfile = useCallback(
    async (activeUser: User, currentSettings: UserSettings): Promise<boolean> => {
      if (profileReadyRef.current) return true;
      if (!isOnlineRef.current) return false;
      if (ensureProfilePromiseRef.current) {
        return ensureProfilePromiseRef.current;
      }

      const task = (async (): Promise<boolean> => {
        const userPath = `users/${activeUser.uid}`;
        const userRef = doc(db, 'users', activeUser.uid);
        let op: OperationType = OperationType.GET;
        try {
          const snap = await getDoc(userRef);
          const profileFields = buildCloudUserProfileFields(activeUser, currentSettings);

          if (!snap.exists()) {
            op = OperationType.CREATE;
            await setDoc(userRef, {
              ...profileFields,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            const data = snap.data();
            if (data) {
              const cloudSettings: Partial<UserSettings> = {
                theme: data.theme === 'light' || data.theme === 'system' ? data.theme : 'dark',
                accentColor: resolveAccentColor(data.accentColor),
                ...(data.language ? { language: data.language } : {}),
                ...(data.model ? { model: data.model } : {}),
                ...(data.routingMode ? { routingMode: data.routingMode } : {}),
                ...(data.reasoningMode ? { reasoningMode: data.reasoningMode } : {}),
                ...(data.preferredProvider ? { preferredProvider: data.preferredProvider } : {}),
                ...(data.responseLength ? { responseLength: data.responseLength } : {}),
                ...(data.responseStyle ? { responseStyle: data.responseStyle } : {}),
                ...(data.learningPreference ? { learningPreference: data.learningPreference } : {}),
                ...(typeof data.memoryEnabled === 'boolean' ? { memoryEnabled: data.memoryEnabled } : {}),
                ...(typeof data.reducedMotion === 'boolean' ? { reducedMotion: data.reducedMotion } : {}),
                ...(typeof data.showProviderSwitchNotice === 'boolean'
                  ? { showProviderSwitchNotice: data.showProviderSwitchNotice }
                  : {}),
                ...(data.activeCharacter === 'jarvis-male' || data.activeCharacter === 'jarvis-female'
                  ? { activeCharacter: data.activeCharacter }
                  : {}),
                ...(typeof data.maleVoiceURI === 'string' && data.maleVoiceURI
                  ? {
                      maleVoiceURI: /^elevenlabs:(KWuQEGxZQtpWhRutt6g6)$/i.test(data.maleVoiceURI)
                        ? data.maleVoiceURI
                        : 'elevenlabs:KWuQEGxZQtpWhRutt6g6',
                    }
                  : {}),
                ...(typeof data.femaleVoiceURI === 'string' && data.femaleVoiceURI
                  ? {
                      femaleVoiceURI: /^elevenlabs:(RDWdsTU6N02BFftbIEAp|tA6LGZpsqStKtSaGiXND|NYlwgKQbTM74xpk4naVh)$/i.test(data.femaleVoiceURI)
                        ? data.femaleVoiceURI
                        : 'elevenlabs:RDWdsTU6N02BFftbIEAp',
                    }
                  : {}),
                ...(data.voiceTone ? { voiceTone: data.voiceTone } : {}),
                ...(typeof data.voiceRate === 'number' ? { voiceRate: data.voiceRate } : {}),
                ...(typeof data.voiceVolume === 'number' ? { voiceVolume: data.voiceVolume } : {}),
                ...(typeof data.autoSpeak === 'boolean' ? { autoSpeak: data.autoSpeak } : {}),
                ...(typeof data.webSearchDefault === 'boolean'
                  ? { webSearchDefault: data.webSearchDefault }
                  : {}),
                ...(typeof data.customInstructions === 'string'
                  ? { customInstructions: data.customInstructions }
                  : {}),
                ...(Array.isArray(data.memories) ? { memories: data.memories } : {}),
                ...(typeof data.emotionalMode === 'boolean'
                  ? { emotionalMode: data.emotionalMode }
                  : {}),
                ...(data.emotionalTone ? { emotionalTone: data.emotionalTone } : {}),
                ...(data.addressUserAs === 'sir' || data.addressUserAs === 'name'
                  ? { addressUserAs: data.addressUserAs }
                  : {}),
                ...(typeof data.chatLockPinHash === 'string' && data.chatLockPinHash
                  ? { chatLockPinHash: data.chatLockPinHash }
                  : {}),
                ...(typeof data.chatLockSecurityQuestion === 'string' && data.chatLockSecurityQuestion
                  ? { chatLockSecurityQuestion: data.chatLockSecurityQuestion }
                  : {}),
                ...(typeof data.chatLockSecurityAnswerHash === 'string' && data.chatLockSecurityAnswerHash
                  ? { chatLockSecurityAnswerHash: data.chatLockSecurityAnswerHash }
                  : {}),
              };
              onReceiveSettingsRef.current(cloudSettings);
            }
          }
          profileReadyRef.current = true;
          setSyncError(null);
          return true;
        } catch (error) {
          if (!isOnlineRef.current || isFirestoreOfflineError(error)) {
            setSyncState('offline');
            return false;
          }
          if (isTransientWatchError(error)) {
            return false;
          }
          if (isSessionExpiredError(error)) {
            try {
              await activeUser.getIdToken(true);
            } catch {
              setSyncState('error');
              setSyncError('Your sign-in session expired. Please sign in with Google again.');
              return false;
            }
          }
          try {
            handleFirestoreError(error, op, userPath);
          } catch (wrapped: unknown) {
            setSyncState('error');
            setSyncError('Unable to initialize cloud profile. Tap Sync Now to retry.');
            console.error(wrapped);
          }
          return false;
        } finally {
          ensureProfilePromiseRef.current = null;
        }
      })();

      ensureProfilePromiseRef.current = task;
      return task;
    },
    []
  );

  const uploadConversation = useCallback(
    async (activeUser: User, conv: Conversation) => {
      if (!isOnlineRef.current) {
        setSyncState('offline');
        return;
      }
      if (!profileReadyRef.current) {
        const ready = await ensureUserProfile(activeUser, settingsRef.current);
        if (!ready) return;
      }
      if (!conv.messages || conv.messages.length === 0) return;
      if (conv.messages.some((m) => m.isStreaming)) return;

    const safeId = sanitizeFirestoreId(conv.id, 'conv');
    if (inFlightUploadsRef.current.has(safeId)) return;
    inFlightUploadsRef.current.add(safeId);

    const convPath = `users/${activeUser.uid}/conversations/${safeId}`;
    const convRef = doc(db, 'users', activeUser.uid, 'conversations', safeId);

    const fields = buildCloudConversationFields({ ...conv, id: safeId }, activeUser.uid);
    let op: OperationType = OperationType.GET;

    try {
      setSyncState('syncing');
      const snap = await getDoc(convRef);
      if (!snap.exists()) {
        op = OperationType.CREATE;
        await setDoc(convRef, {
          ...fields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        op = OperationType.UPDATE;
        await updateDoc(convRef, {
          title: fields.title,
          model: fields.model,
          locked: fields.locked,
          archived: fields.archived,
          messages: fields.messages,
          clientUpdatedAt: fields.clientUpdatedAt,
          updatedAt: serverTimestamp(),
        });
      }
      syncedConvTimestampsRef.current.set(safeId, conv.updatedAt);
      setLastSyncedAt(Date.now());
      setSyncState('synced');
      setSyncError(null);
    } catch (error) {
      if (!isOnlineRef.current || isFirestoreOfflineError(error)) {
        setSyncState('offline');
        return;
      }
      if (isSessionExpiredError(error)) {
        setSyncState('error');
        setSyncError('Your session expired. Please sign in again to resume cloud sync.');
        return;
      }
      try {
        handleFirestoreError(error, op, convPath);
      } catch (wrapped: unknown) {
        setSyncState('error');
        setSyncError(
          error instanceof Error && error.message.includes('Quota exceeded')
            ? 'Daily cloud sync quota exceeded. It will reset tomorrow.'
            : 'Could not sync one of your chats to the cloud.'
        );
        console.error(wrapped);
      }
    } finally {
      inFlightUploadsRef.current.delete(safeId);
    }
    },
    [ensureUserProfile]
  );

  // Listen to Firebase Auth state and preserve cached session smoothly while offline
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextFirebaseUser) => {
      setFirebaseUser(nextFirebaseUser);
      setAuthReady(true);

      if (nextFirebaseUser) {
        const summary: CachedUserProfile = {
          uid: nextFirebaseUser.uid,
          displayName: nextFirebaseUser.displayName,
          email: nextFirebaseUser.email,
          photoURL: nextFirebaseUser.photoURL,
        };
        setCachedUser(summary);
        saveCachedUserProfile(summary);

        // Verify token health when online so expired sessions fail gracefully
        if (isOnlineRef.current) {
          void nextFirebaseUser.getIdToken(false).catch((err) => {
            if (isSessionExpiredError(err)) {
              setSyncState('error');
              setSyncError('Your Google session expired. Please sign in again.');
            }
          });
        }
      } else if (isOnlineRef.current) {
        // Only clear cached user if we are genuinely signed out while online
        setCachedUser(null);
        saveCachedUserProfile(null);
      }

      const nextUid = nextFirebaseUser?.uid ?? (!isOnlineRef.current ? cachedUser?.uid ?? null : null);
      const changed =
        prevAccountUidRef.current !== undefined && prevAccountUidRef.current !== nextUid;
      const firstHydration = prevAccountUidRef.current === undefined && nextUid !== null;
      prevAccountUidRef.current = nextUid;

      if (changed || firstHydration) {
        syncedConvTimestampsRef.current.clear();
        inFlightUploadsRef.current.clear();
        lastUploadedSettingsHashRef.current = '';
        profileReadyRef.current = false;
        ensureProfilePromiseRef.current = null;
        onAccountChangeRef.current?.(nextUid);
      }

      if (!nextFirebaseUser && isOnlineRef.current) {
        profileReadyRef.current = false;
        ensureProfilePromiseRef.current = null;
        syncedConvTimestampsRef.current.clear();
        inFlightUploadsRef.current.clear();
        lastUploadedSettingsHashRef.current = '';
        setSyncState('signed-out');
        setSyncError(null);
        setCloudChatCount(0);
      } else if (!isOnlineRef.current && nextUid) {
        setSyncState('offline');
      }

      if (isOnlineRef.current) {
        void refreshAccountUsage();
      }
    });
    return () => unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshAccountUsage]);

  // Attach real-time Firestore listeners ONLY when authenticated AND online; auto-resume on reconnect!
  useEffect(() => {
    if (!authReady) return;

    if (!effectiveOnline) {
      setSyncState(effectiveUser ? 'offline' : 'signed-out');
      return;
    }

    if (!firebaseUser) {
      setSyncState('signed-out');
      return;
    }

    let cancelled = false;
    let unsubConvs: (() => void) | null = null;
    let unsubProfile: (() => void) | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const bootstrapSync = async (attempt = 0) => {
      setSyncState('syncing');
      setSyncError(null);
      void refreshAccountUsage();
      const ready = await ensureUserProfile(firebaseUser, settingsRef.current);
      if (cancelled || !isOnlineRef.current) return;
      if (!ready) {
        const retryDelays = [3000, 8000, 20000];
        if (attempt < retryDelays.length) {
          retryTimer = setTimeout(() => {
            if (!cancelled && isOnlineRef.current) {
              void bootstrapSync(attempt + 1);
            }
          }, retryDelays[attempt]);
        }
        return;
      }

      // 1. Live settings listener for multi-device preference sync
      const userPath = `users/${firebaseUser.uid}`;
      const userRef = doc(db, 'users', firebaseUser.uid);
      unsubProfile = onSnapshot(
        userRef,
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data();
          if (!data) return;
          const cloudPartial: Partial<UserSettings> = {
            theme: data.theme === 'light' || data.theme === 'system' ? data.theme : 'dark',
            accentColor: resolveAccentColor(data.accentColor),
            ...(data.language ? { language: data.language } : {}),
            ...(data.model ? { model: data.model } : {}),
            ...(data.routingMode ? { routingMode: data.routingMode } : {}),
            ...(data.reasoningMode ? { reasoningMode: data.reasoningMode } : {}),
            ...(data.preferredProvider ? { preferredProvider: data.preferredProvider } : {}),
            ...(data.responseLength ? { responseLength: data.responseLength } : {}),
            ...(data.responseStyle ? { responseStyle: data.responseStyle } : {}),
            ...(data.learningPreference ? { learningPreference: data.learningPreference } : {}),
            ...(typeof data.memoryEnabled === 'boolean' ? { memoryEnabled: data.memoryEnabled } : {}),
            ...(typeof data.reducedMotion === 'boolean' ? { reducedMotion: data.reducedMotion } : {}),
            ...(typeof data.showProviderSwitchNotice === 'boolean'
              ? { showProviderSwitchNotice: data.showProviderSwitchNotice }
              : {}),
            ...(data.activeCharacter === 'jarvis-male' || data.activeCharacter === 'jarvis-female'
              ? { activeCharacter: data.activeCharacter }
              : {}),
            ...(typeof data.maleVoiceURI === 'string' && data.maleVoiceURI
              ? {
                  maleVoiceURI: /^elevenlabs:(KWuQEGxZQtpWhRutt6g6)$/i.test(data.maleVoiceURI)
                    ? data.maleVoiceURI
                    : 'elevenlabs:KWuQEGxZQtpWhRutt6g6',
                }
              : {}),
            ...(typeof data.femaleVoiceURI === 'string' && data.femaleVoiceURI
              ? {
                  femaleVoiceURI: /^elevenlabs:(RDWdsTU6N02BFftbIEAp|tA6LGZpsqStKtSaGiXND|NYlwgKQbTM74xpk4naVh)$/i.test(data.femaleVoiceURI)
                    ? data.femaleVoiceURI
                    : 'elevenlabs:RDWdsTU6N02BFftbIEAp',
                }
              : {}),
            ...(data.voiceTone ? { voiceTone: data.voiceTone } : {}),
            ...(typeof data.voiceRate === 'number' ? { voiceRate: data.voiceRate } : {}),
            ...(typeof data.voiceVolume === 'number' ? { voiceVolume: data.voiceVolume } : {}),
            ...(typeof data.autoSpeak === 'boolean' ? { autoSpeak: data.autoSpeak } : {}),
            ...(typeof data.webSearchDefault === 'boolean'
              ? { webSearchDefault: data.webSearchDefault }
              : {}),
            ...(typeof data.customInstructions === 'string'
              ? { customInstructions: data.customInstructions }
              : {}),
            ...(Array.isArray(data.memories) ? { memories: data.memories } : {}),
            ...(typeof data.emotionalMode === 'boolean'
              ? { emotionalMode: data.emotionalMode }
              : {}),
            ...(data.emotionalTone ? { emotionalTone: data.emotionalTone } : {}),
            ...(data.addressUserAs === 'sir' || data.addressUserAs === 'name'
              ? { addressUserAs: data.addressUserAs }
              : {}),
            ...(typeof data.chatLockPinHash === 'string' && data.chatLockPinHash
              ? { chatLockPinHash: data.chatLockPinHash }
              : {}),
          };
          lastUploadedSettingsHashRef.current = JSON.stringify(cloudPartial);
          onReceiveSettingsRef.current(cloudPartial);
        },
        (error) => {
          if (!isOnlineRef.current || isFirestoreOfflineError(error)) {
            setSyncState('offline');
            return;
          }
          if (isTransientWatchError(error)) {
            return;
          }
          try {
            handleFirestoreError(error, OperationType.GET, userPath);
          } catch (wrapped) {
            setSyncState('error');
            setSyncError('Cloud profile sync encountered an error.');
            console.error(wrapped);
          }
        }
      );

      // 2. Live conversations listener
      const convsPath = `users/${firebaseUser.uid}/conversations`;
      const convsQuery = query(
        collection(db, 'users', firebaseUser.uid, 'conversations'),
        where('userId', '==', firebaseUser.uid)
      );

      let initialUploadDone = false;
      unsubConvs = onSnapshot(
        convsQuery,
        (snapshot) => {
          const cloudConvs: Conversation[] = snapshot.docs.map((d) =>
            cloudDocToConversation({ ...d.data(), id: d.id })
          );
          setCloudChatCount(cloudConvs.length);

          for (const cc of cloudConvs) {
            syncedConvTimestampsRef.current.set(cc.id, cc.updatedAt);
          }

          const merged = mergeCloudAndLocalConversations(
            cloudConvs,
            conversationsRef.current
          );
          onReceiveConvsRef.current(merged);
          setLastSyncedAt(Date.now());
          setSyncState('synced');

          if (!initialUploadDone) {
            initialUploadDone = true;
            const cloudMap = new Map(cloudConvs.map((c) => [c.id, c.updatedAt]));
            const localUnsynced = merged.filter((lc) => {
              if (lc.messages.length === 0 || lc.messages.some((m) => m.isStreaming)) return false;
              const safeId = sanitizeFirestoreId(lc.id, 'conv');
              const cloudUpdated = cloudMap.get(safeId);
              return cloudUpdated === undefined || lc.updatedAt > cloudUpdated;
            });
            for (const lc of localUnsynced) {
              void uploadConversation(firebaseUser, lc);
            }
          }
        },
        (error) => {
          if (!isOnlineRef.current || isFirestoreOfflineError(error)) {
            setSyncState('offline');
            return;
          }
          try {
            handleFirestoreError(error, OperationType.LIST, convsPath);
          } catch (wrapped) {
            setSyncState('error');
            setSyncError('Could not load cloud chats.');
            console.error(wrapped);
          }
        }
      );
      // 3. Live Smart Memory 2.0 listener (/users/{userId}/memories)
      const memsQuery = query(
        collection(db, 'users', firebaseUser.uid, 'memories'),
        where('userId', '==', firebaseUser.uid)
      );
      let unsubMemories: (() => void) | null = null;
      unsubMemories = onSnapshot(
        memsQuery,
        (snapshot) => {
          const cloudMems: SmartMemoryItem[] = snapshot.docs
            .map((d) => cloudDocToSmartMemory({ ...d.data(), id: d.id }))
            .filter((m) => m.content.length > 0);
          const mergedMems = mergeCloudAndLocalMemories(
            cloudMems,
            settingsRef.current.smartMemories || []
          );
          if (mergedMems.length > 0) {
            onReceiveSettingsRef.current({
              smartMemories: mergedMems,
              memories: mergedMems.map((m) => m.content).slice(0, 200),
            });
          }
        },
        () => {
          // Non-blocking if memories subcollection is empty or offline
        }
      );

      unsubProfile = (() => {
        const origProfileUnsub = unsubProfile;
        return () => {
          if (origProfileUnsub) origProfileUnsub();
          if (unsubMemories) unsubMemories();
        };
      })();
    };

    void bootstrapSync(0);

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (unsubConvs) unsubConvs();
      if (unsubProfile) unsubProfile();
    };
  }, [authReady, firebaseUser, effectiveOnline, ensureUserProfile, uploadConversation, refreshAccountUsage]);

  // Auto-upload changed local conversations whenever online and streaming finishes
  useEffect(() => {
    if (!effectiveOnline || !firebaseUser || !profileReadyRef.current) return;

    const dirty = conversations.filter((conv) => {
      if (!conv.messages || conv.messages.length === 0) return false;
      if (conv.messages.some((m) => m.isStreaming)) return false;
      const safeId = sanitizeFirestoreId(conv.id, 'conv');
      const lastSynced = syncedConvTimestampsRef.current.get(safeId);
      return !lastSynced || conv.updatedAt > lastSynced;
    });

    if (dirty.length === 0) return;

    const timer = setTimeout(() => {
      for (const conv of dirty) {
        void uploadConversation(firebaseUser, conv);
      }
    }, 650);

    return () => clearTimeout(timer);
  }, [conversations, firebaseUser, effectiveOnline, uploadConversation]);

  const syncSettingsToCloud = useCallback(
    async (nextSettings: UserSettings) => {
      if (!isOnlineRef.current || !firebaseUser) {
        return;
      }
      if (!profileReadyRef.current) {
        const ready = await ensureUserProfile(firebaseUser, nextSettings);
        if (!ready) return;
      }
      const userPath = `users/${firebaseUser.uid}`;
      const userRef = doc(db, 'users', firebaseUser.uid);
      const fields = buildCloudUserProfileFields(firebaseUser, nextSettings);
      const hash = JSON.stringify(fields);
      if (hash === lastUploadedSettingsHashRef.current) return;

      const writeProfileFromSnap = async (snap: Awaited<ReturnType<typeof getDoc>>) => {
        if (!snap.exists()) {
          await setDoc(userRef, {
            ...fields,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          return;
        }
        const existingData = (snap.data() || {}) as Record<string, unknown>;
        const existingKeys = Object.keys(existingData);
        const hasUnknownLegacyKey = existingKeys.some((k) => !USER_PROFILE_ALLOWED_KEYS.has(k));
        const hasValidCreatedAt = existingData.createdAt instanceof Timestamp;
        const hasInvalidAppMode =
          'appMode' in existingData &&
          existingData.appMode !== 'chat' &&
          existingData.appMode !== 'conversation';
        const hasInvalidUid = existingData.uid !== firebaseUser.uid;

        if (hasUnknownLegacyKey || !hasValidCreatedAt || hasInvalidAppMode || hasInvalidUid) {
          await setDoc(userRef, {
            ...fields,
            createdAt: hasValidCreatedAt ? existingData.createdAt : serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          return;
        }

        const { uid: _uid, ...updatable } = fields;
        await updateDoc(userRef, {
          ...updatable,
          updatedAt: serverTimestamp(),
        });
      };

      try {
        setSyncState('syncing');
        const snap = await getDoc(userRef);
        await writeProfileFromSnap(snap);
        lastUploadedSettingsHashRef.current = hash;
        setLastSyncedAt(Date.now());
        setSyncState('synced');
      } catch (error) {
        if (!isOnlineRef.current || isFirestoreOfflineError(error)) {
          setSyncState('offline');
          return;
        }
        const errCode = String((error as { code?: string })?.code || '').toLowerCase();
        const errMsg = String((error as { message?: string })?.message || '');
        if (errCode === 'permission-denied' || /insufficient permissions/i.test(errMsg)) {
          try {
            const freshSnap = await getDocFromServer(userRef);
            if (!freshSnap.exists()) {
              await setDoc(userRef, {
                ...fields,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            } else {
              const serverData = (freshSnap.data() || {}) as Record<string, unknown>;
              const hasValidServerCreatedAt = serverData.createdAt instanceof Timestamp;
              await setDoc(userRef, {
                ...fields,
                createdAt: hasValidServerCreatedAt ? serverData.createdAt : serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
            lastUploadedSettingsHashRef.current = hash;
            setLastSyncedAt(Date.now());
            setSyncState('synced');
            setSyncError(null);
            return;
          } catch (retryError) {
            error = retryError;
          }
        }
        try {
          handleFirestoreError(error, OperationType.UPDATE, userPath);
        } catch (wrapped) {
          setSyncState('error');
          setSyncError('Failed to save settings to cloud.');
          console.error(wrapped);
        }
      }
    },
    [firebaseUser, ensureUserProfile]
  );

  const deleteCloudConversation = useCallback(
    async (convId: string) => {
      if (!isOnlineRef.current || !firebaseUser) {
        return;
      }
      if (!profileReadyRef.current) {
        const ready = await ensureUserProfile(firebaseUser, settingsRef.current);
        if (!ready) return;
      }
      const safeId = sanitizeFirestoreId(convId, 'conv');
      const convPath = `users/${firebaseUser.uid}/conversations/${safeId}`;
      try {
        await deleteDoc(doc(db, 'users', firebaseUser.uid, 'conversations', safeId));
        syncedConvTimestampsRef.current.delete(safeId);
      } catch (error) {
        if (!isOnlineRef.current || isFirestoreOfflineError(error)) {
          setSyncState('offline');
          return;
        }
        try {
          handleFirestoreError(error, OperationType.DELETE, convPath);
        } catch (wrapped) {
          console.error(wrapped);
        }
      }
    },
    [firebaseUser, ensureUserProfile]
  );

  const deleteAllCloudConversations = useCallback(
    async (ids: string[]) => {
      if (!isOnlineRef.current || !firebaseUser) {
        return;
      }
      await Promise.all(ids.map((id) => deleteCloudConversation(id)));
    },
    [firebaseUser, deleteCloudConversation]
  );

  const upsertCloudMemory = useCallback(
    async (mem: SmartMemoryItem) => {
      if (!isOnlineRef.current || !firebaseUser) return;
      if (!profileReadyRef.current) {
        const ready = await ensureUserProfile(firebaseUser, settingsRef.current);
        if (!ready) return;
      }
      const safeId = sanitizeFirestoreId(mem.id, 'mem');
      const memRef = doc(db, 'users', firebaseUser.uid, 'memories', safeId);
      const fields = buildCloudMemoryFields({ ...mem, id: safeId }, firebaseUser.uid);
      try {
        const snap = await getDoc(memRef);
        if (!snap.exists()) {
          await setDoc(memRef, {
            ...fields,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(memRef, {
            content: fields.content,
            category: fields.category,
            pinned: fields.pinned,
            autoExtracted: fields.autoExtracted,
            clientUpdatedAt: fields.clientUpdatedAt,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        if (!isOnlineRef.current || isFirestoreOfflineError(error)) return;
        console.warn('Smart memory cloud sync note:', error);
      }
    },
    [firebaseUser, ensureUserProfile]
  );

  const deleteCloudMemory = useCallback(
    async (memId: string) => {
      if (!isOnlineRef.current || !firebaseUser) return;
      if (!profileReadyRef.current) {
        const ready = await ensureUserProfile(firebaseUser, settingsRef.current);
        if (!ready) return;
      }
      const safeId = sanitizeFirestoreId(memId, 'mem');
      try {
        await deleteDoc(doc(db, 'users', firebaseUser.uid, 'memories', safeId));
      } catch (error) {
        if (!isOnlineRef.current || isFirestoreOfflineError(error)) return;
        console.warn('Smart memory cloud delete note:', error);
      }
    },
    [firebaseUser, ensureUserProfile]
  );

  const syncNow = useCallback(async () => {
    if (!isOnlineRef.current) {
      setSyncState('offline');
      setSyncError('You are offline. Sync will resume automatically once connected.');
      return;
    }
    if (!firebaseUser) return;
    setSyncState('syncing');
    setSyncError(null);
    if (!profileReadyRef.current) {
      const ready = await ensureUserProfile(firebaseUser, settingsRef.current);
      if (!ready) return;
    }
    await syncSettingsToCloud(settingsRef.current);
    const localMems = settingsRef.current.smartMemories || [];
    if (localMems.length > 0) {
      await Promise.all(localMems.slice(0, 200).map((m) => upsertCloudMemory(m)));
    }
    const validConvs = conversationsRef.current.filter(
      (c) => c.messages.length > 0 && !c.messages.some((m) => m.isStreaming)
    );
    await Promise.all(validConvs.map((c) => uploadConversation(firebaseUser, c)));
    setLastSyncedAt(Date.now());
    setSyncState('synced');
  }, [firebaseUser, ensureUserProfile, syncSettingsToCloud, upsertCloudMemory, uploadConversation]);

  const hydrateSignedInUser = useCallback((signedInUser: User) => {
    const summary: CachedUserProfile = {
      uid: signedInUser.uid,
      displayName: signedInUser.displayName,
      email: signedInUser.email,
      photoURL: signedInUser.photoURL,
    };
    setFirebaseUser(signedInUser);
    setAuthReady(true);
    setCachedUser(summary);
    saveCachedUserProfile(summary);
    setSyncError(null);

    if (prevAccountUidRef.current !== signedInUser.uid) {
      prevAccountUidRef.current = signedInUser.uid;
      syncedConvTimestampsRef.current.clear();
      inFlightUploadsRef.current.clear();
      lastUploadedSettingsHashRef.current = '';
      profileReadyRef.current = false;
      ensureProfilePromiseRef.current = null;
      onAccountChangeRef.current?.(signedInUser.uid);
    }
    void refreshAccountUsage();
  }, [refreshAccountUsage]);

  const formatGoogleAuthError = useCallback((err: any, fallback: string): string | null => {
    const code = String(err?.code || '');
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return null;
    }
    if (code === 'auth/popup-blocked') {
      return 'Sign-in popup was blocked by your browser. Please allow popups and try again.';
    }
    if (code === 'auth/unauthorized-domain') {
      return 'Domain not authorized in Firebase Console → Authentication → Settings → Authorized domains (add appassets.androidplatform.net for Android APK).';
    }
    if (code === 'auth/invalid-credential') {
      return 'Firebase rejected the Google ID token (auth/invalid-credential). Check Firebase Auth Google Web Client ID & Android SHA-1.';
    }
    if (code === 'auth/operation-not-allowed') {
      return 'Google Sign-In is not enabled in Firebase Authentication settings.';
    }
    if (code === 'auth/network-request-failed') {
      return 'Network error while signing in. Check your internet connection and try again.';
    }
    const rawMsg = typeof err?.message === 'string' && err.message.trim() ? err.message.trim() : fallback;
    return code ? `${rawMsg} (${code})` : rawMsg;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (!isOnlineRef.current) {
      setSyncError('Connect to the internet to sign in with Google.');
      return;
    }
    setAuthBusy(true);
    setSyncError(null);
    try {
      await setFirestoreNetworkEnabled(true);
      const userCred = await signInWithGoogleSmart();
      if (userCred?.user) {
        hydrateSignedInUser(userCred.user);
        window.NovaAndroidBridge?.showToast?.(
          `Signed in as ${userCred.user.displayName || userCred.user.email || 'Google Account'}`
        );
      }
    } catch (err: any) {
      const msg = formatGoogleAuthError(err, 'Google sign-in failed. Please try again.');
      setSyncError(msg);
      if (msg) {
        window.NovaAndroidBridge?.showToast?.(msg);
      }
    } finally {
      setAuthBusy(false);
    }
  }, [hydrateSignedInUser, formatGoogleAuthError]);

  const signOut = useCallback(async () => {
    setAuthBusy(true);
    setSyncError(null);
    try {
      setCachedUser(null);
      saveCachedUserProfile(null);
      window.NovaAndroidBridge?.signOutNative?.();
      await firebaseSignOut(auth);
    } catch (err: any) {
      setSyncError(err?.message || 'Could not log out right now.');
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const switchAccount = useCallback(async () => {
    if (!isOnlineRef.current) {
      setSyncError('Connect to the internet to switch Google accounts.');
      return;
    }
    setAuthBusy(true);
    setSyncError(null);
    try {
      setCachedUser(null);
      saveCachedUserProfile(null);
      window.NovaAndroidBridge?.signOutNative?.();
      await firebaseSignOut(auth);
      await setFirestoreNetworkEnabled(true);
      const userCred = await signInWithGoogleSmart();
      if (userCred?.user) {
        hydrateSignedInUser(userCred.user);
        window.NovaAndroidBridge?.showToast?.(
          `Switched account to ${userCred.user.displayName || userCred.user.email || 'Google Account'}`
        );
      }
    } catch (err: any) {
      const msg = formatGoogleAuthError(err, 'Could not switch accounts right now.');
      setSyncError(msg);
      if (msg) {
        window.NovaAndroidBridge?.showToast?.(msg);
      }
    } finally {
      setAuthBusy(false);
    }
  }, [hydrateSignedInUser, formatGoogleAuthError]);

  return {
    user: effectiveUser,
    authReady,
    authBusy,
    syncState,
    syncError,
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
  };
}
