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
      skyTop: '#C9D9E4',
      skyMid: '#E6E9E6',
      skyHorizon: '#F4F0E6',
      fog: '#E7E9E5',
      spotColor: '#FFF6E5',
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
      skyTop: '#0E131B',
      skyMid: '#18202B',
      skyHorizon: '#242A33',
      fog: '#141B25',
      spotColor: '#D4A36A',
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
      skyTop: '#C9DBF2',
      skyMid: '#E3EEF9',
      skyHorizon: '#F4F7FC',
      fog: '#E3EEF9',
      spotColor: '#FFFFFF',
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
    skyTop: '#090D14',
    skyMid: '#0E1520',
    skyHorizon: '#0C121C',
    fog: '#090D14',
    spotColor: '#D99B4E',
    rimColor: '#22D3EE',
    accent: '#4DEEEA',
    secondary: '#FBBF24',
  };
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uSpotStrength;
  uniform vec3 uTopColor;
  uniform vec3 uMidColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSpotColor;
  uniform vec3 uRimColor;
  varying vec3 vWorldDir;

  void main() {
    vec3 dir = normalize(vWorldDir);
    float y = dir.y;

    // Clean vertical studio gradient
    float upFactor = clamp(y * 1.1 + 0.16, 0.0, 1.0);
    vec3 baseCol = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.44, upFactor));
    baseCol = mix(baseCol, uTopColor, smoothstep(0.4, 0.96, upFactor));

    // Radial pendant-lamp / softbox spotlight directly behind the board
    float spotDist = length(vec2(dir.x * 0.78 + 0.08, dir.y - 0.14));
    float warmSpot = exp(-pow(spotDist * 1.95, 2.0));
    baseCol += uSpotColor * warmSpot * uSpotStrength;

    // Subtle cool counter-rim wash along the far lower horizon
    float rimBand = exp(-pow(dir.y + 0.12, 2.0) * 6.0);
    float rimWave = 0.85 + 0.15 * sin(uTime * 0.25 + dir.x * 2.5);
    baseCol += uRimColor * rimBand * rimWave * 0.065;

    // Gentle studio vignette toward zenith and outer corners
    float belowMask = smoothstep(0.08, -0.62, y);
    vec3 floorTone = mix(uMidColor, uTopColor, 0.65);
    baseCol = mix(baseCol, floorTone, belowMask * 0.6);

    gl_FragColor = vec4(baseCol, 1.0);
  }
`;

export function ProceduralSkyDome({ deckTheme }: { deckTheme: DeckTheme }) {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uSpotStrength: { value: deckTheme.isLight ? 0.16 : 0.22 },
      uTopColor: { value: new THREE.Color(deckTheme.skyTop) },
      uMidColor: { value: new THREE.Color(deckTheme.skyMid) },
      uHorizonColor: { value: new THREE.Color(deckTheme.skyHorizon) },
      uSpotColor: { value: new THREE.Color(deckTheme.spotColor) },
      uRimColor: { value: new THREE.Color(deckTheme.rimColor) },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const targets = useMemo(
    () => ({
      spotStrength: deckTheme.isLight ? 0.08 : deckTheme.isObsidian ? 0.14 : 0.2,
      top: new THREE.Color(deckTheme.skyTop),
      mid: new THREE.Color(deckTheme.skyMid),
      horizon: new THREE.Color(deckTheme.skyHorizon),
      spot: new THREE.Color(deckTheme.spotColor),
      rim: new THREE.Color(deckTheme.rimColor),
    }),
    [deckTheme],
  );

  useFrame((_, delta) => {
    if (!matRef.current) return;
    matRef.current.uniforms.uTime.value += delta;
    const k = Math.min(1, delta * 4.0);
    matRef.current.uniforms.uSpotStrength.value = THREE.MathUtils.lerp(
      matRef.current.uniforms.uSpotStrength.value,
      targets.spotStrength,
      k,
    );
    matRef.current.uniforms.uTopColor.value.lerp(targets.top, k);
    matRef.current.uniforms.uMidColor.value.lerp(targets.mid, k);
    matRef.current.uniforms.uHorizonColor.value.lerp(targets.horizon, k);
    matRef.current.uniforms.uSpotColor.value.lerp(targets.spot, k);
    matRef.current.uniforms.uRimColor.value.lerp(targets.rim, k);
  });

  return (
    <mesh name="procedural-sky-dome" frustumCulled={false}>
      <sphereGeometry args={[48, 32, 24]} />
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

export function StudioEnvironment({
  accentColor,
  boardTheme = 'sunlit_wood',
}: {
  accentColor: string;
  boardTheme?: BoardThemeId;
}) {
  const { gl, scene } = useThree();

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    const isLight = boardTheme === 'sunlit_wood' || boardTheme === 'toybox_bright';
    const isObsidian = boardTheme === 'obsidian_glass';
    envScene.background = new THREE.Color(
      boardTheme === 'sunlit_wood'
        ? '#EDEBE4'
        : boardTheme === 'toybox_bright'
          ? '#E6F0FA'
          : isObsidian
            ? '#070B12'
            : '#141B24',
    );

    const disposables: { dispose: () => void }[] = [];
    const addPanel = (
      color: string,
      intensity: number,
      pos: [number, number, number],
      rot: [number, number, number],
      scale: [number, number, number],
    ) => {
      const geo = new THREE.PlaneGeometry(1, 1);
      const col = new THREE.Color(color).multiplyScalar(intensity);
      const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.rotation.set(rot[0], rot[1], rot[2]);
      mesh.scale.set(scale[0], scale[1], scale[2]);
      envScene.add(mesh);
      disposables.push(geo, mat);
    };

    if (boardTheme === 'sunlit_wood') {
      // Balanced daylight studio bounce so oiled walnut stays rich & deep, never washed out
      addPanel('#FFFDF8', 0.95, [0, 9, 2], [Math.PI / 2, 0, 0], [12, 9, 1]);
      addPanel('#CFEAE6', 0.65, [-9, 3, -1], [0, Math.PI / 2, 0], [10, 6, 1]);
      addPanel('#FBE5BD', 0.65, [9, 3, 3], [0, -Math.PI / 2, 0], [10, 6, 1]);
      addPanel('#D6CBB8', 0.55, [0, -6, 0], [-Math.PI / 2, 0, 0], [14, 14, 1]);
    } else if (boardTheme === 'classic_wood') {
      // Warm pendant-lamp mood above oiled walnut with subtle cool side fill
      addPanel('#FFE6C4', 1.35, [0, 8, 1], [Math.PI / 2, 0, 0], [11, 8, 1]);
      addPanel('#79B4BE', 0.7, [-9, 3, -2], [0, Math.PI / 2, 0], [9, 5, 1]);
      addPanel('#C8A24A', 0.55, [9, 2, 3], [0, -Math.PI / 2, 0], [8, 4, 1]);
      addPanel('#1E2631', 0.65, [0, -6, 0], [-Math.PI / 2, 0, 0], [14, 14, 1]);
    } else if (boardTheme === 'toybox_bright') {
      // Crisp bright softbox illumination for soft-touch matte plastics
      addPanel('#FFFFFF', 1.65, [0, 9, 2], [Math.PI / 2, 0, 0], [14, 10, 1]);
      addPanel(accentColor, 0.85, [-9, 3, -1], [0, Math.PI / 2, 0], [9, 6, 1]);
      addPanel('#FFE699', 0.95, [9, 3, 4], [0, -Math.PI / 2, 0], [9, 6, 1]);
      addPanel('#F4EFE6', 1.0, [0, -6, 0], [-Math.PI / 2, 0, 0], [14, 14, 1]);
    } else {
      // Cool dark-studio reflection strips (eliminates brown glare on smoked obsidian glass)
      addPanel('#DCEBFF', 1.25, [0, 10, -4], [Math.PI / 2, 0, 0], [10, 4.5, 1]);
      addPanel('#4DEEEA', 1.4, [-10, 3, 2], [0, Math.PI / 2, 0], [10, 2.2, 1]);
      addPanel('#7DD3FC', 1.05, [10, 3, -3], [0, -Math.PI / 2, 0], [10, 2.2, 1]);
      addPanel('#080C12', 0.65, [0, -6, 0], [-Math.PI / 2, 0, 0], [16, 16, 1]);
    }

    const envRT = pmrem.fromScene(envScene, isLight ? 0.055 : 0.04);
    const prevEnv = scene.environment;
    scene.environment = envRT.texture;

    return () => {
      scene.environment = prevEnv;
      envRT.dispose();
      pmrem.dispose();
      for (const d of disposables) d.dispose();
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

  const glowTex = useMemo(() => createGlowDiscTexture(isObsidian ? '#38BDF8' : '#1E293B'), [isObsidian]);
  useEffect(() => {
    return () => {
      glowTex.dispose();
    };
  }, [glowTex]);

  useFrame((state, delta) => {
    if (!haloMatRef.current) return;
    haloMatRef.current.color.lerp(targetHaloColor, Math.min(1, delta * 3.5));
    const t = state.clock.getElapsedTime();
    haloMatRef.current.opacity =
      (isLight ? 0.34 : 0.4) + Math.sin(t * (isVictory ? 4.0 : 1.6)) * 0.08;
  });

  if (isObsidian) {
    return (
      <group name="floating-pedestal-obsidian">
        {/* Seamless matte-satin dark charcoal studio desk surface melting into fog */}
        <mesh position={[0, -0.205, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <circleGeometry args={[60, 64]} />
          <meshStandardMaterial color="#0D131C" roughness={0.82} metalness={0.14} />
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
            map={glowTex}
            color="#020408"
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
    <group name="floating-pedestal-craft">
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
        <torusGeometry args={[2.6, 0.02, 8, 64]} />
        <meshBasicMaterial
          ref={haloMatRef}
          color={activeTurnColor}
          transparent
          opacity={0.35}
        />
      </mesh>
      {/* Soft grounding studio ambient shadow disc */}
      <mesh position={[0, -0.48, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[5.4, 48]} />
        <meshBasicMaterial
          map={glowTex}
          color={isLight ? '#64748B' : '#090D14'}
          transparent
          opacity={isLight ? 0.34 : 0.6}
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

export function AmbientStardustField({
  accentColor,
  isVictory,
  boardTheme = 'sunlit_wood',
}: {
  accentColor: string;
  isVictory: boolean;
  boardTheme?: BoardThemeId;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colorObj = useMemo(() => new THREE.Color(), []);
  const isLight = boardTheme === 'sunlit_wood' || boardTheme === 'toybox_bright';
  const isObsidian = boardTheme === 'obsidian_glass';

  const activeCount =
    boardTheme === 'obsidian_glass' ? 16 : boardTheme === 'toybox_bright' ? 26 : 22;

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

export function VictoryCrownSpectacle({
  position,
  active,
}: {
  position: [number, number, number];
  active: boolean;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const crownRef = useRef<THREE.Group>(null);
  const ring1Ref = useRef<THREE.Group>(null);
  const ring2Ref = useRef<THREE.Group>(null);
  const ring3Ref = useRef<THREE.Group>(null);
  const fountainRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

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

  useFrame((state, delta) => {
    if (!active) return;
    const t = state.clock.getElapsedTime();

    if (rootRef.current) {
      rootRef.current.scale.lerp(new THREE.Vector3(1, 1, 1), Math.min(1, delta * 3.5));
      rootRef.current.position.y = position[1] + Math.sin(t * 1.9) * 0.08;
    }
    if (crownRef.current) {
      crownRef.current.rotation.y += delta * 0.75;
    }
    if (ring1Ref.current) ring1Ref.current.rotation.z += delta * 0.85;
    if (ring2Ref.current) ring2Ref.current.rotation.z -= delta * 0.65;
    if (ring3Ref.current) ring3Ref.current.rotation.y += delta * 0.55;

    if (fountainRef.current) {
      for (let i = 0; i < CROWN_FOUNTAIN_COUNT; i++) {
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

  if (!active) return null;

  return (
    <group ref={rootRef} position={position} scale={[0.01, 0.01, 0.01]} name="victory-crown-spectacle">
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

      <pointLight color="#FBBF24" intensity={2.4} distance={4.5} decay={2} />
    </group>
  );
}
