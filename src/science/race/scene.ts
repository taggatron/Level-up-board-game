import * as T from 'three';
import { getRuntimeGraphicsProfile, type GraphicsTier } from '../../game/graphicsProfile';
import { SUMMIT, type Island } from '../ascent';
import { createSpaceEnvironment } from '../spaceBackground';
import {
  apparatusPoint, bungeeAnchorPoint, createCourseLink, createIsland, createMaterialSet, deckClusterIds,
  EXTERIOR_SPLIT_U, exteriorKneePoint, isApparatusConduit, isPhysicalLink, linkFrame, linkKind, linkSurfacePoint,
  OPTICS_L3_ALIGN_VALUE, OPTICS_MIRROR_AIM_RAD, PHYSICS_L1_GATE_ALIGN_VALUE,
  PLATFORM_BASE_HALF_D, PLATFORM_BASE_HALF_W,
  tierPosition, updateCourseLink, updateInstrument, winchPulleyPoint,
} from './models';
import { puzzleAt, rival, type RaceState, type Seat } from './raceEngine';

const vec = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const UP = vec(0, 1, 0);
const RIGHT = vec(1, 0, 0);
const _morphQuat = new T.Quaternion();
const _tiltQuat = new T.Quaternion();
const GOLD = 0xffcf3d, RED = 0xff5452;
const clamp = (x: number) => T.MathUtils.clamp(x, 0, 1);
const smooth = (x: number) => x * x * (3 - 2 * x);
const seg = (k: number, a: number, b: number) => clamp((k - a) / (b - a));

export const TRANSITION_DURATION_MS = 1650;
export const COUNTER_DOCK_X = { 0: -0.39, 1: 0.39 } as const;
export const COUNTER_DOCK_OFFSET = { y: 0.006, z: 0.46 } as const;
export const COUNTER_CORE_Y = { 0: 0.209, 1: 0.153 } as const;
const COUNTER_OVERLAY_Y = { 0: 0.22, 1: 0.22 } as const;
const COUNTER_OVERLAY_Y_SCALE = { 0: 0.86, 1: 0.88 } as const;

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

function createCounterMaterial(seat: Seat, useClearcoat: boolean) {
  const colour = seat === 0 ? GOLD : RED;
  const emissiveHex = seat === 0 ? 0xf59e0b : 0xff4d5a;
  return useClearcoat
    ? new T.MeshPhysicalMaterial({
        color: colour, roughness: 0.18, metalness: 0.12, clearcoat: 0.85, clearcoatRoughness: 0.12,
        emissive: emissiveHex, emissiveIntensity: 0.34, envMapIntensity: 1.25,
      })
    : new T.MeshStandardMaterial({
        color: colour, roughness: 0.24, metalness: 0.16,
        emissive: emissiveHex, emissiveIntensity: 0.34, envMapIntensity: 1.1,
      });
}

function traceRoundedRect(hw: number, hh: number, r: number, clockwise: boolean, path: T.Path) {
  if (!clockwise) {
    path.moveTo(-hw + r, -hh);
    path.lineTo(hw - r, -hh);
    path.quadraticCurveTo(hw, -hh, hw, -hh + r);
    path.lineTo(hw, hh - r);
    path.quadraticCurveTo(hw, hh, hw - r, hh);
    path.lineTo(-hw + r, hh);
    path.quadraticCurveTo(-hw, hh, -hw, hh - r);
    path.lineTo(-hw, -hh + r);
    path.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  } else {
    path.moveTo(-hw + r, -hh);
    path.quadraticCurveTo(-hw, -hh, -hw, -hh + r);
    path.lineTo(-hw, hh - r);
    path.quadraticCurveTo(-hw, hh, -hw + r, hh);
    path.lineTo(hw - r, hh);
    path.quadraticCurveTo(hw, hh, hw, hh - r);
    path.lineTo(hw, -hh + r);
    path.quadraticCurveTo(hw, -hh, hw - r, -hh);
    path.lineTo(-hw + r, -hh);
  }
}

function traceRoundedTriangle(radius: number, cornerOffset: number, clockwise: boolean, path: T.Path) {
  const c = Math.cos(Math.PI / 6);
  const s = Math.sin(Math.PI / 6);
  const verts: readonly [number, number][] = clockwise
    ? [[0, radius], [radius * c, -radius * s], [-radius * c, -radius * s]]
    : [[0, radius], [-radius * c, -radius * s], [radius * c, -radius * s]];
  const edgeLen = Math.sqrt(3) * radius;
  const f = cornerOffset / edgeLen;
  for (let i = 0; i < 3; i++) {
    const prev = verts[(i + 2) % 3];
    const cur = verts[i];
    const next = verts[(i + 1) % 3];
    const inX = cur[0] + (prev[0] - cur[0]) * f;
    const inY = cur[1] + (prev[1] - cur[1]) * f;
    const outX = cur[0] + (next[0] - cur[0]) * f;
    const outY = cur[1] + (next[1] - cur[1]) * f;
    if (i === 0) path.moveTo(inX, inY);
    else path.lineTo(inX, inY);
    path.quadraticCurveTo(cur[0], cur[1], outX, outY);
  }
  path.closePath();
}

const HOLLOW_COUNTER_EXTRUDE = {
  depth: 0.068,
  bevelEnabled: true,
  bevelSize: 0.016,
  bevelThickness: 0.016,
  bevelSegments: 3,
  curveSegments: 8,
} as const;

// True open-centered hollow Science Ascent counters (no center fills), matching the main game & app icon.
export function createCounterCore(seat: Seat, useClearcoat: boolean) {
  const core = new T.Group();
  const material = createCounterMaterial(seat, useClearcoat);
  if (seat === 0) {
    const shape = new T.Shape();
    traceRoundedRect(0.191, 0.191, 0.046, false, shape);
    const hole = new T.Path();
    traceRoundedRect(0.118, 0.118, 0.022, true, hole);
    shape.holes.push(hole);
    const geo = new T.ExtrudeGeometry(shape, HOLLOW_COUNTER_EXTRUDE);
    geo.translate(0, 0, -HOLLOW_COUNTER_EXTRUDE.depth / 2);
    const frame = new T.Mesh(geo, material);
    frame.name = 'yellow-counter-body';
    core.add(frame);
    core.position.y = COUNTER_CORE_Y[0];
  } else {
    const shape = new T.Shape();
    traceRoundedTriangle(0.270, 0.052, false, shape);
    const hole = new T.Path();
    traceRoundedTriangle(0.148, 0.026, true, hole);
    shape.holes.push(hole);
    const geo = new T.ExtrudeGeometry(shape, HOLLOW_COUNTER_EXTRUDE);
    geo.translate(0, 0, -HOLLOW_COUNTER_EXTRUDE.depth / 2);
    const frame = new T.Mesh(geo, material);
    frame.name = 'red-counter-body';
    core.add(frame);
    core.position.y = COUNTER_CORE_Y[1];
  }
  return core;
}

// Sculpted 3D leaf-morph form for Biology pluck-and-conveyor transitions (matches team colour).
export function createCounterLeaf(seat: Seat, useClearcoat: boolean) {
  const group = new T.Group();
  group.name = `counter-leaf-${seat}`;
  const bladeShape = new T.Shape();
  bladeShape.moveTo(0, -0.29);
  bladeShape.lineTo(0.024, -0.29);
  bladeShape.lineTo(0.020, -0.17);
  bladeShape.bezierCurveTo(0.24, -0.13, 0.28, 0.08, 0, 0.34);
  bladeShape.bezierCurveTo(-0.28, 0.08, -0.24, -0.13, -0.020, -0.17);
  bladeShape.lineTo(-0.024, -0.29);
  bladeShape.closePath();

  const bladeGeo = new T.ExtrudeGeometry(bladeShape, {
    depth: 0.022, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.010, bevelSegments: 2,
  });
  const blade = new T.Mesh(bladeGeo, createCounterMaterial(seat, useClearcoat));
  blade.rotation.x = Math.PI / 2;
  blade.position.y = 0.026;
  group.add(blade);

  const veinMat = new T.MeshStandardMaterial({
    color: seat === 0 ? 0xfff5ba : 0xffc6bc,
    roughness: 0.25, metalness: 0.15,
    emissive: seat === 0 ? 0xfde047 : 0xff8a7a,
    emissiveIntensity: 0.48,
  });
  const midrib = new T.Mesh(new T.BoxGeometry(0.024, 0.012, 0.48), veinMat);
  midrib.position.set(0, 0.038, 0.02);
  group.add(midrib);
  for (const [zOff, len] of [[-0.06, 0.19], [0.06, 0.15], [0.16, 0.09]] as const) {
    for (const sx of [-1, 1]) {
      const sideVein = new T.Mesh(new T.BoxGeometry(len, 0.010, 0.015), veinMat);
      sideVein.position.set(sx * len * 0.42, 0.038, zOff + 0.03);
      sideVein.rotation.y = -sx * 0.56;
      group.add(sideVein);
    }
  }

  // Translucent blue-black iodine reaction sheen pulsed on Biology L2 -> L3 spotting plate
  const iodine = new T.Mesh(
    bladeGeo,
    new T.MeshBasicMaterial({
      color: 0x4c1d95, transparent: true, opacity: 0.68, depthWrite: false,
    }),
  );
  iodine.name = 'leaf-iodine-sheen';
  iodine.rotation.x = Math.PI / 2;
  iodine.position.y = 0.033;
  iodine.scale.set(0.92, 0.92, 1.02);
  iodine.visible = false;
  group.add(iodine);

  group.position.y = 0.028;
  group.visible = false;
  return { leaf: group, iodine };
}

export interface CounterTransitionPose {
  position: T.Vector3;
  coreScale: T.Vector3;
  rotation: T.Euler;
  leafMorph: number;
  iodinePulse: number;
  photonGlow: number;
  gasBubble: number;
  linkU: number;
  linkActive: boolean;
  showTrail: boolean;
  trailColor: number;
  hasTether: boolean;
  tetherFrom: T.Vector3;
  tetherTo: T.Vector3;
}

export function createTransitionPose(): CounterTransitionPose {
  return {
    position: new T.Vector3(),
    coreScale: new T.Vector3(1, 1, 1),
    rotation: new T.Euler(0, 0, 0, 'YXZ'),
    leafMorph: 0,
    iodinePulse: 0,
    photonGlow: 0,
    gasBubble: 0,
    linkU: 0,
    linkActive: false,
    showTrail: false,
    trailColor: 0xfde047,
    hasTether: false,
    tetherFrom: new T.Vector3(),
    tetherTo: new T.Vector3(),
  };
}

const _p0 = new T.Vector3();
const _p1 = new T.Vector3();
const _p2 = new T.Vector3();
const _p3 = new T.Vector3();
const _p4 = new T.Vector3();
const _hop = new T.Vector3();

function setCenteredPos(out: T.Vector3, worldCenter: T.Vector3, seat: Seat) {
  out.set(worldCenter.x, worldCenter.y - COUNTER_CORE_Y[seat], worldCenter.z);
}

function hopBetween(a: T.Vector3, b: T.Vector3, u: number, lift: number, out: T.Vector3) {
  out.lerpVectors(a, b, smooth(u));
  out.y += Math.sin(u * Math.PI) * lift;
}

// Pure, zero-allocation choreography engine for all 16 bespoke 1-tier Science Ascent transitions.
export function evaluateCounterTransition(
  island: Island,
  fromTier: number,
  seat: Seat,
  kRaw: number,
  dockA: T.Vector3,
  dockB: T.Vector3,
  bobFrom: number,
  bobTo: number,
  out: CounterTransitionPose = createTransitionPose(),
): CounterTransitionPose {
  const k = clamp(kRaw);
  const kind = linkKind(island, fromTier);
  const teamCol = seat === 0 ? 0xfde047 : 0xff7b6b;

  out.coreScale.set(1, 1, 1);
  out.rotation.set(0, 0, 0, 'YXZ');
  out.leafMorph = 0;
  out.iodinePulse = 0;
  out.photonGlow = 0;
  out.gasBubble = 0;
  out.linkU = 0;
  out.linkActive = false;
  out.showTrail = false;
  out.trailColor = teamCol;
  out.hasTether = false;

  if (k <= 0) {
    out.position.copy(dockA);
    return out;
  }
  if (k >= 1) {
    out.position.copy(dockB);
    return out;
  }

  // ==================== OPTICS (CLOUD BEACON) ====================
  if (kind === 'light_reflection') {
    // Counter rises into top of L0 light beam generator, shrinks, shoots down beam, reflects off mirror straight into L1 prism!
    apparatusPoint(0, -0.30, 1.56, 0, _p0); _p0.y += bobFrom; // Top open aperture of light generator
    apparatusPoint(0, -0.30, 1.12, 0, _p1); _p1.y += bobFrom; // Bottom emitter nozzle
    apparatusPoint(0, -0.30, 0.442, 0, _p2); _p2.y += bobFrom; // Mirror reflection point
    apparatusPoint(1, -0.44, 0.82, 0, _p3); _p3.y += bobTo;    // L1 prism entry face
    apparatusPoint(1, -0.02, 0.82, 0, _p4); _p4.y += bobTo;    // L1 prism exit
    out.trailColor = 0xfff3a0;

    if (k < 0.24) {
      const u = seg(k, 0, 0.24);
      setCenteredPos(_hop, _p0, seat);
      hopBetween(dockA, _hop, u, 0.32, out.position);
      const sc = T.MathUtils.lerp(1, 0.64, smooth(u));
      out.coreScale.setScalar(sc);
      out.rotation.y = u * Math.PI * 0.5;
      out.rotation.x = Math.sin(u * Math.PI) * 0.25;
    } else if (k < 0.40) {
      // Dive into top of light beam generator & shrink down to photon-packet size
      const u = seg(k, 0.24, 0.40);
      _hop.lerpVectors(_p0, _p1, smooth(u));
      setCenteredPos(out.position, _hop, seat);
      const sc = T.MathUtils.lerp(0.64, 0.26, smooth(u));
      out.coreScale.set(sc * 0.9, sc * 1.18, sc * 0.9);
      out.photonGlow = smooth(u);
      out.rotation.y = Math.PI * 0.5 + u * Math.PI;
    } else if (k < 0.54) {
      // Shoot straight down the vertical light beam from emitter to mirror
      const u = seg(k, 0.40, 0.54);
      _hop.lerpVectors(_p1, _p2, u);
      setCenteredPos(out.position, _hop, seat);
      out.coreScale.set(0.22, 0.34, 0.22);
      out.photonGlow = 1;
      out.showTrail = true;
      out.rotation.y = Math.PI * 1.5 + u * Math.PI;
    } else if (k < 0.84) {
      // Reflect cleanly off the mirror straight along the light beam into L1's prism!
      const u = seg(k, 0.54, 0.84);
      if (u < 0.85) {
        const bu = u / 0.85;
        _hop.lerpVectors(_p2, _p3, bu);
        out.linkU = bu;
      } else {
        const pu = (u - 0.85) / 0.15;
        _hop.lerpVectors(_p3, _p4, pu);
        out.linkU = 1;
      }
      setCenteredPos(out.position, _hop, seat);
      out.coreScale.set(0.32, 0.24, 0.24);
      out.photonGlow = 1;
      out.linkActive = true;
      out.showTrail = true;
      out.rotation.y = u * Math.PI * 2;
    } else {
      // Emerge from prism & re-expand onto L1 dock bay
      const u = seg(k, 0.84, 1.0);
      setCenteredPos(_hop, _p4, seat);
      hopBetween(_hop, dockB, u, 0.22, out.position);
      const sc = T.MathUtils.lerp(0.28, 1.0, smooth(u));
      out.coreScale.setScalar(sc);
      out.photonGlow = 1 - smooth(u);
      out.linkU = 1;
      out.rotation.y = (1 - smooth(u)) * Math.PI * 0.5;
    }
    return out;
  }

  if (kind === 'rainbow_beam') {
    // Optics 1 -> 2: Counter enters L1 prism, shrinks, refracts & rides 7-colour rainbow beam through L2 lens rack
    apparatusPoint(1, -0.34, 0.82, 0, _p0); _p0.y += bobFrom;
    apparatusPoint(1, -0.06, 0.82, 0, _p1); _p1.y += bobFrom;
    apparatusPoint(2, 0, 0.92, 0, _p2); _p2.y += bobTo;
    out.trailColor = 0x4deeea;

    if (k < 0.24) {
      const u = seg(k, 0, 0.24);
      setCenteredPos(_hop, _p0, seat);
      hopBetween(dockA, _hop, u, 0.24, out.position);
      out.coreScale.setScalar(T.MathUtils.lerp(1, 0.28, smooth(u)));
      out.photonGlow = smooth(u);
      out.rotation.y = u * Math.PI;
    } else if (k < 0.36) {
      const u = seg(k, 0.24, 0.36);
      _hop.lerpVectors(_p0, _p1, u);
      setCenteredPos(out.position, _hop, seat);
      out.coreScale.set(0.36, 0.24, 0.24);
      out.photonGlow = 1;
      out.showTrail = true;
    } else if (k < 0.82) {
      const u = seg(k, 0.36, 0.82);
      _hop.lerpVectors(_p1, _p2, u);
      setCenteredPos(out.position, _hop, seat);
      out.coreScale.set(0.34, 0.24, 0.24);
      out.photonGlow = 1;
      out.linkU = u;
      out.linkActive = true;
      out.showTrail = true;
      out.rotation.y = u * Math.PI * 2;
    } else {
      const u = seg(k, 0.82, 1.0);
      setCenteredPos(_hop, _p2, seat);
      hopBetween(_hop, dockB, u, 0.22, out.position);
      out.coreScale.setScalar(T.MathUtils.lerp(0.28, 1.0, smooth(u)));
      out.photonGlow = 1 - smooth(u);
      out.linkU = 1;
    }
    return out;
  }

  if (kind === 'focused_beam') {
    // Optics 2 -> 3: Counter enters L2 convex lens, pinches smallest through mid-air focal point, collimates into L3 beacon
    apparatusPoint(2, 0, 0.92, 0, _p0); _p0.y += bobFrom;
    apparatusPoint(3, -0.62, 1.213, 0, _p1); _p1.y += bobTo;
    apparatusPoint(3, 0.29, 1.211, 0, _p2); _p2.y += bobTo;
    out.trailColor = 0x7ef2ff;

    if (k < 0.22) {
      const u = seg(k, 0, 0.22);
      setCenteredPos(_hop, _p0, seat);
      hopBetween(dockA, _hop, u, 0.24, out.position);
      out.coreScale.setScalar(T.MathUtils.lerp(1, 0.34, smooth(u)));
      out.photonGlow = smooth(u);
    } else if (k < 0.72) {
      const u = seg(k, 0.22, 0.72);
      _hop.lerpVectors(_p0, _p1, u);
      setCenteredPos(out.position, _hop, seat);
      // Pinch tightest right at the real focal point (u = 0.5)
      const pinch = 1 - 0.48 * Math.exp(-Math.pow((u - 0.5) / 0.16, 2));
      out.coreScale.setScalar(0.34 * pinch);
      out.photonGlow = 1;
      out.linkU = u;
      out.linkActive = true;
      out.showTrail = true;
      out.rotation.y = u * Math.PI * 2;
    } else if (k < 0.84) {
      const u = seg(k, 0.72, 0.84);
      _hop.lerpVectors(_p1, _p2, u);
      setCenteredPos(out.position, _hop, seat);
      out.coreScale.setScalar(0.30);
      out.photonGlow = 1;
      out.linkU = 1;
      out.linkActive = true;
      out.showTrail = true;
    } else {
      const u = seg(k, 0.84, 1.0);
      setCenteredPos(_hop, _p2, seat);
      hopBetween(_hop, dockB, u, 0.22, out.position);
      out.coreScale.setScalar(T.MathUtils.lerp(0.30, 1.0, smooth(u)));
      out.photonGlow = 1 - smooth(u);
      out.linkU = 1;
    }
    return out;
  }

  if (kind === 'beacon_beam') {
    // Optics 3 -> 4: Counter enters L3 lighthouse lantern, shrinks, and rockets straight up the golden searchlight beam!
    apparatusPoint(3, 0.29, 1.211, 0, _p0); _p0.y += bobFrom;
    apparatusPoint(4, 0, 1.36, 0, _p1); _p1.y += bobTo;
    out.trailColor = 0xfef08a;

    if (k < 0.26) {
      const u = seg(k, 0, 0.26);
      setCenteredPos(_hop, _p0, seat);
      hopBetween(dockA, _hop, u, 0.26, out.position);
      out.coreScale.setScalar(T.MathUtils.lerp(1, 0.28, smooth(u)));
      out.photonGlow = smooth(u);
    } else if (k < 0.80) {
      const u = seg(k, 0.26, 0.80);
      _hop.lerpVectors(_p0, _p1, smooth(u));
      setCenteredPos(out.position, _hop, seat);
      out.coreScale.setScalar(0.28 + 0.08 * u);
      out.photonGlow = 1;
      out.linkU = u;
      out.linkActive = true;
      out.showTrail = true;
      out.rotation.y = u * Math.PI * 3;
    } else {
      const u = seg(k, 0.80, 1.0);
      setCenteredPos(_hop, _p1, seat);
      hopBetween(_hop, dockB, u, 0.26, out.position);
      out.coreScale.setScalar(T.MathUtils.lerp(0.36, 1.0, smooth(u)));
      out.photonGlow = 1 - smooth(u);
      out.linkU = 1;
    }
    return out;
  }

  // ==================== BIOLOGY (FERN HOLLOW) ====================
  if (kind === 'leaf_conveyor' || kind === 'sun_conveyor') {
    // Counter hops to fern, deforms into leaf shape, gets 'plucked' cleanly into open right-hand space
    // onto the exterior-climb + horizontal crest conveyor belt, then reforms on next dock bay!
    const lx = fromTier === 0 ? 0.24 : 0.14;
    const ly = fromTier === 0 ? 0.72 : 0.64;
    apparatusPoint(fromTier, lx, ly, 0.08, _p0); _p0.y += bobFrom;
    linkSurfacePoint(island, fromTier, 0, _p1); _p1.y += bobFrom;
    exteriorKneePoint(fromTier, _p3); _p3.y += bobTo + 0.068;
    linkSurfacePoint(island, fromTier, 1, _p2); _p2.y += bobTo;
    const seg1Horiz = Math.hypot(_p3.x - _p1.x, _p3.z - _p1.z);
    const pitch1 = Math.atan2(_p3.y - _p1.y, seg1Horiz);
    const rawYaw1 = Math.atan2(_p3.x - _p1.x, _p3.z - _p1.z);
    const yaw1 = rawYaw1 < 0 ? rawYaw1 + Math.PI * 2 : rawYaw1; // ~+PI (pointing -Z up exterior incline)
    const yaw2 = Math.PI / 2;                                   // +PI/2 (turning right +X onto upper deck)

    if (k < 0.22) {
      // Hop onto fern frond & smoothly deform counter shape into a camera-readable sculpted leaf
      const u = seg(k, 0, 0.22);
      hopBetween(dockA, _p0, u, 0.22, out.position);
      out.leafMorph = smooth(u);
      out.rotation.set(0.62 * smooth(u), 0.25 * smooth(u), -0.45 * smooth(u), 'YXZ');
    } else if (k < 0.38) {
      // Tactile "pluck" off the fern stem: tiny tension tug then graceful leaf-flutter arc onto conveyor start drum!
      const u = seg(k, 0.22, 0.38);
      out.leafMorph = 1;
      if (u < 0.26) {
        const tug = Math.sin((u / 0.26) * Math.PI);
        out.position.copy(_p0);
        out.position.x -= tug * 0.07;
        out.position.y -= tug * 0.05;
        out.rotation.set(0.62, 0.25, -0.45 - tug * 0.24, 'YXZ');
      } else {
        const pu = (u - 0.26) / 0.74;
        const sp = smooth(pu);
        hopBetween(_p0, _p1, pu, 0.26, out.position);
        const flutter = Math.sin(pu * Math.PI * 2) * 0.26 * (1 - pu);
        out.rotation.set(
          T.MathUtils.lerp(0.62, -pitch1, sp),
          T.MathUtils.lerp(0.25, yaw1, sp),
          -0.45 * (1 - sp) + flutter,
          'YXZ',
        );
      }
      out.linkActive = true;
    } else if (k < 0.82) {
      // Ride flat as a plucked leaf smoothly up the exterior belt, round the crest drum, and glide onto upper deck!
      const u = seg(k, 0.38, 0.82);
      linkSurfacePoint(island, fromTier, u, out.position);
      out.position.y += bobFrom + Math.abs(Math.sin(u * 8 * Math.PI)) * 0.010;
      const cornerBlend = smooth(seg(u, EXTERIOR_SPLIT_U - 0.08, EXTERIOR_SPLIT_U + 0.08));
      out.leafMorph = 1;
      out.linkU = u;
      out.linkActive = true;
      out.rotation.set(
        T.MathUtils.lerp(-pitch1, 0, cornerBlend),
        T.MathUtils.lerp(yaw1, yaw2, cornerBlend),
        Math.sin(u * Math.PI * 6) * 0.04,
        'YXZ',
      );
    } else {
      // Pop off horizontal conveyor exit roller & morph cleanly back from leaf into counter on next dock bay
      const u = seg(k, 0.82, 1.0);
      hopBetween(_p2, dockB, u, 0.20, out.position);
      out.leafMorph = 1 - smooth(u);
      out.linkU = 1;
      out.rotation.set(0, yaw2 * (1 - smooth(u)), 0, 'YXZ');
    }
    return out;
  }

  if (kind === 'slide_conveyor') {
    // Biology 2 -> 3: Counter hops onto L2 iodine plate, flattens into leaf specimen with iodine pulse, rides exterior glass slide track!
    apparatusPoint(2, 0, 0.30, 0, _p0); _p0.y += bobFrom;
    linkSurfacePoint(island, 2, 0, _p1); _p1.y += bobFrom;
    exteriorKneePoint(2, _p3); _p3.y += bobTo + 0.092;
    linkSurfacePoint(island, 2, 1, _p2); _p2.y += bobTo;
    const seg1Horiz = Math.hypot(_p3.x - _p1.x, _p3.z - _p1.z);
    const pitch1 = Math.atan2(_p3.y - _p1.y, seg1Horiz);
    const rawYaw1 = Math.atan2(_p3.x - _p1.x, _p3.z - _p1.z);
    const yaw1 = rawYaw1 < 0 ? rawYaw1 + Math.PI * 2 : rawYaw1;
    const yaw2 = Math.PI / 2;

    if (k < 0.24) {
      const u = seg(k, 0, 0.24);
      hopBetween(dockA, _p0, u, 0.20, out.position);
      out.leafMorph = smooth(u);
      out.iodinePulse = seg(u, 0.55, 1.0);
      out.rotation.set(0, 0.35 * smooth(u), 0, 'YXZ');
    } else if (k < 0.38) {
      const u = seg(k, 0.24, 0.38);
      const su = smooth(u);
      hopBetween(_p0, _p1, u, 0.16, out.position);
      out.leafMorph = 1;
      out.iodinePulse = 1;
      out.linkActive = true;
      out.rotation.set(-pitch1 * su, T.MathUtils.lerp(0.35, yaw1, su), 0, 'YXZ');
    } else if (k < 0.82) {
      const u = seg(k, 0.38, 0.82);
      linkSurfacePoint(island, 2, u, out.position);
      out.position.y += bobFrom;
      const cornerBlend = smooth(seg(u, EXTERIOR_SPLIT_U - 0.08, EXTERIOR_SPLIT_U + 0.08));
      out.leafMorph = 1;
      out.iodinePulse = 1 - u * 0.35;
      out.linkU = u;
      out.linkActive = true;
      out.rotation.set(
        T.MathUtils.lerp(-pitch1, 0, cornerBlend),
        T.MathUtils.lerp(yaw1, yaw2, cornerBlend),
        0,
        'YXZ',
      );
    } else {
      const u = seg(k, 0.82, 1.0);
      hopBetween(_p2, dockB, u, 0.20, out.position);
      out.leafMorph = 1 - smooth(u);
      out.iodinePulse = (1 - smooth(u)) * 0.65;
      out.linkU = 1;
      out.rotation.set(0, yaw2 * (1 - smooth(u)), 0, 'YXZ');
    }
    return out;
  }

  if (kind === 'helix_conduit') {
    // Biology 3 -> 4: Counter rises into L3 microscope eyepiece, shrinks into bio-spore & spirals up DNA double-helix!
    apparatusPoint(3, 0.04, 1.32, 0, _p0); _p0.y += bobFrom;
    apparatusPoint(4, 0, 1.36, 0, _p1); _p1.y += bobTo;
    out.trailColor = 0x34d399;

    if (k < 0.24) {
      const u = seg(k, 0, 0.24);
      setCenteredPos(_hop, _p0, seat);
      hopBetween(dockA, _hop, u, 0.24, out.position);
      out.coreScale.setScalar(T.MathUtils.lerp(1, 0.28, smooth(u)));
      out.photonGlow = smooth(u);
    } else if (k < 0.82) {
      const u = seg(k, 0.24, 0.82);
      linkSurfacePoint(island, 3, u, _hop);
      _hop.y += bobFrom;
      // Subtle helical spiral dance inside the twin DNA strands
      const twist = u * Math.PI * 4.5;
      const env = Math.sin(u * Math.PI) * 0.075;
      _hop.x += Math.cos(twist) * env;
      _hop.y += Math.sin(twist) * env;
      setCenteredPos(out.position, _hop, seat);
      out.coreScale.setScalar(0.28 + 0.05 * Math.sin(u * Math.PI * 6));
      out.photonGlow = 1;
      out.linkU = u;
      out.linkActive = true;
      out.showTrail = true;
      out.rotation.y = twist;
    } else {
      const u = seg(k, 0.82, 1.0);
      setCenteredPos(_hop, _p1, seat);
      hopBetween(_hop, dockB, u, 0.24, out.position);
      out.coreScale.setScalar(T.MathUtils.lerp(0.28, 1.0, smooth(u)));
      out.photonGlow = 1 - smooth(u);
      out.linkU = 1;
    }
    return out;
  }

  // ==================== CHEMISTRY (CRYSTAL LIFT) ====================
  if (kind === 'gas_tube') {
    // Chemistry 0 -> 1: Counter dives into L0 acid funnel, shrinks into fizzing CO2 bubble, zips through glass tube into L1's overhead collector hood!
    apparatusPoint(0, -0.61, 1.62, -0.024, _p0); _p0.y += bobFrom;
    apparatusPoint(0, -0.61, 0.72, -0.024, _p1); _p1.y += bobFrom;
    apparatusPoint(0, -0.61, 1.30, -0.024, _p2); _p2.y += bobFrom;
    apparatusPoint(1, -0.745, 1.26, -0.08, _p3); _p3.y += bobTo;
    out.trailColor = 0xf472b6;

    if (k < 0.20) {
      const u = seg(k, 0, 0.20);
      setCenteredPos(_hop, _p0, seat);
      hopBetween(dockA, _hop, u, 0.26, out.position);
      out.coreScale.setScalar(T.MathUtils.lerp(1, 0.56, smooth(u)));
    } else if (k < 0.36) {
      const u = seg(k, 0.20, 0.36);
      if (u < 0.5) _hop.lerpVectors(_p0, _p1, u * 2);
      else _hop.lerpVectors(_p1, _p2, (u - 0.5) * 2);
      setCenteredPos(out.position, _hop, seat);
      out.coreScale.setScalar(T.MathUtils.lerp(0.56, 0.28, smooth(u)));
      out.gasBubble = smooth(u);
      out.rotation.y = u * Math.PI * 2;
    } else if (k < 0.82) {
      const u = seg(k, 0.36, 0.82);
      linkSurfacePoint(island, 0, u, _hop);
      _hop.y += bobFrom;
      setCenteredPos(out.position, _hop, seat);
      out.coreScale.setScalar(0.28);
      out.gasBubble = 1;
      out.linkU = u;
      out.linkActive = true;
      out.rotation.y = u * Math.PI * 3;
    } else {
      const u = seg(k, 0.82, 1.0);
      setCenteredPos(_hop, _p3, seat);
      hopBetween(_hop, dockB, u, 0.22, out.position);
      out.coreScale.setScalar(T.MathUtils.lerp(0.28, 1.0, smooth(u)));
      out.gasBubble = 1 - smooth(u);
      out.linkU = 1;
    }
    return out;
  }

  if (kind === 'siphon_tube') {
    // Chemistry 1 -> 2: Counter hops to L1 open balance flask, rises as escaping CO2 into overhead collector hood, whooshes through glass siphon!
    apparatusPoint(1, -0.745, 0.72, -0.08, _p0); _p0.y += bobFrom;
    apparatusPoint(1, -0.745, 1.28, -0.08, _p1); _p1.y += bobFrom;
    apparatusPoint(2, -0.24, 1.25, 0, _p2); _p2.y += bobTo;
    out.trailColor = 0x4deeea;

    if (k < 0.24) {
      const u = seg(k, 0, 0.24);
      setCenteredPos(_hop, _p0, seat);
      if (u < 0.65) {
        hopBetween(dockA, _hop, u / 0.65, 0.20, out.position);
        out.coreScale.setScalar(T.MathUtils.lerp(1, 0.42, smooth(u / 0.65)));
      } else {
        const ru = (u - 0.65) / 0.35;
        _hop.lerpVectors(_p0, _p1, smooth(ru));
        setCenteredPos(out.position, _hop, seat);
        out.coreScale.setScalar(T.MathUtils.lerp(0.42, 0.28, ru));
      }
      out.gasBubble = smooth(u);
    } else if (k < 0.80) {
      const u = seg(k, 0.24, 0.80);
      linkSurfacePoint(island, 1, u, _hop);
      _hop.y += bobFrom;
      setCenteredPos(out.position, _hop, seat);
      out.coreScale.setScalar(0.28);
      out.gasBubble = 1;
      out.linkU = u;
      out.linkActive = true;
      out.rotation.y = u * Math.PI * 3;
    } else {
      const u = seg(k, 0.80, 1.0);
      setCenteredPos(_hop, _p2, seat);
      hopBetween(_hop, dockB, u, 0.24, out.position);
      out.coreScale.setScalar(T.MathUtils.lerp(0.28, 1.0, smooth(u)));
      out.gasBubble = 1 - smooth(u);
      out.linkU = 1;
    }
    return out;
  }

  if (kind === 'fizz_manifold') {
    // Chemistry 2 -> 3: Counter drops into L2 fizzing conical flask, bursts into CO2 fizz bubble, rockets through glass manifold!
    apparatusPoint(2, -0.24, 1.25, 0, _p0); _p0.y += bobFrom;
    apparatusPoint(2, -0.24, 0.62, 0, _p1); _p1.y += bobFrom;
    apparatusPoint(3, -0.48, 1.30, -0.024, _p2); _p2.y += bobTo;
    out.trailColor = 0xc084fc;

    if (k < 0.22) {
      const u = seg(k, 0, 0.22);
      setCenteredPos(_hop, _p0, seat);
      hopBetween(dockA, _hop, u, 0.26, out.position);
      out.coreScale.setScalar(T.MathUtils.lerp(1, 0.44, smooth(u)));
    } else if (k < 0.34) {
      const u = seg(k, 0.22, 0.34);
      if (u < 0.5) _hop.lerpVectors(_p0, _p1, u * 2);
      else _hop.lerpVectors(_p1, _p0, (u - 0.5) * 2);
      setCenteredPos(out.position, _hop, seat);
      out.coreScale.setScalar(T.MathUtils.lerp(0.44, 0.28, u));
      out.gasBubble = smooth(u);
      out.rotation.y = u * Math.PI * 2;
    } else if (k < 0.82) {
      const u = seg(k, 0.34, 0.82);
      linkSurfacePoint(island, 2, u, _hop);
      _hop.y += bobFrom;
      setCenteredPos(out.position, _hop, seat);
      out.coreScale.setScalar(0.28);
      out.gasBubble = 1;
      out.linkU = u;
      out.linkActive = true;
      out.rotation.y = u * Math.PI * 3;
    } else {
      const u = seg(k, 0.82, 1.0);
      setCenteredPos(_hop, _p2, seat);
      hopBetween(_hop, dockB, u, 0.24, out.position);
      out.coreScale.setScalar(T.MathUtils.lerp(0.28, 1.0, smooth(u)));
      out.gasBubble = 1 - smooth(u);
      out.linkU = 1;
    }
    return out;
  }

  if (kind === 'pneumatic_lift') {
    // Chemistry 3 -> 4: Counter steps upright onto frosted-glass CO2 pneumatic lift carriage & rides gas thrust to Summit!
    linkSurfacePoint(island, 3, 0, _p0); _p0.y += bobFrom;
    linkSurfacePoint(island, 3, 1, _p1); _p1.y += bobTo;

    if (k < 0.22) {
      const u = seg(k, 0, 0.22);
      hopBetween(dockA, _p0, u, 0.16, out.position);
      out.linkU = 0;
      out.linkActive = true;
    } else if (k < 0.80) {
      const u = seg(k, 0.22, 0.80);
      linkSurfacePoint(island, 3, smooth(u), out.position);
      out.position.y += bobFrom;
      out.linkU = smooth(u);
      out.linkActive = true;
    } else {
      const u = seg(k, 0.80, 1.0);
      hopBetween(_p1, dockB, u, 0.16, out.position);
      out.linkU = 1;
      out.linkActive = true;
    }
    return out;
  }

  // ==================== PHYSICS (SKY LAUNCHER) ====================
  if (kind === 'rail_launch') {
    // Physics 0 -> 1: Counter loads into L0 spring rail, compresses, fires out brass muzzle in ballistic parabola to L1!
    apparatusPoint(0, -0.35, 0.77, 0, _p0); _p0.y += bobFrom;
    apparatusPoint(0, 1.02, 0.77, 0, _p1); _p1.y += bobFrom;
    out.trailColor = teamCol;

    if (k < 0.22) {
      const u = seg(k, 0, 0.22);
      setCenteredPos(_hop, _p0, seat);
      hopBetween(dockA, _hop, u, 0.22, out.position);
      // Compress slightly as spring loads behind counter
      const squeeze = seg(u, 0.65, 1.0);
      out.coreScale.set(1 - squeeze * 0.22, 1 + squeeze * 0.14, 1);
    } else if (k < 0.38) {
      const u = seg(k, 0.22, 0.38);
      _hop.lerpVectors(_p0, _p1, u * u);
      setCenteredPos(out.position, _hop, seat);
      out.coreScale.set(1.22, 0.84, 0.90);
      out.showTrail = true;
    } else if (k < 0.88) {
      const u = seg(k, 0.38, 0.88);
      setCenteredPos(_hop, _p1, seat);
      out.position.lerpVectors(_hop, dockB, u);
      out.position.y += Math.sin(u * Math.PI) * 1.48;
      out.position.z += Math.sin(u * Math.PI) * 0.34;
      out.rotation.y = u * Math.PI * 2;
      out.showTrail = true;
    } else {
      // Tactile landing squash-and-recover flush on L1 dock
      const u = seg(k, 0.88, 1.0);
      out.position.copy(dockB);
      const squash = Math.sin(u * Math.PI) * 0.18;
      out.coreScale.set(1 + squash, 1 - squash * 1.2, 1 + squash);
    }
    return out;
  }

  if (kind === 'gate_flight') {
    // Physics 1 -> 2: Counter fires from L1 rail straight through the open circular Flight Gate hoop into L2 bungee net!
    apparatusPoint(1, -0.78, 0.77, 0, _p0); _p0.y += bobFrom;
    apparatusPoint(1, 0.72, 1.00, 0.04, _p1); _p1.y += bobFrom;
    apparatusPoint(2, 0, 0.66, 0, _p2); _p2.y += bobTo;
    out.trailColor = teamCol;

    if (k < 0.20) {
      const u = seg(k, 0, 0.20);
      setCenteredPos(_hop, _p0, seat);
      hopBetween(dockA, _hop, u, 0.20, out.position);
      out.coreScale.setScalar(T.MathUtils.lerp(1, 0.56, smooth(u)));
    } else if (k < 0.42) {
      // Zip cleanly through the open glowing cyan Flight Gate ring (inner radius 0.1325) with zero clipping!
      const u = seg(k, 0.20, 0.42);
      _hop.lerpVectors(_p0, _p1, u);
      setCenteredPos(out.position, _hop, seat);
      const passScale = T.MathUtils.lerp(0.56, 0.44, smooth(u));
      out.coreScale.set(passScale * 1.02, passScale * 0.96, passScale);
      out.showTrail = true;
    } else if (k < 0.84) {
      // Parabolic open-space flight expanding cleanly back to full scale into L2's elastic bungee cradle!
      const u = seg(k, 0.42, 0.84);
      _hop.lerpVectors(_p1, _p2, u);
      _hop.y += Math.sin(u * Math.PI) * 1.15;
      _hop.z += Math.sin(u * Math.PI) * 0.26;
      setCenteredPos(out.position, _hop, seat);
      out.coreScale.setScalar(T.MathUtils.lerp(0.44, 1.0, smooth(u)));
      out.rotation.y = u * Math.PI * 2;
      out.showTrail = true;
    } else {
      const u = seg(k, 0.84, 1.0);
      setCenteredPos(_hop, _p2, seat);
      hopBetween(_hop, dockB, u, 0.24, out.position);
    }
    return out;
  }

  if (kind === 'bungee_cable') {
    // Physics 2 -> 3: Counter loads into L2 bungee net, stretches cord taut, slingshots high above L3's edge in an elastic rebound!
    apparatusPoint(2, 0, 0.66, 0, _p0); _p0.y += bobFrom;
    linkSurfacePoint(island, 2, 1, _p1); _p1.y += bobTo;
    bungeeAnchorPoint(2, _p2); _p2.y += bobTo;
    const { side, pitch, frontYaw } = linkFrame(2);

    if (k < 0.20) {
      const u = seg(k, 0, 0.20);
      setCenteredPos(_hop, _p0, seat);
      hopBetween(dockA, _hop, u, 0.18, out.position);
      // Dip downward stretching elastic bungee cord at end of phase
      const dip = seg(u, 0.55, 1.0);
      out.position.y -= dip * 0.18;
      out.coreScale.set(1 + dip * 0.12, 1 - dip * 0.16, 1 + dip * 0.12);
      out.rotation.y = frontYaw * smooth(u);
    } else if (k < 0.84) {
      const u = seg(k, 0.20, 0.84);
      setCenteredPos(_hop, _p0, seat);
      _hop.y -= 0.18;
      out.position.lerpVectors(_hop, _p1, smooth(u));
      out.position.y += Math.sin(u * Math.PI) * (0.72 + 0.14 * Math.cos(u * Math.PI * 3));
      out.rotation.y = frontYaw;
      out.rotation.z = side * pitch * 0.36 * Math.cos(u * Math.PI * 2);
      out.linkU = u;
      out.linkActive = true;
    } else {
      const u = seg(k, 0.84, 1.0);
      hopBetween(_p1, dockB, u, 0.16, out.position);
      out.rotation.y = frontYaw * (1 - smooth(u));
      out.linkU = 1;
    }

    if (k >= 0.14 && k <= 0.90) {
      out.hasTether = true;
      out.tetherFrom.copy(_p2);
      out.tetherTo.copy(out.position);
      out.tetherTo.y += seat ? 0.36 : 0.38;
    }
    return out;
  }

  // Physics 3 -> 4 (winch_cable): Counter boards suspended full-headroom aerial winch cradle & hoists smoothly to Summit!
  linkSurfacePoint(island, 3, 0, _p0); _p0.y += bobFrom;
  linkSurfacePoint(island, 3, 1, _p1); _p1.y += bobTo;
  winchPulleyPoint(3, _p2); _p2.y += bobTo;

  if (k < 0.20) {
    const u = seg(k, 0, 0.20);
    hopBetween(dockA, _p0, u, 0.16, out.position);
    out.linkU = 0;
    out.linkActive = true;
  } else if (k < 0.82) {
    const u = seg(k, 0.20, 0.82);
    const su = smooth(u);
    linkSurfacePoint(island, 3, su, out.position);
    out.position.y += bobFrom;
    out.rotation.z = Math.sin(u * Math.PI * 3) * 0.04 * (1 - u);
    out.linkU = su;
    out.linkActive = true;
  } else {
    const u = seg(k, 0.82, 1.0);
    hopBetween(_p1, dockB, u, 0.18, out.position);
    out.linkU = 1;
    out.linkActive = true;
  }
  if (k >= 0.20 && k <= 0.82) {
    out.hasTether = true;
    out.tetherFrom.copy(_p2);
    out.tetherTo.copy(out.position);
    // Attach cleanly to the aerial winch cradle's overhead brass hook (0.48 above floor, always strictly below Summit pulley)
    out.tetherTo.y += 0.48;
  }
  return out;
}

export function createCounterOverlays(seat: Seat, useClearcoat: boolean) {
  const bubble = new T.Mesh(
    new T.SphereGeometry(seat ? 0.48 : 0.45, 20, 14),
    useClearcoat
      ? new T.MeshPhysicalMaterial({ color: 0x5eead4, roughness: 0.1, clearcoat: 1, transparent: true, opacity: 0.32, depthWrite: false })
      : new T.MeshStandardMaterial({ color: 0x5eead4, roughness: 0.15, transparent: true, opacity: 0.32, depthWrite: false }),
  );
  bubble.scale.set(1, COUNTER_OVERLAY_Y_SCALE[seat], 1);
  bubble.position.y = COUNTER_OVERLAY_Y[seat];

  const shell = new T.Mesh(
    new T.IcosahedronGeometry(seat ? 0.49 : 0.46, 0),
    useClearcoat
      ? new T.MeshPhysicalMaterial({ color: 0xc4f7ff, roughness: 0.18, clearcoat: 1, transparent: true, opacity: 0.68, flatShading: true, depthWrite: false })
      : new T.MeshStandardMaterial({ color: 0xc4f7ff, roughness: 0.22, transparent: true, opacity: 0.68, flatShading: true, depthWrite: false }),
  );
  shell.scale.set(1, COUNTER_OVERLAY_Y_SCALE[seat] - 0.01, 1);
  shell.position.y = COUNTER_OVERLAY_Y[seat];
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
  const { leaf, iodine } = createCounterLeaf(seat, useClearcoat);

  // Luminous photon halo wrapping the shrunken counter along Optics light beams & Biology DNA helix
  const photonOrb = new T.Group();
  photonOrb.position.y = COUNTER_CORE_Y[seat];
  const photonCore = new T.Mesh(
    new T.SphereGeometry(0.145, 14, 10),
    new T.MeshBasicMaterial({
      color: seat === 0 ? 0xfff3a0 : 0xffa69e, transparent: true, opacity: 0.42, depthWrite: false, toneMapped: false,
    }),
  );
  const photonHalo = new T.Mesh(
    new T.TorusGeometry(0.18, 0.016, 8, 28),
    new T.MeshBasicMaterial({ color: seat === 0 ? 0xfef08a : 0xff7b6b, toneMapped: false }),
  );
  photonOrb.add(photonCore, photonHalo);
  photonOrb.visible = false;

  // Translucent iridescent CO2 gas-bubble capsule wrapping the shrunken counter inside Chemistry glass tubes
  const gasCapsule = new T.Group();
  gasCapsule.position.y = COUNTER_CORE_Y[seat];
  const gasBubbleMesh = new T.Mesh(
    new T.SphereGeometry(0.175, 16, 12),
    useClearcoat
      ? new T.MeshPhysicalMaterial({ color: 0xbef7ff, roughness: 0.08, clearcoat: 1, transparent: true, opacity: 0.46, depthWrite: false })
      : new T.MeshStandardMaterial({ color: 0xbef7ff, roughness: 0.14, transparent: true, opacity: 0.48, depthWrite: false }),
  );
  gasCapsule.add(gasBubbleMesh);
  const microGeo = new T.SphereGeometry(0.036, 8, 6);
  const microMat = new T.MeshBasicMaterial({ color: 0xe6fbff, toneMapped: false });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const micro = new T.Mesh(microGeo, microMat);
    micro.position.set(Math.cos(a) * 0.16, (i - 1) * 0.07, Math.sin(a) * 0.16);
    gasCapsule.add(micro);
  }
  gasCapsule.visible = false;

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
  root.add(foot, ring, bubble, shell, leaf, photonOrb, gasCapsule, fire);
  return { root, core, foot, ring, bubble, shell, leaf, iodine, photonOrb, gasCapsule, fire };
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

  const matrix = new T.Matrix4(), a = vec(), b = vec(), point = vec(), offset = vec(), missEnd = vec();
  const trailDummy = new T.Object3D();
  const trailHistory = Array.from({ length: trailCount }, () => vec());
  const activePose = createTransitionPose();
  const trailPose = createTransitionPose();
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
    players.forEach(p => {
      p.bubble.visible = p.shell.visible = p.fire.visible = true;
      p.leaf.visible = p.iodine.visible = p.photonOrb.visible = p.gasCapsule.visible = true;
    });
    try { renderer.compile(scene, camera); } catch { /* restricted drivers */ }
    space.setPrewarm(false);
    celebration.root.visible = false;
    tether.visible = false;
    trail.visible = false;
    landingRing.visible = false;
    players.forEach(p => {
      p.bubble.visible = p.shell.visible = p.fire.visible = false;
      p.leaf.visible = p.iodine.visible = p.photonOrb.visible = p.gasCapsule.visible = false;
    });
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
          landingPulseStart = now + (reduced ? 0 : TRANSITION_DURATION_MS - 180);
          landingPulseSeat = shot.actor;
          landingPulseTier = state.board[shot.actor];
        }
      }
    }

    const dt = Math.min(0.08, (now - lastUpdate) * 0.001);
    lastUpdate = now;
    const t = reduced ? 0 : now * 0.001;
    const progress = reduced ? 1 : clamp((now - animationStart) / TRANSITION_DURATION_MS);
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
    const idleMirrorSetting = OPTICS_MIRROR_AIM_RAD / (Math.PI / 2);
    islands.forEach((deck, i) => {
      const basePos = tierPosition(i);
      deck.position.set(basePos.x, basePos.y + clusterBob(t, clusters[i]), basePos.z);
      const idleVal = island === 'optics' && i === 0 ? idleMirrorSetting
        : island === 'optics' && i === 3 ? OPTICS_L3_ALIGN_VALUE
        : island === 'physics' && i === 1 ? PHYSICS_L1_GATE_ALIGN_VALUE
        : 0.45;
      updateInstrument(deck, i === rigTier ? setting : idleVal, i === rigTier && last?.correct && showResult ? progress : 0, t);
    });

    // Trigger Summit victory fireworks cleanly as the winning counter arrives at L4 (not halfway up L3->L4!)
    const showCelebration = state.winner !== null && (reduced || !transition || progress >= 0.84);
    if (showCelebration) {
      if (celebratedWinner !== state.winner) {
        celebratedWinner = state.winner;
        celebrationStart = now;
        celebration.setWinner(state.winner);
      }
      celebration.root.visible = true;
      celebration.update(t, Math.max(0, (now - celebrationStart) * 0.001), reduced);
    } else if (celebration.root.visible || state.winner === null) {
      if (state.winner === null) celebratedWinner = null;
      celebration.root.visible = false;
    }

    // Active-tier LED frame cleanly wrapping the active obsidian platform base
    marker.position.copy(islands[turnTier].position);
    marker.position.y -= 0.27;
    markerMat.color.setHex(active ? 0xff786c : 0xfde047);
    markerMat.opacity = 0.62 + 0.28 * Math.sin(t * 3.2);

    tether.visible = false;
    trail.visible = false;

    // Show dotted route guide beads only for open-space ballistic launches, bungee slingshot arc,
    // and boosted +2 Fire leaps — keeping light beams, glass tubes, chevron conveyors & lifts razor-clean!
    const nextKind = turnTier < SUMMIT ? linkKind(island, turnTier) : null;
    const selfGuidedLink = nextKind !== null && (
      isApparatusConduit(nextKind) ||
      nextKind === 'leaf_conveyor' ||
      nextKind === 'sun_conveyor' ||
      nextKind === 'slide_conveyor' ||
      nextKind === 'pneumatic_lift' ||
      nextKind === 'winch_cable'
    );
    route.visible = turnTier < SUMMIT && !transition && !showResult && (current.boosted || !selfGuidedLink);
    if (route.visible) {
      const followLink = !current.boosted && isPhysicalLink(island, turnTier);
      route.material.color.setHex(current.boosted ? 0xff8134 : 0x5eead4);
      if (followLink) {
        const bob = clusterBob(t, clusters[turnTier]);
        for (let i = 0; i < route.count; i++) {
          const k = 0.06 + ((i + (t * 1.45) % 1) / route.count) * 0.88;
          linkSurfacePoint(island, turnTier, k, point);
          point.y += bob + 0.12;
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

    let syncedLinkTier = -1;
    let syncedLinkU = 0;
    let syncedLinkActive = false;

    players.forEach(({ root, core, foot, ring, bubble, shell, leaf, iodine, photonOrb, gasCapsule, fire }, index) => {
      const seat = index as Seat;
      const from = before[seat], to = state.board[seat];
      const moved = transition && from !== to;
      const missed = transition && missRange > 0 && last.actor === seat;
      const k = moved ? clamp((progress - 0.04) / 0.92) : 1;
      const arc = Math.sin(k * Math.PI);
      const dockX = COUNTER_DOCK_X[seat];
      a.copy(islands[from].position); a.x += dockX; a.y += COUNTER_DOCK_OFFSET.y; a.z += COUNTER_DOCK_OFFSET.z;
      b.copy(islands[to].position); b.x += dockX; b.y += COUNTER_DOCK_OFFSET.y; b.z += COUNTER_DOCK_OFFSET.z;
      const singleTierClimb = moved && to === from + 1 && from >= 0 && from < SUMMIT;

      // Reset morph & scale defaults every frame so rest state is always crisp and exact
      core.visible = true;
      core.position.y = COUNTER_CORE_Y[seat];
      core.scale.set(1, 1, 1);
      core.rotation.set(0, 0, 0, 'YXZ');
      leaf.visible = false;
      iodine.visible = false;
      photonOrb.visible = false;
      gasCapsule.visible = false;
      let overlayScale = 1;
      let overlayYScale: number = COUNTER_OVERLAY_Y_SCALE[seat];
      let overlayCenterY: number = COUNTER_OVERLAY_Y[seat];

      if (singleTierClimb) {
        const bobFrom = clusterBob(t, clusters[from]);
        const bobTo = clusterBob(t, clusters[to]);
        evaluateCounterTransition(island, from, seat, k, a, b, bobFrom, bobTo, activePose);
        root.position.copy(activePose.position);

        if (activePose.linkActive && isPhysicalLink(island, from)) {
          syncedLinkTier = from;
          syncedLinkU = activePose.linkU;
          syncedLinkActive = true;
        }

        // Apply Biology leaf deformation morph (upright hollow counter tilts smoothly flat into the sculpted leaf plane)
        if (activePose.leafMorph > 0.001) {
          const m = activePose.leafMorph;
          const sm = smooth(m);
          const coreFade = Math.max(0.01, 1 - seg(m, 0.52, 0.84));
          core.position.y = T.MathUtils.lerp(COUNTER_CORE_Y[seat], 0.056, sm);
          core.scale.set(
            T.MathUtils.lerp(1, 0.84, sm) * coreFade,
            T.MathUtils.lerp(1, 1.06, sm) * coreFade,
            T.MathUtils.lerp(1, 0.26, sm) * coreFade,
          );
          _morphQuat.setFromEuler(activePose.rotation);
          _tiltQuat.setFromAxisAngle(RIGHT, sm * (Math.PI / 2));
          core.quaternion.copy(_morphQuat).multiply(_tiltQuat);
          core.visible = m < 0.84;
          leaf.visible = m > 0.10;
          leaf.scale.setScalar(T.MathUtils.lerp(0.28, 1.0, sm));
          leaf.rotation.copy(activePose.rotation);
          iodine.visible = activePose.iodinePulse > 0.05;
          overlayScale = T.MathUtils.lerp(1, 0.44, m);
          overlayYScale = T.MathUtils.lerp(COUNTER_OVERLAY_Y_SCALE[seat], 0.38, m);
          overlayCenterY = T.MathUtils.lerp(COUNTER_OVERLAY_Y[seat], 0.075, m);
        } else {
          core.scale.copy(activePose.coreScale);
          core.rotation.copy(activePose.rotation);
          overlayScale = Math.max(0.28, Math.min(1, activePose.coreScale.x));
          overlayCenterY = T.MathUtils.lerp(COUNTER_CORE_Y[seat], COUNTER_OVERLAY_Y[seat], overlayScale);
        }

        // Apply Optics light-packet / Biology helix luminous halo
        if (activePose.photonGlow > 0.02) {
          photonOrb.visible = true;
          photonOrb.scale.setScalar(0.45 + 0.75 * activePose.photonGlow);
          photonOrb.rotation.set(t * 4.5, t * 6.2, t * 3.1);
        }

        // Apply Chemistry CO2 fizzing gas-bubble capsule
        if (activePose.gasBubble > 0.02) {
          gasCapsule.visible = true;
          gasCapsule.scale.setScalar(0.42 + 0.68 * activePose.gasBubble);
          gasCapsule.rotation.set(t * 2.2, t * 5.0, t * 1.8);
        }

        // Apply Physics bungee / winch tether
        if (activePose.hasTether) {
          offset.subVectors(activePose.tetherFrom, activePose.tetherTo);
          if (offset.lengthSq() > 1e-6) {
            tether.position.lerpVectors(activePose.tetherFrom, activePose.tetherTo, 0.5);
            tether.scale.y = offset.length();
            tether.quaternion.setFromUnitVectors(UP, offset.normalize());
            tether.visible = true;
          }
        }

        // Trace the exact apparatus trajectory (light rays, helix, launch arc) with glowing trail beads!
        if (activePose.showTrail && !reduced) {
          trail.visible = true;
          trailMat.color.setHex(activePose.trailColor);
          const minDim = Math.min(activePose.coreScale.x, activePose.coreScale.y);
          const beadScaleBase = minDim < 0.5 ? 0.58 : 1.0;
          for (let j = 0; j < trailCount; j++) {
            const tk = clamp(k - j * 0.022);
            evaluateCounterTransition(island, from, seat, tk, a, b, bobFrom, bobTo, trailPose);
            trailHistory[j].copy(trailPose.position);
            trailHistory[j].y += COUNTER_CORE_Y[seat];
            const sc = Math.max(0.01, (1 - j / trailCount) * beadScaleBase * (0.45 + 0.65 * Math.sin(k * Math.PI)));
            trailDummy.position.copy(trailHistory[j]);
            trailDummy.scale.setScalar(sc);
            trailDummy.updateMatrix();
            trail.setMatrixAt(j, trailDummy.matrix);
          }
          trail.instanceMatrix.needsUpdate = true;
        }
      } else {
        // Multi-tier Fire leap (+2), Gust blowback (-1), projectile miss, or incorrect wobble
        root.position.lerpVectors(a, b, smooth(k));
        if (moved) {
          const gust = to < from;
          root.position.y += arc * (gust ? 0.85 : 1.68);
          root.position.z += arc * 0.38;
          core.rotation.y = k * Math.PI * 2;
          core.rotation.z = gust ? k * Math.PI * 2 : 0;

          if (!reduced) {
            trail.visible = true;
            trailMat.color.setHex(gust ? 0x7dd3fc : seat === 0 ? 0xfde047 : 0xff7b6b);
            for (let j = 0; j < trailCount; j++) {
              const tk = clamp(k - j * 0.036);
              const tArc = Math.sin(tk * Math.PI);
              trailHistory[j].lerpVectors(a, b, smooth(tk));
              trailHistory[j].y += 0.18 + tArc * (gust ? 0.85 : 1.68);
              trailHistory[j].z += tArc * 0.38;
              const sc = Math.max(0.01, (1 - j / trailCount) * (0.45 + 0.9 * Math.sin(k * Math.PI)));
              trailDummy.position.copy(trailHistory[j]);
              trailDummy.scale.setScalar(sc);
              trailDummy.updateMatrix();
              trail.setMatrixAt(j, trailDummy.matrix);
            }
            trail.instanceMatrix.needsUpdate = true;
          }
        } else if (missed) {
          // Missed Physics ballistic launch loads into rail muzzle, fires short/long according to missRange, then rewinds cleanly!
          const bobFrom = clusterBob(t, clusters[from]);
          apparatusPoint(from, from === 0 ? 1.02 : 0.36, 0.77, 0, point);
          point.y += bobFrom - COUNTER_CORE_Y[seat];
          const targetIdx = Math.min(SUMMIT, from + 1);
          offset.subVectors(islands[targetIdx].position, point);
          if (progress < 0.16) {
            hopBetween(a, point, seg(progress, 0, 0.16), 0.16, root.position);
          } else if (progress < 0.74) {
            const flight = seg(progress, 0.16, 0.74);
            root.position.copy(point).addScaledVector(offset, flight * missRange);
            root.position.y += 1.45 * Math.sin(flight * Math.PI) - flight * flight * 0.55;
            root.position.z += Math.sin(flight * Math.PI) * 0.32;
            core.rotation.y = flight * Math.PI * 2;
          } else {
            const rw = seg(progress, 0.74, 1.0);
            missEnd.copy(point).addScaledVector(offset, missRange);
            missEnd.y -= 0.55;
            hopBetween(missEnd, a, rw, 0.28, root.position);
            core.rotation.y = (1 - rw) * Math.PI * 2;
          }
        } else if (transition && !last.correct && seat === last.actor) {
          root.position.x += Math.sin(progress * Math.PI * 6) * 0.09 * (1 - progress);
        }
      }

      foot.visible = !moved && !missed;
      ring.visible = foot.visible && active === seat;
      const ringScale = 1 + 0.065 * Math.sin(t * 4);
      ring.scale.set(ringScale, ringScale, 1);
      bubble.visible = state.shield[seat] || !!(transition && last.blocked && seat === rival(last.actor) && progress < 0.75);
      bubble.position.y = overlayCenterY;
      bubble.scale.set(overlayScale, overlayYScale * overlayScale, overlayScale);
      shell.visible = state.frozen[seat];
      shell.position.y = overlayCenterY;
      shell.scale.set(overlayScale, overlayYScale * overlayScale, overlayScale);
      fire.visible = state.burning[seat] && !shell.visible;
      fire.position.y = overlayCenterY - COUNTER_OVERLAY_Y[seat];
      fire.scale.setScalar(overlayScale);
      if (fire.visible) {
        fire.children.forEach((flame, i) => {
          const h = 0.26 - 0.045 * Math.abs(i - 3) + 0.05 * Math.cos(8 * t + 4 * i);
          flame.scale.set(0.095, h, 0.085);
          flame.position.y = 0.18 + h;
        });
      }
    });

    // Update all bespoke course links frame-locked to both platform bobbing and counter position!
    // Dim Optics L0's static prism conduit while the player actively turns L0's mirror away from prism alignment.
    const opticsL0AimingAway = island === 'optics' && rigTier === 0 && !showResult &&
      Math.abs(setting * Math.PI / 2 - OPTICS_MIRROR_AIM_RAD) > 0.045;
    links.forEach((link, i) => {
      if (link) {
        const baseY = typeof link.userData.baseY === 'number' ? link.userData.baseY : tierPosition(i).y;
        link.position.y = baseY + clusterBob(t, clusters[i]);
        updateCourseLink(
          link,
          i === syncedLinkTier ? syncedLinkU : 0,
          i === syncedLinkTier && syncedLinkActive,
          t,
          i === 0 && opticsL0AimingAway,
        );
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
