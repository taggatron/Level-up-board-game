import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import diffUrl from '../assets/textures/wood_table_diff.webp';
import roughUrl from '../assets/textures/wood_table_rough.webp';
import cardBackUrl from '../assets/textures/card_back.webp';
import type { BoardThemeId } from '../game/boardThemes';
import type { GraphicsProfile } from '../game/graphicsProfile';
import {
  applyOrbitDragDelta,
  clampPreviewPitch,
  computePreviewCameraDistance,
  createInitialOrbitState,
  DEFAULT_PREVIEW_PITCH,
  DEFAULT_PREVIEW_YAW,
  IDLE_RESUME_DELAY,
  normalizePreviewYaw,
  stepPreviewOrbit,
  type PreviewOrbitState,
} from '../game/miniBoardOrbit';

const THEME_IDS: readonly BoardThemeId[] = [
  'sunlit_wood',
  'classic_wood',
  'toybox_bright',
  'obsidian_glass',
];

const TARGET_CENTER = new THREE.Vector3(0, 0.22, 0.06);
const PREVIEW_FOV = 34;

interface ThemeSceneBundle {
  id: BoardThemeId;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  orbit: PreviewOrbitState;
  trophyGroup?: THREE.Group;
  trophyHalo?: THREE.Mesh;
  displayCanvas: HTMLCanvasElement | null;
  displayCtx: CanvasRenderingContext2D | null;
  cssWidth: number;
  cssHeight: number;
  visible: boolean;
  dirty: boolean;
  hasRenderedOnce: boolean;
  onOrientationChange?: (yaw: number, pitch: number) => void;
}

export interface MiniBoardEngineCallbacks {
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

function createSoftCircleTexture(hexColor = '#000000', peakAlpha = 0.85): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const col = new THREE.Color(hexColor);
    const r = Math.round(col.r * 255);
    const g = Math.round(col.g * 255);
    const b = Math.round(col.b * 255);
    const grad = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      size * 0.04,
      size * 0.5,
      size * 0.5,
      size * 0.5,
    );
    grad.addColorStop(0.0, `rgba(${r}, ${g}, ${b}, ${peakAlpha})`);
    grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${peakAlpha * 0.55})`);
    grad.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, 0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRectShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const drawRoundedRect = (x: number, y: number, w: number, h: number, r: number) => {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    };

    const passes = [
      { pad: 22, radius: 10, blur: 12, alpha: 0.36 },
      { pad: 20, radius: 8, blur: 6, alpha: 0.34 },
      { pad: 19, radius: 6, blur: 3, alpha: 0.24 },
    ];
    for (const pass of passes) {
      ctx.save();
      ctx.shadowColor = `rgba(6, 8, 12, ${pass.alpha})`;
      ctx.shadowBlur = pass.blur;
      ctx.fillStyle = `rgba(6, 8, 12, ${pass.alpha})`;
      drawRoundedRect(
        pass.pad,
        pass.pad,
        size - pass.pad * 2,
        size - pass.pad * 2,
        pass.radius,
      );
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    const edgeMask = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      size * 0.36,
      size * 0.5,
      size * 0.5,
      size * 0.5,
    );
    edgeMask.addColorStop(0.0, 'rgba(0,0,0,1)');
    edgeMask.addColorStop(0.84, 'rgba(0,0,0,1)');
    edgeMask.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = edgeMask;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRiserLabelTexture(label: string, color: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 56;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 56);
    ctx.font = '800 32px Plus Jakarta Sans, system-ui, sans-serif';
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 64, 29);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createObsidianCornerLabelTexture(label: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 64);
    ctx.font = '800 38px Plus Jakarta Sans, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(235, 252, 255, 0.9)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 12, 32);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBonusCardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 176;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 128, 176);
    grad.addColorStop(0, '#4ECDC4');
    grad.addColorStop(1, '#1E7F7A');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 176);

    ctx.strokeStyle = '#FFE66D';
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, 108, 156);

    ctx.fillStyle = '#FFE66D';
    ctx.beginPath();
    const cx = 64;
    const cy = 88;
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4 - Math.PI / 2;
      const rad = i % 2 === 0 ? 30 : 12;
      const x = cx + Math.cos(angle) * rad;
      const y = cy + Math.sin(angle) * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createObsidianCircuitTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(215, 238, 255, 0.46)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(20, 20, size - 40, size - 40);

    ctx.strokeStyle = 'rgba(94, 234, 212, 0.30)';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(34, 34, size - 68, size - 68);

    const drawLine = (x1: number, y1: number, x2: number, y2: number) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };
    const drawNode = (x: number, y: number, r = 3.5) => {
      ctx.fillStyle = 'rgba(186, 230, 253, 0.72)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };

    ctx.strokeStyle = 'rgba(215, 238, 255, 0.28)';
    ctx.lineWidth = 1.8;
    drawLine(34, 96, 140, 202);
    drawLine(size - 34, 96, size - 140, 202);
    drawLine(34, size - 110, 120, size - 196);
    drawLine(size - 34, size - 110, size - 120, size - 196);

    ctx.strokeStyle = 'rgba(186, 230, 253, 0.38)';
    drawLine(72, 280, 72, 412);
    drawLine(72, 412, 178, 412);
    drawNode(72, 280);
    drawNode(178, 412);

    drawLine(size - 72, 280, size - 72, 412);
    drawLine(size - 72, 412, size - 178, 412);
    drawNode(size - 72, 280);
    drawNode(size - 178, 412);

    const corners: [number, number][] = [
      [56, 56],
      [size - 56, 56],
      [56, size - 56],
      [size - 56, size - 56],
    ];
    for (const [cx, cy] of corners) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.48)';
      ctx.lineWidth = 2;
      ctx.strokeRect(-7, -7, 14, 14);
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createExtrudedSquarePawnGeo(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.11, -0.11);
  shape.lineTo(0.11, -0.11);
  shape.lineTo(0.11, 0.11);
  shape.lineTo(-0.11, 0.11);
  shape.lineTo(-0.11, -0.11);

  const hole = new THREE.Path();
  hole.moveTo(-0.06, -0.06);
  hole.lineTo(0.06, -0.06);
  hole.lineTo(0.06, 0.06);
  hole.lineTo(-0.06, 0.06);
  hole.lineTo(-0.06, -0.06);
  shape.holes.push(hole);

  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.01,
    bevelThickness: 0.01,
  });
}

function createExtrudedTrianglePawnGeo(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const r = 0.13;
  shape.moveTo(0, r);
  shape.lineTo(r * Math.cos(Math.PI / 6), -r * Math.sin(Math.PI / 6));
  shape.lineTo(-r * Math.cos(Math.PI / 6), -r * Math.sin(Math.PI / 6));
  shape.lineTo(0, r);

  const hole = new THREE.Path();
  const rIn = 0.06;
  hole.moveTo(0, rIn);
  hole.lineTo(rIn * Math.cos(Math.PI / 6), -rIn * Math.sin(Math.PI / 6));
  hole.lineTo(-rIn * Math.cos(Math.PI / 6), -rIn * Math.sin(Math.PI / 6));
  hole.lineTo(0, rIn);
  shape.holes.push(hole);

  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.01,
    bevelThickness: 0.01,
  });
}

function createStudioPmrem(
  renderer: THREE.WebGLRenderer,
  mode: 'light' | 'dark',
): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(mode === 'light' ? '#DCE8F0' : '#0B1220');

  const panelGeo = new THREE.PlaneGeometry(1, 1);
  const addPanel = (
    pos: [number, number, number],
    scale: [number, number, number],
    color: string,
    intensity: number,
  ) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(panelGeo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
  };

  if (mode === 'light') {
    addPanel([0, 9, 1], [14, 10, 1], '#FFF8EB', 1.9);
    addPanel([8, 4, 6], [7, 6, 1], '#FFF0D6', 1.5);
    addPanel([-8, 3, 4], [7, 5, 1], '#CBE4FA', 1.15);
    addPanel([0, 5, -9], [12, 4, 1], '#EBF5FF', 1.1);
  } else {
    addPanel([0, 9, 1], [11, 8, 1], '#FFE3BC', 1.75);
    addPanel([8, 4, 6], [6, 5, 1], '#FFCA88', 1.35);
    addPanel([-8, 3.5, 4], [7, 5, 1], '#4DEEEA', 1.45);
    addPanel([0, 4.5, -8], [10, 3.5, 1], '#38BDF8', 1.25);
  }

  const target = pmrem.fromScene(envScene, 0.04);
  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (obj.material instanceof THREE.Material) obj.material.dispose();
    }
  });
  panelGeo.dispose();
  pmrem.dispose();
  return target;
}

/**
 * Renders all four miniature 3D board style previews using a single shared offscreen
 * WebGLRenderer and blits only visible/dirty thumbnails onto each card's 2D canvas.
 * This keeps mobile WebGL context count at 1 and avoids scroll-overlay desync.
 */
export class MiniBoardStageEngine {
  private renderer: THREE.WebGLRenderer;
  private bundles = new Map<BoardThemeId, ThemeSceneBundle>();
  private disposableGeometries: THREE.BufferGeometry[] = [];
  private disposableMaterials: THREE.Material[] = [];
  private disposableTextures: THREE.Texture[] = [];
  private pmremTargets: THREE.WebGLRenderTarget[] = [];
  private profile: GraphicsProfile;
  private callbacks: MiniBoardEngineCallbacks;
  private maxDpr: number;
  private rafId: number | null = null;
  private lastTickMs = 0;
  private lastIdleDrawMs = 0;
  private elapsedSec = 0;
  private disposed = false;
  private contextLost = false;
  private rendererW = 0;
  private rendererH = 0;
  private handleVisibilityChange: () => void;
  private handleContextLost: (event: Event) => void;
  private handleContextRestored: () => void;

  constructor(profile: GraphicsProfile, callbacks: MiniBoardEngineCallbacks = {}) {
    this.profile = profile;
    this.callbacks = callbacks;
    this.maxDpr = profile.tier === 'high' ? 2 : profile.tier === 'medium' ? 1.5 : 1.25;

    // Pre-probe WebGL silently so unavailable drivers fall back cleanly without Three.js console errors
    const offscreenCanvas = document.createElement('canvas');
    const contextAttrs: WebGLContextAttributes = {
      alpha: true,
      antialias: profile.antialias,
      powerPreference: 'default',
      preserveDrawingBuffer: false,
      stencil: false,
      depth: true,
    };
    const glContext =
      (offscreenCanvas.getContext('webgl2', contextAttrs) as WebGL2RenderingContext | null) ??
      (offscreenCanvas.getContext('webgl', contextAttrs) as WebGLRenderingContext | null);
    if (!glContext) {
      throw new Error('WEBGL_UNAVAILABLE');
    }

    this.renderer = new THREE.WebGLRenderer({
      canvas: offscreenCanvas,
      context: glContext,
      alpha: true,
      antialias: profile.antialias,
      powerPreference: 'default',
      preserveDrawingBuffer: false,
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = false;
    this.renderer.setPixelRatio(1);

    const lightEnv = createStudioPmrem(this.renderer, 'light');
    const darkEnv = createStudioPmrem(this.renderer, 'dark');
    this.pmremTargets.push(lightEnv, darkEnv);

    // Shared textures & geometries across all 4 miniature boards
    const loader = new THREE.TextureLoader();
    const markAllDirty = () => {
      for (const b of this.bundles.values()) b.dirty = true;
      this.scheduleTick();
    };

    const woodDiff = loader.load(diffUrl, markAllDirty);
    woodDiff.wrapS = THREE.RepeatWrapping;
    woodDiff.wrapT = THREE.RepeatWrapping;
    woodDiff.repeat.set(2, 2);
    woodDiff.colorSpace = THREE.SRGBColorSpace;
    woodDiff.anisotropy = Math.min(4, profile.anisotropy);

    const woodRough = loader.load(roughUrl, markAllDirty);
    woodRough.wrapS = THREE.RepeatWrapping;
    woodRough.wrapT = THREE.RepeatWrapping;
    woodRough.repeat.set(2, 2);
    woodRough.colorSpace = THREE.NoColorSpace;
    woodRough.anisotropy = Math.min(4, profile.anisotropy);

    const cardBackTex = loader.load(cardBackUrl, markAllDirty);
    cardBackTex.colorSpace = THREE.SRGBColorSpace;

    const bonusTex = createBonusCardTexture();
    const rectShadowTex = createRectShadowTexture();
    const pieceShadowTex = createSoftCircleTexture('#000000', 0.72);
    const circuitTex = createObsidianCircuitTexture();
    const tealGlowTex = createSoftCircleTexture('#2DD4BF', 0.9);
    const violetGlowTex = createSoftCircleTexture('#C084FC', 0.9);
    const amberGlowTex = createSoftCircleTexture('#F59E0B', 0.9);
    const coralGlowTex = createSoftCircleTexture('#FF4D5A', 0.9);
    const pendantGlowTex = createSoftCircleTexture('#FFCC80', 0.75);

    const woodRiserLabels = ['L1', 'L2', 'L3', 'L4'].map((l, idx) =>
      createRiserLabelTexture(
        l,
        idx === 3 ? 'rgba(255, 243, 196, 0.92)' : 'rgba(255, 255, 255, 0.75)',
      ),
    );
    const toyboxRiserLabels = ['L1', 'L2', 'L3', 'L4'].map((l) =>
      createRiserLabelTexture(l, 'rgba(20, 62, 62, 0.78)'),
    );
    const obsCornerLabels = ['L1', 'L2', 'L3', 'L4'].map((l) =>
      createObsidianCornerLabelTexture(l),
    );
    const boardGroundShadowTex = createSoftCircleTexture('#080C14', 0.65);

    this.disposableTextures.push(
      woodDiff,
      woodRough,
      cardBackTex,
      bonusTex,
      rectShadowTex,
      pieceShadowTex,
      circuitTex,
      tealGlowTex,
      violetGlowTex,
      amberGlowTex,
      coralGlowTex,
      pendantGlowTex,
      boardGroundShadowTex,
      ...woodRiserLabels,
      ...toyboxRiserLabels,
      ...obsCornerLabels,
    );

    const seg = profile.tier === 'high' ? 3 : 2;
    const sharedGeos = {
      slabWood: this.trackGeo(new RoundedBoxGeometry(6, 0.24, 6, seg, 0.06)),
      slabToybox: this.trackGeo(new RoundedBoxGeometry(6, 0.24, 6, seg, 0.1)),
      slabObsidian: this.trackGeo(new RoundedBoxGeometry(6, 0.22, 6, seg, 0.08)),
      plinthCraft: this.trackGeo(new THREE.CylinderGeometry(2.55, 2.25, 0.18, 8)),
      plinthObsidian: this.trackGeo(new THREE.BoxGeometry(5.92, 0.05, 5.92)),
      steps: [0, 1, 2, 3].map((idx) =>
        this.trackGeo(new RoundedBoxGeometry(3.0, 0.32 * (idx + 1), 0.74, seg, 0.055)),
      ),
      squarePawn: this.trackGeo(createExtrudedSquarePawnGeo()),
      trianglePawn: this.trackGeo(createExtrudedTrianglePawnGeo()),
      cardStack: this.trackGeo(new THREE.BoxGeometry(0.5, 0.22, 0.7)),
      plane1: this.trackGeo(new THREE.PlaneGeometry(1, 1)),
      circleShadow: this.trackGeo(new THREE.CircleGeometry(0.28, 22)),
      padDisc: this.trackGeo(new THREE.CircleGeometry(0.26, 22)),
      padRing: this.trackGeo(new THREE.RingGeometry(0.22, 0.27, 22)),
      cornerPinWood: this.trackGeo(new THREE.CylinderGeometry(0.06, 0.065, 0.08, 12)),
      cornerStudToybox: this.trackGeo(new THREE.CylinderGeometry(0.115, 0.115, 0.2, 14)),
      cornerCapObs: this.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 0.15, 12)),
      trophyGem: this.trackGeo(new THREE.OctahedronGeometry(0.2, 0)),
      trophyHalo: this.trackGeo(new THREE.TorusGeometry(0.34, 0.022, 8, 28)),
    };

    const sharedPawnYellowMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#FFE66D',
        roughness: 0.2,
        metalness: 0.08,
        clearcoat: profile.useClearcoat ? 1.0 : 0.35,
        clearcoatRoughness: 0.1,
      }),
    );
    const sharedPawnRedMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#FF6B6B',
        roughness: 0.2,
        metalness: 0.08,
        clearcoat: profile.useClearcoat ? 1.0 : 0.35,
        clearcoatRoughness: 0.1,
      }),
    );

    const cardSideMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#F7F4EC', roughness: 0.72 }),
    );
    const triviaTopMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: cardBackTex, roughness: 0.45 }),
    );
    const bonusTopMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: bonusTex, roughness: 0.45 }),
    );
    const triviaStackMats = [
      cardSideMat,
      cardSideMat,
      triviaTopMat,
      cardSideMat,
      cardSideMat,
      cardSideMat,
    ];
    const bonusStackMats = [
      cardSideMat,
      cardSideMat,
      bonusTopMat,
      cardSideMat,
      cardSideMat,
      cardSideMat,
    ];

    THEME_IDS.forEach((id, themeIdx) => {
      const scene = new THREE.Scene();
      const isLight = id === 'sunlit_wood' || id === 'toybox_bright';
      const isObsidian = id === 'obsidian_glass';
      const isToybox = id === 'toybox_bright';
      const isEvening = id === 'classic_wood';
      scene.environment = isLight ? lightEnv.texture : darkEnv.texture;

      // Studio lighting matched per theme
      const hemi = new THREE.HemisphereLight(
        isLight ? '#FFF8EC' : isObsidian ? '#B8CFE6' : '#FFEAD0',
        isLight ? '#D6C4AE' : isObsidian ? '#080D18' : '#241B15',
        id === 'sunlit_wood' ? 0.66 : isToybox ? 0.68 : isObsidian ? 0.54 : 0.52,
      );
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(
        id === 'sunlit_wood'
          ? '#FFF1DA'
          : isToybox
            ? '#FFF9EE'
            : isObsidian
              ? '#FFE5C2'
              : '#FFD59E',
        id === 'sunlit_wood' ? 1.24 : isToybox ? 1.12 : isObsidian ? 1.22 : 1.7,
      );
      keyLight.position.set(7.5, 11.5, 6.5);
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight(
        isObsidian ? '#5BCDE8' : isLight ? '#B6D4F0' : '#7CA7D6',
        isObsidian ? 0.82 : isEvening ? 0.42 : 0.46,
      );
      fillLight.position.set(-8.5, 5.5, 4.5);
      scene.add(fillLight);

      const rimLight = new THREE.DirectionalLight(
        isObsidian ? '#4DEEEA' : isEvening ? '#FFCE8A' : '#C8DCF0',
        isObsidian ? 0.55 : isEvening ? 0.45 : 0.22,
      );
      rimLight.position.set(-2.0, 10.0, -6.5);
      scene.add(rimLight);

      const boardRoot = new THREE.Group();
      scene.add(boardRoot);

      // 1. Tabletop Slab
      let slabMat: THREE.Material;
      let slabGeo: THREE.BufferGeometry;
      if (isObsidian) {
        slabGeo = sharedGeos.slabObsidian;
        slabMat = this.trackMat(
          new THREE.MeshPhysicalMaterial({
            color: '#0A1019',
            roughness: 0.12,
            metalness: 0.3,
            clearcoat: profile.useClearcoat ? 1.0 : 0.5,
            clearcoatRoughness: 0.08,
            envMapIntensity: 1.0,
          }),
        );
      } else if (isToybox) {
        slabGeo = sharedGeos.slabToybox;
        slabMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            color: '#F2EAD9',
            roughness: 0.76,
            metalness: 0.0,
            envMapIntensity: 0.25,
          }),
        );
      } else {
        slabGeo = sharedGeos.slabWood;
        slabMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            map: woodDiff,
            roughnessMap: woodRough,
            color: isEvening ? '#BC8E67' : '#E8D4BE',
            roughness: isEvening ? 0.78 : 0.86,
            metalness: 0.02,
            envMapIntensity: isEvening ? 0.55 : 0.3,
          }),
        );
      }
      const slab = new THREE.Mesh(slabGeo, slabMat);
      slab.position.set(0, -0.11, 0);
      boardRoot.add(slab);

      // 1b. Sculpted Tabletop Plinth & Grounding Shadow (matches BoardEnvironment.tsx)
      if (isObsidian) {
        const obsBaseMat = this.trackMat(
          new THREE.MeshStandardMaterial({ color: '#05080D', roughness: 0.6, metalness: 0.3 }),
        );
        const obsBase = new THREE.Mesh(sharedGeos.plinthObsidian, obsBaseMat);
        obsBase.position.set(0, -0.235, 0);
        boardRoot.add(obsBase);

        const obsBounceMat = this.trackMat(
          new THREE.MeshBasicMaterial({
            map: tealGlowTex,
            transparent: true,
            opacity: 0.24,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        );
        const obsBounce = new THREE.Mesh(sharedGeos.plane1, obsBounceMat);
        obsBounce.scale.set(8.2, 8.2, 1);
        obsBounce.position.set(0, -0.28, 0);
        obsBounce.rotation.x = -Math.PI / 2;
        boardRoot.add(obsBounce);
      } else {
        const plinthMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            color: isToybox ? '#CBD9E6' : '#2C221D',
            roughness: isToybox ? 0.72 : 0.65,
            metalness: isToybox ? 0.05 : 0.2,
          }),
        );
        const plinth = new THREE.Mesh(sharedGeos.plinthCraft, plinthMat);
        plinth.position.set(0, -0.3, 0);
        boardRoot.add(plinth);

        const groundShadowMat = this.trackMat(
          new THREE.MeshBasicMaterial({
            map: boardGroundShadowTex,
            transparent: true,
            opacity: isToybox ? 0.24 : isEvening ? 0.45 : 0.26,
            depthWrite: false,
          }),
        );
        const groundShadow = new THREE.Mesh(sharedGeos.plane1, groundShadowMat);
        groundShadow.scale.set(7.4, 7.4, 1);
        groundShadow.position.set(0, -0.44, 0);
        groundShadow.rotation.x = -Math.PI / 2;
        boardRoot.add(groundShadow);
      }

      // 2. Theme-specific Table Frame & Surface Accents
      const corners: [number, number][] = [
        [-3.02, -3.02],
        [3.02, -3.02],
        [-3.02, 3.02],
        [3.02, 3.02],
      ];

      if (isObsidian) {
        const circuitMat = this.trackMat(
          new THREE.MeshBasicMaterial({
            map: circuitTex,
            transparent: true,
            depthWrite: false,
          }),
        );
        const circuitMesh = new THREE.Mesh(sharedGeos.plane1, circuitMat);
        circuitMesh.scale.set(5.9, 5.9, 1);
        circuitMesh.position.set(0, 0.003, 0);
        circuitMesh.rotation.x = -Math.PI / 2;
        boardRoot.add(circuitMesh);

        const glowPoolMat = this.trackMat(
          new THREE.MeshBasicMaterial({
            map: tealGlowTex,
            transparent: true,
            opacity: 0.24,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        );
        const glowPool = new THREE.Mesh(sharedGeos.plane1, glowPoolMat);
        glowPool.scale.set(4.1, 4.3, 1);
        glowPool.position.set(0, 0.004, 0.3);
        glowPool.rotation.x = -Math.PI / 2;
        boardRoot.add(glowPool);

        const ledMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            color: '#5EEAD4',
            emissive: '#38BDF8',
            emissiveIntensity: 1.85,
            toneMapped: false,
          }),
        );
        const bevelMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            color: '#2B3646',
            metalness: 0.85,
            roughness: 0.22,
          }),
        );
        const capMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            color: '#334155',
            metalness: 0.85,
            roughness: 0.22,
          }),
        );

        const ledH = this.trackGeo(new THREE.BoxGeometry(5.84, 0.055, 0.04));
        const ledV = this.trackGeo(new THREE.BoxGeometry(0.04, 0.055, 5.84));
        const bevH = this.trackGeo(new THREE.BoxGeometry(6.1, 0.05, 0.06));
        const bevV = this.trackGeo(new THREE.BoxGeometry(0.06, 0.05, 6.1));

        for (const z of [-3.02, 3.02]) {
          const m = new THREE.Mesh(ledH, ledMat);
          m.position.set(0, -0.08, z);
          boardRoot.add(m);
          const b = new THREE.Mesh(bevH, bevelMat);
          b.position.set(0, -0.01, z * 0.995);
          boardRoot.add(b);
        }
        for (const x of [-3.02, 3.02]) {
          const m = new THREE.Mesh(ledV, ledMat);
          m.position.set(x, -0.08, 0);
          boardRoot.add(m);
          const b = new THREE.Mesh(bevV, bevelMat);
          b.position.set(x * 0.995, -0.01, 0);
          boardRoot.add(b);
        }
        for (const [cx, cz] of corners) {
          const cap = new THREE.Mesh(sharedGeos.cornerCapObs, capMat);
          cap.position.set(cx, -0.05, cz);
          boardRoot.add(cap);
        }
      } else if (isToybox) {
        const bumperMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            color: '#32BFB5',
            roughness: 0.58,
            metalness: 0.0,
            envMapIntensity: 0.28,
          }),
        );
        const studMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            color: '#FACC15',
            roughness: 0.48,
            metalness: 0.02,
            envMapIntensity: 0.3,
          }),
        );
        const railH = this.trackGeo(new RoundedBoxGeometry(6.2, 0.16, 0.14, 2, 0.05));
        const railV = this.trackGeo(new RoundedBoxGeometry(0.14, 0.16, 6.2, 2, 0.05));
        for (const z of [-3.03, 3.03]) {
          const r = new THREE.Mesh(railH, bumperMat);
          r.position.set(0, -0.04, z);
          boardRoot.add(r);
        }
        for (const x of [-3.03, 3.03]) {
          const r = new THREE.Mesh(railV, bumperMat);
          r.position.set(x, -0.04, 0);
          boardRoot.add(r);
        }
        for (const [cx, cz] of corners) {
          const stud = new THREE.Mesh(sharedGeos.cornerStudToybox, studMat);
          stud.position.set(cx, 0.01, cz);
          boardRoot.add(stud);
        }
      } else {
        // Boutique Tabletop & Evening Walnut raised oiled walnut lip + brushed brass inner inlay
        const rimMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            color: isEvening ? '#2B140B' : '#3B1E12',
            roughness: 0.76,
            metalness: 0.04,
          }),
        );
        const brassMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            color: isEvening ? '#D9B155' : '#C8A24A',
            metalness: 0.82,
            roughness: 0.3,
          }),
        );
        const pinMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            color: '#DFB943',
            metalness: 0.86,
            roughness: 0.24,
          }),
        );

        const rimH = this.trackGeo(new RoundedBoxGeometry(6.18, 0.16, 0.14, 2, 0.025));
        const rimV = this.trackGeo(new RoundedBoxGeometry(0.14, 0.16, 6.18, 2, 0.025));
        const inlayH = this.trackGeo(new THREE.BoxGeometry(5.9, 0.016, 0.032));
        const inlayV = this.trackGeo(new THREE.BoxGeometry(0.032, 0.016, 5.9));

        for (const z of [-3.03, 3.03]) {
          const r = new THREE.Mesh(rimH, rimMat);
          r.position.set(0, -0.04, z);
          boardRoot.add(r);
          const inl = new THREE.Mesh(inlayH, brassMat);
          inl.position.set(0, 0.008, z * 0.97);
          boardRoot.add(inl);
        }
        for (const x of [-3.03, 3.03]) {
          const r = new THREE.Mesh(rimV, rimMat);
          r.position.set(x, -0.04, 0);
          boardRoot.add(r);
          const inl = new THREE.Mesh(inlayV, brassMat);
          inl.position.set(x * 0.97, 0.008, 0);
          boardRoot.add(inl);
        }
        for (const [cx, cz] of corners) {
          const pin = new THREE.Mesh(sharedGeos.cornerPinWood, pinMat);
          pin.position.set(cx, 0.025, cz);
          boardRoot.add(pin);
        }

        if (isEvening) {
          const pendantMat = this.trackMat(
            new THREE.MeshBasicMaterial({
              map: pendantGlowTex,
              transparent: true,
              opacity: 0.22,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            }),
          );
          const pendantPool = new THREE.Mesh(sharedGeos.plane1, pendantMat);
          pendantPool.scale.set(4.8, 4.8, 1);
          pendantPool.position.set(0, 0.005, 0.2);
          pendantPool.rotation.x = -Math.PI / 2;
          boardRoot.add(pendantPool);
        }
      }

      // 3. Staircase Contact AO Shadow
      const stairShadowMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          map: rectShadowTex,
          transparent: true,
          opacity: isObsidian ? 0.64 : isToybox ? 0.34 : 0.52,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        }),
      );
      const stairShadow = new THREE.Mesh(sharedGeos.plane1, stairShadowMat);
      stairShadow.scale.set(3.8, 3.9, 1);
      stairShadow.position.set(-0.03, 0.005, -0.22);
      stairShadow.rotation.x = -Math.PI / 2;
      boardRoot.add(stairShadow);

      // 4. Four Stepped Tiers (L1–L4)
      const stepPalette = isToybox
        ? ['#32BFB5', '#42CBC1', '#5AD6CD', '#2BB4AA']
        : isEvening
          ? ['#3E9289', '#49A399', '#57B3A9', '#44988F']
          : ['#439C92', '#4EAD9F', '#5EBEB2', '#48A49A'];

      const padDiscMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#0F1C28',
          roughness: 0.65,
          transparent: true,
          opacity: 0.3,
        }),
      );
      const yellowRingMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: isToybox ? '#EAB308' : '#FFE66D',
          transparent: true,
          opacity: 0.58,
          toneMapped: false,
        }),
      );
      const redRingMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: '#FF6B6B',
          transparent: true,
          opacity: 0.58,
          toneMapped: false,
        }),
      );
      const dividerMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: '#356D68', roughness: 0.6 }),
      );
      const summitTrimMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: isToybox ? '#FFE66D' : isObsidian ? '#FBBF24' : '#C8A24A',
          metalness: isToybox ? 0.05 : 0.84,
          roughness: isToybox ? 0.5 : isObsidian ? 0.18 : 0.28,
          emissive: isObsidian ? '#FBBF24' : '#000000',
          emissiveIntensity: isObsidian ? 0.55 : 0,
        }),
      );
      const obsStepMat = isObsidian
        ? this.trackMat(
            new THREE.MeshPhysicalMaterial({
              color: '#7AEAE8',
              transparent: true,
              opacity: 0.78,
              depthWrite: true,
              roughness: 0.18,
              metalness: 0.06,
              clearcoat: profile.useClearcoat ? 1.0 : 0.4,
              clearcoatRoughness: 0.1,
              emissive: '#147A82',
              emissiveIntensity: 0.26,
            }),
          )
        : null;
      const obsBevelMat = isObsidian
        ? this.trackMat(
            new THREE.MeshBasicMaterial({
              color: '#B4F8F6',
              transparent: true,
              opacity: 0.62,
            }),
          )
        : null;

      const trimFrontGeo = this.trackGeo(new THREE.BoxGeometry(2.96, 0.045, 0.05));
      const trimSideGeo = this.trackGeo(new THREE.BoxGeometry(0.05, 0.045, 0.72));
      const dividerGeo = this.trackGeo(new THREE.BoxGeometry(0.042, 0.014, 0.46));
      const obsBevelGeo = this.trackGeo(new THREE.BoxGeometry(2.92, 0.018, 0.022));

      for (let idx = 0; idx < 4; idx++) {
        const h = 0.32 * (idx + 1);
        const z = 0.95 - idx * 0.78;
        const isSummit = idx === 3;
        const stepGroup = new THREE.Group();
        stepGroup.position.set(0, 0, z);
        boardRoot.add(stepGroup);

        const stepMat =
          obsStepMat ??
          this.trackMat(
            new THREE.MeshPhysicalMaterial({
              color: stepPalette[idx],
              roughness: isToybox ? 0.64 : 0.52,
              metalness: isToybox ? 0.0 : 0.04,
              clearcoat: profile.useClearcoat ? (isToybox ? 0.06 : 0.16) : 0,
              clearcoatRoughness: 0.5,
              envMapIntensity: 0.55,
            }),
          );
        const stepMesh = new THREE.Mesh(sharedGeos.steps[idx], stepMat);
        stepMesh.position.set(0, h / 2, 0);
        stepGroup.add(stepMesh);

        if (isSummit) {
          for (const tz of [0.35, -0.35]) {
            const m = new THREE.Mesh(trimFrontGeo, summitTrimMat);
            m.position.set(0, h - 0.012, tz);
            stepGroup.add(m);
          }
          for (const tx of [-1.47, 1.47]) {
            const m = new THREE.Mesh(trimSideGeo, summitTrimMat);
            m.position.set(tx, h - 0.012, 0);
            stepGroup.add(m);
          }
        }

        if (isObsidian && !isSummit && obsBevelMat) {
          const bev = new THREE.Mesh(obsBevelGeo, obsBevelMat);
          bev.position.set(0, h - 0.012, 0.36);
          stepGroup.add(bev);
        }

        if (isObsidian) {
          const cornerLabelMat = this.trackMat(
            new THREE.MeshBasicMaterial({
              map: obsCornerLabels[idx],
              transparent: true,
              depthWrite: false,
            }),
          );
          const cornerLabel = new THREE.Mesh(sharedGeos.plane1, cornerLabelMat);
          cornerLabel.scale.set(0.38, 0.19, 1);
          cornerLabel.position.set(-1.22, h + 0.006, 0.21);
          cornerLabel.rotation.x = -Math.PI / 2;
          stepGroup.add(cornerLabel);
        }

        if (!isObsidian) {
          const labelTex = isToybox ? toyboxRiserLabels[idx] : woodRiserLabels[idx];
          const labelMat = this.trackMat(
            new THREE.MeshBasicMaterial({ map: labelTex, transparent: true, depthWrite: false }),
          );
          const labelMesh = new THREE.Mesh(sharedGeos.plane1, labelMat);
          labelMesh.scale.set(0.42, 0.18, 1);
          labelMesh.position.set(0, h - 0.15, 0.376);
          stepGroup.add(labelMesh);

          if (!isToybox) {
            const div = new THREE.Mesh(dividerGeo, isSummit ? summitTrimMat : dividerMat);
            div.position.set(0, h + 0.008, -0.01);
            stepGroup.add(div);
          }

          for (const [px, rMat] of [
            [-0.8, yellowRingMat],
            [0.8, redRingMat],
          ] as const) {
            const disc = new THREE.Mesh(sharedGeos.padDisc, padDiscMat);
            disc.position.set(px, h + 0.004, 0);
            disc.rotation.x = -Math.PI / 2;
            stepGroup.add(disc);

            const ring = new THREE.Mesh(sharedGeos.padRing, rMat);
            ring.position.set(px, h + 0.006, 0);
            ring.rotation.x = -Math.PI / 2;
            stepGroup.add(ring);
          }
        }
      }

      // 5. Iconic Game Pieces (Yellow Square on L3 left, Red Triangle on L2 right)
      const pieceShadowMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          map: pieceShadowTex,
          transparent: true,
          opacity: isObsidian ? 0.52 : 0.45,
          depthWrite: false,
        }),
      );

      const addMiniPiece = (
        geo: THREE.BufferGeometry,
        mat: THREE.Material,
        glowTex: THREE.Texture,
        px: number,
        tierIdx: number,
      ) => {
        const yTop = 0.32 * (tierIdx + 1);
        const pz = 0.95 - tierIdx * 0.78;
        const g = new THREE.Group();
        g.position.set(px, yTop, pz);

        const sh = new THREE.Mesh(sharedGeos.circleShadow, pieceShadowMat);
        sh.position.set(0, 0.006, 0);
        sh.rotation.x = -Math.PI / 2;
        g.add(sh);

        if (isObsidian) {
          const glowMat = this.trackMat(
            new THREE.MeshBasicMaterial({
              map: glowTex,
              transparent: true,
              opacity: 0.42,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            }),
          );
          const glow = new THREE.Mesh(sharedGeos.plane1, glowMat);
          glow.scale.set(0.82, 0.82, 1);
          glow.position.set(0, 0.008, 0);
          glow.rotation.x = -Math.PI / 2;
          g.add(glow);
        }

        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(0, 0.016, 0);
        mesh.rotation.x = -Math.PI / 2;
        mesh.scale.set(1.68, 1.68, 1.68);
        g.add(mesh);
        boardRoot.add(g);
      };

      addMiniPiece(sharedGeos.squarePawn, sharedPawnYellowMat, amberGlowTex, -0.8, 2);
      addMiniPiece(sharedGeos.trianglePawn, sharedPawnRedMat, coralGlowTex, 0.8, 1);

      // 6. Toybox Floating Summit Diamond Trophy
      let trophyGroup: THREE.Group | undefined;
      let trophyHalo: THREE.Mesh | undefined;
      if (isToybox) {
        trophyGroup = new THREE.Group();
        trophyGroup.position.set(0, 0.32 * 4 + 0.56, 0.95 - 3 * 0.78);

        const gemMat = this.trackMat(
          new THREE.MeshPhysicalMaterial({
            color: '#F59E0B',
            emissive: '#B45309',
            emissiveIntensity: 0.42,
            metalness: 0.72,
            roughness: 0.18,
            clearcoat: profile.useClearcoat ? 1.0 : 0.4,
          }),
        );
        const gem = new THREE.Mesh(sharedGeos.trophyGem, gemMat);
        gem.scale.set(1, 1.38, 1);
        trophyGroup.add(gem);

        const haloMat = this.trackMat(
          new THREE.MeshBasicMaterial({
            color: '#F59E0B',
            transparent: true,
            opacity: 0.9,
            toneMapped: false,
          }),
        );
        trophyHalo = new THREE.Mesh(sharedGeos.trophyHalo, haloMat);
        trophyHalo.rotation.x = Math.PI / 2.6;
        trophyGroup.add(trophyHalo);
        boardRoot.add(trophyGroup);
      }

      // 7. Miniature Trivia & Bonus Card Decks in Front
      const trayOuterGeo = this.trackGeo(new THREE.BoxGeometry(0.76, 0.018, 0.96));
      const trayInnerGeo = this.trackGeo(new THREE.BoxGeometry(0.66, 0.02, 0.86));
      const deckConfigs: Array<{
        pos: [number, number, number];
        rotY: number;
        isTrivia: boolean;
      }> = [
        { pos: [0, 0, 2.22], rotY: 0, isTrivia: true },
        { pos: [1.52, 0, 2.22], rotY: -Math.PI / 8, isTrivia: false },
      ];

      for (const cfg of deckConfigs) {
        const deckGroup = new THREE.Group();
        deckGroup.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
        deckGroup.rotation.y = cfg.rotY;

        if (isObsidian) {
          const glowMat = this.trackMat(
            new THREE.MeshBasicMaterial({
              map: cfg.isTrivia ? violetGlowTex : tealGlowTex,
              transparent: true,
              opacity: 0.42,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            }),
          );
          const glow = new THREE.Mesh(sharedGeos.plane1, glowMat);
          glow.scale.set(1.22, 1.42, 1);
          glow.position.set(0, 0.004, 0);
          glow.rotation.x = -Math.PI / 2;
          deckGroup.add(glow);

          const rimMat = this.trackMat(
            new THREE.MeshStandardMaterial({
              color: cfg.isTrivia ? '#C084FC' : '#5EEAD4',
              emissive: cfg.isTrivia ? '#C084FC' : '#5EEAD4',
              emissiveIntensity: 1.35,
              toneMapped: false,
            }),
          );
          const bedMat = this.trackMat(
            new THREE.MeshStandardMaterial({ color: '#0A1019', roughness: 0.18, metalness: 0.4 }),
          );
          const outer = new THREE.Mesh(trayOuterGeo, rimMat);
          outer.position.set(0, 0.01, 0);
          deckGroup.add(outer);
          const inner = new THREE.Mesh(trayInnerGeo, bedMat);
          inner.position.set(0, 0.014, 0);
          deckGroup.add(inner);
        } else if (isToybox) {
          const rimMat = this.trackMat(
            new THREE.MeshStandardMaterial({
              color: cfg.isTrivia ? '#9D4EDD' : '#4ECDC4',
              roughness: 0.62,
            }),
          );
          const bedMat = this.trackMat(
            new THREE.MeshStandardMaterial({ color: '#E2EAEF', roughness: 0.78 }),
          );
          const outer = new THREE.Mesh(trayOuterGeo, rimMat);
          outer.position.set(0, 0.009, 0);
          deckGroup.add(outer);
          const inner = new THREE.Mesh(trayInnerGeo, bedMat);
          inner.position.set(0, 0.012, 0);
          deckGroup.add(inner);
        } else {
          const brassMat = this.trackMat(
            new THREE.MeshStandardMaterial({ color: '#C8A24A', metalness: 0.8, roughness: 0.32 }),
          );
          const feltMat = this.trackMat(
            new THREE.MeshStandardMaterial({ color: '#1D3532', roughness: 0.94 }),
          );
          const outer = new THREE.Mesh(trayOuterGeo, brassMat);
          outer.position.set(0, 0.01, 0);
          deckGroup.add(outer);
          const inner = new THREE.Mesh(trayInnerGeo, feltMat);
          inner.position.set(0, 0.014, 0);
          deckGroup.add(inner);
        }

        const stack = new THREE.Mesh(
          sharedGeos.cardStack,
          cfg.isTrivia ? triviaStackMats : bonusStackMats,
        );
        stack.position.set(0, 0.13, 0);
        deckGroup.add(stack);
        boardRoot.add(deckGroup);
      }

      const camera = new THREE.PerspectiveCamera(PREVIEW_FOV, 1.6, 0.2, 40);
      const orbit = createInitialOrbitState(themeIdx);

      this.bundles.set(id, {
        id,
        scene,
        camera,
        orbit,
        trophyGroup,
        trophyHalo,
        displayCanvas: null,
        displayCtx: null,
        cssWidth: 0,
        cssHeight: 0,
        visible: true,
        dirty: true,
        hasRenderedOnce: false,
      });
    });

    this.handleVisibilityChange = () => {
      if (this.disposed || this.contextLost) return;
      if (document.hidden) {
        this.stopLoop();
      } else {
        this.lastTickMs = performance.now();
        this.scheduleTick();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }

    this.handleContextLost = (event: Event) => {
      event.preventDefault();
      if (this.disposed) return;
      this.contextLost = true;
      this.stopLoop();
      // Preserve last rendered 2D canvas snapshots; only fall back to 2D swatch if nothing rendered yet
      let anyRendered = false;
      for (const b of this.bundles.values()) {
        if (b.hasRenderedOnce) {
          anyRendered = true;
          break;
        }
      }
      if (!anyRendered) {
        this.callbacks.onContextLost?.();
      }
    };

    this.handleContextRestored = () => {
      if (this.disposed) return;
      this.contextLost = false;

      for (const rt of this.pmremTargets) rt.dispose();
      this.pmremTargets = [];
      const nextLightEnv = createStudioPmrem(this.renderer, 'light');
      const nextDarkEnv = createStudioPmrem(this.renderer, 'dark');
      this.pmremTargets.push(nextLightEnv, nextDarkEnv);

      for (const tex of this.disposableTextures) {
        tex.needsUpdate = true;
      }

      this.rendererW = 0;
      this.rendererH = 0;

      for (const bundle of this.bundles.values()) {
        const isLight = bundle.id === 'sunlit_wood' || bundle.id === 'toybox_bright';
        bundle.scene.environment = isLight ? nextLightEnv.texture : nextDarkEnv.texture;
        bundle.dirty = true;
      }

      this.callbacks.onContextRestored?.();

      for (const bundle of this.bundles.values()) {
        if (bundle.visible && bundle.displayCanvas) {
          this.renderBundle(bundle);
        }
      }
      this.lastTickMs = performance.now();
      this.scheduleTick();
    };

    offscreenCanvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    offscreenCanvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.disposableGeometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.disposableMaterials.push(mat);
    return mat;
  }

  registerCanvas(
    id: BoardThemeId,
    canvas: HTMLCanvasElement | null,
    onOrientationChange?: (yaw: number, pitch: number) => void,
  ): void {
    const bundle = this.bundles.get(id);
    if (!bundle || this.disposed) return;

    bundle.displayCanvas = canvas;
    bundle.displayCtx = canvas ? canvas.getContext('2d') : null;
    bundle.onOrientationChange = onOrientationChange;

    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      if (rect.width >= 2 && rect.height >= 2) {
        this.setSize(id, rect.width, rect.height);
      }
      bundle.dirty = true;
      onOrientationChange?.(bundle.orbit.yaw, bundle.orbit.pitch);
      this.renderBundle(bundle);
      this.scheduleTick();
    }
  }

  setSize(id: BoardThemeId, cssWidth: number, cssHeight: number): void {
    const bundle = this.bundles.get(id);
    if (!bundle || this.disposed) return;
    const w = Math.max(0, Math.round(cssWidth));
    const h = Math.max(0, Math.round(cssHeight));
    if (w < 2 || h < 2) return;

    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    const pw = Math.max(2, Math.round(w * dpr));
    const ph = Math.max(2, Math.round(h * dpr));
    const canvasNeedsResize =
      bundle.displayCanvas !== null &&
      (bundle.displayCanvas.width !== pw || bundle.displayCanvas.height !== ph);

    if (bundle.cssWidth === w && bundle.cssHeight === h && !canvasNeedsResize) return;

    bundle.cssWidth = w;
    bundle.cssHeight = h;
    bundle.dirty = true;

    if (bundle.displayCanvas && canvasNeedsResize) {
      bundle.displayCanvas.width = pw;
      bundle.displayCanvas.height = ph;
    }

    this.renderBundle(bundle);
    this.scheduleTick();
  }

  setVisibility(id: BoardThemeId, visible: boolean): void {
    const bundle = this.bundles.get(id);
    if (!bundle || this.disposed) return;
    if (bundle.visible === visible) return;
    bundle.visible = visible;
    if (visible) {
      bundle.dirty = true;
      this.renderBundle(bundle);
      this.scheduleTick();
    }
  }

  beginDrag(id: BoardThemeId): void {
    const bundle = this.bundles.get(id);
    if (!bundle || this.disposed) return;
    bundle.orbit.isDragging = true;
    bundle.orbit.velYaw = 0;
    bundle.orbit.velPitch = 0;
    bundle.orbit.idlePauseRemaining = IDLE_RESUME_DELAY;
    bundle.onOrientationChange?.(bundle.orbit.yaw, bundle.orbit.pitch);
  }

  drag(id: BoardThemeId, dx: number, dy: number, dtSec: number): void {
    const bundle = this.bundles.get(id);
    if (!bundle || this.disposed) return;
    applyOrbitDragDelta(bundle.orbit, dx, dy, dtSec);
    bundle.dirty = true;
    bundle.onOrientationChange?.(bundle.orbit.yaw, bundle.orbit.pitch);
    // Coalesce high-frequency pointermove events to 1 WebGL render + blit per RAF frame
    this.scheduleTick();
  }

  endDrag(id: BoardThemeId): void {
    const bundle = this.bundles.get(id);
    if (!bundle || this.disposed) return;
    bundle.orbit.isDragging = false;
    bundle.orbit.idlePauseRemaining = IDLE_RESUME_DELAY;
    this.scheduleTick();
  }

  nudge(id: BoardThemeId, dYaw: number, dPitch: number): void {
    const bundle = this.bundles.get(id);
    if (!bundle || this.disposed) return;
    bundle.orbit.yaw = normalizePreviewYaw(bundle.orbit.yaw + dYaw);
    bundle.orbit.pitch = clampPreviewPitch(bundle.orbit.pitch + dPitch);
    bundle.orbit.velYaw = 0;
    bundle.orbit.velPitch = 0;
    bundle.orbit.idlePauseRemaining = IDLE_RESUME_DELAY;
    bundle.dirty = true;
    bundle.onOrientationChange?.(bundle.orbit.yaw, bundle.orbit.pitch);
    this.scheduleTick();
  }

  resetAngle(id: BoardThemeId): void {
    const bundle = this.bundles.get(id);
    if (!bundle || this.disposed) return;
    bundle.orbit.yaw = DEFAULT_PREVIEW_YAW;
    bundle.orbit.pitch = DEFAULT_PREVIEW_PITCH;
    bundle.orbit.velYaw = 0;
    bundle.orbit.velPitch = 0;
    bundle.orbit.idlePauseRemaining = IDLE_RESUME_DELAY;
    bundle.dirty = true;
    bundle.onOrientationChange?.(bundle.orbit.yaw, bundle.orbit.pitch);
    this.scheduleTick();
  }

  private renderBundle(bundle: ThemeSceneBundle): void {
    if (this.disposed || this.contextLost || !bundle.displayCanvas || !bundle.displayCtx) return;
    if (this.renderer.getContext().isContextLost()) {
      this.contextLost = true;
      this.stopLoop();
      return;
    }
    const pw = bundle.displayCanvas.width;
    const ph = bundle.displayCanvas.height;
    if (pw < 2 || ph < 2) return;

    // Grow offscreen WebGL framebuffer monotonically and render via viewport/scissor
    // so fractional CSS width differences between cards never cause per-frame buffer reallocations
    if (pw > this.rendererW || ph > this.rendererH) {
      this.rendererW = Math.max(this.rendererW, pw);
      this.rendererH = Math.max(this.rendererH, ph);
      this.renderer.setSize(this.rendererW, this.rendererH, false);
    }

    const aspect = pw / ph;
    if (Math.abs(bundle.camera.aspect - aspect) > 0.001) {
      bundle.camera.aspect = aspect;
      bundle.camera.updateProjectionMatrix();
    }

    const dist = computePreviewCameraDistance(aspect, PREVIEW_FOV);
    const { yaw, pitch } = bundle.orbit;
    const cosPitch = Math.cos(pitch);
    bundle.camera.position.set(
      TARGET_CENTER.x + Math.sin(yaw) * cosPitch * dist,
      TARGET_CENTER.y + Math.sin(pitch) * dist,
      TARGET_CENTER.z + Math.cos(yaw) * cosPitch * dist,
    );
    bundle.camera.lookAt(TARGET_CENTER);

    if (bundle.trophyGroup) {
      bundle.trophyGroup.position.y =
        0.32 * 4 + 0.56 + (this.profile.reducedMotion ? 0 : Math.sin(this.elapsedSec * 2.1) * 0.07);
      bundle.trophyGroup.rotation.y = this.profile.reducedMotion ? 0.5 : this.elapsedSec * 0.9;
    }
    if (bundle.trophyHalo) {
      bundle.trophyHalo.rotation.z = this.profile.reducedMotion ? 0 : -this.elapsedSec * 0.8;
    }

    this.renderer.setViewport(0, 0, pw, ph);
    this.renderer.setScissor(0, 0, pw, ph);
    this.renderer.setScissorTest(true);
    this.renderer.render(bundle.scene, bundle.camera);
    bundle.displayCtx.clearRect(0, 0, pw, ph);
    bundle.displayCtx.drawImage(
      this.renderer.domElement,
      0,
      this.rendererH - ph,
      pw,
      ph,
      0,
      0,
      pw,
      ph,
    );
    bundle.dirty = false;
    bundle.hasRenderedOnce = true;
  }

  private scheduleTick(): void {
    if (this.disposed || this.contextLost || this.rafId !== null) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    this.lastTickMs = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private tick = (nowMs: number): void => {
    this.rafId = null;
    if (this.disposed || this.contextLost) return;
    if (this.renderer.getContext().isContextLost()) {
      this.contextLost = true;
      return;
    }
    if (typeof document !== 'undefined' && document.hidden) return;

    let anyInteractive = false;
    let anyVisible = false;
    let anyDirty = false;
    let anySpinning = false;
    for (const bundle of this.bundles.values()) {
      if (!bundle.displayCanvas || !bundle.visible) continue;
      anyVisible = true;
      if (bundle.dirty) anyDirty = true;
      const hasVelocity =
        Math.abs(bundle.orbit.velYaw) > 0.003 || Math.abs(bundle.orbit.velPitch) > 0.003;
      if (hasVelocity) anySpinning = true;
      if (bundle.orbit.isDragging || hasVelocity) {
        anyInteractive = true;
      }
    }

    if (!anyVisible) return;

    // On low-tier mobile devices, gently pace background idle drift to ~30fps while keeping user drags at native 60fps
    const isThrottledIdleFrame =
      !anyInteractive &&
      !anyDirty &&
      this.profile.tier === 'low' &&
      nowMs - this.lastIdleDrawMs < 32;

    if (!isThrottledIdleFrame) {
      const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - this.lastTickMs) / 1000));
      this.lastTickMs = nowMs;
      this.elapsedSec += dtSec;
      if (!anyInteractive) this.lastIdleDrawMs = nowMs;

      for (const bundle of this.bundles.values()) {
        if (!bundle.displayCanvas || !bundle.visible) continue;
        const moved = stepPreviewOrbit(bundle.orbit, dtSec, {
          reducedMotion: this.profile.reducedMotion,
        });
        if (moved) {
          bundle.dirty = true;
          if (Math.abs(bundle.orbit.velYaw) > 0.003 || Math.abs(bundle.orbit.velPitch) > 0.003) {
            bundle.onOrientationChange?.(bundle.orbit.yaw, bundle.orbit.pitch);
          }
        }
        if (bundle.dirty || (bundle.id === 'toybox_bright' && !this.profile.reducedMotion)) {
          this.renderBundle(bundle);
        }
      }
    }

    // Re-evaluate inertia after stepping so reducedMotion stops immediately once spin settles
    let stillSpinning = false;
    if (this.profile.reducedMotion && anySpinning) {
      for (const bundle of this.bundles.values()) {
        if (!bundle.displayCanvas || !bundle.visible) continue;
        if (Math.abs(bundle.orbit.velYaw) > 0.003 || Math.abs(bundle.orbit.velPitch) > 0.003) {
          stillSpinning = true;
          break;
        }
      }
    }

    if (!this.profile.reducedMotion || stillSpinning) {
      this.rafId = requestAnimationFrame(this.tick);
    }
  };

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopLoop();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    const dom = this.renderer.domElement;
    dom.removeEventListener('webglcontextlost', this.handleContextLost, false);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored, false);
    for (const geo of this.disposableGeometries) geo.dispose();
    for (const mat of this.disposableMaterials) mat.dispose();
    for (const tex of this.disposableTextures) tex.dispose();
    for (const rt of this.pmremTargets) rt.dispose();
    this.bundles.clear();
    this.renderer.dispose();
  }
}
