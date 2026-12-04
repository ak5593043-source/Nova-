import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  CharacterAnimationState,
  CharacterEmotion,
  CharacterId,
  LipSyncFrame,
  SILENT_LIP_SYNC,
} from '../../types/character.ts';
import { getCharacterPortraitUrl } from './characterAssets.ts';
import {
  buildCharacterRig,
  CharacterRig,
  disposeCharacterRig,
  setRigPortraitTexture,
  updateCharacterRigAnimation,
} from './characterRigBuilder.ts';
import { LivingCharacterFallback2D } from './LivingCharacterFallback2D.tsx';

interface LivingCharacterCanvasProps {
  characterId: CharacterId;
  animationState: CharacterAnimationState;
  emotion?: CharacterEmotion;
  theme?: 'light' | 'dark';
  getAudioLevel?: () => number;
  getLipSyncFrame?: () => LipSyncFrame;
  compact?: boolean;
  className?: string;
}

function detectWebGLSupport(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const testCanvas = document.createElement('canvas');
    const gl =
      testCanvas.getContext('webgl2', { powerPreference: 'high-performance' }) ||
      testCanvas.getContext('webgl', { powerPreference: 'high-performance' });
    return Boolean(gl);
  } catch {
    return false;
  }
}

/**
 * Production Three.js WebGL Living 2.5D Ethereal Portrait Stage:
 * - Preloads ultra-detailed Jarvis Female & Jarvis Male ethereal mist portraits
 *   and animates them at 60fps with custom GLSL flowing hair ripples, breathing,
 *   pointer depth parallax, per-character live emotion palettes, vocal radiance,
 *   3D cosmic stardust, and smooth nebula cross-dissolve on character switch.
 */
export const LivingCharacterCanvas: React.FC<LivingCharacterCanvasProps> = ({
  characterId,
  animationState,
  emotion = 'calm',
  theme = 'dark',
  getAudioLevel,
  getLipSyncFrame,
  compact = false,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [webglFailed, setWebglFailed] = useState<boolean>(() => !detectWebGLSupport());

  const livePropsRef = useRef({
    characterId,
    animationState,
    emotion,
    theme,
    getAudioLevel,
    getLipSyncFrame,
    compact,
  });
  livePropsRef.current = {
    characterId,
    animationState,
    emotion,
    theme,
    getAudioLevel,
    getLipSyncFrame,
    compact,
  };

  useEffect(() => {
    if (webglFailed) return;
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer | null = null;
    let scene: THREE.Scene | null = null;
    let camera: THREE.PerspectiveCamera | null = null;
    let activeRig: CharacterRig | null = null;
    let displayedCharId: CharacterId = livePropsRef.current.characterId;
    let switchPhase = 0;
    let pendingCharId: CharacterId | null = null;
    let rafId = 0;
    let disposed = false;

    const loadedTextures: Partial<Record<CharacterId, THREE.Texture>> = {};
    const textureLoader = new THREE.TextureLoader();

    const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 768;

    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;

      const gl = renderer.getContext();
      const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
      const rendererStr = debugInfo ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '') : '';
      const isSoftwareGl = /SwiftShader|llvmpipe|Software/i.test(rendererStr);

      const maxDpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(maxDpr);

      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(36, 1, 0.1, 30);
      camera.position.set(0, 0, livePropsRef.current.compact ? 4.35 : 3.72);
      camera.lookAt(0, 0, 0);

      const particleCount = isSoftwareGl
        ? 75
        : livePropsRef.current.compact
        ? 95
        : isMobileViewport
        ? 130
        : 185;

      // Preload both Female & Male high-detail portrait textures so switching is instant
      const loadPortraitTexture = (cid: CharacterId) => {
        const url = getCharacterPortraitUrl(cid);
        textureLoader.load(
          url,
          (tex) => {
            if (disposed) {
              tex.dispose();
              return;
            }
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.minFilter = THREE.LinearMipmapLinearFilter;
            tex.magFilter = THREE.LinearFilter;
            tex.generateMipmaps = true;
            tex.needsUpdate = true;
            loadedTextures[cid] = tex;
            if (activeRig && displayedCharId === cid) {
              setRigPortraitTexture(activeRig, tex);
            }
          },
          undefined,
          () => {
            if (!disposed && displayedCharId === cid) {
              setWebglFailed(true);
            }
          }
        );
      };

      loadPortraitTexture('jarvis-female');
      loadPortraitTexture('jarvis-male');

      activeRig = buildCharacterRig(displayedCharId, {
        particleCount,
        texture: loadedTextures[displayedCharId] ?? null,
      });
      scene.add(activeRig.root);

      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.display = 'block';
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const syncSize = () => {
        if (!renderer || !camera || !container) return;
        const rect = container.getBoundingClientRect();
        const w = Math.max(120, Math.round(rect.width));
        const h = Math.max(120, Math.round(rect.height));
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        // Keep full portrait comfortably framed across both square & widescreen HUD viewports
        camera.position.z = w / h < 0.95 ? 4.25 : livePropsRef.current.compact ? 4.35 : 3.68;
        camera.updateProjectionMatrix();
      };

      syncSize();

      const resizeObserver = new ResizeObserver(() => syncSize());
      resizeObserver.observe(container);

      const gazeTarget = { x: 0, y: 0 };
      const gazeCurrent = { x: 0, y: 0 };

      const handlePointerMove = (e: PointerEvent) => {
        const rect = container.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
        gazeTarget.x = THREE.MathUtils.clamp(nx, -1, 1);
        gazeTarget.y = THREE.MathUtils.clamp(ny, -1, 1);
      };

      const handlePointerLeave = () => {
        gazeTarget.x = 0;
        gazeTarget.y = 0;
      };

      container.addEventListener('pointermove', handlePointerMove, { passive: true });
      container.addEventListener('pointerleave', handlePointerLeave, { passive: true });

      const handleContextLost = (e: Event) => {
        e.preventDefault();
        setWebglFailed(true);
      };
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false);

      let lastFrameMs = performance.now();
      let elapsed = 0;
      let nextShimmerAt = 2.6 + Math.random() * 2.5;
      let shimmerTimer = -1;

      const animate = (nowMs: number) => {
        if (disposed) return;
        rafId = requestAnimationFrame(animate);

        if (document.hidden) {
          lastFrameMs = nowMs;
          return;
        }

        const dt = Math.min((nowMs - lastFrameMs) / 1000, 0.05);
        lastFrameMs = nowMs;
        elapsed += dt;

        const {
          characterId: wantedCharId,
          animationState: animState,
          emotion: liveEmotion,
          theme: liveTheme,
          getAudioLevel: getLvl,
          getLipSyncFrame: getLip,
        } = livePropsRef.current;

        // Smooth nebula mist dissolve -> swap portrait -> materialize
        if (wantedCharId !== displayedCharId && pendingCharId !== wantedCharId) {
          pendingCharId = wantedCharId;
          switchPhase = 0.001;
        }

        let switchVisualWeight = 0;
        if (switchPhase > 0) {
          switchPhase += dt * 3.0;
          if (switchPhase >= 1.0 && pendingCharId && pendingCharId !== displayedCharId && scene) {
            if (activeRig) {
              scene.remove(activeRig.root);
              disposeCharacterRig(activeRig);
            }
            displayedCharId = pendingCharId;
            activeRig = buildCharacterRig(displayedCharId, {
              particleCount,
              texture: loadedTextures[displayedCharId] ?? null,
            });
            scene.add(activeRig.root);
          }
          if (switchPhase >= 2.0) {
            switchPhase = 0;
            pendingCharId = null;
            switchVisualWeight = 0;
          } else {
            switchVisualWeight = switchPhase <= 1.0 ? switchPhase : 2.0 - switchPhase;
          }
        }

        // Subtle periodic ethereal pulse shimmer
        let blinkWeight = 0;
        if (shimmerTimer < 0 && elapsed >= nextShimmerAt) {
          shimmerTimer = 0;
        }
        if (shimmerTimer >= 0) {
          shimmerTimer += dt;
          const dur = 0.42;
          if (shimmerTimer <= dur) {
            blinkWeight = Math.sin((shimmerTimer / dur) * Math.PI);
          } else {
            shimmerTimer = -1;
            nextShimmerAt = elapsed + 3.0 + Math.random() * 3.0;
          }
        }

        gazeCurrent.x += (gazeTarget.x - gazeCurrent.x) * Math.min(1, dt * 4.5);
        gazeCurrent.y += (gazeTarget.y - gazeCurrent.y) * Math.min(1, dt * 4.5);

        const audioLevel = getLvl ? getLvl() : 0;
        const lipSync = getLip ? getLip() : SILENT_LIP_SYNC;

        if (activeRig) {
          updateCharacterRigAnimation(activeRig, {
            state: switchPhase > 0 ? 'CHARACTER_SWITCH' : animState,
            emotion: liveEmotion,
            time: elapsed,
            dt,
            blinkWeight,
            gazeX: gazeCurrent.x,
            gazeY: gazeCurrent.y,
            audioLevel,
            lipSync,
            switchProgress: switchVisualWeight,
            isLightMode: liveTheme === 'light',
          });
        }

        if (renderer && scene && camera) {
          renderer.render(scene, camera);
        }
      };

      rafId = requestAnimationFrame(animate);

      return () => {
        disposed = true;
        cancelAnimationFrame(rafId);
        resizeObserver.disconnect();
        container.removeEventListener('pointermove', handlePointerMove);
        container.removeEventListener('pointerleave', handlePointerLeave);
        renderer?.domElement.removeEventListener('webglcontextlost', handleContextLost);
        if (activeRig && scene) {
          scene.remove(activeRig.root);
          disposeCharacterRig(activeRig);
          activeRig = null;
        }
        Object.values(loadedTextures).forEach((tex) => tex?.dispose());
        renderer?.dispose();
        if (renderer?.domElement && renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      };
    } catch (err) {
      console.warn('WebGL portrait stage unavailable, activating 2D fallback:', err);
      setWebglFailed(true);
    }
  }, [webglFailed]);

  if (webglFailed) {
    return (
      <LivingCharacterFallback2D
        characterId={characterId}
        animationState={animationState}
        emotion={emotion}
        theme={theme}
        getAudioLevel={getAudioLevel}
        getLipSyncFrame={getLipSyncFrame}
        className={className}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      data-testid="living-character-3d-stage"
      data-character={characterId}
      data-animation-state={animationState}
      data-emotion={emotion}
      className={`relative h-full w-full touch-pan-y select-none ${className}`}
      style={{
        WebkitMaskImage:
          'radial-gradient(ellipse 50% 50% at 50% 49%, rgba(0,0,0,1) 54%, rgba(0,0,0,0.68) 74%, rgba(0,0,0,0) 97%)',
        maskImage:
          'radial-gradient(ellipse 50% 50% at 50% 49%, rgba(0,0,0,1) 54%, rgba(0,0,0,0.68) 74%, rgba(0,0,0,0) 97%)',
      }}
      aria-label={`${characterId === 'jarvis-male' ? 'Jarvis Male' : 'Jarvis Female'} ethereal AI companion`}
    />
  );
};
