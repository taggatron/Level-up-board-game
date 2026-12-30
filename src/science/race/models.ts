import * as T from 'three';
import { SUMMIT, type Island } from '../ascent';

type P = [number, number, number];
type Motion = (value: number, effect: number, time: number) => void;
type SolidFinish = 'matte' | 'satin' | 'metal';
type Finish = SolidFinish | 'glass' | 'lit';

export type MaterialSet = Record<Finish, T.Material>;

export type LinkKind =
  | 'projectile'
  | 'bungee_cable'
  | 'truss_stairs'
  | 'conduit_stairs'
  | 'winch_ramp'
  | 'crystal_stairs'
  | 'pipe_stairs'
  | 'lift_gantry'
  | 'garden_stairs'
  | 'hinged_bridge'
  | 'optical_stairs';

export const TIER_STEP_X = 1.78;
export const TIER_STEP_Y = 1.23;
export const TIER_STEP_Z = -2.08;

const pi = Math.PI, tau = 2 * pi;
const gold = 0xf4b644, brass = 0xc57d34, glint = 0xffe28a, ivory = 0xfff0d6;
const teal = 0x0b7b84, ink = 0x183848, aqua = 0x4cf6ee, red = 0xfb4934, pink = 0xff4192;
const violet = 0xb860ef, green = 0x5fb638, lime = 0xb7e44f, stone = 0xd9cbb3, copper = 0xf56d3b;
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

const METAL_TINTS = new Set([gold, brass, glint, copper, 0xff6134]);
const MATTE_TINTS = new Set([
  0x2b4353, 0x384855, 0x26313f, 0x48596b, 0x35404a,
  0x457035, green, lime, 0x4dbb45, 0x9dda35, 0xc5572f, 0xf59853, 0x532c21, stone,
]);

function classifySolid(tint: number): SolidFinish {
  if (METAL_TINTS.has(tint)) return 'metal';
  if (MATTE_TINTS.has(tint)) return 'matte';
  return 'satin';
}

export function createMaterialSet(useClearcoat = true): MaterialSet {
  return {
    matte: new T.MeshStandardMaterial({
      vertexColors: true, roughness: 0.86, metalness: 0.04, envMapIntensity: 0.52,
    }),
    satin: new T.MeshStandardMaterial({
      vertexColors: true, roughness: 0.36, metalness: 0.12, envMapIntensity: 0.88,
    }),
    metal: new T.MeshStandardMaterial({
      vertexColors: true, roughness: 0.25, metalness: 0.82, envMapIntensity: 1.32,
    }),
    glass: useClearcoat
      ? new T.MeshPhysicalMaterial({
          vertexColors: true, roughness: 0.12, metalness: 0.04, clearcoat: 1.0, clearcoatRoughness: 0.08,
          transparent: true, opacity: 0.38, depthWrite: false, envMapIntensity: 1.35,
        })
      : new T.MeshStandardMaterial({
          vertexColors: true, roughness: 0.16, metalness: 0.08,
          transparent: true, opacity: 0.42, depthWrite: false, envMapIntensity: 1.15,
        }),
    lit: new T.MeshBasicMaterial({ vertexColors: true }),
  };
}

// Physical link layout per island across the 7 stage transitions (0->1 through 6->7).
// Open-air gaps are reserved strictly for projectile game-mechanic transfers.
const COURSE_LINKS: Record<Island, readonly LinkKind[]> = {
  physics: [
    'projectile',     // 0 -> 1: Launch rail (ballistic projectile across open sky)
    'projectile',     // 1 -> 2: Flight gate (horizontal projectile flight across open sky)
    'bungee_cable',   // 2 -> 3: Bungee line (tensioned brass-pylon suspension cableway)
    'truss_stairs',   // 3 -> 4: Spring test -> Rest point (brass-truss & cyan-glass skyway)
    'truss_stairs',   // 4 -> 5: Rest point -> Elastic store (brass-truss & cyan-glass skyway)
    'conduit_stairs', // 5 -> 6: Elastic store -> Summit winch (truss stairs + tension conduit)
    'winch_ramp',     // 6 -> 7: Summit winch -> Summit (inclined winch ramp + twin hoist cables)
  ],
  chemistry: [
    'crystal_stairs', // 0 -> 1: Gas source -> Lost mass
    'pipe_stairs',    // 1 -> 2: Lost mass -> Faster fizz (+ borosilicate gas conduit)
    'pipe_stairs',    // 2 -> 3: Faster fizz -> Gas collector (+ borosilicate gas conduit)
    'pipe_stairs',    // 3 -> 4: Gas collector -> Gas check (+ borosilicate gas conduit)
    'pipe_stairs',    // 4 -> 5: Gas check -> Piston force (+ borosilicate gas conduit)
    'lift_gantry',    // 5 -> 6: Piston force -> Lift work (pneumatic gantry + feeder tube)
    'crystal_stairs', // 6 -> 7: Lift work -> Summit (grand crystal-brass summit stairs)
  ],
  biology: [
    'garden_stairs',  // 0 -> 1
    'garden_stairs',  // 1 -> 2
    'garden_stairs',  // 2 -> 3
    'garden_stairs',  // 3 -> 4
    'garden_stairs',  // 4 -> 5
    'garden_stairs',  // 5 -> 6
    'garden_stairs',  // 6 -> 7 (grand summit garden stairs)
  ],
  optics: [
    'hinged_bridge',  // 0 -> 1: First mirror -> Ray relay (hinged brass & glass drawbridge)
    'optical_stairs', // 1 -> 2: Ray relay -> Periscope (stepped glass causeway + light rail)
    'hinged_bridge',  // 2 -> 3: Periscope -> Prism (hinged brass & glass drawbridge)
    'optical_stairs', // 3 -> 4: Prism -> Lens rack (prismatic 7-colour glass treads)
    'optical_stairs', // 4 -> 5: Lens rack -> Focal point (optical-bench rail stairs)
    'hinged_bridge',  // 5 -> 6: Focal point -> Beacon (lighthouse hinged drawbridge)
    'optical_stairs', // 6 -> 7: Beacon -> Summit (coastal carved-stone & brass-stanchion stairs)
  ],
};

export function tierPosition(tier: number): T.Vector3 {
  return new T.Vector3((tier % 2 ? 1 : -1) * TIER_STEP_X, tier * TIER_STEP_Y, tier * TIER_STEP_Z);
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

// Group physically linked decks into shared clusters so bridges stay bolted
// during gentle floating motion while unlinked projectile decks float freely.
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
  const side = fromTier % 2 === 0 ? 1 : -1;
  const a = tierPosition(fromTier);
  const b = tierPosition(fromTier + 1);
  // Seated well inside each elliptical rim (rx=1.58, rz=1.13) so even the outer
  // corners of widened bridges (±0.39) anchor solidly on the decks, clear of both
  // counter landing pads (±0.48, +0.54) and every stage apparatus.
  const start = new T.Vector3(a.x + side * 1.20, a.y, a.z - 0.46);
  const end = new T.Vector3(b.x - side * 1.20, b.y, b.z + 0.46);
  return { start, end, side };
}

export function linkFrame(fromTier: number) {
  const { start, end, side } = linkEndpoints(fromTier);
  const dx = end.x - start.x, rise = end.y - start.y, dz = end.z - start.z;
  const length = Math.hypot(dx, dz);
  const pitch = Math.atan2(rise, length);
  // Yaw that turns a counter's +Z front face toward the viewer-facing side of the
  // bridge while aligning its base along the span (so Red's narrow depth fits cleanly).
  const frontYaw = side * Math.atan2(-dz, Math.abs(dx));
  return { start, end, side, length, rise, pitch, frontYaw };
}

export function bungeeAnchorPoint(fromTier: number, target = new T.Vector3()): T.Vector3 {
  const { start, end } = linkEndpoints(fromTier);
  const dx = end.x - start.x, dz = end.z - start.z;
  const len = Math.hypot(dx, dz) || 1;
  // Matches the top brass crossbar of the upper bungee pylon (local [0, H + 1.06, L + 0.02]).
  return target.set(end.x + (dx / len) * 0.02, end.y + 1.06, end.z + (dz / len) * 0.02);
}

export function linkSurfacePoint(island: Island, fromTier: number, u: number, target = new T.Vector3()): T.Vector3 {
  const t = T.MathUtils.clamp(u, 0, 1);
  const { start, end } = linkEndpoints(fromTier);
  target.lerpVectors(start, end, t);
  const kind = linkKind(island, fromTier);
  if (kind === 'bungee_cable') {
    target.y -= 0.12 * Math.sin(t * pi);
    target.y += 0.04;
  } else if (kind === 'hinged_bridge' || kind === 'winch_ramp') {
    target.y += 0.055;
  } else if (kind !== 'projectile') {
    target.y += 0.085;
  }
  return target;
}

interface Bucket {
  positions: number[];
  normals: number[];
  colours: number[];
  indices: number[];
}

const emptyBucket = (): Bucket => ({ positions: [], normals: [], colours: [], indices: [] });

// Bake transforms and vertex paint into indexed buffers split by PBR surface finish
// (matte stone/foliage, satin ceramics, brushed brass/metal) so each static assembly
// needs at most 3 draw calls while preserving tactile physical materials.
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
  // Interpolate from a dark centre back to the deck colour at the rim.
  // The shadow stays in the terrain batch and needs no texture or shadow map.
  contactShade(tint: number) {
    const bucket = this.buckets.satin;
    const start = bucket.colours.length;
    this.shape(new T.CircleGeometry(1, 32), [0, .002, .07], [1.22, .68, 1], tint, rotation([1, 0, 0], -pi / 2), 'satin');
    for (let i = 0; i < 3; i++) bucket.colours[start + i] *= .22;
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

function frond(b: Batch, p: P, length: number, angle: number, c: number) {
  const [x, y, z] = p;
  b.rock([x + Math.sin(angle) * length / 2, y + Math.cos(angle) * length / 2, z],
    [length * .22, length * .61, length * .12], c, -angle, 'matte');
}

function terrain(b: Batch, lit: Batch, glass: Batch, island: Island, tier: number) {
  let seed = 3518 + tier * 37;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const tint = { physics: 0x11848b, chemistry: 0x3b5fa3, biology: 0x1f8e67, optics: 0x197dac }[island];
  const edge = { physics: aqua, chemistry: 0xfb8ff8, biology: 0xaff55a, optics: 0x82dbff }[island];
  // The apparatus has its own origin 0.35 behind the centre of the deck.
  const deck = (s: Batch, h: number, thickness: number, width: number, c: number) =>
    s.disk([0, h, .35], width, thickness, c, width * .715, 40);
  deck(b, -.172, .048, 1.55, brass);
  deck(b, -.148, .024, 1.575, glint);
  deck(b, -.091, .105, 1.55, tint);
  deck(glass, -.091, .112, 1.572, edge);
  deck(lit, -.103, .022, 1.566, edge);
  deck(b, -.034, .043, 1.58, gold);
  deck(b, -.015, .018, 1.568, glint);
  deck(b, -.009, .018, 1.51, tint);
  b.contactShade(tint);
  for (const x of [-.48, .48]) {
    b.disk([x, .003, .89], .298, .006, teal);
    b.hoop([x, .01, .89], .298, .013, glint, true);
    b.hoop([x, .009, .89], .255, .008, edge, true);
  }
  const slate = [0x2b4353, 0x384855, 0x26313f, 0x48596b, 0x35404a];
  b.rock([0, -.54, .35], [1.5, .47, 1.07], slate[0]);
  for (let i = 0; i < 21; i++) {
    const angle = tau * i / 21;
    const depth = .18 + rand() * .34;
    const x = Math.cos(angle), z = Math.sin(angle);
    b.rock([1.13 * x, -.12 - depth, .35 + .8 * z], [.37, depth, .32], slate[i % slate.length], -.33 * x);
    if (i % 3 === 0) {
      b.rock([x, -.34 - depth * 1.8, .35 + .72 * z], [.08, .1, .08], slate[(i + 2) % slate.length], angle);
      lit.rock([1.1 * x, -.22 - depth, .35 + .83 * z], [.13, depth * .94, .11], edge, -.1 * x);
    }
  }
  // Keep physical bridge portals and projectile launch/catch lips clear of rocks/flora.
  // Coordinates here are in `root` space (`z_root = z_terrace + 0.35`).
  const portals: [number, number][] = [];
  const innerSide = tier % 2 === 0 ? 1 : -1;
  if (tier < SUMMIT && isPhysicalLink(island, tier)) portals.push([innerSide * 1.20, -.11]);
  if (tier > 0 && isPhysicalLink(island, tier - 1)) portals.push([innerSide * 1.20, .81]);
  // Add crisp ellipse-tangent brass launch/catch threshold pads strictly inside
  // the rim on projectile-gap tiers to frame the open-sky ballistic jump.
  const rx = 1.58, rz = 1.58 * .715;
  const rimPad = (x: number, zRel: number, glow: number) => {
    const lz = zRel + .35;
    portals.push([x, lz]);
    const tangentYaw = Math.atan2(-rx * rx * zRel, rz * rz * x);
    const yaw = rotation([0, 1, 0], tangentYaw);
    b.boxQ([x, .016, lz], [.20, .032, .34], brass, yaw);
    b.boxQ([x, .033, lz], [.15, .01, .28], glint, yaw);
    lit.boxQ([x, .039, lz], [.04, .01, .22], glow, yaw);
  };
  if (tier < SUMMIT && !isPhysicalLink(island, tier)) rimPad(innerSide * 1.18, -.46, glint);
  if (tier > 0 && !isPhysicalLink(island, tier - 1)) rimPad(innerSide * 1.18, .46, aqua);
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const angle = (i - 2.3) * .32 + rand() * .19;
      const x = sign * 1.36 * Math.cos(angle), z = .32 + Math.sin(angle);
      if (portals.some(([px, pz]) => Math.hypot(x - px, z - pz) < .62)) continue;
      b.rock([x, .02, z], [.18, .1, .17], i % 2 ? slate[i] : 0x457035, rand());
      if (island === 'chemistry') {
        const h = .2 + rand() * .32;
        const tip: P = [x + sign * .08, h, z];
        b.rod([x, .02, z], tip, .095, i % 2 ? violet : 0xf471c6, .084, 5, 'satin');
        b.rod(tip, [tip[0] + sign * .03, h + .14, z], .084, 0xffbbee, 0, 5, 'satin');
      } else {
        for (let j = -1; j <= 1; j++) {
          const plant = island === 'physics' ? [gold, glint] : [green, lime];
          frond(b, [x, .05, z], .1 + rand() * .29, j * .68 + .3 * rand(), plant[j === 0 ? 0 : 1]);
        }
        if (island !== 'physics' && i % 2 === 0) {
          for (let j = 0; j < 5; j++) b.rock([x + Math.cos(j * tau / 5) * .068, .21 + Math.sin(j * tau / 5) * .065, z + .06],
            [.05, .052, .046], i === 2 ? ivory : pink, 0, 'satin');
          b.rock([x, .21, z + .09], [.056, .056, .044], gold, 0, 'satin');
        }
      }
    }
  }
}

type Rig = { root: T.Group; b: Batch; lit: Batch; glass: Batch };

function stand(b: Batch, x: number, z: number, height: number) {
  b.disk([x, .042, z], .19, .084, brass);
  b.disk([x, .095, z], .15, .035, glint);
  b.disk([x, height / 2, z], .052, height, gold, .052, 10);
  b.ball([x, height, z], .079, glint);
}

function spring(b: Batch, length: number, radius: number) {
  b.curve(Array.from({ length: 65 }, (_, i): P =>
    [i * length / 64, radius * Math.cos(i * pi / 4), radius * Math.sin(i * pi / 4)]),
  .029, 0xff6134, 88);
}

function physics({ root, b, lit }: Rig, tier: number): Motion {
  if (tier < 2 || tier === 5) {
    const x = tier === 1 ? -.49 : 0, scale = tier === 1 ? .7 : 1;
    const side = (x0: number) => x + x0 * scale;
    b.box([x, .065, 0], [1.58 * scale, .13, .65], brass);
    b.box([x, .145, 0], [1.5 * scale, .065, .62], glint);
    b.box([x, .28, 0], [1.38 * scale, .24, .56], teal);
    for (const z of [-.21, .21]) {
      b.rod([side(-.58), .26, z], [x, .76, z], .06, gold);
      b.rod([side(.58), .26, z], [x, .76, z], .06, gold);
    }
    const isStore = tier === 5;
    const barrel = part(root, [x, .77, 0], s => {
      for (const z of [-.14, .14]) s.rod([-.83, 0, z], [.85, 0, z], .04, glint);
      s.rod([-.86, 0, 0], [-.75, 0, 0], .204, gold);
      s.rod([-.76, 0, 0], [.72, 0, 0], .056, ink);
      if (isStore) {
        // Elastic energy accumulator drum & brass flywheel cap feeding the summit winch
        s.rod([.62, 0, 0], [.92, 0, 0], .28, teal, .28, 18);
        s.rod([.58, 0, 0], [.65, 0, 0], .32, glint, .32, 18);
        s.rod([.89, 0, 0], [.96, 0, 0], .32, gold, .32, 18);
        s.rod([.96, 0, 0], [1.03, 0, 0], .14, brass, .14, 14);
      } else {
        s.rod([.69, 0, 0], [.92, 0, 0], .22, teal, .276, 16);
        s.rod([.91, 0, 0], [.99, 0, 0], .29, glint, .29, 16);
        s.rod([.99, 0, 0], [1, 0, 0], .213, ink);
      }
    });
    if (isStore) lit.rod([x + .72, .77, 0], [x + .84, .77, 0], .29, aqua, .29, 18);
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
      stand(s, .73, -.04, .94);
      [gold, red, ivory, red, ivory, red].forEach((c, i) => s.rod([.73, 1, .03 + .02 * i],
        [.73, 1, .05 + .02 * i], .412 - .075 * i, c, .412 - .075 * i, 28));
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
  if (tier === 6) {
    for (const x of [-.51, .51]) {
      stand(b, x, 0, .86);
      b.rod([x, .83, -.29], [x, .83, .29], .16, teal);
    }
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
  if (tier === 2) {
    for (const x of [-.78, .78]) stand(b, x, 0, 1.2);
    const net = part(root, [0, 1.16, 0], s => {
      for (const z of [-.12, .12]) s.curve([[-.78, 0, 0], [-.32, -.54, z], [0, -.63, z], [.32, -.54, z], [.78, 0, 0]], .032, glint);
      s.shape(orb, [0, -.62, 0], [.32, .105, .245], teal);
    });
    const ball = part(root, [0, .76, 0], s => s.ball([0, 0, 0], .18, red));
    return (value, effect) => {
      net.scale.y = .55 + value * .71 - Math.sin(pi * effect) * .35;
      ball.position.y = 1.29 - .62 * net.scale.y + Math.sin(pi * effect) * .35;
    };
  }
  stand(b, -.5, -.14, 1.49);
  b.rod([-.5, 1.48, -.14], [.45, 1.48, -.14], .049, gold);
  b.box([.59, .79, -.16], [.24, 1.23, .08], ivory);
  for (let i = 0; i <= 10; i++) b.box([.55, .26 + .105 * i, -.108], [i % 2 ? .08 : .15, .019, .02], ink);
  const cord = part(root, [.02, 1.45, -.09], s => {
    if (tier === 3) spring(s, .9, .106);
    else s.rod([0, 0, 0], [.9, 0, 0], .034, red);
  });
  cord.rotation.z = -pi / 2;
  const load = part(root, [.02, .51, -.09], s => {
    s.hoop([0, -.06, 0], .086, .024, gold);
    s.rod([0, -.39, 0], [0, -.13, 0], .236, teal, .155);
    s.disk([0, -.38, 0], .246, .048, glint);
    s.rod([.12, -.18, 0], [.52, -.18, 0], .043, red, .003);
  });
  return (value, effect) => {
    cord.scale.x = (tier === 3 ? .96 - value * .63 : .27 + .72 * value) + .105 * Math.sin(tau * effect);
    load.position.y = 1.45 - .9 * cord.scale.x;
  };
}

function vessel({ b, glass }: Rig, x: number, z: number, h: number, r: number, colour?: number) {
  b.disk([x, .055, z], r + .081, .11, brass);
  b.disk([x, .12, z], r + .053, .047, glint);
  glass.disk([x, .08 + h / 2, z], r, h - .16, 0xc1edff);
  b.hoop([x, h, z], r, .027, ivory, true);
  b.rod([x - r * .81, .23, z + r * .59], [x - r * .81, h - .085, z + r * .59], .012, 0xe3fcff);
  if (colour) {
    b.disk([x, .141 + h * .249, z], r * .911, h * .496, colour);
    b.hoop([x, .14 + h * .495, z], r * .913, .014, ivory, true);
  }
}

function chemistry(rig: Rig, tier: number): Motion {
  const { root, b, glass } = rig;
  const x = tier === 0 ? -.61 : -.48;
  if (tier === 1) {
    b.disk([0, .07, 0], .367, .14, teal);
    b.disk([0, .149, 0], .31, .06, glint);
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
        s.rock([Math.cos(angle) * radius, r * .65 + .046 * (i % 3), Math.sin(angle) * radius], [r, r, r], ivory, angle);
      }
    }));
    return (value, effect) => chips.forEach((g, i) => {
      g.visible = Math.round(value * 2) === i;
      g.position.y = .25 + Math.sin(effect * pi) * .196;
    });
  }
  vessel(rig, x, -.024, 1.26, .224, pink);
  b.disk([x, 1.265, -.024], .253, .106, gold);
  stand(b, x - .345, -.033, 1.26);
  b.box([x - .18, 1.115, -.03], [.43, .065, .1], glint);
  const fizz = part(root, [x, .398, -.024], s => {
    for (let i = 0; i < 10; i++) s.ball([.094 * Math.cos(i * 1.88), i * .055, .122 + .078 * Math.sin(i * 1.9)], .023 + (i % 3) * .011, 0xffdae8);
  }, 'lit');
  let animate: Motion;
  if (tier === 0) {
    b.rod([x, 1.32, -.024], [x, 1.54, -.024], .054, gold, .216, 16);
    b.disk([x, 1.543, -.024], .187, .008, brass);
    b.box([.324, .09, .044], [1.23, .18, .566], teal);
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
    const h = tier === 3 ? 1.24 : tier === 4 ? .92 : 1.01;
    const r = tier >= 5 ? .311 : .246;
    vessel(rig, .408, 0, h, r);
    b.curve([[x, 1.32, -.024], [x + .039, 1.414, -.024], [.13, 1.376, -.17], [.108, .247, -.205], [.41, .209, -.147]], .049, 0x9addf0);
    if (tier >= 5) {
      const piston = part(root, [.408, .25, 0], s => {
        s.disk([0, 0, 0], .293, .117, brass);
        s.disk([0, .053, 0], .311, .04, glint);
        s.disk([0, .323, 0], .079, .579, ivory);
        s.disk([0, .63, 0], .387, .089, teal);
        s.disk([0, .676, 0], .377, .031, glint);
        if (tier === 6) s.box([0, .817, 0], [.39, .25, .35], red);
      });
      animate = (value, effect) => { piston.position.y = .344 + .392 * value + .148 * effect; };
    } else {
      if (tier === 3) for (let i = 0; i < 9; i++) b.box([.36, .258 + i * .103, .245], [i % 2 ? .08 : .152, .016, .012], ink);
      const fluid = part(root, [.408, .145, 0], s => s.disk([0, .475, 0], .221, .95, tier === 3 ? aqua : ivory));
      animate = (value, effect) => { fluid.scale.y = .12 + (tier === 4 ? .53 : .82) * value + .052 * effect; };
    }
  }
  return (value, effect, time) => {
    fizz.position.y = .278 + ((time * .328 + effect * .27) % .455);
    animate(value, effect, time);
  };
}

function plant(b: Batch, x: number, z: number, k: number) {
  b.rod([x, .025, z], [x, k * .364, z], .22 * k, 0xc5572f, .316 * k, 14);
  b.disk([x, k * .353, z], .341 * k, .097 * k, 0xf59853);
  b.disk([x, k * .403, z], .283 * k, .022, 0x532c21);
  b.rod([x, .4 * k, z], [x, 1.08 * k, z], .029 * k, green);
  for (let i = 0; i < 5; i++) {
    const sign = i % 2 ? -1 : 1, a = sign * (1.14 - i * .15);
    const y = k * (.585 + .113 * i), length = k * (.499 - i * .041);
    const tip: P = [x + Math.sin(a) * length, y + Math.cos(a) * length, z];
    const mid = v([x, y, z]).lerp(v(tip), .5).toArray();
    b.shape(orb, mid, [.136 * k, length * .59, .063 * k], i % 2 ? 0x4dbb45 : 0x9dda35, zTurn(-a));
    b.rod([x, y, z + .064 * k], [tip[0], tip[1], z + .048 * k], .015 * k, lime, .004, 5);
  }
}

function biology(rig: Rig, tier: number): Motion {
  const { root, b } = rig;
  if (tier <= 3) {
    const count = [1, 2, 1, 3][tier], scale = [1, .93, .84, .731][tier];
    const offset = tier === 2 ? -.209 : 0;
    const pots = Array.from({ length: count }, (_, i) => {
      const x = offset + (i - (count - 1) / 2) * (tier === 1 ? 1.09 : .813);
      return part(root, [x, 0, 0], s => plant(s, 0, 0, scale));
    });
    if (tier === 0 || tier === 2) {
      stand(b, .765, -.123, 1.505);
      b.rod([.765, 1.505, -.123], [offset, 1.505, -.123], .047, gold);
      b.rod([offset, 1.5, -.123], [offset, 1.39, 0], .063, brass);
      b.rod([offset, 1.31, 0], [offset, 1.467, 0], .391, tier ? teal : ink, .148);
      b.disk([offset, 1.304, 0], .398, .049, gold);
      const beam = part(root, [offset, 1.29, 0], s => {
        s.rod([0, -1.23, 0], [0, 0, 0], .605, tier ? 0xffdd55 : ink, .332, 16);
      }, 'glass');
      const lamp = part(root, [offset, 1.267, 0], s => s.disk([0, 0, 0], .288, .034, 0xffef98), 'lit');
      return (value, effect, time) => {
        beam.scale.y = .56 + value * .44;
        lamp.visible = tier === 2 || effect > .5;
        lamp.scale.x = lamp.scale.z = .65 + value * .4;
        pots[0].rotation.z = .022 * Math.sin(time * 2);
      };
    }
    return (value, effect, time) => pots.forEach((pot, i) => {
      pot.rotation.z = .022 * Math.sin(time * 2 + i);
      pot.scale.y = .88 + .12 * Number(i === Math.round(value * (count - 1))) + effect * .08;
    });
  }
  if (tier === 4) {
    b.disk([0, .098, 0], .766, .196, ivory, .463);
    b.disk([0, .202, 0], .717, .037, gold, .42);
    for (const x of [-.423, 0, .423]) b.shape(orb, [x, .267, 0], [.163, .063, .36], lime);
    const pipette = part(root, [0, .592, 0], s => {
      s.rod([0, 0, 0], [0, .46, 0], .026, 0x86dfeb, .103);
      s.disk([0, .49, 0], .14, .091, gold);
      s.disk([0, .65, 0], .11, .242, ink);
      s.ball([0, .759, 0], .11, ink);
    });
    const drop = part(root, [0, .54, 0], s => s.ball([0, 0, 0], .069, 0x7330ad));
    return (value, effect, time) => {
      drop.position.x = pipette.position.x = (value - .5) * .846;
      pipette.position.y = .61 + .031 * Math.sin(time * 2);
      drop.position.y = .52 - effect * .22;
      drop.scale.set(1 + effect, 1 - effect * .73, 1 + effect * 2);
    };
  }
  if (tier === 5) {
    b.disk([0, .079, 0], .634, .158, ink, .371);
    b.disk([0, .153, 0], .609, .034, gold, .347);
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
  const tubes = [-.576, 0, .576].map((x, i) => {
    vessel(rig, x, 0, 1.29, .216);
    return part(root, [x, .142, 0], s => s.disk([0, .52, 0], .201, 1.04, [green, aqua, violet][i]));
  });
  return (value, effect) => tubes.forEach((t, i) => {
    t.scale.y = .31 + .5 * (i===1 ? value : i/2) + .06 * effect;
  });
}

function flag(b: Batch, x: number, y: number, z: number, colour: number) {
  b.rod([x, y, z], [x, y + .55, z], .021, gold);
  b.ball([x, y + .55, z], .046, glint);
  b.rock([x + .193, y + .416, z], [.26, .13, .033], colour, 0, 'matte');
}

function optics({ b, root, lit, glass }: Rig, tier: number): Motion {
  if (tier < 2) {
    const x = tier === 0 ? -.324 : .256, y = tier === 0 ? .442 : .734;
    stand(b, x, 0, y);
    if (tier === 0) {
      stand(b, -.878, -.053, 1.426);
      b.rod([-.878, 1.426, -.053], [x, 1.426, 0], .051, gold);
      b.disk([x, 1.313, 0], .171, .286, ivory);
      b.disk([x, 1.181, 0], .183, .083, brass);
      lit.disk([x, 1.12, 0], .15, .047, 0xffee83);
      lit.rod([x, y, 0], [x, 1.12, 0], .024, 0xffed6e);
    } else {
      stand(b, -.804, 0, y);
      b.rod([-.992, y, 0], [-.609, y, 0], .141, teal);
      b.rod([-.67, y, 0], [-.56, y, 0], .181, gold);
      lit.rod([-.56, y, 0], [x, y, 0], .027, 0xffef82);
    }
    const mirror = part(root, [x, y, 0], s => {
      s.box([0, -.051, 0], [.731, .104, .385], gold);
      s.box([0, .011, 0], [.69, .036, .364], 0xc6faff);
      s.ball([0, -.051, .195], .069, brass);
      for (let i = 0; i < 5; i++) s.disk([0, .109 + i * .123, 0], .014, .066, aqua, .014, 6);
    });
    const ray = part(root, [x, y, 0], s => {
      s.rod([0, 0, 0], [0, 1.075, 0], .026, 0xffeb69);
      s.ball([0, 1.075, 0], .066, 0xfffbc2);
    }, 'lit');
    return (value, effect) => {
      // The first dial sets incidence (0–90°). The second sets twice the
      // incidence, the full opening between the incoming and outgoing rays.
      const incidence = (tier ? 50 : 90) * value * pi / 180;
      mirror.rotation.z = (tier ? pi / 2 : 0) - incidence;
      ray.rotation.z = (tier ? pi / 2 : 0) - 2 * incidence;
      ray.scale.x = 1 + effect;
      ray.scale.y = !tier && Math.cos(incidence * 2) < -.39 ? -.39 / Math.cos(incidence * 2) : 1;
    };
  }
  if (tier === 2) {
    stand(b, -.32, -.13, 1.24);
    b.rod([-.32, .31, -.13], [0, .31, 0], .041, gold);
    b.rod([-.32, 1.24, -.13], [0, 1.24, 0], .041, gold);
    glass.disk([0, .768, 0], .23, .944, aqua);
    const mirrors = [.31, 1.24].map(y => part(root, [0, y, 0], s => {
      s.box([0, 0, 0], [.656, .102, .32], glint);
      s.box([0, 0, .046], [.589, .047, .26], 0xb3fcff);
    }));
    lit.rod([-.941, .31, 0], [0, .31, 0], .032, 0xffed91);
    const path = part(root, [0, .31, 0], s => {
      s.rod([0, 0, 0], [0, .93, 0], .03, 0xffed91);
      s.rod([0, .93, 0], [.93, .93, 0], .03, 0xffed91);
    }, 'lit');
    return (value, effect) => {
      mirrors[0].rotation.z = pi / 4;
      mirrors[1].rotation.z = pi / 4 + (value - .5) * .16 * (1 - effect);
      path.scale.z = 1 + effect;
    };
  }
  if (tier === 3) {
    b.disk([-.133, .08, 0], .63, .16, brass, .364);
    b.disk([-.133, .18, 0], .59, .056, glint, .33);
    const corners: P[] = [[-.769, .213, .222], [.504, .213, .222], [-.129, 1.377, .222]];
    for (let i = 0; i < 3; i++) {
      b.rod(corners[i], corners[(i + 1) % 3], .027, 0xb4faff);
      b.ball(corners[i], .043, glint);
    }
    glass.shape(new T.CylinderGeometry(.744, .744, .446, 3), [-.131, .607, 0], [1, 1, 1], 0x86ceff,
      rotation([1, 0, 0], -pi / 2));
    lit.rod([-.98, .69, 0], [-.12, .69, 0], .041, ivory);
    const rainbow = part(root, [-.12, .69, 0], s => {
      [0xff2746, 0xff9b32, 0xffe974, lime, aqua, 0x64aaff, violet].forEach((c, i) =>
        s.rod([0, 0, 0], [1.311, .409 - i * .131, 0], .018, c, .051, 6));
    }, 'lit');
    return (value, effect) => { rainbow.scale.y = .75 + value * .46 + effect * .15; };
  }
  if (tier === 4 || tier === 5) {
    b.box([0, .092, 0], [1.916, .14, .34], teal);
    b.box([0, .174, 0], [1.936, .043, .362], glint);
    for (let i = -8; i <= 8; i++) b.box([i * .107, .187, .175], [.018, .019, .055], ink);
    if (tier === 4) {
      [-.641, 0, .641].forEach((x, i) => {
        stand(b, x, 0, .508);
        b.hoop([x, .852, 0], .303, .032, gold);
        glass.shape(orb, [x, .852, 0], [.299, .299, .066 + .054 * i], 0x87e8ff);
        b.rod([x - .168, .981, .116], [x - .072, 1.047, .089], .016, ivory);
      });
      const mark = part(root, [0, .852, 0], s => s.hoop([0, 0, 0], .375, .024, aqua), 'lit');
      return (value, effect) => { mark.position.x = (value - .5) * 1.282; mark.scale.setScalar(1 + effect * .12); };
    }
    stand(b, -.435, 0, .681);
    b.rod([-.891, .883, 0], [-.321, .883, 0], .19, ivory, .275, 20);
    b.rod([-.412, .883, 0], [-.273, .883, 0], .312, brass, .312, 20);
    b.rod([-.98, .883, 0], [-.78, .883, 0], .217, ink);
    glass.shape(orb, [-.26, .883, 0], [.069, .272, .272], aqua);
    const rays = part(root, [-.25, .883, 0], s => {
      for (let i = -1; i <= 1; i++) s.rod([0, i * .212, 0], [1, 0, 0], .019, 0xffde6a);
    }, 'lit');
    const focus = part(root, [0, .883, 0], s => {
      s.rod([0, -.68, 0], [0, -.11, 0], .03, gold);
      s.ball([0, 0, 0], .104, red);
      s.hoop([0, 0, 0], .148, .026, glint);
    });
    return (value, effect) => {
      rays.scale.x = .449 + .718 * value;
      focus.position.x = -.25 + rays.scale.x;
      focus.rotation.y = effect * pi;
    };
  }
  const x = .29;
  b.disk([x, .072, 0], .423, .144, ink);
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
    lens.position.x = -.931 + .567 * value;
    beam.rotation.y = .66 * Math.sin(time) + effect * pi;
  };
}

function summit({ b, root }: Rig, island: Island): Motion {
  b.disk([0, .083, 0], .48, .166, ink);
  b.disk([0, .19, 0], .42, .06, glint);
  b.rod([0, .22, 0], [0, .54, 0], .24, gold, .109);
  for (const sign of [-1, 1]) b.hoop([sign * .419, .92, 0], .24, .058, gold);
  b.rod([0, .5, 0], [0, .76, 0], .13, gold, .41, 24);
  b.rod([0, .76, 0], [0, 1.19, 0], .41, gold, .51, 24);
  b.disk([0, 1.19, 0], .528, .086, glint);
  b.disk([0, 1.238, 0], .456, .018, brass);
  flag(b, -.93, .89, -.18, { physics: gold, chemistry: pink, biology: lime, optics: red }[island]);
  b.rod([-.93, 0, -.18], [-.93, .92, -.18], .025, gold);
  const jewel = part(root, [0, 1.37, 0], s => s.rock([0, 0, 0], [.172, .225, .172], aqua), 'lit');
  return (_value, _effect, time) => {
    jewel.rotation.y = time;
    jewel.position.y = 1.39 + Math.sin(time * 2.8) * .048;
  };
}

// Shared landing threshold bolted seamlessly onto both connected decks.
function landingThresholds(b: Batch, lit: Batch, L: number, H: number, accent: number, width = .78) {
  b.box([0, .014, -.01], [width, .028, .18], brass);
  b.box([0, .029, -.01], [width - .06, .01, .14], glint);
  lit.box([0, .035, .04], [width - .16, .008, .024], accent);
  b.box([0, H + .014, L + .01], [width, .028, .18], brass);
  b.box([0, H + .029, L + .01], [width - .06, .01, .14], glint);
  lit.box([0, H + .035, L - .04], [width - .16, .008, .024], accent);
}

// Brushed-brass stanchion railings flanking an inclined stair or bridge.
function sideRailings(b: Batch, L: number, H: number, halfW: number, postH = .34, posts = 4) {
  for (const sx of [-1, 1]) {
    const x = sx * halfW;
    b.rod([x, postH, 0], [x, H + postH, L], .021, glint, .021, 8);
    b.rod([x, postH * .52, 0], [x, H + postH * .52, L], .011, gold, .011, 6);
    for (let i = 0; i <= posts; i++) {
      const k = i / posts;
      const y = k * H, z = k * L;
      const isEnd = i === 0 || i === posts;
      b.rod([x, y, z], [x, y + postH + (isEnd ? .032 : 0), z], isEnd ? .026 : .016, isEnd ? brass : gold, undefined, 8);
      if (isEnd) b.ball([x, y + postH + .052, z], .038, glint);
    }
  }
}

// Horizontal stepped treads with nosing trim and supporting side stringers.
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
    glassTread?: boolean;
    glowColour?: number;
    treadSurface?: SolidFinish;
    stringerColour?: number;
  },
) {
  const steps = opts.steps ?? 7;
  const width = opts.width ?? .70;
  const hw = width / 2 + .035;
  const treadDepth = (L / steps) * 1.16;
  const stepRise = H / steps;
  const pitch = Math.atan2(H, L);
  const slopeLen = Math.hypot(L, H);
  const incline = xTurn(-pitch);

  // Twin sloped side stringers linking the lower deck frame to the upper deck frame.
  for (const sx of [-1, 1]) {
    b.boxQ([sx * hw, H * .5 - .05, L * .5], [.052, .13, slopeLen + .12], opts.stringerColour ?? brass, incline);
    if (opts.glowColour !== undefined) {
      lit.boxQ([sx * (hw + .028), H * .5 - .05, L * .5], [.012, .022, slopeLen], opts.glowColour, incline);
    }
  }

  for (let i = 0; i < steps; i++) {
    const k = (i + .5) / steps;
    const y = (i + 1) * stepRise;
    const z = k * L;
    const colour = Array.isArray(opts.treadColour) ? opts.treadColour[i % opts.treadColour.length] : opts.treadColour;
    b.box([0, y - stepRise * .42, z], [width - .02, stepRise * .78, treadDepth * .76], opts.riserColour);
    if (opts.glassTread) {
      b.box([0, y - .022, z], [width, .034, treadDepth], colour, 0, 'satin');
      glass.box([0, y + .004, z], [width + .012, .026, treadDepth + .01], colour);
    } else {
      b.box([0, y - .015, z], [width, .052, treadDepth], colour, 0, opts.treadSurface ?? 'matte');
    }
    b.box([0, y + .014, z - treadDepth * .46], [width + .015, .016, .026], opts.nosingColour ?? glint);
  }
}

// Builds a themed physical 3D link between `fromTier` and `fromTier + 1`,
// or returns `null` when the transition uses a projectile mechanic across open sky.
export function createCourseLink(island: Island, fromTier: number, materials?: MaterialSet): T.Group | null {
  if (!isPhysicalLink(island, fromTier)) return null;
  const kind = linkKind(island, fromTier);
  const { start, end, side } = linkEndpoints(fromTier);
  const dx = end.x - start.x, H = end.y - start.y, dz = end.z - start.z;
  const L = Math.hypot(dx, dz);
  const pitch = Math.atan2(H, L);
  const slopeLen = Math.hypot(L, H);
  const incline = xTurn(-pitch);
  // In local bridge space (+Z = start->end), `frontSide` always faces toward the viewer camera (+Z_world).
  const frontSide = -side;

  const group = new T.Group();
  group.name = `course-link-${island}-${fromTier}-${fromTier + 1}-${kind}`;
  group.position.copy(start);
  group.rotation.y = Math.atan2(dx, dz);
  group.userData = { island, fromTier, toTier: fromTier + 1, kind };

  const b = new Batch();
  const lit = new Batch(true);
  const glass = new Batch(true);

  if (kind === 'bungee_cable') {
    // Physics 2->3: High-clearance brass-pylon bungee suspension cableway with slung slats
    // and overhead anchor gantry (`y = H + 1.06`) where the live bungee tether attaches.
    const hw = .40;
    const pylonH = 1.06;
    landingThresholds(b, lit, L, H, aqua, .80);
    for (const sx of [-1, 1]) {
      const x = sx * hw;
      // Tall braced brass anchor pylons bolted to both rims with full headroom for bouncing counters
      b.rod([x, -.14, -.02], [x, pylonH, -.02], .040, brass, .032, 10);
      b.ball([x, pylonH + .035, -.02], .058, glint);
      b.rod([x, H - .14, L + .02], [x, H + pylonH, L + .02], .040, brass, .032, 10);
      b.ball([x, H + pylonH + .035, L + .02], .058, glint);
      // High overhead catenary suspension cables & lower catenary load cables
      const upperPts: P[] = [];
      const lowerPts: P[] = [];
      for (let i = 0; i <= 10; i++) {
        const k = i / 10;
        const sag = Math.sin(k * pi);
        upperPts.push([x, k * H + pylonH - .02 - sag * .16, k * L]);
        lowerPts.push([x, k * H - sag * .12, k * L]);
      }
      b.curve(upperPts, .022, glint, 20);
      b.curve(lowerPts, .024, gold, 20);
      for (let i = 1; i < 8; i++) {
        const k = i / 8;
        const sag = Math.sin(k * pi);
        b.rod([x, k * H - sag * .12, k * L], [x, k * H + pylonH - .02 - sag * .16, k * L], .011, copper, .011, 6);
      }
    }
    // Slung catwalk slats suspended cleanly between the lower bungee cables
    for (let i = 0; i < 9; i++) {
      const k = (i + .5) / 9;
      const sag = Math.sin(k * pi);
      const y = k * H - sag * .12;
      const z = k * L;
      b.box([0, y, z], [.70, .036, .12], teal);
      b.box([0, y + .02, z], [.72, .012, .035], glint);
    }
    // High brass crossbars topping both pylon pairs + central bungee anchor shackle on Tier 3
    b.rod([-hw, pylonH, -.02], [hw, pylonH, -.02], .024, gold, .024, 8);
    b.rod([-hw, H + pylonH, L + .02], [hw, H + pylonH, L + .02], .026, gold, .026, 8);
    b.hoop([0, H + pylonH - .02, L + .02], .055, .016, glint, false);
    lit.ball([0, H + pylonH, L + .02], .038, aqua);
  } else if (kind === 'truss_stairs' || kind === 'conduit_stairs') {
    // Physics 3->4, 4->5, 5->6: Aerodynamic brass-truss skyway with frosted cyan-glass treads.
    const hw = .39;
    landingThresholds(b, lit, L, H, aqua);
    steppedRun(b, glass, lit, L, H, {
      treadColour: 0x25a9b5, riserColour: ink, glassTread: true, glowColour: aqua,
    });
    sideRailings(b, L, H, hw, .34, 4);
    // Open brass X-truss undercarriage matching the Sky Launcher concept legs
    for (const sx of [-1, 1]) {
      const x = sx * (hw - .04);
      b.rod([x, -.22, 0], [x, H - .22, L], .022, brass, .022, 8);
      for (let i = 0; i < 4; i++) {
        const k0 = i / 4, k1 = (i + 1) / 4;
        b.rod([x, k0 * H - .05, k0 * L], [x, k1 * H - .22, k1 * L], .014, gold, .014, 6);
        b.rod([x, k0 * H - .22, k0 * L], [x, k1 * H - .05, k1 * L], .014, gold, .014, 6);
      }
    }
    if (kind === 'conduit_stairs') {
      // Elastic energy conduit linking tier 5's spring accumulator straight up to tier 6's winch
      const cx = frontSide * (hw + .08);
      b.curve([
        [cx, .16, .02], [cx, H * .33 + .18, L * .33],
        [cx, H * .67 + .18, L * .67], [cx, H + .16, L - .02],
      ], .030, copper, 20);
      lit.curve([
        [cx, .20, .03], [cx, H * .33 + .22, L * .33],
        [cx, H * .67 + .22, L * .67], [cx, H + .20, L - .03],
      ], .013, glint, 18);
      for (let i = 0; i <= 4; i++) {
        const k = i / 4;
        b.rod([frontSide * hw, k * H + .12, k * L], [cx, k * H + .17, k * L], .016, brass, .016, 8);
        b.shape(new T.TorusGeometry(.040, .011, 6, 16), [cx, k * H + .18, k * L], [1, 1, 1], glint, incline, 'metal');
      }
    }
  } else if (kind === 'winch_ramp') {
    // Physics 6->7: Inclined summit winch ramp with grip cleats & outer twin hoist cables
    // routed cleanly over YZ-aligned brass summit pulley sheaves (open headroom above deck).
    const hw = .40;
    const pulleySpin = rotation([0, 1, 0], pi / 2);
    landingThresholds(b, lit, L, H, glint, .80);
    b.boxQ([0, H * .5 - .04, L * .5], [.72, .085, slopeLen + .10], teal, incline);
    glass.boxQ([0, H * .5 + .01, L * .5], [.66, .028, slopeLen + .04], aqua, incline);
    for (const sx of [-1, 1]) {
      b.boxQ([sx * hw, H * .5 - .02, L * .5], [.06, .14, slopeLen + .12], brass, incline);
      lit.boxQ([sx * (hw + .032), H * .5 - .02, L * .5], [.012, .022, slopeLen], glint, incline);
      // Sturdy open-top summit pulley bollards & YZ-aligned grooved brass sheaves
      b.rod([sx * hw, H, L + .02], [sx * hw, H + .54, L + .02], .036, brass, .030, 10);
      b.shape(new T.TorusGeometry(.076, .022, 8, 20), [sx * hw, H + .46, L + .02], [1, 1, 1], glint, pulleySpin, 'metal');
      b.ball([sx * hw, H + .58, L + .02], .042, glint);
      // Taut hoist cable running along the OUTER side rail up to the summit pulley wheel
      b.rod([sx * hw, .36, 0], [sx * hw, H + .46, L + .02], .018, ivory, .018, 8, 'satin');
      b.rod([sx * hw, .20, 0], [sx * hw, H + .22, L], .016, gold, .016, 8);
      b.rod([sx * hw, 0, 0], [sx * hw, .38, 0], .028, brass, .024, 8);
      b.ball([sx * hw, .40, 0], .038, glint);
    }
    // Recessed brass-and-ivory winch grip cleats along the inclined ramp
    for (let i = 0; i < 9; i++) {
      const k = (i + .5) / 9;
      b.boxQ([0, k * H + .026, k * L], [.62, .026, .06], i % 2 ? glint : ivory, incline, i % 2 ? 'metal' : 'satin');
    }
  } else if (kind === 'crystal_stairs' || kind === 'pipe_stairs' || kind === 'lift_gantry') {
    // Chemistry 0->7: Crystalline frosted-glass lab stairways, borosilicate CO2 pipes & high pneumatic gantry.
    const hw = .39;
    const isGrand = fromTier === SUMMIT - 1;
    landingThresholds(b, lit, L, H, 0xfb8ff8, isGrand ? .80 : .78);
    steppedRun(b, glass, lit, L, H, {
      treadColour: 0x5c86d6, riserColour: 0x223866, glassTread: true, glowColour: 0xfb8ff8,
    });
    sideRailings(b, L, H, hw, isGrand ? .42 : .34, 4);
    // Faceted amethyst crystal brackets nestled tightly under the landing thresholds
    for (const [y0, z0] of [[-.14, .10], [H - .14, L - .10]] as [number, number][]) {
      for (const sx of [-1, 1]) {
        b.rock([sx * .34, y0, z0], [.13, .10, .13], 0x2b4353, sx * .4);
        b.rod([sx * .35, y0, z0], [sx * .41, y0 + .20, z0], .048, violet, .01, 5, 'satin');
        lit.rod([sx * .37, y0 + .02, z0 + .04], [sx * .40, y0 + .15, z0 + .05], .022, 0xffbbee, .005, 5);
      }
    }
    if (kind === 'pipe_stairs' || kind === 'lift_gantry') {
      // Sweeping curved borosilicate glass CO2 conduit piping gas between tiers
      const px = frontSide * (hw + .09);
      const pipePts: P[] = [
        [px, .20, .02],
        [px + frontSide * .04, H * .28 + .25, L * .25],
        [px + frontSide * .05, H * .68 + .27, L * .72],
        [px, H + .20, L - .02],
      ];
      glass.curve(pipePts, .062, 0xc9f6ff, 22);
      lit.curve(pipePts, .022, fromTier % 2 ? 0xff9be2 : aqua, 20);
      for (let i = 0; i <= 3; i++) {
        const k = i / 3;
        const py = k * H + .21 + (i === 1 || i === 2 ? .04 : 0);
        const pz = k * L;
        const collarX = px + (i === 1 || i === 2 ? frontSide * .045 : 0);
        b.rod([frontSide * hw, k * H + .06, pz], [collarX, py, pz], .016, brass, .016, 8);
        b.shape(new T.TorusGeometry(.068, .014, 6, 18), [collarX, py, pz], [1, 1, 1], glint, incline, 'metal');
      }
    }
    if (kind === 'lift_gantry') {
      // High-clearance pneumatic twin brass guide columns framing tier 5->6 (clears Red + Shield + Fire)
      const gantryH = 1.44;
      for (const sx of [-1, 1]) {
        const x = sx * (hw + .03);
        b.rod([x, H * .5 - .16, L * .5], [x, H * .5 + gantryH, L * .5], .032, gold, .032, 10);
        glass.rod([x, H * .5 - .05, L * .5], [x, H * .5 + gantryH - .06, L * .5], .054, aqua, .054, 10);
        b.ball([x, H * .5 + gantryH + .035, L * .5], .048, glint);
      }
      b.rod([-hw - .03, H * .5 + gantryH, L * .5], [hw + .03, H * .5 + gantryH, L * .5], .024, brass, .024, 8);
    }
    if (isGrand) {
      // Twin illuminated summit crystal pylons on 6->7
      for (const sx of [-1, 1]) {
        b.rod([sx * hw, H, L + .02], [sx * hw, H + .62, L + .02], .036, gold, .03, 10);
        lit.rock([sx * hw, H + .70, L + .02], [.065, .11, .065], aqua);
      }
    }
  } else if (kind === 'garden_stairs') {
    // Biology 0->7: Warm carved ivory-stone garden steps on a mossy arch with brass rails & vines.
    const hw = .39;
    const isGrand = fromTier === SUMMIT - 1;
    landingThresholds(b, lit, L, H, 0xaff55a, isGrand ? .80 : .78);
    steppedRun(b, glass, lit, L, H, {
      treadColour: stone, riserColour: 0x3b5844, nosingColour: gold,
      treadSurface: 'matte', stringerColour: 0x457035, glowColour: 0xaff55a,
    });
    sideRailings(b, L, H, hw, isGrand ? .42 : .34, 4);
    // Curved mossy stone arch supporting the staircase underside
    const archPts: P[] = [];
    for (let i = 0; i <= 8; i++) {
      const k = i / 8;
      archPts.push([0, k * H - .22 + Math.sin(k * pi) * .12, k * L]);
    }
    b.curve(archPts, .11, 0x35404a, 16, 'matte');
    for (const sx of [-1, 1]) {
      b.rock([sx * .32, -.12, .08], [.15, .11, .15], 0x457035, sx * .3);
      b.rock([sx * .32, H - .12, L - .08], [.15, .11, .15], 0x457035, -sx * .3);
    }
    // Twining emerald botanical vine & little blossoms climbing the front-facing brass rail
    const vx = frontSide * (hw + .025);
    const vinePts: P[] = [];
    for (let i = 0; i <= 12; i++) {
      const k = i / 12;
      vinePts.push([vx + Math.sin(k * tau * 2) * .032, k * H + .22 + Math.cos(k * tau * 2) * .042, k * L]);
    }
    b.curve(vinePts, .018, green, 24, 'matte');
    for (let i = 1; i <= 5; i++) {
      const k = i / 6;
      const ly = k * H + .20, lz = k * L;
      b.rock([vx + frontSide * .042, ly + .03, lz], [.040, .072, .028], i % 2 ? lime : green, frontSide * .5, 'matte');
      if (i % 2 === 1) {
        b.ball([vx + frontSide * .048, ly + .06, lz + .03], .030, i === 3 ? ivory : pink, 'satin');
      }
    }
  } else if (kind === 'hinged_bridge') {
    // Optics 0->1, 2->3, 5->6: Iconic riveted brass-hinged cyan-glass optical drawbridge + golden beam rail.
    const hw = .40;
    landingThresholds(b, lit, L, H, 0x82dbff, .80);
    // Heavy cylindrical brass hinge axle & knuckle brackets seated inside the lower deck rim
    b.rod([-hw - .02, .04, .01], [hw + .02, .04, .01], .064, brass, .064, 16);
    for (const sx of [-.32, -.12, .12, .32]) {
      b.rod([sx - .04, .04, .01], [sx + .04, .04, .01], .080, glint, .080, 16);
    }
    // Inclined bronze under-girder & luminous frosted cyan-glass bridge deck
    b.boxQ([0, H * .5 - .055, L * .5], [.72, .075, slopeLen + .08], brass, incline);
    b.boxQ([0, H * .5 - .005, L * .5], [.68, .032, slopeLen + .04], 0x1e8eb8, incline, 'satin');
    glass.boxQ([0, H * .5 + .018, L * .5], [.69, .032, slopeLen + .05], 0x7ef2ff, incline);
    for (const sx of [-1, 1]) {
      b.boxQ([sx * hw, H * .5 - .01, L * .5], [.058, .13, slopeLen + .10], gold, incline);
      b.boxQ([sx * hw, H * .5 + .065, L * .5], [.038, .022, slopeLen + .06], glint, incline);
    }
    // Transverse riveted brass bridge planks/ribs (echoing 05-lighthouse-bridge.png)
    for (let i = 0; i < 9; i++) {
      const k = (i + .5) / 9;
      b.boxQ([0, k * H + .026, k * L], [.72, .022, .032], i % 2 ? glint : brass, incline);
      for (const sx of [-1, 1]) b.ball([sx * hw, k * H + .05, k * L], .02, glint);
    }
    sideRailings(b, L, H, hw, .26, 3);
    // Luminous golden optical relay waveguide running along the viewer-facing girder
    const rx = frontSide * (hw + .042);
    lit.rod([rx, .14, 0], [rx, H + .14, L], .018, 0xffe87a, .018, 8);
    lit.ball([rx, .14, 0], .036, 0xfff8c8);
    lit.ball([rx, H + .14, L], .036, 0xfff8c8);
  } else {
    // Optics 1->2, 3->4, 4->5, 6->7: Stepped optical & coastal stone causeways.
    const hw = .39;
    const isPrism = fromTier === 3;
    const isCoastal = fromTier === SUMMIT - 1;
    landingThresholds(b, lit, L, H, isCoastal ? glint : 0x82dbff, isCoastal ? .80 : .78);
    const rainbow = [0xff4b5c, 0xff9b32, 0xffe974, lime, aqua, 0x5da9ff, violet];
    steppedRun(b, glass, lit, L, H, {
      treadColour: isPrism ? rainbow : isCoastal ? stone : 0x2a97c7,
      riserColour: isCoastal ? 0x2b4353 : ink,
      glassTread: !isCoastal,
      treadSurface: isCoastal ? 'matte' : 'satin',
      glowColour: isCoastal ? glint : 0x82dbff,
    });
    sideRailings(b, L, H, hw, isCoastal ? .40 : .32, 4);
    if (isCoastal) {
      // Basalt coastal arch supporting the lighthouse summit stairs
      const archPts: P[] = [];
      for (let i = 0; i <= 8; i++) {
        const k = i / 8;
        archPts.push([0, k * H - .22 + Math.sin(k * pi) * .11, k * L]);
      }
      b.curve(archPts, .12, 0x26313f, 16, 'matte');
    } else {
      // Slender golden light-guide beam linking optical apparatus stages
      const rx = frontSide * (hw + .042);
      lit.rod([rx, .16, 0], [rx, H + .16, L], .015, 0xffe87a, .015, 8);
    }
  }

  b.mount(group, 'solid', materials);
  lit.mount(group, 'lit', materials);
  glass.mount(group, 'glass', materials);
  return group;
}

export function createIsland(island: Island, tier: number, materials?: MaterialSet): T.Group {
  const prevMaterials = activeMaterials;
  activeMaterials = materials;
  try {
    const terrace = new T.Group();
    const root = new T.Group();
    root.position.z = -.35;
    terrace.add(root);
    const rig = { root, b: new Batch(), lit: new Batch(true), glass: new Batch(true) };
    terrain(rig.b, rig.lit, rig.glass, island, tier);
    const builders = { chemistry, biology, optics, physics };
    terrace.userData.animate = tier === SUMMIT ? summit(rig, island) : builders[island](rig, tier);
    rig.b.mount(root, 'solid', materials);
    rig.lit.mount(root, 'lit', materials);
    rig.glass.mount(root, 'glass', materials);
    updateInstrument(terrace, .5, 0, 0);
    return terrace;
  } finally {
    activeMaterials = prevMaterials;
  }
}

export function updateInstrument(group: T.Group, value: number, effect: number, time: number): void {
  group.userData.animate?.(value, effect, time);
}
