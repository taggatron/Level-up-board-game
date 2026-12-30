import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { getRuntimeGraphicsProfile, type GraphicsTier } from '../../game/graphicsProfile';
import { SUMMIT, type Island } from '../ascent';
import { createSpaceEnvironment } from '../spaceBackground';
import {
  bungeeAnchorPoint, createCourseLink, createIsland, createMaterialSet, deckClusterIds,
  isPhysicalLink, linkFrame, linkKind, linkSurfacePoint,
  PLATFORM_BASE_HALF_D, PLATFORM_BASE_HALF_W,
  tierPosition, updateCourseLink, updateInstrument,
} from './models';
import { puzzleAt, rival, type RaceState, type Seat } from './raceEngine';

const vec = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const UP = vec(0, 1, 0);
const GOLD = 0xffcf3d, RED = 0xff5452;
const clamp = (x: number) => T.MathUtils.clamp(x, 0, 1);
const smooth = (x: number) => x * x * (3 - 2 * x);

export const COUNTER_DOCK_X = { 0: -0.39, 1: 0.39 } as const;
export const COUNTER_DOCK_OFFSET = { y: 0.006, z: 0.46 } as const;
export const COUNTER_CORE_Y = { 0: 0.118, 1: 0.195 } as const;

// Sits cleanly above the 0.74-scaled summit chalice rim (y = 0.92) & flagpole (dist = 0.70).
export const SUMMIT_CELEBRATION_ORIGIN = { x: 0, y: 1.18, z: -0.20 } as const;

export function minFrameIntervalMs(tier: GraphicsTier): number {
  return tier === 'low' ? 31 : 0;
}

export interface BoardFrame {
  state: RaceState;
  focusStage: boolean;
  hudClearance: number;
  dockClearance: number;
  setting: number;
  reduced: boolean;
  showResult: boolean;
  interactive: boolean;
  boosted: boolean;
  select: (value: number) => void;
  adjust: (fraction: number | null) => void;
  onTapActiveDeck?: () => void;
}

function createFootShadowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, 'rgba(3, 8, 18, 0.82)');
  grad.addColorStop(0.55, 'rgba(3, 8, 18, 0.38)');
  grad.addColorStop(1, 'rgba(3, 8, 18, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

function createSoftboxAlphaTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);
  const grad = ctx.createRadialGradient(
    size * 0.5, size * 0.5, size * 0.04,
    size * 0.5, size * 0.5, size * 0.5,
  );
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.72)');
  grad.addColorStop(0.7, 'rgba(255, 255, 255, 0.2)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.NoColorSpace;
  return tex;
}

function createStudioEnvironment(renderer: T.WebGLRenderer): T.WebGLRenderTarget | null {
  try {
    const pmrem = new T.PMREMGenerator(renderer);
    const envScene = new T.Scene();
    envScene.background = new T.Color('#080E1A');
    const softboxTex = createSoftboxAlphaTexture();
    const disposables: { dispose: () => void }[] = [softboxTex];
    const softbox = (color: string, intensity: number, pos: [number, number, number], scale: [number, number]) => {
      const geo = new T.PlaneGeometry(scale[0], scale[1]);
      const mat = new T.MeshBasicMaterial({
        color: new T.Color(color).multiplyScalar(intensity),
        alphaMap: softboxTex,
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
      });
      const mesh = new T.Mesh(geo, mat);
      mesh.position.set(...pos);
      mesh.lookAt(0, 0, 0);
      envScene.add(mesh);
      disposables.push(geo, mat);
    };
    // Neo-Lounge Obsidian reflections matching the main app's specular sheen
    softbox('#FFEAD0', 1.25, [1.5, 10.0, 3.0], [14, 9]);
    softbox('#5EDDF0', 1.35, [-10.0, 4.0, 3.0], [12, 6]);
    softbox('#93C5FD', 1.15, [10.0, 5.0, -3.5], [12, 6]);
    softbox('#0C1628', 0.55, [0, -7.0, 0], [16, 16]);
    const rt = pmrem.fromScene(envScene, 0.04);
    pmrem.dispose();
    disposables.forEach(d => d.dispose());
    return rt;
  } catch {
    return null;
  }
}

export function createCounterCore(seat: Seat, useClearcoat: boolean) {
  const core = new T.Group();
  const colour = seat === 0 ? GOLD : RED;
  const emissiveHex = seat === 0 ? 0xf59e0b : 0xff4d5a;
  const material = useClearcoat
    ? new T.MeshPhysicalMaterial({
        color: colour, roughness: 0.18, metalness: 0.12, clearcoat: 0.85, clearcoatRoughness: 0.12,
        emissive: emissiveHex, emissiveIntensity: 0.34, envMapIntensity: 1.25,
      })
    : new T.MeshStandardMaterial({
        color: colour, roughness: 0.24, metalness: 0.16,
        emissive: emissiveHex, emissiveIntensity: 0.34, envMapIntensity: 1.1,
      });
  const trim = new T.MeshStandardMaterial({
    color: seat ? 0xffb7a5 : 0xfff5ba, roughness: 0.24, metalness: 0.22,
    emissive: seat ? 0xff705c : 0xffdf70, emissiveIntensity: 0.32,
  });
  if (seat === 0) {
    const tile = new T.Mesh(new RoundedBoxGeometry(0.48, 0.23, 0.48, 3, 0.048), material);
    const inlay = new T.Mesh(new RoundedBoxGeometry(0.26, 0.022, 0.26, 2, 0.008),
      new T.MeshStandardMaterial({ color: 0xb85f06, roughness: 0.32, metalness: 0.35 }));
    const top = new T.Mesh(new RoundedBoxGeometry(0.20, 0.020, 0.20, 2, 0.008), trim);
    inlay.position.y = 0.118;
    top.position.y = 0.122;
    core.add(tile, inlay, top);
    core.position.y = COUNTER_CORE_Y[0];
  } else {
    const face = new T.Shape();
    face.moveTo(0, 0.28);
    face.lineTo(-0.28, -0.17);
    face.lineTo(0.28, -0.17);
    face.closePath();
    const wedge = new T.Mesh(
      new T.ExtrudeGeometry(face, { depth: 0.21, bevelSize: 0.032, bevelThickness: 0.034, bevelSegments: 3 }),
      material,
    );
    wedge.position.z = -0.105;
    // Front/back faces sit at z = ±0.139; emblems seat flush inside with <= 0.005 proud relief.
    const markGeo = new T.ExtrudeGeometry(face, { depth: 0.012, bevelEnabled: false });
    const markFront = new T.Mesh(markGeo, trim);
    markFront.name = 'red-emblem-front';
    markFront.scale.setScalar(0.43);
    markFront.position.z = 0.137;
    const markBack = new T.Mesh(markGeo, trim);
    markBack.name = 'red-emblem-back';
    markBack.scale.setScalar(0.43);
    markBack.rotation.y = Math.PI;
    markBack.position.z = -0.137;
    core.add(wedge, markFront, markBack);
    core.position.y = COUNTER_CORE_Y[1];
  }
  return core;
}

export function createCounterOverlays(seat: Seat, useClearcoat: boolean) {
  const bubble = new T.Mesh(
    new T.SphereGeometry(seat ? 0.48 : 0.45, 20, 14),
    useClearcoat
      ? new T.MeshPhysicalMaterial({ color: 0x5eead4, roughness: 0.1, clearcoat: 1, transparent: true, opacity: 0.32, depthWrite: false })
      : new T.MeshStandardMaterial({ color: 0x5eead4, roughness: 0.15, transparent: true, opacity: 0.32, depthWrite: false }),
  );
  bubble.scale.set(1, seat ? 0.88 : 0.72, 1);
  bubble.position.y = seat ? 0.27 : 0.18;

  const shell = new T.Mesh(
    new T.IcosahedronGeometry(seat ? 0.49 : 0.46, 0),
    useClearcoat
      ? new T.MeshPhysicalMaterial({ color: 0xc4f7ff, roughness: 0.18, clearcoat: 1, transparent: true, opacity: 0.68, flatShading: true, depthWrite: false })
      : new T.MeshStandardMaterial({ color: 0xc4f7ff, roughness: 0.22, transparent: true, opacity: 0.68, flatShading: true, depthWrite: false }),
  );
  shell.scale.set(1, seat ? 0.87 : 0.72, 1);
  shell.position.y = seat ? 0.27 : 0.18;
  return { bubble, shell };
}

function counter(seat: Seat, footShadowTex: T.Texture, useClearcoat: boolean) {
  const root = new T.Group(), core = createCounterCore(seat, useClearcoat);
  root.add(core);
  const colour = seat === 0 ? GOLD : RED;
  const foot = new T.Mesh(
    new T.PlaneGeometry(0.74, 0.74),
    new T.MeshBasicMaterial({
      map: footShadowTex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }),
  );
  foot.rotation.x = -Math.PI / 2;
  foot.position.y = 0.002;
  const ring = new T.Mesh(
    new T.TorusGeometry(0.32, 0.020, 8, 36),
    new T.MeshBasicMaterial({ color: colour, toneMapped: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.016;
  const { bubble, shell } = createCounterOverlays(seat, useClearcoat);
  const fire = new T.Group();
  const spark = new T.OctahedronGeometry(1);
  const hot = new T.MeshBasicMaterial({ color: 0xff681f, toneMapped: false });
  const light = new T.MeshBasicMaterial({ color: 0xffda4a, toneMapped: false });
  for (let i = 0; i < 7; i++) {
    const flame = new T.Mesh(spark, i % 2 ? hot : light);
    flame.position.set((i - 3) * 0.09, 0.34, -0.15);
    flame.rotation.z = (i - 3) * -0.11;
    fire.add(flame);
  }
  root.add(foot, ring, bubble, shell, fire);
  return { root, core, foot, ring, bubble, shell, fire };
}

// Pre-warmed, zero-allocation Summit victory celebration mounted cleanly above the trophy chalice rim.
export function createSummitCelebration(lowTier: boolean) {
  const root = new T.Group();
  root.name = 'summit-victory-celebration';
  root.position.set(SUMMIT_CELEBRATION_ORIGIN.x, SUMMIT_CELEBRATION_ORIGIN.y, SUMMIT_CELEBRATION_ORIGIN.z);
  root.visible = false;

  const ringsRoot = new T.Group();
  root.add(ringsRoot);

  const ringMat1 = new T.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false });
  const ringMat2 = new T.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.72, depthWrite: false, toneMapped: false });
  const ringMat3 = new T.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.56, depthWrite: false, toneMapped: false });
  const beadMat1 = new T.MeshBasicMaterial({ color: 0xfffbeb, toneMapped: false });
  const beadMat2 = new T.MeshBasicMaterial({ color: 0xffe66d, toneMapped: false });
  const beadGeo = new T.SphereGeometry(0.036, 10, 8);

  const tilt1 = new T.Group();
  tilt1.rotation.order = 'YXZ';
  tilt1.rotation.set(Math.PI / 2 - 0.28, 0.25, 0);
  const ring1 = new T.Group();
  ring1.add(new T.Mesh(new T.TorusGeometry(0.38, 0.013, 8, 44), ringMat1));
  const bead1 = new T.Mesh(beadGeo, beadMat1);
  bead1.position.x = 0.38;
  ring1.add(bead1);
  tilt1.add(ring1);

  const tilt2 = new T.Group();
  tilt2.rotation.order = 'YXZ';
  tilt2.rotation.set(Math.PI / 2 + 0.24, Math.PI / 3, 0);
  const ring2 = new T.Group();
  ring2.add(new T.Mesh(new T.TorusGeometry(0.45, 0.011, 8, 44), ringMat2));
  const bead2 = new T.Mesh(beadGeo, beadMat2);
  bead2.position.x = -0.45;
  bead2.scale.setScalar(0.88);
  ring2.add(bead2);
  tilt2.add(ring2);

  const tilt3 = new T.Group();
  tilt3.rotation.order = 'YXZ';
  tilt3.rotation.set(Math.PI / 2 - 0.18, -Math.PI / 4, 0);
  const ring3 = new T.Group();
  ring3.add(new T.Mesh(new T.TorusGeometry(0.52, 0.010, 8, 44), ringMat3));
  tilt3.add(ring3);

  ringsRoot.add(tilt1, tilt2, tilt3);

  const burstMat = new T.MeshBasicMaterial({
    color: 0xfde047, transparent: true, opacity: 0.85, depthWrite: false, side: T.DoubleSide, toneMapped: false,
  });
  const burstRing = new T.Mesh(new T.RingGeometry(0.28, 0.36, 40), burstMat);
  burstRing.rotation.x = -Math.PI / 2;
  burstRing.position.y = -0.15;
  root.add(burstRing);

  const count = lowTier ? 14 : 28;
  const fountainMat = new T.MeshBasicMaterial({
    transparent: true, opacity: 0.94, depthWrite: false, toneMapped: false,
  });
  const fountain = new T.InstancedMesh(new T.OctahedronGeometry(0.042, 0), fountainMat, count);
  fountain.frustumCulled = false;
  root.add(fountain);

  const seeds = Array.from({ length: count }, (_, i) => ({
    ang: (i / count) * Math.PI * 2 + (i % 3) * 0.21,
    radius: 0.28 + (i % 5) * 0.10,
    height: 0.78 + (i % 4) * 0.16,
    speed: 0.52 + (i % 3) * 0.18,
    phase: (i + 0.5) / count,
    spin: (i % 2 ? 1 : -1) * (2.2 + (i % 4) * 0.7),
    size: 0.74 + (i % 3) * 0.20,
  }));

  const dummy = new T.Object3D();
  const colorScratch = new T.Color();
  const palettes: Record<Seat, readonly number[]> = {
    0: [0xfde047, 0xffcf3d, 0xfffbeb, 0xffa826],
    1: [0xfde047, 0xff5452, 0xfffbeb, 0xff9d8a],
  };

  function setWinner(winner: Seat) {
    const palette = palettes[winner];
    burstMat.color.setHex(winner === 0 ? 0xfde047 : 0xff7b6b);
    ringMat2.color.setHex(winner === 0 ? 0xfbbf24 : 0xff766a);
    for (let i = 0; i < count; i++) {
      colorScratch.setHex(palette[i % palette.length]);
      fountain.setColorAt(i, colorScratch);
    }
    if (fountain.instanceColor) fountain.instanceColor.needsUpdate = true;
  }

  setWinner(0);
  for (let i = 0; i < count; i++) {
    dummy.position.set(0, 0, 0);
    dummy.scale.setScalar(0.001);
    dummy.updateMatrix();
    fountain.setMatrixAt(i, dummy.matrix);
  }
  fountain.instanceMatrix.needsUpdate = true;

  function update(t: number, elapsedSec: number, reduced: boolean) {
    const bloom = reduced ? 1 : 1 - Math.pow(1 - clamp(elapsedSec / 0.8), 3);
    const scale = Math.max(0.01, bloom);
    ringsRoot.scale.setScalar(scale);
    ringsRoot.position.y = reduced ? 0 : Math.sin(t * 2.1) * 0.035;
    ring1.rotation.z = t * 0.95;
    ring2.rotation.z = -t * 0.72;
    ring3.rotation.z = t * 0.56;

    if (reduced) {
      burstRing.visible = true;
      burstRing.scale.setScalar(1.22);
      burstMat.opacity = 0.44;
    } else {
      const wave = (elapsedSec % 1.6) / 1.6;
      const easeWave = 1 - Math.pow(1 - wave, 3);
      burstRing.visible = true;
      burstRing.scale.setScalar(0.62 + easeWave * 1.02);
      burstMat.opacity = (1 - wave) * 0.74 * bloom;
    }

    for (let i = 0; i < count; i++) {
      const s = seeds[i];
      const p = reduced ? s.phase : (elapsedSec * s.speed + s.phase) % 1;
      const ang = s.ang + (reduced ? 0 : t * 0.42);
      const rad = (0.12 + s.radius * (0.24 + 0.86 * p)) * scale;
      const y = -0.14 + s.height * p - 0.32 * p * p;
      const sc = Math.max(0.001, Math.sin(p * Math.PI) * s.size * scale);
      dummy.position.set(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
      dummy.rotation.set(p * s.spin, ang + p * s.spin * 0.7, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      fountain.setMatrixAt(i, dummy.matrix);
    }
    fountain.instanceMatrix.needsUpdate = true;
  }

  return { root, fountain, setWinner, update };
}

// Compute aspect-adaptive camera orientation & distance so ALL 5 diagonal levels
// fit simultaneously inside one screen on mobile portrait, landscape, tablet, and desktop.
export function defaultCameraAngles(aspect: number): { yaw: number; pitch: number } {
  const portraitBlend = clamp((1.12 - aspect) / 0.62);
  return {
    yaw: T.MathUtils.lerp(-0.16, -0.72, portraitBlend),
    pitch: T.MathUtils.lerp(0.38, 0.34, portraitBlend),
  };
}

export function computeFramedCamera(
  aspect: number,
  fovDeg: number,
  first: number,
  last: number,
  userYaw: number,
  userPitch: number,
  dockClearance = 0,
  hudClearance = 0,
): { position: T.Vector3; target: T.Vector3; distance: number } {
  const base = defaultCameraAngles(aspect);
  const yaw = base.yaw + userYaw;
  const pitch = T.MathUtils.clamp(base.pitch + userPitch, 0.18, 0.72);

  const desired = new T.Vector3();
  for (let i = first; i <= last; i++) desired.add(tierPosition(i));
  desired.divideScalar(last - first + 1);
  desired.y += 0.38;

  const order = new T.Euler(-pitch, yaw, 0, 'YXZ');
  const look = new T.Vector3(0, 0, 1).applyEuler(order);
  const right = new T.Vector3(1, 0, 0).applyEuler(order);
  const up = new T.Vector3(0, 1, 0).applyEuler(order);

  // Exact safe viewport band strictly between top HUD and bottom dock/CTA
  const baseTop = aspect < 0.75 ? 0.11 : 0.08;
  const baseBottom = aspect < 0.75 ? 0.10 : aspect > 1.8 ? 0.12 : 0.09;
  const topPad = T.MathUtils.clamp(Math.max(baseTop, hudClearance), 0.06, 0.34);
  const bottomPad = T.MathUtils.clamp(Math.max(baseBottom, dockClearance), 0.06, 0.62);
  const sidePad = aspect < 0.75 ? 0.045 : 0.055;
  const yTop = 1 - 2 * topPad;
  const yBot = 2 * bottomPad - 1;
  const yMid = (yTop + yBot) * 0.5;
  const usableH = Math.max(0.20, (yTop - yBot) * 0.5);
  const usableW = Math.max(0.65, 1 - sidePad * 2);

  const tanY = Math.tan(fovDeg * Math.PI / 360);
  const tanX = tanY * aspect;
  const effTanY = tanY * usableH;
  const effTanX = tanX * usableW;

  const corner = new T.Vector3();
  const delta = new T.Vector3();
  const hx = PLATFORM_BASE_HALF_W + 0.08;
  const hz = PLATFORM_BASE_HALF_D + 0.08;
  const yLow = -0.38;
  const yHigh = 1.18;

  // Exact closed-form perspective projection solve across all 8 corners of every framed platform
  let distance = 4.5;
  for (let i = first; i <= last; i++) {
    const p = tierPosition(i);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        for (const sy of [yLow, yHigh]) {
          corner.set(p.x + sx * hx, p.y + sy, p.z + sz * hz);
          delta.copy(corner).sub(desired);
          const x = Math.abs(delta.dot(right));
          const y = delta.dot(up);
          const z = delta.dot(look);
          const reqX = z + x / effTanX;
          const reqTop = y / effTanY + z * (yTop / usableH);
          const reqBot = -y / effTanY - z * (yBot / usableH);
          const req = Math.max(reqX, reqTop, reqBot);
          if (req > distance) distance = req;
        }
      }
    }
  }

  // Shift both camera & target along camera-down so the framed course centers inside [yBot, yTop]
  const shiftWorld = yMid * distance * tanY;
  desired.addScaledVector(up, -shiftWorld);

  const position = look.multiplyScalar(distance).add(desired);
  return { position, target: desired, distance };
}

function cameraRig(camera: T.PerspectiveCamera) {
  const centre = vec();
  let initial = true;
  return (first: number, last: number, userYaw: number, userPitch: number, dockClearance: number, hudClearance: number, blend: number) => {
    const { position, target, distance } = computeFramedCamera(
      camera.aspect, camera.fov, first, last, userYaw, userPitch, dockClearance, hudClearance,
    );
    const alpha = initial ? 1 : blend;
    centre.lerp(target, alpha);
    camera.position.lerp(position, alpha);
    camera.lookAt(centre);
    camera.updateMatrixWorld();
    initial = false;
    return distance;
  };
}

function disposeScene(scene: T.Scene, extraMaterials: T.Material[] = []) {
  const geometries = new Set<T.BufferGeometry>();
  const materials = new Set<T.Material>(extraMaterials);
  const textures = new Set<T.Texture>();
  scene.traverse(object => {
    if (object instanceof T.Mesh || object instanceof T.Line || object instanceof T.Points || object instanceof T.Sprite) {
      if (!(object instanceof T.Sprite)) geometries.add(object.geometry);
      if (Array.isArray(object.material)) object.material.forEach(m => materials.add(m));
      else materials.add(object.material);
    }
  });
  materials.forEach(m => {
    if ((m instanceof T.SpriteMaterial || m instanceof T.MeshBasicMaterial) && m.map) textures.add(m.map);
    m.dispose();
  });
  textures.forEach(tex => tex.dispose());
  geometries.forEach(g => g.dispose());
}

export function mountBoard(canvas: HTMLCanvasElement, island: Island, read: () => BoardFrame) {
  const profile = getRuntimeGraphicsProfile();
  const renderer = new T.WebGLRenderer({ canvas, antialias: profile.antialias, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, profile.dpr[1], 1.75));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = T.SRGBColorSpace;

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(36, 1, 0.1, 140);
  let envRT = createStudioEnvironment(renderer);
  if (envRT) {
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.85;
  }

  // Real procedural 3D Space background (nebula dome, multi-depth starfield, ringed planet, shooting comets)
  const space = createSpaceEnvironment(island, profile.tier, {
    showPlanet: true,
    planetPosition: [-8.6, 1.35, -26.0],
  });
  scene.add(space.root);

  // Studio-grade 3-point lighting matching the Obsidian Glass aesthetic
  const key = new T.DirectionalLight(0xfff1dc, 2.25);
  key.position.set(-5, 11, 7);
  const rim = new T.DirectionalLight(0x5eead4, 1.55);
  rim.position.set(7, 6, -7);
  const fill = new T.DirectionalLight(0xfbbf24, 0.52);
  fill.position.set(6, 3, 6);
  scene.add(new T.HemisphereLight(0xdaf4ff, 0x0f1a2c, 0.88), key, rim, fill);

  const aim = cameraRig(camera);
  const sharedMaterials = createMaterialSet(profile.useClearcoat);
  const clusters = deckClusterIds(island);
  const singleCluster = clusters[SUMMIT] === 0;

  const islands = Array.from({ length: SUMMIT + 1 }, (_, index) => {
    const deck = createIsland(island, index, sharedMaterials);
    deck.position.copy(tierPosition(index));
    scene.add(deck);
    return deck;
  });

  const celebration = createSummitCelebration(profile.tier === 'low');
  islands[SUMMIT].add(celebration.root);

  // Mount inventive physical 3D links between levels, leaving open space for projectile mechanics
  const links = Array.from({ length: SUMMIT }, (_, tier) => {
    const link = createCourseLink(island, tier, sharedMaterials);
    if (link) scene.add(link);
    return link;
  });

  const footShadowTex = createFootShadowTexture();
  const players = [
    counter(0, footShadowTex, profile.useClearcoat),
    counter(1, footShadowTex, profile.useClearcoat),
  ];
  scene.add(players[0].root, players[1].root);

  // Pre-allocated transition FX (zero runtime allocations, pre-warmed at init)
  const tether = new T.Mesh(
    new T.CylinderGeometry(0.024, 0.024, 1, 8),
    new T.MeshBasicMaterial({ color: 0xfbbf24, toneMapped: false }),
  );
  scene.add(tether);

  // Axis-aligned rectangular Neo-Lounge LED frame cleanly wrapping the active obsidian platform
  const markerMat = new T.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.84, toneMapped: false });
  const marker = new T.Group();
  const mw = (PLATFORM_BASE_HALF_W + 0.065) * 2;
  const md = (PLATFORM_BASE_HALF_D + 0.065) * 2;
  const barThickness = 0.032;
  const barHeight = 0.022;
  const barHGeo = new T.BoxGeometry(mw + barThickness, barHeight, barThickness);
  const barVGeo = new T.BoxGeometry(barThickness, barHeight, md - barThickness);
  const mFront = new T.Mesh(barHGeo, markerMat);
  mFront.position.set(0, 0, md / 2);
  const mBack = new T.Mesh(barHGeo, markerMat);
  mBack.position.set(0, 0, -md / 2);
  const mLeft = new T.Mesh(barVGeo, markerMat);
  mLeft.position.set(-mw / 2, 0, 0);
  const mRight = new T.Mesh(barVGeo, markerMat);
  mRight.position.set(mw / 2, 0, 0);
  marker.add(mFront, mBack, mLeft, mRight);
  scene.add(marker);

  // Animated route guide beads showing physical link climb or projectile ballistic arc
  const route = new T.InstancedMesh(
    new T.SphereGeometry(0.044, 8, 6),
    new T.MeshBasicMaterial({ color: 0xffe26a, toneMapped: false }),
    15,
  );
  route.frustumCulled = false;
  scene.add(route);

  // Vivid projectile & leap plasma trail beads
  const trailCount = 14;
  const trailMat = new T.MeshBasicMaterial({ color: 0x5eead4, transparent: true, opacity: 0.92, depthWrite: false, toneMapped: false });
  const trail = new T.InstancedMesh(new T.SphereGeometry(0.072, 8, 6), trailMat, trailCount);
  trail.frustumCulled = false;
  trail.visible = false;
  scene.add(trail);

  // Destination landing surge ring when a counter touches down
  const landingMat = new T.MeshBasicMaterial({
    color: 0xfde047, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide, toneMapped: false,
  });
  const landingRing = new T.Mesh(new T.RingGeometry(0.24, 0.36, 36), landingMat);
  landingRing.rotation.x = -Math.PI / 2;
  landingRing.visible = false;
  scene.add(landingRing);

  const matrix = new T.Matrix4(), a = vec(), b = vec(), point = vec(), offset = vec(), bridgePt = vec();
  const trailDummy = new T.Object3D();
  const trailHistory = Array.from({ length: trailCount }, () => vec());
  const ray = new T.Raycaster();
  let drag: { x: number; y: number; yaw: number; pitch: number; adjust: boolean; id: number; moved: boolean; choice?: number } | null = null;
  let userYaw = 0, userPitch = 0, dirty = true;

  const down = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0) return;
    const rect = canvas.getBoundingClientRect();
    const currentFrame = read();
    const { state, interactive } = currentFrame;
    ray.setFromCamera(new T.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, 1 - 2 * (event.clientY - rect.top) / rect.height), camera);
    const tier = state.board[state.turn], deck = islands[tier];
    const hit = ray.intersectObject(deck, true)[0];
    const adjust = !!hit && interactive;
    if (adjust) currentFrame.adjust(0);
    canvas.setPointerCapture(event.pointerId);
    drag = { x: event.clientX, y: event.clientY, yaw: userYaw, pitch: userPitch, adjust, id: event.pointerId, moved: false };
    if (hit && interactive) {
      const local = deck.worldToLocal(hit.point.clone());
      // Account for 0.74 apparatus scale centered at z = -0.20
      const ax = local.x / 0.74;
      const ay = local.y / 0.74;
      const slot = island === 'chemistry' && tier === 0 ? (ax + 0.075) / 0.398 :
        island === 'biology' && tier === 2 ? 1 + ax / 0.423 :
        island === 'optics' && tier === 2 ? 1 + ax / 0.62 : undefined;
      if (slot !== undefined && ay > 0.15 && slot >= -0.5 && slot < 2.5) drag.choice = Math.round(slot);
    } else if (hit && !interactive && currentFrame.onTapActiveDeck) {
      drag.choice = -999; // Sentinel: tapping active platform in 'ready' opens answer controls
    }
  };

  const move = (event: PointerEvent) => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    if (drag.adjust) {
      if (read().interactive) read().adjust((dx - dy) / Math.max(165, canvas.clientWidth * 0.55));
    } else {
      userYaw = T.MathUtils.clamp(drag.yaw + dx * 0.004, -0.52, 0.52);
      userPitch = T.MathUtils.clamp(drag.pitch + dy * 0.003, -0.18, 0.30);
      dirty = true;
    }
  };

  const end = (event: PointerEvent) => {
    if (!drag || drag.id !== event.pointerId) return;
    if (event.type === 'pointerup' && !drag.moved) {
      if (drag.choice === -999) {
        read().onTapActiveDeck?.();
      } else if (drag.adjust && read().interactive) {
        if (drag.choice !== undefined) read().select(drag.choice);
        else read().adjust(null);
      }
    }
    drag = null;
  };

  // Pre-compile ALL WebGL shaders at mount so Space comets, Shield, Freeze, Fire,
  // Bungee, Trails, Landing Ripples & Summit Victory trigger ZERO lazy compiles.
  const prewarm = () => {
    space.setPrewarm(true);
    celebration.root.visible = true;
    tether.visible = true;
    trail.visible = true;
    landingRing.visible = true;
    for (let i = 0; i < trailCount; i++) {
      trailDummy.position.set(0, 0, 0);
      trailDummy.scale.setScalar(0.01);
      trailDummy.updateMatrix();
      trail.setMatrixAt(i, trailDummy.matrix);
    }
    trail.instanceMatrix.needsUpdate = true;
    players.forEach(p => { p.bubble.visible = p.shell.visible = p.fire.visible = true; });
    try { renderer.compile(scene, camera); } catch { /* restricted drivers */ }
    space.setPrewarm(false);
    celebration.root.visible = false;
    tether.visible = false;
    trail.visible = false;
    landingRing.visible = false;
    players.forEach(p => { p.bubble.visible = p.shell.visible = p.fire.visible = false; });
  };

  let contextLost = false;
  const onContextLost = (event: Event) => {
    event.preventDefault();
    contextLost = true;
  };
  const onContextRestored = () => {
    contextLost = false;
    envRT?.dispose();
    envRT = createStudioEnvironment(renderer);
    scene.environment = envRT ? envRT.texture : null;
    prewarm();
    dirty = true;
  };

  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('lostpointercapture', end);
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  const placeCelestials = () => {
    const aspect = camera.aspect;
    const base = computeFramedCamera(aspect, camera.fov, 0, SUMMIT, 0, 0, 0, 0);
    const baseAngles = defaultCameraAngles(aspect);
    const order = new T.Euler(-baseAngles.pitch, baseAngles.yaw, 0, 'YXZ');
    const fwd = new T.Vector3(0, 0, -1).applyEuler(order);
    const right = new T.Vector3(1, 0, 0).applyEuler(order);
    const up = new T.Vector3(0, 1, 0).applyEuler(order);
    const tanY = Math.tan(camera.fov * Math.PI / 360);
    const tanX = tanY * aspect;
    const portrait = aspect < 0.8;

    const rayAt = (ndcX: number, ndcY: number, dist: number) =>
      base.position.clone()
        .addScaledVector(fwd, dist)
        .addScaledVector(right, ndcX * dist * tanX)
        .addScaledVector(up, ndcY * dist * tanY);

    // Upper-left open sky (below top HUD, above diagonal platforms) & lower-right open sky
    const planetPos = rayAt(portrait ? -0.34 : -0.54, portrait ? 0.50 : 0.42, 44);
    const moonPos = rayAt(portrait ? 0.46 : 0.58, portrait ? -0.38 : -0.42, 48);
    space.setCelestialPositions(planetPos, moonPos, portrait ? 0.78 : 1.0);
  };

  const resize = () => {
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    placeCelestials();
    dirty = true;
  };
  resize();
  prewarm();
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  let previous = -1, lastUpdate = 0, animationStart = 0, handle = 0, virtual = 0, missRange = 0;
  let celebratedWinner: Seat | null = null, celebrationStart = 0;
  let landingPulseStart = -1, landingPulseSeat: Seat = 0, landingPulseTier = 0;
  let rendered: BoardFrame | undefined;
  const minFrameMs = minFrameIntervalMs(profile.tier);
  const clusterBob = (time: number, clusterId: number) =>
    Math.sin(time * (singleCluster ? 0.85 : 0.96) + clusterId * 2.15) * (singleCluster ? 0.032 : 0.042);

  const projScratch = vec();
  const computeNdcBounds = () => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const hx = PLATFORM_BASE_HALF_W + 0.04;
    const hz = PLATFORM_BASE_HALF_D + 0.04;
    for (let i = 0; i <= SUMMIT; i++) {
      const p = islands[i].position;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          for (const sy of [-0.36, 1.12]) {
            projScratch.set(p.x + sx * hx, p.y + sy, p.z + sz * hz);
            projScratch.project(camera);
            if (projScratch.x < minX) minX = projScratch.x;
            if (projScratch.x > maxX) maxX = projScratch.x;
            if (projScratch.y < minY) minY = projScratch.y;
            if (projScratch.y > maxY) maxY = projScratch.y;
          }
        }
      }
    }
    return { minX, maxX, minY, maxY, tiers: SUMMIT + 1 };
  };

  function frame(now: number) {
    const current = read();
    if (current.reduced && current === rendered && !dirty) return;
    dirty = false;
    rendered = current;
    const { state, setting, reduced, focusStage, dockClearance, hudClearance, showResult } = current;

    if (previous !== state.turnCount) {
      animationStart = now;
      previous = state.turnCount;
      drag = null;
      if (state.turnCount === 0) {
        missRange = 0;
        landingPulseStart = -1;
        landingRing.visible = false;
      } else {
        const shot = state.last;
        const shotTier = shot ? shot.from[shot.actor] : -1;
        const isProjectileMiss = !!shot && !shot.correct && !shot.thawed && shotTier >= 0 && shotTier < SUMMIT && !isPhysicalLink(island, shotTier);
        if (isProjectileMiss) {
          const ratio = shot.answer / Math.max(1, puzzleAt(state, shot.actor, shotTier).answer);
          missRange = shotTier === 1 ? Math.max(0.25, Math.min(1.38, ratio)) : Math.min(1.38, ratio);
        } else {
          missRange = 0;
        }
        if (shot && shot.correct && state.board[shot.actor] !== shot.from[shot.actor]) {
          landingPulseStart = now + (reduced ? 0 : 920);
          landingPulseSeat = shot.actor;
          landingPulseTier = state.board[shot.actor];
        }
      }
    }

    const dt = Math.min(0.08, (now - lastUpdate) * 0.001);
    lastUpdate = now;
    const t = reduced ? 0 : now * 0.001;
    const progress = reduced ? 1 : clamp((now - animationStart) / 1080);
    const last = state.last;
    const transition = !!last && progress < 1;
    const active = showResult && last ? last.actor : state.turn;
    const turnTier = state.board[active];
    const before = transition ? last.from : state.board;

    // Frame ALL 5 diagonal levels by default; optionally zoom to active tier when user toggles Focus
    const first = focusStage ? Math.max(0, Math.min(SUMMIT - 1, turnTier)) : 0;
    const endTier = focusStage ? Math.min(SUMMIT, first + 1) : SUMMIT;
    aim(first, endTier, userYaw, userPitch, dockClearance, hudClearance, reduced ? 1 : 1 - Math.exp(-dt * 7));

    space.update(t, reduced, camera.aspect);

    const rigTier = showResult && last ? last.from[last.actor] : state.board[state.turn];
    islands.forEach((deck, i) => {
      const basePos = tierPosition(i);
      deck.position.set(basePos.x, basePos.y + clusterBob(t, clusters[i]), basePos.z);
      updateInstrument(deck, i === rigTier ? setting : 0.45, i === rigTier && last?.correct && showResult ? progress : 0, t);
    });
    const activeLinkFrom = transition && last && last.correct && state.board[last.actor] === last.from[last.actor] + 1
      ? last.from[last.actor] : -1;
    const activeLinkU = clamp((progress - 0.16) / 0.68);
    links.forEach((link, i) => {
      if (link) {
        const basePos = tierPosition(i);
        link.position.y = basePos.y + clusterBob(t, clusters[i]);
        updateCourseLink(link, activeLinkU, i === activeLinkFrom, t);
      }
    });

    if (state.winner !== null) {
      if (celebratedWinner !== state.winner) {
        celebratedWinner = state.winner;
        celebrationStart = now;
        celebration.setWinner(state.winner);
      }
      celebration.root.visible = true;
      celebration.update(t, Math.max(0, (now - celebrationStart) * 0.001), reduced);
    } else if (celebration.root.visible) {
      celebratedWinner = null;
      celebration.root.visible = false;
    }

    // Active-tier LED frame cleanly wrapping the active obsidian platform base
    marker.position.copy(islands[turnTier].position);
    marker.position.y -= 0.27;
    markerMat.color.setHex(active ? 0xff786c : 0xfde047);
    markerMat.opacity = 0.62 + 0.28 * Math.sin(t * 3.2);

    tether.visible = false;
    trail.visible = false;

    route.visible = turnTier < SUMMIT && !transition && !showResult;
    if (route.visible) {
      const followLink = !current.boosted && isPhysicalLink(island, turnTier);
      route.material.color.setHex(current.boosted ? 0xff8134 : 0x5eead4);
      if (followLink) {
        const bob = clusterBob(t, clusters[turnTier]);
        const isBungee = linkKind(island, turnTier) === 'bungee_cable';
        for (let i = 0; i < route.count; i++) {
          const k = 0.06 + ((i + (t * 1.45) % 1) / route.count) * 0.88;
          linkSurfacePoint(island, turnTier, k, point);
          point.y += bob + (isBungee ? 0.22 + Math.sin(k * Math.PI) * 0.30 : 0.20);
          route.setMatrixAt(i, matrix.makeTranslation(point.x, point.y, point.z));
        }
      } else {
        a.copy(islands[turnTier].position);
        b.copy(islands[Math.min(SUMMIT, turnTier + (current.boosted ? 2 : 1))].position);
        for (let i = 0; i < route.count; i++) {
          const k = 0.14 + ((i + (t * 1.65) % 1) / route.count) * 0.72;
          point.lerpVectors(a, b, k);
          point.y += 0.38 + Math.sin(k * Math.PI) * (current.boosted ? 0.96 : 1.18);
          point.z += 0.36;
          route.setMatrixAt(i, matrix.makeTranslation(point.x, point.y, point.z));
        }
      }
      route.instanceMatrix.needsUpdate = true;
    }

    players.forEach(({ root, core, foot, ring, bubble, shell, fire }, index) => {
      const seat = index as Seat;
      const from = before[seat], to = state.board[seat];
      const moved = transition && from !== to;
      const missed = transition && missRange > 0 && last.actor === seat;
      const k = moved ? clamp((progress - 0.08) / 0.88) : 1;
      const arc = Math.sin(k * Math.PI);
      const dockX = COUNTER_DOCK_X[seat];
      a.copy(islands[from].position); a.x += dockX; a.y += COUNTER_DOCK_OFFSET.y; a.z += COUNTER_DOCK_OFFSET.z;
      b.copy(islands[to].position); b.x += dockX; b.y += COUNTER_DOCK_OFFSET.y; b.z += COUNTER_DOCK_OFFSET.z;
      const bung = moved && island === 'physics' && from === 2 && to === 3;
      const physicalClimb = moved && to === from + 1 && isPhysicalLink(island, from) && !bung;
      let yawTurn = 0, rollTilt = 0;

      if (physicalClimb) {
        const bob = clusterBob(t, clusters[from]);
        const kind = linkKind(island, from);
        const { side, pitch, frontYaw } = linkFrame(from);
        const stepped = kind !== 'hinged_bridge' && kind !== 'winch_ramp' && kind !== 'helix_bridge';
        const yawTarget = frontYaw;
        const tiltTarget = seat === 1 ? 0 : side * pitch * (stepped ? 0.72 : 0.88);
        const surfaceLift = seat === 1 ? (stepped ? 0.28 : 0.20) : (stepped ? 0.14 : 0.095);
        if (k < 0.20) {
          const u = smooth(k / 0.20);
          linkSurfacePoint(island, from, 0, bridgePt);
          bridgePt.y += bob + surfaceLift;
          root.position.lerpVectors(a, bridgePt, u);
          root.position.y += Math.sin(u * Math.PI) * 0.15;
          yawTurn = yawTarget * u;
          rollTilt = tiltTarget * u;
        } else if (k <= 0.80) {
          const u = (k - 0.20) / 0.60;
          linkSurfacePoint(island, from, u, root.position);
          const extra = kind === 'lift_gantry' ? Math.sin(u * Math.PI) * 0.22 : (stepped ? Math.abs(Math.sin(u * 7 * Math.PI)) * 0.055 : 0);
          root.position.y += bob + surfaceLift + extra;
          yawTurn = yawTarget;
          rollTilt = tiltTarget;
        } else {
          const u = smooth((k - 0.80) / 0.20);
          linkSurfacePoint(island, from, 1, bridgePt);
          bridgePt.y += bob + surfaceLift;
          root.position.lerpVectors(bridgePt, b, u);
          root.position.y += Math.sin(u * Math.PI) * 0.15;
          yawTurn = yawTarget * (1 - u);
          rollTilt = tiltTarget * (1 - u);
        }
      } else if (bung) {
        const bob = clusterBob(t, clusters[from]);
        const { side, pitch, frontYaw } = linkFrame(from);
        const yawTarget = frontYaw;
        const baseLift = seat === 1 ? 0.18 : 0.155;
        if (k < 0.16) {
          const u = smooth(k / 0.16);
          linkSurfacePoint(island, from, 0, bridgePt);
          bridgePt.y += bob + baseLift;
          root.position.lerpVectors(a, bridgePt, u);
          root.position.y += Math.sin(u * Math.PI) * 0.14;
          yawTurn = yawTarget * u;
          rollTilt = seat === 1 ? 0 : side * pitch * 0.42 * u;
        } else if (k <= 0.84) {
          const u = (k - 0.16) / 0.68;
          linkSurfacePoint(island, from, u, root.position);
          const bounce = baseLift + Math.sin(u * Math.PI) * (0.40 + 0.18 * Math.cos(u * Math.PI * 3));
          root.position.y += bob + bounce;
          yawTurn = yawTarget;
          rollTilt = seat === 1 ? side * 0.12 * Math.cos(u * Math.PI * 2) : side * pitch * 0.42 * Math.cos(u * Math.PI * 2);
        } else {
          const u = smooth((k - 0.84) / 0.16);
          linkSurfacePoint(island, from, 1, bridgePt);
          bridgePt.y += bob + baseLift;
          root.position.lerpVectors(bridgePt, b, u);
          root.position.y += Math.sin(u * Math.PI) * 0.14;
          yawTurn = yawTarget * (1 - u);
          rollTilt = 0;
        }
        if (k >= 0.10 && k <= 0.92) {
          bungeeAnchorPoint(from, point);
          point.y += bob;
          bridgePt.copy(root.position);
          bridgePt.y += seat ? 0.30 : 0.18;
          offset.subVectors(point, bridgePt);
          tether.position.lerpVectors(point, bridgePt, 0.5);
          tether.scale.y = offset.length();
          tether.quaternion.setFromUnitVectors(UP, offset.normalize());
          tether.visible = true;
        }
      } else {
        root.position.lerpVectors(a, b, smooth(k));
        if (moved) {
          const gust = to < from;
          const projectile = to === from + 1 && !isPhysicalLink(island, from);
          root.position.y += arc * (gust ? 0.85 : projectile ? 1.85 : 1.62);
          root.position.z += arc * (projectile ? 0.45 : 0.38);

          // Vivid glowing thruster/plasma trail during projectile launch or boosted leap
          if (!reduced) {
            trail.visible = true;
            trailMat.color.setHex(seat === 0 ? 0xfde047 : 0xff7b6b);
            for (let j = 0; j < trailCount; j++) {
              const tk = clamp(k - j * 0.042);
              const tArc = Math.sin(tk * Math.PI);
              trailHistory[j].lerpVectors(a, b, smooth(tk));
              trailHistory[j].y += 0.18 + tArc * (gust ? 0.85 : projectile ? 1.85 : 1.62);
              trailHistory[j].z += tArc * (projectile ? 0.45 : 0.38);
              const sc = Math.max(0.01, (1 - j / trailCount) * (0.45 + 0.9 * Math.sin(k * Math.PI)));
              trailDummy.position.copy(trailHistory[j]);
              trailDummy.scale.setScalar(sc);
              trailDummy.updateMatrix();
              trail.setMatrixAt(j, trailDummy.matrix);
            }
            trail.instanceMatrix.needsUpdate = true;
          }
        } else if (missed) {
          const flight = clamp(progress / 0.7), rewind = 1 - smooth(clamp((progress - 0.7) / 0.3));
          const targetIdx = Math.min(SUMMIT, from + 1);
          offset.subVectors(islands[targetIdx].position, islands[from].position);
          root.position.addScaledVector(offset, flight * missRange * rewind);
          root.position.y += rewind * (5.8 * flight * (1 - flight) - flight * 0.65);
          root.position.z += rewind * flight * 0.55;
        } else if (transition && !last.correct && seat === last.actor) {
          root.position.x += Math.sin(progress * Math.PI * 6) * 0.09 * (1 - progress);
        }
      }

      core.rotation.y = (physicalClimb || bung) ? yawTurn : moved ? k * Math.PI * 2 : 0;
      core.rotation.z = (physicalClimb || bung) ? rollTilt : (moved && from > to ? k * Math.PI * 2 : 0);
      foot.visible = !moved && !missed;
      ring.visible = foot.visible && active === seat;
      const ringScale = 1 + 0.065 * Math.sin(t * 4);
      ring.scale.set(ringScale, ringScale, 1);
      bubble.visible = state.shield[seat] || !!(transition && last.blocked && seat === rival(last.actor) && progress < 0.75);
      shell.visible = state.frozen[seat];
      fire.visible = state.burning[seat] && !shell.visible;
      if (fire.visible) {
        fire.children.forEach((flame, i) => {
          const h = 0.26 - 0.045 * Math.abs(i - 3) + 0.05 * Math.cos(8 * t + 4 * i);
          flame.scale.set(0.095, h, 0.085);
          flame.position.y = (seat ? 0.17 : 0.15) + h;
        });
      }
    });

    // Destination landing energy ripple ring
    if (!reduced && landingPulseStart > 0 && now >= landingPulseStart) {
      const elapsed = (now - landingPulseStart) / 560;
      if (elapsed < 1) {
        const ease = 1 - Math.pow(1 - elapsed, 3);
        const dest = islands[landingPulseTier].position;
        landingRing.visible = true;
        landingRing.position.set(dest.x + COUNTER_DOCK_X[landingPulseSeat], dest.y + 0.015, dest.z + COUNTER_DOCK_OFFSET.z);
        landingRing.scale.setScalar(0.75 + ease * 2.1);
        landingMat.color.setHex(landingPulseSeat === 0 ? 0xfde047 : 0xff7b6b);
        landingMat.opacity = (1 - elapsed) * 0.85;
      } else {
        landingRing.visible = false;
        landingPulseStart = -1;
      }
    } else if (reduced) {
      landingRing.visible = false;
    }

    renderer.render(scene, camera);
    (window as Window & { __scienceBoardBounds?: ReturnType<typeof computeNdcBounds> }).__scienceBoardBounds = computeNdcBounds();
  }

  function loop(time: number) {
    handle = requestAnimationFrame(loop);
    if (!document.hidden && !contextLost && time + virtual - lastUpdate >= minFrameMs) frame(time + virtual);
  }
  handle = requestAnimationFrame(loop);

  const hooks = window as Window & { advanceTime?: (ms: number) => void; __scienceBoardBounds?: ReturnType<typeof computeNdcBounds> };
  const oldAdvance = hooks.advanceTime;
  hooks.advanceTime = (ms: number) => { virtual += Math.max(0, ms); if (!contextLost) frame(performance.now() + virtual); };

  return () => {
    if (oldAdvance) hooks.advanceTime = oldAdvance;
    else delete hooks.advanceTime;
    delete hooks.__scienceBoardBounds;
    cancelAnimationFrame(handle);
    observer.disconnect();
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', end);
    canvas.removeEventListener('pointercancel', end);
    canvas.removeEventListener('lostpointercapture', end);
    canvas.removeEventListener('webglcontextlost', onContextLost);
    canvas.removeEventListener('webglcontextrestored', onContextRestored);
    route.dispose();
    trail.dispose();
    celebration.fountain.dispose();
    space.dispose();
    disposeScene(scene, Object.values(sharedMaterials));
    envRT?.dispose();
    renderer.dispose();
  };
}
