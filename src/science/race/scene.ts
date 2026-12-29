import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { getRuntimeGraphicsProfile } from '../../game/graphicsProfile';
import { SUMMIT, type Island } from '../ascent';
import { createIsland, updateInstrument } from './models';
import { rival, type RaceState, type Seat } from './raceEngine';

const vec = (x=0,y=0,z=0) => new T.Vector3(x,y,z);
const UP = vec(0,1,0);
const GOLD = 0xffcd2d, RED = 0xff504f;
const clamp = (x: number) => T.MathUtils.clamp(x,0,1);
const smooth = (x: number) => x*x*(3 - 2*x);

export interface BoardFrame {
  state: RaceState;
  overview: boolean;
  setting: number;
  reduced: boolean;
  showResult: boolean;
  interactive: boolean;
  adjust: (fraction: number | null) => void;
}

function position(tier: number) {
  return vec((tier % 2 ? 1 : -1) * 1.78, tier * 1.23, -tier * 2.08);
}

function counter(seat: Seat) {
  const root = new T.Group(), core = new T.Group();
  root.add(core);
  const colour = seat === 0 ? GOLD : RED;
  const material = new T.MeshPhongMaterial({color:colour, shininess:65, specular:0xffd69f, emissive:colour, emissiveIntensity:.26});
  const trim = new T.MeshBasicMaterial({color: seat ? 0xffb7a5 : 0xfff5ad});
  if (seat === 0) {
    const tile = new T.Mesh(new RoundedBoxGeometry(.57,.27,.57,2,.053), material);
    const inlay = new T.Mesh(new RoundedBoxGeometry(.31,.026,.31,2,.01), new T.MeshPhongMaterial({color:0xc46604}));
    const top = new T.Mesh(new RoundedBoxGeometry(.24,.025,.24,2,.01), trim);
    inlay.position.y = .14; top.position.y = .144;
    core.add(tile, inlay, top);
    core.position.y = .176;
  } else {
    const face = new T.Shape();
    face.moveTo(0,.33); face.lineTo(-.33,-.2); face.lineTo(.33,-.2); face.closePath();
    const wedge = new T.Mesh(new T.ExtrudeGeometry(face,{depth:.25, bevelSize:.038, bevelThickness:.04, bevelSegments:3}), material);
    wedge.position.z = -.13;
    const mark = new T.Mesh(new T.ShapeGeometry(face),trim);
    mark.scale.setScalar(.43); mark.position.z = .17;
    core.add(wedge,mark);
    core.position.y = .29;
  }
  const foot = new T.Mesh(new T.CircleGeometry(.39,24), new T.MeshBasicMaterial({color:0x071026,opacity:.64,transparent:true,depthWrite:false}));
  foot.rotation.x = -Math.PI/2;
  const ring = new T.Mesh(new T.TorusGeometry(.406,.027,6,36),new T.MeshBasicMaterial({color:colour}));
  ring.rotation.x = -Math.PI/2;
  const bubble = new T.Mesh(new T.SphereGeometry(.57,16,12),
    new T.MeshPhongMaterial({color:0x58dfff,transparent:true,opacity:.35,depthWrite:false}));
  bubble.position.y = .24;
  const shell = new T.Mesh(new T.IcosahedronGeometry(.56,0),
    new T.MeshPhongMaterial({color:0xb9f6ff,transparent:true,opacity:.71,flatShading:true,depthWrite:false}));
  shell.position.y = .27;
  root.add(foot, ring, bubble, shell);
  return {root, core, foot, ring, bubble, shell};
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
  const plate = new T.Sprite(new T.SpriteMaterial({map, transparent:true,depthWrite:false}));
  plate.position.set(0,-.20,1.135);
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
    desired.set(0,focus*1.23+.28,-focus*2.08);
    order.set(-pitch,yaw,0,'YXZ');
    look.set(0,0,1).applyEuler(order);
    right.set(1,0,0).applyEuler(order);
    up.set(0,1,0).applyEuler(order);
    const tanY=Math.tan(camera.fov*Math.PI/360), tanX=tanY*camera.aspect;
    let distance=0;
    for(let i=first;i<=last;i++){
      delta.copy(position(i)).sub(desired);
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

function disposeScene(scene:T.Scene) {
  const geometries=new Set<T.BufferGeometry>(), materials=new Set<T.Material>();
  scene.traverse(object=>{
    if (object instanceof T.Mesh || object instanceof T.Line || object instanceof T.Points || object instanceof T.Sprite) {
      if (!(object instanceof T.Sprite)) geometries.add(object.geometry);
      if (Array.isArray(object.material)) object.material.forEach(m=>materials.add(m));
      else materials.add(object.material);
    }
  });
  materials.forEach(m=>{
    if(m instanceof T.SpriteMaterial) m.map?.dispose();
    m.dispose();
  });
  geometries.forEach(g=>g.dispose());
}

export function mountBoard(canvas:HTMLCanvasElement, island:Island, read:()=>BoardFrame) {
  const profile=getRuntimeGraphicsProfile();
  const renderer=new T.WebGLRenderer({canvas,antialias:profile.antialias,alpha:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,profile.dpr[1],1.75));
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(35,1,.1,100);
  const fog=scene.fog=new T.Fog(0x184059,19,36);
  const key=new T.DirectionalLight(0xffedce,2.15);
  key.position.set(-4,7,5);
  const rim=new T.DirectionalLight(0x8bdfff,1.35);
  rim.position.set(3,5,-5);
  scene.add(new T.HemisphereLight(0xeffaff,0x7f86ae,1.74),key,rim);
  const aim=cameraRig(camera);
  const islands=Array.from({length:SUMMIT+1},(_,index)=>{
    const deck=createIsland(island,index);
    deck.position.copy(position(index));
    deck.add(numberPlate(index));
    scene.add(deck);
    return deck;
  });
  const players=[counter(0),counter(1)];
  const dust=glints(profile.tier==='low'?48:115);
  scene.add(players[0].root,players[1].root,dust);
  const tether=new T.Mesh(new T.CylinderGeometry(.025,.025,1,8),new T.MeshBasicMaterial({color:0xffca47}));
  scene.add(tether);
  const marker=new T.Mesh(new T.TorusGeometry(1.62,.022,6,56),new T.MeshBasicMaterial({color:0xffdf77}));
  marker.rotation.x=-Math.PI/2;
  marker.scale.y=.716;
  scene.add(marker);
  const route=new T.InstancedMesh(new T.SphereGeometry(.042,6,5), new T.MeshBasicMaterial({color:0xffdb76}),15);
  route.frustumCulled=false;
  scene.add(route);
  const matrix=new T.Matrix4(), a=vec(), b=vec(), point=vec(), offset=vec();
  const ray=new T.Raycaster();
  let drag: {x:number;y:number;yaw:number;pitch:number;adjust:boolean;id:number;moved:boolean}|null=null;
  let yaw=0, pitch=.43;
  const down=(event:PointerEvent)=>{
    if(!event.isPrimary || event.button!==0) return;
    const rect=canvas.getBoundingClientRect();
    const {state,interactive}=read();
    ray.setFromCamera(new T.Vector2((event.clientX-rect.left)/rect.width*2-1,1-2*(event.clientY-rect.top)/rect.height),camera);
    const deck=islands[state.board[state.turn]];
    const adjust=interactive && ray.intersectObject(deck,true).length>0;
    if (adjust) read().adjust(0);
    canvas.setPointerCapture(event.pointerId);
    drag={x:event.clientX,y:event.clientY,yaw,pitch,adjust,id:event.pointerId,moved:false};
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
    }
  };
  const end=(event:PointerEvent)=>{
    if(!drag || drag.id!==event.pointerId) return;
    if(event.type==='pointerup' && drag.adjust && !drag.moved && read().interactive) read().adjust(null);
    drag=null;
  };
  canvas.addEventListener('pointerdown',down);
  canvas.addEventListener('pointermove',move);
  canvas.addEventListener('pointerup',end);
  canvas.addEventListener('pointercancel',end);
  canvas.addEventListener('lostpointercapture',end);
  const resize=()=>{
    const w=Math.max(1,canvas.clientWidth), h=Math.max(1,canvas.clientHeight);
    renderer.setSize(w,h,false);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
  };
  resize();
  const observer=new ResizeObserver(resize);
  observer.observe(canvas);
  let previous=-1, lastUpdate=0, animationStart=0, handle=0, virtual=0;
  function frame(now:number) {
    const {state,setting,reduced,overview,showResult}=read();
    if(previous!==state.turnCount) {
      animationStart=now;
      previous=state.turnCount;
      drag=null;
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
    fog.near=distance+.9; fog.far=distance+11;
    const rigTier=showResult && last?last.from[last.actor]:state.board[state.turn];
    islands.forEach((deck,i)=>{
      deck.position.y=i*1.23+Math.sin(t*1.1+i*2.36)*.055;
      updateInstrument(deck,i===rigTier?setting:.45, i===rigTier && last?.correct && showResult?progress:0,t);
    });
    marker.position.copy(islands[turnTier].position);
    marker.position.y-=.04;
    marker.material.color.setHex(active?0xff786c:0xffd258);
    dust.position.x=Math.sin(t*.15)*.32;
    dust.position.y=Math.sin(t*.35)*.25;
    tether.visible=false;
    route.visible=turnTier<SUMMIT && !transition && !showResult;
    if(route.visible){
      a.copy(islands[turnTier].position);
      b.copy(islands[turnTier+1].position);
      for(let i=0;i<route.count;i++){
        const k=.25+((i+(t*1.8)%1)/route.count)*.5;
        point.lerpVectors(a,b,k);
        point.y+=.35+Math.sin(k*Math.PI)*.52;
        point.z+=.7;
        route.setMatrixAt(i,matrix.makeTranslation(point.x,point.y,point.z));
      }
      route.instanceMatrix.needsUpdate=true;
    }
    players.forEach(({root,core,foot,ring,bubble,shell},index)=>{
      const seat=index as Seat;
      const from=before[seat],to=state.board[seat];
      const moved=transition && from!==to;
      const k=moved?clamp((progress-.09)/.88):1;
      const arc=Math.sin(k*Math.PI);
      a.copy(islands[from].position); b.copy(islands[to].position);
      root.position.lerpVectors(a,b,smooth(k));
      root.position.x+=seat ? .48 : -.48;
      root.position.y+=.055;
      root.position.z+=.57;
      if (moved) {
        const bung=island==='physics' && from===2 && to>from;
        const gust=to<from;
        root.position.y+=arc*(gust ? .55 : bung ? 1.05+1.25*Math.cos(k*Math.PI*3) : island==='physics' ? 1.88 : 1.18);
        root.position.z+=arc*(bung?1.35:.65);
        if(bung){
          b.y+=1.32;
          b.z+=.3;
          offset.subVectors(b,root.position);
          tether.position.lerpVectors(b,root.position,.5);
          tether.scale.y=offset.length();
          tether.quaternion.setFromUnitVectors(UP,offset.normalize());
          tether.visible=true;
        }
      } else if(transition && !last.correct && seat===last.actor) {
        root.position.x+=Math.sin(progress*Math.PI*6)*.11*(1-progress);
      }
      core.rotation.y=moved?k*Math.PI*2:0;
      core.rotation.z=moved && from>to?k*Math.PI*2:0;
      foot.visible=!moved;
      ring.visible=!moved && active===seat;
      ring.scale.setScalar(1+.065*Math.sin(t*4));
      bubble.visible=state.shield[seat] || !!(transition && last.blocked && seat===rival(last.actor) && progress<.75);
      shell.visible=state.frozen[seat];
    });
    renderer.render(scene,camera);
  }
  function loop(time:number) {
    handle=requestAnimationFrame(loop);
    if(!document.hidden && time+virtual-lastUpdate >= (profile.tier==='high'?15:31)) frame(time+virtual);
  }
  handle=requestAnimationFrame(loop);
  const hooks=window as Window & {advanceTime?:(ms:number)=>void};
  const oldAdvance=hooks.advanceTime;
  hooks.advanceTime=(ms:number)=>{virtual+=Math.max(0,ms);frame(performance.now()+virtual);};
  return ()=>{
    if(oldAdvance) hooks.advanceTime=oldAdvance;
    else delete hooks.advanceTime;
    cancelAnimationFrame(handle); observer.disconnect();
    canvas.removeEventListener('pointerdown',down);
    canvas.removeEventListener('pointermove',move);
    canvas.removeEventListener('pointerup',end);
    canvas.removeEventListener('pointercancel',end);
    canvas.removeEventListener('lostpointercapture',end);
    route.dispose();
    disposeScene(scene);
    renderer.dispose();
  };
}
