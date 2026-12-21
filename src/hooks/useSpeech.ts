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
  provider: 'neural' | 'browser';
  voiceURI?: string;
}

export function detectLanguage(text: string): 'hi' | 'hinglish' | 'en' {
  if (!text) return 'en';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (
    /\b(kya|hai|hain|batao|kaise|kaisa|kaisi|haan|nahi|nhi|mera|meri|mere|mujhe|hum|aap|tum|theek|shukriya|dost|namaste|achha|accha|karo|karna|raha|rahi|samajh|suno|bhai|bolo|khol|bana|likho|bhej|bhejo)\b/i.test(
      text
    )
  ) {
    return 'hinglish';
  }
  return 'en';
}

export function getVoiceDisplayLabel(characterId?: CharacterId, voiceURI?: string): string {
  return getStudioVoiceDisplayLabel(characterId, voiceURI);
}

function isAndroidPhoneSilent(): boolean {
  try {
    const bridge = (typeof window !== 'undefined' ? (window as any).NovaAndroidBridge : null);
    if (bridge && typeof bridge.isPhoneSilent === 'function') {
      return Boolean(bridge.isPhoneSilent());
    }
  } catch {}
  return false;
}

function selectRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  for (const mime of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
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

function base64ToAudioUrl(base64: string, mimeType: string): { url: string; isObjectUrl: boolean } {
  try {
    if (typeof atob === 'function' && typeof Blob !== 'undefined' && typeof URL?.createObjectURL === 'function') {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return { url: URL.createObjectURL(new Blob([bytes], { type: mimeType || 'audio/mpeg' })), isObjectUrl: true };
    }
  } catch {
    // Fallback to inline data URI if Blob decoding is unavailable
  }
  return { url: `data:${mimeType || 'audio/mpeg'};base64,${base64}`, isObjectUrl: false };
}

type PreparedChunk =
  | { kind: 'audio'; url: string; isObjectUrl: boolean; label: string; text: string }
  | { kind: 'device'; text: string; lang: 'hi' | 'hinglish' | 'en' }
  | { kind: 'skip' };

interface QueueItem {
  text: string;
  preparedPromise: Promise<PreparedChunk> | null;
}

export function useSpeech(options?: {
  language?: string;
  characterId?: CharacterId;
  emotion?: string;
  getEmotion?: () => string;
  voiceURI?: string;
  voiceLabel?: string;
  modelId?: string;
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

  // Live option refs (avoid stale closures across async callbacks)
  const characterIdRef = useRef<CharacterId>(options?.characterId || 'jarvis-female');
  characterIdRef.current = options?.characterId || 'jarvis-female';
  const voiceURIRef = useRef<string | undefined>(options?.voiceURI);
  voiceURIRef.current = options?.voiceURI;
  const voiceLabelRef = useRef<string | undefined>(options?.voiceLabel);
  voiceLabelRef.current = options?.voiceLabel;
  const modelIdRef = useRef<string>(options?.modelId || 'eleven_multilingual_v2');
  modelIdRef.current = options?.modelId || 'eleven_multilingual_v2';
  const voiceToneRef = useRef<string>(options?.voiceTone || 'nova-studio');
  voiceToneRef.current = options?.voiceTone || 'nova-studio';
  const rateRef = useRef<number>(options?.rate ?? 1.0);
  rateRef.current = options?.rate ?? 1.0;
  const pitchRef = useRef<number>(options?.pitch ?? 1.0);
  pitchRef.current = options?.pitch ?? 1.0;
  const volumeRef = useRef<number>(options?.volume ?? 1.0);
  volumeRef.current = options?.volume ?? 1.0;
  const preferNeuralRef = useRef<boolean>(options?.preferNeuralVoice ?? true);
  preferNeuralRef.current = options?.preferNeuralVoice ?? true;
  const autoVoicePrecisionRef = useRef<boolean>(options?.autoVoicePrecision !== false);
  autoVoicePrecisionRef.current = options?.autoVoicePrecision !== false;
  const languageRef = useRef<string | undefined>(options?.language);
  languageRef.current = options?.language;
  const isOnlineRef = useRef<boolean | undefined>(options?.isOnline);
  isOnlineRef.current = options?.isOnline;
  const onCompleteRef = useRef(options?.onTranscriptComplete);
  onCompleteRef.current = options?.onTranscriptComplete;
  const onEmptyRef = useRef(options?.onEmptyTranscript);
  onEmptyRef.current = options?.onEmptyTranscript;

  // Audio playback state refs
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playbackStateRef = useRef<PlaybackState>('idle');
  playbackStateRef.current = playbackState;
  const audioUnlockedRef = useRef(false);
  const wakeLockRef = useRef<any>(null);
  const blobUrlsRef = useRef<Set<string>>(new Set());
  const abortControllersRef = useRef<Set<AbortController>>(new Set());
  const endCallbackRef = useRef<(() => void) | null>(null);
  const errorCallbackRef = useRef<(() => void) | null>(null);

  // Unified streaming/chunked speech queue refs
  const speechGenRef = useRef(0);
  const nativeSessionRef = useRef(0);
  const queueRef = useRef<QueueItem[]>([]);
  const streamOpenRef = useRef(false);
  const streamEndedRef = useRef(false);
  const drainingRef = useRef(false);
  const prefetchBusyRef = useRef(false);
  const isPausedRef = useRef(false);
  const resumeWaiterRef = useRef<(() => void) | null>(null);
  const onQueueDoneRef = useRef<(() => void) | null>(null);
  const activeOverrideRef = useRef<{
    characterId: CharacterId;
    voiceURI: string;
    voiceTone: string;
  } | null>(null);

  // Silent MediaRecorder + adaptive VAD mic capture refs
  const isListeningRef = useRef(false);
  isListeningRef.current = isListening;
  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micLevelRef = useRef(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const vadTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const maxCaptureTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const captureCancelledRef = useRef(false);
  const speechDetectedRef = useRef(false);
  const speechFramesRef = useRef(0);
  const lastSpeechAtRef = useRef(0);
  const captureStartedAtRef = useRef(0);
  const listenSeqRef = useRef(0);
  const noiseFloorRef = useRef(0.004);

  const syllablePulseRef = useRef({ ts: 0, open: 0, round: 0, wide: 0 });

  useEffect(() => {
    setActiveVoiceName(
      getStudioVoiceDisplayLabel(options?.characterId, options?.voiceURI, options?.voiceLabel)
    );
    try {
      const charId: CharacterId = options?.characterId || 'jarvis-female';
      const normalized = normalizeStudioVoiceURIForCharacter(charId, options?.voiceURI);
      const tone = options?.voiceTone || 'nova-studio';
      const modelId = options?.modelId || 'eleven_multilingual_v2';
      const label = options?.voiceLabel || '';
      const bridge = (window as any).NovaAndroidBridge;
      bridge?.setPreferredVoice?.(normalized, charId);
      bridge?.setPreferredVoiceConfig?.(normalized, charId, tone, modelId, label);
    } catch {}
  }, [options?.characterId, options?.voiceURI, options?.voiceLabel, options?.voiceTone, options?.modelId]);

  const releaseBlobUrl = useCallback((url?: string) => {
    if (!url || !blobUrlsRef.current.has(url)) return;
    blobUrlsRef.current.delete(url);
    try {
      URL.revokeObjectURL(url);
    } catch {}
  }, []);

  const releaseAllBlobUrls = useCallback(() => {
    for (const url of blobUrlsRef.current) {
      try {
        URL.revokeObjectURL(url);
      } catch {}
    }
    blobUrlsRef.current.clear();
  }, []);

  const teardownMic = useCallback(() => {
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
    if (micCtxRef.current) {
      micCtxRef.current.close().catch(() => {});
      micCtxRef.current = null;
    }
    micLevelRef.current = 0;
  }, []);

  // Initialize audio element + voice list
  useEffect(() => {
    const hasSTT =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== 'undefined';
    const hasTTS = typeof window !== 'undefined' && 'speechSynthesis' in window;
    setSpeechSupported({ stt: hasSTT, tts: hasTTS });

    const refreshVoices = () => {
      const list: VerifiedVoice[] = [
        ...STUDIO_BOY_VOICES.map((v) => ({
          id: v.uri,
          name: v.settingsListName,
          lang: 'hi-IN / en-IN',
          isFemale: false,
          isNeural: true,
          provider: 'neural' as const,
          voiceURI: v.uri,
        })),
        ...STUDIO_GIRL_VOICES.map((v) => ({
          id: v.uri,
          name: v.settingsListName,
          lang: 'hi-IN / en-IN',
          isFemale: true,
          isNeural: true,
          provider: 'neural' as const,
          voiceURI: v.uri,
        })),
      ];
      setVerifiedVoices(list);
    };

    refreshVoices();

    const audio = new Audio();
    audio.preload = 'auto';
    (audio as any).playsInline = true;
    audioRef.current = audio;

    audio.onended = () => {
      const cb = endCallbackRef.current;
      endCallbackRef.current = null;
      errorCallbackRef.current = null;
      if (cb) {
        cb();
        return;
      }
      setPlaybackState('idle');
      setActiveMessageId(null);
    };

    audio.onerror = () => {
      if (!audio.getAttribute('src')) return;
      const errCb = errorCallbackRef.current;
      const endCb = endCallbackRef.current;
      errorCallbackRef.current = null;
      endCallbackRef.current = null;
      if (errCb) {
        errCb();
        return;
      }
      if (endCb) {
        endCb();
        return;
      }
      setPlaybackState('idle');
      setActiveMessageId(null);
    };

    return () => {
      speechGenRef.current += 1;
      nativeSessionRef.current += 1;
      for (const c of abortControllersRef.current) {
        try {
          c.abort();
        } catch {}
      }
      abortControllersRef.current.clear();
      captureCancelledRef.current = true;
      teardownMic();
      releaseAllBlobUrls();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
      }
      if (wakeLockRef.current) {
        wakeLockRef.current.release?.().catch(() => {});
        wakeLockRef.current = null;
      }
      try {
        (window as any).NovaAndroidBridge?.setBackgroundSpeakMode?.(false);
        (window as any).NovaAndroidBridge?.stopOfflineSpeech?.();
      } catch {}
      if (hasTTS) {
        try {
          window.speechSynthesis.cancel();
        } catch {}
      }
    };
  }, [releaseAllBlobUrls, teardownMic]);

  const unlockAudioPlayback = useCallback(() => {
    if (audioUnlockedRef.current || typeof window === 'undefined') return;
    try {
      audioUnlockedRef.current = true;
      const probe = new Audio(
        'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA'
      );
      probe.muted = true;
      const p = probe.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          probe.pause();
          probe.removeAttribute('src');
        }).catch(() => {
          audioUnlockedRef.current = false;
        });
      }
    } catch {
      audioUnlockedRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onGesture = () => unlockAudioPlayback();
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('touchstart', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('touchstart', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [unlockAudioPlayback]);

  const getAudioLevel = useCallback((): number => {
    if (isListeningRef.current) return micLevelRef.current;
    if (playbackStateRef.current !== 'playing') return 0;
    const t = performance.now() / 1000;
    const pulse = 0.44 + 0.28 * Math.sin(t * 11.2) + 0.18 * Math.sin(t * 5.4) + 0.08 * Math.cos(t * 18.5);
    return Math.max(0.08, Math.min(0.92, pulse));
  }, []);

  const getLipSyncFrame = useCallback((): LipSyncFrame => {
    if (playbackStateRef.current !== 'playing') return SILENT_LIP_SYNC;
    const nowMs = performance.now();
    const nowSec = nowMs / 1000;
    const pulse = syllablePulseRef.current;
    const age = (nowMs - pulse.ts) / 1000;

    if (age < 0.42 && pulse.open > 0.05) {
      const env = Math.max(0, 1 - age / 0.42);
      const jawOpen = Math.min(1, pulse.open * env * (0.65 + 0.35 * Math.sin(nowSec * 16)));
      return {
        level: Math.min(1, jawOpen * 0.92),
        jawOpen,
        mouthWide: pulse.wide * env,
        mouthRound: pulse.round * env,
        energyHigh: Math.min(1, Math.abs(Math.cos(nowSec * 20)) * env * 0.7),
        active: true,
      };
    }

    const syl = Math.max(0, Math.sin(nowSec * 12) * 0.52 + Math.sin(nowSec * 6.5) * 0.3 + 0.38);
    return {
      level: Math.min(0.88, syl),
      jawOpen: Math.min(0.85, syl * 0.92),
      mouthWide: 0.24 + 0.22 * Math.sin(nowSec * 7.2),
      mouthRound: Math.max(0, 0.28 * Math.cos(nowSec * 5.1)),
      energyHigh: 0.28 + 0.24 * Math.abs(Math.sin(nowSec * 15)),
      active: true,
    };
  }, []);

  const abortAllTts = useCallback(() => {
    speechGenRef.current += 1;
    nativeSessionRef.current += 1;
    endCallbackRef.current = null;
    errorCallbackRef.current = null;
    isPausedRef.current = false;
    if (resumeWaiterRef.current) {
      const wake = resumeWaiterRef.current;
      resumeWaiterRef.current = null;
      wake();
    }
    for (const ctrl of abortControllersRef.current) {
      try {
        ctrl.abort();
      } catch {}
    }
    abortControllersRef.current.clear();
    releaseAllBlobUrls();
    queueRef.current = [];
    streamOpenRef.current = false;
    streamEndedRef.current = false;
    drainingRef.current = false;
    prefetchBusyRef.current = false;
    onQueueDoneRef.current = null;
    activeOverrideRef.current = null;
  }, [releaseAllBlobUrls]);

  const stopHardwareSpeech = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
    }
    if (typeof window !== 'undefined') {
      try {
        (window as any).NovaAndroidBridge?.stopOfflineSpeech?.();
      } catch {}
      if ('speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {}
      }
    }
  }, []);

  const fetchNeuralChunk = useCallback(
    async (text: string, gen: number): Promise<PreparedChunk> => {
      const clean = text.trim();
      if (!clean || gen !== speechGenRef.current) return { kind: 'skip' };
      const online =
        (isOnlineRef.current ?? true) && (typeof navigator === 'undefined' || navigator.onLine);
      if (!online) {
        if (gen === speechGenRef.current) {
          setSpeechError('Connect to internet for ElevenLabs studio voice.');
        }
        return { kind: 'skip' };
      }

      const ov = activeOverrideRef.current;
      const charId: CharacterId = ov?.characterId || characterIdRef.current;
      const voiceName = normalizeStudioVoiceURIForCharacter(charId, ov?.voiceURI || voiceURIRef.current);
      const voiceTone = ov?.voiceTone || voiceToneRef.current || 'nova-studio';
      const voiceLabel = voiceLabelRef.current;
      const modelId = modelIdRef.current || 'eleven_multilingual_v2';

      const ctrl = new AbortController();
      abortControllersRef.current.add(ctrl);
      const timer = setTimeout(() => {
        try {
          ctrl.abort();
        } catch {}
      }, 15000);

      try {
        const authHeaders = await getAuthHeaders();
        const res = await fetch(apiUrl('/api/tts'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          signal: ctrl.signal,
          body: JSON.stringify({
            text: clean,
            characterId: charId,
            voiceName,
            voiceLabel,
            voiceTone,
            modelId,
          }),
        });
        if (gen !== speechGenRef.current) return { kind: 'skip' };
        if (res.ok) {
          const data = await res.json();
          if (gen !== speechGenRef.current) return { kind: 'skip' };
          if (data?.success && data.audioBase64) {
            const { url, isObjectUrl } = base64ToAudioUrl(data.audioBase64, data.format || 'audio/mpeg');
            if (isObjectUrl) blobUrlsRef.current.add(url);
            setSpeechError(null);
            return {
              kind: 'audio',
              url,
              isObjectUrl,
              label: data.voice || getStudioVoiceDisplayLabel(charId, voiceName, voiceLabel),
              text: clean,
            };
          }
          // Never silently substitute a fake/warped robotic device voice!
          setSpeechError(
            data?.reason === 'missing_key'
              ? 'Add ELEVENLABS_API_KEY in Settings > Secrets to enable real ElevenLabs voices.'
              : data?.reason === 'invalid_key'
                ? 'Invalid ELEVENLABS_API_KEY. Please update it in Settings > Secrets.'
                : data?.reason === 'quota_exceeded'
                  ? 'ElevenLabs character credits finished on this API key.'
                  : data?.reason === 'voice_not_found'
                    ? 'Voice not found on your ElevenLabs account. Tap Refresh Voices in Settings.'
                    : data?.reason === 'rate_limited'
                      ? 'ElevenLabs voice is busy briefly. Tap Play again.'
                      : data?.message || 'ElevenLabs studio voice temporarily unavailable.'
          );
          return { kind: 'skip' };
        }
        setSpeechError('ElevenLabs voice connection failed. Please try again.');
      } catch {
        if (gen !== speechGenRef.current) return { kind: 'skip' };
        setSpeechError('ElevenLabs voice timed out. Please try again.');
      } finally {
        clearTimeout(timer);
        abortControllersRef.current.delete(ctrl);
      }

      return { kind: 'skip' };
    },
    []
  );

  const schedulePrefetch = useCallback(
    (gen: number) => {
      if (prefetchBusyRef.current || gen !== speechGenRef.current) return;
      const next = queueRef.current.find((item) => item.preparedPromise === null);
      if (!next) return;
      prefetchBusyRef.current = true;
      next.preparedPromise = fetchNeuralChunk(next.text, gen).finally(() => {
        if (gen === speechGenRef.current) {
          prefetchBusyRef.current = false;
        }
      });
    },
    [fetchNeuralChunk]
  );

  const drainQueue = useCallback(
    async (gen: number) => {
      if (drainingRef.current || gen !== speechGenRef.current) return;
      drainingRef.current = true;

      try {
        while (gen === speechGenRef.current && queueRef.current.length > 0) {
          if (isPausedRef.current) {
            await new Promise<void>((resolve) => {
              resumeWaiterRef.current = resolve;
            });
            if (gen !== speechGenRef.current) return;
          }

          const item = queueRef.current.shift()!;
          const prepared = await (item.preparedPromise || fetchNeuralChunk(item.text, gen));

          if (gen !== speechGenRef.current) {
            if (prepared.kind === 'audio' && prepared.isObjectUrl) releaseBlobUrl(prepared.url);
            return;
          }
          if (isPausedRef.current) {
            await new Promise<void>((resolve) => {
              resumeWaiterRef.current = resolve;
            });
            if (gen !== speechGenRef.current) {
              if (prepared.kind === 'audio' && prepared.isObjectUrl) releaseBlobUrl(prepared.url);
              return;
            }
          }
          if (prepared.kind === 'skip') continue;

          if (prepared.kind === 'audio' && audioRef.current) {
            // Defensively silence any lingering Android/browser TTS before playing Gemini WAV
            try {
              (window as any).NovaAndroidBridge?.stopOfflineSpeech?.();
            } catch {}
            if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
              try {
                window.speechSynthesis.cancel();
              } catch {}
            }

            const audioEl = audioRef.current;
            await new Promise<void>((resolve) => {
              const finish = () => {
                if (prepared.isObjectUrl) releaseBlobUrl(prepared.url);
                resolve();
              };
              const onErr = () => {
                endCallbackRef.current = null;
                errorCallbackRef.current = null;
                if (prepared.isObjectUrl) releaseBlobUrl(prepared.url);
                if (gen === speechGenRef.current) {
                  setSpeechError('Could not play ElevenLabs voice audio.');
                }
                resolve();
              };

              endCallbackRef.current = finish;
              errorCallbackRef.current = onErr;
              setActiveVoiceName(prepared.label);

              audioEl.muted = false;
              audioEl.src = prepared.url;
              audioEl.playbackRate = 1.0;
              audioEl.volume = volumeRef.current;
              audioEl
                .play()
                .then(() => {
                  if (gen === speechGenRef.current && !isPausedRef.current) {
                    setPlaybackState('playing');
                    schedulePrefetch(gen);
                  }
                })
                .catch(onErr);
            });
          }
        }
      } finally {
        if (gen === speechGenRef.current) {
          drainingRef.current = false;
          if (queueRef.current.length > 0) {
            void drainQueue(gen);
          } else if (streamEndedRef.current) {
            streamOpenRef.current = false;
            streamEndedRef.current = false;
            setPlaybackState('idle');
            setActiveMessageId(null);
            const done = onQueueDoneRef.current;
            onQueueDoneRef.current = null;
            if (done) done();
          }
        }
      }
    },
    [fetchNeuralChunk, releaseBlobUrl, schedulePrefetch]
  );

  const beginSpeechStream = useCallback(
    (messageId?: string, onAllDone?: () => void) => {
      abortAllTts();
      stopHardwareSpeech();
      if (isAndroidPhoneSilent()) {
        streamOpenRef.current = false;
        streamEndedRef.current = false;
        onQueueDoneRef.current = null;
        setPlaybackState('idle');
        setActiveMessageId(null);
        if (onAllDone) onAllDone();
        return;
      }
      setSpeechError(null);
      streamOpenRef.current = true;
      streamEndedRef.current = false;
      onQueueDoneRef.current = onAllDone || null;
      setPlaybackState('loading');
      if (messageId) setActiveMessageId(messageId);
    },
    [abortAllTts, stopHardwareSpeech]
  );

  const enqueueSpeechChunk = useCallback(
    (rawChunk: string) => {
      if (!streamOpenRef.current) return;
      const parts = splitTextForSpeech(rawChunk, { firstChunkMaxChars: 900, maxChunkChars: 1100 });
      if (parts.length === 0) return;
      const gen = speechGenRef.current;
      for (const p of parts) {
        queueRef.current.push({ text: p, preparedPromise: null });
      }
      if (!drainingRef.current) {
        void drainQueue(gen);
      }
    },
    [drainQueue]
  );

  const endSpeechStream = useCallback(() => {
    if (!streamOpenRef.current) return;
    streamEndedRef.current = true;
    if (!drainingRef.current && queueRef.current.length === 0) {
      streamOpenRef.current = false;
      streamEndedRef.current = false;
      setPlaybackState('idle');
      setActiveMessageId(null);
      const done = onQueueDoneRef.current;
      onQueueDoneRef.current = null;
      if (done) done();
    } else if (!drainingRef.current && queueRef.current.length > 0) {
      void drainQueue(speechGenRef.current);
    }
  }, [drainQueue]);

  const play = useCallback(
    async (
      text: string,
      messageId?: string,
      onEnd?: () => void,
      customVoiceURI?: string,
      customVoiceTone?: string,
      _fast = false,
      customCharacterId?: CharacterId
    ) => {
      const parts = splitTextForSpeech(text, { firstChunkMaxChars: 900, maxChunkChars: 1100 });
      if (parts.length === 0 || isAndroidPhoneSilent()) {
        if (onEnd) onEnd();
        return;
      }

      abortAllTts();
      stopHardwareSpeech();
      setSpeechError(null);

      const charId: CharacterId = customCharacterId || characterIdRef.current;
      const voiceURI = normalizeStudioVoiceURIForCharacter(charId, customVoiceURI || voiceURIRef.current);
      const voiceTone = customVoiceTone || voiceToneRef.current || 'nova-studio';

      activeOverrideRef.current = { characterId: charId, voiceURI, voiceTone };
      streamOpenRef.current = true;
      streamEndedRef.current = true;
      onQueueDoneRef.current = onEnd || null;

      setPlaybackState('loading');
      if (messageId) setActiveMessageId(messageId);

      const gen = speechGenRef.current;
      for (const p of parts) {
        queueRef.current.push({ text: p, preparedPromise: null });
      }
      void drainQueue(gen);
    },
    [abortAllTts, drainQueue, stopHardwareSpeech]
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
    if (resumeWaiterRef.current) {
      const wake = resumeWaiterRef.current;
      resumeWaiterRef.current = null;
      wake();
    }
    if (audioRef.current && audioRef.current.paused && audioRef.current.getAttribute('src')) {
      audioRef.current
        .play()
        .then(() => setPlaybackState('playing'))
        .catch(() => {});
      return;
    }
    if (typeof window !== 'undefined' && window.speechSynthesis?.paused) {
      window.speechSynthesis.resume();
      setPlaybackState('playing');
    }
  }, []);

  const stop = useCallback(() => {
    abortAllTts();
    stopHardwareSpeech();
    setPlaybackState('idle');
    setActiveMessageId(null);
  }, [abortAllTts, stopHardwareSpeech]);

  // Background Speak Mode: MediaSession + WakeLock + Android AudioFocus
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
            title: activeVoiceName || 'Xenosh Voice',
            artist: 'Xenosh',
            album: 'Voice Mode',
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
      } catch {}
    }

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
    const onVis = () => {
      if (
        playbackStateRef.current === 'playing' &&
        audioRef.current &&
        audioRef.current.paused &&
        audioRef.current.getAttribute('src') &&
        !audioRef.current.ended
      ) {
        audioRef.current.play().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // --- Silent MediaRecorder + Adaptive VAD Speech-to-Text ---
  const finalizeAndTranscribe = useCallback(async (chunks: BlobPart[], mimeType: string) => {
    if (captureCancelledRef.current) return;
    const blob = new Blob(chunks, { type: mimeType || 'audio/webm' });
    if (blob.size < 900 || (!speechDetectedRef.current && blob.size < 4500)) {
      setTranscript('');
      setInterimTranscript('');
      onEmptyRef.current?.();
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
        setSpeechError('Voice transcription requires an internet connection.');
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
      if (!res.ok) throw new Error('Transcription failed');

      const data = await res.json();
      const spoken = combineSpeechTranscript('', data?.text || '');
      if (spoken && onCompleteRef.current && !captureCancelledRef.current) {
        setTranscript('');
        onCompleteRef.current(spoken);
      } else if (!captureCancelledRef.current) {
        setTranscript('');
        onEmptyRef.current?.();
      }
    } catch {
      setInterimTranscript('');
      setSpeechError('Could not process voice. Please speak clearly or tap mic again.');
    }
  }, []);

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
        teardownMic();
      }
    } else {
      teardownMic();
    }
  }, [teardownMic]);

  const cancelListening = useCallback(() => {
    listenSeqRef.current += 1;
    captureCancelledRef.current = true;
    recordedChunksRef.current = [];
    setIsListening(false);
    isListeningRef.current = false;
    setTranscript('');
    setInterimTranscript('');
    teardownMic();
  }, [teardownMic]);

  const startListening = useCallback(async () => {
    const seq = ++listenSeqRef.current;
    setSpeechError(null);
    setTranscript('');
    setInterimTranscript('');

    const online = (isOnlineRef.current ?? true) && (typeof navigator === 'undefined' || navigator.onLine);
    if (!online) {
      setIsListening(false);
      isListeningRef.current = false;
      setSpeechError('Voice input requires an internet connection.');
      return;
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setIsListening(false);
      isListeningRef.current = false;
      setSpeechError('Microphone recording is not supported in this browser.');
      return;
    }

    unlockAudioPlayback();
    stop();
    captureCancelledRef.current = true;
    teardownMic();
    captureCancelledRef.current = false;
    speechDetectedRef.current = false;
    speechFramesRef.current = 0;
    noiseFloorRef.current = 0.004;
    recordedChunksRef.current = [];
    captureStartedAtRef.current = Date.now();
    lastSpeechAtRef.current = Date.now();

    try {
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
      const mimeType = selectRecorderMime();
      let recorder: MediaRecorder;
      try {
        recorder = mimeType
          ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 })
          : new MediaRecorder(stream, { audioBitsPerSecond: 64000 });
      } catch {
        recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      }

      const activeMime = recorder.mimeType || mimeType || 'audio/webm';
      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onerror = () => {
        setIsListening(false);
        isListeningRef.current = false;
        teardownMic();
        setSpeechError('Microphone recording interrupted. Tap Mic again.');
      };
      recorder.onstop = () => {
        const chunks = [...recordedChunksRef.current];
        recordedChunksRef.current = [];
        if (micStreamRef.current) {
          micStreamRef.current.getTracks().forEach((t) => t.stop());
          micStreamRef.current = null;
        }
        if (micCtxRef.current) {
          micCtxRef.current.close().catch(() => {});
          micCtxRef.current = null;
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

      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
          if (captureCancelledRef.current || seq !== listenSeqRef.current) {
            ctx.close().catch(() => {});
            return;
          }
          micCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          analyser.smoothingTimeConstant = 0.45;
          src.connect(analyser);

          const data = new Float32Array(analyser.fftSize);
          vadTimerRef.current = setInterval(() => {
            if (!isListeningRef.current || captureCancelledRef.current) return;
            analyser.getFloatTimeDomainData(data);
            let sum = 0;
            for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
            const rms = Math.sqrt(sum / data.length);
            micLevelRef.current = Math.min(1, rms * 6.8);

            const now = Date.now();
            const elapsed = now - captureStartedAtRef.current;
            if (elapsed < 200) {
              noiseFloorRef.current = Math.min(0.022, noiseFloorRef.current * 0.72 + rms * 0.28);
              return;
            }
            const threshold = Math.max(0.0065, Math.min(0.026, noiseFloorRef.current * 2.2));
            if (rms > threshold) {
              speechFramesRef.current += 1;
              if (speechFramesRef.current >= 3) speechDetectedRef.current = true;
              lastSpeechAtRef.current = now;
            } else if (!speechDetectedRef.current) {
              speechFramesRef.current = Math.max(0, speechFramesRef.current - 1);
              noiseFloorRef.current = noiseFloorRef.current * 0.94 + rms * 0.06;
              if (elapsed >= 20000) captureStartedAtRef.current = now;
            } else if (now - lastSpeechAtRef.current >= 1300) {
              stopListening();
            }
          }, 40);
        }
      } catch {}

      maxCaptureTimerRef.current = setTimeout(() => {
        if (isListeningRef.current) stopListening();
      }, 60000);
    } catch (err: any) {
      teardownMic();
      setIsListening(false);
      isListeningRef.current = false;
      const errCode =
        err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError'
          ? 'not-allowed'
          : 'audio-capture';
      const resolved = classifySpeechError(errCode);
      setSpeechError(resolved.userMessage || 'Could not access microphone. Allow mic permission.');
    }
  }, [finalizeAndTranscribe, stop, stopListening, teardownMic, unlockAudioPlayback]);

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
