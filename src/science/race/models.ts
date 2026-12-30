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
  | 'projectile'
  | 'bungee_cable'
  | 'winch_ramp'
  | 'crystal_stairs'
  | 'pipe_stairs'
  | 'lift_gantry'
  | 'garden_stairs'
  | 'helix_bridge'
  | 'hinged_bridge'
  | 'prism_stairs';

// Diagonal 5-tier ascent centered cleanly around the middle tier (tier 2)
// so all 5 levels fit simultaneously on one screen across mobile and desktop.
export const TIER_STEP_X = 2.26;
export const TIER_STEP_Y = 1.30;
export const TIER_STEP_Z = -1.66;

export const PLATFORM_BASE_HALF_W = 1.24;
export const PLATFORM_BASE_HALF_D = 0.94;
export const PLATFORM_TOP_HALF_W = 1.02;
export const PLATFORM_TOP_HALF_D = 0.72;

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

// Physical link layout per island across the 4 stage transitions (0->1 through 3->4).
// Open-space gaps are reserved strictly for projectile game-mechanic transfers.
const COURSE_LINKS: Record<Island, readonly LinkKind[]> = {
  physics: [
    'projectile',     // 0 -> 1: Launch rail (ballistic projectile across open space)
    'projectile',     // 1 -> 2: Flight gate (horizontal projectile flight across open space)
    'bungee_cable',   // 2 -> 3: Bungee line (laser-tensioned chrome pylon suspension cableway)
    'winch_ramp',     // 3 -> 4: Summit winch -> Summit (frosted glass ramp + twin hoist cables)
  ],
  chemistry: [
    'crystal_stairs', // 0 -> 1: Gas source -> Lost mass (frosted crystal stairs + neon rails)
    'pipe_stairs',    // 1 -> 2: Lost mass -> Faster fizz (+ glowing borosilicate CO2 conduit)
    'lift_gantry',    // 2 -> 3: Faster fizz -> Lift work (pneumatic holo-elevator gantry)
    'crystal_stairs', // 3 -> 4: Lift work -> Summit (grand illuminated crystal summit stairs)
  ],
  biology: [
    'garden_stairs',  // 0 -> 1: Dark start -> Lamp array (bioluminescent frosted-glass canopy steps)
    'helix_bridge',   // 1 -> 2: Lamp array -> Iodine screen (double-helix bio-arch bridge)
    'garden_stairs',  // 2 -> 3: Iodine screen -> Starch meter (chloroplast pulse causeway)
    'helix_bridge',   // 3 -> 4: Starch meter -> Summit (grand golden-emerald double-helix arch)
  ],
  optics: [
    'hinged_bridge',  // 0 -> 1: First mirror -> Prism (hinged chrome-gold photonic drawbridge)
    'prism_stairs',   // 1 -> 2: Prism -> Lens rack (7-colour prismatic refraction glass treads)
    'hinged_bridge',  // 2 -> 3: Lens rack -> Beacon (laser relay hinged drawbridge)
    'prism_stairs',   // 3 -> 4: Beacon -> Summit (grand beacon cyan-gold optical stairs)
  ],
};

export function tierPosition(tier: number): T.Vector3 {
  const u = tier - SUMMIT / 2;
  return new T.Vector3(u * TIER_STEP_X, u * TIER_STEP_Y, u * TIER_STEP_Z);
}

export function linkKind(island: Island, fromTier: number): LinkKind {
  return COURSE_LINKS[island][fromTier] ?? 'projectile';
}

export function isPhysicalLink(island: Island, fromTier: number): boolean {
  return fromTier >= 0 && fromTier < SUMMIT && linkKind(island, fromTier) !== 'projectile';
}

export function courseLinks(island: Island): readonly LinkKind[] {
  return COURSE_LINKS[island];
}

// Group physically linked platforms into shared floating clusters so bridges stay
// rigidly bolted while unlinked projectile platforms hover independently in space.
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
  const { start, end } = linkEndpoints(fromTier);
  const dx = end.x - start.x, dz = end.z - start.z;
  const len = Math.hypot(dx, dz) || 1;
  return target.set(end.x + (dx / len) * 0.02, end.y + 1.08, end.z + (dz / len) * 0.02);
}

export function linkSurfacePoint(island: Island, fromTier: number, u: number, target = new T.Vector3()): T.Vector3 {
  const t = T.MathUtils.clamp(u, 0, 1);
  const { start, end } = linkEndpoints(fromTier);
  target.lerpVectors(start, end, t);
  const kind = linkKind(island, fromTier);
  if (kind === 'bungee_cable') {
    target.y -= 0.11 * Math.sin(t * pi);
    target.y += 0.04;
  } else if (kind === 'hinged_bridge' || kind === 'winch_ramp' || kind === 'helix_bridge') {
    target.y += 0.055;
  } else if (kind !== 'projectile') {
    target.y += 0.08;
  }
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
    const gate = tier === 1 ? part(root, [0, 0, 0], s => {
      stand(s, .72, -.04, .94);
      [gold, red, ivory, red, ivory, red].forEach((c, i) => s.rod([.72, 1, .03 + .02 * i],
        [.72, 1, .05 + .02 * i], .40 - .072 * i, c, .40 - .072 * i, 28));
    }) : null;
    if (!gate) {
      b.rod([side(.49), .28, .28], [side(.49), .28, .355], .099, gold);
      lit.ball([side(.49), .28, .36], .078, red);
    }
    return (value, effect) => {
      const kick = Math.sin(effect * pi);
      needle.rotation.z = 1.28 - value * 2.56;
      if (gate) gate.position.x = value * .244 - .114;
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
  // Tier 3: Summit winch drum
  for (const x of [-.51, .51]) {
    stand(b, x, 0, .86);
    b.rod([x, .83, -.29], [x, .83, .29], .16, teal);
  }
  lit.box([0, .08, .28], [.86, .02, .02], aqua);
  const winch = part(root, [0, .86, 0], s => {
    s.rod([-.62, 0, 0], [.62, 0, 0], .24, teal, .24, 20);
    for (const x of [-.46, .46]) s.rod([x - .055, 0, 0], [x + .055, 0, 0], .36, glint, .36, 20);
    for (let i = -4; i <= 4; i++) s.rod([i * .085, 0, 0], [i * .085 + .062, 0, 0], .268, ivory, .268, 18);
    s.rod([.62, 0, 0], [.82, 0, 0], .063, gold);
    s.rod([.82, 0, 0], [.82, .39, 0], .056, gold);
    s.rod([.82, .39, 0], [1.08, .39, 0], .088, red);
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
  const { root, b, glass } = rig;
  if (tier === 1) {
    // Lost mass balance
    b.disk([0, .07, 0], .367, .14, slate, .367, 20, 'metal');
    b.disk([0, .149, 0], .31, .06, glint, .31, 20, 'metal');
    b.rod([0, .15, 0], [0, 1.18, 0], .105, gold, .058);
    b.rod([0, 1.09, 0], [0, 1.09, .11], .161, glint);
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
    const offset = tier === 1 ? -.18 : 0;
    const pot = part(root, [offset, 0, 0], s => plant(s, 0, 0, tier === 0 ? 1.0 : .86));
    stand(b, .765, -.123, 1.505);
    b.rod([.765, 1.505, -.123], [offset, 1.505, -.123], .047, gold);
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
    stand(b, -.84, -.053, 1.426);
    b.rod([-.84, 1.426, -.053], [x, 1.426, 0], .051, gold);
    b.disk([x, 1.313, 0], .171, .286, ivory);
    b.disk([x, 1.181, 0], .183, .083, brass);
    lit.disk([x, 1.12, 0], .15, .047, 0xffee83);
    lit.rod([x, y, 0], [x, 1.12, 0], .026, 0xffed6e);
    const mirror = part(root, [x, y, 0], s => {
      s.box([0, -.051, 0], [.731, .104, .385], gold);
      s.box([0, .011, 0], [.69, .036, .364], 0xc6faff);
      s.ball([0, -.051, .195], .069, brass);
      for (let i = 0; i < 5; i++) s.disk([0, .109 + i * .123, 0], .014, .066, aqua, .014, 6);
    });
    const ray = part(root, [x, y, 0], s => {
      s.rod([0, 0, 0], [0, 1.075, 0], .028, 0xffeb69);
      s.ball([0, 1.075, 0], .066, 0xfffbc2);
    }, 'lit');
    return (value, effect) => {
      const incidence = 90 * value * pi / 180;
      mirror.rotation.z = -incidence;
      ray.rotation.z = -2 * incidence;
      ray.scale.x = 1 + effect;
      ray.scale.y = Math.cos(incidence * 2) < -.39 ? -.39 / Math.cos(incidence * 2) : 1;
    };
  }
  if (tier === 1) {
    // Faceted glass prism with live rainbow dispersion angled slightly forward (clear of L1->L2 stairs!)
    const px = -.24;
    b.disk([px, .08, 0], .58, .16, slate, .34, 20, 'metal');
    b.disk([px, .18, 0], .54, .054, glint, .31, 20, 'metal');
    const corners: P[] = [[px - .58, .213, .21], [px + .58, .213, .21], [px, 1.32, .21]];
    for (let i = 0; i < 3; i++) {
      b.rod(corners[i], corners[(i + 1) % 3], .026, 0xb4faff);
      b.ball(corners[i], .042, glint);
    }
    glass.shape(new T.CylinderGeometry(.68, .68, .42, 3), [px, .59, 0], [1, 1, 1], 0x86ceff,
      rotation([1, 0, 0], -pi / 2));
    lit.rod([px - .76, .68, 0], [px, .68, 0], .040, ivory);
    const rainbow = part(root, [px + .02, .68, 0], s => {
      [0xff2746, 0xff9b32, 0xffe974, lime, aqua, 0x64aaff, violet].forEach((c, i) =>
        s.rod([0, 0, 0], [.88, .36 - i * .115, .18], .018, c, .048, 6));
    }, 'lit');
    return (value, effect) => { rainbow.scale.y = .75 + value * .46 + effect * .15; };
  }
  if (tier === 2) {
    // Optical lens rack
    b.box([0, .092, 0], [1.86, .14, .34], slate, 0, 'metal');
    b.box([0, .174, 0], [1.88, .043, .362], glint, 0, 'metal');
    for (let i = -8; i <= 8; i++) b.box([i * .104, .187, .175], [.018, .019, .055], ink);
    [-.62, 0, .62].forEach((x, i) => {
      stand(b, x, 0, .508);
      b.hoop([x, .852, 0], .303, .032, gold);
      glass.shape(orb, [x, .852, 0], [.299, .299, .066 + .054 * i], 0x87e8ff);
      b.rod([x - .168, .981, .116], [x - .072, 1.047, .089], .016, ivory);
    });
    const mark = part(root, [0, .852, 0], s => s.hoop([0, 0, 0], .375, .024, aqua), 'lit');
    return (value, effect) => { mark.position.x = (value - .5) * 1.24; mark.scale.setScalar(1 + effect * .12); };
  }
  // Tier 3: Coastal/Orbital Lighthouse Beacon + sliding converging lens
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
  const lens = part(root, [-.623, 0, 0], s => {
    stand(s, 0, 0, .933);
    s.hoop([0, 1.213, 0], .255, .042, gold);
    s.shape(orb, [0, 1.213, 0], [.205, .205, .073], aqua);
  });
  const beam = part(root, [x, 1.211, 0], s => s.rod([0, 0, 0], [1, 0, 0], .082, 0xffec75, .231), 'glass');
  return (value, effect, time) => {
    lens.position.x = -.91 + .54 * value;
    beam.rotation.y = .66 * Math.sin(time) + effect * pi;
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

// Shared obsidian-chrome landing thresholds bolted seamlessly onto both connected decks.
function landingThresholds(b: Batch, lit: Batch, L: number, H: number, accent: number, width = .56) {
  b.box([0, .014, -.01], [width, .026, .15], slate, 0, 'metal');
  b.box([0, .028, -.01], [width - .06, .009, .11], glint, 0, 'metal');
  lit.box([0, .034, .032], [width - .12, .008, .020], accent);
  b.box([0, H + .014, L + .01], [width, .026, .15], slate, 0, 'metal');
  b.box([0, H + .028, L + .01], [width - .06, .009, .11], glint, 0, 'metal');
  lit.box([0, H + .034, L - .032], [width - .12, .008, .020], accent);
}

// Sleek chrome & gold stanchion handrails flanking an inclined bridge or staircase.
function sideRailings(b: Batch, L: number, H: number, halfW: number, postH = .30, posts = 4) {
  for (const sx of [-1, 1]) {
    const x = sx * halfW;
    b.rod([x, postH, 0], [x, H + postH, L], .019, glint, .019, 8);
    b.rod([x, postH * .52, 0], [x, H + postH * .52, L], .010, gold, .010, 6);
    for (let i = 0; i <= posts; i++) {
      const k = i / posts;
      const y = k * H, z = k * L;
      const isEnd = i === 0 || i === posts;
      b.rod([x, y, z], [x, y + postH + (isEnd ? .028 : 0), z], isEnd ? .024 : .015, isEnd ? slate : gold, undefined, 8);
      if (isEnd) b.ball([x, y + postH + .046, z], .034, glint);
    }
  }
}

// Translucent frosted-glass or prismatic stepped treads with glowing LED side stringers.
function steppedRun(
  b: Batch,
  glass: Batch,
  lit: Batch,
  L: number,
  H: number,
  opts: {
    steps?: number;
    width?: number;
    treadColour: number | number[];
    riserColour: number;
    nosingColour?: number;
    glowColour?: number;
    stringerColour?: number;
  },
) {
  const steps = opts.steps ?? 7;
  const width = opts.width ?? .48;
  const hw = width / 2 + .03;
  const treadDepth = (L / steps) * 1.18;
  const stepRise = H / steps;
  const pitch = Math.atan2(H, L);
  const slopeLen = Math.hypot(L, H);
  const incline = xTurn(-pitch);

  for (const sx of [-1, 1]) {
    b.boxQ([sx * hw, H * .5 - .045, L * .5], [.042, .11, slopeLen + .08], opts.stringerColour ?? slate, incline, 'metal');
    if (opts.glowColour !== undefined) {
      lit.boxQ([sx * (hw + .022), H * .5 - .045, L * .5], [.012, .020, slopeLen], opts.glowColour, incline);
    }
  }

  for (let i = 0; i < steps; i++) {
    const k = (i + .5) / steps;
    const y = (i + 1) * stepRise;
    const z = k * L;
    const colour = Array.isArray(opts.treadColour) ? opts.treadColour[i % opts.treadColour.length] : opts.treadColour;
    b.box([0, y - stepRise * .42, z], [width - .02, stepRise * .76, treadDepth * .74], opts.riserColour, 0, 'satin');
    b.box([0, y - .018, z], [width, .030, treadDepth], colour, 0, 'satin');
    glass.box([0, y + .004, z], [width + .012, .026, treadDepth + .01], colour);
    lit.box([0, y + .014, z - treadDepth * .45], [width - .04, .010, .018], opts.nosingColour ?? aqua);
  }
}

type LinkMotion = (progress: number, active: boolean, time: number) => void;

// Builds a themed, inventive physical 3D link between `fromTier` and `fromTier + 1`,
// or returns `null` when the transition uses an open-space projectile mechanic.
export function createCourseLink(island: Island, fromTier: number, materials?: MaterialSet): T.Group | null {
  if (!isPhysicalLink(island, fromTier)) return null;
  const kind = linkKind(island, fromTier);
  const { start, end } = linkEndpoints(fromTier);
  const dx = end.x - start.x, H = end.y - start.y, dz = end.z - start.z;
  const L = Math.hypot(dx, dz);
  const pitch = Math.atan2(H, L);
  const slopeLen = Math.hypot(L, H);
  const incline = xTurn(-pitch);
  // Viewer-facing flank in local bridge space (+Z = start->end)
  const frontSide = -1;
  const hw = .27;

  const group = new T.Group();
  group.name = `course-link-${island}-${fromTier}-${fromTier + 1}-${kind}`;
  group.position.copy(start);
  group.rotation.y = Math.atan2(dx, dz);
  group.userData = { island, fromTier, toTier: fromTier + 1, kind };

  const b = new Batch();
  const lit = new Batch(true);
  const glass = new Batch(true);
  const prevMats = activeMaterials;
  const mats = materials ?? createMaterialSet();
  activeMaterials = mats;
  let animateLink: LinkMotion | undefined;

  try {
    if (kind === 'bungee_cable') {
      // Physics 2->3: Sweeping laser-tensioned chrome pylon bungee suspension cableway with spaced floating hover-pods
      const pylonH = 1.08;
      landingThresholds(b, lit, L, H, aqua, .56);
      for (const sx of [-1, 1]) {
        const x = sx * hw;
        b.rod([x, -.14, -.02], [x, pylonH, -.02], .034, slate, .026, 10, 'metal');
        b.ball([x, pylonH + .032, -.02], .048, glint, 'metal');
        b.rod([x, H - .14, L + .02], [x, H + pylonH, L + .02], .034, slate, .026, 10, 'metal');
        b.ball([x, H + pylonH + .032, L + .02], .048, glint, 'metal');
        const upperPts: P[] = [];
        const lowerPts: P[] = [];
        for (let i = 0; i <= 12; i++) {
          const k = i / 12;
          const sag = Math.sin(k * pi);
          upperPts.push([x, k * H + pylonH - .02 - sag * .22, k * L]);
          lowerPts.push([x, k * H - sag * .14, k * L]);
        }
        b.curve(upperPts, .020, glint, 22, 'metal');
        lit.curve(lowerPts, .016, 0xfbbf24, 22);
        for (let i = 1; i < 6; i++) {
          const k = i / 6;
          const sag = Math.sin(k * pi);
          b.rod([x, k * H - sag * .14, k * L], [x, k * H + pylonH - .02 - sag * .22, k * L], .010, copper, .010, 6);
        }
      }
      // 5 spaced glowing hover-slat stepping pods (clear gaps show space underneath, unmistakably a cableway!)
      for (let i = 0; i < 5; i++) {
        const k = (i + .5) / 5;
        const sag = Math.sin(k * pi);
        const y = k * H - sag * .14;
        const z = k * L;
        b.box([0, y, z], [.46, .026, .11], teal, 0, 'satin');
        glass.box([0, y + .018, z], [.48, .018, .115], aqua);
        lit.box([0, y + .022, z], [.38, .009, .022], aqua);
      }
      b.rod([-hw, pylonH, -.02], [hw, pylonH, -.02], .022, gold, .022, 8);
      b.rod([-hw, H + pylonH, L + .02], [hw, H + pylonH, L + .02], .024, gold, .024, 8);
      b.hoop([0, H + pylonH - .02, L + .02], .052, .015, glint, false);
      lit.ball([0, H + pylonH, L + .02], .038, aqua);

      // Animated overhead cableway trolley gliding along the top catenary
      const trolley = part(group, [0, pylonH, 0], s => {
        s.box([0, 0, 0], [hw * 1.9, .036, .07], 0xfde047);
        s.ball([0, -.045, 0], .042, aqua);
      }, 'lit');
      animateLink = (progress, active, time) => {
        const u = active ? progress : (time * 0.24) % 1;
        const sag = Math.sin(u * pi);
        trolley.position.set(0, u * H + pylonH - .02 - sag * .22, u * L);
        trolley.scale.setScalar(active ? 1.25 : 0.78);
      };
    } else if (kind === 'winch_ramp') {
      // Physics 3->4: Inclined frosted-glass summit winch ramp + twin hoist cables & gold sheaves
      const pulleySpin = rotation([0, 1, 0], pi / 2);
      landingThresholds(b, lit, L, H, 0xfbbf24, .56);
      b.boxQ([0, H * .5 - .04, L * .5], [.48, .068, slopeLen + .08], ink, incline, 'satin');
      glass.boxQ([0, H * .5 + .008, L * .5], [.46, .032, slopeLen + .04], 0x7aeae8, incline);
      for (const sx of [-1, 1]) {
        b.boxQ([sx * hw, H * .5 - .02, L * .5], [.046, .12, slopeLen + .08], slate, incline, 'metal');
        lit.boxQ([sx * (hw + .024), H * .5 - .02, L * .5], [.012, .022, slopeLen], 0xfbbf24, incline);
        b.rod([sx * hw, H, L + .02], [sx * hw, H + .54, L + .02], .032, slate, .026, 10, 'metal');
        b.shape(new T.TorusGeometry(.070, .020, 8, 20), [sx * hw, H + .46, L + .02], [1, 1, 1], glint, pulleySpin, 'metal');
        b.ball([sx * hw, H + .58, L + .02], .036, glint);
        b.rod([sx * hw, .34, 0], [sx * hw, H + .46, L + .02], .015, ivory, .015, 8, 'satin');
        b.rod([sx * hw, .18, 0], [sx * hw, H + .20, L], .013, gold, .013, 8);
        b.rod([sx * hw, 0, 0], [sx * hw, .36, 0], .024, slate, .020, 8, 'metal');
        b.ball([sx * hw, .38, 0], .034, glint);
      }
      for (let i = 0; i < 8; i++) {
        const k = (i + .5) / 8;
        b.boxQ([0, k * H + .026, k * L], [.42, .020, .048], i % 2 ? glint : slate, incline, 'metal');
        if (i % 2 === 0) lit.boxQ([0, k * H + .038, k * L], [.36, .008, .016], aqua, incline);
      }
      // Animated glowing motorized hoist bar pulling up the winch ramp
      const shuttle = part(group, [0, .04, 0], s => {
        s.box([0, 0, 0], [.52, .028, .065], 0xfde047);
      }, 'lit');
      shuttle.quaternion.copy(incline);
      animateLink = (progress, active, time) => {
        const u = active ? progress : (time * 0.28) % 1;
        shuttle.position.set(0, u * H + .055, u * L);
        shuttle.scale.setScalar(active ? 1.15 : 0.72);
      };
    } else if (kind === 'crystal_stairs' || kind === 'pipe_stairs' || kind === 'lift_gantry') {
      // Chemistry 0->4: Frosted crystalline stairways, glowing borosilicate CO2 pipe, pneumatic elevator gantry
      const isGrand = fromTier === SUMMIT - 1;
      landingThresholds(b, lit, L, H, isGrand ? 0xfbbf24 : 0xd8b4fe, .56);
      steppedRun(b, glass, lit, L, H, {
        width: .48,
        treadColour: isGrand ? 0x67e8f9 : 0x5c86d6,
        riserColour: 0x16243d,
        nosingColour: isGrand ? 0xfbbf24 : 0xd8b4fe,
        glowColour: isGrand ? 0xfbbf24 : 0xc084fc,
      });
      sideRailings(b, L, H, hw, isGrand ? .38 : .30, 4);
      for (const [y0, z0] of [[-.14, .10], [H - .14, L - .10]] as [number, number][]) {
        for (const sx of [-1, 1]) {
          b.rock([sx * .23, y0, z0], [.09, .08, .09], slate, sx * .4, 'metal');
          b.rod([sx * .24, y0, z0], [sx * .28, y0 + .18, z0], .038, violet, .008, 5, 'satin');
          lit.rod([sx * .26, y0 + .02, z0 + .03], [sx * .27, y0 + .13, z0 + .04], .018, 0xf0abfc, .005, 5);
        }
      }
      const px = frontSide * (hw + .075);
      if (kind === 'pipe_stairs' || kind === 'lift_gantry') {
        const pipePts: P[] = [
          [px, .20, .02],
          [px + frontSide * .04, H * .28 + .25, L * .25],
          [px + frontSide * .05, H * .68 + .27, L * .72],
          [px, H + .20, L - .02],
        ];
        glass.curve(pipePts, .052, 0xc9f6ff, 22);
        lit.curve(pipePts, .018, fromTier % 2 ? 0xf472b6 : aqua, 20);
        for (let i = 0; i <= 3; i++) {
          const k = i / 3;
          const py = k * H + .21 + (i === 1 || i === 2 ? .04 : 0);
          const pz = k * L;
          const collarX = px + (i === 1 || i === 2 ? frontSide * .045 : 0);
          b.rod([frontSide * hw, k * H + .06, pz], [collarX, py, pz], .014, slate, .014, 8, 'metal');
          b.shape(new T.TorusGeometry(.058, .012, 6, 18), [collarX, py, pz], [1, 1, 1], glint, incline, 'metal');
        }
      }
      if (kind === 'lift_gantry') {
        const gantryH = 1.44;
        for (const sx of [-1, 1]) {
          const x = sx * (hw + .03);
          b.rod([x, H * .5 - .16, L * .5], [x, H * .5 + gantryH, L * .5], .028, gold, .028, 10);
          glass.rod([x, H * .5 - .05, L * .5], [x, H * .5 + gantryH - .06, L * .5], .048, aqua, .048, 10);
          b.ball([x, H * .5 + gantryH + .032, L * .5], .042, glint);
        }
        b.rod([-hw - .03, H * .5 + gantryH, L * .5], [hw + .03, H * .5 + gantryH, L * .5], .022, slate, .022, 8, 'metal');
        lit.box([0, H * .5 + gantryH, L * .5], [hw * 1.8, .018, .018], aqua);

        // Inventive animated frosted-glass pneumatic hover-elevator carriage riding inside the gantry!
        const carriage = part(group, [0, .10, 0], s => {
          s.box([0, 0, 0], [.52, .036, .34], 0x4deeea);
          s.hoop([0, -.02, 0], .22, .014, 0xfbbf24, true);
        }, 'lit');
        animateLink = (progress, active, time) => {
          const u = active ? progress : 0.5 + 0.35 * Math.sin(time * 0.9);
          const lift = active ? Math.sin(u * pi) * 0.20 : 0.04;
          carriage.position.set(0, u * H + 0.06 + lift, u * L);
          carriage.scale.setScalar(active ? 1.05 : 0.72);
        };
      } else {
        // Pressurized luminous CO2 / crystal surge orb racing up the pipe or crystal rail
        const pulse = part(group, [px, .22, 0], s => {
          s.ball([0, 0, 0], .046, isGrand ? 0xfde047 : 0xf0abfc);
        }, 'lit');
        animateLink = (progress, active, time) => {
          const u = active ? progress : (time * 0.38 + fromTier * 0.25) % 1;
          const xPos = kind === 'pipe_stairs' ? px + frontSide * Math.sin(u * pi) * .045 : frontSide * (hw + .02);
          pulse.position.set(xPos, u * H + .22 + Math.sin(u * pi) * .04, u * L);
          pulse.scale.setScalar(active ? 1.45 : 0.85);
        };
      }
      if (isGrand) {
        for (const sx of [-1, 1]) {
          b.rod([sx * hw, H, L + .02], [sx * hw, H + .58, L + .02], .032, gold, .026, 10);
          lit.rock([sx * hw, H + .66, L + .02], [.056, .10, .056], 0xfbbf24);
        }
      }
    } else if (kind === 'garden_stairs') {
      // Biology 0->1 & 2->3: Bioluminescent frosted emerald-glass conservatory steps + glowing vine rail
      landingThresholds(b, lit, L, H, 0x34d399, .56);
      steppedRun(b, glass, lit, L, H, {
        width: .48,
        treadColour: 0x2dd4bf,
        riserColour: 0x13332e,
        nosingColour: 0x6ee7b7,
        glowColour: 0x34d399,
        stringerColour: slate,
      });
      sideRailings(b, L, H, hw, .30, 4);
      const archPts: P[] = [];
      for (let i = 0; i <= 8; i++) {
        const k = i / 8;
        archPts.push([0, k * H - .20 + Math.sin(k * pi) * .12, k * L]);
      }
      b.curve(archPts, .085, slate, 16, 'metal');
      const vx = frontSide * (hw + .025);
      const vinePts: P[] = [];
      for (let i = 0; i <= 12; i++) {
        const k = i / 12;
        vinePts.push([vx + Math.sin(k * tau * 2) * .028, k * H + .20 + Math.cos(k * tau * 2) * .036, k * L]);
      }
      lit.curve(vinePts, .016, 0x34d399, 24);
      for (let i = 1; i <= 5; i++) {
        const k = i / 6;
        lit.ball([vx + frontSide * .040, k * H + .24, k * L], .026, i % 2 ? 0x6ee7b7 : 0xfef08a);
      }
      const spore = part(group, [vx, .22, 0], s => s.ball([0, 0, 0], .048, 0xfef08a), 'lit');
      animateLink = (progress, active, time) => {
        const u = active ? progress : (time * 0.34 + fromTier * 0.3) % 1;
        spore.position.set(vx + Math.sin(u * tau * 2) * .032, u * H + .22 + Math.cos(u * tau * 2) * .036, u * L);
        spore.scale.setScalar(active ? 1.45 : 0.82);
      };
    } else if (kind === 'helix_bridge') {
      // Biology 1->2 & 3->4: Inventive glowing Double-Helix Bio-Arch Bridge over frosted cyan-emerald glass!
      const isGrand = fromTier === SUMMIT - 1;
      const strandA = isGrand ? 0xfbbf24 : 0x34d399;
      const strandB = 0x4deeea;
      landingThresholds(b, lit, L, H, strandA, .56);

      b.boxQ([0, H * .5 - .04, L * .5], [.48, .054, slopeLen + .08], teal, incline, 'satin');
      glass.boxQ([0, H * .5 + .008, L * .5], [.48, .032, slopeLen + .04], 0x5eead4, incline);
      for (let i = 0; i < 7; i++) {
        const k = (i + .5) / 7;
        lit.boxQ([0, k * H + .024, k * L], [.38, .009, .018], strandB, incline);
      }
      for (const sx of [-1, 1]) {
        b.boxQ([sx * hw, H * .5 - .015, L * .5], [.044, .10, slopeLen + .08], slate, incline, 'metal');
        lit.boxQ([sx * (hw + .024), H * .5 - .015, L * .5], [.010, .018, slopeLen], strandA, incline);
      }

      // Twin intertwined overhead DNA-inspired glowing helical strands arching safely above counter headroom
      const ptsA: P[] = [];
      const ptsB: P[] = [];
      const samples = 20;
      const helixArchY = 0.96;
      const rX = hw + 0.03;
      for (let i = 0; i <= samples; i++) {
        const k = i / samples;
        const arch = Math.sin(k * pi);
        const twist = k * tau * 1.5;
        const baseY = k * H + 0.22 + arch * helixArchY;
        const z = k * L;
        ptsA.push([Math.cos(twist) * rX, baseY + Math.sin(twist) * 0.14 * arch, z]);
        ptsB.push([Math.cos(twist + pi) * rX, baseY + Math.sin(twist + pi) * 0.14 * arch, z]);
      }
      lit.curve(ptsA, .018, strandA, 28);
      lit.curve(ptsB, .018, strandB, 28);
      for (let i = 4; i <= samples - 4; i += 2) {
        lit.rod(ptsA[i], ptsB[i], .010, i % 4 === 0 ? 0xfef08a : 0xa5f3fc, .010, 6);
        lit.ball(ptsA[i], .024, strandA);
        lit.ball(ptsB[i], .024, strandB);
      }
      for (const sx of [-1, 1]) {
        b.rod([sx * rX, 0, 0], [sx * rX, .24, 0], .020, slate, .018, 8, 'metal');
        b.rod([sx * rX, H, L], [sx * rX, H + .24, L], .020, slate, .018, 8, 'metal');
      }

      // Animated twin bioluminescent DNA pulse orbs spiraling along the double helix!
      const orbA = part(group, [rX, .24, 0], s => s.ball([0, 0, 0], .052, 0xfef08a), 'lit');
      const orbB = part(group, [-rX, .24, 0], s => s.ball([0, 0, 0], .052, strandB), 'lit');
      animateLink = (progress, active, time) => {
        const u = active ? progress : (time * 0.30 + fromTier * 0.2) % 1;
        const arch = Math.sin(u * pi);
        const twist = u * tau * 1.5;
        const baseY = u * H + 0.22 + arch * helixArchY;
        const z = u * L;
        orbA.position.set(Math.cos(twist) * rX, baseY + Math.sin(twist) * 0.14 * arch, z);
        orbB.position.set(Math.cos(twist + pi) * rX, baseY + Math.sin(twist + pi) * 0.14 * arch, z);
        const sc = active ? 1.45 : 0.80;
        orbA.scale.setScalar(sc);
        orbB.scale.setScalar(sc);
      };
    } else if (kind === 'hinged_bridge') {
      // Optics 0->1 & 2->3: Riveted obsidian-gold hinged frosted-cyan-glass photonic drawbridge
      landingThresholds(b, lit, L, H, 0x38bdf8, .56);
      b.rod([-hw - .02, .04, .01], [hw + .02, .04, .01], .054, slate, .054, 16, 'metal');
      for (const sx of [-.22, -.075, .075, .22]) {
        b.rod([sx - .032, .04, .01], [sx + .032, .04, .01], .068, glint, .068, 16, 'metal');
      }
      b.boxQ([0, H * .5 - .05, L * .5], [.48, .062, slopeLen + .06], slate, incline, 'metal');
      b.boxQ([0, H * .5 - .004, L * .5], [.44, .028, slopeLen + .03], 0x166d8c, incline, 'satin');
      glass.boxQ([0, H * .5 + .018, L * .5], [.46, .030, slopeLen + .04], 0x7ef2ff, incline);
      for (const sx of [-1, 1]) {
        b.boxQ([sx * hw, H * .5 - .01, L * .5], [.046, .11, slopeLen + .08], gold, incline, 'metal');
        b.boxQ([sx * hw, H * .5 + .052, L * .5], [.028, .018, slopeLen + .04], glint, incline, 'metal');
      }
      for (let i = 0; i < 8; i++) {
        const k = (i + .5) / 8;
        b.boxQ([0, k * H + .024, k * L], [.48, .018, .026], i % 2 ? glint : slate, incline, 'metal');
        for (const sx of [-1, 1]) b.ball([sx * hw, k * H + .044, k * L], .016, glint);
      }
      sideRailings(b, L, H, hw, .24, 3);
      const rx = frontSide * (hw + .036);
      lit.rod([rx, .14, 0], [rx, H + .14, L], .018, 0xfde047, .018, 8);
      lit.ball([rx, .14, 0], .032, 0xfffbeb);
      lit.ball([rx, H + .14, L], .032, 0xfffbeb);

      // Animated photonic laser pulse racing smoothly along the optical relay rail!
      const photon = part(group, [rx, .14, 0], s => {
        s.ball([0, 0, 0], .055, 0xfffbeb);
        s.hoop([0, 0, 0], .085, .012, 0x38bdf8, false);
      }, 'lit');
      animateLink = (progress, active, time) => {
        const u = active ? progress : (time * 0.44 + fromTier * 0.35) % 1;
        photon.position.set(rx, u * H + .14, u * L);
        photon.scale.setScalar(active ? 1.45 : 0.78);
      };
    } else {
      // Optics 1->2 & 3->4: 7-colour prismatic glass refraction stairs & grand summit optical ascent
      const isGrand = fromTier === SUMMIT - 1;
      landingThresholds(b, lit, L, H, isGrand ? 0xfbbf24 : 0x38bdf8, .56);
      const rainbow = [0xff4b5c, 0xff9b32, 0xfde047, 0x34d399, 0x38bdf8, 0x6366f1, 0xc084fc];
      const beaconGrad = [0x38bdf8, 0x4deeea, 0x7aeae8, 0xa5f3fc, 0xfef08a, 0xfde047, 0xfbbf24];
      steppedRun(b, glass, lit, L, H, {
        width: .48,
        treadColour: isGrand ? beaconGrad : rainbow,
        riserColour: 0x101d30,
        nosingColour: isGrand ? 0xfbbf24 : 0xffffff,
        glowColour: isGrand ? 0xfbbf24 : 0x38bdf8,
      });
      sideRailings(b, L, H, hw, isGrand ? .38 : .30, 4);
      const rx = frontSide * (hw + .036);
      lit.rod([rx, .16, 0], [rx, H + .16, L], .016, isGrand ? 0xfbbf24 : 0xfde047, .016, 8);
      if (isGrand) {
        for (const sx of [-1, 1]) {
          b.rod([sx * hw, H, L + .02], [sx * hw, H + .54, L + .02], .028, gold, .024, 10);
          lit.ball([sx * hw, H + .58, L + .02], .044, 0xfef08a);
        }
      }
      // Animated prismatic light pulse gliding along the optical stair rail
      const photon = part(group, [rx, .16, 0], s => {
        s.ball([0, 0, 0], .052, isGrand ? 0xfef08a : 0x38bdf8);
      }, 'lit');
      animateLink = (progress, active, time) => {
        const u = active ? progress : (time * 0.42 + fromTier * 0.25) % 1;
        photon.position.set(rx, u * H + .16, u * L);
        photon.scale.setScalar(active ? 1.5 : 0.8);
      };
    }

    b.mount(group, 'solid', mats);
    lit.mount(group, 'lit', mats);
    glass.mount(group, 'glass', mats);
    group.userData.animateLink = animateLink;
    animateLink?.(0, false, 0);
    return group;
  } finally {
    activeMaterials = prevMats;
  }
}

export function updateCourseLink(group: T.Group | null, progress: number, active: boolean, time: number): void {
  group?.userData.animateLink?.(progress, active, time);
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
    root.position.set(0, 0, -0.20);
    root.scale.setScalar(0.74);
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
