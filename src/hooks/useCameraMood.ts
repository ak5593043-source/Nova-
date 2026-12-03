import { useEffect, useRef, useState, useCallback } from 'react';
import { apiUrl } from '../utils/apiBase.ts';

export type DetectedMoodKind = 'happy' | 'sad' | 'tired' | 'stressed' | 'neutral';

export interface DetectedUserMood {
  mood: DetectedMoodKind;
  confidence: number;
  observation: string;
  updatedAt: number;
}

const NEUTRAL_MOOD: DetectedUserMood = {
  mood: 'neutral',
  confidence: 0,
  observation: '',
  updatedAt: 0,
};

/**
 * Privacy-safe, zero-UI-clutter background facial expression sensing for Live Voice Mode.
 * - Activates ONLY while Live Voice Mode is open.
 * - Gracefully does nothing if front camera is denied or unavailable (never blocks mic/voice).
 * - Captures a tiny low-res frame in memory and immediately releases the camera stream on close/hide.
 */
export function useCameraMood(enabled: boolean) {
  const [detectedMood, setDetectedMood] = useState<DetectedUserMood>(NEUTRAL_MOOD);
  const moodRef = useRef<DetectedUserMood>(NEUTRAL_MOOD);
  moodRef.current = detectedMood;

  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inFlightRef = useRef<boolean>(false);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.pause();
        videoRef.current.srcObject = null;
      } catch {}
      videoRef.current = null;
    }
  }, []);

  const sampleOnce = useCallback(async (): Promise<DetectedUserMood> => {
    if (inFlightRef.current) return moodRef.current;
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0) {
      return moodRef.current;
    }

    inFlightRef.current = true;
    try {
      if (!canvasRef.current) {
        canvasRef.current = document.createElement('canvas');
      }
      const canvas = canvasRef.current;
      canvas.width = 256;
      canvas.height = 192;
      const ctx = canvas.getContext('2d');
      if (!ctx) return moodRef.current;

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.55);

      const res = await fetch(apiUrl('/api/mood/analyze'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: dataUrl }),
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) return moodRef.current;

      const data = await res.json();
      const next: DetectedUserMood = {
        mood:
          data?.mood === 'happy' ||
          data?.mood === 'sad' ||
          data?.mood === 'tired' ||
          data?.mood === 'stressed'
            ? data.mood
            : 'neutral',
        confidence: typeof data?.confidence === 'number' ? data.confidence : 0,
        observation: typeof data?.observation === 'string' ? data.observation : '',
        updatedAt: Date.now(),
      };
      moodRef.current = next;
      setDetectedMood(next);
      return next;
    } catch {
      return moodRef.current;
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      stopCamera();
      return;
    }

    let cancelled = false;
    let intervalId: ReturnType<typeof setInterval> | null = null;
    let initialTimer: ReturnType<typeof setTimeout> | null = null;

    const handleVisibility = () => {
      if (document.hidden) {
        stopCamera();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    (async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 320 },
            height: { ideal: 240 },
            frameRate: { ideal: 8, max: 15 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.srcObject = stream;
        videoRef.current = video;
        await video.play().catch(() => {});

        if (cancelled) {
          stopCamera();
          return;
        }

        // Quick initial expression check after camera auto-exposure settles (~650ms)
        initialTimer = setTimeout(() => {
          if (!cancelled) {
            void sampleOnce();
          }
        }, 650);

        // Gentle periodic background refresh while Voice Mode stays open
        intervalId = setInterval(() => {
          if (!cancelled && !document.hidden) {
            void sampleOnce();
          }
        }, 24000);
      } catch {
        // Camera denied or unavailable — silently continue Voice Mode without disruption
      }
    })();

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (initialTimer) clearTimeout(initialTimer);
      if (intervalId) clearInterval(intervalId);
      stopCamera();
    };
  }, [enabled, stopCamera, sampleOnce]);

  return {
    detectedMood,
    moodRef,
    sampleMoodNow: sampleOnce,
  };
}
