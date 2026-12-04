import * as THREE from 'three';
import {
  CharacterAnimationState,
  CharacterEmotion,
  CharacterId,
  getCharacterEmotionConfig,
  LipSyncFrame,
} from '../../types/character.ts';

interface LivingPortraitUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTexture: THREE.IUniform<THREE.Texture | null>;
  uHasTexture: THREE.IUniform<number>;
  uTime: THREE.IUniform<number>;
  uFlowTime: THREE.IUniform<number>;
  uBreath: THREE.IUniform<number>;
  uGaze: THREE.IUniform<THREE.Vector2>;
  uPrimaryColor: THREE.IUniform<THREE.Color>;
  uSecondaryColor: THREE.IUniform<THREE.Color>;
  uSparkColor: THREE.IUniform<THREE.Color>;
  uEmotionTintStrength: THREE.IUniform<number>;
  uEnergy: THREE.IUniform<number>;
  uSpeakLevel: THREE.IUniform<number>;
  uLipOpen: THREE.IUniform<number>;
  uLipWide: THREE.IUniform<number>;
  uLipRound: THREE.IUniform<number>;
  uListenLevel: THREE.IUniform<number>;
  uThinkLevel: THREE.IUniform<number>;
  uDissolve: THREE.IUniform<number>;
  uIsMale: THREE.IUniform<number>;
  uBlinkShimmer: THREE.IUniform<number>;
  uLightMode: THREE.IUniform<number>;
}

export interface CharacterRig {
  characterId: CharacterId;
  root: THREE.Group;
  portraitGroup: THREE.Group;
  portraitMesh: THREE.Mesh;
  portraitMat: THREE.ShaderMaterial;
  auraHaloMesh: THREE.Mesh;
  auraHaloMat: THREE.MeshBasicMaterial;
  listeningWaveRing: THREE.Mesh;
  listeningWaveMat: THREE.MeshBasicMaterial;
  thinkingArcRing: THREE.Mesh;
  thinkingArcMat: THREE.MeshBasicMaterial;
  particleSystem: THREE.Points;
  particleBasePositions: Float32Array;
  particlePhases: Float32Array;
  particleMat: THREE.PointsMaterial;
  currentPrimary: THREE.Color;
  currentSecondary: THREE.Color;
  currentSpark: THREE.Color;
  flowTime: number;
  disposables: Array<{ dispose: () => void }>;
}

function createSoftGlowSpriteTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.28, 'rgba(186, 248, 255, 0.85)');
    grad.addColorStop(0.62, 'rgba(64, 204, 232, 0.25)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createSoftHaloTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(120, 236, 255, 0.55)');
    grad.addColorStop(0.42, 'rgba(56, 189, 248, 0.18)');
    grad.addColorStop(0.76, 'rgba(14, 116, 144, 0.05)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

const LIVING_PORTRAIT_VERT = /* glsl */ `
  uniform float uFlowTime;
  uniform float uBreath;
  uniform float uSpeakLevel;
  uniform float uLipOpen;
  uniform float uIsMale;
  uniform float uDissolve;
  uniform vec2 uGaze;

  varying vec2 vUv;
  varying float vDepthRelief;

  void main() {
    vUv = uv;
    vec3 pos = position;

    // Smooth 2.5D anatomical depth relief (head sphere + draped chest mound)
    float headDist = length((uv - vec2(0.50, 0.67)) * vec2(1.45, 1.18));
    float headRelief = smoothstep(0.52, 0.0, headDist) * 0.24;

    float torsoDist = length((uv - vec2(0.50, 0.24)) * vec2(0.92, 1.25));
    float torsoRelief = smoothstep(0.68, 0.0, torsoDist) * 0.18;

    float relief = max(headRelief, torsoRelief);
    vDepthRelief = relief;

    // Gentle living breathing chest expansion (zero distortion on face)
    float chestMask = smoothstep(0.56, 0.18, uv.y) * smoothstep(0.02, 0.22, uv.y);
    pos.y += chestMask * uBreath * 0.026;
    pos.z += relief + chestMask * uBreath * 0.045;

    // Subtle real-time lower-jaw vertical articulation synchronized to speech amplitude
    vec2 mouthCenter = vec2(0.50, uIsMale > 0.5 ? 0.566 : 0.578);
    float jawRegion = smoothstep(0.11, 0.015, length((uv - (mouthCenter - vec2(0.0, 0.036))) * vec2(1.45, 1.25)));
    pos.y -= jawRegion * uLipOpen * 0.032;
    pos.z += jawRegion * uLipOpen * 0.018;

    // Soft organic silk & hair Z-undulation at outer edges
    float outerHairMask = smoothstep(0.14, 0.44, abs(uv.x - 0.5)) * smoothstep(0.95, 0.12, uv.y);
    float silkRipple = sin(uv.y * 7.5 - uFlowTime * 1.85 + uv.x * 5.0) * 0.028 * (1.0 + uSpeakLevel * 0.7);
    pos.z += outerHairMask * silkRipple;

    // Subtle dissolve swirl expansion on character switch
    if (uDissolve > 0.001) {
      float rad = length(uv - 0.5);
      pos.z += uDissolve * 0.32 * sin(rad * 10.0 - uFlowTime * 4.0);
    }

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const LIVING_PORTRAIT_FRAG = /* glsl */ `
  uniform sampler2D uTexture;
  uniform float uHasTexture;
  uniform float uTime;
  uniform float uFlowTime;
  uniform float uBreath;
  uniform vec2 uGaze;
  uniform vec3 uPrimaryColor;
  uniform vec3 uSecondaryColor;
  uniform vec3 uSparkColor;
  uniform float uEmotionTintStrength;
  uniform float uEnergy;
  uniform float uSpeakLevel;
  uniform float uLipOpen;
  uniform float uLipWide;
  uniform float uLipRound;
  uniform float uListenLevel;
  uniform float uThinkLevel;
  uniform float uDissolve;
  uniform float uIsMale;
  uniform float uBlinkShimmer;
  uniform float uLightMode;

  varying vec2 vUv;
  varying float vDepthRelief;

  float softWave(vec2 p, float t) {
    float w = sin(p.y * 10.0 - t * 1.9 + p.x * 4.5);
    w += 0.55 * cos(p.y * 16.5 - t * 2.5 - p.x * 6.5);
    return w;
  }

  void main() {
    if (uHasTexture < 0.5) {
      discard;
    }

    vec2 uv = vUv;

    // 1. Protect crisp central face & earrings; let flowing hair & silk drapery sway organically
    float faceProtect = smoothstep(0.10, 0.24, length((uv - vec2(0.50, 0.68)) * vec2(1.15, 0.92)));
    float lowerSilkMask = smoothstep(0.54, 0.12, uv.y);
    float sideHairMask = smoothstep(0.11, 0.36, abs(uv.x - 0.50)) * smoothstep(0.96, 0.18, uv.y);
    float fluidMask = clamp(max(sideHairMask * 1.0, lowerSilkMask * 0.65) * faceProtect, 0.0, 1.0);

    // Subtle living wind flow through hair strands & translucent shawl folds
    float windAmp = (uIsMale > 0.5 ? 0.0055 : 0.0082) * (1.0 + uSpeakLevel * 0.55 + uThinkLevel * 0.4);
    float w1 = softWave(uv, uFlowTime);
    float w2 = softWave(uv * 1.35 + vec2(1.7, -0.8), uFlowTime * 0.85);
    vec2 flowOffset = vec2(w1 * windAmp, w2 * windAmp * 0.55) * fluidMask;

    // Natural chest breathing UV lift
    float breathZone = smoothstep(0.56, 0.16, uv.y);
    vec2 breathOffset = vec2(0.0, -uBreath * 0.0075 * breathZone);

    // Gentle 2.5D depth parallax responding to pointer/touch gaze
    vec2 parallaxOffset = -uGaze * vDepthRelief * 0.042;

    // Swirling nebula ripple during character switch
    vec2 switchOffset = vec2(0.0);
    if (uDissolve > 0.001) {
      vec2 centered = uv - 0.5;
      float angle = uDissolve * 1.65 * (0.6 - length(centered));
      float cs = cos(angle);
      float sn = sin(angle);
      vec2 rotated = vec2(centered.x * cs - centered.y * sn, centered.x * sn + centered.y * cs);
      switchOffset = (rotated - centered) + vec2(sin(uv.y * 22.0 + uFlowTime * 6.0), cos(uv.x * 22.0)) * uDissolve * 0.032;
    }

    // Real-time audio-driven lip-sync UV articulation (parts upper & lower lips + subtle cheek stretch)
    vec2 mouthCenter = vec2(0.50, uIsMale > 0.5 ? 0.566 : 0.578);
    vec2 lipDelta = uv - mouthCenter;
    float lipWidthScale = mix(1.0, 0.86, clamp(uLipWide, 0.0, 1.0)) * mix(1.0, 1.18, clamp(uLipRound, 0.0, 1.0));
    float lipEnvelope = smoothstep(0.068, 0.0, length(vec2(lipDelta.x * 0.85 * lipWidthScale, lipDelta.y * 1.45)));
    float lipSpread = uLipOpen * 0.017 * lipEnvelope;
    // Lower lip moves slightly downward (positive sample offset pulls upper pixels down), upper lip lifts subtly
    float lipSign = smoothstep(-0.004, 0.006, lipDelta.y) * 2.0 - 1.0;
    vec2 lipUvOffset = vec2(
      -lipDelta.x * (uLipWide * 0.14 - uLipRound * 0.12) * lipEnvelope,
      -lipSign * lipSpread * (lipSign < 0.0 ? 1.25 : 0.45)
    );

    vec2 sampleUv = clamp(uv + flowOffset + breathOffset + parallaxOffset + switchOffset + lipUvOffset, vec2(0.003), vec2(0.997));
    vec4 texel = texture2D(uTexture, sampleUv);
    vec3 col = texel.rgb;

    // Measure luminance of the painterly mist artwork
    float lum = dot(col, vec3(0.299, 0.587, 0.114));

    // 2. Luminance-preserving Emotion Chromatic Grading (keeps 100% hair, jhumka & silk detail crisp!)
    vec3 emotionMapped = mix(uSecondaryColor * 0.52, uPrimaryColor * 1.08, smoothstep(0.06, 0.62, lum));
    emotionMapped = mix(emotionMapped, uSparkColor * 1.18, smoothstep(0.58, 0.96, lum));
    col = mix(col, emotionMapped * (0.45 + lum * 1.15), uEmotionTintStrength * smoothstep(0.04, 0.25, lum));

    // 2b. Visible Lip-Sync Mouth Aperture & Luminous Lip Edge while speaking
    if (uLipOpen > 0.015) {
      float halfW = (uIsMale > 0.5 ? 0.036 : 0.032) * (0.88 + uLipWide * 0.28 - uLipRound * 0.18);
      float halfH = 0.003 + uLipOpen * (uIsMale > 0.5 ? 0.015 : 0.014);
      vec2 mouthNorm = vec2(lipDelta.x / max(halfW, 0.005), (lipDelta.y + uLipOpen * 0.003) / max(halfH, 0.002));
      float mouthDist = length(mouthNorm);
      float mouthCavity = smoothstep(1.08, 0.42, mouthDist) * smoothstep(0.015, 0.14, uLipOpen);
      float lipRim = smoothstep(1.42, 0.98, mouthDist) * smoothstep(0.52, 0.96, mouthDist) * smoothstep(0.02, 0.16, uLipOpen);
      // Darken inner mouth cavity organically & softly illuminate outer lip contour
      col = mix(col, col * 0.16 + uSecondaryColor * 0.06, mouthCavity * 0.78);
      col += uSparkColor * (lipRim * 0.24 * (0.5 + uLipOpen * 0.8));
    }

    // 3. Ethereal Living Shimmer: subtle light caustics flowing along hair & dupatta
    float caustic = 0.5 + 0.5 * sin(uv.y * 14.0 - uFlowTime * 2.2 + uv.x * 6.0);
    col += uSparkColor * (caustic * 0.065 * smoothstep(0.20, 0.72, lum) * fluidMask);

    // 4. Audio-Synced Vocal Radiance (poetic bioluminescent glow pulsing from lower face/throat when speaking)
    float vocalDist = length((uv - vec2(0.50, 0.58)) * vec2(1.45, 1.15));
    float vocalCore = smoothstep(0.32, 0.0, vocalDist);
    float vocalRipple = sin(vocalDist * 26.0 - uTime * 11.0) * 0.5 + 0.5;
    float vocalGlow = uSpeakLevel * (vocalCore * 0.34 + vocalCore * vocalRipple * 0.24) * smoothstep(0.08, 0.45, lum);
    col += uSparkColor * vocalGlow;

    // Gentle cheek/face luminous breath & attentive listening highlight
    float faceGlowDist = length((uv - vec2(0.52, 0.67)) * vec2(1.5, 1.2));
    float faceGlow = smoothstep(0.28, 0.0, faceGlowDist);
    col += uPrimaryColor * (faceGlow * (uListenLevel * 0.18 + uBlinkShimmer * 0.09));

    // Subtle overall emotional energy boost
    col *= (0.94 + uEnergy * 0.14);

    // 5. True Seamless Organic Mist Transparency (ZERO rectangular box in BOTH Dark Mode & Light Mode!)
    float edgeX = smoothstep(0.02, 0.22, uv.x) * smoothstep(0.98, 0.78, uv.x);
    float edgeY = smoothstep(0.03, 0.24, uv.y) * smoothstep(0.98, 0.84, uv.y);
    float radialDist = length((uv - vec2(0.50, 0.50)) * vec2(1.08, 1.02));
    float radialMistFade = smoothstep(0.50, 0.26, radialDist);
    float organicBoundary = edgeX * edgeY * radialMistFade;

    float silhouettePresence = smoothstep(0.038, 0.20, lum);
    float softMistHalo = smoothstep(0.018, 0.14, lum) * smoothstep(0.52, 0.20, radialDist);

    // Dark Mode: pure bioluminescent glow emerging directly from open dark canvas
    float darkAlpha = organicBoundary * clamp(max(silhouettePresence, softMistHalo * 0.52), 0.0, 1.0);

    // Light Mode: rich jewel-toned sapphire/teal luminous watercolor presence floating cleanly on light surface
    vec3 deepJewel = mix(vec3(0.05, 0.19, 0.34), uSecondaryColor * 0.62, 0.55);
    vec3 midJewel = mix(vec3(0.04, 0.44, 0.66), uPrimaryColor * 0.78, 0.55);
    vec3 highJewel = mix(vec3(0.32, 0.72, 0.86), uSparkColor * 0.88, 0.45);
    vec3 lightPalette = mix(deepJewel, midJewel, smoothstep(0.08, 0.48, lum));
    lightPalette = mix(lightPalette, highJewel, smoothstep(0.48, 0.92, lum));
    // Add vocal/listening luminous accent in Light Mode too
    lightPalette += uPrimaryColor * (vocalGlow * 0.35 + faceGlow * uListenLevel * 0.12);

    float lightAlpha = organicBoundary * smoothstep(0.05, 0.24, lum) * 0.94;

    vec3 finalCol = mix(col, lightPalette, uLightMode);
    float alpha = mix(darkAlpha, lightAlpha, uLightMode);

    // Smooth radial nebula fade on character switch
    float dissolveMask = clamp(1.0 - uDissolve * 1.18, 0.0, 1.0);
    alpha *= dissolveMask;

    if (alpha < 0.008) discard;
    gl_FragColor = vec4(finalCol, clamp(alpha, 0.0, 1.0));
  }
`;

/**
 * Builds the non-robotic, ultra-detailed 2.5D Living Ethereal Portrait Rig:
 * - Renders the high-resolution Female / Male bioluminescent mist artwork on a
 *   subdivided 2.5D relief mesh with real-time GPU hair flow, natural breathing,
 *   pointer parallax, emotional color grading, vocal radiance, and 3D stardust.
 */
export function buildCharacterRig(
  characterId: CharacterId,
  options: { particleCount?: number; texture?: THREE.Texture | null } = {}
): CharacterRig {
  const isMale = characterId === 'jarvis-male';
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  const initEmotion = getCharacterEmotionConfig(characterId, 'calm');
  const primaryColor = new THREE.Color(initEmotion.primaryHex);
  const secondaryColor = new THREE.Color(initEmotion.secondaryHex);
  const sparkColor = new THREE.Color(initEmotion.sparkHex);

  const root = new THREE.Group();
  const portraitGroup = new THREE.Group();
  root.add(portraitGroup);

  // 1. Soft atmospheric backdrop halo behind the ethereal figure (contained safely inside viewport so it never clips)
  const haloTex = track(createSoftHaloTexture());
  const auraHaloGeo = track(new THREE.PlaneGeometry(2.85, 2.85));
  const auraHaloMat = track(
    new THREE.MeshBasicMaterial({
      map: haloTex,
      color: primaryColor,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const auraHaloMesh = new THREE.Mesh(auraHaloGeo, auraHaloMat);
  auraHaloMesh.position.set(0, 0.04, -0.35);
  portraitGroup.add(auraHaloMesh);

  // 2. High-detail 2.5D Subdivided Living Portrait Mesh
  const portraitGeo = track(new THREE.PlaneGeometry(2.68, 2.68, 44, 44));
  const uniforms: LivingPortraitUniforms = {
    uTexture: { value: options.texture ?? null },
    uHasTexture: { value: options.texture ? 1.0 : 0.0 },
    uTime: { value: 0 },
    uFlowTime: { value: 0 },
    uBreath: { value: 0 },
    uGaze: { value: new THREE.Vector2(0, 0) },
    uPrimaryColor: { value: primaryColor.clone() },
    uSecondaryColor: { value: secondaryColor.clone() },
    uSparkColor: { value: sparkColor.clone() },
    uEmotionTintStrength: { value: 0.16 },
    uEnergy: { value: 1.0 },
    uSpeakLevel: { value: 0 },
    uLipOpen: { value: 0 },
    uLipWide: { value: 0 },
    uLipRound: { value: 0 },
    uListenLevel: { value: 0 },
    uThinkLevel: { value: 0 },
    uDissolve: { value: 0 },
    uIsMale: { value: isMale ? 1.0 : 0.0 },
    uBlinkShimmer: { value: 0 },
    uLightMode: { value: 0 },
  };

  const portraitMat = track(
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: LIVING_PORTRAIT_VERT,
      fragmentShader: LIVING_PORTRAIT_FRAG,
      transparent: true,
      depthWrite: false,
    })
  );

  const portraitMesh = new THREE.Mesh(portraitGeo, portraitMat);
  portraitMesh.position.set(0, -0.02, 0);
  portraitGroup.add(portraitMesh);

  // 3. Delicate Audio-Reactive Listening Sonar Ring behind silhouette
  const listeningWaveGeo = track(new THREE.RingGeometry(1.16, 1.21, 64));
  const listeningWaveMat = track(
    new THREE.MeshBasicMaterial({
      color: primaryColor,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const listeningWaveRing = new THREE.Mesh(listeningWaveGeo, listeningWaveMat);
  listeningWaveRing.position.set(0, 0.02, -0.22);
  root.add(listeningWaveRing);

  // 4. Subtle Thinking Starlight Arc
  const thinkingArcGeo = track(new THREE.TorusGeometry(1.26, 0.009, 10, 72, Math.PI * 1.1));
  const thinkingArcMat = track(
    new THREE.MeshBasicMaterial({
      color: sparkColor,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const thinkingArcRing = new THREE.Mesh(thinkingArcGeo, thinkingArcMat);
  thinkingArcRing.position.set(0, 0.06, -0.24);
  root.add(thinkingArcRing);

  // 5. Layered 3D Cosmic Stardust Motes floating around the portrait
  const particleCount = options.particleCount ?? 170;
  const positions = new Float32Array(particleCount * 3);
  const basePositions = new Float32Array(particleCount * 3);
  const phases = new Float32Array(particleCount);
  const colors = new Float32Array(particleCount * 3);
  const cWhite = new THREE.Color(0xe6fdff);

  for (let i = 0; i < particleCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const radius = 0.65 + Math.random() * 1.45;
    const y = (Math.random() - 0.5) * 2.65;
    const x = Math.cos(theta) * radius;
    const z = (Math.random() - 0.35) * 0.9; // Some motes drift delicately in front, some behind

    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    basePositions[i * 3] = x;
    basePositions[i * 3 + 1] = y;
    basePositions[i * 3 + 2] = z;
    phases[i] = Math.random() * Math.PI * 2;

    const mix = Math.random();
    const chosen = mix < 0.45 ? primaryColor : mix < 0.72 ? secondaryColor : cWhite;
    colors[i * 3] = chosen.r;
    colors[i * 3 + 1] = chosen.g;
    colors[i * 3 + 2] = chosen.b;
  }

  const particleGeo = track(new THREE.BufferGeometry());
  particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  particleGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const glowSprite = track(createSoftGlowSpriteTexture());
  const particleMat = track(
    new THREE.PointsMaterial({
      size: 0.056,
      map: glowSprite,
      vertexColors: true,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );

  const particleSystem = new THREE.Points(particleGeo, particleMat);
  root.add(particleSystem);

  return {
    characterId,
    root,
    portraitGroup,
    portraitMesh,
    portraitMat,
    auraHaloMesh,
    auraHaloMat,
    listeningWaveRing,
    listeningWaveMat,
    thinkingArcRing,
    thinkingArcMat,
    particleSystem,
    particleBasePositions: basePositions,
    particlePhases: phases,
    particleMat,
    currentPrimary: primaryColor.clone(),
    currentSecondary: secondaryColor.clone(),
    currentSpark: sparkColor.clone(),
    flowTime: 0,
    disposables,
  };
}

export function setRigPortraitTexture(rig: CharacterRig, texture: THREE.Texture | null): void {
  const u = rig.portraitMat.uniforms as LivingPortraitUniforms;
  u.uTexture.value = texture;
  u.uHasTexture.value = texture ? 1.0 : 0.0;
}

export interface RigAnimationContext {
  state: CharacterAnimationState;
  emotion: CharacterEmotion;
  time: number;
  dt: number;
  blinkWeight: number;
  gazeX: number;
  gazeY: number;
  audioLevel: number;
  lipSync: LipSyncFrame;
  switchProgress: number;
  isLightMode?: boolean;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));
}

const _tmpPrimary = new THREE.Color();
const _tmpSecondary = new THREE.Color();
const _tmpSpark = new THREE.Color();

/**
 * Animates the ultra-detailed living portrait every frame:
 * - Organic flowing hair waves & silk dupatta wind
 * - Smooth breathing chest motion & natural weightless float
 * - 3D perspective head sway, attentive listening tilt, conversational nods
 * - Distinct per-character emotional color aura & stardust velocity
 * - Audio-synced vocal radiance when speaking & mist cross-dissolve on switch
 */
export function updateCharacterRigAnimation(rig: CharacterRig, ctx: RigAnimationContext): void {
  const {
    state,
    emotion,
    time,
    dt,
    blinkWeight,
    gazeX,
    gazeY,
    audioLevel,
    lipSync,
    switchProgress,
    isLightMode = false,
  } = ctx;
  const isMale = rig.characterId === 'jarvis-male';
  const clampedDt = Math.min(Math.max(dt, 0.001), 0.05);
  const u = rig.portraitMat.uniforms as LivingPortraitUniforms;
  u.uLightMode.value = damp(u.uLightMode.value, isLightMode ? 1.0 : 0.0, 6.0, clampedDt);
  const desiredBlending = isLightMode ? THREE.NormalBlending : THREE.AdditiveBlending;
  if (rig.auraHaloMat.blending !== desiredBlending) {
    rig.auraHaloMat.blending = desiredBlending;
    rig.auraHaloMat.needsUpdate = true;
  }
  if (rig.particleMat.blending !== desiredBlending) {
    rig.particleMat.blending = desiredBlending;
    rig.particleMat.needsUpdate = true;
  }

  const emoCfg = getCharacterEmotionConfig(rig.characterId, emotion);
  const colorLerp = 1 - Math.exp(-3.0 * clampedDt);

  _tmpPrimary.set(emoCfg.primaryHex);
  _tmpSecondary.set(emoCfg.secondaryHex);
  _tmpSpark.set(emoCfg.sparkHex);

  rig.currentPrimary.lerp(_tmpPrimary, colorLerp);
  rig.currentSecondary.lerp(_tmpSecondary, colorLerp);
  rig.currentSpark.lerp(_tmpSpark, colorLerp);

  const stateFlowBoost =
    state === 'CHARACTER_SWITCH'
      ? 2.8
      : state === 'THINKING'
      ? 1.55
      : state === 'SPEAKING'
      ? 1.2 + lipSync.level * 0.9
      : state === 'LISTENING'
      ? 1.15 + audioLevel * 0.7
      : state === 'HAPPY'
      ? 1.35
      : 1.0;

  rig.flowTime += clampedDt * emoCfg.flowSpeed * stateFlowBoost;

  // Natural rhythmic breathing
  const breathRate = (state === 'SPEAKING' ? 2.1 : state === 'LISTENING' ? 1.7 : 1.3) * emoCfg.motionEnergy;
  const breathCycle = Math.sin(time * breathRate);

  // Subtle emotion tint strength: keep 'calm' faithful to original pristine artwork, enrich other emotions!
  const targetTintStrength =
    emotion === 'calm'
      ? 0.14
      : emotion === 'curious'
      ? 0.34
      : emotion === 'focused'
      ? 0.42
      : 0.48;

  const targetEnergy =
    state === 'SPEAKING'
      ? 1.12 + lipSync.level * 0.32
      : state === 'LISTENING'
      ? 1.06 + audioLevel * 0.25
      : state === 'HAPPY'
      ? 1.22
      : state === 'THINKING'
      ? 1.02 + Math.sin(time * 3.8) * 0.08
      : 1.0;

  const speakLevel = state === 'SPEAKING' ? Math.max(0.14, lipSync.level * 0.9 + lipSync.jawOpen * 0.35) : 0;
  const targetLipOpen =
    state === 'SPEAKING'
      ? Math.min(1.0, Math.max(0.04, lipSync.jawOpen * 0.85 + lipSync.level * 0.45))
      : 0;
  const targetLipWide = state === 'SPEAKING' ? Math.min(1.0, lipSync.mouthWide) : 0;
  const targetLipRound = state === 'SPEAKING' ? Math.min(1.0, lipSync.mouthRound) : 0;
  const listenLevel = state === 'LISTENING' ? Math.max(0.25, audioLevel) : 0;
  const thinkLevel = state === 'THINKING' ? 1.0 : 0.0;

  u.uTime.value = time;
  u.uFlowTime.value = rig.flowTime;
  u.uBreath.value = breathCycle;
  u.uGaze.value.set(gazeX, gazeY);
  u.uPrimaryColor.value.copy(rig.currentPrimary);
  u.uSecondaryColor.value.copy(rig.currentSecondary);
  u.uSparkColor.value.copy(rig.currentSpark);
  u.uEmotionTintStrength.value = damp(u.uEmotionTintStrength.value, targetTintStrength, 4.5, clampedDt);
  u.uEnergy.value = damp(u.uEnergy.value, targetEnergy, 6, clampedDt);
  u.uSpeakLevel.value = damp(u.uSpeakLevel.value, speakLevel, 16, clampedDt);
  u.uLipOpen.value = damp(u.uLipOpen.value, targetLipOpen, 24, clampedDt);
  u.uLipWide.value = damp(u.uLipWide.value, targetLipWide, 18, clampedDt);
  u.uLipRound.value = damp(u.uLipRound.value, targetLipRound, 18, clampedDt);
  u.uListenLevel.value = damp(u.uListenLevel.value, listenLevel, 10, clampedDt);
  u.uThinkLevel.value = damp(u.uThinkLevel.value, thinkLevel, 6, clampedDt);
  u.uDissolve.value = switchProgress;
  u.uBlinkShimmer.value = blinkWeight;

  // 3D Portrait Group Posture (living weightless float + gaze tilt + emotional head lean + speaking nod)
  const floatY = Math.sin(time * 1.05) * 0.032 * emoCfg.motionEnergy + (state === 'HAPPY' ? 0.035 : 0);
  rig.portraitGroup.position.y = damp(rig.portraitGroup.position.y, floatY, 5, clampedDt);

  let targetRotY = gazeX * 0.14 + Math.sin(time * 0.55) * 0.035;
  let targetRotX = emoCfg.headPitch * 0.65 - gazeY * 0.10 + Math.sin(time * 0.8) * 0.018;
  let targetRotZ = emoCfg.headTilt * 0.55 + Math.sin(time * 0.45) * 0.016;

  if (state === 'LISTENING') {
    targetRotZ = emoCfg.headTilt * 0.7 + (isMale ? -0.035 : 0.045);
    targetRotX = -0.025 - audioLevel * 0.025;
  } else if (state === 'THINKING') {
    targetRotY = (isMale ? 0.09 : -0.09) + Math.sin(time * 0.7) * 0.04;
    targetRotX = -0.055;
    targetRotZ = isMale ? 0.04 : -0.045;
  } else if (state === 'SPEAKING') {
    targetRotX = emoCfg.headPitch * 0.5 + Math.sin(time * 3.0) * 0.032 * (0.4 + lipSync.level);
    targetRotY = gazeX * 0.09 + Math.sin(time * 1.25) * 0.055;
    targetRotZ = emoCfg.headTilt * 0.45 + Math.cos(time * 1.5) * 0.025;
  } else if (state === 'HAPPY') {
    targetRotX = Math.sin(time * 3.4) * 0.032 - 0.02;
    targetRotZ = emoCfg.headTilt * 0.8 + Math.sin(time * 2.0) * 0.022;
  }

  rig.portraitGroup.rotation.y = damp(rig.portraitGroup.rotation.y, targetRotY, 5.5, clampedDt);
  rig.portraitGroup.rotation.x = damp(rig.portraitGroup.rotation.x, targetRotX, 5.5, clampedDt);
  rig.portraitGroup.rotation.z = damp(rig.portraitGroup.rotation.z, targetRotZ, 5.5, clampedDt);

  const scaleTarget =
    (1.0 + breathCycle * 0.012 + (state === 'LISTENING' ? 0.02 : 0)) * (1.0 - switchProgress * 0.09);
  rig.portraitGroup.scale.setScalar(damp(rig.portraitGroup.scale.x, scaleTarget, 7, clampedDt));

  // Ambient aura halo behind silhouette
  rig.auraHaloMat.color.copy(rig.currentPrimary);
  const targetHaloOpacity =
    (0.36 + speakLevel * 0.28 + listenLevel * 0.22 + (state === 'HAPPY' ? 0.16 : 0)) * (1 - switchProgress);
  rig.auraHaloMat.opacity = damp(rig.auraHaloMat.opacity, targetHaloOpacity, 7, clampedDt);

  // Listening / Speaking Sonar Ring
  const ringEnergy = state === 'LISTENING' ? listenLevel : state === 'SPEAKING' ? speakLevel * 0.65 : 0;
  rig.listeningWaveMat.color.copy(rig.currentPrimary);
  rig.listeningWaveMat.opacity = damp(
    rig.listeningWaveMat.opacity,
    ringEnergy > 0.05 ? Math.min(0.42, ringEnergy * 0.58) : 0,
    9,
    clampedDt
  );
  rig.listeningWaveRing.scale.setScalar(
    damp(rig.listeningWaveRing.scale.x, 1.0 + ringEnergy * 0.18 + Math.sin(time * 3.8) * 0.015, 9, clampedDt)
  );

  // Thinking / Switch Starlight Orbital Arc
  rig.thinkingArcMat.color.copy(rig.currentSpark);
  rig.thinkingArcMat.opacity = damp(
    rig.thinkingArcMat.opacity,
    state === 'THINKING' ? 0.36 : state === 'CHARACTER_SWITCH' ? 0.55 : 0,
    8,
    clampedDt
  );
  rig.thinkingArcRing.rotation.z += clampedDt * (state === 'CHARACTER_SWITCH' ? 3.8 : 1.5);

  // Floating 3D Cosmic Stardust Motes
  const posAttr = rig.particleSystem.geometry.getAttribute('position') as THREE.BufferAttribute;
  const arr = posAttr.array as Float32Array;
  const base = rig.particleBasePositions;
  const phases = rig.particlePhases;
  const count = phases.length;

  rig.particleMat.color.copy(rig.currentSpark);
  rig.particleMat.opacity = damp(
    rig.particleMat.opacity,
    0.58 + (state === 'HAPPY' || emotion === 'excited' ? 0.22 : 0) + speakLevel * 0.16,
    6,
    clampedDt
  );

  const swirlSpeed =
    state === 'CHARACTER_SWITCH'
      ? 2.4
      : state === 'THINKING'
      ? 0.95
      : state === 'SPEAKING'
      ? 0.45 + lipSync.level * 0.35
      : 0.18 * emoCfg.flowSpeed;
  const expandBoost =
    switchProgress * 0.52 + listenLevel * 0.14 + (state === 'HAPPY' || emotion === 'excited' ? 0.12 : 0);

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const bx = base[i3];
    const by = base[i3 + 1];
    const bz = base[i3 + 2];
    const ph = phases[i];

    const angle = time * swirlSpeed * (0.35 + (i % 7) * 0.06) + ph * 0.15;
    const cosA = Math.cos(angle * 0.25);
    const sinA = Math.sin(angle * 0.25);
    const rMult = 1.0 + expandBoost + Math.sin(time * 1.1 + ph) * 0.04;

    arr[i3] = (bx * cosA - bz * sinA) * rMult;
    arr[i3 + 1] = by + Math.sin(time * 0.85 + ph) * 0.12 + (state === 'HAPPY' ? 0.08 : 0);
    arr[i3 + 2] = (bx * sinA + bz * cosA) * rMult;
  }
  posAttr.needsUpdate = true;
}

export function disposeCharacterRig(rig: CharacterRig): void {
  for (const res of rig.disposables) {
    try {
      res.dispose();
    } catch {
      // Ignore already disposed GPU resources
    }
  }
}
