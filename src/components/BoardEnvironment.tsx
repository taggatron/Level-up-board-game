import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { QuestionSetKey } from '../game/localGameEngine';
import type { BoardThemeId } from '../game/boardThemes';

export interface DeckTheme {
  key: QuestionSetKey;
  boardTheme: BoardThemeId;
  isLight: boolean;
  isObsidian: boolean;
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  skyCenter: string;
  skyCorner: string;
  fog: string;
  spotColor: string;
  rimColor: string;
  accent: string;
  secondary: string;
}

const DECK_ACCENTS: Record<QuestionSetKey, { accent: string; secondary: string }> = {
  biology: { accent: '#4EA89E', secondary: '#EAB308' },
  physics: { accent: '#FF6B6B', secondary: '#38BDF8' },
  chemistry_c1_c2: { accent: '#EAB308', secondary: '#9D4EDD' },
  chemistry_c1: { accent: '#38BDF8', secondary: '#4ECDC4' },
  chemistry_c2: { accent: '#A855F7', secondary: '#F472B6' },
};

export function getDeckTheme(
  deckKey?: QuestionSetKey,
  boardTheme: BoardThemeId = 'sunlit_wood',
): DeckTheme {
  const k = deckKey && deckKey in DECK_ACCENTS ? deckKey : 'biology';
  const deck = DECK_ACCENTS[k];

  if (boardTheme === 'sunlit_wood') {
    return {
      key: k,
      boardTheme,
      isLight: true,
      isObsidian: false,
      skyTop: '#C4D2DC',
      skyMid: '#E2E8EA',
      skyHorizon: '#F6F1E6',
      skyCenter: '#FAF4E8',
      skyCorner: '#BACAD6',
      fog: '#DFE6E7',
      spotColor: '#FFF7E6',
      rimColor: '#9ED2CC',
      accent: deck.accent,
      secondary: '#C8A24A',
    };
  }

  if (boardTheme === 'classic_wood') {
    return {
      key: k,
      boardTheme,
      isLight: false,
      isObsidian: false,
      skyTop: '#0A0F18',
      skyMid: '#161F2D',
      skyHorizon: '#2A3342',
      skyCenter: '#2A3342',
      skyCorner: '#090E17',
      fog: '#141C28',
      spotColor: '#E8B982',
      rimColor: '#3C5F69',
      accent: deck.accent,
      secondary: '#C8A24A',
    };
  }

  if (boardTheme === 'toybox_bright') {
    return {
      key: k,
      boardTheme,
      isLight: true,
      isObsidian: false,
      skyTop: '#B5CBE7',
      skyMid: '#D8E7F7',
      skyHorizon: '#F2F7FC',
      skyCenter: '#F4F8FD',
      skyCorner: '#AFC6E2',
      fog: '#D8E7F7',
      spotColor: '#FFFDF6',
      rimColor: deck.accent,
      accent: deck.accent,
      secondary: '#FFE66D',
    };
  }

  // obsidian_glass
  return {
    key: k,
    boardTheme: 'obsidian_glass',
    isLight: false,
    isObsidian: true,
    skyTop: '#060A12',
    skyMid: '#0F1724',
    skyHorizon: '#1B283A',
    skyCenter: '#1B283A',
    skyCorner: '#060A12',
    fog: '#0D1521',
    spotColor: '#7CC6DF',
    rimColor: '#22D3EE',
    accent: '#4DEEEA',
    secondary: '#FBBF24',
  };
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  varying vec4 vClipPos;
  varying vec2 vBoardNdc;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    vec4 clip = projectionMatrix * viewMatrix * wp;
    vClipPos = clip;
    vec4 boardClip = projectionMatrix * viewMatrix * vec4(0.0, -0.15, 0.0, 1.0);
    vBoardNdc = boardClip.xy / max(boardClip.w, 0.001);
    gl_Position = clip;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uAspectScale;
  uniform float uSpotStrength;
  uniform vec3 uCenterColor;
  uniform vec3 uMidColor;
  uniform vec3 uCornerColor;
  uniform vec3 uSpotColor;
  uniform vec3 uRimColor;
  varying vec3 vWorldDir;
  varying vec4 vClipPos;
  varying vec2 vBoardNdc;

  void main() {
    vec2 ndc = vClipPos.xy / max(vClipPos.w, 0.0001);
    vec3 dir = normalize(vWorldDir);

    // Board-centered elliptical radial gradient: warmer/lighter directly behind the board,
    // smoothly darkening toward all four corners like an overhead pendant-lit tabletop.
    vec2 rel = ndc - vBoardNdc;
    vec2 pendantOffset = vec2(rel.x * uAspectScale, (rel.y - 0.08) * 1.05);
    float radialDist = length(pendantOffset);

    vec3 baseCol = mix(uCenterColor, uMidColor, smoothstep(0.08, 0.72, radialDist));
    baseCol = mix(baseCol, uCornerColor, smoothstep(0.52, 1.38, radialDist));

    // Soft overhead pendant-lamp light cone descending softly behind the board
    vec2 lampDelta = vec2(rel.x * uAspectScale * 1.15, (rel.y - 0.22) * 0.9);
    float pendantGlow = exp(-dot(lampDelta, lampDelta) * 2.1);
    float haloPool = exp(-dot(pendantOffset, pendantOffset) * 1.35);
    baseCol += uSpotColor * (pendantGlow * 0.65 + haloPool * 0.35) * uSpotStrength;

    // Subtle cool ambient counter-wash along the lower periphery for tonal depth
    float coolEdge = smoothstep(0.35, 1.25, radialDist) * smoothstep(0.45, -0.65, dir.y);
    float shimmer = 0.9 + 0.1 * sin(uTime * 0.22 + dir.x * 2.0);
    baseCol += uRimColor * coolEdge * shimmer * 0.032;

    // Gentle corner darkening vignette so the tabletop feels framed in warm studio space
    float cornerDist = length(ndc * vec2(0.88, 1.0));
    float vignette = smoothstep(0.68, 1.52, cornerDist);
    baseCol = mix(baseCol, uCornerColor * 0.86, vignette * 0.45);

    gl_FragColor = vec4(max(baseCol, 0.0), 1.0);
    #include <colorspace_fragment>
    // 1/255 sRGB dithering after colorspace encoding eliminates subtle 8-bit gradient banding
    float dither = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
    gl_FragColor.rgb = clamp(gl_FragColor.rgb + dither, 0.0, 1.0);
  }
`;

export function ProceduralSkyDome({ deckTheme }: { deckTheme: DeckTheme }) {
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const { size } = useThree();

  const initialSpotStrength =
    deckTheme.boardTheme === 'toybox_bright'
      ? 0.035
      : deckTheme.isLight
        ? 0.055
        : deckTheme.isObsidian
          ? 0.045
          : 0.065;

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uAspectScale: { value: 0.9 },
      uSpotStrength: { value: initialSpotStrength },
      uCenterColor: { value: new THREE.Color(deckTheme.skyCenter) },
      uMidColor: { value: new THREE.Color(deckTheme.skyMid) },
      uCornerColor: { value: new THREE.Color(deckTheme.skyCorner) },
      uSpotColor: { value: new THREE.Color(deckTheme.spotColor) },
      uRimColor: { value: new THREE.Color(deckTheme.rimColor) },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const targets = useMemo(
    () => ({
      spotStrength:
        deckTheme.boardTheme === 'toybox_bright'
          ? 0.035
          : deckTheme.isLight
            ? 0.055
            : deckTheme.isObsidian
              ? 0.045
              : 0.065,
      center: new THREE.Color(deckTheme.skyCenter),
      mid: new THREE.Color(deckTheme.skyMid),
      corner: new THREE.Color(deckTheme.skyCorner),
      spot: new THREE.Color(deckTheme.spotColor),
      rim: new THREE.Color(deckTheme.rimColor),
    }),
    [deckTheme],
  );

  useFrame((_, delta) => {
    if (!matRef.current) return;
    matRef.current.uniforms.uTime.value += delta;
    const aspect = size.width / Math.max(1, size.height);
    // Keep the pendant gradient nicely elliptical on both portrait phones and landscape desktops
    matRef.current.uniforms.uAspectScale.value = THREE.MathUtils.clamp(aspect * 0.62, 0.62, 1.02);

    const k = Math.min(1, delta * 4.0);
    matRef.current.uniforms.uSpotStrength.value = THREE.MathUtils.lerp(
      matRef.current.uniforms.uSpotStrength.value,
      targets.spotStrength,
      k,
    );
    matRef.current.uniforms.uCenterColor.value.lerp(targets.center, k);
    matRef.current.uniforms.uMidColor.value.lerp(targets.mid, k);
    matRef.current.uniforms.uCornerColor.value.lerp(targets.corner, k);
    matRef.current.uniforms.uSpotColor.value.lerp(targets.spot, k);
    matRef.current.uniforms.uRimColor.value.lerp(targets.rim, k);
  });

  return (
    <mesh name="procedural-sky-dome" frustumCulled={false}>
      <sphereGeometry args={[48, 24, 16]} />
      <shaderMaterial
        ref={matRef}
        vertexShader={SKY_VERTEX_SHADER}
        fragmentShader={SKY_FRAGMENT_SHADER}
        uniforms={uniforms}
        side={THREE.BackSide}
        depthWrite={false}
        fog={false}
      />
    </mesh>
  );
}

let cachedSoftboxTexture: THREE.CanvasTexture | null = null;

function getSoftboxTexture(): THREE.CanvasTexture {
  if (cachedSoftboxTexture) return cachedSoftboxTexture;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      size * 0.04,
      size * 0.5,
      size * 0.5,
      size * 0.5,
    );
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.72)');
    grad.addColorStop(0.7, 'rgba(255, 255, 255, 0.2)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedSoftboxTexture = tex;
  return tex;
}

const pmremEnvCache = new WeakMap<THREE.WebGLRenderer, Map<string, THREE.WebGLRenderTarget>>();

export function StudioEnvironment({
  accentColor,
  boardTheme = 'sunlit_wood',
}: {
  accentColor: string;
  boardTheme?: BoardThemeId;
}) {
  const { gl, scene } = useThree();

  useEffect(() => {
    const cacheKey = `${boardTheme}:${accentColor}`;
    let glCache = pmremEnvCache.get(gl);
    if (!glCache) {
      glCache = new Map();
      pmremEnvCache.set(gl, glCache);
    }

    let envRT = glCache.get(cacheKey);
    if (!envRT) {
      const pmrem = new THREE.PMREMGenerator(gl);
      const envScene = new THREE.Scene();
      const isObsidian = boardTheme === 'obsidian_glass';
      envScene.background = new THREE.Color(
        boardTheme === 'sunlit_wood'
          ? '#D8D4CB'
          : boardTheme === 'toybox_bright'
            ? '#DCE8F5'
            : isObsidian
              ? '#080D15'
              : '#141B26',
      );

      const softboxTex = getSoftboxTexture();
      const disposables: { dispose: () => void }[] = [];

      const addSoftbox = (
        color: string,
        intensity: number,
        pos: [number, number, number],
        lookAt: [number, number, number],
        scale: [number, number],
      ) => {
        const geo = new THREE.PlaneGeometry(scale[0], scale[1]);
        const col = new THREE.Color(color).multiplyScalar(intensity);
        const mat = new THREE.MeshBasicMaterial({
          color: col,
          alphaMap: softboxTex,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(pos[0], pos[1], pos[2]);
        mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
        envScene.add(mesh);
        disposables.push(geo, mat);
      };

      if (boardTheme === 'sunlit_wood') {
        addSoftbox('#FFF6E6', 1.1, [0, 9.5, 2.5], [0, 0, 0], [16, 12]);
        addSoftbox('#FFE6C2', 0.95, [8.5, 6.5, 5.5], [0, 0, 0], [11, 8]);
        addSoftbox('#B9D7F0', 0.75, [-9.5, 4.5, 3.0], [0, 0, 0], [12, 8]);
        addSoftbox('#C9BEB0', 0.45, [0, -6.5, 0], [0, 0, 0], [16, 16]);
      } else if (boardTheme === 'classic_wood') {
        addSoftbox('#FFE2B8', 1.25, [0, 9.0, 2.0], [0, 0, 0], [14, 10]);
        addSoftbox('#FFD8A6', 0.9, [8.0, 6.0, 5.5], [0, 0, 0], [10, 7]);
        addSoftbox('#8CBCE0', 0.7, [-9.5, 4.0, 3.0], [0, 0, 0], [11, 7]);
        addSoftbox('#1D2430', 0.45, [0, -6.5, 0], [0, 0, 0], [16, 16]);
      } else if (boardTheme === 'toybox_bright') {
        addSoftbox('#FFFDF8', 1.35, [0, 9.5, 2.5], [0, 0, 0], [16, 12]);
        addSoftbox('#FFF0D4', 0.95, [8.5, 6.0, 5.5], [0, 0, 0], [11, 8]);
        addSoftbox('#BBDDF8', 0.8, [-9.5, 4.5, 3.0], [0, 0, 0], [11, 8]);
        addSoftbox(accentColor, 0.35, [-5.0, 3.0, -7.0], [0, 0, 0], [8, 6]);
        addSoftbox('#EAE4D8', 0.6, [0, -6.5, 0], [0, 0, 0], [16, 16]);
      } else {
        addSoftbox('#FFEAD0', 0.95, [2.0, 10.0, 3.0], [0, 0, 0], [12, 7]);
        addSoftbox('#5EDDF0', 1.15, [-10.0, 3.5, 2.5], [0, 0, 0], [11, 4.5]);
        addSoftbox('#93C5FD', 0.9, [10.0, 4.5, -2.5], [0, 0, 0], [11, 4.5]);
        addSoftbox('#0B1018', 0.45, [0, -6.5, 0], [0, 0, 0], [16, 16]);
      }

      envRT = pmrem.fromScene(envScene, 0.04);
      glCache.set(cacheKey, envRT);
      pmrem.dispose();
      for (const d of disposables) d.dispose();
    }

    const prevEnv = scene.environment;
    const prevIntensity = scene.environmentIntensity;
    scene.environment = envRT.texture;
    // Keep studio HDRI low-intensity so wood and stairs show soft depth instead of bright specular wash
    scene.environmentIntensity =
      boardTheme === 'sunlit_wood'
        ? 0.42
        : boardTheme === 'classic_wood'
          ? 0.46
          : boardTheme === 'toybox_bright'
            ? 0.5
            : 0.58;

    return () => {
      scene.environment = prevEnv;
      scene.environmentIntensity = prevIntensity;
    };
  }, [gl, scene, accentColor, boardTheme]);

  return null;
}

function createGlowDiscTexture(hexColor: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 8, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, `${hexColor}55`);
    grad.addColorStop(0.4, `${hexColor}26`);
    grad.addColorStop(0.72, `${hexColor}0B`);
    grad.addColorStop(1.0, `${hexColor}00`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFeatheredDeskTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.14, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, 'rgba(13, 19, 28, 0.86)');
    grad.addColorStop(0.48, 'rgba(11, 16, 24, 0.46)');
    grad.addColorStop(0.78, 'rgba(9, 13, 20, 0.12)');
    grad.addColorStop(1.0, 'rgba(9, 13, 20, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPedestalShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.06, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, 'rgba(6, 10, 16, 0.72)');
    grad.addColorStop(0.38, 'rgba(6, 10, 16, 0.36)');
    grad.addColorStop(0.72, 'rgba(6, 10, 16, 0.08)');
    grad.addColorStop(1.0, 'rgba(6, 10, 16, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

let cachedPedestalGlowTex: THREE.CanvasTexture | null = null;
let cachedPedestalShadowTex: THREE.CanvasTexture | null = null;
let cachedPedestalDeskFadeTex: THREE.CanvasTexture | null = null;

function getPedestalGlowTex(): THREE.CanvasTexture {
  if (!cachedPedestalGlowTex) cachedPedestalGlowTex = createGlowDiscTexture('#38BDF8');
  return cachedPedestalGlowTex;
}
function getPedestalShadowTex(): THREE.CanvasTexture {
  if (!cachedPedestalShadowTex) cachedPedestalShadowTex = createPedestalShadowTexture();
  return cachedPedestalShadowTex;
}
function getPedestalDeskFadeTex(): THREE.CanvasTexture {
  if (!cachedPedestalDeskFadeTex) cachedPedestalDeskFadeTex = createFeatheredDeskTexture();
  return cachedPedestalDeskFadeTex;
}

export function FloatingPedestalOrrery({
  accentColor,
  activeTurnColor,
  isVictory,
  boardTheme = 'sunlit_wood',
}: {
  accentColor: string;
  activeTurnColor: string;
  isVictory: boolean;
  boardTheme?: BoardThemeId;
}) {
  const haloMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const targetHaloColor = useMemo(() => new THREE.Color(activeTurnColor), [activeTurnColor]);
  const isLight = boardTheme === 'sunlit_wood' || boardTheme === 'toybox_bright';
  const isObsidian = boardTheme === 'obsidian_glass';

  const glowTex = useMemo(() => getPedestalGlowTex(), []);
  const shadowDiscTex = useMemo(() => getPedestalShadowTex(), []);
  const deskFadeTex = useMemo(() => getPedestalDeskFadeTex(), []);

  useFrame((state, delta) => {
    if (!haloMatRef.current) return;
    haloMatRef.current.color.lerp(targetHaloColor, Math.min(1, delta * 3.5));
    const t = state.clock.getElapsedTime();
    haloMatRef.current.opacity =
      (isLight ? 0.34 : 0.4) + Math.sin(t * (isVictory ? 4.0 : 1.6)) * 0.08;
  });

  if (isObsidian) {
    return (
      <group key="floating-pedestal-obsidian" name="floating-pedestal-obsidian">
        {/* Softly feathered dark studio pool beneath the obsidian slab — zero hard horizon cutoff */}
        <mesh position={[0, -0.205, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[18, 18]} />
          <meshBasicMaterial map={deskFadeTex} transparent depthWrite={false} />
        </mesh>
        {/* Crisp dark recessed contact base beneath the obsidian slab */}
        <mesh position={[0, -0.192, 0]}>
          <boxGeometry args={[5.92, 0.025, 5.92]} />
          <meshStandardMaterial color="#05080D" roughness={0.6} metalness={0.3} />
        </mesh>
        {/* Soft cyan LED edge-bounce glow pooled onto the dark studio desk */}
        <mesh position={[0, -0.201, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[8.8, 8.8]} />
          <meshBasicMaterial
            map={glowTex}
            color="#22D3EE"
            transparent
            opacity={0.28}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
        {/* Soft feathered perimeter shadow anchoring the slab */}
        <mesh position={[0, -0.198, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[7.6, 7.6]} />
          <meshBasicMaterial
            map={shadowDiscTex}
            transparent
            opacity={0.85}
            depthWrite={false}
          />
        </mesh>
      </group>
    );
  }

  // Clean sculpted wooden/matte plinth beneath the board — grounds it like a crafted tabletop game
  return (
    <group key="floating-pedestal-craft" name="floating-pedestal-craft">
      <mesh position={[0, -0.27, 0]} receiveShadow>
        <cylinderGeometry args={[2.55, 2.25, 0.16, 8]} />
        <meshStandardMaterial
          color={boardTheme === 'toybox_bright' ? '#DCE6EF' : '#2C221D'}
          roughness={boardTheme === 'toybox_bright' ? 0.72 : 0.65}
          metalness={boardTheme === 'toybox_bright' ? 0.05 : 0.2}
        />
      </mesh>
      {/* Subtle turn-colored recessed seam under the plinth */}
      <mesh position={[0, -0.21, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[2.6, 0.02, 8, 40]} />
        <meshBasicMaterial
          ref={haloMatRef}
          color={activeTurnColor}
          transparent
          opacity={0.35}
        />
      </mesh>
      {/* Soft grounding studio ambient shadow disc */}
      <mesh position={[0, -0.48, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[5.4, 32]} />
        <meshBasicMaterial
          map={shadowDiscTex}
          transparent
          opacity={isLight ? 0.24 : 0.52}
          depthWrite={false}
        />
      </mesh>
      {/* Kept prop reference for unused accent lint cleanliness */}
      <group visible={false} userData={{ accentColor }} />
    </group>
  );
}

// Toybox-only calm Monument-Valley-style distant pastel shapes
function ToyboxAtom({
  position,
  color,
  orbitColor,
}: {
  position: [number, number, number];
  color: string;
  orbitColor: string;
}) {
  const ref = useRef<THREE.Group>(null);
  const ringRef = useRef<THREE.Group>(null);

  useFrame((state, delta) => {
    const t = state.clock.getElapsedTime();
    if (ref.current) {
      ref.current.position.y = position[1] + Math.sin(t * 0.42) * 0.2;
      ref.current.rotation.y += delta * 0.08;
    }
    if (ringRef.current) {
      ringRef.current.rotation.z += delta * 0.45;
    }
  });

  return (
    <group ref={ref} position={position} scale={0.9}>
      <mesh>
        <icosahedronGeometry args={[0.26, 1]} />
        <meshStandardMaterial color={color} roughness={0.62} metalness={0.0} />
      </mesh>
      <group rotation={[Math.PI / 3.2, 0.2, 0]}>
        <group ref={ringRef}>
          <mesh>
            <torusGeometry args={[0.72, 0.024, 8, 48]} />
            <meshStandardMaterial color={orbitColor} roughness={0.65} transparent opacity={0.85} />
          </mesh>
          <mesh position={[0.72, 0, 0]}>
            <sphereGeometry args={[0.08, 12, 12]} />
            <meshStandardMaterial color="#FFE66D" roughness={0.58} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

function ToyboxPlanet({ position, color }: { position: [number, number, number]; color: string }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((state, delta) => {
    const t = state.clock.getElapsedTime();
    if (ref.current) {
      ref.current.position.y = position[1] + Math.sin(t * 0.36 + 1.4) * 0.22;
      ref.current.rotation.y += delta * 0.14;
    }
  });
  return (
    <group ref={ref} position={position} scale={0.95} rotation={[0.3, 0, -0.22]}>
      <mesh>
        <sphereGeometry args={[0.36, 18, 18]} />
        <meshStandardMaterial color={color} roughness={0.65} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.6, 0.05, 10, 40]} />
        <meshStandardMaterial color="#FFE66D" roughness={0.62} />
      </mesh>
    </group>
  );
}

function ToyboxCrystal({ position, color }: { position: [number, number, number]; color: string }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((state, delta) => {
    const t = state.clock.getElapsedTime();
    if (ref.current) {
      ref.current.position.y = position[1] + Math.sin(t * 0.4 + 2.7) * 0.18;
      ref.current.rotation.y -= delta * 0.18;
      ref.current.rotation.x += delta * 0.08;
    }
  });
  return (
    <group ref={ref} position={position}>
      <mesh>
        <octahedronGeometry args={[0.36, 0]} />
        <meshStandardMaterial color={color} roughness={0.58} metalness={0.05} />
      </mesh>
    </group>
  );
}

export function FloatingScienceProps({
  deckTheme,
  boardTheme = 'sunlit_wood',
}: {
  deckTheme: DeckTheme;
  isVictory: boolean;
  boardTheme?: BoardThemeId;
}) {
  // Boutique Tabletop, Evening Walnut, and Neo-Lounge Obsidian stay calm and uncluttered
  if (boardTheme !== 'toybox_bright') {
    return null;
  }

  return (
    <group name="floating-toybox-props">
      <ToyboxAtom position={[-8.8, 2.5, -4.4]} color="#4ECDC4" orbitColor="#94A3B8" />
      <ToyboxPlanet position={[7.4, 3.3, -8.0]} color={deckTheme.accent} />
      <ToyboxCrystal position={[8.6, 1.1, -2.8]} color="#FF8E8E" />
    </group>
  );
}

const MAX_STARDUST_COUNT = 28;

interface DustSeed {
  radius: number;
  angle: number;
  speed: number;
  y: number;
  ySpeed: number;
  size: number;
  twinkleSpeed: number;
  phase: number;
  colorHex: string;
}

export function AdaptivePerformanceMonitor({ minDpr = 1 }: { minDpr?: number }) {
  const { gl } = useThree();
  const stateRef = useRef({
    emaMs: 16.6,
    windowElapsed: 0,
    slowWindows: 0,
    stepDowns: 0,
  });

  useFrame((_, delta) => {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (delta <= 0 || delta > 0.1) return;

    const s = stateRef.current;
    if (s.stepDowns >= 2) return;

    const ms = delta * 1000;
    s.emaMs = s.emaMs * 0.92 + ms * 0.08;
    s.windowElapsed += delta;

    if (s.windowElapsed >= 2.0) {
      s.windowElapsed = 0;
      if (s.emaMs > 30) {
        s.slowWindows += 1;
        if (s.slowWindows >= 2) {
          s.slowWindows = 0;
          const current = gl.getPixelRatio();
          const next = Math.max(minDpr, Number((current - 0.25).toFixed(2)));
          if (next < current) {
            gl.setPixelRatio(next);
            s.stepDowns += 1;
          } else {
            s.stepDowns = 2;
          }
        }
      } else {
        s.slowWindows = 0;
      }
    }
  });

  return null;
}

export function AmbientStardustField({
  accentColor,
  isVictory,
  boardTheme = 'sunlit_wood',
  densityScale = 1,
}: {
  accentColor: string;
  isVictory: boolean;
  boardTheme?: BoardThemeId;
  densityScale?: number;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colorObj = useMemo(() => new THREE.Color(), []);
  const isLight = boardTheme === 'sunlit_wood' || boardTheme === 'toybox_bright';
  const isObsidian = boardTheme === 'obsidian_glass';

  const baseCount =
    boardTheme === 'obsidian_glass' ? 16 : boardTheme === 'toybox_bright' ? 26 : 22;
  const activeCount = Math.max(8, Math.min(MAX_STARDUST_COUNT, Math.round(baseCount * densityScale)));

  const seeds = useMemo<DustSeed[]>(() => {
    const palette =
      boardTheme === 'sunlit_wood'
        ? ['#D4B47A', '#FFFFFF', '#9AD9D2']
        : boardTheme === 'classic_wood'
          ? ['#E2C289', '#8AC7C0', '#FFFFFF']
          : boardTheme === 'toybox_bright'
            ? [accentColor, '#FFE66D', '#FF8E8E', '#FFFFFF']
            : ['#4DEEEA', '#FBBF24', '#94A3B8'];
    const arr: DustSeed[] = [];
    let seed = 4219;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < MAX_STARDUST_COUNT; i++) {
      arr.push({
        radius: 5.5 + rand() * 6.5,
        angle: rand() * Math.PI * 2,
        speed: (rand() > 0.5 ? 1 : -1) * (0.028 + rand() * 0.05),
        y: -1.4 + rand() * 6.8,
        ySpeed: 0.06 + rand() * 0.09,
        size: isObsidian ? 0.55 + rand() * 0.45 : 0.6 + rand() * 0.7,
        twinkleSpeed: 0.8 + rand() * 1.2,
        phase: rand() * Math.PI * 2,
        colorHex: palette[i % palette.length],
      });
    }
    return arr;
  }, [accentColor, boardTheme, isObsidian]);

  useEffect(() => {
    if (!meshRef.current) return;
    for (let i = 0; i < MAX_STARDUST_COUNT; i++) {
      colorObj.set(seeds[i].colorHex);
      meshRef.current.setColorAt(i, colorObj);
    }
    if (meshRef.current.instanceColor) {
      meshRef.current.instanceColor.needsUpdate = true;
    }
  }, [seeds, colorObj]);

  useFrame((state, delta) => {
    const inst = meshRef.current;
    if (!inst) return;
    const t = state.clock.getElapsedTime();
    const mult = isVictory ? 1.8 : 1.0;

    for (let i = 0; i < MAX_STARDUST_COUNT; i++) {
      if (i >= activeCount) {
        dummy.scale.set(0, 0, 0);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        continue;
      }
      const s = seeds[i];
      s.angle += s.speed * delta * mult;
      s.y += s.ySpeed * delta * mult;
      if (s.y > 5.4) s.y = -1.4;

      const x = Math.cos(s.angle) * s.radius;
      const z = Math.sin(s.angle) * s.radius;
      const twinkle = 0.4 + 0.6 * Math.sin(t * s.twinkleSpeed + s.phase);
      const edgeFade = Math.min(1, (s.y + 1.4) / 1.0, (5.4 - s.y) / 1.0);
      const sc = Math.max(0.01, s.size * twinkle * edgeFade);

      dummy.position.set(x, s.y, z);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, MAX_STARDUST_COUNT]}
      frustumCulled={false}
      name="ambient-stardust-field"
    >
      <sphereGeometry args={[0.022, 8, 8]} />
      <meshBasicMaterial
        transparent
        opacity={isObsidian ? 0.3 : isLight ? 0.38 : 0.36}
        depthWrite={false}
      />
    </instancedMesh>
  );
}

const COMET_TAIL_COUNT = 6;

export function ShootingComets({
  boardTheme = 'sunlit_wood',
}: {
  accentColor: string;
  boardTheme?: BoardThemeId;
}) {
  const headRef = useRef<THREE.Group>(null);
  const tailRefs = useRef<(THREE.Mesh | null)[]>([]);
  const tailSteps = useMemo(() => Array.from({ length: COMET_TAIL_COUNT }, (_, i) => i + 1), []);

  useFrame((state) => {
    if (boardTheme !== 'toybox_bright') return;
    const baseT = state.clock.getElapsedTime() * 0.2 + 1.1;
    const rx = 10.6;
    const rz = 9.4;
    if (headRef.current) {
      headRef.current.position.set(Math.cos(baseT) * rx, 3.3 + Math.sin(baseT * 1.3) * 0.7, Math.sin(baseT) * rz);
    }
    for (let i = 0; i < COMET_TAIL_COUNT; i++) {
      const m = tailRefs.current[i];
      if (!m) continue;
      const lagT = baseT - (i + 1) * 0.042;
      m.position.set(Math.cos(lagT) * rx, 3.3 + Math.sin(lagT * 1.3) * 0.7, Math.sin(lagT) * rz);
    }
  });

  if (boardTheme !== 'toybox_bright') return null;

  return (
    <group name="toybox-light-wisp" rotation={[0.14, 0, -0.08]}>
      <group ref={headRef}>
        <mesh>
          <sphereGeometry args={[0.045, 10, 10]} />
          <meshBasicMaterial color="#FFE66D" />
        </mesh>
      </group>
      {tailSteps.map((step, i) => {
        const frac = 1 - step / (COMET_TAIL_COUNT + 1);
        return (
          <mesh
            key={step}
            ref={(el) => {
              tailRefs.current[i] = el;
            }}
          >
            <sphereGeometry args={[0.04 * (0.3 + frac * 0.55), 8, 8]} />
            <meshBasicMaterial color="#FFE66D" transparent opacity={frac * frac * 0.4} depthWrite={false} />
          </mesh>
        );
      })}
    </group>
  );
}

// === VIDEO-INSPIRED REACTIVE 3D ANIMATIONS ===

const DRAW_SPARK_COUNT = 14;

export function DeckDrawBurst({
  position,
  triggerCount,
  color,
}: {
  position: [number, number, number];
  triggerCount: number;
  color: string;
}) {
  const ringRef = useRef<THREE.Mesh>(null);
  const sparksRef = useRef<THREE.InstancedMesh>(null);
  const startTimeRef = useRef<number | null>(null);
  const prevTriggerRef = useRef(triggerCount);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const sparkSeeds = useMemo(
    () =>
      Array.from({ length: DRAW_SPARK_COUNT }, (_, i) => {
        const ang = (i / DRAW_SPARK_COUNT) * Math.PI * 2 + (i % 2) * 0.18;
        return {
          dx: Math.cos(ang) * (0.35 + (i % 3) * 0.18),
          dz: Math.sin(ang) * (0.35 + (i % 3) * 0.18),
          vy: 1.1 + (i % 4) * 0.38,
        };
      }),
    [],
  );

  useEffect(() => {
    if (triggerCount > 0 && triggerCount !== prevTriggerRef.current) {
      startTimeRef.current = performance.now();
    }
    prevTriggerRef.current = triggerCount;
  }, [triggerCount]);

  useFrame(() => {
    if (startTimeRef.current === null) {
      if (ringRef.current) ringRef.current.visible = false;
      if (sparksRef.current) sparksRef.current.visible = false;
      return;
    }
    const t = (performance.now() - startTimeRef.current) / 850;
    if (t >= 1.0) {
      startTimeRef.current = null;
      if (ringRef.current) ringRef.current.visible = false;
      if (sparksRef.current) sparksRef.current.visible = false;
      return;
    }

    const ease = 1 - Math.pow(1 - t, 3);
    if (ringRef.current) {
      ringRef.current.visible = true;
      const sc = 0.45 + ease * 1.9;
      ringRef.current.scale.set(sc, sc, 1);
      const mat = ringRef.current.material as THREE.MeshBasicMaterial;
      if (mat) mat.opacity = (1 - t) * 0.85;
    }
    if (sparksRef.current) {
      sparksRef.current.visible = true;
      for (let i = 0; i < DRAW_SPARK_COUNT; i++) {
        const s = sparkSeeds[i];
        dummy.position.set(s.dx * ease, 0.22 + s.vy * ease - 0.55 * t * t, s.dz * ease);
        const sc = Math.max(0.001, (1 - t) * 1.15);
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        sparksRef.current.setMatrixAt(i, dummy.matrix);
      }
      sparksRef.current.instanceMatrix.needsUpdate = true;
      const sMat = sparksRef.current.material as THREE.MeshBasicMaterial;
      if (sMat) sMat.opacity = 1 - t;
    }
  });

  return (
    <group position={position}>
      <mesh ref={ringRef} position={[0, 0.24, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[0.32, 0.42, 32]} />
        <meshBasicMaterial color={color} transparent opacity={0} depthWrite={false} toneMapped={false} />
      </mesh>
      <instancedMesh
        ref={sparksRef}
        args={[undefined, undefined, DRAW_SPARK_COUNT]}
        visible={false}
        frustumCulled={false}
      >
        <octahedronGeometry args={[0.045, 0]} />
        <meshBasicMaterial color={color} transparent opacity={0} depthWrite={false} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

const SURGE_PARTICLE_COUNT = 16;

export function BoardClimbSurge({
  triggerKey,
  color,
  landingPos,
}: {
  triggerKey: number;
  color: string;
  landingPos: [number, number, number];
}) {
  const waveRef = useRef<THREE.Mesh>(null);
  const beamRef = useRef<THREE.Mesh>(null);
  const sparksRef = useRef<THREE.InstancedMesh>(null);
  const startTimeRef = useRef<number | null>(null);
  const prevKeyRef = useRef(triggerKey);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const sparks = useMemo(
    () =>
      Array.from({ length: SURGE_PARTICLE_COUNT }, (_, i) => {
        const ang = (i / SURGE_PARTICLE_COUNT) * Math.PI * 2;
        return {
          r: 0.22 + (i % 3) * 0.14,
          ang,
          vy: 1.4 + (i % 4) * 0.35,
        };
      }),
    [],
  );

  useEffect(() => {
    if (triggerKey > 0 && triggerKey !== prevKeyRef.current) {
      startTimeRef.current = performance.now();
    }
    prevKeyRef.current = triggerKey;
  }, [triggerKey]);

  useFrame(() => {
    if (startTimeRef.current === null) {
      if (waveRef.current) waveRef.current.visible = false;
      if (beamRef.current) beamRef.current.visible = false;
      if (sparksRef.current) sparksRef.current.visible = false;
      return;
    }
    const t = (performance.now() - startTimeRef.current) / 900;
    if (t >= 1.0) {
      startTimeRef.current = null;
      if (waveRef.current) waveRef.current.visible = false;
      if (beamRef.current) beamRef.current.visible = false;
      if (sparksRef.current) sparksRef.current.visible = false;
      return;
    }

    const ease = 1 - Math.pow(1 - t, 3);
    if (waveRef.current) {
      waveRef.current.visible = true;
      const sc = 0.4 + ease * 3.0;
      waveRef.current.scale.set(sc, sc, 1);
      const wMat = waveRef.current.material as THREE.MeshBasicMaterial;
      if (wMat) wMat.opacity = (1 - t) * 0.7;
    }

    if (beamRef.current) {
      beamRef.current.visible = true;
      const beamScale = Math.max(0.05, 1 - t * 0.85);
      beamRef.current.scale.set(beamScale, 1, beamScale);
      const bMat = beamRef.current.material as THREE.MeshBasicMaterial;
      if (bMat) bMat.opacity = Math.sin(t * Math.PI) * 0.32;
    }

    if (sparksRef.current) {
      sparksRef.current.visible = true;
      for (let i = 0; i < SURGE_PARTICLE_COUNT; i++) {
        const s = sparks[i];
        const a = s.ang + t * 1.4;
        const rad = s.r + ease * 0.35;
        dummy.position.set(
          landingPos[0] + Math.cos(a) * rad,
          landingPos[1] + 0.08 + s.vy * ease,
          landingPos[2] + Math.sin(a) * rad,
        );
        const sc = Math.max(0.001, (1 - t) * 1.1);
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        sparksRef.current.setMatrixAt(i, dummy.matrix);
      }
      sparksRef.current.instanceMatrix.needsUpdate = true;
      const sMat = sparksRef.current.material as THREE.MeshBasicMaterial;
      if (sMat) sMat.opacity = 1 - t;
    }
  });

  return (
    <group>
      {/* Tabletop radial surge shockwave */}
      <mesh ref={waveRef} position={[0, 0.018, 0.2]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[0.85, 1.0, 48]} />
        <meshBasicMaterial color={color} transparent opacity={0} depthWrite={false} toneMapped={false} />
      </mesh>
      {/* Brief vertical landing light column */}
      <mesh
        ref={beamRef}
        position={[landingPos[0], landingPos[1] + 0.85, landingPos[2]]}
        visible={false}
      >
        <cylinderGeometry args={[0.26, 0.34, 1.7, 20, 1, true]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0}
          depthWrite={false}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>
      <instancedMesh
        ref={sparksRef}
        args={[undefined, undefined, SURGE_PARTICLE_COUNT]}
        visible={false}
        frustumCulled={false}
      >
        <octahedronGeometry args={[0.048, 0]} />
        <meshBasicMaterial color={color} transparent opacity={0} depthWrite={false} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

const CROWN_FOUNTAIN_COUNT = 24;
const CROWN_UNIT_SCALE = new THREE.Vector3(1, 1, 1);

export function VictoryCrownSpectacle({
  position,
  active,
  particleScale = 1,
}: {
  position: [number, number, number];
  active: boolean;
  particleScale?: number;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const crownRef = useRef<THREE.Group>(null);
  const ring1Ref = useRef<THREE.Group>(null);
  const ring2Ref = useRef<THREE.Group>(null);
  const ring3Ref = useRef<THREE.Group>(null);
  const fountainRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const activeFountainCount = Math.max(
    8,
    Math.min(CROWN_FOUNTAIN_COUNT, Math.round(CROWN_FOUNTAIN_COUNT * particleScale)),
  );

  const fountainSeeds = useMemo(
    () =>
      Array.from({ length: CROWN_FOUNTAIN_COUNT }, (_, i) => {
        const ang = (i / CROWN_FOUNTAIN_COUNT) * Math.PI * 2;
        return {
          r: 0.25 + (i % 4) * 0.26,
          ang,
          speed: 0.55 + (i % 3) * 0.22,
          phase: i / CROWN_FOUNTAIN_COUNT,
        };
      }),
    [],
  );

  const spireAngles = useMemo(() => [0, 1, 2, 3, 4].map((i) => (i / 5) * Math.PI * 2), []);

  useEffect(() => {
    if (active && rootRef.current) {
      rootRef.current.scale.set(0.01, 0.01, 0.01);
      rootRef.current.position.set(position[0], position[1], position[2]);
    }
  }, [active, position]);

  useFrame((state, delta) => {
    if (!active) return;
    const t = state.clock.getElapsedTime();

    if (rootRef.current) {
      rootRef.current.scale.lerp(CROWN_UNIT_SCALE, Math.min(1, delta * 3.5));
      rootRef.current.position.y = position[1] + Math.sin(t * 1.9) * 0.08;
    }
    if (crownRef.current) {
      crownRef.current.rotation.y += delta * 0.75;
    }
    if (ring1Ref.current) ring1Ref.current.rotation.z += delta * 0.85;
    if (ring2Ref.current) ring2Ref.current.rotation.z -= delta * 0.65;
    if (ring3Ref.current) ring3Ref.current.rotation.y += delta * 0.55;

    if (fountainRef.current) {
      fountainRef.current.count = activeFountainCount;
      for (let i = 0; i < activeFountainCount; i++) {
        const s = fountainSeeds[i];
        const p = (t * s.speed + s.phase) % 1.0;
        const a = s.ang + t * 0.4;
        const rad = s.r * (0.4 + p * 0.8);
        dummy.position.set(Math.cos(a) * rad, -0.78 + p * 1.95, Math.sin(a) * rad);
        const sc = Math.max(0.001, Math.sin(p * Math.PI) * 1.1);
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        fountainRef.current.setMatrixAt(i, dummy.matrix);
      }
      fountainRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  // Always keep mounted so geometries & shaders are pre-warmed (zero compile stall on victory frame)
  return (
    <group
      ref={rootRef}
      position={position}
      scale={[0.01, 0.01, 0.01]}
      visible={active}
      name="victory-crown-spectacle"
    >
      {/* Sculpted gleaming 3D Golden Crown */}
      <group ref={crownRef}>
        <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
          <torusGeometry args={[0.29, 0.048, 12, 32]} />
          <meshStandardMaterial
            color="#FDE047"
            metalness={0.88}
            roughness={0.16}
            emissive="#F59E0B"
            emissiveIntensity={0.42}
          />
        </mesh>
        {spireAngles.map((a, i) => {
          const sx = Math.cos(a) * 0.28;
          const sz = Math.sin(a) * 0.28;
          return (
            <group key={i} position={[sx, 0.14, sz]}>
              <mesh>
                <coneGeometry args={[0.085, 0.26, 6]} />
                <meshStandardMaterial
                  color="#FBBF24"
                  metalness={0.88}
                  roughness={0.18}
                  emissive="#F59E0B"
                  emissiveIntensity={0.38}
                />
              </mesh>
              <mesh position={[0, 0.15, 0]}>
                <sphereGeometry args={[0.045, 10, 10]} />
                <meshBasicMaterial color="#FFFBEB" toneMapped={false} />
              </mesh>
            </group>
          );
        })}
      </group>

      {/* 3 Tilted counter-rotating golden orbital rings with starlight beads */}
      <group rotation={[Math.PI / 3.1, 0.2, 0.1]}>
        <group ref={ring1Ref}>
          <mesh>
            <torusGeometry args={[0.68, 0.016, 8, 56]} />
            <meshBasicMaterial color="#FDE047" transparent opacity={0.8} toneMapped={false} />
          </mesh>
          <mesh position={[0.68, 0, 0]}>
            <sphereGeometry args={[0.055, 10, 10]} />
            <meshBasicMaterial color="#FFFBEB" toneMapped={false} />
          </mesh>
        </group>
      </group>
      <group rotation={[-Math.PI / 3.2, Math.PI / 3, 0.2]}>
        <group ref={ring2Ref}>
          <mesh>
            <torusGeometry args={[0.78, 0.013, 8, 56]} />
            <meshBasicMaterial color="#FBBF24" transparent opacity={0.68} toneMapped={false} />
          </mesh>
          <mesh position={[-0.78, 0, 0]}>
            <sphereGeometry args={[0.05, 10, 10]} />
            <meshBasicMaterial color="#FFE66D" toneMapped={false} />
          </mesh>
        </group>
      </group>
      <group rotation={[0.18, 0, -Math.PI / 4]}>
        <group ref={ring3Ref}>
          <mesh>
            <torusGeometry args={[0.88, 0.011, 8, 56]} />
            <meshBasicMaterial color="#FEF08A" transparent opacity={0.5} toneMapped={false} />
          </mesh>
        </group>
      </group>

      {/* Rising golden fountain sparkles off the summit step */}
      <instancedMesh
        ref={fountainRef}
        args={[undefined, undefined, CROWN_FOUNTAIN_COUNT]}
        frustumCulled={false}
      >
        <octahedronGeometry args={[0.04, 0]} />
        <meshBasicMaterial color="#FDE047" transparent opacity={0.9} depthWrite={false} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}
