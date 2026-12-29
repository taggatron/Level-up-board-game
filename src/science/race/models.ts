import * as T from 'three';
import type { Island } from '../ascent';

type P = [number, number, number];
type Motion = (value: number, effect: number, time: number) => void;
const pi = Math.PI, tau = 2 * pi;
const gold = 0xf5a633, brass = 0xaf5b21, glint = 0xffdb77, ivory = 0xffefd2;
const teal = 0x08727a, ink = 0x153544, aqua = 0x4cf6ee, red = 0xfb4934, pink = 0xff4192;
const violet = 0xb860ef, green = 0x72bf37, lime = 0xbfe954;
const up = new T.Vector3(0, 1, 0);
const v = (p: P) => new T.Vector3(...p);
const rotation = (axis: P, angle: number) => new T.Quaternion().setFromAxisAngle(v(axis), angle);
const zTurn = (angle: number) => rotation([0, 0, 1], angle);
const cube = new T.BoxGeometry();
const gem = new T.IcosahedronGeometry(1);
const orb = new T.SphereGeometry(1, 12, 8);
const cylinders = new Map<number, T.CylinderGeometry>();
const pipeShape = (sides: number) => {
  if (!cylinders.has(sides)) cylinders.set(sides, new T.CylinderGeometry(1, 1, 1, sides));
  return cylinders.get(sides)!;
};

// Bake transforms and paint into indexed vertex buffers. Each independently
// moving assembly has one draw call, even with lots of different finishes.
class Batch {
  private positions: number[] = [];
  private normals: number[] = [];
  private colours: number[] = [];
  private indices: number[] = [];

  shape(geometry: T.BufferGeometry, at: P, scale: P, tint: number, q = new T.Quaternion()) {
    const transform = new T.Matrix4().compose(v(at), q, v(scale));
    const normalMatrix = new T.Matrix3().getNormalMatrix(transform);
    const pos = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
    const offset = this.positions.length / 3;
    const vec = new T.Vector3(), colour = new T.Color(tint);
    for (let i = 0; i < pos.count; i++) {
      vec.fromBufferAttribute(pos, i).applyMatrix4(transform);
      this.positions.push(vec.x, vec.y, vec.z);
      vec.fromBufferAttribute(normal, i).applyNormalMatrix(normalMatrix);
      this.normals.push(vec.x, vec.y, vec.z);
      this.colours.push(colour.r, colour.g, colour.b);
    }
    const idx = geometry.getIndex();
    for (let i = 0; i < (idx?.count ?? pos.count); i++) this.indices.push(offset + (idx ? idx.getX(i) : i));
  }
  box(at: P, size: P, tint: number, spin = 0) {
    this.shape(cube, at, size, tint, zTurn(spin));
  }
  ball(at: P, radius: number, tint: number) {
    this.shape(orb, at, [radius, radius, radius], tint);
  }
  rock(at: P, size: P, tint: number, spin = 0) {
    this.shape(gem, at, size, tint, zTurn(spin));
  }
  disk(at: P, radius: number, height: number, tint: number, depth = radius, sides = 20) {
    this.shape(pipeShape(sides), at, [radius, height, depth], tint);
  }
  rod(a: P, b: P, radius: number, tint: number, end = radius, sides = 10) {
    const dir = v(b).sub(v(a));
    const geometry = end === radius ? pipeShape(sides) : new T.CylinderGeometry(end / radius, 1, 1, sides);
    this.shape(geometry, v(a).lerp(v(b), .5).toArray(), [radius, dir.length(), radius], tint,
      new T.Quaternion().setFromUnitVectors(up, dir.normalize()));
  }
  curve(points: P[], radius: number, tint: number, segments = 18) {
    this.shape(new T.TubeGeometry(new T.CatmullRomCurve3(points.map(v)), segments, radius, 5),
      [0, 0, 0], [1, 1, 1], tint);
  }
  hoop(at: P, radius: number, tube: number, tint: number, horizontal = false) {
    this.shape(new T.TorusGeometry(radius, tube, 5, 24), at, [1, 1, 1], tint,
      rotation([1, 0, 0], horizontal ? pi / 2 : 0));
  }
  mount(parent: T.Group, finish: 'solid' | 'glass' | 'lit' = 'solid') {
    if (!this.indices.length) return;
    const geometry = new T.BufferGeometry();
    geometry.setIndex(this.indices);
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new T.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(this.colours, 3));
    const material = finish === 'lit' ? new T.MeshBasicMaterial({ vertexColors: true }) :
      new T.MeshPhongMaterial({ vertexColors: true, shininess: finish === 'glass' ? 75 : 42,
        specular: finish === 'glass' ? 0xfafafa : 0x47434a, transparent: finish === 'glass',
        opacity: finish === 'glass' ? .24 : 1, depthWrite: finish !== 'glass' });
    parent.add(new T.Mesh(geometry, material));
  }
}

function part(parent: T.Group, at: P, draw: (batch: Batch) => void, finish: 'solid' | 'lit' | 'glass' = 'solid') {
  const pivot = new T.Group();
  pivot.position.set(...at);
  const b = new Batch();
  draw(b);
  b.mount(pivot, finish);
  parent.add(pivot);
  return pivot;
}

function frond(b: Batch, p: P, length: number, angle: number, c: number) {
  const [x, y, z] = p;
  b.rock([x + Math.sin(angle) * length / 2, y + Math.cos(angle) * length / 2, z],
    [length * .22, length * .61, length * .12], c, -angle);
}

function terrain(b: Batch, lit: Batch, island: Island, tier: number) {
  let seed = 3518 + tier * 37;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const tint = { physics: 0x11848b, chemistry: 0x4266a6, biology: 0x23956d, optics: 0x1d83b1 }[island];
  const edge = { physics: aqua, chemistry: 0xfb8ff8, biology: 0xaff55a, optics: 0x82dbff }[island];
  // The apparatus has its own origin 0.35 behind the centre of the deck.
  const deck = (s: Batch, h: number, thickness: number, width: number, c: number) =>
    s.disk([0, h, .35], width, thickness, c, width * .715, 40);
  deck(b, -.172, .048, 1.55, brass);
  deck(b, -.148, .024, 1.575, glint);
  deck(b, -.091, .105, 1.56, tint);
  deck(lit, -.103, .022, 1.566, edge);
  deck(b, -.034, .043, 1.58, gold);
  deck(b, -.015, .018, 1.568, glint);
  deck(b, -.009, .018, 1.51, tint);
  for (const x of [-.48, .48]) {
    b.disk([x, .003, .89], .298, .006, teal);
    b.hoop([x, .01, .89], .298, .013, glint, true);
    b.hoop([x, .009, .89], .255, .008, edge, true);
  }
  const slate = [0x2b4353, 0x384855, 0x26313f, 0x48596b, 0x35404a];
  b.rock([0, -.396, .35], [1.5, .47, 1.07], slate[0]);
  for (let i = 0; i < 21; i++) {
    const angle = tau * i / 21;
    const depth = .18 + rand() * .34;
    const x = Math.cos(angle), z = Math.sin(angle);
    b.rock([1.13 * x, -.23, .35 + .8 * z], [.37, depth, .32], slate[i % slate.length], -.33 * x);
    if (i % 3 === 0) {
      b.rock([x, -.35 - depth, .35 + .72 * z], [.08, .1, .08], slate[(i + 2) % slate.length], angle);
      lit.rock([1.1 * x, -.32, .35 + .83 * z], [.13, depth * .94, .11], edge, -.1 * x);
    }
  }
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const angle = (i - 2.3) * .32 + rand() * .19;
      const x = sign * 1.36 * Math.cos(angle), z = .32 + Math.sin(angle);
      b.rock([x, .02, z], [.18, .1, .17], i % 2 ? slate[i] : 0x457035, rand());
      if (island === 'chemistry') {
        const h = .2 + rand() * .32;
        const tip: P = [x + sign * .08, h, z];
        b.rod([x, .02, z], tip, .095, i % 2 ? violet : 0xf471c6, .084, 5);
        b.rod(tip, [tip[0] + sign * .03, h + .14, z], .084, 0xffbbee, 0, 5);
      } else {
        for (let j = -1; j <= 1; j++) {
          const plant = island === 'physics' ? [gold, glint] : [green, lime];
          frond(b, [x, .05, z], .1 + rand() * .29, j * .68 + .3 * rand(), plant[j === 0 ? 0 : 1]);
        }
        if (island !== 'physics' && i % 2 === 0) {
          for (let j = 0; j < 5; j++) b.rock([x + Math.cos(j * tau / 5) * .068, .21 + Math.sin(j * tau / 5) * .065, z + .06],
            [.05, .052, .046], i === 2 ? ivory : pink);
          b.rock([x, .21, z + .09], [.056, .056, .044], gold);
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
    t.scale.y = .31 + .211 * i + .146 * Number(Math.round(value * 2) === i) + .081 * effect;
  });
}

function flag(b: Batch, x: number, y: number, z: number, colour: number) {
  b.rod([x, y, z], [x, y + .55, z], .021, gold);
  b.ball([x, y + .55, z], .046, glint);
  b.rock([x + .193, y + .416, z], [.26, .13, .033], colour);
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
    lit.rod([-1.206, .69, 0], [-.12, .69, 0], .041, ivory);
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

export function createIsland(island: Island, tier: number): T.Group {
  const terrace = new T.Group();
  const root = new T.Group();
  root.position.z = -.35;
  terrace.add(root);
  const rig = { root, b: new Batch(), lit: new Batch(), glass: new Batch() };
  terrain(rig.b, rig.lit, island, tier);
  const builders = { chemistry, biology, optics, physics };
  terrace.userData.animate = tier === 7 ? summit(rig, island) : builders[island](rig, tier);
  rig.b.mount(root);
  rig.lit.mount(root, 'lit');
  rig.glass.mount(root, 'glass');
  updateInstrument(terrace, .5, 0, 0);
  return terrace;
}

export function updateInstrument(group: T.Group, value: number, effect: number, time: number): void {
  group.userData.animate?.(value, effect, time);
}
