import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { getRuntimeGraphicsProfile, type GraphicsTier } from '../../game/graphicsProfile';
import { SUMMIT, type Island } from '../ascent';
import {
  bungeeAnchorPoint, createCourseLink, createIsland, createMaterialSet, deckClusterIds,
  isPhysicalLink, linkFrame, linkKind, linkSurfacePoint,
  TIER_STEP_Y, tierPosition, updateInstrument,
} from './models';
import { puzzleAt, rival, type RaceState, type Seat } from './raceEngine';

const vec = (x=0,y=0,z=0) => new T.Vector3(x,y,z);
const UP = vec(0,1,0);
const GOLD = 0xffcf3d, RED = 0xff5452;
const clamp = (x: number) => T.MathUtils.clamp(x,0,1);
const smooth = (x: number) => x*x*(3 - 2*x);

export const COUNTER_DOCK_OFFSET = { y: 0.006, z: 0.54 } as const;
export const COUNTER_CORE_Y = { 0: 0.138, 1: 0.229 } as const;

export const SUMMIT_CELEBRATION_ORIGIN = { x: 0, y: 1.51, z: -0.35 } as const;

export function minFrameIntervalMs(tier: GraphicsTier): number {
  return tier === 'low' ? 31 : 0;
}

export interface BoardFrame {
  state: RaceState;
  overview: boolean;
  setting: number;
  reduced: boolean;
  showResult: boolean;
  interactive: boolean;
  boosted: boolean;
  select: (value: number) => void;
  adjust: (fraction: number | null) => void;
}

function createFootShadowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, 'rgba(4, 10, 22, 0.78)');
  grad.addColorStop(0.55, 'rgba(4, 10, 22, 0.36)');
  grad.addColorStop(1, 'rgba(4, 10, 22, 0)');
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
  // Fill black first so the green channel holds true radial falloff for Three.js alphaMap.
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
    envScene.background = new T.Color('#102436');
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
    softbox('#FFF4DE', 1.45, [0, 9.5, 3.0], [16, 12]);
    softbox('#FFDFB0', 1.1, [-9.0, 6.0, 5.0], [12, 8.5]);
    softbox('#6BD8FA', 1.25, [9.5, 5.0, -4.5], [13, 8.5]);
    softbox('#16324A', 0.65, [0, -7.0, 0], [16, 16]);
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
  const material = useClearcoat
    ? new T.MeshPhysicalMaterial({
        color: colour, roughness: 0.24, metalness: 0.1, clearcoat: 0.65, clearcoatRoughness: 0.18,
        emissive: colour, emissiveIntensity: 0.14, envMapIntensity: 1.15,
      })
    : new T.MeshStandardMaterial({
        color: colour, roughness: 0.28, metalness: 0.14,
        emissive: colour, emissiveIntensity: 0.14, envMapIntensity: 1.05,
      });
  const trim = new T.MeshStandardMaterial({
    color: seat ? 0xffb7a5 : 0xfff3ad, roughness: 0.32, metalness: 0.18,
    emissive: seat ? 0xff705c : 0xffdc70, emissiveIntensity: 0.16,
  });
  if (seat === 0) {
    const tile = new T.Mesh(new RoundedBoxGeometry(.57,.27,.57,3,.055), material);
    const inlay = new T.Mesh(new RoundedBoxGeometry(.31,.026,.31,2,.01),
      new T.MeshStandardMaterial({color:0xc96e08, roughness:0.35, metalness:0.3}));
    const top = new T.Mesh(new RoundedBoxGeometry(.24,.025,.24,2,.01), trim);
    inlay.position.y = .14; top.position.y = .144;
    core.add(tile, inlay, top);
    core.position.y = COUNTER_CORE_Y[0];
  } else {
    const face = new T.Shape();
    face.moveTo(0,.33); face.lineTo(-.33,-.2); face.lineTo(.33,-.2); face.closePath();
    const wedge = new T.Mesh(new T.ExtrudeGeometry(face,{depth:.25, bevelSize:.038, bevelThickness:.04, bevelSegments:3}), material);
    wedge.position.z = -.125;
    // Flush solid relief emblems embedded into both front (+0.165) and back (-0.165) faces.
    const markGeo = new T.ExtrudeGeometry(face, { depth: .014, bevelEnabled: false });
    const markFront = new T.Mesh(markGeo, trim);
    markFront.name = 'red-emblem-front';
    markFront.scale.setScalar(.43);
    markFront.position.z = .162;
    const markBack = new T.Mesh(markGeo, trim);
    markBack.name = 'red-emblem-back';
    markBack.scale.setScalar(.43);
    markBack.rotation.y = Math.PI;
    markBack.position.z = -.162;
    core.add(wedge, markFront, markBack);
    core.position.y = COUNTER_CORE_Y[1];
  }
  return core;
}

export function createCounterOverlays(seat: Seat, useClearcoat: boolean) {
  const bubble = new T.Mesh(new T.SphereGeometry(seat ? .54 : .49, 20, 14),
    useClearcoat
      ? new T.MeshPhysicalMaterial({color:0x66e6ff,roughness:0.1,clearcoat:1,transparent:true,opacity:.32,depthWrite:false})
      : new T.MeshStandardMaterial({color:0x66e6ff,roughness:0.15,transparent:true,opacity:.32,depthWrite:false}));
  bubble.scale.set(1, seat ? .87 : .68, 1);
  bubble.position.y = seat ? .30 : .20;
  const shell = new T.Mesh(new T.IcosahedronGeometry(seat ? .55 : .50, 0),
    useClearcoat
      ? new T.MeshPhysicalMaterial({color:0xc4f7ff,roughness:0.18,clearcoat:1,transparent:true,opacity:.68,flatShading:true,depthWrite:false})
      : new T.MeshStandardMaterial({color:0xc4f7ff,roughness:0.22,transparent:true,opacity:.68,flatShading:true,depthWrite:false}));
  shell.scale.set(1, seat ? .86 : .68, 1);
  shell.position.y = seat ? .30 : .20;
  return { bubble, shell };
}

function counter(seat: Seat, footShadowTex: T.Texture, useClearcoat: boolean) {
  const root = new T.Group(), core = createCounterCore(seat, useClearcoat);
  root.add(core);
  const colour = seat === 0 ? GOLD : RED;
  const foot = new T.Mesh(new T.PlaneGeometry(.92,.92),
    new T.MeshBasicMaterial({
      map: footShadowTex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }));
  foot.rotation.x = -Math.PI/2;
  foot.position.y = .002;
  const ring = new T.Mesh(new T.TorusGeometry(.406,.024,8,36),new T.MeshBasicMaterial({color:colour}));
  ring.rotation.x = -Math.PI/2;
  ring.position.y = .018;
  const { bubble, shell } = createCounterOverlays(seat, useClearcoat);
  const fire = new T.Group();
  const spark = new T.OctahedronGeometry(1);
  const hot = new T.MeshBasicMaterial({color:0xff681f});
  const light = new T.MeshBasicMaterial({color:0xffda4a});
  for(let i=0;i<7;i++){
    const flame=new T.Mesh(spark, i%2 ? hot : light);
    flame.position.set((i-3)*.109,.40,-.19);
    flame.rotation.z=(i-3)*-.11;
    fire.add(flame);
  }
  root.add(foot, ring, bubble, shell, fire);
  return {root, core, foot, ring, bubble, shell, fire};
}

// Lightweight, pre-warmed, zero-allocation Tier-7 summit victory celebration
// mounted cleanly above the trophy chalice rim (zero dynamic lights, zero rim/flag clipping).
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
  const beadGeo = new T.SphereGeometry(0.044, 10, 8);

  const tilt1 = new T.Group();
  tilt1.rotation.order = 'YXZ';
  tilt1.rotation.set(Math.PI / 2 - 0.30, 0.25, 0);
  const ring1 = new T.Group();
  ring1.add(new T.Mesh(new T.TorusGeometry(0.50, 0.015, 8, 48), ringMat1));
  const bead1 = new T.Mesh(beadGeo, beadMat1);
  bead1.position.x = 0.50;
  ring1.add(bead1);
  tilt1.add(ring1);

  const tilt2 = new T.Group();
  tilt2.rotation.order = 'YXZ';
  tilt2.rotation.set(Math.PI / 2 + 0.26, Math.PI / 3, 0);
  const ring2 = new T.Group();
  ring2.add(new T.Mesh(new T.TorusGeometry(0.60, 0.013, 8, 48), ringMat2));
  const bead2 = new T.Mesh(beadGeo, beadMat2);
  bead2.position.x = -0.60;
  bead2.scale.setScalar(0.9);
  ring2.add(bead2);
  tilt2.add(ring2);

  const tilt3 = new T.Group();
  tilt3.rotation.order = 'YXZ';
  tilt3.rotation.set(Math.PI / 2 - 0.20, -Math.PI / 4, 0);
  const ring3 = new T.Group();
  ring3.add(new T.Mesh(new T.TorusGeometry(0.70, 0.011, 8, 48), ringMat3));
  tilt3.add(ring3);

  ringsRoot.add(tilt1, tilt2, tilt3);

  const burstMat = new T.MeshBasicMaterial({
    color: 0xfde047, transparent: true, opacity: 0.85, depthWrite: false, side: T.DoubleSide, toneMapped: false,
  });
  const burstRing = new T.Mesh(new T.RingGeometry(0.36, 0.46, 40), burstMat);
  burstRing.rotation.x = -Math.PI / 2;
  burstRing.position.y = -0.17;
  root.add(burstRing);

  const count = lowTier ? 14 : 28;
  const fountainMat = new T.MeshBasicMaterial({
    transparent: true, opacity: 0.94, depthWrite: false, toneMapped: false,
  });
  const fountain = new T.InstancedMesh(new T.OctahedronGeometry(0.050, 0), fountainMat, count);
  fountain.frustumCulled = false;
  root.add(fountain);

  const seeds = Array.from({ length: count }, (_, i) => ({
    ang: (i / count) * Math.PI * 2 + (i % 3) * 0.21,
    radius: 0.36 + (i % 5) * 0.13,
    height: 0.92 + (i % 4) * 0.18,
    speed: 0.52 + (i % 3) * 0.18,
    phase: (i + 0.5) / count,
    spin: (i % 2 ? 1 : -1) * (2.2 + (i % 4) * 0.7),
    size: 0.76 + (i % 3) * 0.22,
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

  // Pre-seed instance colors and matrices during scene init so the GPU buffers are warm.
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
    ringsRoot.position.y = reduced ? 0 : Math.sin(t * 2.1) * 0.04;
    ring1.rotation.z = t * 0.95;
    ring2.rotation.z = -t * 0.72;
    ring3.rotation.z = t * 0.56;

    if (reduced) {
      burstRing.visible = true;
      burstRing.scale.setScalar(1.3);
      burstMat.opacity = 0.44;
    } else {
      const wave = (elapsedSec % 1.6) / 1.6;
      const easeWave = 1 - Math.pow(1 - wave, 3);
      burstRing.visible = true;
      burstRing.scale.setScalar(0.65 + easeWave * 1.1);
      burstMat.opacity = (1 - wave) * 0.74 * bloom;
    }

    for (let i = 0; i < count; i++) {
      const s = seeds[i];
      const p = reduced ? s.phase : (elapsedSec * s.speed + s.phase) % 1;
      const ang = s.ang + (reduced ? 0 : t * 0.42);
      const rad = (0.14 + s.radius * (0.24 + 0.86 * p)) * scale;
      const y = -0.15 + s.height * p - 0.36 * p * p;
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

function numberPlate(n: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.arc(64,64,58,0,Math.PI*2);
  ctx.fillStyle='#071c2c'; ctx.fill();
  ctx.strokeStyle=n===SUMMIT?'#ffcb52':'#84e9eb';
  ctx.lineWidth=5; ctx.stroke();
  ctx.fillStyle='#fff5de';
  ctx.font='bold 80px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle';
  ctx.fillText(String(n),64,69);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  const plate = new T.Sprite(new T.SpriteMaterial({map, transparent:true,depthWrite:false,depthTest:false}));
  plate.renderOrder=10;
  plate.position.set(0,-.24,1.20);
  plate.scale.set(.53,.53,1);
  return plate;
}

// Fit a set of decks to the screen using their projected bounds. Keep both
// opponents in the picture as the distance between them changes.
function cameraRig(camera:T.PerspectiveCamera) {
  const centre = vec(), desired = vec(), look = vec(), right = vec(), up = vec(), delta = vec();
  const order = new T.Euler(0,0,0,'YXZ');
  let initial = true;
  return (first:number,last:number,yaw:number,pitch:number,blend:number) => {
    const span=last-first;
    const focus=(first+last)/2;
    desired.set(0,focus*TIER_STEP_Y+.28,-focus*2.08);
    order.set(-pitch,yaw,0,'YXZ');
    look.set(0,0,1).applyEuler(order);
    right.set(1,0,0).applyEuler(order);
    up.set(0,1,0).applyEuler(order);
    const tanY=Math.tan(camera.fov*Math.PI/360), tanX=tanY*camera.aspect;
    let distance=0;
    for(let i=first;i<=last;i++){
      delta.copy(tierPosition(i)).sub(desired);
      const x=Math.abs(delta.dot(right)), y=delta.dot(up), z=delta.dot(look);
      distance=Math.max(distance,z+.65+Math.max((x+1.78)/tanX,(Math.abs(y)+(y<0?1.34:1.78))/tanY));
    }
    const alpha=initial?1:blend;
    centre.lerp(desired,alpha);
    camera.position.lerp(look.multiplyScalar(distance).add(desired),alpha);
    camera.lookAt(centre);
    camera.updateMatrixWorld();
    initial=false;
    return distance + span*.3;
  };
}

function glints(count:number) {
  const positions = new Float32Array(count*3);
  for(let n=0;n<count;n++){
    positions[n*3]=Math.sin(n*1.763)*10;
    positions[n*3+1]=(n*31%101)*.15-2;
    positions[n*3+2]=-2-((n*91)%133)*.12;
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(positions,3));
  return new T.Points(g,new T.PointsMaterial({color:0xffdc8a,size:.04,transparent:true,opacity:.76,depthWrite:false}));
}

function disposeScene(scene:T.Scene, extraMaterials:T.Material[]=[]) {
  const geometries=new Set<T.BufferGeometry>(), materials=new Set<T.Material>(extraMaterials), textures=new Set<T.Texture>();
  scene.traverse(object=>{
    if (object instanceof T.Mesh || object instanceof T.Line || object instanceof T.Points || object instanceof T.Sprite) {
      if (!(object instanceof T.Sprite)) geometries.add(object.geometry);
      if (Array.isArray(object.material)) object.material.forEach(m=>materials.add(m));
      else materials.add(object.material);
    }
  });
  materials.forEach(m=>{
    if((m instanceof T.SpriteMaterial || m instanceof T.MeshBasicMaterial) && m.map) textures.add(m.map);
    m.dispose();
  });
  textures.forEach(tex=>tex.dispose());
  geometries.forEach(g=>g.dispose());
}

export function mountBoard(canvas:HTMLCanvasElement, island:Island, read:()=>BoardFrame) {
  const profile=getRuntimeGraphicsProfile();
  const renderer=new T.WebGLRenderer({canvas,antialias:profile.antialias,alpha:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,profile.dpr[1],1.75));
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.08;
  renderer.outputColorSpace=T.SRGBColorSpace;
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(35,1,.1,100);
  let envRT=createStudioEnvironment(renderer);
  if (envRT) {
    scene.environment=envRT.texture;
    scene.environmentIntensity=0.9;
  }
  const fog=scene.fog=new T.Fog(0x0c2438,22,42);
  const key=new T.DirectionalLight(0xfff1d6,2.25);
  key.position.set(-5,9,6);
  const rim=new T.DirectionalLight(0x70ddff,1.35);
  rim.position.set(5,6,-6);
  const fill=new T.DirectionalLight(0xffcf94,0.55);
  fill.position.set(6,3,5);
  scene.add(new T.HemisphereLight(0xe4f7ff,0x192b3f,0.95),key,rim,fill);
  const aim=cameraRig(camera);
  const sharedMaterials=createMaterialSet(profile.useClearcoat);
  const clusters=deckClusterIds(island);
  const singleCluster=clusters[SUMMIT]===0;
  const islands=Array.from({length:SUMMIT+1},(_,index)=>{
    const deck=createIsland(island,index,sharedMaterials);
    deck.position.copy(tierPosition(index));
    deck.add(numberPlate(index));
    scene.add(deck);
    return deck;
  });
  const celebration=createSummitCelebration(profile.tier==='low');
  islands[SUMMIT].add(celebration.root);
  // Mount physical 3D links between levels, leaving open sky wherever a projectile mechanic transfers the counter.
  const links=Array.from({length:SUMMIT},(_,tier)=>{
    const link=createCourseLink(island,tier,sharedMaterials);
    if (link) scene.add(link);
    return link;
  });
  const footShadowTex=createFootShadowTexture();
  const players=[
    counter(0,footShadowTex,profile.useClearcoat),
    counter(1,footShadowTex,profile.useClearcoat),
  ];
  const dust=glints(profile.tier==='low'?48:115);
  scene.add(players[0].root,players[1].root,dust);
  const tether=new T.Mesh(new T.CylinderGeometry(.025,.025,1,8),new T.MeshBasicMaterial({color:0xffca47}));
  scene.add(tether);
  const marker=new T.Mesh(new T.TorusGeometry(1.62,.022,6,56),new T.MeshBasicMaterial({color:0xffdf77}));
  marker.rotation.x=-Math.PI/2;
  marker.scale.y=.716;
  scene.add(marker);
  const route=new T.InstancedMesh(new T.SphereGeometry(.047,8,6), new T.MeshBasicMaterial({color:0xffe26a}),15);
  route.frustumCulled=false;
  scene.add(route);
  const matrix=new T.Matrix4(), a=vec(), b=vec(), point=vec(), offset=vec(), bridgePt=vec();
  const ray=new T.Raycaster();
  let drag: {x:number;y:number;yaw:number;pitch:number;adjust:boolean;id:number;moved:boolean;choice?:number}|null=null;
  let yaw=0, pitch=.43, dirty=true;
  const down=(event:PointerEvent)=>{
    if(!event.isPrimary || event.button!==0) return;
    const rect=canvas.getBoundingClientRect();
    const {state,interactive}=read();
    ray.setFromCamera(new T.Vector2((event.clientX-rect.left)/rect.width*2-1,1-2*(event.clientY-rect.top)/rect.height),camera);
    const tier=state.board[state.turn], deck=islands[tier];
    const hit=interactive ? ray.intersectObject(deck,true)[0] : undefined;
    const adjust=!!hit;
    if (adjust) read().adjust(0);
    canvas.setPointerCapture(event.pointerId);
    drag={x:event.clientX,y:event.clientY,yaw,pitch,adjust,id:event.pointerId,moved:false};
    if(hit){
      // The bottle rack, three leaves and lens rack follow the button order.
      const local=deck.worldToLocal(hit.point);
      const slot=island==='chemistry' && tier===0 ? (local.x+.075)/.398 :
        island==='biology' && tier===4 ? 1+local.x/.423 :
        island==='optics' && tier===4 ? 1+local.x/.641 : undefined;
      if(slot!==undefined && local.y>.15 && slot>=-.5 && slot<2.5) drag.choice=Math.round(slot);
    }
  };
  const move=(event:PointerEvent)=>{
    if (!drag || drag.id!==event.pointerId) return;
    const dx=event.clientX-drag.x, dy=event.clientY-drag.y;
    if(!drag.moved && Math.hypot(dx,dy)<5) return;
    drag.moved=true;
    if (drag.adjust) {
      if(read().interactive) read().adjust((dx-dy)/Math.max(165,canvas.clientWidth*.55));
    } else {
      yaw=T.MathUtils.clamp(drag.yaw+dx*.004,-.58,.58);
      pitch=T.MathUtils.clamp(drag.pitch+dy*.003,.23,.72);
      dirty=true;
    }
  };
  const end=(event:PointerEvent)=>{
    if(!drag || drag.id!==event.pointerId) return;
    if(event.type==='pointerup' && drag.adjust && !drag.moved && read().interactive) {
      if(drag.choice!==undefined) read().select(drag.choice);
      else read().adjust(null);
    }
    drag=null;
  };
  // Pre-compile WebGL shaders for deferred celebration, status overlays, and tether
  // so Shield, Freeze, Fire, Bungee, and Tier-7 Victory cause zero lazy compile stalls.
  const prewarm=()=>{
    celebration.root.visible=true;
    tether.visible=true;
    players.forEach(p=>{ p.bubble.visible=p.shell.visible=p.fire.visible=true; });
    try { renderer.compile(scene,camera); } catch { /* continue if restricted driver throws */ }
    celebration.root.visible=false;
    tether.visible=false;
    players.forEach(p=>{ p.bubble.visible=p.shell.visible=p.fire.visible=false; });
  };
  let contextLost=false;
  const onContextLost=(event:Event)=>{
    event.preventDefault();
    contextLost=true;
  };
  const onContextRestored=()=>{
    contextLost=false;
    envRT?.dispose();
    envRT=createStudioEnvironment(renderer);
    scene.environment=envRT ? envRT.texture : null;
    prewarm();
    dirty=true;
  };
  canvas.addEventListener('pointerdown',down);
  canvas.addEventListener('pointermove',move);
  canvas.addEventListener('pointerup',end);
  canvas.addEventListener('pointercancel',end);
  canvas.addEventListener('lostpointercapture',end);
  canvas.addEventListener('webglcontextlost',onContextLost);
  canvas.addEventListener('webglcontextrestored',onContextRestored);
  const resize=()=>{
    const w=Math.max(1,canvas.clientWidth), h=Math.max(1,canvas.clientHeight);
    renderer.setSize(w,h,false);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
    dirty=true;
  };
  resize();
  prewarm();
  const observer=new ResizeObserver(resize);
  observer.observe(canvas);
  let previous=-1, lastUpdate=0, animationStart=0, handle=0, virtual=0, missRange=0;
  let celebratedWinner:Seat | null=null, celebrationStart=0;
  let rendered:BoardFrame | undefined;
  const minFrameMs=minFrameIntervalMs(profile.tier);
  const clusterBob=(time:number, clusterId:number)=>
    Math.sin(time*(singleCluster?.9:1.02)+clusterId*2.15)*(singleCluster?.035:.045);

  function frame(now:number) {
    const current=read();
    if(current.reduced && current===rendered && !dirty) return;
    dirty=false;
    rendered=current;
    const {state,setting,reduced,overview,showResult}=current;
    if(previous!==state.turnCount) {
      animationStart=now;
      previous=state.turnCount;
      drag=null;
      const shot=state.last;
      const shotTier=shot ? shot.from[shot.actor] : -1;
      const isProjectileMiss=!!shot && !shot.correct && !shot.thawed && shotTier>=0 && shotTier<SUMMIT && !isPhysicalLink(island,shotTier);
      if (isProjectileMiss) {
        const ratio=shot.answer/Math.max(1,puzzleAt(state,shot.actor,shotTier).answer);
        // On Flight gate (tier 1), placing the gate at 0 m still launches the counter off the rail.
        missRange=shotTier===1 ? Math.max(.25,Math.min(1.38,ratio)) : Math.min(1.38,ratio);
      } else {
        missRange=0;
      }
    }
    const dt=Math.min(.08,(now-lastUpdate)*.001);
    lastUpdate=now;
    const t=reduced?0:now*.001;
    const progress=reduced?1:clamp((now-animationStart)/1100);
    const last=state.last;
    const transition=!!last && progress<1;
    const active=showResult && last?last.actor:state.turn;
    const turnTier=state.board[active];
    const before=transition?last.from:state.board;
    const min=Math.min(...state.board,...before);
    const max=Math.max(...state.board,...before);
    const first=overview?0:min===SUMMIT?SUMMIT-1:min;
    const endTier=overview?SUMMIT:Math.min(SUMMIT,Math.max(max,turnTier+1,first+(camera.aspect<1.2?2:1)));
    const distance=aim(first,endTier,yaw,pitch,reduced?1:1-Math.exp(-dt*7));
    fog.near=distance+2.6; fog.far=distance+16;
    const rigTier=showResult && last?last.from[last.actor]:state.board[state.turn];
    islands.forEach((deck,i)=>{
      deck.position.y=i*TIER_STEP_Y+clusterBob(t,clusters[i]);
      updateInstrument(deck,i===rigTier?setting:.45, i===rigTier && last?.correct && showResult?progress:0,t);
    });
    links.forEach((link,i)=>{
      if (link) link.position.y=i*TIER_STEP_Y+clusterBob(t,clusters[i]);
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
    marker.position.copy(islands[turnTier].position);
    marker.position.y-=.04;
    marker.material.color.setHex(active?0xff786c:0xffd258);
    dust.position.x=Math.sin(t*.15)*.32;
    dust.position.y=Math.sin(t*.35)*.25;
    tether.visible=false;
    route.visible=turnTier<SUMMIT && !transition && !showResult;
    if(route.visible){
      const followLink=!current.boosted && isPhysicalLink(island,turnTier);
      route.material.color.setHex(current.boosted ? 0xff8134 : 0xffdb76);
      if (followLink) {
        const bob=clusterBob(t,clusters[turnTier]);
        const isBungee=linkKind(island,turnTier)==='bungee_cable';
        for(let i=0;i<route.count;i++){
          const k=.06+((i+(t*1.45)%1)/route.count)*.88;
          linkSurfacePoint(island,turnTier,k,point);
          point.y+=bob+(isBungee ? .24+Math.sin(k*Math.PI)*.34 : .22);
          route.setMatrixAt(i,matrix.makeTranslation(point.x,point.y,point.z));
        }
      } else {
        a.copy(islands[turnTier].position);
        b.copy(islands[Math.min(SUMMIT,turnTier+(current.boosted?2:1))].position);
        for(let i=0;i<route.count;i++){
          const k=.18+((i+(t*1.8)%1)/route.count)*.64;
          point.lerpVectors(a,b,k);
          point.y+=.42+Math.sin(k*Math.PI)*(current.boosted?.92:1.15);
          point.z+=.68;
          route.setMatrixAt(i,matrix.makeTranslation(point.x,point.y,point.z));
        }
      }
      route.instanceMatrix.needsUpdate=true;
    }
    players.forEach(({root,core,foot,ring,bubble,shell,fire},index)=>{
      const seat=index as Seat;
      const from=before[seat],to=state.board[seat];
      const moved=transition && from!==to;
      const missed=transition && missRange>0 && last.actor===seat;
      const k=moved?clamp((progress-.09)/.88):1;
      const arc=Math.sin(k*Math.PI);
      const dockX=seat ? .48 : -.48;
      a.copy(islands[from].position); a.x+=dockX; a.y+=COUNTER_DOCK_OFFSET.y; a.z+=COUNTER_DOCK_OFFSET.z;
      b.copy(islands[to].position); b.x+=dockX; b.y+=COUNTER_DOCK_OFFSET.y; b.z+=COUNTER_DOCK_OFFSET.z;
      const bung=moved && island==='physics' && from===2 && to===3;
      const physicalClimb=moved && to===from+1 && isPhysicalLink(island,from) && !bung;
      let yawTurn=0, rollTilt=0;
      if (physicalClimb) {
        const bob=clusterBob(t,clusters[from]);
        const kind=linkKind(island,from);
        const {side,pitch,frontYaw}=linkFrame(from);
        const stepped=kind!=='hinged_bridge' && kind!=='winch_ramp';
        // Orient both counters' front faces toward the camera (`frontYaw`) so Red's
        // slim depth (0.336) stays well inside handrails (0.168 < 0.340). Keep Red
        // strictly upright (0 deg tilt) so the equilateral triangle never reads sideways
        // while tilting the flat Yellow tile flush with ramps and stairs.
        const yawTarget=frontYaw;
        const tiltTarget=seat===1 ? 0 : side*pitch*(stepped ? .85 : 1);
        const surfaceLift=seat===1 ? (stepped ? .34 : .25) : (stepped ? .155 : .105);
        if (k<.20) {
          const u=smooth(k/.20);
          linkSurfacePoint(island,from,0,bridgePt);
          bridgePt.y+=bob+surfaceLift;
          root.position.lerpVectors(a,bridgePt,u);
          root.position.y+=Math.sin(u*Math.PI)*.16;
          yawTurn=yawTarget*u;
          rollTilt=tiltTarget*u;
        } else if (k<=.80) {
          const u=(k-.20)/.60;
          linkSurfacePoint(island,from,u,root.position);
          root.position.y+=bob+surfaceLift+(stepped ? Math.abs(Math.sin(u*7*Math.PI))*.065 : 0);
          yawTurn=yawTarget;
          rollTilt=tiltTarget;
        } else {
          const u=smooth((k-.80)/.20);
          linkSurfacePoint(island,from,1,bridgePt);
          bridgePt.y+=bob+surfaceLift;
          root.position.lerpVectors(bridgePt,b,u);
          root.position.y+=Math.sin(u*Math.PI)*.16;
          yawTurn=yawTarget*(1-u);
          rollTilt=tiltTarget*(1-u);
        }
      } else if (bung) {
        // Physics 2->3: Elastic bungee bounce cleanly above the bungee_cable slats,
        // tethered directly to Tier 3's upper brass pylon anchor crossbar.
        const bob=clusterBob(t,clusters[from]);
        const {side,pitch,frontYaw}=linkFrame(from);
        const yawTarget=frontYaw;
        const baseLift=seat===1 ? .201 : .178;
        if (k<.16) {
          const u=smooth(k/.16);
          linkSurfacePoint(island,from,0,bridgePt);
          bridgePt.y+=bob+baseLift;
          root.position.lerpVectors(a,bridgePt,u);
          root.position.y+=Math.sin(u*Math.PI)*.14;
          yawTurn=yawTarget*u;
          rollTilt=seat===1 ? 0 : side*pitch*.45*u;
        } else if (k<=.84) {
          const u=(k-.16)/.68;
          linkSurfacePoint(island,from,u,root.position);
          const bounce=baseLift+Math.sin(u*Math.PI)*(.42+.20*Math.cos(u*Math.PI*3));
          root.position.y+=bob+bounce;
          yawTurn=yawTarget;
          rollTilt=seat===1 ? side*.12*Math.cos(u*Math.PI*2) : side*pitch*.45*Math.cos(u*Math.PI*2);
        } else {
          const u=smooth((k-.84)/.16);
          linkSurfacePoint(island,from,1,bridgePt);
          bridgePt.y+=bob+baseLift;
          root.position.lerpVectors(bridgePt,b,u);
          root.position.y+=Math.sin(u*Math.PI)*.14;
          yawTurn=yawTarget*(1-u);
          rollTilt=0;
        }
        if (k>=.10 && k<=.92) {
          bungeeAnchorPoint(from,point);
          point.y+=bob;
          bridgePt.copy(root.position);
          bridgePt.y+=seat ? .36 : .22;
          offset.subVectors(point,bridgePt);
          tether.position.lerpVectors(point,bridgePt,.5);
          tether.scale.y=offset.length();
          tether.quaternion.setFromUnitVectors(UP,offset.normalize());
          tether.visible=true;
        }
      } else {
        root.position.lerpVectors(a,b,smooth(k));
        if (moved) {
          const gust=to<from;
          const projectile=to===from+1 && !isPhysicalLink(island,from);
          root.position.y+=arc*(gust ? .88 : projectile ? 2.02 : 1.75);
          root.position.z+=arc*(projectile ? .72 : .65);
        } else if(missed){
          // Ballistic miss preview for open-air projectile tiers, returning to dock.
          const flight=clamp(progress/.7), rewind=1-smooth(clamp((progress-.7)/.3));
          const targetIdx=Math.min(SUMMIT,from+1);
          offset.subVectors(islands[targetIdx].position,islands[from].position);
          root.position.addScaledVector(offset,flight*missRange*rewind);
          root.position.y+=rewind*(6.6*flight*(1-flight)-flight*.72);
          root.position.z+=rewind*flight*.96;
        } else if(transition && !last.correct && seat===last.actor) {
          root.position.x+=Math.sin(progress*Math.PI*6)*.11*(1-progress);
        }
      }
      core.rotation.y=(physicalClimb || bung) ? yawTurn : moved ? k*Math.PI*2 : 0;
      core.rotation.z=(physicalClimb || bung) ? rollTilt : (moved && from>to ? k*Math.PI*2 : 0);
      foot.visible=!moved && !missed;
      ring.visible=foot.visible && active===seat;
      const ringScale=1+.065*Math.sin(t*4);
      ring.scale.set(ringScale,ringScale,1);
      bubble.visible=state.shield[seat] || !!(transition && last.blocked && seat===rival(last.actor) && progress<.75);
      shell.visible=state.frozen[seat];
      fire.visible=state.burning[seat] && !shell.visible;
      if(fire.visible) fire.children.forEach((flame,i)=>{
        const h=.31-.055*Math.abs(i-3)+.06*Math.cos(8*t+4*i);
        flame.scale.set(.114,h,.1);
        flame.position.y=(seat ? .20 : .18)+h;
      });
    });
    renderer.render(scene,camera);
  }
  function loop(time:number) {
    handle=requestAnimationFrame(loop);
    if(!document.hidden && !contextLost && time+virtual-lastUpdate >= minFrameMs) frame(time+virtual);
  }
  handle=requestAnimationFrame(loop);
  const hooks=window as Window & {advanceTime?:(ms:number)=>void};
  const oldAdvance=hooks.advanceTime;
  hooks.advanceTime=(ms:number)=>{virtual+=Math.max(0,ms);if(!contextLost) frame(performance.now()+virtual);};
  return ()=>{
    if(oldAdvance) hooks.advanceTime=oldAdvance;
    else delete hooks.advanceTime;
    cancelAnimationFrame(handle); observer.disconnect();
    canvas.removeEventListener('pointerdown',down);
    canvas.removeEventListener('pointermove',move);
    canvas.removeEventListener('pointerup',end);
    canvas.removeEventListener('pointercancel',end);
    canvas.removeEventListener('lostpointercapture',end);
    canvas.removeEventListener('webglcontextlost',onContextLost);
    canvas.removeEventListener('webglcontextrestored',onContextRestored);
    route.dispose();
    celebration.fountain.dispose();
    disposeScene(scene,Object.values(sharedMaterials));
    envRT?.dispose();
    renderer.dispose();
  };
}
