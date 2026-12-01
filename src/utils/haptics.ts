export type HapticPattern = number | number[];

export const HAPTIC_PATTERNS = {
  /** Crisp single tactile click when sending a message via nova-send-orb */
  sendOrb: 14,
  /** Subtle double-pulse confirmation when stopping active generation via nova-send-orb */
  stopOrb: [12, 32, 12] as number[],
  /** Tactile ascending pulse when opening Voice Mode */
  voiceModeOn: [16, 38, 22] as number[],
  /** Soft single release pulse when exiting Voice Mode */
  voiceModeOff: 12,
  /** Distinct start/stop tactile pulses for microphone toggle */
  micStart: [14, 30, 14] as number[],
  micStop: 12,
} as const;

/**
 * Safely invokes `navigator.vibrate()` when supported by the browser/device.
 * Never throws on unsupported platforms (desktop browsers, iOS Safari, restricted iframes).
 */
export function triggerHaptic(pattern: HapticPattern): boolean {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      return navigator.vibrate(pattern);
    }
  } catch {
    // Ignore vibration errors in restricted environments
  }
  return false;
}
