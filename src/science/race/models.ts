import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { SUMMIT, type Island } from '../ascent';

type P = [number, number, number];
type Motion = (value: number, effect: number, time: number) => void;
type SolidFinish = 'matte' | 'satin' | 'metal';
type Finish = SolidFinish | 'glass' | 'lit';

export type MaterialSet = Record<Finish, T.Material> & {
  frosted: T.Material;
  obsidianBase: T.Material;
  summitGold: T.Material;
};

export type LinkKind =
  | 'rail_launch'
  | 'gate_flight'
  | 'bungee_cable'
  | 'winch_cable'
  | 'gas_tube'
  | 'siphon_tube'
  | 'fizz_manifold'
  | 'pneumatic_lift'
  | 'leaf_conveyor'
  | 'sun_conveyor'
  | 'slide_conveyor'
  | 'helix_conduit'
  | 'light_reflection'
  | 'rainbow_beam'
  | 'focused_beam'
  | 'beacon_beam';

// Diagonal 5-tier ascent centered cleanly around the middle tier (tier 2)
// so all 5 levels fit simultaneously on one screen across mobile and desktop.
export const TIER_STEP_X = 2.26;
export const TIER_STEP_Y = 1.30;
export const TIER_STEP_Z = -1.66;

export const PLATFORM_BASE_HALF_W = 1.24;
export const PLATFORM_BASE_HALF_D = 0.94;
export const PLATFORM_TOP_HALF_W = 1.02;
export const PLATFORM_TOP_HALF_D = 0.72;

export const APPARATUS_OFFSET_Z = -0.20;
export const APPARATUS_SCALE = 0.74;

const pi = Math.PI, tau = 2 * pi;
const gold = 0xf4b644, brass = 0xc58834, glint = 0xffe48f, ivory = 0xf4f7fb;
const teal = 0x16808e, ink = 0x162436, aqua = 0x4deeea, red = 0xff5452, pink = 0xf472b6;
const violet = 0xc084fc, green = 0x34d399, lime = 0x6ee7b7, slate = 0x2b3646, copper = 0xf59e0b;
const up = new T.Vector3(0, 1, 0);
const v = (p: P) => new T.Vector3(...p);
const rotation = (axis: P, angle: number) => new T.Quaternion().setFromAxisAngle(v(axis), angle);
const xTurn = (angle: number) => rotation([1, 0, 0], angle);
const zTurn = (angle: number) => rotation([0, 0, 1], angle);
const cube = new T.BoxGeometry();
const gem = new T.IcosahedronGeometry(1);
const orb = new T.SphereGeometry(1, 12, 8);
const cylinders = new Map<number, T.CylinderGeometry>();
const pipeShape = (sides: number) => {
  if (!cylinders.has(sides)) cylinders.set(sides, new T.CylinderGeometry(1, 1, 1, sides));
  return cylinders.get(sides)!;
};

const METAL_TINTS = new Set([gold, brass, glint, copper, slate, 0x334155, 0xff6134]);
const MATTE_TINTS = new Set([
  0x1f2d3d, 0x26313f, 0x35404a, 0x457035, green, lime, 0x4dbb45, 0x9dda35,
  0xc5572f, 0xf59853, 0x532c21, 0xd9cbb3,
]);

function classifySolid(tint: number): SolidFinish {
  if (METAL_TINTS.has(tint)) return 'metal';
  if (MATTE_TINTS.has(tint)) return 'matte';
  return 'satin';
}

export function createMaterialSet(useClearcoat = true): MaterialSet {
  return {
    matte: new T.MeshStandardMaterial({
      vertexColors: true, roughness: 0.78, metalness: 0.08, envMapIntensity: 0.65,
    }),
    satin: new T.MeshStandardMaterial({
      vertexColors: true, roughness: 0.28, metalness: 0.22, envMapIntensity: 1.05,
    }),
    metal: new T.MeshStandardMaterial({
      vertexColors: true, roughness: 0.21, metalness: 0.86, envMapIntensity: 1.45,
    }),
    glass: useClearcoat
      ? new T.MeshPhysicalMaterial({
          vertexColors: true, roughness: 0.11, metalness: 0.05, clearcoat: 1.0, clearcoatRoughness: 0.08,
          transparent: true, opacity: 0.36, depthWrite: false, envMapIntensity: 1.45,
        })
      : new T.MeshStandardMaterial({
          vertexColors: true, roughness: 0.15, metalness: 0.10,
          transparent: true, opacity: 0.40, depthWrite: false, envMapIntensity: 1.2,
        }),
    lit: new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    frosted: useClearcoat
      ? new T.MeshPhysicalMaterial({
          color: 0x62e2e2, emissive: 0x0e6c78, emissiveIntensity: 0.34,
          transparent: true, opacity: 0.73, depthWrite: true,
          roughness: 0.16, metalness: 0.04, clearcoat: 1.0, clearcoatRoughness: 0.08,
          envMapIntensity: 1.4,
        })
      : new T.MeshStandardMaterial({
          color: 0x62e2e2, emissive: 0x0e6c78, emissiveIntensity: 0.34,
          transparent: true, opacity: 0.76, depthWrite: true,
          roughness: 0.20, metalness: 0.08, envMapIntensity: 1.25,
        }),
    obsidianBase: new T.MeshStandardMaterial({
      color: 0x0d1522, roughness: 0.2, metalness: 0.42, envMapIntensity: 1.25,
    }),
    summitGold: new T.MeshStandardMaterial({
      color: 0xfbbf24, metalness: 0.84, roughness: 0.18,
      emissive: 0xfbbf24, emissiveIntensity: 0.48,
    }),
  };
}

// Bespoke apparatus-driven transitions per island across all 4 climbs (0->1 through 3->4).
// Zero generic staircases, ladders, or ramps — every tier links through real scientific mechanics.
const COURSE_LINKS: Record<Island, readonly LinkKind[]> = {
  physics: [
    'rail_launch',      // 0 -> 1: Launch rail (counter fires from spring barrel across open space)
    'gate_flight',      // 1 -> 2: Flight gate (counter shoots through bullseye gate into bungee cradle)
    'bungee_cable',     // 2 -> 3: Bungee line (open-air elastic bungee cableway, zero stepping slats)
    'winch_cable',      // 3 -> 4: Summit winch -> Summit (aerial twin-cable winch hoist, zero ramp)
  ],
  chemistry: [
    'gas_tube',         // 0 -> 1: Gas source -> Lost mass (transparent borosilicate CO2 delivery tube)
    'siphon_tube',      // 1 -> 2: Lost mass -> Faster fizz (arched escaping-gas glass siphon tube)
    'fizz_manifold',    // 2 -> 3: Faster fizz -> Lift work (pressurized glass fizz manifold conduit)
    'pneumatic_lift',   // 3 -> 4: Lift work -> Summit (open-air CO2 pneumatic glass piston elevator)
  ],
  biology: [
    'leaf_conveyor',    // 0 -> 1: Dark start -> Lamp array (leaf-morph pluck onto animated lab conveyor)
    'sun_conveyor',     // 1 -> 2: Lamp array -> Iodine screen (sunlit leaf pluck onto grow-light conveyor)
    'slide_conveyor',   // 2 -> 3: Iodine screen -> Starch meter (glass microscope-slide carrier rail)
    'helix_conduit',    // 3 -> 4: Starch meter -> Summit (floating bioluminescent double-helix DNA spiral)
  ],
  optics: [
    'light_reflection', // 0 -> 1: First mirror -> Prism (direct reflected light beam, no bridge/stairs)
    'rainbow_beam',     // 1 -> 2: Prism -> Lens rack (7-colour prismatic refraction beam fan, no stairs)
    'focused_beam',     // 2 -> 3: Lens rack -> Beacon (converging rays through mid-air real focus)
    'beacon_beam',      // 3 -> 4: Beacon -> Summit (volumetric lighthouse searchlight beam to Summit)
  ],
};

const OPEN_SPACE_KINDS = new Set<LinkKind>(['rail_launch', 'gate_flight']);
const APPARATUS_CONDUIT_KINDS = new Set<LinkKind>([
  'light_reflection', 'rainbow_beam', 'focused_beam', 'beacon_beam',
  'gas_tube', 'siphon_tube', 'fizz_manifold', 'helix_conduit',
]);

export function tierPosition(tier: number): T.Vector3 {
  const u = tier - SUMMIT / 2;
  return new T.Vector3(u * TIER_STEP_X, u * TIER_STEP_Y, u * TIER_STEP_Z);
}

export function apparatusPoint(
  tier: number,
  lx: number,
  ly: number,
  lz: number,
  target = new T.Vector3(),
): T.Vector3 {
  const p = tierPosition(tier);
  return target.set(
    p.x + lx * APPARATUS_SCALE,
    p.y + ly * APPARATUS_SCALE,
    p.z + APPARATUS_OFFSET_Z + lz * APPARATUS_SCALE,
  );
}

export function linkKind(island: Island, fromTier: number): LinkKind {
  return COURSE_LINKS[island][fromTier] ?? 'rail_launch';
}

export function isPhysicalLink(island: Island, fromTier: number): boolean {
  return fromTier >= 0 && fromTier < SUMMIT && !OPEN_SPACE_KINDS.has(linkKind(island, fromTier));
}

export function isApparatusConduit(kind: LinkKind): boolean {
  return APPARATUS_CONDUIT_KINDS.has(kind);
}

export function courseLinks(island: Island): readonly LinkKind[] {
  return COURSE_LINKS[island];
}

// Group linked platforms into shared floating clusters so conduits, conveyors,
// and cables stay rigidly aligned while unlinked projectile platforms hover freely.
export function deckClusterIds(island: Island): number[] {
  const clusters: number[] = [0];
  let id = 0;
  for (let tier = 0; tier < SUMMIT; tier++) {
    if (!isPhysicalLink(island, tier)) id++;
    clusters.push(id);
  }
  return clusters;
}

export function linkEndpoints(fromTier: number): { start: T.Vector3; end: T.Vector3; side: number } {
  const a = tierPosition(fromTier);
  const b = tierPosition(fromTier + 1);
  // Anchored strictly inside the frosted top terrace (±1.02 × ±0.72) on the right-rear flank of tier i
  // and left-rear flank of tier i+1, clear of both front counter bays (±0.39, +0.46) & centered apparatus.
  const start = new T.Vector3(a.x + 0.76, a.y, a.z - 0.32);
  const end = new T.Vector3(b.x - 0.76, b.y, b.z - 0.14);
  return { start, end, side: 1 };
}

// Exact world-space start/end (and optional quadratic Bezier apex) for every bespoke transition.
export function linkAnchors(island: Island, fromTier: number): {
  start: T.Vector3;
  end: T.Vector3;
  control?: T.Vector3;
} {
  const kind = linkKind(island, fromTier);
  if (kind === 'light_reflection') {
    return {
      start: apparatusPoint(0, -0.30, 0.442, 0),
      end: apparatusPoint(1, -0.44, 0.82, 0),
    };
  }
  if (kind === 'rainbow_beam') {
    return {
      start: apparatusPoint(1, -0.06, 0.82, 0),
      end: apparatusPoint(2, 0.0, 0.92, 0),
    };
  }
  if (kind === 'focused_beam') {
    return {
      start: apparatusPoint(2, 0.0, 0.92, 0),
      end: apparatusPoint(3, -0.62, 1.213, 0),
    };
  }
  if (kind === 'beacon_beam') {
    return {
      start: apparatusPoint(3, 0.29, 1.211, 0),
      end: apparatusPoint(4, 0.0, 1.36, 0),
    };
  }
  if (kind === 'gas_tube') {
    // Terminates cleanly at the overhead CO2 collector bell-hood (y = 1.26) above L1's open tilting balance pan
    const start = apparatusPoint(0, -0.61, 1.30, -0.024);
    const end = apparatusPoint(1, -0.745, 1.26, -0.08);
    const control = start.clone().lerp(end, 0.5).add(new T.Vector3(0.06, 0.52, 0.08));
    return { start, end, control };
  }
  if (kind === 'siphon_tube') {
    const start = apparatusPoint(1, -0.745, 1.28, -0.08);
    const end = apparatusPoint(2, -0.24, 1.25, 0);
    const control = start.clone().lerp(end, 0.5).add(new T.Vector3(-0.08, 0.56, 0.05));
    return { start, end, control };
  }
  if (kind === 'fizz_manifold') {
    const start = apparatusPoint(2, -0.24, 1.25, 0);
    const end = apparatusPoint(3, -0.48, 1.30, -0.024);
    const control = start.clone().lerp(end, 0.5).add(new T.Vector3(0.10, 0.52, -0.04));
    return { start, end, control };
  }
  if (kind === 'helix_conduit') {
    const start = apparatusPoint(3, 0.04, 1.32, 0);
    const end = apparatusPoint(4, 0.0, 1.36, 0);
    const control = start.clone().lerp(end, 0.5).add(new T.Vector3(0, 0.34, 0));
    return { start, end, control };
  }
  const { start, end } = linkEndpoints(fromTier);
  return { start, end };
}

// Exterior crest waypoint strictly outside the upper platform's obsidian slab (x = b.x - 1.54 < b.x - 1.24)
// so conveyors, slide rails, pneumatic lifts, and aerial winches rise clear of the upper deck and deliver horizontally on top.
export const EXTERIOR_SPLIT_U = 0.72;
export function exteriorKneePoint(fromTier: number, target = new T.Vector3()): T.Vector3 {
  const b = tierPosition(fromTier + 1);
  return target.set(b.x - 1.54, b.y, b.z - 0.14);
}

// Optics L0 mirror-to-prism horizontal yaw & exact incidence angle (aiming straight into L1 prism).
export const OPTICS_MIRROR_YAW = Math.atan2(
  -TIER_STEP_Z,
  TIER_STEP_X + (-0.44 - -0.30) * APPARATUS_SCALE,
);
export const OPTICS_MIRROR_AIM_RAD = Math.atan2(
  Math.hypot(TIER_STEP_X + (-0.44 - -0.30) * APPARATUS_SCALE, -TIER_STEP_Z),
  TIER_STEP_Y + (0.82 - 0.442) * APPARATUS_SCALE,
) * 0.5;
// Exact normalized setting value (0..1) that centers Optics L3's sliding converging lens at x = -0.62 on focused_beam.
export const OPTICS_L3_ALIGN_VALUE = (-0.62 + 0.91) / 0.54;
// Exact normalized setting value (0..1) that centers Physics L1's sliding Flight Gate ring at x = 0.72 on gate_flight.
export const PHYSICS_L1_GATE_ALIGN_VALUE = 0.114 / 0.244;

export function linkFrame(fromTier: number) {
  const { start, end, side } = linkEndpoints(fromTier);
  const dx = end.x - start.x, rise = end.y - start.y, dz = end.z - start.z;
  const length = Math.hypot(dx, dz);
  const pitch = Math.atan2(rise, length);
  // Gentle camera-facing orientation so counters remain clearly legible while ascending.
  const frontYaw = Math.atan2(dx, -dz) * 0.65;
  return { start, end, side, length, rise, pitch, frontYaw };
}

export function bungeeAnchorPoint(fromTier: number, target = new T.Vector3()): T.Vector3 {
  const { end } = linkEndpoints(fromTier);
  return target.set(end.x, end.y + 1.08, end.z);
}

export function winchPulleyPoint(fromTier: number, target = new T.Vector3()): T.Vector3 {
  const { end } = linkEndpoints(fromTier);
  return target.set(end.x, end.y + 1.06, end.z);
}

function evalQuadBezier(p0: T.Vector3, p1: T.Vector3, p2: T.Vector3, t: number, out: T.Vector3): T.Vector3 {
  const omt = 1 - t;
  return out.set(
    omt * omt * p0.x + 2 * omt * t * p1.x + t * t * p2.x,
    omt * omt * p0.y + 2 * omt * t * p1.y + t * t * p2.y,
    omt * omt * p0.z + 2 * omt * t * p1.z + t * t * p2.z,
  );
}

const _kneeScratch = new T.Vector3();
export function linkSurfacePoint(island: Island, fromTier: number, u: number, target = new T.Vector3()): T.Vector3 {
  const t = T.MathUtils.clamp(u, 0, 1);
  const kind = linkKind(island, fromTier);
  const { start, end, control } = linkAnchors(island, fromTier);
  if (control) {
    return evalQuadBezier(start, control, end, t, target);
  }
  if (kind === 'bungee_cable') {
    target.lerpVectors(start, end, t);
    target.y += 0.44 + 0.56 * Math.sin(t * pi);
    return target;
  }
  if (
    kind === 'leaf_conveyor' ||
    kind === 'sun_conveyor' ||
    kind === 'slide_conveyor' ||
    kind === 'pneumatic_lift' ||
    kind === 'winch_cable'
  ) {
    exteriorKneePoint(fromTier, _kneeScratch);
    if (t <= EXTERIOR_SPLIT_U) {
      const s = t / EXTERIOR_SPLIT_U;
      target.lerpVectors(start, _kneeScratch, s);
      if (kind === 'winch_cable') target.y += 0.146 + 0.06 * s;
      else if (kind === 'leaf_conveyor' || kind === 'sun_conveyor') target.y += 0.068;
      else if (kind === 'slide_conveyor') target.y += 0.092;
      else target.y += 0.084; // pneumatic_lift
    } else {
      const s = (t - EXTERIOR_SPLIT_U) / (1 - EXTERIOR_SPLIT_U);
      target.lerpVectors(_kneeScratch, end, s);
      if (kind === 'winch_cable') target.y += 0.206;
      else if (kind === 'leaf_conveyor' || kind === 'sun_conveyor') target.y += 0.068;
      else if (kind === 'slide_conveyor') target.y += 0.092;
      else target.y += 0.084; // pneumatic_lift
    }
    return target;
  }
  target.lerpVectors(start, end, t);
  return target;
}

// Per-MaterialSet texture cache so textures are shared across all 5 platforms in a scene
// yet safely recreated fresh on every remount after disposeScene() runs.
type PlatformTextureCache = {
  circuits: Map<string, T.CanvasTexture>;
  labels: Map<string, T.CanvasTexture>;
  underGlow: T.CanvasTexture | null;
};
const texCaches = new WeakMap<MaterialSet, PlatformTextureCache>();
function getTexCache(mats: MaterialSet): PlatformTextureCache {
  let cache = texCaches.get(mats);
  if (!cache) {
    cache = { circuits: new Map(), labels: new Map(), underGlow: null };
    texCaches.set(mats, cache);
  }
  return cache;
}

// Procedural etched circuit blueprint texture matching the reference Obsidian Glass deck.
function getPlatformCircuitTexture(mats: MaterialSet, accentHex: string): T.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const cache = getTexCache(mats);
  const existing = cache.circuits.get(accentHex);
  if (existing) return existing;
  const w = 512, h = 384;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, w, h);

  // Outer silver-ice technical frame (crisp blueprint lines around the exposed obsidian apron)
  ctx.strokeStyle = 'rgba(225, 245, 255, 0.62)';
  ctx.lineWidth = 3.2;
  ctx.strokeRect(12, 12, w - 24, h - 24);

  // Secondary neon accent rail
  ctx.strokeStyle = accentHex;
  ctx.globalAlpha = 0.46;
  ctx.lineWidth = 2.0;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  // Corner diagonal blueprint traces + circuit nodes visible along the obsidian border
  ctx.globalAlpha = 0.64;
  ctx.strokeStyle = 'rgba(220, 244, 255, 0.78)';
  ctx.fillStyle = accentHex;
  const trace = (x1: number, y1: number, x2: number, y2: number) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x2, y2, 4.2, 0, tau);
    ctx.fill();
  };
  trace(24, 62, 62, 100);
  trace(w - 24, 62, w - 62, 100);
  trace(24, h - 62, 62, h - 100);
  trace(w - 24, h - 62, w - 62, h - 100);
  // Mid-edge technical ticks
  trace(w / 2 - 48, 12, w / 2 - 22, 34);
  trace(w / 2 + 48, h - 12, w / 2 + 22, h - 34);

  // Subtle corner diamond accents
  const corners: [number, number][] = [
    [36, 36], [w - 36, 36], [36, h - 36], [w - 36, h - 36],
  ];
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.58)';
  ctx.lineWidth = 2.0;
  for (const [cx, cy] of corners) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(pi / 4);
    ctx.strokeRect(-6, -6, 12, 12);
    ctx.restore();
  }

  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  cache.circuits.set(accentHex, tex);
  return tex;
}

function getEtchedLevelTexture(mats: MaterialSet, label: string, isSummit: boolean): T.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const cache = getTexCache(mats);
  const key = `${label}:${isSummit ? 'gold' : 'ice'}`;
  const existing = cache.labels.get(key);
  if (existing) return existing;
  const w = 192, h = 96;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, w, h);
  ctx.font = '800 66px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 7;
  ctx.strokeStyle = isSummit ? 'rgba(68, 38, 4, 0.85)' : 'rgba(6, 26, 40, 0.85)';
  ctx.strokeText(label, 12, h / 2);
  ctx.fillStyle = isSummit ? '#fef08a' : '#f0fdff';
  ctx.fillText(label, 12, h / 2);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  cache.labels.set(key, tex);
  return tex;
}

function getUnderGlowTexture(mats: MaterialSet): T.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const cache = getTexCache(mats);
  if (cache.underGlow) return cache.underGlow;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(77, 238, 234, 0.42)');
  grad.addColorStop(0.5, 'rgba(56, 189, 248, 0.16)');
  grad.addColorStop(1.0, 'rgba(56, 189, 248, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  cache.underGlow = tex;
  return tex;
}

interface Bucket {
  positions: number[];
  normals: number[];
  colours: number[];
  indices: number[];
}

const emptyBucket = (): Bucket => ({ positions: [], normals: [], colours: [], indices: [] });

class Batch {
  private buckets: Record<SolidFinish, Bucket> = {
    matte: emptyBucket(),
    satin: emptyBucket(),
    metal: emptyBucket(),
  };
  private readonly single: boolean;

  constructor(single = false) {
    this.single = single;
  }

  private pick(tint: number, override?: SolidFinish): Bucket {
    if (this.single) return this.buckets.satin;
    return this.buckets[override ?? classifySolid(tint)];
  }

  shape(geometry: T.BufferGeometry, at: P, scale: P, tint: number, q = new T.Quaternion(), surface?: SolidFinish) {
    const bucket = this.pick(tint, surface);
    const transform = new T.Matrix4().compose(v(at), q, v(scale));
    const normalMatrix = new T.Matrix3().getNormalMatrix(transform);
    const pos = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
    const offset = bucket.positions.length / 3;
    const vec = new T.Vector3(), colour = new T.Color(tint);
    for (let i = 0; i < pos.count; i++) {
      vec.fromBufferAttribute(pos, i).applyMatrix4(transform);
      bucket.positions.push(vec.x, vec.y, vec.z);
      vec.fromBufferAttribute(normal, i).applyNormalMatrix(normalMatrix);
      bucket.normals.push(vec.x, vec.y, vec.z);
      bucket.colours.push(colour.r, colour.g, colour.b);
    }
    const idx = geometry.getIndex();
    for (let i = 0; i < (idx?.count ?? pos.count); i++) bucket.indices.push(offset + (idx ? idx.getX(i) : i));
  }
  box(at: P, size: P, tint: number, spin = 0, surface?: SolidFinish) {
    this.shape(cube, at, size, tint, zTurn(spin), surface);
  }
  boxQ(at: P, size: P, tint: number, q: T.Quaternion, surface?: SolidFinish) {
    this.shape(cube, at, size, tint, q, surface);
  }
  ball(at: P, radius: number, tint: number, surface?: SolidFinish) {
    this.shape(orb, at, [radius, radius, radius], tint, undefined, surface);
  }
  rock(at: P, size: P, tint: number, spin = 0, surface: SolidFinish = 'matte') {
    this.shape(gem, at, size, tint, zTurn(spin), surface);
  }
  disk(at: P, radius: number, height: number, tint: number, depth = radius, sides = 20, surface?: SolidFinish) {
    this.shape(pipeShape(sides), at, [radius, height, depth], tint, undefined, surface);
  }
  rod(a: P, b: P, radius: number, tint: number, end = radius, sides = 10, surface?: SolidFinish) {
    const dir = v(b).sub(v(a));
    const len = dir.length();
    if (len < 1e-5) return;
    const geometry = end === radius ? pipeShape(sides) : new T.CylinderGeometry(end / radius, 1, 1, sides);
    this.shape(geometry, v(a).lerp(v(b), .5).toArray(), [radius, len, radius], tint,
      new T.Quaternion().setFromUnitVectors(up, dir.normalize()), surface);
  }
  curve(points: P[], radius: number, tint: number, segments = 18, surface?: SolidFinish) {
    this.shape(new T.TubeGeometry(new T.CatmullRomCurve3(points.map(v)), segments, radius, 6),
      [0, 0, 0], [1, 1, 1], tint, undefined, surface);
  }
  hoop(at: P, radius: number, tube: number, tint: number, horizontal = false, surface?: SolidFinish) {
    this.shape(new T.TorusGeometry(radius, tube, 6, 24), at, [1, 1, 1], tint,
      rotation([1, 0, 0], horizontal ? pi / 2 : 0), surface);
  }
  mount(parent: T.Group, finish: 'solid' | 'glass' | 'lit' = 'solid', materials?: MaterialSet) {
    const mats = materials ?? createMaterialSet();
    if (finish === 'glass' || finish === 'lit') {
      const bucket = this.buckets.satin;
      if (!bucket.indices.length) return;
      const geometry = new T.BufferGeometry();
      geometry.setIndex(bucket.indices);
      geometry.setAttribute('position', new T.Float32BufferAttribute(bucket.positions, 3));
      geometry.setAttribute('normal', new T.Float32BufferAttribute(bucket.normals, 3));
      geometry.setAttribute('color', new T.Float32BufferAttribute(bucket.colours, 3));
      parent.add(new T.Mesh(geometry, mats[finish]));
      return;
    }
    for (const key of ['matte', 'satin', 'metal'] as const) {
      const bucket = this.buckets[key];
      if (!bucket.indices.length) continue;
      const geometry = new T.BufferGeometry();
      geometry.setIndex(bucket.indices);
      geometry.setAttribute('position', new T.Float32BufferAttribute(bucket.positions, 3));
      geometry.setAttribute('normal', new T.Float32BufferAttribute(bucket.normals, 3));
      geometry.setAttribute('color', new T.Float32BufferAttribute(bucket.colours, 3));
      parent.add(new T.Mesh(geometry, mats[key]));
    }
  }
}

let activeMaterials: MaterialSet | undefined;

function part(parent: T.Group, at: P, draw: (batch: Batch) => void, finish: 'solid' | 'lit' | 'glass' = 'solid') {
  const pivot = new T.Group();
  pivot.position.set(...at);
  const b = new Batch(finish !== 'solid');
  draw(b);
  b.mount(pivot, finish, activeMaterials);
  parent.add(pivot);
  return pivot;
}

const ISLAND_ACCENT: Record<Island, { hex: string; led: number }> = {
  physics: { hex: '#4DEEEA', led: 0x4deeea },
  chemistry: { hex: '#D8B4FE', led: 0xc084fc },
  biology: { hex: '#34D399', led: 0x34d399 },
  optics: { hex: '#38BDF8', led: 0x38bdf8 },
};

// Sleek Obsidian Glass + Frosted Cyan Acrylic platform matching the main Neo-Lounge aesthetic.
function buildObsidianPlatform(
  terrace: T.Group,
  b: Batch,
  lit: Batch,
  island: Island,
  tier: number,
  mats: MaterialSet,
) {
  const isSummit = tier === SUMMIT;
  const accent = ISLAND_ACCENT[island];
  const ledColor = isSummit ? 0xfbbf24 : accent.led;
  const bw = PLATFORM_BASE_HALF_W * 2;
  const bd = PLATFORM_BASE_HALF_D * 2;
  const tw = PLATFORM_TOP_HALF_W * 2;
  const td = PLATFORM_TOP_HALF_D * 2;

  // 1. Dark smoked-obsidian beveled slab base (y in [-0.34, -0.20])
  const baseGeo = new RoundedBoxGeometry(bw, 0.14, bd, 2, 0.036);
  const baseMesh = new T.Mesh(baseGeo, mats.obsidianBase);
  baseMesh.position.set(0, -0.27, 0);
  terrace.add(baseMesh);

  // Subtle recessed dark-graphite underside core
  b.box([0, -0.355, 0], [bw - 0.24, 0.035, bd - 0.22], 0x0b111c, 0, 'satin');

  // 2. Brushed satin-graphite outer chamfered trim rails & rounded metallic corner caps
  const rx = PLATFORM_BASE_HALF_W;
  const rz = PLATFORM_BASE_HALF_D;
  b.box([0, -0.205, -rz], [bw + 0.04, 0.036, 0.048], slate, 0, 'metal');
  b.box([0, -0.205, rz], [bw + 0.04, 0.036, 0.048], slate, 0, 'metal');
  b.box([-rx, -0.205, 0], [0.048, 0.036, bd + 0.04], slate, 0, 'metal');
  b.box([rx, -0.205, 0], [0.048, 0.036, bd + 0.04], slate, 0, 'metal');
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.disk([sx * rx, -0.26, sz * rz], 0.052, 0.135, 0x334155, 0.052, 12, 'metal');
    }
  }

  // 3. Glowing neon LED edge strips wrapping all 4 edges of the obsidian slab
  lit.box([0, -0.27, -rz - 0.006], [bw - 0.16, 0.030, 0.022], ledColor);
  lit.box([0, -0.27, rz + 0.006], [bw - 0.16, 0.030, 0.022], ledColor);
  lit.box([-rx - 0.006, -0.27, 0], [0.022, 0.030, bd - 0.16], ledColor);
  lit.box([rx + 0.006, -0.27, 0], [0.022, 0.030, bd - 0.16], ledColor);

  // 4. Etched silver-cyan circuit blueprint overlay on the obsidian apron
  const circuitTex = getPlatformCircuitTexture(mats, isSummit ? '#FBBF24' : accent.hex);
  if (circuitTex) {
    const circuitMesh = new T.Mesh(
      new T.PlaneGeometry(bw - 0.08, bd - 0.08),
      new T.MeshBasicMaterial({
        map: circuitTex,
        transparent: true,
        depthWrite: false,
      }),
    );
    circuitMesh.rotation.x = -pi / 2;
    circuitMesh.position.set(0, -0.197, 0);
    terrace.add(circuitMesh);
  }

  // 5. Soft hover-glow pool beneath the floating platform
  const glowTex = getUnderGlowTexture(mats);
  if (glowTex) {
    const underGlow = new T.Mesh(
      new T.PlaneGeometry(bw + 0.9, bd + 0.9),
      new T.MeshBasicMaterial({
        map: glowTex,
        color: ledColor,
        transparent: true,
        opacity: isSummit ? 0.44 : 0.30,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    );
    underGlow.rotation.x = -pi / 2;
    underGlow.position.set(0, -0.375, 0);
    terrace.add(underGlow);
  }

  // 6. Signature Chunky Frosted Translucent Cyan-Acrylic Terrace Block (top flush at y = 0.00)
  const frostedGeo = new RoundedBoxGeometry(tw, 0.20, td, 3, 0.038);
  const frostedMesh = new T.Mesh(frostedGeo, mats.frosted);
  frostedMesh.position.set(0, -0.10, 0);
  terrace.add(frostedMesh);

  // Top specular frosted glass bevel OR Gold Summit Trim Frame on Tier 4
  if (isSummit) {
    const trimGroup = new T.Group();
    trimGroup.position.set(0, -0.008, 0);
    const barF = new T.Mesh(new T.BoxGeometry(tw - 0.03, 0.028, 0.034), mats.summitGold);
    barF.position.set(0, 0, PLATFORM_TOP_HALF_D - 0.015);
    const barB = new T.Mesh(new T.BoxGeometry(tw - 0.03, 0.028, 0.034), mats.summitGold);
    barB.position.set(0, 0, -PLATFORM_TOP_HALF_D + 0.015);
    const barL = new T.Mesh(new T.BoxGeometry(0.034, 0.028, td - 0.04), mats.summitGold);
    barL.position.set(-PLATFORM_TOP_HALF_W + 0.015, 0, 0);
    const barR = new T.Mesh(new T.BoxGeometry(0.034, 0.028, td - 0.04), mats.summitGold);
    barR.position.set(PLATFORM_TOP_HALF_W - 0.015, 0, 0);
    trimGroup.add(barF, barB, barL, barR);
    terrace.add(trimGroup);
  } else {
    lit.box([0, -0.007, PLATFORM_TOP_HALF_D - 0.012], [tw - 0.08, 0.014, 0.016], 0xc4faf8);
    lit.box([-PLATFORM_TOP_HALF_W + 0.012, -0.007, 0], [0.014, 0.012, td - 0.10], 0x9ef5f3);
  }

  // 7. Flat etched corner level label (L0..L4) lying crisp & legible on the frosted glass front-left corner
  const labelTex = getEtchedLevelTexture(mats, `L${tier}`, isSummit);
  if (labelTex) {
    const labelMesh = new T.Mesh(
      new T.PlaneGeometry(0.38, 0.19),
      new T.MeshBasicMaterial({
        map: labelTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );
    labelMesh.rotation.x = -pi / 2;
    labelMesh.position.set(-0.82, 0.008, 0.54);
    terrace.add(labelMesh);
  }

  // 8. Glowing recessed counter landing bays (Gold left, Coral-Red right)
  for (const [x, glowCol, rimCol] of [[-0.39, 0xfbbf24, gold], [0.39, 0xff6b6b, 0xfb7185]] as const) {
    const z = 0.46;
    // Sleek bevel bay outline echoing the luminous deck trays in the reference image
    b.box([x, 0.003, z], [0.44, 0.006, 0.39], ink, 0, 'satin');
    lit.box([x, 0.006, z - 0.20], [0.45, 0.007, 0.014], glowCol);
    lit.box([x, 0.006, z + 0.20], [0.45, 0.007, 0.014], glowCol);
    lit.box([x - 0.225, 0.006, z], [0.014, 0.007, 0.41], glowCol);
    lit.box([x + 0.225, 0.006, z], [0.014, 0.007, 0.41], glowCol);
    b.hoop([x, 0.006, z], 0.135, 0.006, rimCol, true, 'metal');
  }

  // 9. Luminous magnetic launch/catch threshold pads for open-space projectile transitions
  const projPad = (px: number, pz: number, glowCol: number) => {
    b.box([px, 0.014, pz], [0.22, 0.026, 0.36], slate, 0, 'metal');
    b.box([px, 0.028, pz], [0.16, 0.008, 0.30], glint, 0, 'metal');
    lit.box([px, 0.033, pz], [0.05, 0.008, 0.26], glowCol);
  };
  if (tier < SUMMIT && !isPhysicalLink(island, tier)) projPad(0.76, -0.32, 0xfbbf24);
  if (tier > 0 && !isPhysicalLink(island, tier - 1)) projPad(-0.76, -0.14, aqua);
}

type Rig = { root: T.Group; b: Batch; lit: Batch; glass: Batch };

function stand(b: Batch, x: number, z: number, height: number) {
  b.disk([x, .042, z], .19, .084, slate, .19, 20, 'metal');
  b.disk([x, .095, z], .15, .035, glint, .15, 20, 'metal');
  b.disk([x, height / 2, z], .052, height, gold, .052, 10, 'metal');
  b.ball([x, height, z], .079, glint, 'metal');
}

function spring(b: Batch, length: number, radius: number) {
  b.curve(Array.from({ length: 65 }, (_, i): P =>
    [i * length / 64, radius * Math.cos(i * pi / 4), radius * Math.sin(i * pi / 4)]),
  .029, 0xff6134, 88, 'metal');
}

// 4 curated Physics stages: 0 Launch rail, 1 Flight gate, 2 Bungee line, 3 Summit winch
function physics({ root, b, lit }: Rig, tier: number): Motion {
  if (tier < 2) {
    const x = tier === 1 ? -.46 : 0, scale = tier === 1 ? .74 : 1;
    const side = (x0: number) => x + x0 * scale;
    b.box([x, .065, 0], [1.58 * scale, .13, .65], slate, 0, 'metal');
    b.box([x, .145, 0], [1.5 * scale, .065, .62], glint, 0, 'metal');
    b.box([x, .28, 0], [1.38 * scale, .24, .56], teal, 0, 'satin');
    lit.box([x, .18, .31], [1.32 * scale, .022, .016], aqua);
    for (const z of [-.21, .21]) {
      b.rod([side(-.58), .26, z], [x, .76, z], .06, gold);
      b.rod([side(.58), .26, z], [x, .76, z], .06, gold);
    }
    const barrel = part(root, [x, .77, 0], s => {
      for (const z of [-.14, .14]) s.rod([-.83, 0, z], [.85, 0, z], .04, glint);
      s.rod([-.86, 0, 0], [-.75, 0, 0], .204, gold);
      s.rod([-.76, 0, 0], [.72, 0, 0], .056, ink);
      s.rod([.69, 0, 0], [.92, 0, 0], .22, teal, .276, 16);
      s.rod([.91, 0, 0], [.99, 0, 0], .29, glint, .29, 16);
      s.rod([.99, 0, 0], [1, 0, 0], .213, ink);
    });
    barrel.scale.setScalar(scale);
    const coil = part(barrel, [-.75, 0, 0], s => {
      spring(s, 1.22, .155);
      s.rod([1.23, 0, 0], [1.32, 0, 0], .2, gold);
    });
    b.rod([x, .37, .265], [x, .37, .335], .337 * scale, glint, .337 * scale, 24);
    b.rod([x, .37, .336], [x, .37, .354], .296 * scale, ivory, .296 * scale, 24);
    for (let i = -4; i <= 4; i++) {
      const a = i * .34;
      b.box([side(.241 * Math.sin(a)), .37 + .241 * scale * Math.cos(a), .36], [.016, .055 * scale, .016], ink, -a);
    }
    const needle = part(root, [x, .37, .372], s => {
      s.rod([0, 0, 0], [0, .218 * scale, 0], .032, red, .005);
      s.ball([0, 0, 0], .04, brass);
    });
    // Open luminous flight-gate hoop oriented obliquely along the launch-to-L2 ballistic trajectory!
    const gate = tier === 1 ? part(root, [0, 0, 0], s => {
      stand(s, .72, -.04, .66);
      const gateQ = rotation([0, 1, 0], 0.56);
      s.shape(new T.TorusGeometry(.36, .042, 10, 28), [.72, 1.0, .04], [1, 1, 1], gold, gateQ, 'metal');
      s.shape(new T.TorusGeometry(.30, .030, 8, 28), [.72, 1.0, .04], [1, 1, 1], red, gateQ, 'satin');
      s.shape(new T.TorusGeometry(.24, .022, 8, 28), [.72, 1.0, .04], [1, 1, 1], ivory, gateQ, 'satin');
    }) : null;
    if (gate) {
      part(gate, [.72, 1.0, .04], s => {
        s.shape(new T.TorusGeometry(.195, .016, 8, 24), [0, 0, 0], [1, 1, 1], aqua, rotation([0, 1, 0], 0.56));
      }, 'lit');
    }
    if (!gate) {
      b.rod([side(.49), .28, .28], [side(.49), .28, .355], .099, gold);
      lit.ball([side(.49), .28, .36], .078, red);
    }
    return (value, effect) => {
      const kick = Math.sin(effect * pi);
      needle.rotation.z = 1.28 - value * 2.56;
      if (gate) {
        const lock = Math.min(1, effect * 3.5);
        gate.position.x = T.MathUtils.lerp(value * .244 - .114, 0, lock);
      }
      barrel.rotation.z = (gate ? .23 : 0) + kick * .18;
      coil.scale.x = .93 - value * .46 * (1 - kick);
    };
  }
  if (tier === 2) {
    // Bungee elastic test rig
    for (const x of [-.76, .76]) stand(b, x, 0, 1.2);
    const net = part(root, [0, 1.16, 0], s => {
      for (const z of [-.12, .12]) s.curve([[-.76, 0, 0], [-.32, -.54, z], [0, -.63, z], [.32, -.54, z], [.76, 0, 0]], .032, glint);
      s.shape(orb, [0, -.62, 0], [.32, .105, .245], teal);
    });
    const ball = part(root, [0, .76, 0], s => s.ball([0, 0, 0], .18, red));
    lit.hoop([0, .06, 0], .36, .016, aqua, true);
    return (value, effect) => {
      net.scale.y = .55 + value * .71 - Math.sin(pi * effect) * .35;
      ball.position.y = 1.29 - .62 * net.scale.y + Math.sin(pi * effect) * .35;
    };
  }
  // Tier 3: Summit winch drum (crank mounted on open left flank so right winch boarding stays 100% clear)
  for (const x of [-.51, .51]) {
    stand(b, x, 0, .86);
    b.rod([x, .83, -.29], [x, .83, .29], .16, teal);
  }
  lit.box([0, .08, .28], [.86, .02, .02], aqua);
  const winch = part(root, [0, .86, 0], s => {
    s.rod([-.62, 0, 0], [.62, 0, 0], .24, teal, .24, 20);
    for (const x of [-.46, .46]) s.rod([x - .055, 0, 0], [x + .055, 0, 0], .36, glint, .36, 20);
    for (let i = -4; i <= 4; i++) s.rod([i * .085, 0, 0], [i * .085 + .062, 0, 0], .268, ivory, .268, 18);
    s.rod([-.62, 0, 0], [-.82, 0, 0], .063, gold);
    s.rod([-.82, 0, 0], [-.82, .39, 0], .056, gold);
    s.rod([-.82, .39, 0], [-1.06, .39, 0], .088, red);
  });
  return (value, effect) => { winch.rotation.x = .6 + (value + effect) * tau; };
}

function vessel({ b, glass }: Rig, x: number, z: number, h: number, r: number, colour?: number) {
  b.disk([x, .055, z], r + .081, .11, slate, r + .081, 20, 'metal');
  b.disk([x, .12, z], r + .053, .047, glint, r + .053, 20, 'metal');
  glass.disk([x, .08 + h / 2, z], r, h - .16, 0xc1edff);
  b.hoop([x, h, z], r, .027, ivory, true);
  b.rod([x - r * .81, .23, z + r * .59], [x - r * .81, h - .085, z + r * .59], .012, 0xe3fcff);
  if (colour) {
    b.disk([x, .141 + h * .249, z], r * .911, h * .496, colour);
    b.hoop([x, .14 + h * .495, z], r * .913, .014, ivory, true);
  }
}

// 4 curated Chemistry stages: 0 Gas source, 1 Lost mass, 2 Faster fizz, 3 Lift work
function chemistry(rig: Rig, tier: number): Motion {
  const { root, b, glass, lit } = rig;
  if (tier === 1) {
    // Lost mass open balance + overhead glass CO2 collector hood cleanly above full pan travel
    b.disk([0, .07, 0], .367, .14, slate, .367, 20, 'metal');
    b.disk([0, .149, 0], .31, .06, glint, .31, 20, 'metal');
    b.rod([0, .15, 0], [0, 1.32, 0], .105, gold, .054);
    b.rod([0, 1.09, 0], [0, 1.09, .11], .161, glint);
    // Overhead brass arm & transparent glass fume-collector bell above left pan (y = 1.15..1.30 > max pan height 1.05)
    b.rod([0, 1.31, 0], [-.745, 1.31, -.08], .028, gold, .024, 8, 'metal');
    b.ball([0, 1.31, 0], .056, glint, 'metal');
    glass.rod([-.745, 1.15, -.08], [-.745, 1.29, -.08], .23, 0xbef7ff, .095, 18);
    b.hoop([-.745, 1.15, -.08], .23, .016, glint, true, 'metal');
    b.disk([-.745, 1.28, -.08], .105, .055, gold, .105, 14, 'metal');
    glass.rod([-.745, .86, -.08], [-.745, 1.16, -.08], .085, 0xc4faf8, .16, 12);
    lit.ball([-.745, 1.20, -.08], .032, 0xffdae8);
    const lever = part(root, [0, 1.09, -.08], s => {
      s.box([0, 0, 0], [1.56, .101, .12], teal);
      for (const sign of [-1, 1]) s.ball([sign * .745, 0, 0], .092, glint);
    });
    const pans = [-1, 1].map(sign => part(root, [sign * .745, 1.09, 0], s => {
      for (const side of [-1, 1]) s.rod([0, 0, 0], [side * .253, -.57, 0], .017, glint);
      s.rod([0, -.645, 0], [0, -.56, 0], .187, gold, .314, 20);
      if (sign === 1) {
        s.rod([0, -.55, 0], [0, -.35, 0], .175, ink, .112);
        s.hoop([0, -.32, 0], .065, .022, glint);
      } else {
        s.disk([0, -.444, 0], .15, .22, pink);
        s.disk([0, -.31, 0], .17, .057, ivory);
      }
    }));
    return (value, effect) => {
      const a = (value - .5) * .65 * (1 - effect);
      lever.rotation.z = a;
      pans.forEach((pan, i) => pan.position.set((2 * i - 1) * .745 * Math.cos(a), 1.09 + (2 * i - 1) * .745 * Math.sin(a), -.08));
    };
  }
  if (tier === 2) {
    // Faster fizz conical flask & particle surface area tray
    b.disk([-.24, .061, 0], .543, .122, gold);
    glass.rod([-.24, .126, 0], [-.24, .99, 0], .529, 0xaaf9ff, .161, 24);
    glass.disk([-.24, 1.112, 0], .161, .255, 0xc4eaff);
    b.hoop([-.24, 1.245, 0], .171, .034, ivory, true);
    b.rod([-.24, .143, 0], [-.24, .526, 0], .46, violet, .304, 24);
    for (const sign of [-1, 1]) b.rod([-.24 + sign * .458, .216, .246], [-.24 + sign * .12, .98, .09], .014, ivory);
    b.disk([.66, .097, .07], .326, .178, teal);
    b.disk([.66, .201, .07], .343, .052, glint);
    const chips = [1, 4, 10].map(n => part(root, [.66, .25, .07], s => {
      for (let i = 0; i < n; i++) {
        const angle = i * 2.4, radius = Math.sqrt(i / n) * .23, r = .219 / Math.cbrt(n);
        s.rock([Math.cos(angle) * radius, r * .65 + .046 * (i % 3), Math.sin(angle) * radius], [r, r, r], ivory, angle, 'satin');
      }
    }));
    return (value, effect) => chips.forEach((g, i) => {
      g.visible = Math.round(value * 2) === i;
      g.position.y = .25 + Math.sin(effect * pi) * .196;
    });
  }
  const x = tier === 0 ? -.61 : -.48;
  vessel(rig, x, -.024, 1.26, .224, pink);
  b.disk([x, 1.265, -.024], .253, .106, gold);
  stand(b, x - .345, -.033, 1.26);
  b.box([x - .18, 1.115, -.03], [.43, .065, .1], glint);
  const fizz = part(root, [x, .398, -.024], s => {
    for (let i = 0; i < 10; i++) s.ball([.094 * Math.cos(i * 1.88), i * .055, .122 + .078 * Math.sin(i * 1.9)], .023 + (i % 3) * .011, 0xffdae8);
  }, 'lit');
  let animate: Motion;
  if (tier === 0) {
    // Gas source reagent bottle rack
    b.rod([x, 1.32, -.024], [x, 1.54, -.024], .054, gold, .216, 16);
    b.disk([x, 1.543, -.024], .187, .008, brass);
    b.box([.324, .09, .044], [1.23, .18, .566], slate, 0, 'metal');
    b.box([.324, .192, .044], [1.26, .036, .594], glint);
    for (const [i, colour] of [ivory, 0xffefe2, 0xffe4c8].entries()) {
      const centre = -.075 + i * .398;
      glass.disk([centre, .48, .04], .166, .5, 0xd9fbff);
      b.disk([centre, .406, .04], .145, .341, colour);
      b.disk([centre, .715, .04], .17, .104, gold);
      b.disk([centre, .771, .04], .131, .019, glint);
      b.box([centre, .417, .188], [.142, .155, .028], [aqua, pink, violet][i]);
    }
    const selection = part(root, [0, .861, .04], s => s.hoop([0, 0, 0], .207, .027, aqua, true), 'lit');
    animate = (value, effect, time) => {
      selection.position.x = -.075 + Math.round(2 * value) * .398;
      selection.position.y = .864 + .038 * Math.sin(time * 3) + effect * .12;
    };
  } else {
    // Tier 3: Lift work pneumatic piston cylinder
    vessel(rig, .408, 0, 1.04, .311);
    b.curve([[x, 1.32, -.024], [x + .039, 1.414, -.024], [.13, 1.376, -.17], [.108, .247, -.205], [.41, .209, -.147]], .049, 0x9addf0);
    const piston = part(root, [.408, .25, 0], s => {
      s.disk([0, 0, 0], .293, .117, brass);
      s.disk([0, .053, 0], .311, .04, glint);
      s.disk([0, .323, 0], .079, .579, ivory);
      s.disk([0, .63, 0], .387, .089, teal);
      s.disk([0, .676, 0], .377, .031, glint);
      s.box([0, .817, 0], [.39, .25, .35], red);
    });
    animate = (value, effect) => { piston.position.y = .344 + .392 * value + .148 * effect; };
  }
  return (value, effect, time) => {
    fizz.position.y = .278 + ((time * .328 + effect * .27) % .455);
    animate(value, effect, time);
  };
}

function plant(b: Batch, x: number, z: number, k: number) {
  b.rod([x, .025, z], [x, k * .364, z], .22 * k, slate, .316 * k, 14, 'metal');
  b.disk([x, k * .353, z], .341 * k, .097 * k, gold, .341 * k, 14, 'metal');
  b.disk([x, k * .403, z], .283 * k, .022, 0x243b32);
  b.rod([x, .4 * k, z], [x, 1.08 * k, z], .029 * k, green);
  for (let i = 0; i < 5; i++) {
    const sign = i % 2 ? -1 : 1, a = sign * (1.14 - i * .15);
    const y = k * (.585 + .113 * i), length = k * (.499 - i * .041);
    const tip: P = [x + Math.sin(a) * length, y + Math.cos(a) * length, z];
    const mid = v([x, y, z]).lerp(v(tip), .5).toArray();
    b.shape(orb, mid, [.136 * k, length * .59, .063 * k], i % 2 ? green : lime, zTurn(-a), 'satin');
    b.rod([x, y, z + .064 * k], [tip[0], tip[1], z + .048 * k], .015 * k, lime, .004, 5);
  }
}

// 4 curated Biology stages: 0 Dark start, 1 Lamp array, 2 Iodine screen, 3 Starch meter
function biology(rig: Rig, tier: number): Motion {
  const { root, b } = rig;
  if (tier === 0 || tier === 1) {
    const offset = tier === 1 ? -.10 : 0;
    const pot = part(root, [offset, 0, 0], s => plant(s, 0, 0, tier === 0 ? 1.0 : .86));
    // Mount lamp stand on the LEFT (-X) side of the plant so the plucked leaf has an unobstructed right-hand path onto the conveyor!
    const standX = tier === 1 ? -.76 : -.74;
    stand(b, standX, -.123, 1.505);
    b.rod([standX, 1.505, -.123], [offset, 1.505, -.123], .047, gold);
    b.rod([offset, 1.5, -.123], [offset, 1.39, 0], .063, brass);
    b.rod([offset, 1.31, 0], [offset, 1.467, 0], .391, tier ? teal : slate, .148);
    b.disk([offset, 1.304, 0], .398, .049, gold);
    const beam = part(root, [offset, 1.29, 0], s => {
      s.rod([0, -1.23, 0], [0, 0, 0], .605, tier ? 0xffe066 : 0x38bdf8, .332, 16);
    }, 'glass');
    const lamp = part(root, [offset, 1.267, 0], s => s.disk([0, 0, 0], .288, .034, 0xffef98), 'lit');
    return (value, effect, time) => {
      beam.scale.y = .56 + value * .44;
      lamp.visible = tier === 1 || effect > .5;
      lamp.scale.x = lamp.scale.z = .65 + value * .4;
      pot.rotation.z = .022 * Math.sin(time * 2);
    };
  }
  if (tier === 2) {
    // Iodine screen leaf spotting plate & pipette
    b.disk([0, .098, 0], .766, .196, ivory, .463);
    b.disk([0, .202, 0], .717, .037, gold, .42);
    for (const x of [-.423, 0, .423]) b.shape(orb, [x, .267, 0], [.163, .063, .36], lime, undefined, 'satin');
    const pipette = part(root, [0, .592, 0], s => {
      s.rod([0, 0, 0], [0, .46, 0], .026, 0x86dfeb, .103);
      s.disk([0, .49, 0], .14, .091, gold);
      s.disk([0, .65, 0], .11, .242, ink);
      s.ball([0, .759, 0], .11, ink);
    });
    const drop = part(root, [0, .54, 0], s => s.ball([0, 0, 0], .069, 0x8b5cf6));
    return (value, effect, time) => {
      drop.position.x = pipette.position.x = (value - .5) * .846;
      pipette.position.y = .61 + .031 * Math.sin(time * 2);
      drop.position.y = .52 - effect * .22;
      drop.scale.set(1 + effect, 1 - effect * .73, 1 + effect * 2);
    };
  }
  // Tier 3: Optical research microscope (Starch meter)
  b.disk([0, .079, 0], .634, .158, slate, .371, 20, 'metal');
  b.disk([0, .153, 0], .609, .034, gold, .347, 20, 'metal');
  b.curve([[.28, .15, 0], [.477, .67, 0], [.31, 1.082, 0], [0, 1.135, 0]], .113, ivory);
  b.rod([.409, .722, 0], [.409, .722, .164], .176, brass);
  b.rod([.409, .722, .164], [.409, .722, .198], .143, glint);
  b.box([-.157, .344, 0], [.863, .101, .535], teal);
  b.box([-.157, .409, 0], [.816, .038, .485], aqua);
  b.shape(orb, [-.227, .446, 0], [.223, .026, .114], green);
  const focus = part(root, [-.111, 1, 0], s => {
    s.disk([0, .029, 0], .167, .486, ivory);
    s.disk([0, .359, 0], .112, .248, ink);
    s.disk([0, .482, 0], .159, .064, gold);
    s.disk([0, -.224, 0], .196, .083, ink);
    s.disk([0, -.32, 0], .097, .134, gold);
    s.disk([0, -.389, 0], .069, .022, aqua);
  });
  focus.rotation.z = -.425;
  return (value, effect) => { focus.position.y = 1.103 - .195 * value + .059 * effect; };
}

function flag(b: Batch, x: number, y: number, z: number, colour: number) {
  b.rod([x, y, z], [x, y + .52, z], .021, gold);
  b.ball([x, y + .52, z], .046, glint);
  b.rock([x + .18, y + .39, z], [.24, .12, .033], colour, 0, 'satin');
}

// 4 curated Optics stages: 0 First mirror, 1 Prism, 2 Lens rack, 3 Beacon
function optics({ b, root, lit, glass }: Rig, tier: number): Motion {
  if (tier === 0) {
    const x = -.30, y = .442;
    stand(b, x, 0, y);
    stand(b, -.84, -.053, 1.32);
    // Horizontal arm mounts into the side of the light beam generator so the top intake stays wide open
    b.rod([-.84, 1.32, -.053], [x - .155, 1.32, 0], .048, gold);
    b.disk([x, 1.313, 0], .171, .286, ivory);
    b.disk([x, 1.181, 0], .183, .083, brass);
    // Open beveled intake funnel & glowing portal ring on top of the light beam generator
    b.hoop([x, 1.462, 0], .178, .026, glint, true, 'metal');
    b.disk([x, 1.454, 0], .156, .016, ink, .156, 20, 'satin');
    lit.hoop([x, 1.468, 0], .140, .014, 0xffee83, true);
    lit.disk([x, 1.12, 0], .15, .047, 0xffee83);
    lit.rod([x, y, 0], [x, 1.12, 0], .028, 0xffed6e);
    // Align mirror & interactive reflected ray in the vertical plane aimed directly at L1's glass prism
    const aimFrame = new T.Group();
    aimFrame.position.set(x, y, 0);
    aimFrame.rotation.y = OPTICS_MIRROR_YAW;
    root.add(aimFrame);
    const mirror = part(aimFrame, [0, 0, 0], s => {
      s.box([0, -.051, 0], [.731, .104, .385], gold);
      s.box([0, .011, 0], [.69, .036, .364], 0xc6faff);
      s.ball([0, -.051, .195], .069, brass);
      for (let i = 0; i < 5; i++) s.disk([0, .109 + i * .123, 0], .014, .066, aqua, .014, 6);
    });
    // Interactive aiming ray: visible ONLY while the player turns the mirror away from the prism aim line (zero dual-beam overlap!)
    const ray = part(aimFrame, [0, 0, 0], s => {
      s.rod([0, 0, 0], [0, 1.55, 0], .028, 0xffef78, .016, 10);
    }, 'lit');
    return (value, effect) => {
      const rawInc = 90 * value * pi / 180;
      const lock = Math.min(1, effect * 3.5);
      const incidence = T.MathUtils.lerp(rawInc, OPTICS_MIRROR_AIM_RAD, lock);
      mirror.rotation.z = -incidence;
      const misaligned = Math.abs(incidence - OPTICS_MIRROR_AIM_RAD) > 0.045 && effect < 0.05;
      ray.visible = misaligned;
      ray.rotation.z = -2 * incidence;
      ray.scale.y = Math.cos(incidence * 2) < -.39 ? -.39 / Math.cos(incidence * 2) : 1;
    };
  }
  if (tier === 1) {
    // Faceted glass prism on raised optical plinth receiving L0's reflected beam directly & splitting it into L2's lens rack
    const px = -.24;
    b.disk([px, .09, 0], .58, .18, slate, .34, 20, 'metal');
    b.disk([px, .22, 0], .42, .12, gold, .26, 20, 'metal');
    b.disk([px, .31, 0], .54, .054, glint, .31, 20, 'metal');
    const corners: P[] = [[px - .58, .353, .21], [px + .58, .353, .21], [px, 1.46, .21]];
    for (let i = 0; i < 3; i++) {
      b.rod(corners[i], corners[(i + 1) % 3], .026, 0xb4faff);
      b.ball(corners[i], .042, glint);
    }
    glass.shape(new T.CylinderGeometry(.68, .68, .42, 3), [px, .73, 0], [1, 1, 1], 0x86ceff,
      rotation([1, 0, 0], -pi / 2));
    // Internal refracted ray inside the crystal prism bending cleanly with player's selection
    const internalRay = part(root, [px - .20, .82, 0], s => {
      s.rod([0, 0, 0], [.38, 0, 0], .034, ivory);
      s.ball([0, 0, 0], .048, 0xfffbc2);
      s.ball([.38, 0, 0], .048, 0x4deeea);
    }, 'lit');
    return (value, effect) => {
      const bend = (0.5 - value) * 0.28 * (1 - Math.min(1, effect * 2.5));
      internalRay.rotation.z = bend;
      internalRay.scale.set(1, 1 + effect * 0.4, 1 + effect * 0.4);
    };
  }
  if (tier === 2) {
    // Optical lens rack (lenses angled obliquely toward the incoming diagonal prism rainbow beam)
    b.box([0, .092, 0], [1.86, .14, .34], slate, 0, 'metal');
    b.box([0, .174, 0], [1.88, .043, .362], glint, 0, 'metal');
    for (let i = -8; i <= 8; i++) b.box([i * .104, .187, .175], [.018, .019, .055], ink);
    const lensYaw = rotation([0, 1, 0], 0.42);
    [-.62, 0, .62].forEach((x, i) => {
      stand(b, x, 0, .576);
      b.shape(new T.TorusGeometry(.303, .032, 6, 24), [x, .92, 0], [1, 1, 1], gold, lensYaw, 'metal');
      glass.shape(orb, [x, .92, 0], [.299, .299, .066 + .054 * i], 0x87e8ff, lensYaw);
    });
    const mark = part(root, [0, .92, 0], s => {
      s.shape(new T.TorusGeometry(.375, .024, 6, 24), [0, 0, 0], [1, 1, 1], aqua, lensYaw);
    }, 'lit');
    return (value, effect) => {
      const lock = Math.min(1, effect * 3.5);
      mark.position.x = T.MathUtils.lerp((value - .5) * 1.24, 0, lock);
      mark.scale.setScalar(1 + effect * .12);
    };
  }
  // Tier 3: Coastal/Orbital Lighthouse Beacon + sliding converging lens aligned with L2->L3 beam
  const x = .29;
  b.disk([x, .072, 0], .423, .144, slate, .423, 20, 'metal');
  for (let i = 0; i < 4; i++) b.rod([x, .125 + .218 * i, 0], [x, .343 + .218 * i, 0],
    .374 - i * .028, i % 2 ? red : ivory, .346 - i * .028, 24);
  b.disk([x, 1.007, 0], .359, .082, gold);
  b.disk([x, 1.405, 0], .368, .068, brass);
  b.rod([x, 1.433, 0], [x, 1.619, 0], .373, red, .034, 20);
  b.ball([x, 1.638, 0], .06, glint);
  for (let i = 0; i < 6; i++) b.disk([x + .267 * Math.sin(i * pi / 3), 1.217, .267 * Math.cos(i * pi / 3)], .022, .367, glint);
  glass.disk([x, 1.207, 0], .274, .341, 0xffef92);
  lit.ball([x, 1.211, 0], .148, 0xffec93);
  b.box([x, .245, .36], [.141, .211, .03], teal);
  const lens = part(root, [-.62, 0, 0], s => {
    stand(s, 0, 0, .933);
  });
  const lensHead = part(lens, [0, 1.213, 0], s => {
    s.hoop([0, 0, 0], .255, .042, gold);
  });
  part(lensHead, [0, 0, 0], s => {
    s.shape(orb, [0, 0, 0], [.205, .205, .073], aqua);
  }, 'glass');
  lensHead.rotation.y = pi * 0.34;
  // Rotating internal beacon flare inside the glass lantern (summit searchlight beam handled by beacon_beam)
  const flare = part(root, [x, 1.211, 0], s => {
    s.hoop([0, 0, 0], .21, .016, 0xfff3a0, true);
    s.ball([.17, 0, 0], .038, 0xfffbc2);
    s.ball([-.17, 0, 0], .038, 0xfffbc2);
  }, 'lit');
  return (value, effect, time) => {
    const lock = Math.min(1, effect * 3.5);
    lens.position.x = T.MathUtils.lerp(-.91 + .54 * value, -.62, lock);
    flare.rotation.y = time * 1.8 + effect * tau;
    flare.scale.setScalar(1 + effect * 0.25);
  };
}

function summit({ b, root }: Rig, island: Island): Motion {
  b.disk([0, .083, 0], .46, .166, slate, .46, 20, 'metal');
  b.disk([0, .19, 0], .40, .06, glint, .40, 20, 'metal');
  b.rod([0, .22, 0], [0, .54, 0], .23, gold, .105);
  for (const sign of [-1, 1]) b.hoop([sign * .40, .90, 0], .23, .055, gold);
  b.rod([0, .5, 0], [0, .76, 0], .125, gold, .39, 24);
  b.rod([0, .76, 0], [0, 1.18, 0], .39, gold, .49, 24);
  b.disk([0, 1.18, 0], .505, .082, glint);
  b.disk([0, 1.225, 0], .44, .018, brass);
  // Summit flag stands on the open right flank (+0.92), opposite the incoming L3->L4 bridge
  flag(b, .92, .86, -.16, { physics: gold, chemistry: pink, biology: lime, optics: aqua }[island]);
  b.rod([.92, 0, -.16], [.92, .89, -.16], .025, gold);
  const jewel = part(root, [0, 1.36, 0], s => s.rock([0, 0, 0], [.172, .225, .172], aqua), 'lit');
  return (_value, _effect, time) => {
    jewel.rotation.y = time;
    jewel.position.y = 1.38 + Math.sin(time * 2.8) * .048;
  };
}

type LinkMotion = (progress: number, active: boolean, time: number, dimmed?: boolean) => void;

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smooth01(x: number): number {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
}

// Builds a bespoke, apparatus-authentic 3D link between `fromTier` and `fromTier + 1`
// (zero generic ladders, staircases, or solid ramps), or returns `null` for open-space launches.
export function createCourseLink(island: Island, fromTier: number, materials?: MaterialSet): T.Group | null {
  if (!isPhysicalLink(island, fromTier)) return null;
  const kind = linkKind(island, fromTier);
  const anchors = linkAnchors(island, fromTier);
  const conduit = isApparatusConduit(kind);

  const group = new T.Group();
  group.name = `course-link-${island}-${fromTier}-${fromTier + 1}-${kind}`;
  group.position.copy(anchors.start);
  const b = new Batch();
  const lit = new Batch(true);
  const glass = new Batch(true);
  const prevMats = activeMaterials;
  const mats = materials ?? createMaterialSet();
  activeMaterials = mats;
  let animateLink: LinkMotion | undefined;

  const rel = (pt: T.Vector3): P => [
    pt.x - anchors.start.x,
    pt.y - anchors.start.y,
    pt.z - anchors.start.z,
  ];
  const scratch = new T.Vector3();

  try {
    if (conduit) {
      // World-aligned apparatus-to-apparatus conduits (Optics light beams, Chemistry glassware tubes, Biology DNA helix)
      const endP = rel(anchors.end);

      if (kind === 'light_reflection') {
        // Optics 0 -> 1: Direct mirror-reflected golden light beam straight into L1 glass prism.
        // Outer translucent guide sheath stays softly visible while aiming; bright core beam + pulse engage when aligned/active.
        glass.rod([0, 0, 0], endP, .064, 0xfff3a0, .078, 12);
        const dir = v(endP).normalize();
        const beamQ = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), dir);
        const coreBeam = part(group, [0, 0, 0], s => {
          s.rod([0, 0, 0], endP, .025, 0xffef78, .028, 10);
          s.ball([0, 0, 0], .048, 0xfffbc2);
          s.ball(endP, .054, 0xfffbc2);
        }, 'lit');
        const pulse = part(group, [0, 0, 0], s => {
          s.ball([0, 0, 0], .054, 0xfffbeb);
          s.hoop([0, 0, 0], .088, .013, 0x38bdf8, false);
        }, 'lit');
        pulse.quaternion.copy(beamQ);
        const beamSurge = part(group, [0, 0, 0], s => {
          s.rod([0, 0, 0], endP, .042, 0xfff3a0, .048, 10);
        }, 'lit');
        animateLink = (progress, active, time, dimmed = false) => {
          const showCore = active || !dimmed;
          coreBeam.visible = showCore;
          pulse.visible = showCore;
          const u = active ? progress : (time * 0.55) % 1;
          pulse.position.set(endP[0] * u, endP[1] * u, endP[2] * u);
          pulse.scale.setScalar(active ? 1.35 : 0.72);
          beamSurge.visible = active;
          beamSurge.scale.setScalar(active ? 1 : 0.001);
        };
      } else if (kind === 'rainbow_beam') {
        // Optics 1 -> 2: 7-colour prismatic refraction fan landing squarely across L2's lens aperture
        const spectrum = [0xff3355, 0xff9b32, 0xffe974, 0x34d399, 0x4deeea, 0x64aaff, 0xc084fc];
        spectrum.forEach((col, i) => {
          const spread = (i - 3) / 3;
          const targetEnd: P = [
            endP[0] + spread * 0.24,
            endP[1] - spread * 0.10,
            endP[2] + spread * 0.05,
          ];
          lit.rod([0, 0, 0], targetEnd, .014, col, .022, 6);
          glass.rod([0, 0, 0], targetEnd, .030, col, .044, 6);
        });
        lit.ball([0, 0, 0], .052, ivory);
        const prismPulse = part(group, [0, 0, 0], s => {
          s.ball([0, 0, 0], .054, 0xffffff);
          s.hoop([0, 0, 0], .092, .013, 0x4deeea, false);
        }, 'lit');
        animateLink = (progress, active, time) => {
          const u = active ? progress : (time * 0.48 + 0.2) % 1;
          prismPulse.position.set(endP[0] * u, endP[1] * u, endP[2] * u);
          prismPulse.scale.setScalar(active ? 1.45 : 0.74);
        };
      } else if (kind === 'focused_beam') {
        // Optics 2 -> 3: Converging convex-lens rays pinching through a mid-air real focus into L3 beacon lens
        const focusP: P = [endP[0] * 0.5, endP[1] * 0.5, endP[2] * 0.5];
        const beaconP = rel(apparatusPoint(3, 0.29, 1.211, 0));
        for (const dy of [-0.14, 0, 0.14]) {
          const r = dy === 0 ? .018 : .013;
          const col = dy === 0 ? 0xfef08a : 0x4deeea;
          lit.rod([0, dy, 0], focusP, r, col, .012, 6);
          lit.rod(focusP, [endP[0], endP[1] - dy * 0.78, endP[2]], .012, col, r, 6);
          lit.rod([endP[0], endP[1] - dy * 0.78, endP[2]], [beaconP[0], beaconP[1] - dy * 0.42, beaconP[2]], .012, 0xffe974, .012, 6);
        }
        glass.rod([0, 0, 0], focusP, .105, 0x7ef2ff, .022, 10);
        glass.rod(focusP, endP, .022, 0x7ef2ff, .095, 10);
        // Real focal point diamond marker mid-air
        lit.rock(focusP, [.055, .055, .055], 0xfff3a0);
        lit.hoop(focusP, .085, .011, 0x4deeea, false);
        const focusPulse = part(group, [0, 0, 0], s => {
          s.ball([0, 0, 0], .055, 0xfffbeb);
        }, 'lit');
        animateLink = (progress, active, time) => {
          const u = active ? progress : (time * 0.52 + 0.4) % 1;
          focusPulse.position.set(endP[0] * u, endP[1] * u, endP[2] * u);
          const pinch = 1 - 0.48 * Math.exp(-Math.pow((u - 0.5) / 0.16, 2));
          focusPulse.scale.setScalar((active ? 1.35 : 0.78) * pinch);
        };
      } else if (kind === 'beacon_beam') {
        // Optics 3 -> 4: Grand volumetric golden-cyan lighthouse searchlight beam straight up to L4 Summit
        glass.rod([0, 0, 0], endP, .095, 0xfff3a0, .29, 16);
        lit.rod([0, 0, 0], endP, .030, 0xfef08a, .048, 10);
        lit.ball([0, 0, 0], .075, 0xfffbeb);
        const dir = v(endP).normalize();
        const beamQ = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), dir);
        const rings = [0, 0.5].map(() => {
          const ring = part(group, [0, 0, 0], s => {
            s.hoop([0, 0, 0], .14, .014, 0xfde047, false);
          }, 'lit');
          ring.quaternion.copy(beamQ);
          return ring;
        });
        animateLink = (progress, active, time) => {
          rings.forEach((ring, idx) => {
            const u = active ? clamp01((progress + idx * 0.22) % 1) : (time * 0.42 + idx * 0.5) % 1;
            ring.position.set(endP[0] * u, endP[1] * u, endP[2] * u);
            ring.scale.setScalar((0.68 + u * 1.15) * (active ? 1.25 : 0.85));
          });
        };
      } else if (kind === 'gas_tube' || kind === 'siphon_tube' || kind === 'fizz_manifold') {
        // Chemistry 0->1, 1->2, 2->3: Curved transparent borosilicate glass CO2 delivery & fizz tubes
        const ctrl = anchors.control!;
        const samples = 20;
        const pts: P[] = [];
        for (let i = 0; i <= samples; i++) {
          evalQuadBezier(anchors.start, ctrl, anchors.end, i / samples, scratch);
          pts.push(rel(scratch));
        }
        const gasCol = kind === 'gas_tube' ? 0xf472b6 : kind === 'siphon_tube' ? aqua : violet;
        const bubbleCol = kind === 'gas_tube' ? 0xffdae8 : kind === 'siphon_tube' ? 0xc4faf8 : 0xf0abfc;
        glass.curve(pts, .072, 0xc9f6ff, 26);
        lit.curve(pts, .014, gasCol, 24);
        // Machined brass/gold lab glass pipe collars at start, midpoint, and destination
        for (const u of [0.02, 0.5, 0.98]) {
          evalQuadBezier(anchors.start, ctrl, anchors.end, u, scratch);
          const pHere = rel(scratch);
          evalQuadBezier(anchors.start, ctrl, anchors.end, Math.min(1, u + 0.02), scratch);
          const pNext = rel(scratch);
          const tangent = v(pNext).sub(v(pHere));
          if (tangent.lengthSq() > 1e-6) {
            const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), tangent.normalize());
            b.shape(new T.TorusGeometry(.082, .016, 8, 18), pHere, [1, 1, 1], u === 0.5 ? glint : gold, q, 'metal');
          }
        }
        const bubbles = [0, 0.33, 0.66].map(() =>
          part(group, [0, 0, 0], s => {
            s.ball([0, 0, 0], .046, bubbleCol);
            s.ball([.03, .02, .02], .022, ivory);
          }, 'lit'),
        );
        animateLink = (progress, active, time) => {
          bubbles.forEach((orbP, idx) => {
            const u = active
              ? clamp01(progress - idx * 0.09)
              : (time * 0.34 + idx * 0.33 + fromTier * 0.17) % 1;
            evalQuadBezier(anchors.start, ctrl, anchors.end, u, scratch);
            orbP.position.set(scratch.x - anchors.start.x, scratch.y - anchors.start.y, scratch.z - anchors.start.z);
            orbP.scale.setScalar(active ? (idx === 0 ? 1.45 : 0.95) : 0.76);
          });
        };
      } else if (kind === 'helix_conduit') {
        // Biology 3 -> 4: Floating bioluminescent DNA double-helix conduit from microscope to Summit
        const ctrl = anchors.control!;
        const samples = 28;
        const strandA = 0xfbbf24;
        const strandB = 0x34d399;
        const ptsA: P[] = [];
        const ptsB: P[] = [];
        const axis = v(endP).normalize();
        const side1 = new T.Vector3().crossVectors(axis, up).normalize();
        const side2 = new T.Vector3().crossVectors(side1, axis).normalize();
        const helixR = 0.155;
        for (let i = 0; i <= samples; i++) {
          const k = i / samples;
          evalQuadBezier(anchors.start, ctrl, anchors.end, k, scratch);
          const cx = scratch.x - anchors.start.x;
          const cy = scratch.y - anchors.start.y;
          const cz = scratch.z - anchors.start.z;
          const env = Math.sin(k * pi) * 0.85 + 0.15;
          const twist = k * tau * 2.25;
          const c = Math.cos(twist) * helixR * env;
          const sn = Math.sin(twist) * helixR * env;
          ptsA.push([
            cx + side1.x * c + side2.x * sn,
            cy + side1.y * c + side2.y * sn,
            cz + side1.z * c + side2.z * sn,
          ]);
          ptsB.push([
            cx - side1.x * c - side2.x * sn,
            cy - side1.y * c - side2.y * sn,
            cz - side1.z * c - side2.z * sn,
          ]);
        }
        lit.curve(ptsA, .016, strandA, 32);
        lit.curve(ptsB, .016, strandB, 32);
        for (let i = 2; i <= samples - 2; i += 2) {
          lit.rod(ptsA[i], ptsB[i], .009, i % 4 === 0 ? 0xfef08a : 0x6ee7b7, .009, 6);
          lit.ball(ptsA[i], .022, strandA);
          lit.ball(ptsB[i], .022, strandB);
        }
        const sporeA = part(group, [0, 0, 0], s => s.ball([0, 0, 0], .048, 0xfef08a), 'lit');
        const sporeB = part(group, [0, 0, 0], s => s.ball([0, 0, 0], .048, 0x4deeea), 'lit');
        animateLink = (progress, active, time) => {
          const u = active ? progress : (time * 0.34) % 1;
          evalQuadBezier(anchors.start, ctrl, anchors.end, u, scratch);
          const cx = scratch.x - anchors.start.x;
          const cy = scratch.y - anchors.start.y;
          const cz = scratch.z - anchors.start.z;
          const env = Math.sin(u * pi) * 0.85 + 0.15;
          const twist = u * tau * 2.25;
          const c = Math.cos(twist) * helixR * env;
          const sn = Math.sin(twist) * helixR * env;
          sporeA.position.set(cx + side1.x * c + side2.x * sn, cy + side1.y * c + side2.y * sn, cz + side1.z * c + side2.z * sn);
          sporeB.position.set(cx - side1.x * c - side2.x * sn, cy - side1.y * c - side2.y * sn, cz - side1.z * c - side2.z * sn);
          const sc = active ? 1.4 : 0.82;
          sporeA.scale.setScalar(sc);
          sporeB.scale.setScalar(sc);
        };
      }
    } else if (kind === 'bungee_cable') {
      // Physics 2 -> 3: Clean open-air elastic bungee catch-arch & soaring elastic guide cord (zero stray trolley bars!)
      const { end } = linkEndpoints(fromTier);
      const endP = rel(end);
      const pylonH = 1.08;
      const hw = 0.24;
      // Compact lower anchor plate on L2
      b.box([0, .014, 0], [.44, .026, .20], slate, 0, 'metal');
      b.box([0, .028, 0], [.38, .009, .14], glint, 0, 'metal');
      lit.box([0, .034, 0], [.30, .008, .022], aqua);
      b.rod([0, 0, 0], [0, .44, 0], .028, slate, .022, 10, 'metal');
      b.ball([0, .45, 0], .042, glint, 'metal');

      // Tall sleek bungee catch-arch on L3 (anchors bungeeAnchorPoint(2) at end + [0, 1.08, 0])
      b.box([endP[0], endP[1] + .014, endP[2]], [.22, .026, .52], slate, 0, 'metal');
      b.box([endP[0], endP[1] + .028, endP[2]], [.16, .009, .44], glint, 0, 'metal');
      lit.box([endP[0], endP[1] + .034, endP[2]], [.024, .008, .36], aqua);
      for (const sz of [-1, 1]) {
        const pz = endP[2] + sz * hw;
        b.rod([endP[0], endP[1], pz], [endP[0], endP[1] + pylonH, pz], .030, slate, .024, 10, 'metal');
        b.ball([endP[0], endP[1] + pylonH + .03, pz], .044, glint, 'metal');
      }
      b.rod([endP[0], endP[1] + pylonH, endP[2] - hw], [endP[0], endP[1] + pylonH, endP[2] + hw], .024, gold, .024, 8, 'metal');
      b.hoop([endP[0], endP[1] + pylonH - .03, endP[2]], .058, .016, glint, false, 'metal');
      lit.ball([endP[0], endP[1] + pylonH, endP[2]], .040, aqua);

      // Single sweeping elastic bungee guide arc well above L3's obsidian slab
      const cordPts: P[] = [];
      for (let i = 0; i <= 18; i++) {
        const u = i / 18;
        cordPts.push([
          endP[0] * u,
          endP[1] * u + 0.44 + 0.56 * Math.sin(u * pi),
          endP[2] * u,
        ]);
      }
      lit.curve(cordPts, .015, 0xfbbf24, 24);
      glass.curve(cordPts, .036, 0x5eead4, 20);

      const pulseBead = part(group, [0, 0, 0], s => {
        s.ball([0, 0, 0], .042, 0x4deeea);
      }, 'lit');
      animateLink = (progress, active, time) => {
        const u = active ? progress : (time * 0.30) % 1;
        pulseBead.position.set(
          endP[0] * u,
          endP[1] * u + 0.44 + 0.56 * Math.sin(u * pi),
          endP[2] * u,
        );
        pulseBead.scale.setScalar(active ? 1.4 : 0.72);
      };
    } else {
      // Clip-free two-stage exterior-climb (start -> knee) + horizontal crest delivery (knee -> end) systems!
      // Knee sits strictly outside the upper platform's obsidian slab (x = b.x - 1.54 < b.x - 1.24),
      // so conveyors, slide tracks, pneumatic lifts, and aerial winches NEVER clip the upper deck!
      const { end } = linkEndpoints(fromTier);
      const knee = exteriorKneePoint(fromTier);
      const K = rel(knee);
      const E = rel(end);
      const L1 = Math.hypot(K[0], K[2]);
      const H = K[1];
      const pitch1 = Math.atan2(H, L1);
      const yaw1 = Math.atan2(K[0], K[2]);
      const slopeLen = Math.hypot(L1, H);
      const L2 = E[0] - K[0]; // Horizontal +X transfer onto upper deck (> 0)
      const qSeg1 = rotation([0, 1, 0], yaw1).multiply(xTurn(-pitch1));
      const qSeg2 = rotation([0, 1, 0], pi / 2);
      const side1 = new T.Vector3(Math.cos(yaw1), 0, -Math.sin(yaw1)); // Local +X of Segment 1
      const seg1Pt = (s: number, lateral: number, yOff: number): P => [
        K[0] * s + side1.x * lateral,
        H * s + yOff,
        K[2] * s + side1.z * lateral,
      ];
      const hw = 0.21;

      if (kind === 'leaf_conveyor' || kind === 'sun_conveyor') {
        // Biology 0->1 & 1->2: Unmistakable automated lab conveyor belt with solid slate rubber band,
        // brass drive drums, exterior climb + horizontal crest delivery table, and animated chevron arrows!
        const isSun = kind === 'sun_conveyor';
        const ledCol = isSun ? 0xfbbf24 : 0x34d399;
        const chevCol = isSun ? 0xfef08a : 0x6ee7b7;
        const beltCol = isSun ? 0x3f4c5e : 0x354659;

        // Anchored obsidian/gold intake threshold at S0 & exit threshold at E
        b.box([0, .014, 0], [.48, .026, .18], slate, 0, 'metal');
        b.box([0, .028, 0], [.42, .009, .13], glint, 0, 'metal');
        lit.box([0, .034, 0], [.34, .008, .020], ledCol);
        b.box([E[0], H + .014, E[2]], [.18, .026, .48], slate, 0, 'metal');
        b.box([E[0], H + .028, E[2]], [.13, .009, .42], glint, 0, 'metal');
        lit.box([E[0], H + .034, E[2]], [.020, .008, .34], ledCol);

        // Segment 1 (S0 -> K): Solid continuous slate-rubber inclined belt (NOT hollow ladder gaps!)
        b.boxQ([K[0] * .5, H * .5 + .018, K[2] * .5], [.38, .052, slopeLen + .04], beltCol, qSeg1, 'satin');
        glass.boxQ([K[0] * .5, H * .5 + .048, K[2] * .5], [.34, .012, slopeLen], isSun ? 0xfef08a : 0x6ee7b7, qSeg1);
        for (const sx of [-1, 1]) {
          b.boxQ(seg1Pt(0.5, sx * hw, .022), [.044, .082, slopeLen + .06], slate, qSeg1, 'metal');
          b.boxQ(seg1Pt(0.5, sx * hw, .064), [.026, .016, slopeLen + .02], glint, qSeg1, 'metal');
          lit.boxQ(seg1Pt(0.5, sx * (hw + .024), .022), [.012, .018, slopeLen], ledCol, qSeg1);
        }
        // Prominent cylindrical brass drive drums at S0, mid-rollers, and crest drum at K
        for (const s of [0.02, 0.34, 0.66, 0.98]) {
          const isDrum = s === 0.02 || s === 0.98;
          const r = isDrum ? .054 : .028;
          b.rod(seg1Pt(s, -hw - .028, .016), seg1Pt(s, hw + .028, .016), r, isDrum ? gold : brass, r, 14, 'metal');
          for (const sx of [-1, 1]) {
            b.ball(seg1Pt(s, sx * (hw + .040), .016), isDrum ? .036 : .022, glint, 'metal');
          }
        }

        // Crest corner roller transfer platform at K + Segment 2 horizontal delivery belt (K -> E) on top of upper deck!
        b.box([K[0], H + .026, K[2]], [.46, .060, .46], slate, 0, 'metal');
        b.box([K[0], H + .058, K[2]], [.38, .014, .38], beltCol, 0, 'satin');
        b.box([K[0] + L2 * .5, H + .026, E[2]], [L2 + .04, .052, .38], beltCol, 0, 'satin');
        glass.box([K[0] + L2 * .5, H + .056, E[2]], [L2, .012, .34], isSun ? 0xfef08a : 0x6ee7b7);
        for (const sz of [-1, 1]) {
          b.box([K[0] + L2 * .5, H + .028, E[2] + sz * hw], [L2 + .06, .078, .042], slate, 0, 'metal');
          b.box([K[0] + L2 * .5, H + .068, E[2] + sz * hw], [L2 + .02, .016, .024], glint, 0, 'metal');
          lit.box([K[0] + L2 * .5, H + .028, E[2] + sz * (hw + .022)], [L2, .016, .012], ledCol);
        }
        // Exit brass drive drum & optical specimen sensor posts at E
        b.rod([E[0] - .02, H + .026, E[2] - hw - .026], [E[0] - .02, H + .026, E[2] + hw + .026], .050, gold, .050, 14, 'metal');
        for (const sz of [-1, 1]) {
          b.rod([E[0] - .02, H + .04, E[2] + sz * hw], [E[0] - .02, H + .16, E[2] + sz * hw], .014, slate, .012, 8, 'metal');
          lit.ball([E[0] - .02, H + .172, E[2] + sz * hw], .018, ledCol);
        }
        if (isSun) {
          // Delicate grow-light overhead canopy bars spanning the illuminated photosynthesis conveyor
          for (const s of [0.28, 0.64]) {
            const pL = seg1Pt(s, -hw, .04), pR = seg1Pt(s, hw, .04);
            const pTopL = seg1Pt(s, -hw * .8, .36), pTopR = seg1Pt(s, hw * .8, .36);
            b.rod(pL, pTopL, .014, gold, .012, 8, 'metal');
            b.rod(pR, pTopR, .014, gold, .012, 8, 'metal');
            b.rod(pTopL, pTopR, .016, gold, .016, 8, 'metal');
            lit.rod(seg1Pt(s, -hw * .6, .34), seg1Pt(s, hw * .6, .34), .012, 0xfff3a0, .012, 6);
          }
        }

        // 8 glowing directional conveyor chevrons (^) pointing strictly forward (+Z) with ZERO phase snap/teleport!
        const chevCount = 8;
        const chevrons = Array.from({ length: chevCount }, () =>
          part(group, [0, 0, 0], s => {
            s.rod([-.115, 0, -.042], [0, 0, .048], .012, chevCol, .012, 6);
            s.rod([.115, 0, -.042], [0, 0, .048], .012, chevCol, .012, 6);
            s.ball([0, 0, .048], .014, chevCol);
          }, 'lit'),
        );

        let beltPhase = 0;
        let lastTime = 0;
        let lastProgress = 0;
        let wasActive = false;
        animateLink = (progress, active, time) => {
          const dt = Math.max(0, Math.min(0.1, time - lastTime));
          lastTime = time;
          if (active) {
            if (wasActive) {
              const dp = progress - lastProgress;
              if (dp > 0) beltPhase = (beltPhase + dp) % 1;
            }
            lastProgress = progress;
          } else {
            beltPhase = (beltPhase + dt * 0.22) % 1;
          }
          wasActive = active;

          for (let i = 0; i < chevCount; i++) {
            const u = ((i / chevCount) + beltPhase) % 1;
            const ch = chevrons[i];
            if (u <= EXTERIOR_SPLIT_U) {
              const s = u / EXTERIOR_SPLIT_U;
              ch.position.set(K[0] * s, H * s + .056, K[2] * s);
              ch.quaternion.copy(qSeg1);
            } else {
              const s = (u - EXTERIOR_SPLIT_U) / (1 - EXTERIOR_SPLIT_U);
              ch.position.set(K[0] + L2 * s, H + .064, E[2]);
              ch.quaternion.copy(qSeg2);
            }
            ch.scale.setScalar(active ? 1.10 : 0.88);
          }
        };
      } else if (kind === 'slide_conveyor') {
        // Biology 2 -> 3: Precision twin-rail glass microscope-slide transport track (exterior climb + horizontal crest!)
        const ledCol = 0x34d399;
        b.box([0, .014, 0], [.48, .026, .18], slate, 0, 'metal');
        b.box([0, .028, 0], [.42, .009, .13], glint, 0, 'metal');
        lit.box([0, .034, 0], [.34, .008, .020], 0xc084fc);
        b.box([E[0], H + .014, E[2]], [.18, .026, .48], slate, 0, 'metal');
        b.box([E[0], H + .028, E[2]], [.13, .009, .42], glint, 0, 'metal');
        lit.box([E[0], H + .034, E[2]], [.020, .008, .34], ledCol);

        // Segment 1 twin rails & illuminated light-table spine (S0 -> K)
        for (const sx of [-1, 1]) {
          b.rod(seg1Pt(0, sx * .16, .038), seg1Pt(1, sx * .16, .038), .020, glint, .020, 10, 'metal');
          b.rod(seg1Pt(0, sx * hw, .018), seg1Pt(1, sx * hw, .018), .013, slate, .013, 8, 'metal');
        }
        lit.boxQ([K[0] * .5, H * .5 + .018, K[2] * .5], [.080, .010, slopeLen], 0x5eead4, qSeg1);
        for (const s of [0.22, 0.5, 0.78]) {
          b.boxQ(seg1Pt(s, 0, .010), [.44, .018, .030], slate, qSeg1, 'metal');
        }
        // Crest corner plate at K + Segment 2 horizontal microscope delivery rails (K -> E)
        b.box([K[0], H + .018, K[2]], [.44, .034, .44], slate, 0, 'metal');
        for (const sz of [-1, 1]) {
          b.rod([K[0], H + .038, E[2] + sz * .16], [E[0], H + .038, E[2] + sz * .16], .020, glint, .020, 10, 'metal');
          b.rod([K[0], H + .018, E[2] + sz * hw], [E[0], H + .018, E[2] + sz * hw], .013, slate, .013, 8, 'metal');
          b.rod([E[0], H + .02, E[2] + sz * hw], [E[0], H + .14, E[2] + sz * hw], .014, slate, .012, 8, 'metal');
          lit.ball([E[0], H + .152, E[2] + sz * hw], .018, ledCol);
        }
        lit.box([K[0] + L2 * .5, H + .018, E[2]], [L2, .010, .080], 0x5eead4);

        // Animated translucent frosted-glass microscope slide carrier (docks cleanly at u = 0 when idle — ZERO teleporting!)
        const carrier = new T.Group();
        const cb = new Batch();
        const cg = new Batch(true);
        const cl = new Batch(true);
        cg.box([0, .026, 0], [.38, .022, .32], 0xa5f3fc);
        cb.box([-.16, .038, 0], [.030, .016, .13], gold, 0, 'metal');
        cb.box([.16, .038, 0], [.030, .016, .13], gold, 0, 'metal');
        cl.box([0, .026, -.155], [.34, .014, .014], 0xc084fc);
        cl.box([0, .026, .155], [.34, .014, .014], 0x34d399);
        cb.mount(carrier, 'solid', mats);
        cg.mount(carrier, 'glass', mats);
        cl.mount(carrier, 'lit', mats);
        group.add(carrier);

        let posU = 0;
        let lastTime = 0;
        animateLink = (progress, active, time) => {
          const dt = Math.max(0, Math.min(0.1, time - lastTime));
          lastTime = time;
          if (active) posU = clamp01(progress);
          else posU += (0 - posU) * Math.min(1, dt * 4.5);

          const blend = smooth01((posU - (EXTERIOR_SPLIT_U - 0.08)) / 0.16);
          carrier.quaternion.copy(qSeg1).slerp(qSeg2, blend);
          if (posU <= EXTERIOR_SPLIT_U) {
            const s = posU / EXTERIOR_SPLIT_U;
            carrier.position.set(K[0] * s, H * s + .052, K[2] * s);
          } else {
            const s = (posU - EXTERIOR_SPLIT_U) / (1 - EXTERIOR_SPLIT_U);
            carrier.position.set(K[0] + L2 * s, H + .052, E[2]);
          }
        };
      } else if (kind === 'pneumatic_lift') {
        // Chemistry 3 -> 4: Clip-free exterior CO2 pneumatic glass elevator shaft + horizontal Summit transfer deck!
        const topH = 0.88;
        const liftHw = 0.268;
        b.box([0, .014, 0], [.54, .026, .20], slate, 0, 'metal');
        b.box([0, .028, 0], [.48, .009, .14], glint, 0, 'metal');
        lit.box([0, .034, 0], [.40, .008, .020], 0xfbbf24);
        b.box([E[0], H + .014, E[2]], [.20, .026, .54], slate, 0, 'metal');
        b.box([E[0], H + .028, E[2]], [.14, .009, .48], glint, 0, 'metal');
        lit.box([E[0], H + .034, E[2]], [.020, .008, .40], 0xfbbf24);

        // Twin gleaming borosilicate pneumatic guide columns spaced wide enough to clear full-size upright hollow counters
        for (const sx of [-1, 1]) {
          glass.rod(seg1Pt(0, sx * liftHw, .04), seg1Pt(1, sx * liftHw, .06), .024, 0xa5f3fc, .024, 12);
          b.rod(seg1Pt(0, sx * liftHw, .04), seg1Pt(1, sx * liftHw, .06), .010, gold, .010, 8, 'metal');
          lit.rod(seg1Pt(0, sx * liftHw, .04), seg1Pt(1, sx * liftHw, .06), .006, 0x4deeea, .006, 6);
        }
        // Horizontal frosted-glass transfer bridge (K -> E) strictly above L4's frosted deck + gold Summit pressure gantry
        b.box([K[0] + L2 * .5, H + .018, E[2]], [L2 + .46, .030, .50], slate, 0, 'metal');
        glass.box([K[0] + L2 * .5, H + .038, E[2]], [L2 + .40, .014, .44], 0x67e8f9);
        for (const sz of [-1, 1]) {
          const pz = E[2] + sz * liftHw;
          b.rod([E[0], H, pz], [E[0], H + topH, pz], .026, gold, .022, 10, 'metal');
          b.ball([E[0], H + topH + .03, pz], .038, glint, 'metal');
          b.rod([K[0], H + .04, pz], [K[0], H + topH, pz], .020, slate, .017, 8, 'metal');
          b.rod([K[0], H + topH, pz], [E[0], H + topH, pz], .020, gold, .020, 8, 'metal');
        }
        b.rod([E[0], H + topH, E[2] - liftHw], [E[0], H + topH, E[2] + liftHw], .022, slate, .022, 8, 'metal');
        lit.box([E[0], H + topH, E[2]], [.018, .018, liftHw * 1.85], 0xfbbf24);

        // True world-space cyan CO2 feed pipe from L3's pneumatic piston cylinder base directly into lift base S0!
        const pistonBase = rel(apparatusPoint(3, 0.408, 0.28, 0));
        const pipeMid: P = [pistonBase[0] * 0.5, 0.14, pistonBase[2] * 0.5];
        glass.curve([pistonBase, pipeMid, [0, .05, 0]], .036, 0xa5f3fc, 14);
        lit.curve([pistonBase, pipeMid, [0, .05, 0]], .012, 0x4deeea, 14);

        // Level frosted-glass pneumatic lift carriage (fits cleanly inside ±0.244 inner tube clearance & holds both counters)
        const carriage = new T.Group();
        const kb = new Batch();
        const kg = new Batch(true);
        const kl = new Batch(true);
        kb.box([0, 0, 0], [.48, .036, .38], slate, 0, 'metal');
        kg.box([0, .024, 0], [.46, .024, .36], 0x67e8f9);
        kl.hoop([0, -.024, 0], .21, .016, 0x4deeea, true);
        kl.box([0, .034, -.18], [.42, .010, .014], 0xfbbf24);
        kl.box([0, .034, .18], [.42, .010, .014], 0xfbbf24);
        kb.mount(carriage, 'solid', mats);
        kg.mount(carriage, 'glass', mats);
        kl.mount(carriage, 'lit', mats);
        group.add(carriage);

        const thrust = part(group, [0, .02, 0], s => {
          s.rod([0, 0, 0], [K[0], H, K[2]], .040, 0x4deeea, .024, 8);
        }, 'glass');

        let posU = 0;
        let lastTime = 0;
        animateLink = (progress, active, time) => {
          const dt = Math.max(0, Math.min(0.1, time - lastTime));
          lastTime = time;
          if (active) posU = clamp01(progress);
          else posU += (0 - posU) * Math.min(1, dt * 4.5);

          if (posU <= EXTERIOR_SPLIT_U) {
            const s = posU / EXTERIOR_SPLIT_U;
            carriage.position.set(K[0] * s, H * s + .048, K[2] * s);
            thrust.scale.setScalar(Math.max(0.04, s));
          } else {
            const s = (posU - EXTERIOR_SPLIT_U) / (1 - EXTERIOR_SPLIT_U);
            carriage.position.set(K[0] + L2 * s, H + .048, E[2]);
            thrust.scale.setScalar(Math.max(0.04, 1 - s * 0.85));
          }
        };
      } else {
        // Physics 3 -> 4 (winch_cable): Clip-free cantilevered aerial jib-winch hoist sized for full-height hollow counters!
        const pulleyH = 1.06;
        const cradleH = 0.50;
        const lowH = 0.62;
        const jibY = H + 0.68;
        const winchHw = 0.24;
        const cradleBotHw = 0.275;
        b.box([0, .014, 0], [.54, .026, .20], slate, 0, 'metal');
        b.box([0, .028, 0], [.48, .009, .14], glint, 0, 'metal');
        lit.box([0, .034, 0], [.40, .008, .020], 0xfbbf24);
        b.box([E[0], H + .014, E[2]], [.20, .026, .54], slate, 0, 'metal');
        b.box([E[0], H + .028, E[2]], [.14, .009, .48], glint, 0, 'metal');
        lit.box([E[0], H + .034, E[2]], [.020, .008, .40], 0xfbbf24);

        // Lower stanchions at S0 + taut exterior aerial cables landing dead-center into twin brass sheaves at K
        for (const sx of [-1, 1]) {
          const base = seg1Pt(0, sx * winchHw, 0);
          const topLow = seg1Pt(0, sx * winchHw, lowH);
          const sheave: P = [K[0] + sx * winchHw, jibY, K[2]];
          b.rod(base, topLow, .024, slate, .020, 10, 'metal');
          b.ball([topLow[0], topLow[1] + .028, topLow[2]], .034, glint, 'metal');
          b.rod(topLow, sheave, .014, ivory, .014, 8, 'satin');
          lit.rod([topLow[0], topLow[1] - .018, topLow[2]], [sheave[0], sheave[1] - .018, sheave[2]], .007, 0xfbbf24, .007, 6);
          b.shape(new T.TorusGeometry(.054, .016, 8, 18), sheave, [1, 1, 1], glint, rotation([0, 1, 0], pi / 2), 'metal');
        }
        // Brass pulley spreader bar connecting the twin sheaves at K + central cantilevered overhead jib monorail to L4!
        b.rod([K[0] - winchHw, jibY, K[2]], [K[0] + winchHw, jibY, K[2]], .020, gold, .020, 8, 'metal');
        b.rod([K[0], jibY + .032, K[2]], [E[0], jibY + .032, E[2]], .024, glint, .024, 10, 'metal');
        lit.rod([K[0], jibY + .012, K[2]], [E[0], jibY + .012, E[2]], .008, 0xfbbf24, .008, 6);

        // Twin A-frame Summit pulley towers on L4 + diagonal truss braces to K (anchors winchPulleyPoint(3) at E + [0, 1.06, 0])
        for (const sz of [-1, 1]) {
          const pz = E[2] + sz * winchHw;
          b.rod([E[0], H, pz], [E[0], H + pulleyH, pz], .030, slate, .024, 10, 'metal');
          b.ball([E[0], H + pulleyH + .032, pz], .036, glint, 'metal');
          b.rod([K[0], jibY + .032, K[2]], [E[0], H + pulleyH, pz], .015, slate, .015, 8, 'metal');
        }
        b.rod([E[0], H + pulleyH, E[2] - winchHw], [E[0], H + pulleyH, E[2] + winchHw], .024, gold, .024, 8, 'metal');
        lit.ball([E[0], H + pulleyH, E[2]], .036, 0xfde047);

        // Full-headroom (0.50 tall) wide-stance aerial winch cradle clearing both upright hollow counters with zero clipping!
        const grapple = new T.Group();
        const gb = new Batch();
        const gl = new Batch(true);
        gb.rod([-winchHw, cradleH, 0], [winchHw, cradleH, 0], .016, gold, .016, 8, 'metal');
        gb.ball([0, cradleH + .01, 0], .034, glint, 'metal');
        for (const sx of [-1, 1]) {
          gb.ball([sx * winchHw, cradleH, 0], .030, gold, 'metal');
          gb.rod([sx * winchHw, cradleH, 0], [sx * cradleBotHw, .02, 0], .014, glint, .014, 6, 'metal');
        }
        gb.box([0, .01, 0], [.56, .028, .36], slate, 0, 'metal');
        gl.box([0, .026, 0], [.48, .010, .30], 0xfde047);
        gb.mount(grapple, 'solid', mats);
        gl.mount(grapple, 'lit', mats);
        group.add(grapple);

        let posU = 0;
        let lastTime = 0;
        animateLink = (progress, active, time) => {
          const dt = Math.max(0, Math.min(0.1, time - lastTime));
          lastTime = time;
          if (active) posU = clamp01(progress);
          else posU += (0 - posU) * Math.min(1, dt * 4.5);

          if (posU <= EXTERIOR_SPLIT_U) {
            const s = posU / EXTERIOR_SPLIT_U;
            const cableY = lowH + s * (jibY - lowH);
            grapple.position.set(K[0] * s, cableY - cradleH, K[2] * s);
            grapple.rotation.z = active ? Math.sin(s * pi * 3) * 0.04 * (1 - s) : 0;
          } else {
            const s = (posU - EXTERIOR_SPLIT_U) / (1 - EXTERIOR_SPLIT_U);
            grapple.position.set(K[0] + L2 * s, jibY - cradleH, E[2]);
            grapple.rotation.z = active ? Math.sin(s * pi * 2) * 0.025 * (1 - s) : 0;
          }
        };
      }
    }

    b.mount(group, 'solid', mats);
    lit.mount(group, 'lit', mats);
    glass.mount(group, 'glass', mats);
    group.userData = {
      island,
      fromTier,
      toTier: fromTier + 1,
      kind,
      conduit,
      baseY: anchors.start.y,
      animateLink,
    };
    animateLink?.(0, false, 0);
    return group;
  } finally {
    activeMaterials = prevMats;
  }
}

export function updateCourseLink(
  group: T.Group | null,
  progress: number,
  active: boolean,
  time: number,
  dimmed = false,
): void {
  group?.userData.animateLink?.(progress, active, time, dimmed);
}

export function createIsland(island: Island, tier: number, materials?: MaterialSet): T.Group {
  const prevMaterials = activeMaterials;
  const mats = materials ?? createMaterialSet();
  activeMaterials = mats;
  try {
    const terrace = new T.Group();
    const deckB = new Batch();
    const deckLit = new Batch(true);
    buildObsidianPlatform(terrace, deckB, deckLit, island, tier, mats);
    deckB.mount(terrace, 'solid', mats);
    deckLit.mount(terrace, 'lit', mats);

    // Apparatus centered cleanly behind the two front counter bays
    const root = new T.Group();
    root.position.set(0, 0, APPARATUS_OFFSET_Z);
    root.scale.setScalar(APPARATUS_SCALE);
    terrace.add(root);

    const rig = { root, b: new Batch(), lit: new Batch(true), glass: new Batch(true) };
    const builders = { chemistry, biology, optics, physics };
    terrace.userData.animate = tier === SUMMIT ? summit(rig, island) : builders[island](rig, tier);
    rig.b.mount(root, 'solid', mats);
    rig.lit.mount(root, 'lit', mats);
    rig.glass.mount(root, 'glass', mats);
    updateInstrument(terrace, .5, 0, 0);
    return terrace;
  } finally {
    activeMaterials = prevMaterials;
  }
}

export function updateInstrument(group: T.Group, value: number, effect: number, time: number): void {
  group.userData.animate?.(value, effect, time);
}
