import { useState, useEffect, useRef, useCallback } from 'react';
import { classifySpeechError, combineSpeechTranscript } from '../utils/inputHelpers.ts';
import { getAuthHeaders } from '../firebase.ts';
import { apiUrl } from '../utils/apiBase.ts';
import { CharacterId, LipSyncFrame, SILENT_LIP_SYNC } from '../types/character.ts';
import {
  STUDIO_BOY_VOICES,
  STUDIO_GIRL_VOICES,
  getStudioVoiceDisplayLabel,
  normalizeStudioVoiceURIForCharacter,
} from '../utils/studioVoices.ts';
import { splitTextForSpeech } from '../utils/speechChunker.ts';

export type PlaybackState = 'idle' | 'loading' | 'playing' | 'paused';

export interface VerifiedVoice {
  id: string;
  name: string;
  lang: string;
  isFemale: boolean;
  isNeural: boolean;
  provider: 'gemini' | 'browser' | 'edge';
  voiceURI?: string;
}

export function detectLanguage(text: string): 'hi' | 'hinglish' | 'en' {
  if (!text) return 'en';
  if (/[\u0900-\u097F]/.test(text)) {
    return 'hi';
  }
  const hinglishTokens =
    /\b(kya|hai|hain|batao|kaise|kaisa|kaisi|haan|nahi|mera|meri|mere|mujhe|hum|aap|tum|theek|shukriya|dost|namaste|achha|accha|karo|karna|raha|rahi|samajh|suno|bhai|bolo|khol|bana|likho)\b/i;
  if (hinglishTokens.test(text)) {
    return 'hinglish';
  }
  return 'en';
}

function selectSupportedRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve((reader.result as string) || '');
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function base64ToObjectUrl(base64: string, mimeType: string): { url: string; isObjectUrl: boolean } {
  try {
    if (typeof atob === 'function' && typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const binary = atob(base64);
      const len = binary.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
      return { url: URL.createObjectURL(blob), isObjectUrl: true };
    }
  } catch {
    // Fallback to inline data URI if Blob decoding is unavailable
  }
  return { url: `data:${mimeType || 'audio/wav'};base64,${base64}`, isObjectUrl: false };
}

export function getVoiceDisplayLabel(characterId?: CharacterId, voiceURI?: string): string {
  return getStudioVoiceDisplayLabel(characterId, voiceURI);
}

function resolveRequestedVoiceURI(characterId: CharacterId, requestedURI?: string): string {
  return normalizeStudioVoiceURIForCharacter(characterId, requestedURI);
}

function isServerTtsGenderMismatch(characterId: CharacterId, data: any): boolean {
  const isMaleRequested = characterId === 'jarvis-male';
  const serverGender = typeof data?.gender === 'string' ? data.gender.toLowerCase() : '';
  if (isMaleRequested) {
    if (serverGender === 'male') return false;
    if (serverGender === 'female') return true;
    const voiceLabel = String(data?.voice || '').trim();
    if (!voiceLabel) return true;
    if (/\b(nova|sweet|meera|tara|diya|zoya|ananya|swara|neerja|girl|female|aoede|sulafat|leda|kore|zephyr)\b/i.test(voiceLabel)) {
      return true;
    }
    const confirmedMale = /\b(samar|arjun|rohan|vikram|kabir|aarav|boy|male|madhur|prabhat|charon|orus|alnilam|fenrir|puck|jarvis)\b/i.test(
      voiceLabel
    );
    return !confirmedMale;
  }
  if (serverGender === 'male') return true;
  return false;
}

export function useSpeech(options?: {
  language?: string;
  characterId?: CharacterId;
  emotion?: string;
  getEmotion?: () => string;
  voiceURI?: string;
  voiceTone?: string;
  rate?: number;
  pitch?: number;
  volume?: number;
  preferNeuralVoice?: boolean;
  autoVoicePrecision?: boolean;
  isOnline?: boolean;
  onTranscriptComplete?: (transcript: string) => void;
  onEmptyTranscript?: () => void;
}) {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [playbackState, setPlaybackState] = useState<PlaybackState>('idle');
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
  const [speechSupported, setSpeechSupported] = useState({ stt: false, tts: false });
  const [speechError, setSpeechError] = useState<string | null>(null);

  const [verifiedVoices, setVerifiedVoices] = useState<VerifiedVoice[]>([]);
  const [activeVoiceName, setActiveVoiceName] = useState<string>(() =>
    getVoiceDisplayLabel(options?.characterId, options?.voiceURI)
  );

  useEffect(() => {
    setActiveVoiceName(getVoiceDisplayLabel(options?.characterId, options?.voiceURI));
  }, [options?.characterId, options?.voiceURI]);

  // Audio playback & background keep-alive refs
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const freqBufferRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const wakeLockRef = useRef<any>(null);
  const playbackStateRef = useRef<PlaybackState>('idle');
  playbackStateRef.current = playbackState;

  // Silent MediaRecorder + Web Audio VAD capture refs (zero Android SpeechRecognizer 'tilic' chime!)
  const isListeningRef = useRef<boolean>(false);
  isListeningRef.current = isListening;
  const micStreamRef = useRef<MediaStream | null>(null);
  const micAudioCtxRef = useRef<AudioContext | null>(null);
  const micLevelRef = useRef<number>(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const vadTimerRef = useRef<any>(null);
  const maxCaptureTimerRef = useRef<any>(null);
  const captureCancelledRef = useRef<boolean>(false);
  const speechDetectedRef = useRef<boolean>(false);
  const speechFramesRef = useRef<number>(0);
  const lastSpeechAtRef = useRef<number>(0);
  const captureStartedAtRef = useRef<number>(0);
  const listenSeqRef = useRef<number>(0);
  const noiseFloorRef = useRef<number>(0.004);
  const audioUnlockedRef = useRef<boolean>(false);

  const onCompleteRef = useRef(options?.onTranscriptComplete);
  onCompleteRef.current = options?.onTranscriptComplete;
  const onEmptyTranscriptRef = useRef(options?.onEmptyTranscript);
  onEmptyTranscriptRef.current = options?.onEmptyTranscript;
  const languageRef = useRef(options?.language);
  languageRef.current = options?.language;
  const isOnlineOptionRef = useRef<boolean | undefined>(options?.isOnline);
  isOnlineOptionRef.current = options?.isOnline;
  const currentEndCallbackRef = useRef<(() => void) | null>(null);

  // Streaming sentence-by-sentence TTS queue refs (parallel lookahead pre-fetching for near-instant voice replies!)
  type PreparedAudioResult =
    | { kind: 'audio'; src: string; isObjectUrl: boolean; voice: string }
    | { kind: 'browser'; text: string; lang: 'hi' | 'hinglish' | 'en' }
    | { kind: 'skip' };

  interface SpeechQueueItem {
    text: string;
    promise: Promise<PreparedAudioResult> | null;
  }

  const speechGenRef = useRef<number>(0);
  const activeTtsControllersRef = useRef<Set<AbortController>>(new Set());
  const managedBlobUrlsRef = useRef<Set<string>>(new Set());
  const speechQueueRef = useRef<SpeechQueueItem[]>([]);
  const streamActiveRef = useRef<boolean>(false);
  const streamEndedRef = useRef<boolean>(false);
  const streamPlayingRef = useRef<boolean>(false);
  const streamOnDoneRef = useRef<(() => void) | null>(null);
  const streamOverrideRef = useRef<{
    characterId?: CharacterId;
    voiceURI?: string;
    voiceTone?: string;
  } | null>(null);
  const ttsInFlightRef = useRef<boolean>(false);
  const streamBackupOnlyRef = useRef<boolean>(false);
  const isPausedRef = useRef<boolean>(false);
  const resumeQueueWaiterRef = useRef<(() => void) | null>(null);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const nativeTtsSessionRef = useRef<number>(0);

  const rate = options?.rate ?? 1.0;
  const pitch = options?.pitch ?? 1.0;
  const volume = options?.volume ?? 1.0;
  const preferNeural = options?.preferNeuralVoice ?? true;
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const preferNeuralRef = useRef(preferNeural);
  preferNeuralRef.current = preferNeural;
  const autoVoicePrecisionRef = useRef<boolean>(options?.autoVoicePrecision !== false);
  autoVoicePrecisionRef.current = options?.autoVoicePrecision !== false;
  const voiceURIRef = useRef(options?.voiceURI);
  voiceURIRef.current = options?.voiceURI;
  const voiceToneRef = useRef(options?.voiceTone);
  voiceToneRef.current = options?.voiceTone;
  const characterIdRef = useRef<CharacterId>(options?.characterId || 'jarvis-female');
  characterIdRef.current = options?.characterId || 'jarvis-female';
  const emotionRef = useRef<string>(options?.emotion || 'calm');
  emotionRef.current = options?.emotion || 'calm';
  const getEmotionRef = useRef<(() => string) | undefined>(options?.getEmotion);
  getEmotionRef.current = options?.getEmotion;
  const resolveCurrentEmotion = () => getEmotionRef.current?.() || emotionRef.current || 'calm';

  // Browser TTS boundary lip-sync state (tracks live syllable pulse when using native speechSynthesis)
  const browserBoundaryPulseRef = useRef<{
    timestamp: number;
    openness: number;
    roundness: number;
    wideness: number;
  }>({ timestamp: 0, openness: 0, roundness: 0, wideness: 0 });

  const teardownSilentCapture = useCallback(() => {
    if (vadTimerRef.current) {
      clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    if (maxCaptureTimerRef.current) {
      clearTimeout(maxCaptureTimerRef.current);
      maxCaptureTimerRef.current = null;
    }
    if (recorderRef.current) {
      try {
        recorderRef.current.ondataavailable = null;
        recorderRef.current.onstop = null;
        recorderRef.current.onerror = null;
        if (recorderRef.current.state !== 'inactive') {
          recorderRef.current.stop();
        }
      } catch {}
      recorderRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (micAudioCtxRef.current) {
      micAudioCtxRef.current.close().catch(() => {});
      micAudioCtxRef.current = null;
    }
    micLevelRef.current = 0;
  }, []);

  // Initialize Voices & Audio Element
  useEffect(() => {
    const hasSTT =
      typeof navigator !== 'undefined' &&
      !!navigator.mediaDevices?.getUserMedia &&
      typeof MediaRecorder !== 'undefined';
    const hasTTS = typeof window !== 'undefined' && 'speechSynthesis' in window;

    setSpeechSupported({ stt: hasSTT, tts: hasTTS });

    const updateVerifiedVoices = () => {
      const voiceList: VerifiedVoice[] = [
        ...STUDIO_BOY_VOICES.map((v) => ({
          id: v.uri,
          name: v.settingsListName,
          lang: 'multilingual',
          isFemale: false,
          isNeural: true,
          provider: 'gemini' as const,
          voiceURI: v.uri,
        })),
        ...STUDIO_GIRL_VOICES.map((v) => ({
          id: v.uri,
          name: v.settingsListName,
          lang: 'multilingual',
          isFemale: true,
          isNeural: true,
          provider: 'gemini' as const,
          voiceURI: v.uri,
        })),
      ];

      if (hasTTS) {
        const browserVoices = window.speechSynthesis.getVoices();
        for (const v of browserVoices) {
          const lowerName = v.name.toLowerCase();
          const isExplicitMale =
            /\b(male|man|ravi|hemant|david|mark|george|daniel|alex|arthur|guy|andrew|ryan|james|matthew|chris|brian)\b/i.test(
              lowerName
            );
          const isFemale =
            !isExplicitMale &&
            (lowerName.includes('female') ||
              lowerName.includes('samantha') ||
              lowerName.includes('victoria') ||
              lowerName.includes('zira') ||
              lowerName.includes('karen') ||
              lowerName.includes('moira') ||
              lowerName.includes('tessa') ||
              lowerName.includes('emma') ||
              lowerName.includes('jenny') ||
              lowerName.includes('aria') ||
              lowerName.includes('ava') ||
              lowerName.includes('susan') ||
              lowerName.includes('hazel'));

          const isNeural =
            lowerName.includes('natural') ||
            lowerName.includes('neural') ||
            lowerName.includes('google') ||
            lowerName.includes('online');

          voiceList.push({
            id: `browser-${v.voiceURI || v.name}-${v.lang}`,
            name: `${v.name} (${v.lang})`,
            lang: v.lang,
            isFemale,
            isNeural,
            provider: 'browser',
            voiceURI: v.voiceURI,
          });
        }
      }

      setVerifiedVoices(voiceList);
    };

    updateVerifiedVoices();
    if (hasTTS) {
      window.speechSynthesis.onvoiceschanged = updateVerifiedVoices;
    }

    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    (audio as any).playsInline = true;
    audioRef.current = audio;

    audio.onended = () => {
      if (currentEndCallbackRef.current) {
        const cb = currentEndCallbackRef.current;
        currentEndCallbackRef.current = null;
        cb();
        return;
      }
      setPlaybackState('idle');
      setActiveMessageId(null);
    };

    audio.onerror = (e) => {
      console.warn('Audio element error:', e);
      if (currentEndCallbackRef.current) {
        const cb = currentEndCallbackRef.current;
        currentEndCallbackRef.current = null;
        cb();
        return;
      }
      setPlaybackState('idle');
      setActiveMessageId(null);
    };

    return () => {
      speechGenRef.current += 1;
      for (const ctrl of activeTtsControllersRef.current) {
        try {
          ctrl.abort();
        } catch {}
      }
      activeTtsControllersRef.current.clear();
      captureCancelledRef.current = true;
      teardownSilentCapture();
      if (wakeLockRef.current) {
        wakeLockRef.current.release?.().catch(() => {});
        wakeLockRef.current = null;
      }
      try {
        (window as any).NovaAndroidBridge?.setBackgroundSpeakMode?.(false);
      } catch {}
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
      for (const blobUrl of managedBlobUrlsRef.current) {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {}
      }
      managedBlobUrlsRef.current.clear();
      if (audioCtxRef.current) {
        try {
          audioCtxRef.current.close();
        } catch {}
      }
      if (hasTTS && window.speechSynthesis.speaking) {
        window.speechSynthesis.cancel();
      }
    };
  }, [teardownSilentCapture]);

  // Background Speak Mode: Keep HTMLAudioElement wired directly to the native OS media output
  // (NEVER route <audio> through AudioContext.createMediaElementSource, which Chrome/Android suspends and mutes when backgrounded or screen-locked!).
  const ensureAudioAnalyser = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = false;
  }, []);

  // Unlock HTMLAudioElement & Web Audio synchronously during user gesture WITHOUT touching active audioRef.current
  const unlockAudioPlayback = useCallback(() => {
    try {
      if (typeof window === 'undefined') return;
      const AudioContextCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioContextCtor) {
        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioContextCtor();
        }
        if (audioCtxRef.current.state === 'suspended') {
          audioCtxRef.current.resume().catch(() => {});
        }
      }
      if (!audioUnlockedRef.current) {
        audioUnlockedRef.current = true;
        // Ephemeral 1-sample silent WAV unlocks mobile Chrome/WebView media autoplay without disturbing audioRef.current
        const silentWav =
          'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
        const probe = new Audio(silentWav);
        probe.muted = true;
        const p = probe.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            probe.pause();
            probe.src = '';
          }).catch(() => {
            audioUnlockedRef.current = false;
          });
        }
      }
    } catch {
      // Safe no-op
    }
  }, []);

  // Automatically unlock audio on the user's very first tap/click/key anywhere in the app
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleFirstGesture = () => {
      unlockAudioPlayback();
    };
    window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
    window.addEventListener('touchstart', handleFirstGesture, { passive: true });
    window.addEventListener('keydown', handleFirstGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('touchstart', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };
  }, [unlockAudioPlayback]);

  // Returns normalized 0..1 live voice amplitude (both while AI speaks AND while user speaks into Mic)
  const getAudioLevel = useCallback((): number => {
    if (isListeningRef.current) {
      return micLevelRef.current;
    }

    if (playbackStateRef.current !== 'playing') {
      return 0;
    }

    if (analyserRef.current && freqBufferRef.current && audioRef.current && !audioRef.current.paused) {
      analyserRef.current.getByteFrequencyData(freqBufferRef.current);
      let sum = 0;
      const bins = Math.min(24, freqBufferRef.current.length);
      for (let i = 1; i < bins; i++) {
        sum += freqBufferRef.current[i];
      }
      const avg = sum / Math.max(1, bins - 1);
      const normalized = Math.min(1, avg / 110);
      if (normalized > 0.02) {
        return normalized;
      }
    }

    const now = performance.now() / 1000;
    const cadence =
      0.42 + 0.3 * Math.sin(now * 11.5) + 0.2 * Math.sin(now * 5.7) + 0.08 * Math.cos(now * 19);
    return Math.max(0.08, Math.min(0.92, cadence));
  }, []);

  /**
   * Real-time audio-synchronized Lip-Sync viseme extractor:
   * - Uses Web Audio FFT multi-band formant energy when playing Edge Neural TTS audio.
   * - Uses SpeechSynthesis onboundary syllable bursts + natural cadence during browser TTS fallback.
   */
  const getLipSyncFrame = useCallback((): LipSyncFrame => {
    if (playbackStateRef.current !== 'playing') {
      return SILENT_LIP_SYNC;
    }

    // 1. Live Web Audio FFT analysis on active <audio> playback
    if (analyserRef.current && freqBufferRef.current && audioRef.current && !audioRef.current.paused) {
      analyserRef.current.getByteFrequencyData(freqBufferRef.current);
      const buf = freqBufferRef.current;
      const len = buf.length;
      if (len >= 16) {
        // Low vocal fundamental / jaw energy (bins 1..5)
        let lowSum = 0;
        for (let i = 1; i <= 5; i++) lowSum += buf[i];
        // Mid vocal formant / vowel openness (bins 6..15)
        let midSum = 0;
        for (let i = 6; i <= 15; i++) midSum += buf[i];
        // High consonant / sibilant articulation (bins 16..32)
        const hiEnd = Math.min(len - 1, 32);
        let highSum = 0;
        for (let i = 16; i <= hiEnd; i++) highSum += buf[i];

        const low = Math.min(1, lowSum / (5 * 140));
        const mid = Math.min(1, midSum / (10 * 125));
        const high = Math.min(1, highSum / (Math.max(1, hiEnd - 15) * 95));
        const level = Math.min(1, low * 0.45 + mid * 0.42 + high * 0.13);

        if (level > 0.025) {
          const jawOpen = Math.min(1, Math.pow(low * 0.62 + mid * 0.48, 0.88) * 1.18);
          const mouthWide = Math.min(1, Math.max(0, mid * 0.65 + high * 0.45 - low * 0.15));
          const mouthRound = Math.min(1, Math.max(0, low * 0.85 - high * 0.45));
          return {
            level,
            jawOpen,
            mouthWide,
            mouthRound,
            energyHigh: high,
            active: true,
          };
        }
      }
    }

    // 2. Browser speechSynthesis fallback: syllable-synchronized boundary decay
    const nowMs = performance.now();
    const pulse = browserBoundaryPulseRef.current;
    const elapsedSinceWord = (nowMs - pulse.timestamp) / 1000;
    const nowSec = nowMs / 1000;

    if (elapsedSinceWord < 0.45 && pulse.openness > 0.05) {
      const env = Math.max(0, 1 - elapsedSinceWord / 0.45);
      const syllableWave = 0.65 + 0.35 * Math.sin(nowSec * 16.5);
      const jawOpen = Math.min(1, pulse.openness * env * syllableWave);
      return {
        level: Math.min(1, jawOpen * 0.92),
        jawOpen,
        mouthWide: pulse.wideness * env,
        mouthRound: pulse.roundness * env,
        energyHigh: Math.min(1, Math.abs(Math.cos(nowSec * 21)) * env * 0.7),
        active: true,
      };
    }

    // Smooth conversational cadence when audio element hasn't reported FFT bins yet
    const syllable = Math.max(0, Math.sin(nowSec * 12.2) * 0.55 + Math.sin(nowSec * 6.8) * 0.3 + 0.38);
    return {
      level: Math.min(0.88, syllable),
      jawOpen: Math.min(0.85, syllable * 0.92),
      mouthWide: 0.25 + 0.25 * Math.sin(nowSec * 7.4),
      mouthRound: Math.max(0, 0.3 * Math.cos(nowSec * 5.2)),
      energyHigh: 0.3 + 0.25 * Math.abs(Math.sin(nowSec * 15)),
      active: true,
    };
  }, []);

  const speakWithBrowserNative = useCallback(
    (
      text: string,
      targetLang: 'hi' | 'hinglish' | 'en',
      onEnd?: () => void,
      overrideCharacterId?: CharacterId,
      overrideVoiceURI?: string
    ) => {
      const activeChar = overrideCharacterId || characterIdRef.current;
      const isMale = activeChar === 'jarvis-male';

      // Priority A (Android APK): Chain safe chunks through native Android offline TextToSpeech
      // so replies longer than TextToSpeech.getMaxSpeechInputLength() (~4000 chars) never clip.
      if (typeof window !== 'undefined') {
        const bridge = (window as any).NovaAndroidBridge;
        if (bridge && typeof bridge.speakOffline === 'function') {
          try {
            const langTag = targetLang === 'en' ? 'en-US' : 'hi-IN';
            const nativeChunks = splitTextForSpeech(text, {
              firstChunkMaxChars: 900,
              maxChunkChars: 1400,
            });
            const chunksToSpeak = nativeChunks.length > 0 ? nativeChunks : [text];
            const nativeSessionId = ++nativeTtsSessionRef.current;
            const genAtStart = speechGenRef.current;
            let nativeIdx = 0;

            const finishNative = () => {
              if (nativeSessionId !== nativeTtsSessionRef.current || genAtStart !== speechGenRef.current) {
                return;
              }
              setPlaybackState('idle');
              setActiveMessageId(null);
              if (onEnd) onEnd();
            };

            const speakNextNativeChunk = (): boolean => {
              if (nativeSessionId !== nativeTtsSessionRef.current || genAtStart !== speechGenRef.current) {
                return false;
              }
              if (nativeIdx >= chunksToSpeak.length) {
                finishNative();
                return true;
              }
              const chunk = chunksToSpeak[nativeIdx++];
              return Boolean(bridge.speakOffline(chunk, langTag, rate, pitch, !isMale));
            };

            (window as any).__onNovaNativeTtsStart = () => {
              if (nativeSessionId !== nativeTtsSessionRef.current || genAtStart !== speechGenRef.current) return;
              setPlaybackState('playing');
            };
            (window as any).__onNovaNativeTtsEnd = () => {
              if (nativeSessionId !== nativeTtsSessionRef.current || genAtStart !== speechGenRef.current) return;
              if (nativeIdx < chunksToSpeak.length) {
                const ok = speakNextNativeChunk();
                if (!ok) finishNative();
                return;
              }
              finishNative();
            };
            (window as any).__onNovaNativeTtsError = () => {
              if (nativeSessionId !== nativeTtsSessionRef.current || genAtStart !== speechGenRef.current) return;
              if (nativeIdx < chunksToSpeak.length) {
                const ok = speakNextNativeChunk();
                if (!ok) finishNative();
                return;
              }
              finishNative();
            };

            setActiveVoiceName(getVoiceDisplayLabel(activeChar, overrideVoiceURI || voiceURIRef.current));
            const started = speakNextNativeChunk();
            if (started) {
              setPlaybackState('playing');
              return;
            }
          } catch {
            // Fall through to Web SpeechSynthesis
          }
        }
      }

      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setSpeechError('Text-to-speech is not supported on this browser.');
        setPlaybackState('idle');
        if (onEnd) onEnd();
        return;
      }

      window.speechSynthesis.cancel();
      const allVoices = window.speechSynthesis.getVoices();
      const maleMatcher = (v: SpeechSynthesisVoice) =>
        /\b(male|man|ravi|hemant|david|mark|george|daniel|alex|guy|andrew|ryan|james|matthew|chris|brian)\b/i.test(
          v.name
        );
      const isHarshIndianIvr = (v: SpeechSynthesisVoice) =>
        /\b(swara|neerja|heera|kalpana|veena|leena|lekha)\b/i.test(v.name) ||
        /hi-in|en-in/i.test(v.lang);
      const femaleMatcher = (v: SpeechSynthesisVoice) =>
        !maleMatcher(v) &&
        !isHarshIndianIvr(v) &&
        /\b(female|woman|ava|emma|jenny|aria|samantha|zira|victoria|karen|moira|tessa|susan|hazel)\b/i.test(
          v.name
        );

      let chosenVoice: SpeechSynthesisVoice | undefined;
      const requestedURI = overrideVoiceURI || options?.voiceURI;

      if (requestedURI) {
        const candidate = allVoices.find((v) => v.voiceURI === requestedURI);
        if (candidate) {
          const wrongGender =
            (isMale && femaleMatcher(candidate)) || (!isMale && maleMatcher(candidate));
          if (!wrongGender && !isHarshIndianIvr(candidate)) {
            chosenVoice = candidate;
          }
        }
      }

      if (!chosenVoice) {
        chosenVoice =
          allVoices.find(
            (v) =>
              /multilingual|natural/i.test(v.name) &&
              (isMale ? maleMatcher(v) : femaleMatcher(v))
          ) ||
          allVoices.find((v) => v.lang.startsWith('en') && (isMale ? maleMatcher(v) : femaleMatcher(v))) ||
          allVoices.find((v) => !isHarshIndianIvr(v) && (isMale ? maleMatcher(v) : femaleMatcher(v))) ||
          allVoices.find((v) => v.lang.startsWith('en') && !isHarshIndianIvr(v)) ||
          allVoices.find((v) => v.lang.startsWith('en'));
      }

      const matchedExplicitGender = chosenVoice
        ? isMale
          ? maleMatcher(chosenVoice)
          : femaleMatcher(chosenVoice)
        : false;

      const resolvedPitch = isMale
        ? matchedExplicitGender
          ? Math.max(0.78, pitch * 0.92)
          : Math.max(0.7, pitch * 0.78)
        : matchedExplicitGender
        ? Math.min(1.16, pitch * 1.04)
        : Math.min(1.24, pitch * 1.12);

      setActiveVoiceName(
        chosenVoice
          ? `${chosenVoice.name}`
          : isMale
          ? 'Jarvis · Device Voice'
          : 'Xenosh · Device Voice'
      );

      // Split long text into strict <= 165-char sentence/clause/word chunks so Chrome's ~15s
      // speechSynthesis utterance cutoff bug never clips long paragraphs or punctuation-free text.
      const sentences = splitTextForSpeech(text, {
        firstChunkMaxChars: 140,
        maxChunkChars: 165,
      });
      const browserChunks = sentences.length > 0 ? sentences : [text.trim()].filter(Boolean);

      let idx = 0;
      const genAtStart = speechGenRef.current;

      const speakNext = () => {
        if (genAtStart !== speechGenRef.current) return;
        if (idx >= browserChunks.length) {
          activeUtteranceRef.current = null;
          setPlaybackState('idle');
          setActiveMessageId(null);
          if (onEnd) onEnd();
          return;
        }

        const chunk = browserChunks[idx++];
        const utterance = new SpeechSynthesisUtterance(chunk);
        activeUtteranceRef.current = utterance;
        utterance.lang = chosenVoice?.lang || (targetLang === 'hi' && /[\u0900-\u097F]/.test(chunk) ? 'hi-IN' : 'en-US');
        utterance.rate = rate;
        utterance.volume = volume;
        utterance.pitch = resolvedPitch;
        if (chosenVoice) utterance.voice = chosenVoice;

        utterance.onstart = () => {
          if (genAtStart !== speechGenRef.current) return;
          setPlaybackState('playing');
        };

        utterance.onboundary = (event) => {
          const word = chunk.slice(event.charIndex, event.charIndex + (event.charLength || 5)).toLowerCase();
          const hasRoundVowel = /[ou]|उ|ऊ|ओ|औ/.test(word);
          const hasWideVowel = /[ei]|इ|ई|ए|ऐ/.test(word);
          const hasOpenVowel = /[a]|अ|आ/.test(word);
          browserBoundaryPulseRef.current = {
            timestamp: performance.now(),
            openness: hasOpenVowel ? 0.85 : hasRoundVowel ? 0.68 : hasWideVowel ? 0.52 : 0.42,
            roundness: hasRoundVowel ? 0.8 : 0.15,
            wideness: hasWideVowel ? 0.78 : 0.3,
          };
        };

        utterance.onend = () => {
          if (genAtStart !== speechGenRef.current) return;
          speakNext();
        };

        utterance.onerror = (e) => {
          if (genAtStart !== speechGenRef.current) return;
          console.warn('Browser TTS error:', e);
          if (e.error === 'interrupted' || e.error === 'canceled') {
            activeUtteranceRef.current = null;
            setPlaybackState('idle');
            setActiveMessageId(null);
            return;
          }
          speakNext();
        };

        window.speechSynthesis.speak(utterance);
      };

      speakNext();
    },
    [options?.voiceURI, rate, pitch, volume]
  );

  const revokeBlobUrl = useCallback((url?: string) => {
    if (!url || !managedBlobUrlsRef.current.has(url)) return;
    managedBlobUrlsRef.current.delete(url);
    try {
      URL.revokeObjectURL(url);
    } catch {}
  }, []);

  const revokeAllBlobUrls = useCallback(() => {
    for (const blobUrl of managedBlobUrlsRef.current) {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {}
    }
    managedBlobUrlsRef.current.clear();
  }, []);

  const playAudioElementReliably = useCallback(
    async (audio: HTMLAudioElement, src: string, playbackRate: number, vol: number): Promise<void> => {
      audio.muted = false;
      audio.src = src;
      audio.playbackRate = playbackRate;
      audio.volume = vol;
      try {
        await audio.play();
      } catch (firstErr: any) {
        if (firstErr?.name === 'AbortError') throw firstErr;
        // Brief AudioContext resume + single retry fixes mobile Chrome / Android WebView intermittent play() drops
        try {
          if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
            await audioCtxRef.current.resume().catch(() => {});
          }
        } catch {}
        await new Promise((r) => setTimeout(r, 80));
        await audio.play();
      }
    },
    []
  );

  const fetchServerTtsAudioWithRetry = useCallback(
    async (
      payload: {
        text: string;
        characterId: CharacterId;
        voiceName: string;
        voiceTone: string;
        emotion: string;
        fast: boolean;
        preferBackupOnly?: boolean;
      },
      gen: number
    ): Promise<{ src: string; isObjectUrl: boolean; voice: string; provider?: string } | null> => {
      const maxAttempts = payload.fast ? 1 : 2;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        if (gen !== speechGenRef.current) return null;
        const ctrl = new AbortController();
        activeTtsControllersRef.current.add(ctrl);
        const timeoutId = setTimeout(() => {
          try {
            ctrl.abort();
          } catch {}
        }, payload.fast ? 9500 : 18000);
        try {
          const res = await fetch(apiUrl('/api/tts'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: ctrl.signal,
            body: JSON.stringify(payload),
          });

          if (gen !== speechGenRef.current) return null;

          if (res.ok) {
            const data = await res.json();
            if (gen !== speechGenRef.current) return null;
            if (data.success && data.audioBase64 && !isServerTtsGenderMismatch(payload.characterId, data)) {
              const format = data.format || 'audio/wav';
              const { url, isObjectUrl } = base64ToObjectUrl(data.audioBase64, format);
              if (isObjectUrl) {
                managedBlobUrlsRef.current.add(url);
              }
              return {
                src: url,
                isObjectUrl,
                voice: data.voice || getVoiceDisplayLabel(payload.characterId, payload.voiceName),
                provider: data.provider,
              };
            }
            if (data.fallbackToBrowser) {
              return null;
            }
          }
        } catch (err: any) {
          if (gen !== speechGenRef.current) {
            return null;
          }
          if (err?.name === 'AbortError' && payload.fast) {
            return null;
          }
        } finally {
          clearTimeout(timeoutId);
          activeTtsControllersRef.current.delete(ctrl);
        }

        if (attempt + 1 < maxAttempts && gen === speechGenRef.current) {
          await new Promise((r) => setTimeout(r, 180));
        }
      }
      return null;
    },
    []
  );

  const abortAllPendingTts = useCallback(() => {
    speechGenRef.current += 1;
    nativeTtsSessionRef.current += 1;
    activeUtteranceRef.current = null;
    isPausedRef.current = false;
    if (resumeQueueWaiterRef.current) {
      const wake = resumeQueueWaiterRef.current;
      resumeQueueWaiterRef.current = null;
      wake();
    }
    for (const ctrl of activeTtsControllersRef.current) {
      try {
        ctrl.abort();
      } catch {}
    }
    activeTtsControllersRef.current.clear();
    revokeAllBlobUrls();
    speechQueueRef.current = [];
    streamActiveRef.current = false;
    streamEndedRef.current = false;
    streamPlayingRef.current = false;
    streamOnDoneRef.current = null;
    streamOverrideRef.current = null;
    ttsInFlightRef.current = false;
    streamBackupOnlyRef.current = false;
  }, [revokeAllBlobUrls]);

  const fetchPreparedChunkAudio = useCallback(
    async (cleanText: string, gen: number, fast: boolean): Promise<PreparedAudioResult> => {
      if (!cleanText || gen !== speechGenRef.current) {
        return { kind: 'skip' };
      }

      const detectedLang = detectLanguage(cleanText);
      const online =
        (isOnlineOptionRef.current ?? true) &&
        (typeof navigator === 'undefined' || navigator.onLine);
      if (!preferNeuralRef.current || !online) {
        return { kind: 'browser', text: cleanText, lang: detectedLang };
      }

      const override = streamOverrideRef.current;
      const activeChar = override?.characterId || characterIdRef.current;
      const safeVoiceName = resolveRequestedVoiceURI(
        activeChar,
        override?.voiceURI || voiceURIRef.current
      );

      const audioResult = await fetchServerTtsAudioWithRetry(
        {
          text: cleanText,
          characterId: activeChar,
          voiceName: safeVoiceName,
          voiceTone: override?.voiceTone || voiceToneRef.current || 'nova-studio',
          emotion: resolveCurrentEmotion(),
          fast,
          ...(streamBackupOnlyRef.current ? { preferBackupOnly: true } : {}),
        },
        gen
      );

      if (gen !== speechGenRef.current) {
        if (audioResult?.isObjectUrl) revokeBlobUrl(audioResult.src);
        return { kind: 'skip' };
      }

      if (audioResult) {
        if (audioResult.provider === 'edge-neural') {
          streamBackupOnlyRef.current = true;
        }
        return {
          kind: 'audio',
          src: audioResult.src,
          isObjectUrl: audioResult.isObjectUrl,
          voice: audioResult.voice,
        };
      }

      return { kind: 'browser', text: cleanText, lang: detectedLang };
    },
    [fetchServerTtsAudioWithRetry, revokeBlobUrl]
  );

  const scheduleNextQueuePrefetch = useCallback(
    (gen: number) => {
      if (ttsInFlightRef.current || gen !== speechGenRef.current) return;
      const nextPending = speechQueueRef.current.find((item) => item.promise === null);
      if (!nextPending) return;
      ttsInFlightRef.current = true;
      nextPending.promise = fetchPreparedChunkAudio(nextPending.text, gen, true).finally(() => {
        if (gen === speechGenRef.current) {
          ttsInFlightRef.current = false;
          scheduleNextQueuePrefetch(gen);
        }
      });
    },
    [fetchPreparedChunkAudio]
  );

  const drainSpeechQueue = useCallback(
    async (gen: number) => {
      if (streamPlayingRef.current || gen !== speechGenRef.current) return;
      streamPlayingRef.current = true;

      try {
        while (gen === speechGenRef.current && speechQueueRef.current.length > 0) {
          if (isPausedRef.current) {
            await new Promise<void>((resolve) => {
              resumeQueueWaiterRef.current = resolve;
            });
            if (gen !== speechGenRef.current) return;
          }
          scheduleNextQueuePrefetch(gen);
          const nextItem = speechQueueRef.current.shift()!;
          const chunkPromise =
            nextItem.promise || fetchPreparedChunkAudio(nextItem.text, gen, true);
          const prepared = await chunkPromise;
          // Immediately prefetch chunk N+1 in background while chunk N plays
          scheduleNextQueuePrefetch(gen);
          if (gen !== speechGenRef.current) {
            if (prepared.kind === 'audio' && prepared.isObjectUrl) {
              revokeBlobUrl(prepared.src);
            }
            return;
          }
          if (isPausedRef.current) {
            await new Promise<void>((resolve) => {
              resumeQueueWaiterRef.current = resolve;
            });
            if (gen !== speechGenRef.current) {
              if (prepared.kind === 'audio' && prepared.isObjectUrl) {
                revokeBlobUrl(prepared.src);
              }
              return;
            }
          }
          if (prepared.kind === 'skip') continue;

          if (prepared.kind === 'audio' && audioRef.current) {
            await ensureAudioAnalyser();
            if (gen !== speechGenRef.current || !audioRef.current) {
              if (prepared.isObjectUrl) revokeBlobUrl(prepared.src);
              return;
            }
            const audioEl = audioRef.current;
            const override = streamOverrideRef.current;
            await new Promise<void>((resolve) => {
              const finishChunk = () => {
                if (prepared.isObjectUrl) revokeBlobUrl(prepared.src);
                resolve();
              };
              if (gen !== speechGenRef.current) {
                finishChunk();
                return;
              }
              currentEndCallbackRef.current = finishChunk;
              setActiveVoiceName(prepared.voice);
              playAudioElementReliably(audioEl, prepared.src, rateRef.current, volumeRef.current)
                .then(() => {
                  if (gen === speechGenRef.current && !isPausedRef.current) {
                    setPlaybackState('playing');
                  }
                })
                .catch(() => {
                  currentEndCallbackRef.current = null;
                  if (prepared.isObjectUrl) revokeBlobUrl(prepared.src);
                  if (gen === speechGenRef.current) {
                    speakWithBrowserNative(
                      nextItem.text,
                      detectLanguage(nextItem.text),
                      () => resolve(),
                      override?.characterId,
                      override?.voiceURI
                    );
                  } else {
                    resolve();
                  }
                });
            });
          } else if (prepared.kind === 'browser') {
            const override = streamOverrideRef.current;
            await new Promise<void>((resolve) => {
              if (gen !== speechGenRef.current) {
                resolve();
                return;
              }
              speakWithBrowserNative(
                prepared.text,
                prepared.lang,
                () => resolve(),
                override?.characterId,
                override?.voiceURI
              );
            });
          }
        }
      } finally {
        if (gen === speechGenRef.current) {
          streamPlayingRef.current = false;
          if (speechQueueRef.current.length > 0) {
            void drainSpeechQueue(gen);
          } else if (streamEndedRef.current) {
            streamActiveRef.current = false;
            streamEndedRef.current = false;
            streamBackupOnlyRef.current = false;
            setPlaybackState('idle');
            setActiveMessageId(null);
            const doneCb = streamOnDoneRef.current;
            streamOnDoneRef.current = null;
            if (doneCb) doneCb();
          }
        }
      }
    },
    [ensureAudioAnalyser, fetchPreparedChunkAudio, playAudioElementReliably, revokeBlobUrl, scheduleNextQueuePrefetch, speakWithBrowserNative]
  );

  const beginSpeechStream = useCallback(
    (messageId?: string, onAllDone?: () => void) => {
      abortAllPendingTts();
      if (audioRef.current) {
        audioRef.current.pause();
      }
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
      currentEndCallbackRef.current = null;

      streamActiveRef.current = true;
      streamEndedRef.current = false;
      streamPlayingRef.current = false;
      streamBackupOnlyRef.current = false;
      ttsInFlightRef.current = false;
      streamOnDoneRef.current = onAllDone || null;

      setPlaybackState('loading');
      if (messageId) {
        setActiveMessageId(messageId);
      }
    },
    [abortAllPendingTts]
  );

  const enqueueSpeechChunk = useCallback(
    (rawChunk: string) => {
      if (!streamActiveRef.current) return;
      const subChunks = splitTextForSpeech(rawChunk, {
        firstChunkMaxChars: 340,
        maxChunkChars: 420,
      });
      if (subChunks.length === 0) return;

      const gen = speechGenRef.current;
      for (const chunk of subChunks) {
        speechQueueRef.current.push({ text: chunk, promise: null });
      }
      scheduleNextQueuePrefetch(gen);

      if (!streamPlayingRef.current) {
        void drainSpeechQueue(gen);
      }
    },
    [scheduleNextQueuePrefetch, drainSpeechQueue]
  );

  const endSpeechStream = useCallback(() => {
    if (!streamActiveRef.current) return;
    streamEndedRef.current = true;
    const gen = speechGenRef.current;

    if (!streamPlayingRef.current && speechQueueRef.current.length === 0) {
      streamActiveRef.current = false;
      streamEndedRef.current = false;
      setPlaybackState('idle');
      setActiveMessageId(null);
      const doneCb = streamOnDoneRef.current;
      streamOnDoneRef.current = null;
      if (doneCb) doneCb();
    } else if (!streamPlayingRef.current && speechQueueRef.current.length > 0) {
      void drainSpeechQueue(gen);
    }
  }, [drainSpeechQueue]);

  const play = useCallback(
    async (
      text: string,
      messageId?: string,
      onEnd?: () => void,
      customVoiceURI?: string,
      customVoiceTone?: string,
      fast = false,
      customCharacterId?: CharacterId
    ) => {
      const chunks = splitTextForSpeech(text, {
        firstChunkMaxChars: 340,
        maxChunkChars: 420,
      });
      if (chunks.length === 0) {
        if (onEnd) onEnd();
        return;
      }

      const effectiveChar = customCharacterId || characterIdRef.current;
      const resolvedVoiceURI = resolveRequestedVoiceURI(
        effectiveChar,
        customVoiceURI || voiceURIRef.current
      );
      const resolvedVoiceTone = customVoiceTone || options?.voiceTone || 'nova-studio';

      // Long reply path: use sentence-by-sentence lookahead-prefetched streaming queue so
      // chunk 1 starts fast and the ENTIRE reply plays end-to-end with zero truncation or timeouts.
      if (chunks.length > 1) {
        abortAllPendingTts();
        if (audioRef.current) {
          audioRef.current.pause();
        }
        if (typeof window !== 'undefined') {
          try {
            (window as any).NovaAndroidBridge?.stopOfflineSpeech?.();
          } catch {}
          if (window.speechSynthesis) {
            window.speechSynthesis.cancel();
          }
        }
        currentEndCallbackRef.current = null;
        streamOverrideRef.current = {
          characterId: effectiveChar,
          voiceURI: resolvedVoiceURI,
          voiceTone: resolvedVoiceTone,
        };
        streamActiveRef.current = true;
        streamEndedRef.current = true;
        streamPlayingRef.current = false;
        streamBackupOnlyRef.current = false;
        ttsInFlightRef.current = false;
        streamOnDoneRef.current = onEnd || null;

        setPlaybackState('loading');
        if (messageId) {
          setActiveMessageId(messageId);
        }

        const gen = speechGenRef.current;
        for (const chunk of chunks) {
          speechQueueRef.current.push({ text: chunk, promise: null });
        }
        scheduleNextQueuePrefetch(gen);
        void drainSpeechQueue(gen);
        return;
      }

      // Fast single-request path for short replies
      const cleanText = chunks[0];
      const detectedLang = detectLanguage(cleanText);

      abortAllPendingTts();
      const gen = speechGenRef.current;

      if (audioRef.current) {
        audioRef.current.pause();
      }
      if (typeof window !== 'undefined') {
        try {
          (window as any).NovaAndroidBridge?.stopOfflineSpeech?.();
        } catch {}
        if (window.speechSynthesis) {
          window.speechSynthesis.cancel();
        }
      }

      setPlaybackState('loading');
      if (messageId) {
        setActiveMessageId(messageId);
      }
      currentEndCallbackRef.current = () => {
        setPlaybackState('idle');
        setActiveMessageId(null);
        if (onEnd) onEnd();
      };

      const online =
        (isOnlineOptionRef.current ?? true) &&
        (typeof navigator === 'undefined' || navigator.onLine);

      if (preferNeural && online) {
        const audioResult = await fetchServerTtsAudioWithRetry(
          {
            text: cleanText,
            characterId: effectiveChar,
            voiceName: resolvedVoiceURI,
            voiceTone: resolvedVoiceTone,
            emotion: resolveCurrentEmotion(),
            fast,
          },
          gen
        );

        if (gen !== speechGenRef.current) {
          if (audioResult?.isObjectUrl) revokeBlobUrl(audioResult.src);
          return;
        }

        if (audioResult && audioRef.current) {
          try {
            await ensureAudioAnalyser();
            if (gen !== speechGenRef.current || !audioRef.current) {
              if (audioResult.isObjectUrl) revokeBlobUrl(audioResult.src);
              return;
            }
            const prevEndCb = currentEndCallbackRef.current;
            currentEndCallbackRef.current = () => {
              if (audioResult.isObjectUrl) revokeBlobUrl(audioResult.src);
              if (prevEndCb) prevEndCb();
            };
            setActiveVoiceName(audioResult.voice);
            await playAudioElementReliably(audioRef.current, audioResult.src, rate, volume);
            if (gen !== speechGenRef.current) {
              audioRef.current.pause();
              if (audioResult.isObjectUrl) revokeBlobUrl(audioResult.src);
              return;
            }
            setPlaybackState('playing');
            return;
          } catch (err: any) {
            if (audioResult.isObjectUrl) revokeBlobUrl(audioResult.src);
            if (err?.name === 'AbortError' || gen !== speechGenRef.current) return;
            // Fall back cleanly to device native voice if browser blocked playback
          }
        }
      }

      if (gen !== speechGenRef.current) return;
      currentEndCallbackRef.current = null;
      speakWithBrowserNative(cleanText, detectedLang, onEnd, effectiveChar, resolvedVoiceURI);
    },
    [
      abortAllPendingTts,
      preferNeural,
      rate,
      volume,
      options?.voiceTone,
      fetchServerTtsAudioWithRetry,
      ensureAudioAnalyser,
      playAudioElementReliably,
      revokeBlobUrl,
      scheduleNextQueuePrefetch,
      drainSpeechQueue,
      speakWithBrowserNative,
    ]
  );

  const pause = useCallback(() => {
    isPausedRef.current = true;
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
      setPlaybackState('paused');
      return;
    }
    if (typeof window !== 'undefined' && window.speechSynthesis?.speaking) {
      window.speechSynthesis.pause();
      setPlaybackState('paused');
    }
  }, []);

  const resume = useCallback(() => {
    isPausedRef.current = false;
    if (resumeQueueWaiterRef.current) {
      const wake = resumeQueueWaiterRef.current;
      resumeQueueWaiterRef.current = null;
      wake();
    }
    if (audioRef.current && audioRef.current.paused && audioRef.current.src) {
      audioRef.current
        .play()
        .then(() => {
          setPlaybackState('playing');
        })
        .catch((err) => {
          console.warn('Resume audio error:', err);
        });
      return;
    }
    if (typeof window !== 'undefined' && window.speechSynthesis?.paused) {
      window.speechSynthesis.resume();
      setPlaybackState('playing');
    }
  }, []);

  const stop = useCallback(() => {
    abortAllPendingTts();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    if (typeof window !== 'undefined') {
      try {
        (window as any).NovaAndroidBridge?.stopOfflineSpeech?.();
      } catch {}
      if (window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    }
    setPlaybackState('idle');
    setActiveMessageId(null);
    currentEndCallbackRef.current = null;
  }, [abortAllPendingTts]);

  // Background Speak Mode: MediaSession metadata + OS media controls + WakeLock + visibilitychange recovery + Android AudioFocus bridge
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isActive = playbackState === 'playing' || playbackState === 'loading' || playbackState === 'paused';

    try {
      (window as any).NovaAndroidBridge?.setBackgroundSpeakMode?.(
        playbackState === 'playing' || playbackState === 'loading'
      );
    } catch {}

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        const ms = navigator.mediaSession;
        if (isActive && typeof MediaMetadata !== 'undefined') {
          ms.metadata = new MediaMetadata({
            title: activeVoiceName || 'Xenosh Live Voice',
            artist: 'Xenosh 2.1 Pro',
            album: 'Speak Mode',
          });
        }
        ms.playbackState =
          playbackState === 'playing' || playbackState === 'loading'
            ? 'playing'
            : playbackState === 'paused'
            ? 'paused'
            : 'none';
        ms.setActionHandler('play', () => resume());
        ms.setActionHandler('pause', () => pause());
        ms.setActionHandler('stop', () => stop());
      } catch {
        // Non-fatal on older WebViews
      }
    }

    // Acquire Screen WakeLock while actively speaking so mobile sleep doesn't kill audio streams
    const navAny = typeof navigator !== 'undefined' ? (navigator as any) : null;
    if (playbackState === 'playing' || playbackState === 'loading') {
      if (navAny?.wakeLock?.request && !wakeLockRef.current) {
        navAny.wakeLock
          .request('screen')
          .then((sentinel: any) => {
            wakeLockRef.current = sentinel;
            sentinel.addEventListener?.('release', () => {
              if (wakeLockRef.current === sentinel) wakeLockRef.current = null;
            });
          })
          .catch(() => {});
      }
    } else if (wakeLockRef.current) {
      wakeLockRef.current.release?.().catch(() => {});
      wakeLockRef.current = null;
    }
  }, [playbackState, activeVoiceName, pause, resume, stop]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibilityChange = () => {
      // Keep active HTMLAudio playback alive across background/foreground transitions
      if (playbackStateRef.current === 'playing' && audioRef.current) {
        if (audioRef.current.paused && audioRef.current.src && !audioRef.current.ended) {
          audioRef.current.play().catch(() => {});
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  const finalizeAndTranscribe = useCallback(
    async (chunks: BlobPart[], mimeType: string) => {
      if (captureCancelledRef.current) return;
      const blob = new Blob(chunks, { type: mimeType || 'audio/webm' });
      if (blob.size < 900 || (!speechDetectedRef.current && blob.size < 4500)) {
        setTranscript('');
        setInterimTranscript('');
        onEmptyTranscriptRef.current?.();
        return;
      }

      try {
        setInterimTranscript('Samajh raha hoon...');
        const base64 = await blobToBase64(blob);
        if (captureCancelledRef.current) {
          setInterimTranscript('');
          return;
        }

        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setInterimTranscript('');
          setSpeechError('Voice transcription requires an internet connection. Connect to continue.');
          return;
        }

        const authHeaders = await getAuthHeaders();
        const res = await fetch(apiUrl('/api/transcribe'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            audioBase64: base64,
            mimeType: mimeType || 'audio/webm',
            language: languageRef.current,
            autoPrecision: autoVoicePrecisionRef.current,
          }),
        });

        setInterimTranscript('');
        if (!res.ok) {
          throw new Error('Could not transcribe voice audio.');
        }

        const data = await res.json();
        const spoken = combineSpeechTranscript('', data?.text || '');
        if (spoken && onCompleteRef.current && !captureCancelledRef.current) {
          setTranscript('');
          onCompleteRef.current(spoken);
        } else if (!captureCancelledRef.current) {
          setTranscript('');
          onEmptyTranscriptRef.current?.();
        }
      } catch (err: any) {
        console.warn('Silent STT error:', err);
        setInterimTranscript('');
        setSpeechError('Could not process voice. Please speak clearly or tap mic again.');
      }
    },
    []
  );

  const stopListening = useCallback(() => {
    if (vadTimerRef.current) {
      clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    if (maxCaptureTimerRef.current) {
      clearTimeout(maxCaptureTimerRef.current);
      maxCaptureTimerRef.current = null;
    }

    setIsListening(false);
    isListeningRef.current = false;
    micLevelRef.current = 0;

    const rec = recorderRef.current;
    recorderRef.current = null;

    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        teardownSilentCapture();
      }
    } else {
      teardownSilentCapture();
    }
  }, [teardownSilentCapture]);

  const cancelListening = useCallback(() => {
    listenSeqRef.current += 1;
    captureCancelledRef.current = true;
    recordedChunksRef.current = [];
    setIsListening(false);
    isListeningRef.current = false;
    setTranscript('');
    setInterimTranscript('');
    teardownSilentCapture();
  }, [teardownSilentCapture]);

  const startListening = useCallback(async () => {
    const seq = ++listenSeqRef.current;
    setSpeechError(null);
    setTranscript('');
    setInterimTranscript('');

    const currentlyOnline =
      (isOnlineOptionRef.current ?? true) &&
      (typeof navigator === 'undefined' || navigator.onLine);
    if (!currentlyOnline) {
      setIsListening(false);
      isListeningRef.current = false;
      setSpeechError('Voice input requires an internet connection. Connect to continue.');
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setIsListening(false);
      isListeningRef.current = false;
      setSpeechError('Microphone recording is not supported in this browser. Please type your message below.');
      return;
    }

    // Unlock mobile HTMLAudio playback synchronously inside user gesture so TTS plays instantly
    unlockAudioPlayback();

    // Stop any playing TTS and previous capture cleanly without clobbering our new seq
    stop();
    captureCancelledRef.current = true;
    teardownSilentCapture();
    captureCancelledRef.current = false;
    speechDetectedRef.current = false;
    speechFramesRef.current = 0;
    noiseFloorRef.current = 0.004;
    recordedChunksRef.current = [];
    captureStartedAtRef.current = Date.now();
    lastSpeechAtRef.current = Date.now();

    try {
      // Crystal-clear mobile voice capture (16kHz speech-optimized mono + echo/noise cancellation + AGC)
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: { ideal: 16000 },
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      if (captureCancelledRef.current || seq !== listenSeqRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      micStreamRef.current = stream;

      const mimeType = selectSupportedRecorderMime();
      let recorder: MediaRecorder;
      try {
        // Crisp 64kbps Opus voice capture: 33% smaller upload for faster STT with full Hindi/Hinglish clarity
        recorder = mimeType
          ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 })
          : new MediaRecorder(stream, { audioBitsPerSecond: 64000 });
      } catch {
        recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      }

      const activeMime = recorder.mimeType || mimeType || 'audio/webm';
      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.onerror = () => {
        setIsListening(false);
        isListeningRef.current = false;
        teardownSilentCapture();
        setSpeechError('Microphone recording interrupted. Tap Mic again or type below.');
      };

      recorder.onstop = () => {
        const chunks = [...recordedChunksRef.current];
        recordedChunksRef.current = [];
        if (micStreamRef.current) {
          micStreamRef.current.getTracks().forEach((t) => t.stop());
          micStreamRef.current = null;
        }
        if (micAudioCtxRef.current) {
          micAudioCtxRef.current.close().catch(() => {});
          micAudioCtxRef.current = null;
        }
        micLevelRef.current = 0;

        if (!captureCancelledRef.current && chunks.length > 0) {
          void finalizeAndTranscribe(chunks, activeMime);
        }
      };

      recorderRef.current = recorder;
      recorder.start(80);
      setIsListening(true);
      isListeningRef.current = true;

      // Full-sentence adaptive mobile VAD: listens cleanly until user finishes speaking completely (~1.05s silence), then fires instantly!
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          if (ctx.state === 'suspended') {
            await ctx.resume().catch(() => {});
          }
          if (captureCancelledRef.current || seq !== listenSeqRef.current) {
            ctx.close().catch(() => {});
            return;
          }
          micAudioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          analyser.smoothingTimeConstant = 0.45;
          src.connect(analyser);

          const timeData = new Float32Array(analyser.fftSize);
          vadTimerRef.current = setInterval(() => {
            if (!isListeningRef.current || captureCancelledRef.current) return;
            analyser.getFloatTimeDomainData(timeData);
            let sumSq = 0;
            for (let i = 0; i < timeData.length; i++) {
              sumSq += timeData[i] * timeData[i];
            }
            const rms = Math.sqrt(sumSq / timeData.length);
            const normalizedLevel = Math.min(1, rms * 6.8);
            micLevelRef.current = normalizedLevel;

            const now = Date.now();
            const elapsedMs = now - captureStartedAtRef.current;

            // Fast 200ms room noise calibration so both noisy and quiet environments trigger quickly
            if (elapsedMs < 200) {
              noiseFloorRef.current = Math.min(
                0.022,
                noiseFloorRef.current * 0.72 + rms * 0.28
              );
              return;
            }

            const speechThreshold = Math.max(0.0065, Math.min(0.026, noiseFloorRef.current * 2.2));
            if (rms > speechThreshold) {
              speechFramesRef.current += 1;
              if (speechFramesRef.current >= 3) {
                speechDetectedRef.current = true;
              }
              lastSpeechAtRef.current = now;
            } else if (!speechDetectedRef.current) {
              speechFramesRef.current = Math.max(0, speechFramesRef.current - 1);
              noiseFloorRef.current = noiseFloorRef.current * 0.94 + rms * 0.06;
              if (elapsedMs >= 20000) {
                // Keep listening cleanly without dropping hands-free conversation
                captureStartedAtRef.current = now;
              }
            } else if (now - lastSpeechAtRef.current >= 780) {
              // Fast 780ms silence endpointing for snappy ChatGPT-like Voice Mode turnaround!
              stopListening();
            }
          }, 40);
        }
      } catch {
        // Still works seamlessly if AudioContext is restricted — user taps Mic again to send
      }

      // Hard safety ceiling (60s long command limit)
      maxCaptureTimerRef.current = setTimeout(() => {
        if (isListeningRef.current) {
          stopListening();
        }
      }, 60000);
    } catch (err: any) {
      console.warn('Silent mic start error:', err);
      teardownSilentCapture();
      setIsListening(false);
      isListeningRef.current = false;

      const errCode =
        err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError'
          ? 'not-allowed'
          : err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError'
          ? 'audio-capture'
          : 'audio-capture';
      const resolved = classifySpeechError(errCode);
      setSpeechError(
        resolved.userMessage || 'Could not access microphone. Allow mic permission or type below.'
      );
    }
  }, [unlockAudioPlayback, stop, teardownSilentCapture, finalizeAndTranscribe, stopListening, cancelListening]);

  return {
    isListening,
    transcript,
    interimTranscript,
    startListening,
    stopListening,
    cancelListening,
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
    unlockAudioPlayback,
    verifiedVoices,
    speechSupported,
    speechError,
    clearError: () => setSpeechError(null),
  };
}
