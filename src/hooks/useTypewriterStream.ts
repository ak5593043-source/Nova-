import { useEffect, useRef, useState } from 'react';

export const TYPEWRITER_TRAIL_DURATION_MS = 2400;

interface UseTypewriterStreamParams {
  messageId: string;
  fullText: string;
  isStreaming: boolean;
  onProgress?: () => void;
}

export interface UseTypewriterStreamResult {
  visibleText: string;
  isTyping: boolean;
  isTrailActive: boolean;
  showCursor: boolean;
  animNow: number;
  revealTimesRef: React.MutableRefObject<number[]>;
}

function isReducedMotionPreferred(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (document.documentElement.getAttribute('data-reduced-motion') === 'true') return true;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

/**
 * Ensures we never slice in the middle of a UTF-16 emoji surrogate pair
 * or detach Hindi/Devanagari combining matras from their base consonant.
 */
function snapToGraphemeBoundary(text: string, index: number): number {
  let end = Math.min(text.length, Math.max(0, index));
  if (end <= 0 || end >= text.length) return end;

  // Keep UTF-16 surrogate pairs together (emojis, math symbols)
  const prevCode = text.charCodeAt(end - 1);
  if (prevCode >= 0xd800 && prevCode <= 0xdbff && end < text.length) {
    end += 1;
  }

  // Pull trailing combining marks / Devanagari matras / ZWJ sequences into the same beat
  while (end < text.length) {
    const code = text.charCodeAt(end);
    const isCombining =
      (code >= 0x0300 && code <= 0x036f) || // Combining diacritics
      (code >= 0x0900 && code <= 0x0903) || // Devanagari chandrabindu / anusvara / visarga
      (code >= 0x093a && code <= 0x094f) || // Devanagari vowel signs (matras) & virama/halant
      (code >= 0x0951 && code <= 0x0957) || // Devanagari stress / vowel signs
      (code >= 0x0962 && code <= 0x0963) || // Devanagari vocalic signs
      code === 0xfe0f || // Emoji variation selector
      code === 0x200d; // Zero-width joiner
    if (!isCombining) break;
    end += 1;
    // If ZWJ, pull the joined emoji/character too
    if (code === 0x200d && end < text.length) {
      const nextCode = text.charCodeAt(end);
      end += nextCode >= 0xd800 && nextCode <= 0xdbff && end + 1 < text.length ? 2 : 1;
    }
  }

  return end;
}

export function useTypewriterStream({
  messageId,
  fullText,
  isStreaming,
  onProgress,
}: UseTypewriterStreamParams): UseTypewriterStreamResult {
  const reducedMotion = isReducedMotionPreferred();

  // Only animate messages that actually streamed live during this mount (never historical chats)
  const wasLiveRef = useRef<boolean>(Boolean(isStreaming));
  if (isStreaming && !wasLiveRef.current) {
    wasLiveRef.current = true;
  }

  const prevMessageIdRef = useRef<string>(messageId);
  const revealTimesRef = useRef<number[]>([]);
  const revealedLenRef = useRef<number>(
    wasLiveRef.current && !reducedMotion ? 0 : fullText.length
  );
  const charCarryRef = useRef<number>(0);
  const lastRevealAtRef = useRef<number>(0);
  const lastProgressNotifyRef = useRef<number>(0);
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;

  const [renderTick, setRenderTick] = useState<{
    len: number;
    now: number;
    trailActive: boolean;
  }>(() => ({
    len: wasLiveRef.current && !reducedMotion ? 0 : fullText.length,
    now: typeof performance !== 'undefined' ? performance.now() : Date.now(),
    trailActive: Boolean(isStreaming && !reducedMotion),
  }));

  // Reset state if messageId changes or content was cleared for regeneration
  useEffect(() => {
    if (prevMessageIdRef.current !== messageId) {
      prevMessageIdRef.current = messageId;
      wasLiveRef.current = Boolean(isStreaming);
      revealTimesRef.current = [];
      charCarryRef.current = 0;
      lastRevealAtRef.current = 0;
      const initialLen = wasLiveRef.current && !reducedMotion ? 0 : fullText.length;
      revealedLenRef.current = initialLen;
      setRenderTick({
        len: initialLen,
        now: performance.now(),
        trailActive: Boolean(isStreaming && !reducedMotion),
      });
    } else if (fullText.length === 0 && revealedLenRef.current > 0) {
      revealTimesRef.current = [];
      charCarryRef.current = 0;
      lastRevealAtRef.current = 0;
      revealedLenRef.current = 0;
      setRenderTick({
        len: 0,
        now: performance.now(),
        trailActive: Boolean(isStreaming && !reducedMotion),
      });
    }
  }, [messageId, fullText.length, isStreaming, reducedMotion]);

  // Keep live values accessible inside rAF without restarting the loop on every SSE chunk
  const fullTextRef = useRef(fullText);
  fullTextRef.current = fullText;
  const isStreamingRef = useRef(isStreaming);
  isStreamingRef.current = isStreaming;
  const rafIdRef = useRef<number>(0);
  const prevFrameTimeRef = useRef<number>(0);
  const lastCommitTimeRef = useRef<number>(0);

  // Cancel any active animation frame only on unmount
  useEffect(() => {
    return () => {
      if (rafIdRef.current) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
    };
  }, []);

  useEffect(() => {
    // Historical messages or reduced motion: show instantly with zero timer overhead
    if (!wasLiveRef.current || reducedMotion) {
      if (rafIdRef.current) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      if (revealedLenRef.current !== fullText.length || renderTick.trailActive) {
        revealedLenRef.current = fullText.length;
        setRenderTick({
          len: fullText.length,
          now: performance.now(),
          trailActive: false,
        });
      }
      return;
    }

    const needsTyping = revealedLenRef.current < fullText.length;
    const nowInit = performance.now();
    const needsCooldown =
      lastRevealAtRef.current > 0 &&
      nowInit - lastRevealAtRef.current < TYPEWRITER_TRAIL_DURATION_MS + 140;

    if (!isStreaming && !needsTyping && !needsCooldown) {
      if (renderTick.trailActive) {
        setRenderTick((prev) => ({ ...prev, len: fullText.length, trailActive: false }));
      }
      return;
    }

    // If loop is already running, let it seamlessly consume the newly arrived fullTextRef
    if (rafIdRef.current) return;

    prevFrameTimeRef.current = performance.now();
    lastCommitTimeRef.current = 0;

    const tick = (frameNow: number) => {
      const dt = Math.min(64, Math.max(0, frameNow - prevFrameTimeRef.current));
      prevFrameTimeRef.current = frameNow;

      const targetText = fullTextRef.current;
      const targetLen = targetText.length;

      // Guard if targetText shrank (e.g. PDF JSON stripped at stream completion)
      if (revealedLenRef.current > targetLen) {
        revealedLenRef.current = targetLen;
      }

      const backlog = targetLen - revealedLenRef.current;
      let advanced = false;

      if (backlog > 0) {
        // Natural typewriter pacing (~44 chars/s) that smoothly accelerates on long replies
        let charsPerSec = 44;
        if (backlog > 55) {
          charsPerSec = Math.min(320, 44 + (backlog - 55) * 1.15);
        }

        // Subtle organic cadence on punctuation when backlog is small
        if (backlog < 90 && revealedLenRef.current > 0) {
          const prevChar = targetText[revealedLenRef.current - 1];
          if (prevChar === '.' || prevChar === '!' || prevChar === '?' || prevChar === '\n') {
            charsPerSec *= 0.48;
          } else if (prevChar === ',' || prevChar === ':' || prevChar === ';') {
            charsPerSec *= 0.74;
          }
        }

        charCarryRef.current += (charsPerSec * dt) / 1000;
        const step = Math.floor(charCarryRef.current);

        if (step >= 1) {
          charCarryRef.current -= step;
          const nextLen = snapToGraphemeBoundary(
            targetText,
            Math.min(targetLen, revealedLenRef.current + step)
          );
          if (nextLen > revealedLenRef.current) {
            revealedLenRef.current = nextLen;
            lastRevealAtRef.current = frameNow;
            advanced = true;

            if (frameNow - lastProgressNotifyRef.current > 110) {
              lastProgressNotifyRef.current = frameNow;
              onProgressRef.current?.();
            }
          }
        }
      }

      const stillTyping = revealedLenRef.current < targetLen;
      const stillStreaming = isStreamingRef.current;
      const elapsedSinceLastChar =
        lastRevealAtRef.current > 0 ? frameNow - lastRevealAtRef.current : Infinity;
      const stillCoolingDown =
        lastRevealAtRef.current > 0 &&
        elapsedSinceLastChar < TYPEWRITER_TRAIL_DURATION_MS + 140;

      const keepRunning = stillTyping || stillStreaming || stillCoolingDown;

      // Commit React updates at a crisp ~30ms interval while typing or ~45ms while fading out
      const commitInterval = stillTyping || advanced ? 30 : 45;
      if (frameNow - lastCommitTimeRef.current >= commitInterval || !keepRunning) {
        lastCommitTimeRef.current = frameNow;
        setRenderTick({
          len: revealedLenRef.current,
          now: frameNow,
          trailActive: keepRunning && revealedLenRef.current > 0,
        });
      }

      if (keepRunning) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      } else {
        rafIdRef.current = 0;
      }
    };

    rafIdRef.current = window.requestAnimationFrame(tick);
  }, [fullText.length, isStreaming, reducedMotion, renderTick.trailActive]);

  if (!wasLiveRef.current || reducedMotion) {
    return {
      visibleText: fullText,
      isTyping: Boolean(isStreaming),
      isTrailActive: false,
      showCursor: false,
      animNow: renderTick.now,
      revealTimesRef,
    };
  }

  const clampedLen = Math.min(renderTick.len, fullText.length);
  const visibleText = clampedLen >= fullText.length ? fullText : fullText.slice(0, clampedLen);
  const isCatchingUp = clampedLen < fullText.length;
  const isTyping = Boolean(isStreaming || isCatchingUp);
  const showCursor = isTyping && visibleText.length > 0;

  return {
    visibleText,
    isTyping,
    isTrailActive: renderTick.trailActive && visibleText.length > 0,
    showCursor,
    animNow: renderTick.now,
    revealTimesRef,
  };
}
