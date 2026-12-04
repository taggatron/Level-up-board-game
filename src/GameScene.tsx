import React, { useState, useMemo, useRef, useEffect, Suspense } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Environment, ContactShadows, Html, useTexture, RoundedBox, Trail, Text } from '@react-three/drei';
import * as THREE from 'three';
import { Copy, Volume2, MoveRight } from 'lucide-react';
import confetti from 'canvas-confetti';
import { motion, AnimatePresence } from 'motion/react';

import diffUrl from './wood_table_001_1k.blend/textures/wood_table_001_diff_1k.jpg';
import dispUrl from './wood_table_001_1k.blend/textures/wood_table_001_disp_1k.png';
import roughUrl from './wood_table_001_1k.blend/textures/wood_table_001_rough_1k.jpg';
import cardBackUrl from './Lvl_up_card_back.png';

interface SceneProps {
  board: number[]; // e.g. [0, 0] indicating p1 tier and p2 tier
  myPlayerIndex: number;
  isMyTurn: boolean;
  isBotTurn: boolean;
  onTurnEnd: (correct: boolean, isBot?: boolean) => void;
  status: string;
  turnCount?: number;
  gameId?: string;
  winner?: string;
  slopes?: [boolean, boolean];
  isFrozen?: [boolean, boolean];
  extraSteps?: [number, number];
  bonuses?: string[];
  onApplyBonus?: (bonus: string, index: number) => void;
  questions?: any[];
}

function mulberry32(a: number) {
  return function() {
    let t = a += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }
}

function hashString(str: string) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = Math.imul(31, hash) + str.charCodeAt(i) | 0;
  }
  return hash;
}

const squareHoleShape = new THREE.Shape();
// ... (rest is unchanged until TRIVIA_QUESTIONS)
squareHoleShape.moveTo(-0.11, -0.11);
squareHoleShape.lineTo(0.11, -0.11);
squareHoleShape.lineTo(0.11, 0.11);
squareHoleShape.lineTo(-0.11, 0.11);
squareHoleShape.lineTo(-0.11, -0.11);

const sHole = new THREE.Path();
sHole.moveTo(-0.06, -0.06);
sHole.lineTo(0.06, -0.06);
sHole.lineTo(0.06, 0.06);
sHole.lineTo(-0.06, 0.06);
sHole.lineTo(-0.06, -0.06);
squareHoleShape.holes.push(sHole);

const triangleHoleShape = new THREE.Shape();
const r = 0.13;
triangleHoleShape.moveTo(0, r);
triangleHoleShape.lineTo(r * Math.cos(Math.PI/6), -r * Math.sin(Math.PI/6));
triangleHoleShape.lineTo(-r * Math.cos(Math.PI/6), -r * Math.sin(Math.PI/6));
triangleHoleShape.lineTo(0, r);

const tHole = new THREE.Path();
const rIn = 0.06;
tHole.moveTo(0, rIn);
tHole.lineTo(rIn * Math.cos(Math.PI/6), -rIn * Math.sin(Math.PI/6));
tHole.lineTo(-rIn * Math.cos(Math.PI/6), -rIn * Math.sin(Math.PI/6));
tHole.lineTo(0, rIn);
triangleHoleShape.holes.push(tHole);

const extrudeSettings = { depth: 0.06, bevelEnabled: true, bevelSegments: 2, steps: 1, bevelSize: 0.01, bevelThickness: 0.01 };

function DeskMaterial() {
  const [diff, disp, rough] = useTexture([diffUrl, dispUrl, roughUrl]);
  
  useMemo(() => {
    [diff, disp, rough].forEach((tex) => {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(2, 2);
    });
    diff.colorSpace = THREE.SRGBColorSpace;
    disp.colorSpace = THREE.NoColorSpace;
    rough.colorSpace = THREE.NoColorSpace;
  }, [diff, disp, rough]);

  return (
    <meshPhysicalMaterial 
      map={diff}
      bumpMap={disp}
      bumpScale={0.005}
      roughnessMap={rough}
      roughness={1}
      metalness={0.0}
      clearcoat={0.1}
      clearcoatRoughness={0.8}
    />
  );
}

function IntroCameraAnimation({ setIsIntroDone }: { setIsIntroDone: (val: boolean) => void }) {
  const { camera } = useThree();
  const [done, setDone] = useState(false);
  const time = useRef(0);

  const targetPos = useMemo(() => new THREE.Vector3(5.77, 3.16, 14.43), []);
  const startPos = useMemo(() => new THREE.Vector3(-14.7, 12.2, 5.88), []);

  const startSpherical = useMemo(() => new THREE.Spherical().setFromVector3(startPos), [startPos]);
  const targetSpherical = useMemo(() => new THREE.Spherical().setFromVector3(targetPos), [targetPos]);
  const currentSpherical = useMemo(() => new THREE.Spherical(), []);

  useEffect(() => {
    camera.position.copy(startPos);
    camera.lookAt(0, 0, 0);
  }, [camera, startPos]);

  useFrame((state, delta) => {
    if (done) return;
    
    time.current += delta;
    const duration = 2.5; 
    const t = Math.min(time.current / duration, 1.0);
    const ease = 1 - Math.pow(1 - t, 3);
    
    currentSpherical.radius = THREE.MathUtils.lerp(startSpherical.radius, targetSpherical.radius, ease);
    currentSpherical.phi = THREE.MathUtils.lerp(startSpherical.phi, targetSpherical.phi, ease);
    
    let dTheta = targetSpherical.theta - startSpherical.theta;
    if (dTheta > Math.PI) dTheta -= Math.PI * 2;
    if (dTheta < -Math.PI) dTheta += Math.PI * 2;
    currentSpherical.theta = startSpherical.theta + dTheta * ease;
    
    camera.position.setFromSpherical(currentSpherical);
    camera.lookAt(0, 0, 0);
    
    if (t >= 1.0) {
      setDone(true);
      setIsIntroDone(true);
    }
  });

  return null;
}

function CameraTracker() {
  const { camera } = useThree();
  useFrame(() => {
    const textEl = document.getElementById('cam-info-text');
    const dataEl = document.getElementById('cam-info-data');
    if (textEl && dataEl) {
      const p = camera.position;
      const r = camera.rotation;
      textEl.innerText = `[${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}] r:[${r.x.toFixed(2)}, ${r.y.toFixed(2)}, ${r.z.toFixed(2)}]`;
      dataEl.innerText = JSON.stringify({
        position: [p.x, p.y, p.z],
        rotation: [r.x, r.y, r.z],
        zoom: camera.zoom
      }, null, 2);
    }
  });
  return null;
}

const playSound = (type: 'flip' | 'move' | 'turn_start' | 'correct' | 'wrong' | 'slide' | 'crash') => {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.connect(gain);
    gain.connect(ctx.destination);
    
    const now = ctx.currentTime;
    
    if (type === 'slide') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(450, now);
      osc.frequency.linearRampToValueAtTime(120, now + 1.2);
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.08, now + 0.05);
      gain.gain.linearRampToValueAtTime(0.04, now + 0.8);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
      osc.start(now);
      osc.stop(now + 1.2);

      const scrapingOsc = ctx.createOscillator();
      const scrapingGain = ctx.createGain();
      scrapingOsc.type = 'triangle';
      scrapingOsc.frequency.setValueAtTime(90, now);
      scrapingOsc.frequency.setValueAtTime(70, now + 0.4);
      scrapingOsc.frequency.setValueAtTime(50, now + 0.8);
      
      scrapingOsc.connect(scrapingGain);
      scrapingGain.connect(ctx.destination);
      
      scrapingGain.gain.setValueAtTime(0, now);
      scrapingGain.gain.linearRampToValueAtTime(0.12, now + 0.05);
      scrapingGain.gain.linearRampToValueAtTime(0.06, now + 0.6);
      scrapingGain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
      
      scrapingOsc.start(now);
      scrapingOsc.stop(now + 1.2);
    } else if (type === 'crash') {
      // Paper cards scattering + wood impact thud sound
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(150, now);
      osc.frequency.linearRampToValueAtTime(40, now + 0.35);
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.25, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.start(now);
      osc.stop(now + 0.35);

      const paperNoise = ctx.createOscillator();
      const paperGain = ctx.createGain();
      paperNoise.type = 'triangle';
      paperNoise.frequency.setValueAtTime(700, now);
      paperNoise.frequency.exponentialRampToValueAtTime(150, now + 0.4);
      paperNoise.connect(paperGain);
      paperGain.connect(ctx.destination);
      paperGain.gain.setValueAtTime(0, now);
      paperGain.gain.linearRampToValueAtTime(0.15, now + 0.05);
      paperGain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      paperNoise.start(now);
      paperNoise.stop(now + 0.4);
    } else if (type === 'flip') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(200, now);
      osc.frequency.exponentialRampToValueAtTime(400, now + 0.1);
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.1, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.1);
      osc.start(now);
      osc.stop(now + 0.1);
    } else if (type === 'move') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(300, now);
      osc.frequency.exponentialRampToValueAtTime(100, now + 0.15);
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.2, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.15);
      osc.start(now);
      osc.stop(now + 0.15);
    } else if (type === 'turn_start') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.1);
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.1, now + 0.05);
      gain.gain.linearRampToValueAtTime(0, now + 0.3);
      osc.start(now);
      osc.stop(now + 0.3);
    } else if (type === 'correct') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.setValueAtTime(554.37, now + 0.1);
      osc.frequency.setValueAtTime(659.25, now + 0.2);
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.05, now + 0.02);
      gain.gain.linearRampToValueAtTime(0, now + 0.4);
      osc.start(now);
      osc.stop(now + 0.4);
    } else if (type === 'wrong') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(200, now);
      osc.frequency.exponentialRampToValueAtTime(100, now + 0.3);
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.1, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.3);
      osc.start(now);
      osc.stop(now + 0.3);
    }
  } catch (e) {
    console.error("Audio play failed", e);
  }
};

export function GameScene({ board, myPlayerIndex, myPlayerUid, isMyTurn, isBotTurn, onTurnEnd, status, turnCount = 0, gameId = '', winner, onBonusEarned, slopes = [false, false], extraSteps = [0, 0], isFrozen = [false, false], bonuses = [], onApplyBonus, questions = [] }: SceneProps & { myPlayerUid?: string, onBonusEarned?: () => void }) {
  const [phase, setPhase] = useState<'idle' | 'hiding_ui' | 'card_flying_in' | 'answering' | 'bot_answering' | 'card_flying_out' | 'piece_moving' | 'card_flying_to_player'>('idle');
  const [question, setQuestion] = useState<any>(null);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [introDone, setIntroDone] = useState(false);
  const [hasStartedFirstTurn, setHasStartedFirstTurn] = useState(false);
  const [isTriviaDeckScattered, setIsTriviaDeckScattered] = useState(false);
  
  const activePlayerIndex = status === 'playing' ? (isMyTurn ? myPlayerIndex : isBotTurn ? (myPlayerIndex === 0 ? 1 : 0) : (myPlayerIndex === 0 ? 1 : 0)) : -1;

  useEffect(() => {
    if (status === 'playing' && isMyTurn && phase === 'idle' && !isBotTurn) {
      playSound('turn_start');
    }
  }, [isMyTurn, status, phase, isBotTurn]);

  useEffect(() => {
    if (status === 'finished' && winner) {
      setTimeout(() => {
        const myCanvas = document.createElement('canvas');
        myCanvas.style.position = 'fixed';
        myCanvas.style.inset = '0px';
        myCanvas.style.width = '100vw';
        myCanvas.style.height = '100vh';
        myCanvas.style.pointerEvents = 'none';
        myCanvas.style.zIndex = '9999';
        document.body.appendChild(myCanvas);
        
        const myConfetti = confetti.create(myCanvas, { resize: true });
        
        myConfetti({
          particleCount: 150,
          spread: 180,
          origin: { y: 0.6 },
          colors: ['#FFE66D', '#FF6B6B', '#4ECDC4']
        });
        playSound('correct');
        
        setTimeout(() => {
           try {
             myConfetti.reset();
             document.body.removeChild(myCanvas);
           } catch(e) {}
        }, 5000);
      }, 1200);
    }
  }, [status, winner]);

  const timeoutRefs = useRef<number[]>([]);
  const onTurnEndRef = useRef(onTurnEnd);

  useEffect(() => {
    onTurnEndRef.current = onTurnEnd;
  }, [onTurnEnd]);

  useEffect(() => {
    // Reset to idle on new turn
    if (status === 'playing') {
       setPhase('idle');
       setSelectedOption(null);
       setIsTriviaDeckScattered(false);
    }
  }, [turnCount, status]);

  const handleStartTurn = () => {
    setPhase('hiding_ui');
    
    timeoutRefs.current.push(window.setTimeout(() => {
      setHasStartedFirstTurn(true);
      const prng = mulberry32(hashString(`${gameId}-${turnCount}`));
      if (questions.length === 0) return;
      const qIndex = Math.floor(prng() * questions.length);
      const q = questions[qIndex];
      setQuestion(q);
      setPhase('card_flying_in');
      setSelectedOption(null);
      playSound('flip');

      timeoutRefs.current.push(window.setTimeout(() => {
         setPhase('answering');

         if (isBotTurn) {
            // Both answer! We just schedule bot's answer locally.
            timeoutRefs.current.push(window.setTimeout(() => {
                const isCorrect = Math.random() > 0.4;
                const selectedIdx = isCorrect ? q.a : (q.a + 1 + Math.floor(Math.random() * 2)) % q.options.length;
                setSelectedOption(selectedIdx);
                if (isCorrect) playSound('correct');
                else playSound('wrong');

                timeoutRefs.current.push(window.setTimeout(() => {
                  setPhase('card_flying_out');
                  playSound('flip');
                  timeoutRefs.current.push(window.setTimeout(() => {
                    if (isCorrect) {
                       setPhase('piece_moving');
                       playSound('move');
                       timeoutRefs.current.push(window.setTimeout(() => {
                         onTurnEndRef.current(true, true);
                       }, 1000));
                    } else {
                       onTurnEndRef.current(false, true);
                    }
                  }, 800));
                }, 1500));
            }, 2000));
         }
      }, 1000));
    }, 300));
  };


  const handleAnswer = (choiceIndex: number) => {
    if (phase !== 'answering') return;
    
    // Disable further clicks
    setSelectedOption(choiceIndex);
    
    const isCorrect = choiceIndex === question.a;
    
    if (isCorrect) playSound('correct');
    else playSound('wrong');

    // Pause for 0.8s so user sees correct/wrong colors
    setTimeout(() => {
      setSelectedOption(null);
      if (!isMyTurn) {
        // Bonus attempt!
        if (isCorrect && onBonusEarned) {
           onBonusEarned();
           setPhase('card_flying_to_player');
           playSound('flip');
           setTimeout(() => {
             setPhase('idle');
           }, 800);
        } else {
           setPhase('card_flying_out');
           setTimeout(() => {
             setPhase('idle');
           }, 800);
        }
        return;
      }

      setPhase('card_flying_out');
      playSound('flip');
      setTimeout(() => {
        if (isCorrect) {
          setPhase('piece_moving');
          playSound('move');
          setTimeout(() => {
            onTurnEndRef.current(true, false);
            setPhase('idle');
          }, 1000);
        } else {
          onTurnEndRef.current(false, false);
          setPhase('idle');
        }
      }, 800);
    }, 800);
  };

  return (
    <div className="absolute inset-0 font-sans">
      <Canvas camera={{ position: [5.77, 3.16, 14.43], fov: 45 }}>
        <Suspense fallback={null}>
          <IntroCameraAnimation setIsIntroDone={setIntroDone} />
          <CameraTracker />
          <ambientLight intensity={1.5} />
          <directionalLight position={[10, 10, 5]} intensity={1.5} castShadow />
          <Environment>
            <group rotation={[-Math.PI / 2, 0, 0]}>
              <directionalLight position={[10, 10, 5]} intensity={4} />
              <directionalLight position={[-10, -10, -5]} intensity={2} />
              <ambientLight intensity={3} />
            </group>
          </Environment>
          
          {/* Desk/Table */}
          <group position={[0, -0.5, 0]}>
            <RoundedBox 
              args={[6, 0.2, 6]} 
              radius={0.05} 
              smoothness={4} 
              receiveShadow 
              position={[0, -0.1, 0]}
            >
              <DeskMaterial />
            </RoundedBox>

            {status === 'finished' && <FireworkMotes />}
            {(!hasStartedFirstTurn && turnCount === 0 && status !== 'finished') && <OrbitingMotes />}
            <Board board={board} slopes={slopes} isFrozen={isFrozen} extraSteps={extraSteps} activePlayerIndex={activePlayerIndex} onCollision={() => setIsTriviaDeckScattered(true)} />
            <CardsDeck position={[0, 0, 2.3]} color="#FF6B6B" rotation={[0, 0, 0]} deckType="trivia" scattered={isTriviaDeckScattered} />
            <CardsDeck position={[1.5, 0, 2.3]} color="#FFE66D" rotation={[0, -Math.PI / 8, 0]} deckType="bonus" />
            <MovingCard phase={phase} />
          </group>

          <ContactShadows position={[0, -0.49, 0]} opacity={0.4} scale={10} blur={2} far={4} />
          <OrbitControls makeDefault minPolarAngle={Math.PI / 6} maxPolarAngle={Math.PI / 2 - 0.1} minDistance={2} maxDistance={30} enabled={introDone} />
        </Suspense>
      </Canvas>
      
      {/* HUD showing instructions */}
      <AnimatePresence>
        {status === 'playing' && phase === 'idle' && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.9, y: "-150%", x: "-50%" }}
            animate={{ opacity: 1, scale: 1, y: "-50%", x: "-50%", transition: { type: "spring", bounce: 0.2, duration: 0.3 } }}
            exit={{ opacity: 0, scale: 0.9, y: "-150%", x: "-50%", transition: { duration: 0.2 } }}
            className="absolute top-1/4 sm:top-1/3 left-1/2 transform pointer-events-auto"
          >
            <button 
              onClick={handleStartTurn}
              className="bg-[#FFE66D] hover:bg-[#FFD166] text-[#2C3E50] border-2 sm:border-4 border-[#2C3E50] font-black py-2.5 sm:py-4 px-5 sm:px-8 rounded-full transition-all shadow-[2px_2px_0_#2C3E50] sm:shadow-[4px_4px_0_#2C3E50] active:shadow-none active:translate-y-1 active:translate-x-1 text-sm sm:text-lg tracking-wider sm:tracking-widest flex items-center justify-center gap-2 sm:gap-3 animate-pulse whitespace-nowrap"
            >
              {isMyTurn ? "I'M READY, LET'S GO!" : "READY (BONUS CHANCE)"} <MoveRight className="w-5 h-5 sm:w-6 sm:h-6" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bonuses Overlay */}
      <AnimatePresence>
        {status === 'playing' && phase === 'idle' && bonuses && bonuses.length > 0 && (
          <motion.div 
            initial={{ opacity: 0, y: 150, x: "-50%" }}
            animate={{ opacity: 1, y: 0, x: "-50%", transition: { type: "spring", bounce: 0.2, duration: 0.3 } }}
            exit={{ opacity: 0, y: 150, x: "-50%", transition: { duration: 0.2 } }}
            className="absolute bottom-4 sm:bottom-6 left-1/2 transform z-10 pointer-events-auto"
          >
            <div className="flex flex-wrap justify-center gap-2 max-w-[95vw] sm:max-w-none">
              {bonuses.map((b: string, i: number) => {
                let badge = { label: b, bg: 'bg-[#FFE66D]', border: 'border-[#2C3E50]', icon: '⭐' };
                if (b === 'slope_opponent') badge = { label: 'Slide', bg: 'bg-[#FF6B6B]', border: 'border-[#2C3E50]', icon: '⛷️' };
                else if (b === 'stay_fixed') badge = { label: 'Freeze', bg: 'bg-[#4ECDC4]', border: 'border-[#1A535C]', icon: '❄️' };
                else if (b === 'add_steps') badge = { label: '+2 Levels', bg: 'bg-[#9D4EDD]', border: 'border-[#3C096C]', icon: '🏔️' };
                
                return (
                  <button
                    key={i}
                    disabled={!isMyTurn}
                    onClick={() => onApplyBonus && onApplyBonus(b, i)}
                    className={`flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm font-black p-2 sm:p-3 rounded-lg sm:rounded-xl border-2 whitespace-nowrap shadow-[2px_2px_0_#2C3E50] sm:shadow-[4px_4px_0_#2C3E50] transition-all uppercase tracking-widest ${isMyTurn ? `${badge.bg} ${badge.border} hover:-translate-y-0.5 text-white` : 'bg-gray-100 border-gray-200 text-gray-400 opacity-60 shadow-none'}`}
                  >
                    <span>{badge.icon}</span>
                    <span>{badge.label}</span>
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Answer Overlay */}
      {(phase === 'answering' || phase === 'bot_answering') && question && (
        <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-auto p-4 bg-black/20 backdrop-blur-sm">
          <div className="bg-white w-full max-w-[320px] sm:max-w-[450px] lg:max-w-[550px] min-h-[380px] md:min-h-[500px] max-h-[90vh] overflow-y-auto rounded-2xl md:rounded-3xl p-5 md:p-10 border-4 md:border-8 border-[#2C3E50] shadow-[6px_6px_0_#2C3E50] md:shadow-[12px_12px_0_#2C3E50] flex flex-col justify-between gap-4 md:gap-6">
            <div className="flex justify-between items-center text-[10px] sm:text-xs md:text-sm font-black uppercase text-gray-400 tracking-widest mb-1 md:mb-2 border-b-2 border-gray-100 pb-2 md:pb-4 shrink-0">
              <span>Trivia</span>
              {phase === 'bot_answering' && <span className="text-[#FF6B6B] animate-pulse">Bot is thinking...</span>}
            </div>
            <h2 className="text-lg sm:text-xl md:text-3xl font-black text-[#2C3E50] my-2 md:my-6 text-center grow flex items-center justify-center leading-tight py-4">{question.q}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 md:gap-4 shrink-0">
              {question.options.map((opt: string, i: number) => {
                const isChosen = selectedOption === i;
                const isCorrectChoice = isChosen && i === question.a;
                const isWrongChoice = isChosen && i !== question.a;
                return (
                <button 
                  key={i}
                  onClick={() => handleAnswer(i)}
                  disabled={phase === 'bot_answering' || selectedOption !== null}
                  className={`border-2 sm:border-4 font-black py-2 md:py-4 px-3 md:px-6 rounded-xl md:rounded-2xl transition-all shadow-[2px_2px_0_#2C3E50] sm:shadow-[4px_4px_0_#2C3E50] text-xs sm:text-sm md:text-lg ${
                    isCorrectChoice ? 'bg-green-400 border-green-600 text-white shadow-none translate-y-1 translate-x-1' :
                    isWrongChoice ? 'bg-red-400 border-red-600 text-white shadow-none translate-y-1 translate-x-1' :
                    selectedOption !== null 
                      ? 'bg-gray-100 border-gray-300 text-gray-400 shadow-[2px_2px_0_#D1D5DB]'
                      : 'bg-[#4ECDC4] hover:bg-[#3BA9A2] text-white border-[#2C3E50] active:shadow-none active:translate-y-1 active:translate-x-1'
                  }`}
                >
                  {opt}
                </button>
              )})}
            </div>
          </div>
        </div>
      )}

      <div className="absolute top-4 left-0 right-0 pointer-events-none flex justify-center">
        <div className="bg-[#2C3E50]/90 backdrop-blur px-4 py-2 rounded-full border-2 border-[#FF6B6B] shadow-[0_4px_0_#2C3E50]">
          <p className="text-white font-black uppercase tracking-widest text-xs">
            {status === 'waiting' && 'Waiting for player 2...'}
            {status === 'playing' && (isMyTurn ? 'Your Turn' : "Opponent's Turn")}
            {status === 'finished' && (winner === myPlayerUid ? '🎊 Congratulations! 🎊' : 'Game Over')}
          </p>
        </div>
      </div>
      
      {/* Debug view for camera */}
      <div className="absolute bottom-4 left-4 z-10 hidden bg-[#2C3E50]/80 p-2 rounded-xl text-white text-[10px] font-mono backdrop-blur flex xl:flex-row flex-col items-start xl:items-center gap-2 border border-[#4ECDC4]/50">
        <span id="cam-info-text">Loading camera...</span>
        <span id="cam-info-data" className="hidden"></span>
      </div>
    </div>
  );
}

function SlideShape({ x, startH, stepHeight, stepDepth, width = 0.8 }: { x: number, startH: number, stepHeight: number, stepDepth: number, width?: number }) {
  const slideLength = Math.sqrt(stepHeight * stepHeight + stepDepth * stepDepth);
  const angle = Math.atan2(stepHeight, stepDepth);
  const zCenter = 0.78; // Centers perfectly between top-front of step idx and top-front of step idx-1
  
  const ref = useRef<THREE.Group>(null);
  const startTime = useRef(performance.now());
  
  useFrame(() => {
    if (ref.current) {
      const elapsed = (performance.now() - startTime.current) / 1000.0;
      const duration = 0.875; // Matches Phase 1 of piece (0.25 of 3.5s)
      const t = Math.min(elapsed / duration, 1.0);
      const easeRise = 1 - Math.pow(1 - t, 3); // ease out cubic
      
      ref.current.position.y = (startH - stepHeight / 2) - 1.5 * (1 - easeRise);
    }
  });

  return (
    <group ref={ref} position={[x, startH - stepHeight / 2 - 1.5, zCenter]} rotation={[angle, 0, 0]}>
      {/* Slide bed */}
      <mesh castShadow receiveShadow>
        <boxGeometry args={[width, 0.02, slideLength]} />
        <meshPhysicalMaterial 
          color="#FF6B6B" 
          roughness={0.15} 
          metalness={0.1} 
          clearcoat={0.9}
          clearcoatRoughness={0.1}
        />
      </mesh>
      
      {/* Left rail */}
      <mesh castShadow position={[-width / 2 - 0.015, 0.04, 0]}>
        <boxGeometry args={[0.03, 0.08, slideLength]} />
        <meshPhysicalMaterial color="#FFE66D" roughness={0.3} />
      </mesh>
      
      {/* Right rail */}
      <mesh castShadow position={[width / 2 + 0.015, 0.04, 0]}>
        <boxGeometry args={[0.03, 0.08, slideLength]} />
        <meshPhysicalMaterial color="#FFE66D" roughness={0.3} />
      </mesh>
    </group>
  );
}

function Board({ board, slopes = [false, false], isFrozen = [false, false], extraSteps = [0, 0], activePlayerIndex = -1, onCollision }: { board: number[], slopes?: [boolean, boolean], isFrozen?: [boolean, boolean], extraSteps?: [number, number], activePlayerIndex?: number, onCollision?: () => void }) {
  const stepHeight = 0.3;
  const stepDepth = 0.8;
  const stepWidth = 3;
  
  const generateSteps = (playerIdx: number) => {
    if (extraSteps[playerIdx] <= 0) return null;
    const xOffset = playerIdx === 0 ? -0.775 : 0.775;
    const width = 1.45;
    
    return Array.from({ length: extraSteps[playerIdx] }).map((_, i) => {
      const stepIdx = 4 + i;
      const h = stepHeight * (stepIdx + 1);
      const yCenter = h / 2;
      const z = 1.0 - (stepIdx * stepDepth);
      
      return (
        <group key={`extra-${playerIdx}-${stepIdx}`} position={[xOffset, 0, z]}>
          <RoundedBox 
            args={[width, h, stepDepth * 0.95]} 
            radius={0.05} 
            smoothness={4} 
            receiveShadow 
            castShadow 
            position={[0, yCenter, 0]}
          >
            <meshPhysicalMaterial 
              color="#4ECDC4" 
              roughness={0.25} 
              metalness={0.1} 
              clearcoat={1.0} 
              clearcoatRoughness={0.15} 
            />
          </RoundedBox>

          {/* Slide for extra step connecting level stepIdx down to stepIdx - 1 */}
          {slopes[playerIdx] && (
            <SlideShape x={0} startH={h} stepHeight={stepHeight} stepDepth={stepDepth} width={0.8} />
          )}
        </group>
      );
    });
  };

  return (
    <group position={[0, 0.05, 0]}>
      {Array.from({ length: 4 }).map((_, idx) => {
        const h = stepHeight * (idx + 1);
        const yCenter = h / 2;
        const z = 1.0 - (idx * stepDepth);
        
        return (
          <group key={idx} position={[0, 0, z]}>
            <RoundedBox 
              args={[stepWidth, h, stepDepth * 0.95]} 
              radius={0.05} 
              smoothness={4} 
              receiveShadow 
              castShadow 
              position={[0, yCenter, 0]}
            >
              <meshPhysicalMaterial 
                color="#4ECDC4" 
                roughness={0.25} 
                metalness={0.1} 
                clearcoat={1.0} 
                clearcoatRoughness={0.15} 
              />
            </RoundedBox>
            
            {/* Slide shape connecting top surface edge of step idx to step idx-1 */}
            {idx > 0 && slopes[0] && (
               <SlideShape x={-0.8} startH={h} stepHeight={stepHeight} stepDepth={stepDepth} width={0.8} />
            )}
            {idx > 0 && slopes[1] && (
               <SlideShape x={0.8} startH={h} stepHeight={stepHeight} stepDepth={stepDepth} width={0.8} />
            )}
          </group>
        );
      })}
      
      {generateSteps(0)}
      {generateSteps(1)}

      {/* Players */}
      {board.map((tier, pIdx) => {
        const xPos = pIdx === 0 ? -0.8 : 0.8;
        const boundedTier = Math.min(tier, 3 + extraSteps[pIdx]);
        const yTop = stepHeight * (boundedTier + 1);
        const zPos = 1.0 - (boundedTier * stepDepth);
        
        return (
          <Piece key={pIdx} piece={pIdx + 1} yPos={yTop} x={xPos} z={zPos} isActive={activePlayerIndex === pIdx} isFrozen={isFrozen[pIdx]} isSloping={slopes[pIdx]} onCollision={onCollision} />
        );
      })}
    </group>
  );
}

function Piece({ piece, yPos, x, z, isActive = false, isFrozen = false, isSloping = false, onCollision }: { piece: number, yPos: number, x: number, z: number, isActive?: boolean, isFrozen?: boolean, isSloping?: boolean, onCollision?: () => void }) {
  const ref = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const collidedRef = useRef(false);
  
  const [particles, setParticles] = useState<any[]>([]);
  const particleIdRef = useRef(0);
  const particleArrayRef = useRef<any[]>([]);

  const anim = useRef({ 
    active: false, 
    start: new THREE.Vector3(x, yPos + 0.01, z), 
    end: new THREE.Vector3(x, yPos + 0.01, z), 
    startTime: 0,
    isSlideAnimation: false
  });

  useEffect(() => {
    if (anim.current.end.z !== z || anim.current.end.y !== yPos + 0.01) {
       const startPos = ref.current ? ref.current.position.clone() : new THREE.Vector3(x, yPos + 0.01, z);
       const endPos = new THREE.Vector3(x, yPos + 0.01, z);
       const isDownward = startPos.y > endPos.y;
       const isSlideAnimation = isDownward && isSloping;

       anim.current = { 
         active: true, 
         start: startPos, 
         end: endPos,
         startTime: performance.now(),
         isSlideAnimation
       };

       collidedRef.current = false;

       if (isSlideAnimation) {
         playSound('slide');
       }
    }
  }, [x, yPos, z, isSloping]);

  useFrame((state, delta) => {
    if (ref.current && meshRef.current) {
        if (anim.current.active) {
           const now = performance.now();
           const elapsed = (now - anim.current.startTime) / 1000.0;
           
           if (anim.current.isSlideAnimation) {
              const duration = 3.5;
              let t = Math.min(elapsed / duration, 1.0);
              const stepHeight = 0.3;
              const stepDepth = 0.8;
              
              const startPos = anim.current.start;
              const endPos = anim.current.end;
              
              if (t < 0.25) {
                 // Phase 1: Rising & Tilting. The slide emerges from below, carrying the piece upwards and tilting it
                 const tRise = t / 0.25;
                 const easeRise = 1 - Math.pow(1 - tRise, 3); // ease out cubic
                 
                 ref.current.position.x = startPos.x;
                 ref.current.position.z = startPos.z;
                 ref.current.position.y = (startPos.y - 1.5) + easeRise * 1.65; // Matches the slide's rising height from 1.5 below, settling 0.15 above startPos.y
                 
                 // Tilt to match the angle of the slope
                 const angle = Math.atan2(stepHeight, stepDepth);
                 meshRef.current.rotation.x = THREE.MathUtils.lerp(-Math.PI / 2, -Math.PI / 2 + angle, easeRise);
                 meshRef.current.rotation.y = 0;
                 meshRef.current.rotation.z = 0;
              } else if (t >= 0.25 && t < 0.6) {
                 // 1. Sliding down the slope from startPos to the front/longest edge of the 1st step (z = 1.0, y = 0.31)
                 const tSlide = (t - 0.25) / 0.35;
                 const easeSlide = tSlide * tSlide; // accelerates down!
                 const slideEndPos = new THREE.Vector3(startPos.x, 0.31, 1.0);
                 ref.current.position.x = startPos.x;
                 ref.current.position.z = THREE.MathUtils.lerp(startPos.z, slideEndPos.z, easeSlide);
                 ref.current.position.y = THREE.MathUtils.lerp(startPos.y + 0.15, slideEndPos.y, easeSlide);
                 
                 const angle = Math.atan2(stepHeight, stepDepth);
                 meshRef.current.rotation.x = -Math.PI / 2 + angle;
                 meshRef.current.rotation.y = Math.sin(tSlide * 40) * 0.12;
                 meshRef.current.rotation.z = 0;
              } else if (t >= 0.6 && t < 0.8) {
                 // 2. Skidding off & Careening into the level up cards pile on the wooden table surface at [0, 0.05, 2.3]
                 const tSkid = (t - 0.6) / 0.20;
                 
                 // Trigger scattering & sound effect near collision
                 if (tSkid >= 0.9 && !collidedRef.current) {
                    collidedRef.current = true;
                    playSound('crash');
                    if (onCollision) onCollision();
                 }

                 const skidStartPos = new THREE.Vector3(startPos.x, 0.31, 1.0); // Starts at the edge of the 1st step
                 const skidImpactPos = new THREE.Vector3(0.0, 0.05, 2.3);

                 ref.current.position.x = THREE.MathUtils.lerp(skidStartPos.x, skidImpactPos.x, tSkid);
                 ref.current.position.z = THREE.MathUtils.lerp(skidStartPos.z, skidImpactPos.z, tSkid);
                 
                 const arc = Math.sin(tSkid * Math.PI) * 0.35;
                 ref.current.position.y = THREE.MathUtils.lerp(skidStartPos.y, skidImpactPos.y, tSkid) + arc;

                 const angle = Math.atan2(stepHeight, stepDepth);
                 meshRef.current.rotation.x = -Math.PI / 2 + angle + tSkid * Math.PI * 4;
                 meshRef.current.rotation.y = tSkid * Math.PI * 2;
                 meshRef.current.rotation.z = tSkid * Math.PI;
              } else {
                 // 3. Bounce / Recovery leap back to regular Level 0 base (endPos)
                 const tBack = (t - 0.8) / 0.20;
                 const tBackEase = 1 - Math.pow(1 - tBack, 3); // ease out

                 const skidImpactPos = new THREE.Vector3(0.0, 0.05, 2.3);
                 
                 ref.current.position.x = THREE.MathUtils.lerp(skidImpactPos.x, endPos.x, tBackEase);
                 ref.current.position.z = THREE.MathUtils.lerp(skidImpactPos.z, endPos.z, tBackEase);
                 
                 const bounceArc = Math.sin(tBack * Math.PI) * 0.45;
                 ref.current.position.y = THREE.MathUtils.lerp(skidImpactPos.y, endPos.y, tBackEase) + bounceArc;

                 const angle = Math.atan2(stepHeight, stepDepth);
                 meshRef.current.rotation.x = THREE.MathUtils.lerp(-Math.PI / 2 + angle + Math.PI * 4, -Math.PI / 2, tBackEase);
                 meshRef.current.rotation.y = THREE.MathUtils.lerp(Math.PI * 2, 0, tBackEase);
                 meshRef.current.rotation.z = THREE.MathUtils.lerp(Math.PI, 0, tBackEase);
              }
              
              if (t >= 1.0) {
                 anim.current.active = false;
                 ref.current.position.copy(endPos);
                 meshRef.current.rotation.set(-Math.PI / 2, 0, 0);
              }
           } else {
              const duration = 0.8; 
              let t = Math.min(elapsed / duration, 1.0);
              const easeOut = 1 - Math.pow(1 - t, 3);
              ref.current.position.x = THREE.MathUtils.lerp(anim.current.start.x, anim.current.end.x, easeOut);
              ref.current.position.z = THREE.MathUtils.lerp(anim.current.start.z, anim.current.end.z, easeOut);
              const baseY = THREE.MathUtils.lerp(anim.current.start.y, anim.current.end.y, easeOut);
              const jumpHeight = 0.8;
              ref.current.position.y = baseY + Math.sin(t * Math.PI) * jumpHeight;
              const flip = t * Math.PI * 2;
              meshRef.current.rotation.x = -Math.PI / 2 + flip; 
              meshRef.current.rotation.y = 0;
              meshRef.current.rotation.z = 0;
              if (t >= 1.0) {
                 anim.current.active = false;
                 ref.current.position.copy(anim.current.end);
                 meshRef.current.rotation.x = -Math.PI / 2;
              }
           }
        } else {
           ref.current.position.copy(anim.current.end);
           meshRef.current.rotation.set(-Math.PI / 2, 0, 0);
           if (isActive && !isFrozen) {
              const time = state.clock.getElapsedTime();
              ref.current.position.y += Math.sin(time * 6) * 0.05 + 0.05;
           }
        }
        
        const material = meshRef.current.material as THREE.MeshPhysicalMaterial;
        if (material) {
           if (isActive && !isFrozen) {
              material.emissiveIntensity = 0.3 + Math.sin(state.clock.getElapsedTime() * 4) * 0.2;
              material.emissive = new THREE.Color(piece === 1 ? '#FFE66D' : '#FF6B6B');
           } else {
              material.emissiveIntensity = 0;
              material.emissive.setHex(0x000000);
           }
        }
    }

    let list = [...particleArrayRef.current];
    list = list.map(p => {
       p.life -= delta * 1.8;
       p.pos.x += p.vel.x * delta;
       p.pos.y += p.vel.y * delta;
       p.pos.z += p.vel.z * delta;
       p.vel.y -= delta * 0.5;
       return p;
    }).filter(p => p.life > 0);

    if (anim.current.active && anim.current.isSlideAnimation && ref.current) {
       const duration = 3.5;
       const now = performance.now();
       const elapsed = (now - anim.current.startTime) / 1000.0;
       const t = Math.min(elapsed / duration, 1.0);
       
       if (t < 0.5) {
          // Slide dust
          const count = Math.random() > 0.3 ? 2 : 1;
          for (let k = 0; k < count; k++) {
             particleIdRef.current++;
             const randX = (Math.random() - 0.5) * 0.3;
             const randY = -0.15;
             const randZ = (Math.random() - 0.5) * 0.3;
             const spawnPos = ref.current.position.clone().add(new THREE.Vector3(randX, randY, randZ));
             const velX = (Math.random() - 0.5) * 0.4;
             const velY = Math.random() * 0.5 + 0.2;
             const velZ = -Math.random() * 0.8 - 0.2;
             const pColor = Math.random() > 0.6 ? '#E5E5E5' : '#CCCCCC';
             const pSize = 0.08 + Math.random() * 0.08;
             
             list.push({
                id: particleIdRef.current,
                pos: spawnPos,
                vel: new THREE.Vector3(velX, velY, velZ),
                life: 1.0,
                size: pSize,
                color: pColor
             });
          }
       } else if (t >= 0.5 && t < 0.75) {
          // Impact clash spark explosions!
          const counts = 4;
          for (let k = 0; k < counts; k++) {
             particleIdRef.current++;
             const spawnPos = ref.current.position.clone().add(new THREE.Vector3(
                (Math.random() - 0.5) * 0.2,
                (Math.random() - 0.5) * 0.2,
                (Math.random() - 0.5) * 0.2
             ));
             const speed = 1.5 + Math.random() * 2.0;
             const theta = Math.random() * Math.PI * 2;
             const phi = Math.acos((Math.random() * 2) - 1);
             const velX = speed * Math.sin(phi) * Math.cos(theta);
             const velY = Math.abs(speed * Math.sin(phi) * Math.sin(theta)) + 0.5; // fly upwards!
             const velZ = speed * Math.cos(phi);
             
             const pColor = Math.random() > 0.5 ? '#FFE66D' : '#FF6B6B';
             const pSize = 0.04 + Math.random() * 0.05;
             list.push({
                id: particleIdRef.current,
                pos: spawnPos,
                vel: new THREE.Vector3(velX, velY, velZ),
                life: 0.8 + Math.random() * 0.4,
                size: pSize,
                color: pColor
             });
          }
       }
    }
    
    particleArrayRef.current = list;
    if (list.length > 0 || particles.length > 0) {
       setParticles(list.map(p => ({ ...p, pos: p.pos.clone() })));
    }
  });

  const _original_unused_useFrame_ = ((state: any, delta: number) => {
    if (ref.current && meshRef.current) {
       if (anim.current.active) {
          const now = performance.now();
          const elapsed = (now - anim.current.startTime) / 1000.0;
          const duration = 0.8; 
          let t = Math.min(elapsed / duration, 1.0);
          
          const easeOut = 1 - Math.pow(1 - t, 3);
          
          ref.current.position.x = THREE.MathUtils.lerp(anim.current.start.x, anim.current.end.x, easeOut);
          ref.current.position.z = THREE.MathUtils.lerp(anim.current.start.z, anim.current.end.z, easeOut);
          
          const baseY = THREE.MathUtils.lerp(anim.current.start.y, anim.current.end.y, easeOut);
          const jumpHeight = 0.8;
          ref.current.position.y = baseY + Math.sin(t * Math.PI) * jumpHeight;
          
          const flip = t * Math.PI * 2;
          meshRef.current.rotation.x = -Math.PI / 2 + flip; 
          
          if (t >= 1.0) {
             anim.current.active = false;
             ref.current.position.copy(anim.current.end);
             meshRef.current.rotation.x = -Math.PI / 2;
          }
       } else {
          ref.current.position.copy(anim.current.end);
          meshRef.current.rotation.x = -Math.PI / 2;
          
          if (isActive && !isFrozen) {
             const time = state.clock.getElapsedTime();
             ref.current.position.y += Math.sin(time * 6) * 0.05 + 0.05;
          }
       }
       
       const material = meshRef.current.material as THREE.MeshPhysicalMaterial;
       if (material) {
          if (isActive && !isFrozen) {
             material.emissiveIntensity = 0.3 + Math.sin(state.clock.getElapsedTime() * 4) * 0.2;
             material.emissive = new THREE.Color(piece === 1 ? '#FFE66D' : '#FF6B6B');
          } else {
             material.emissiveIntensity = 0;
             material.emissive.setHex(0x000000);
          }
       }
    }
  });

  return (
    <group ref={ref} position={[x, yPos + 0.01, z]}>
      <mesh ref={meshRef} rotation={[-Math.PI / 2, 0, 0]} scale={[1.5, 1.5, 1.5]} castShadow>
        <extrudeGeometry args={[piece === 1 ? squareHoleShape : triangleHoleShape, extrudeSettings]} />
        <meshPhysicalMaterial 
          color={piece === 1 ? '#FFE66D' : '#FF6B6B'} 
          roughness={0.2} 
          metalness={0.1} 
          clearcoat={1.0} 
          clearcoatRoughness={0.1} 
        />
      </mesh>
      {isFrozen && (
        <FreezeEffect />
      )}
      {particles.map(p => (
         <mesh key={p.id} position={[
           p.pos.x - (ref.current ? ref.current.position.x : 0),
           p.pos.y - (ref.current ? ref.current.position.y : 0),
           p.pos.z - (ref.current ? ref.current.position.z : 0)
         ]}>
           <boxGeometry args={[p.size, p.size, p.size]} />
           <meshBasicMaterial color={p.color} transparent opacity={p.life * 0.7} depthWrite={false} />
         </mesh>
      ))}
    </group>
  );
}

function FreezeEffect() {
  const ref = useRef<THREE.Mesh>(null);
  useFrame((state, delta) => {
    if (ref.current) {
       ref.current.scale.lerp(new THREE.Vector3(1, 1, 1), delta * 5);
       ref.current.rotation.y += delta * 0.5;
    }
  });
  return (
    <mesh ref={ref} position={[0, 0.15, 0]} scale={[0, 0, 0]}>
      <dodecahedronGeometry args={[0.3, 1]} />
      <meshPhysicalMaterial 
        color="#E0FFFF" 
        transparent 
        opacity={0.6} 
        roughness={0.1} 
        transmission={0.9} 
        thickness={0.5} 
        ior={1.3} 
      />
    </mesh>
  );
}

const getTriviaTexture = () => {
  if (!(window as any).triviaTex) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 768;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      // Background gradient
      const grad = ctx.createLinearGradient(0, 0, 512, 768);
      grad.addColorStop(0, '#FF8A8A');
      grad.addColorStop(1, '#FF6B6B');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 512, 768);

      // Diagonal stripes for texture
      ctx.lineWidth = 15;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
      for (let i = -512; i < 1500; i += 30) {
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(512, i - 512); // switch the angle
        ctx.stroke();
      }

      // Inner border
      ctx.lineWidth = 20;
      ctx.strokeStyle = '#2C3E50';
      ctx.strokeRect(30, 30, 512 - 60, 768 - 60);

      // Central pill for TRIVIA text
      ctx.save();
      ctx.translate(256, 384);
      ctx.rotate(Math.PI / 2);
      
      const drawPill = (x: number, y: number, w: number, h: number, r: number) => {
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

      drawPill(-240, -90, 480, 180, 90);
      
      // Shadow layer
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
      ctx.fill();

      // Main pill
      ctx.translate(-10, -10);
      drawPill(-240, -90, 480, 180, 90);
      
      // Fill pill
      ctx.fillStyle = '#2C3E50';
      ctx.fill();
      
      // Pill stroke
      ctx.lineWidth = 12;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();

      // Text
      ctx.font = '900 110px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if ('letterSpacing' in ctx) {
        (ctx as any).letterSpacing = '18px';
      }
      ctx.fillText('TRIVIA', 10, 8);
      ctx.restore();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    (window as any).triviaTex = tex;
  }
  return (window as any).triviaTex;
};

const getBonusTexture = () => {
  if (!(window as any).bonusTex) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 768;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      // Background gradient
      const grad = ctx.createLinearGradient(0, 0, 512, 768);
      grad.addColorStop(0, '#A8E6CF');
      grad.addColorStop(1, '#4ECDC4');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 512, 768);

      // Diagonal stripes for texture
      ctx.lineWidth = 15;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
      for (let i = -512; i < 1500; i += 30) {
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(512, i + 512);
        ctx.stroke();
      }

      // Inner border
      ctx.lineWidth = 20;
      ctx.strokeStyle = '#2C3E50';
      ctx.strokeRect(30, 30, 512 - 60, 768 - 60);

      // Inner dashed glow border line
      ctx.setLineDash([15, 10]);
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#FFE66D';
      ctx.strokeRect(50, 50, 512 - 100, 768 - 100);
      ctx.setLineDash([]);

      // Central pill for BONUS text
      ctx.save();
      ctx.translate(256, 384);
      ctx.rotate(Math.PI / 2);
      
      const drawPill = (x: number, y: number, w: number, h: number, r: number) => {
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

      drawPill(-240, -90, 480, 180, 90);
      
      // Shadow layer
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
      ctx.fill();

      // Main pill
      ctx.translate(-10, -10);
      drawPill(-240, -90, 480, 180, 90);
      
      // Fill pill
      ctx.fillStyle = '#2C3E50';
      ctx.fill();
      
      // Pill stroke
      ctx.lineWidth = 12;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();

      // Text
      ctx.font = '900 110px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#FFE66D';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if ('letterSpacing' in ctx) {
        (ctx as any).letterSpacing = '18px';
      }
      ctx.fillText('BONUS', 10, 8); // shift slightly for visual center
      ctx.restore();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    (window as any).bonusTex = tex;
  }
  return (window as any).bonusTex;
};

function DeckCard({ index, scattered, triviaTexture, bonusTexture, deckType }: { index: number, scattered: boolean, triviaTexture: THREE.Texture, bonusTexture: THREE.Texture, deckType: "trivia" | "bonus" }) {
  const ref = useRef<THREE.Mesh>(null);

  // Standard/stacked target position
  const standardPos = useMemo(() => new THREE.Vector3(0, index * 0.02, 0), [index]);
  const standardRot = useMemo(() => new THREE.Euler(-Math.PI / 2, 0, (index - 5) * 0.015 + 0.04 * (index % 3 - 1)), [index]);

  // Scattered target position: cards separate off, sliding and turning on the table
  const CARD_SCATTER_DATA = useMemo(() => [
    { pos: new THREE.Vector3(-0.7, 0.005, 0.1), rot: new THREE.Euler(-Math.PI / 2, 0, 0.9) },
    { pos: new THREE.Vector3(0.6, 0.005, 0.35), rot: new THREE.Euler(-Math.PI / 2, 0, -1.1) },
    { pos: new THREE.Vector3(-0.3, 0.005, 0.55), rot: new THREE.Euler(-Math.PI / 2, 0.08, 0.4) },
    { pos: new THREE.Vector3(0.9, 0.005, -0.45), rot: new THREE.Euler(-Math.PI / 2, -0.08, 1.7) },
    { pos: new THREE.Vector3(-0.8, 0.005, 0.45), rot: new THREE.Euler(-Math.PI / 2, 0, -0.6) },
    { pos: new THREE.Vector3(0.2, 0.005, -0.15), rot: new THREE.Euler(-Math.PI / 2, 0, 2.1) },
    { pos: new THREE.Vector3(-0.45, 0.005, -0.65), rot: new THREE.Euler(-Math.PI / 2, 0, -1.8) },
    { pos: new THREE.Vector3(0.45, 0.005, -0.55), rot: new THREE.Euler(-Math.PI / 2, 0.15, 0.6) },
    { pos: new THREE.Vector3(-0.15, 0.005, 0.25), rot: new THREE.Euler(-Math.PI / 2, -0.15, -0.7) },
    { pos: new THREE.Vector3(0.7, 0.005, 0.05), rot: new THREE.Euler(-Math.PI / 2, 0, 1.2) }
  ], []);

  useFrame((state, delta) => {
    if (!ref.current) return;
    const targetP = scattered ? CARD_SCATTER_DATA[index % 10].pos : standardPos;
    const targetR = scattered ? CARD_SCATTER_DATA[index % 10].rot : standardRot;

    ref.current.position.lerp(targetP, delta * 9);
    ref.current.quaternion.slerp(new THREE.Quaternion().setFromEuler(targetR), delta * 9);
  });

  return (
    <mesh ref={ref} position={standardPos} rotation={standardRot} castShadow receiveShadow>
      <boxGeometry args={[0.5, 0.7, 0.01]} />
      <meshStandardMaterial color="#FFFFFF" roughness={0.8} />
      {/* Card Back Graphic */}
      <mesh position={[0, 0, 0.006]}>
        <planeGeometry args={[0.4, 0.6]} />
        <meshStandardMaterial map={deckType === "trivia" ? triviaTexture : bonusTexture} roughness={0.6} />
      </mesh>
    </mesh>
  );
}

function CardsDeck({ position = [0, 0, 2.3], color = "#FF6B6B", rotation = [0, 0, 0], deckType = "trivia", scattered = false }: { position?: [number, number, number], color?: string, rotation?: [number, number, number], deckType?: "trivia" | "bonus", scattered?: boolean }) {
  const triviaTexture = useTexture(cardBackUrl);
  triviaTexture.colorSpace = THREE.SRGBColorSpace;
  const bonusTexture = useMemo(() => getBonusTexture(), []);

  return (
    <group position={position} rotation={rotation}>
      {/* 10 cards stacked slightly offset */}
      {Array.from({ length: 10 }).map((_, i) => (
        <DeckCard 
          key={i} 
          index={i} 
          scattered={scattered} 
          triviaTexture={triviaTexture} 
          bonusTexture={bonusTexture} 
          deckType={deckType} 
        />
      ))}
    </group>
  );
}

function MovingCard({ phase }: { phase: string }) {
  const ref = useRef<THREE.Group>(null);
  const childRef = useRef<THREE.Group>(null);
  const { camera } = useThree();
  const triviaTexture = useTexture(cardBackUrl);
  triviaTexture.colorSpace = THREE.SRGBColorSpace;
  
  const deckPos = useMemo(() => new THREE.Vector3(0, 0.2, 2.3), []);
  
  useFrame((state, delta) => {
    if (!ref.current || !childRef.current) return;
    
    if (phase === 'card_flying_in' || phase === 'answering' || phase === 'bot_answering') {
      // Move to front of camera
      const frontDist = 3.2;
      const camDir = new THREE.Vector3();
      camera.getWorldDirection(camDir);
      const targetPos = camera.position.clone().add(camDir.multiplyScalar(frontDist));
      targetPos.y += 0.5;
      ref.current.position.lerp(targetPos, delta * 8);
      
      // Face camera
      ref.current.quaternion.slerp(camera.quaternion, delta * 8);
      
      // Scale up to better match overlay
      ref.current.scale.lerp(new THREE.Vector3(3.5, 3.5, 1), delta * 8);
      
      // Flip effect - animate inner rotation
      childRef.current.rotation.y = THREE.MathUtils.lerp(childRef.current.rotation.y, 0, delta * 6);
      
      ref.current.visible = true;
    } else if (phase === 'card_flying_to_player') {
      // Fly to the bottom center (HUD area)
      const camDir = new THREE.Vector3();
      camera.getWorldDirection(camDir);
      const targetPos = camera.position.clone().add(camDir.multiplyScalar(1)).add(new THREE.Vector3(0, -1, 0));
      ref.current.position.lerp(targetPos, delta * 12);
      ref.current.rotation.x += delta * 10;
      ref.current.rotation.y += delta * 15;
      ref.current.scale.lerp(new THREE.Vector3(0.5, 0.5, 0.5), delta * 12);
    } else if (phase === 'card_flying_out') {
      // Fly out to the side
      const targetPos = new THREE.Vector3(10, 5, -5);
      ref.current.position.lerp(targetPos, delta * 6);
      ref.current.rotation.x += delta * 8;
      ref.current.rotation.y += delta * 6;
      ref.current.scale.lerp(new THREE.Vector3(1, 1, 1), delta * 6);
    } else {
      // Reset
      ref.current.position.copy(deckPos);
      ref.current.rotation.set(-Math.PI / 2, 0, 0); // Start facing down mechanically
      ref.current.scale.set(1, 1, 1);
      childRef.current.rotation.y = Math.PI; // Flipped initial state
      ref.current.visible = false;
    }
  });

  return (
    <group ref={ref} visible={false}>
      <group ref={childRef}>
        <mesh castShadow>
          <boxGeometry args={[0.5, 0.7, 0.02]} />
          <meshStandardMaterial color="#FFFFFF" roughness={0.8} />
          {/* Card Back Graphic (when flipped) */}
          <mesh position={[0, 0, -0.011]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[0.4, 0.6]} />
            <meshStandardMaterial map={triviaTexture} roughness={0.6} />
          </mesh>
          {/* Card Front Inner Border */}
          <mesh position={[0, 0, 0.011]}>
            <planeGeometry args={[0.4, 0.6]} />
            <meshStandardMaterial color="#F8F9FA" />
          </mesh>
        </mesh>
      </group>
    </group>
  );
}

function Mote({ radius, speed, yOffset, color, size = 0.05 }: { radius: number, speed: number, yOffset: number, color: string, size?: number }) {
  const ref = useRef<THREE.Group>(null);
  const trailRef = useRef<any>(null);
  const matRef1 = useRef<THREE.MeshBasicMaterial>(null);
  const matRef2 = useRef<THREE.MeshBasicMaterial>(null);
  const lightRef = useRef<THREE.PointLight>(null);
  const mountTimeRef = useRef<number | null>(null);
  
  useFrame((state) => {
    if (mountTimeRef.current === null) {
      mountTimeRef.current = state.clock.getElapsedTime();
    }
    const t = state.clock.getElapsedTime() - mountTimeRef.current;

    if (ref.current) {
      ref.current.position.x = Math.cos(t * speed) * radius;
      ref.current.position.z = Math.sin(t * speed) * radius;
      ref.current.position.y = yOffset + Math.sin(t * speed * 2) * 0.5;

      const fade = Math.min(t / 2.0, 1.0);
      
      if (trailRef.current && trailRef.current.material) {
        // @ts-ignore - MeshLineMaterial is used under the hood
        trailRef.current.material.transparent = true;
        // @ts-ignore
        trailRef.current.material.opacity = fade * 0.8; // Fades in the trail
      }

      if (matRef1.current) {
        matRef1.current.opacity = fade;
        matRef1.current.transparent = true;
      }
      if (matRef2.current) {
        matRef2.current.opacity = fade * 0.3;
        matRef2.current.transparent = true;
      }
      if (lightRef.current) {
        lightRef.current.intensity = fade * 0.15;
      }
    }
  });

  const initPos = useMemo<[number, number, number]>(() => [
    Math.cos(0) * radius,
    yOffset + Math.sin(0) * 0.5,
    Math.sin(0) * radius,
  ], [radius, yOffset]);

  return (
    <group ref={ref} position={initPos}>
      <pointLight ref={lightRef} distance={10} intensity={0} color={color} decay={2.5} />
      <Trail
        ref={trailRef}
        target={ref}
        width={size * 5}
        color={new THREE.Color(color)}
        length={20}
        attenuation={(t) => t * t}
      >
        <mesh>
          <sphereGeometry args={[size, 16, 16]} />
          <meshBasicMaterial ref={matRef1} color={color} transparent opacity={0} toneMapped={false} />
          {/* Outer transparent glow */}
          <mesh>
            <sphereGeometry args={[size * 1.8, 16, 16]} />
            <meshBasicMaterial ref={matRef2} color={color} transparent opacity={0} toneMapped={false} />
          </mesh>
        </mesh>
      </Trail>
    </group>
  );
}

function OrbitingMotes() {
  return (
    <group position={[0, 0, 0]}>
      <Mote radius={4.5} speed={0.8} yOffset={1.5} color="#4ECDC4" size={0.06} />
      <Mote radius={5.2} speed={-0.6} yOffset={0.8} color="#FFE66D" size={0.08} />
      <Mote radius={6.0} speed={0.5} yOffset={2.0} color="#FF6B6B" size={0.05} />
      <Mote radius={4.8} speed={-0.9} yOffset={2.5} color="#A8E6CF" size={0.04} />
      <Mote radius={5.5} speed={0.7} yOffset={0.3} color="#FFD3B6" size={0.07} />
    </group>
  );
}

function FireworkMote({ x, z, delay, color, targetY, size = 0.05 }: { x: number, z: number, delay: number, color: string, targetY: number, size?: number }) {
  const ref = useRef<THREE.Group>(null);
  const particlesRef = useRef<THREE.InstancedMesh>(null);
  const timeRef = useRef(0);
  const [isFlying, setIsFlying] = useState(false);
  const isFlyingRef = useRef(false);
  
  const particleVels = useMemo(() => {
    const vels = [];
    for(let i = 0; i < 40; i++) {
       const theta = Math.random() * Math.PI * 2;
       const phi = Math.acos(2 * Math.random() - 1);
       const speed = 2 + Math.random() * 4;
       vels.push(new THREE.Vector3(
          Math.sin(phi) * Math.cos(theta) * speed,
          Math.sin(phi) * Math.sin(theta) * speed,
          Math.cos(phi) * speed
       ));
    }
    return vels;
  }, []);

  useFrame((state, delta) => {
    timeRef.current += delta;
    const t = timeRef.current;
    const cycleLen = 4;
    const gt = t % cycleLen;

    if (gt >= delay && gt < delay + 1.5) {
      if (!isFlyingRef.current) {
        isFlyingRef.current = true;
        setIsFlying(true);
      }
    } else {
      if (isFlyingRef.current) {
        isFlyingRef.current = false;
        setIsFlying(false);
      }
    }

    if (gt < delay) {
      if (ref.current) {
        ref.current.visible = false;
        ref.current.position.set(x, 0, z);
      }
      if (particlesRef.current) particlesRef.current.visible = false;
    } else if (gt < delay + 1.5) {
      if (ref.current) {
        ref.current.visible = true;
        const progress = (gt - delay) / 1.5;
        // Ease out quad for rocket rising
        const easeProgress = progress * (2 - progress);
        ref.current.position.set(x, easeProgress * targetY, z);
      }
      if (particlesRef.current) particlesRef.current.visible = false;
    } else {
      if (ref.current) ref.current.visible = false;
      if (particlesRef.current) {
        particlesRef.current.visible = true;
        const explodedTime = gt - (delay + 1.5);
        if (explodedTime < 1.5) {
           const dummy = new THREE.Object3D();
           const animProgress = explodedTime / 1.5;
           for(let i = 0; i < 40; i++) {
              const vel = particleVels[i];
              // Add slight gravity pull
              const pX = x + vel.x * explodedTime;
              const pY = targetY + vel.y * explodedTime - 3.5 * explodedTime * explodedTime;
              const pZ = z + vel.z * explodedTime;
              dummy.position.set(pX, pY, pZ);
              const pScale = Math.max(0, 1 - animProgress);
              dummy.scale.set(pScale, pScale, pScale);
              dummy.updateMatrix();
              particlesRef.current.setMatrixAt(i, dummy.matrix);
           }
           particlesRef.current.instanceMatrix.needsUpdate = true;
           const mat = particlesRef.current.material as THREE.MeshBasicMaterial;
           mat.opacity = Math.max(0, 1 - Math.pow(animProgress, 2));
           mat.transparent = true;
        } else {
           particlesRef.current.visible = false;
        }
      }
    }
  });

  return (
    <group>
      <group ref={ref}>
        <pointLight distance={10} intensity={0.5} color={color} decay={2.5} />
        {isFlying && (
          <Trail
            target={ref}
            width={size * 5}
            color={new THREE.Color(color)}
            length={20}
            attenuation={(t) => t * t}
          >
            <mesh>
              <sphereGeometry args={[size, 16, 16]} />
              <meshBasicMaterial color={color} toneMapped={false} />
              <mesh>
                <sphereGeometry args={[size * 1.8, 16, 16]} />
                <meshBasicMaterial color={color} transparent opacity={0.3} toneMapped={false} />
              </mesh>
            </mesh>
          </Trail>
        )}
        {!isFlying && (
          <mesh>
            <sphereGeometry args={[size, 16, 16]} />
            <meshBasicMaterial color={color} toneMapped={false} />
            <mesh>
              <sphereGeometry args={[size * 1.8, 16, 16]} />
              <meshBasicMaterial color={color} transparent opacity={0.3} toneMapped={false} />
            </mesh>
          </mesh>
        )}
      </group>
      <instancedMesh ref={particlesRef} args={[undefined, undefined, 40]}>
        <sphereGeometry args={[0.04, 8, 8]} />
        <meshBasicMaterial color={color} transparent opacity={1} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

function FireworkMotes() {
  const motes = [
    { x: -1.6, delay: 0.0, color: "#4ECDC4", targetY: 4.0 },
    { x: -0.8, delay: 0.5, color: "#FFE66D", targetY: 3.5 },
    { x: 0.0, delay: 0.2, color: "#FF6B6B", targetY: 5.0 },
    { x: 0.8, delay: 0.7, color: "#A8E6CF", targetY: 3.0 },
    { x: 1.6, delay: 0.3, color: "#FFD3B6", targetY: 4.5 },
  ];
  return (
    <group>
      {motes.map((m, i) => <FireworkMote key={i} x={m.x} z={-2.0} delay={m.delay} color={m.color} targetY={m.targetY} />)}
    </group>
  );
}

