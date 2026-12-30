import * as T from 'three';
import type { GraphicsTier } from '../game/graphicsProfile';
import type { Island } from './ascent';

export type SpacePaletteKey = Island | 'atlas';

interface SpacePalette {
  zenith: string;
  mid: string;
  nebulaA: string;
  nebulaB: string;
  planetRim: string;
  ringTint: string;
  moteColors: readonly number[];
}

const PALETTES: Record<SpacePaletteKey, SpacePalette> = {
  atlas: {
    zenith: '#02050C',
    mid: '#081326',
    nebulaA: '#0E4C66',
    nebulaB: '#231645',
    planetRim: '#4DEEEA',
    ringTint: '#7DD3FC',
    moteColors: [0x5eead4, 0x7dd3fc, 0xfde68a, 0xc4b5fd],
  },
  physics: {
    zenith: '#02050D',
    mid: '#071426',
    nebulaA: '#0D5068',
    nebulaB: '#291D16',
    planetRim: '#4DEEEA',
    ringTint: '#93C5FD',
    moteColors: [0x5eead4, 0xfbbf24, 0x7dd3fc],
  },
  chemistry: {
    zenith: '#03040E',
    mid: '#0C1028',
    nebulaA: '#331559',
    nebulaB: '#0E4C68',
    planetRim: '#C084FC',
    ringTint: '#E879F9',
    moteColors: [0xd8b4fe, 0x5eead4, 0xf472b6],
  },
  biology: {
    zenith: '#02070C',
    mid: '#071A24',
    nebulaA: '#0C524B',
    nebulaB: '#0E2E52',
    planetRim: '#34D399',
    ringTint: '#6EE7B7',
    moteColors: [0x34d399, 0x5eead4, 0xfef08a],
  },
  optics: {
    zenith: '#02060E',
    mid: '#08172E',
    nebulaA: '#0F4A73',
    nebulaB: '#332414',
    planetRim: '#38BDF8',
    ringTint: '#FDE68A',
    moteColors: [0x38bdf8, 0xfde047, 0xa5f3fc],
  },
};

const SPACE_DOME_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SPACE_DOME_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uZenith;
  uniform vec3 uMid;
  uniform vec3 uNebulaA;
  uniform vec3 uNebulaB;
  varying vec3 vDir;

  float waveField(vec3 p) {
    float a = sin(p.x * 2.4 + p.y * 1.7 + uTime * 0.03) * cos(p.z * 2.1 - p.x * 1.4);
    float b = sin(p.y * 3.7 - p.z * 2.9 - uTime * 0.022) * cos(p.x * 3.1 + p.y * 2.2);
    float c = sin((p.x + p.z) * 5.2 + p.y * 4.1) * 0.35;
    return (a * 0.52 + b * 0.36 + c * 0.25) * 0.5 + 0.5;
  }

  void main() {
    vec3 d = normalize(vDir);

    // Deep cosmos vertical + subtle central backdrop glow behind the floating board
    float horizon = 1.0 - abs(d.y);
    vec3 col = mix(uZenith, uMid, pow(clamp(horizon, 0.0, 1.0), 1.65) * 0.85);

    // Diagonal galactic ribbon sweeping softly behind the diagonal course
    float bandDist = abs(d.y * 0.78 - d.x * 0.44 + d.z * 0.14);
    float milkyBand = exp(-bandDist * bandDist * 8.5);

    float n1 = waveField(d * 1.25 + vec3(0.4, -0.2, 0.7));
    float n2 = waveField(d * 2.35 + vec3(-0.9, 0.6, -0.4));
    float cloudA = smoothstep(0.36, 0.86, n1) * (0.45 + 0.55 * milkyBand);
    float cloudB = smoothstep(0.42, 0.90, n2) * smoothstep(-0.3, 0.75, -d.z);

    col += uNebulaA * cloudA * 0.34;
    col += uNebulaB * cloudB * 0.28;
    col += (uNebulaA * 0.55 + vec3(0.06, 0.11, 0.16)) * milkyBand * (0.12 + 0.14 * n2);

    // Subtle cool central spotlight bloom behind the playfield so dark obsidian slabs silhouette cleanly
    float centerHalo = exp(-dot(d.xy, d.xy) * 2.8) * smoothstep(0.15, -0.7, d.z);
    col += uNebulaA * centerHalo * 0.14;

    gl_FragColor = vec4(max(col, 0.0), 1.0);
    #include <colorspace_fragment>
    // 1/255 sRGB dithering prevents 8-bit gradient banding in deep space
    float dither = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
    gl_FragColor.rgb = clamp(gl_FragColor.rgb + dither, 0.0, 1.0);
  }
`;

const PLANET_VERT = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vLocal;
  void main() {
    vLocal = normalize(position);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const PLANET_FRAG = /* glsl */ `
  uniform vec3 uRimColor;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vLocal;
  void main() {
    vec3 n = normalize(vNormalW);
    vec3 v = normalize(vViewDir);
    vec3 sunDir = normalize(vec3(0.75, 0.45, 0.5));
    float ndl = dot(n, sunDir);
    float day = smoothstep(-0.18, 0.58, ndl);
    float bands = 0.5 + 0.5 * sin(vLocal.y * 17.0 + sin(vLocal.x * 5.0) * 0.7);
    vec3 baseDark = vec3(0.025, 0.045, 0.085);
    vec3 baseLit = mix(vec3(0.08, 0.17, 0.28), uRimColor * 0.52, 0.35 + bands * 0.22);
    vec3 col = mix(baseDark, baseLit, day);
    float fresnel = pow(1.0 - max(dot(n, v), 0.0), 3.1);
    float crescent = smoothstep(-0.25, 0.5, ndl);
    col += uRimColor * fresnel * (0.22 + 0.95 * crescent);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

function createStarSpriteTexture(): T.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const c = size / 2;
  const grad = ctx.createRadialGradient(c, c, 0.5, c, c, c);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.22, 'rgba(235, 248, 255, 0.88)');
  grad.addColorStop(0.55, 'rgba(130, 215, 255, 0.24)');
  grad.addColorStop(1.0, 'rgba(80, 180, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

function createCometTexture(): T.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 128, h = 32;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createLinearGradient(0, h / 2, w, h / 2);
  grad.addColorStop(0.0, 'rgba(120, 230, 255, 0.0)');
  grad.addColorStop(0.58, 'rgba(120, 230, 255, 0.28)');
  grad.addColorStop(0.88, 'rgba(220, 250, 255, 0.82)');
  grad.addColorStop(0.96, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Soft vertical feathering so the streak tapers smoothly
  ctx.globalCompositeOperation = 'destination-in';
  const vGrad = ctx.createLinearGradient(0, 0, 0, h);
  vGrad.addColorStop(0.0, 'rgba(0,0,0,0)');
  vGrad.addColorStop(0.35, 'rgba(0,0,0,0.65)');
  vGrad.addColorStop(0.5, 'rgba(0,0,0,1)');
  vGrad.addColorStop(0.65, 'rgba(0,0,0,0.65)');
  vGrad.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);

  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

function createPlanetRingTexture(tintHex: string): T.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const c = size / 2;
  const base = new T.Color(tintHex);
  const r = Math.round(base.r * 255);
  const g = Math.round(base.g * 255);
  const b = Math.round(base.b * 255);
  const grad = ctx.createRadialGradient(c, c, c * 0.44, c, c, c * 0.98);
  grad.addColorStop(0.0, `rgba(${r},${g},${b},0.0)`);
  grad.addColorStop(0.18, `rgba(${r},${g},${b},0.34)`);
  grad.addColorStop(0.34, `rgba(255,250,235,0.46)`);
  grad.addColorStop(0.48, `rgba(${r},${g},${b},0.12)`);
  grad.addColorStop(0.66, `rgba(${r},${g},${b},0.30)`);
  grad.addColorStop(0.86, `rgba(${r},${g},${b},0.10)`);
  grad.addColorStop(1.0, `rgba(${r},${g},${b},0.0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

export interface SpaceEnvironmentHandle {
  root: T.Group;
  setPrewarm: (active: boolean) => void;
  setCelestialPositions: (planetPos?: T.Vector3, moonPos?: T.Vector3, planetScale?: number) => void;
  update: (timeSec: number, reduced: boolean, aspect?: number) => void;
  dispose: () => void;
}

export function createSpaceEnvironment(
  paletteKey: SpacePaletteKey,
  tier: GraphicsTier,
  opts: { showPlanet?: boolean; planetPosition?: [number, number, number] } = {},
): SpaceEnvironmentHandle {
  const palette = PALETTES[paletteKey];
  const root = new T.Group();
  root.name = `space-environment-${paletteKey}`;

  const geometries: T.BufferGeometry[] = [];
  const materials: T.Material[] = [];
  const textures: T.Texture[] = [];

  // 1. Procedural Cosmic Nebula Sky Dome
  const domeGeo = new T.SphereGeometry(68, 24, 16);
  const domeMat = new T.ShaderMaterial({
    vertexShader: SPACE_DOME_VERT,
    fragmentShader: SPACE_DOME_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uZenith: { value: new T.Color(palette.zenith) },
      uMid: { value: new T.Color(palette.mid) },
      uNebulaA: { value: new T.Color(palette.nebulaA) },
      uNebulaB: { value: new T.Color(palette.nebulaB) },
    },
    side: T.BackSide,
    depthWrite: false,
    fog: false,
  });
  const dome = new T.Mesh(domeGeo, domeMat);
  dome.frustumCulled = false;
  dome.renderOrder = -100;
  root.add(dome);
  geometries.push(domeGeo);
  materials.push(domeMat);

  // Deterministic LCG seeded per palette
  let seed = 7919 + paletteKey.charCodeAt(0) * 131;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const starTex = createStarSpriteTexture();
  if (starTex) textures.push(starTex);

  const starTempColors = [0xdbeafe, 0xffffff, 0xfff3d6, 0xa5f3fc, 0xe0e7ff].map(c => new T.Color(c));

  const buildStarLayer = (count: number, minR: number, maxR: number, size: number, opacity: number) => {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const theta = rand() * Math.PI * 2;
      const s = Math.sqrt(Math.max(0, 1 - u * u));
      const radius = minR + rand() * (maxR - minR);
      pos[i * 3] = radius * s * Math.cos(theta);
      pos[i * 3 + 1] = radius * u;
      pos[i * 3 + 2] = radius * s * Math.sin(theta);
      const tint = starTempColors[i % starTempColors.length];
      const bright = 0.58 + rand() * 0.42;
      col[i * 3] = tint.r * bright;
      col[i * 3 + 1] = tint.g * bright;
      col[i * 3 + 2] = tint.b * bright;
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.BufferAttribute(col, 3));
    const mat = new T.PointsMaterial({
      map: starTex,
      size,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: T.AdditiveBlending,
      fog: false,
    });
    geometries.push(geo);
    materials.push(mat);
    const pts = new T.Points(geo, mat);
    pts.frustumCulled = false;
    return { pts, mat };
  };

  // 2. Two-depth 3D starfield
  const farCount = tier === 'low' ? 180 : tier === 'medium' ? 360 : 560;
  const nearCount = tier === 'low' ? 42 : tier === 'medium' ? 80 : 120;
  const farStars = buildStarLayer(farCount, 30, 56, 0.42, 0.85);
  const heroStars = buildStarLayer(nearCount, 20, 38, 0.72, 0.92);
  root.add(farStars.pts, heroStars.pts);

  // 3. Drifting 3D Cosmic Stardust Motes around the floating platforms (for parallax depth)
  const moteCount = tier === 'low' ? 36 : tier === 'medium' ? 72 : 110;
  const motePos = new Float32Array(moteCount * 3);
  const moteCol = new Float32Array(moteCount * 3);
  const motePalette = palette.moteColors.map(hex => new T.Color(hex));
  for (let i = 0; i < moteCount; i++) {
    motePos[i * 3] = (rand() - 0.5) * 20;
    motePos[i * 3 + 1] = (rand() - 0.5) * 12;
    motePos[i * 3 + 2] = (rand() - 0.5) * 18 - 1.5;
    const c = motePalette[i % motePalette.length];
    moteCol[i * 3] = c.r;
    moteCol[i * 3 + 1] = c.g;
    moteCol[i * 3 + 2] = c.b;
  }
  const moteGeo = new T.BufferGeometry();
  moteGeo.setAttribute('position', new T.BufferAttribute(motePos, 3));
  moteGeo.setAttribute('color', new T.BufferAttribute(moteCol, 3));
  const moteMat = new T.PointsMaterial({
    map: starTex,
    size: 0.16,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    blending: T.AdditiveBlending,
    fog: false,
  });
  const motes = new T.Points(moteGeo, moteMat);
  motes.frustumCulled = false;
  root.add(motes);
  geometries.push(moteGeo);
  materials.push(moteMat);

  // 4. Distant Rim-Lit Ringed Gas Planet + Counter-Balanced Crescent Moon in open deep space
  let planetGroup: T.Group | null = null;
  let moonGroup: T.Group | null = null;
  const basePlanetPos = opts.planetPosition ?? [-8.6, 1.35, -26.0];
  if (opts.showPlanet !== false) {
    planetGroup = new T.Group();
    planetGroup.name = 'distant-ringed-planet';
    planetGroup.position.set(basePlanetPos[0], basePlanetPos[1], basePlanetPos[2]);
    const sphereGeo = new T.SphereGeometry(1.95, 22, 18);
    const sphereMat = new T.ShaderMaterial({
      vertexShader: PLANET_VERT,
      fragmentShader: PLANET_FRAG,
      uniforms: {
        uRimColor: { value: new T.Color(palette.planetRim) },
      },
      fog: false,
    });
    const sphere = new T.Mesh(sphereGeo, sphereMat);
    const ringGeo = new T.PlaneGeometry(8.4, 8.4);
    const ringTex = createPlanetRingTexture(palette.ringTint);
    const ringMat = new T.MeshBasicMaterial({
      map: ringTex,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
      fog: false,
    });
    const ring = new T.Mesh(ringGeo, ringMat);
    ring.rotation.set(Math.PI / 2 - 0.34, 0.15, 0.32);
    planetGroup.add(sphere, ring);
    root.add(planetGroup);
    geometries.push(sphereGeo, ringGeo);
    materials.push(sphereMat, ringMat);
    if (ringTex) textures.push(ringTex);

    // Subtle secondary rim-lit crescent moon in the lower-right cosmic quadrant
    moonGroup = new T.Group();
    moonGroup.name = 'distant-crescent-moon';
    moonGroup.position.set(8.4, -3.2, -28.0);
    const moonGeo = new T.SphereGeometry(0.92, 18, 14);
    const moonMat = new T.ShaderMaterial({
      vertexShader: PLANET_VERT,
      fragmentShader: PLANET_FRAG,
      uniforms: {
        uRimColor: { value: new T.Color(palette.ringTint) },
      },
      fog: false,
    });
    const moonMesh = new T.Mesh(moonGeo, moonMat);
    moonGroup.add(moonMesh);
    root.add(moonGroup);
    geometries.push(moonGeo);
    materials.push(moonMat);
  }

  // 5. Pre-warmed Periodic Shooting Comets across deep space
  const cometTex = createCometTexture();
  if (cometTex) textures.push(cometTex);
  const cometGeo = new T.PlaneGeometry(2.8, 0.18);
  geometries.push(cometGeo);
  const cometSpecs = [
    { start: new T.Vector3(-22, 12, -28), dir: new T.Vector3(1.0, -0.34, 0.14).normalize(), speed: 15, period: 11.5, offset: 2.0, length: 3.1 },
    { start: new T.Vector3(20, 14, -32), dir: new T.Vector3(-1.0, -0.42, 0.10).normalize(), speed: 18, period: 15.0, offset: 7.5, length: 2.6 },
    { start: new T.Vector3(-18, -3, -30), dir: new T.Vector3(0.95, 0.28, 0.08).normalize(), speed: 14, period: 19.0, offset: 12.2, length: 2.4 },
  ].slice(0, tier === 'low' ? 1 : 3);

  const comets = cometSpecs.map(spec => {
    const mat = new T.MeshBasicMaterial({
      map: cometTex,
      color: 0xdff8ff,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
      fog: false,
    });
    materials.push(mat);
    const mesh = new T.Mesh(cometGeo, mat);
    mesh.scale.set(spec.length / 2.8, 1, 1);
    mesh.rotation.z = Math.atan2(spec.dir.y, spec.dir.x);
    mesh.visible = false;
    mesh.frustumCulled = false;
    root.add(mesh);
    return { spec, mesh, mat };
  });

  function setPrewarm(active: boolean) {
    for (const c of comets) {
      c.mesh.visible = active;
      if (active) {
        c.mesh.position.copy(c.spec.start);
        c.mat.opacity = 0.01;
      }
    }
  }

  let customCelestials = false;
  function setCelestialPositions(planetPos?: T.Vector3, moonPos?: T.Vector3, planetScale = 1) {
    customCelestials = true;
    if (planetGroup && planetPos) {
      planetGroup.position.copy(planetPos);
      planetGroup.scale.setScalar(planetScale);
    }
    if (moonGroup && moonPos) {
      moonGroup.position.copy(moonPos);
      moonGroup.scale.setScalar(planetScale);
    }
  }

  function update(timeSec: number, reduced: boolean, aspect?: number) {
    const t = reduced ? 0 : timeSec;
    domeMat.uniforms.uTime.value = t;
    farStars.pts.rotation.y = t * 0.008;
    heroStars.pts.rotation.y = -t * 0.012;
    heroStars.mat.opacity = reduced ? 0.84 : 0.76 + 0.18 * Math.sin(t * 1.45);
    motes.position.x = Math.sin(t * 0.16) * 0.45;
    motes.position.y = Math.cos(t * 0.22) * 0.32;
    motes.rotation.y = t * 0.018;

    if (planetGroup) {
      planetGroup.rotation.y = t * 0.016;
      if (!customCelestials && aspect !== undefined) {
        const portraitBlend = T.MathUtils.clamp((1.05 - aspect) / 0.58, 0, 1);
        planetGroup.position.set(
          T.MathUtils.lerp(basePlanetPos[0], -2.8, portraitBlend),
          T.MathUtils.lerp(basePlanetPos[1], 4.8, portraitBlend),
          basePlanetPos[2],
        );
        const pScale = T.MathUtils.lerp(1.0, 0.82, portraitBlend);
        planetGroup.scale.setScalar(pScale);
      }
    }
    if (moonGroup) {
      moonGroup.rotation.y = -t * 0.022;
      if (!customCelestials && aspect !== undefined) {
        const portraitBlend = T.MathUtils.clamp((1.05 - aspect) / 0.58, 0, 1);
        moonGroup.position.set(
          T.MathUtils.lerp(8.4, 2.9, portraitBlend),
          T.MathUtils.lerp(-3.2, -3.4, portraitBlend),
          -28.0,
        );
      }
    }

    for (const c of comets) {
      if (reduced) {
        c.mesh.visible = false;
        continue;
      }
      const cycle = (t + c.spec.offset) % c.spec.period;
      const flightDur = 1.65;
      if (cycle < flightDur) {
        const p = cycle / flightDur;
        c.mesh.visible = true;
        c.mesh.position.copy(c.spec.start).addScaledVector(c.spec.dir, cycle * c.spec.speed);
        c.mat.opacity = Math.sin(p * Math.PI) * 0.85;
      } else {
        c.mesh.visible = false;
      }
    }
  }

  function dispose() {
    geometries.forEach(g => g.dispose());
    materials.forEach(m => m.dispose());
    textures.forEach(tex => tex.dispose());
  }

  return { root, setPrewarm, setCelestialPositions, update, dispose };
}
