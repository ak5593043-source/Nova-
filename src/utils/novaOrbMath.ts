export type NovaOrbState = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface OrbDynamics {
  scale: number;
  wobbleAmp: number;
  flowSpeed: number;
  ringExpand: number;
  glowIntensity: number;
}

/**
 * Computes smooth physical dynamics for the NOVA fluid liquid-aurora sphere
 * from the current assistant state and normalized live audio amplitude (0..1).
 */
export function computeOrbDynamics(state: NovaOrbState, audioLevel: number): OrbDynamics {
  const lvl = Math.max(0, Math.min(1, Number.isFinite(audioLevel) ? audioLevel : 0));

  switch (state) {
    case 'speaking':
      return {
        scale: 1 + lvl * 0.22,
        wobbleAmp: 0.065 + lvl * 0.16,
        flowSpeed: 1.7 + lvl * 1.4,
        ringExpand: 0.18 + lvl * 0.42,
        glowIntensity: 0.52 + lvl * 0.45,
      };
    case 'listening':
      return {
        scale: 1 + lvl * 0.18,
        wobbleAmp: 0.05 + lvl * 0.14,
        flowSpeed: 1.35 + lvl * 1.15,
        ringExpand: 0.14 + lvl * 0.36,
        glowIntensity: 0.45 + lvl * 0.4,
      };
    case 'thinking':
      return {
        scale: 0.98,
        wobbleAmp: 0.085,
        flowSpeed: 2.2,
        ringExpand: 0.22,
        glowIntensity: 0.56,
      };
    case 'idle':
    default:
      return {
        scale: 1,
        wobbleAmp: 0.032,
        flowSpeed: 0.65,
        ringExpand: 0.06,
        glowIntensity: 0.28,
      };
  }
}

/**
 * Evaluates a smooth organic closed-loop harmonic radius at angle theta (radians)
 * for layered fluid aurora membranes inside NovaOrb.
 */
export function evaluateHarmonicRadius(
  baseRadius: number,
  theta: number,
  time: number,
  wobbleAmp: number,
  layerIndex: number
): number {
  const phase = layerIndex * 1.37;
  const wave1 = Math.sin(theta * 3 + time * 1.4 + phase) * 0.48;
  const wave2 = Math.cos(theta * 5 - time * 1.9 + phase * 1.3) * 0.3;
  const wave3 = Math.sin(theta * 2 + time * 0.9 - phase * 0.7) * 0.22;
  const modulation = 1 + wobbleAmp * (wave1 + wave2 + wave3);
  return Math.max(baseRadius * 0.55, baseRadius * modulation);
}
