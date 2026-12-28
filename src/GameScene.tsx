import React, { useState, useMemo, useRef, useEffect, Suspense } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, ContactShadows, useTexture, RoundedBox, Trail } from '@react-three/drei';
import * as THREE from 'three';
import { MoveRight, RotateCcw, Home } from 'lucide-react';
import confetti from 'canvas-confetti';
import { motion, AnimatePresence } from 'motion/react';

import diffUrl from './wood_table_001_1k.blend/textures/wood_table_001_diff_1k.jpg';
import dispUrl from './wood_table_001_1k.blend/textures/wood_table_001_disp_1k.png';
import roughUrl from './wood_table_001_1k.blend/textures/wood_table_001_rough_1k.jpg';
import cardBackUrl from './Lvl_up_card_back.png';
import { soundEngine } from './lib/soundEngine';
import {
  hideNativeSplashScreen,
  triggerHapticImpact,
  triggerHapticNotification,
} from './native/mobileBridge';
import { pickTurnQuestion } from './game/localGameEngine';
import type { Question } from './questions';

export type ScenePhase =
  | 'idle'
  | 'hiding_ui'
  | 'card_flying_in'
  | 'answering'
  | 'bot_answering'
  | 'card_flying_out'
  | 'piece_moving'
  | 'card_flying_to_player';

export interface SceneProps {
  board: number[];
  myPlayerIndex: number;
  myPlayerUid?: string;
  isMyTurn: boolean;
  isBotTurn: boolean;
  isPassAndPlay?: boolean;
  activeTurnPlayerIndex?: number;
  activeTurnPlayerName?: string;
  playerNames?: [string, string];
  onTurnEnd: (correct: boolean, isBot?: boolean) => void;
  onBonusEarned?: () => void;
  status: string;
  turnCount?: number;
  gameId?: string;
  winner?: string;
  winnerName?: string;
  slopes?: [boolean, boolean];
  isFrozen?: [boolean, boolean];
  extraSteps?: [number, number];
  bonuses?: string[];
  onApplyBonus?: (bonus: string, index: number) => void;
  questions?: Question[];
  canRestart?: boolean;
  onRestart?: () => void;
  onLeave?: () => void;
  onPhaseChange?: (phase: ScenePhase) => void;
}

const squareHoleShape = new THREE.Shape();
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
triangleHoleShape.lineTo(r * Math.cos(Math.PI / 6), -r * Math.sin(Math.PI / 6));
triangleHoleShape.lineTo(-r * Math.cos(Math.PI / 6), -r * Math.sin(Math.PI / 6));
triangleHoleShape.lineTo(0, r);

const tHole = new THREE.Path();
const rIn = 0.06;
tHole.moveTo(0, rIn);
tHole.lineTo(rIn * Math.cos(Math.PI / 6), -rIn * Math.sin(Math.PI / 6));
tHole.lineTo(-rIn * Math.cos(Math.PI / 6), -rIn * Math.sin(Math.PI / 6));
tHole.lineTo(0, rIn);
triangleHoleShape.holes.push(tHole);

const extrudeSettings = {
  depth: 0.06,
  bevelEnabled: true,
  bevelSegments: 2,
  steps: 1,
  bevelSize: 0.01,
  bevelThickness: 0.01,
};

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
  const { camera, size } = useThree();
  const [done, setDone] = useState(false);
  const time = useRef(0);

  // Pull back smoothly on narrow portrait screens so the full 3D table & decks stay framed
  const aspect = size.width / Math.max(1, size.height);
  const distanceScale = aspect < 0.72 ? 1.32 : aspect < 1.0 ? 1.16 : 1.0;

  const targetPos = useMemo(
    () => new THREE.Vector3(5.77 * distanceScale, 3.35 * distanceScale, 14.43 * distanceScale),
    [distanceScale],
  );
  const startPos = useMemo(() => new THREE.Vector3(-14.7, 12.2, 5.88), []);

  const startSpherical = useMemo(() => new THREE.Spherical().setFromVector3(startPos), [startPos]);
  const targetSpherical = useMemo(
    () => new THREE.Spherical().setFromVector3(targetPos),
    [targetPos],
  );
  const currentSpherical = useMemo(() => new THREE.Spherical(), []);

  useEffect(() => {
    camera.position.copy(startPos);
    camera.lookAt(0, 0, 0);
  }, [camera, startPos]);

  useFrame((_, delta) => {
    if (done) return;

    time.current += delta;
    const duration = 2.0;
    const t = Math.min(time.current / duration, 1.0);
    const ease = 1 - Math.pow(1 - t, 3);

    currentSpherical.radius = THREE.MathUtils.lerp(
      startSpherical.radius,
      targetSpherical.radius,
      ease,
    );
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

export function GameScene({
  board,
  myPlayerIndex,
  myPlayerUid,
  isMyTurn,
  isBotTurn,
  isPassAndPlay = false,
  activeTurnPlayerIndex,
  activeTurnPlayerName,
  playerNames,
  onTurnEnd,
  status,
  turnCount = 0,
  gameId = '',
  winner,
  winnerName,
  onBonusEarned,
  slopes = [false, false],
  extraSteps = [0, 0],
  isFrozen = [false, false],
  bonuses = [],
  onApplyBonus,
  questions = [],
  canRestart = false,
  onRestart,
  onLeave,
  onPhaseChange,
}: SceneProps) {
  const [phase, setPhase] = useState<ScenePhase>('idle');
  const [question, setQuestion] = useState<Question | null>(null);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [introDone, setIntroDone] = useState(false);
  const [hasStartedFirstTurn, setHasStartedFirstTurn] = useState(false);
  const [isTriviaDeckScattered, setIsTriviaDeckScattered] = useState(false);
  const [bonusAttemptedTurnKey, setBonusAttemptedTurnKey] = useState<string | null>(null);
  const [bonusStatusText, setBonusStatusText] = useState<string | null>(null);

  const timeoutRefs = useRef<number[]>([]);
  const onTurnEndRef = useRef(onTurnEnd);
  const turnKey = `${gameId}:${turnCount}`;
  const hasAttemptedBonusThisTurn = !isMyTurn && !isPassAndPlay && bonusAttemptedTurnKey === turnKey;

  const scheduleTimeout = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timeoutRefs.current = timeoutRefs.current.filter((t) => t !== id);
      fn();
    }, ms);
    timeoutRefs.current.push(id);
    return id;
  };

  const clearAllTimeouts = () => {
    for (const id of timeoutRefs.current) {
      window.clearTimeout(id);
    }
    timeoutRefs.current = [];
  };

  useEffect(() => {
    onTurnEndRef.current = onTurnEnd;
  }, [onTurnEnd]);

  useEffect(() => {
    onPhaseChange?.(phase);
  }, [phase, onPhaseChange]);

  useEffect(() => {
    void hideNativeSplashScreen();
    return () => {
      clearAllTimeouts();
    };
  }, []);

  const activePlayerIndex =
    status === 'playing'
      ? typeof activeTurnPlayerIndex === 'number'
        ? activeTurnPlayerIndex
        : isMyTurn
          ? myPlayerIndex
          : myPlayerIndex === 0
            ? 1
            : 0
      : -1;

  useEffect(() => {
    if (status === 'playing' && isMyTurn && phase === 'idle' && !isBotTurn) {
      soundEngine.play('turn_start');
    }
  }, [isMyTurn, status, phase, isBotTurn]);

  useEffect(() => {
    if (status === 'finished' && winner) {
      let confettiCanvas: HTMLCanvasElement | null = null;
      let confettiRunner: ReturnType<typeof confetti.create> | null = null;
      let cleanupTimer: number | null = null;

      const startTimer = window.setTimeout(() => {
        soundEngine.play('victory');
        triggerHapticNotification('success');

        confettiCanvas = document.createElement('canvas');
        confettiCanvas.style.position = 'fixed';
        confettiCanvas.style.inset = '0px';
        confettiCanvas.style.width = '100vw';
        confettiCanvas.style.height = '100vh';
        confettiCanvas.style.pointerEvents = 'none';
        confettiCanvas.style.zIndex = '9999';
        document.body.appendChild(confettiCanvas);

        confettiRunner = confetti.create(confettiCanvas, { resize: true });
        confettiRunner({
          particleCount: 130,
          spread: 160,
          origin: { y: 0.6 },
          colors: ['#FFE66D', '#FF6B6B', '#4ECDC4'],
        });

        cleanupTimer = window.setTimeout(() => {
          try {
            confettiRunner?.reset();
            if (confettiCanvas && confettiCanvas.parentNode) {
              confettiCanvas.parentNode.removeChild(confettiCanvas);
            }
          } catch {
            // ignore cleanup errors
          }
        }, 4500);
      }, 900);

      return () => {
        window.clearTimeout(startTimer);
        if (cleanupTimer !== null) window.clearTimeout(cleanupTimer);
        try {
          confettiRunner?.reset();
          if (confettiCanvas && confettiCanvas.parentNode) {
            confettiCanvas.parentNode.removeChild(confettiCanvas);
          }
        } catch {
          // ignore
        }
      };
    }
  }, [status, winner]);

  useEffect(() => {
    if (status === 'playing' || status === 'finished') {
      clearAllTimeouts();
      setPhase('idle');
      setSelectedOption(null);
      setIsTriviaDeckScattered(false);
      setBonusStatusText(null);
    }
  }, [turnCount, status, gameId]);

  const runBotTurnResolution = (q: Question) => {
    clearAllTimeouts();
    setPhase('bot_answering');
    setSelectedOption(null);

    scheduleTimeout(() => {
      const botCorrect = Math.random() > 0.4;
      const botChoiceIdx = botCorrect
        ? q.a
        : (q.a + 1 + Math.floor(Math.random() * Math.max(1, q.options.length - 1))) %
          q.options.length;
      setSelectedOption(botChoiceIdx);
      if (botCorrect) {
        soundEngine.play('correct');
        triggerHapticImpact('light');
      } else {
        soundEngine.play('wrong');
      }

      scheduleTimeout(() => {
        setPhase('card_flying_out');
        soundEngine.play('flip');
        scheduleTimeout(() => {
          setSelectedOption(null);
          setBonusStatusText(null);
          if (botCorrect) {
            setPhase('piece_moving');
            soundEngine.play('move');
            scheduleTimeout(() => {
              onTurnEndRef.current(true, true);
              setPhase('idle');
            }, 950);
          } else {
            onTurnEndRef.current(false, true);
            setPhase('idle');
          }
        }, 750);
      }, 1100);
    }, 650);
  };

  const handleSkipBonusForBot = () => {
    if (phase !== 'answering' || !isBotTurn || !question || selectedOption !== null) return;
    setBonusAttemptedTurnKey(turnKey);
    setBonusStatusText('Bot is answering…');
    runBotTurnResolution(question);
  };

  const handleStartTurn = () => {
    if (phase !== 'idle') return;
    if (hasAttemptedBonusThisTurn && !isBotTurn) return;
    soundEngine.unlock();
    triggerHapticImpact('medium');
    clearAllTimeouts();
    setBonusStatusText(null);
    setPhase('hiding_ui');

    scheduleTimeout(() => {
      setHasStartedFirstTurn(true);
      const q = pickTurnQuestion(questions, gameId, turnCount);
      if (!q) {
        setPhase('idle');
        return;
      }
      setQuestion(q);
      setPhase('card_flying_in');
      setSelectedOption(null);
      soundEngine.play('flip');

      scheduleTimeout(() => {
        setPhase('answering');

        if (isBotTurn) {
          // Give the human player 10 seconds to read & answer for a bonus card; if they answer
          // sooner, handleAnswer cancels this fallback timer and hands off cleanly to the Bot.
          scheduleTimeout(() => {
            setBonusAttemptedTurnKey(turnKey);
            setBonusStatusText('Time up for bonus — Bot is answering…');
            runBotTurnResolution(q);
          }, 10000);
        }
      }, 900);
    }, 260);
  };

  const handleAnswer = (choiceIndex: number) => {
    if (phase !== 'answering' || !question || selectedOption !== null) return;
    soundEngine.unlock();
    clearAllTimeouts();

    setSelectedOption(choiceIndex);
    const isCorrect = choiceIndex === question.a;

    if (isCorrect) {
      soundEngine.play('correct');
      triggerHapticNotification('success');
    } else {
      soundEngine.play('wrong');
      triggerHapticNotification('error');
    }

    scheduleTimeout(() => {
      if (isBotTurn) {
        setBonusAttemptedTurnKey(turnKey);
        if (isCorrect && onBonusEarned) {
          onBonusEarned();
          setBonusStatusText('Bonus card earned! Bot is answering…');
        } else {
          setBonusStatusText('Bot is answering…');
        }
        runBotTurnResolution(question);
        return;
      }

      setSelectedOption(null);
      if (!isMyTurn && !isPassAndPlay) {
        setBonusAttemptedTurnKey(turnKey);
        if (isCorrect && onBonusEarned) {
          onBonusEarned();
          setPhase('card_flying_to_player');
          soundEngine.play('flip');
          scheduleTimeout(() => {
            setPhase('idle');
          }, 800);
        } else {
          setPhase('card_flying_out');
          scheduleTimeout(() => {
            setPhase('idle');
          }, 800);
        }
        return;
      }

      setPhase('card_flying_out');
      soundEngine.play('flip');
      scheduleTimeout(() => {
        if (isCorrect) {
          setPhase('piece_moving');
          soundEngine.play('move');
          triggerHapticImpact('medium');
          scheduleTimeout(() => {
            onTurnEndRef.current(true, false);
            setPhase('idle');
          }, 950);
        } else {
          onTurnEndRef.current(false, false);
          setPhase('idle');
        }
      }, 750);
    }, 800);
  };

  const turnStatusLabel = useMemo(() => {
    if (status === 'waiting') return 'Waiting for Player 2…';
    if (status === 'finished') {
      if (isPassAndPlay && winnerName) return `${winnerName} Wins!`;
      return winner === myPlayerUid ? 'Victory!' : 'Game Over';
    }
    if (isPassAndPlay) {
      return `${activeTurnPlayerName || (activePlayerIndex === 0 ? 'Player 1' : 'Player 2')}'s Turn`;
    }
    return isMyTurn ? 'Your Turn' : isBotTurn ? 'Bot’s Turn' : "Opponent's Turn";
  }, [status, isPassAndPlay, winnerName, winner, myPlayerUid, activeTurnPlayerName, activePlayerIndex, isMyTurn, isBotTurn]);

  const didIWin = winner === myPlayerUid;

  return (
    <div id="game-scene-viewport" className="absolute inset-0 font-body select-none">
      <Canvas
        dpr={[1, 2]}
        camera={{ position: [5.77, 3.16, 14.43], fov: 45 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
      >
        <Suspense fallback={null}>
          <IntroCameraAnimation setIsIntroDone={setIntroDone} />
          <color attach="background" args={['#1A252F']} />
          <hemisphereLight args={['#FFF9F2', '#1A252F', 1.4]} />
          <ambientLight intensity={0.95} />
          <directionalLight position={[10, 12, 6]} intensity={1.8} castShadow />
          <directionalLight position={[-8, 6, -6]} intensity={0.85} color="#B4F0EC" />
          <directionalLight position={[0, 8, -10]} intensity={0.7} color="#FFE66D" />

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
            {!hasStartedFirstTurn && turnCount === 0 && status !== 'finished' && <OrbitingMotes />}
            <Board
              board={board}
              slopes={slopes}
              isFrozen={isFrozen}
              extraSteps={extraSteps}
              activePlayerIndex={activePlayerIndex}
              onCollision={() => setIsTriviaDeckScattered(true)}
            />
            <CardsDeck
              position={[0, 0, 2.3]}
              rotation={[0, 0, 0]}
              deckType="trivia"
              scattered={isTriviaDeckScattered}
            />
            <CardsDeck
              position={[1.5, 0, 2.3]}
              rotation={[0, -Math.PI / 8, 0]}
              deckType="bonus"
            />
            <MovingCard phase={phase} />
          </group>

          <ContactShadows position={[0, -0.49, 0]} opacity={0.4} scale={10} blur={2} far={4} />
          <OrbitControls
            makeDefault
            minPolarAngle={Math.PI / 6}
            maxPolarAngle={Math.PI / 2 - 0.1}
            minDistance={3}
            maxDistance={28}
            enabled={introDone}
          />
        </Suspense>
      </Canvas>

      {/* Top Safe-Area Turn Banner + Compact Mobile Portrait Score Strip */}
      <div className="safe-area-hud-top absolute left-0 right-0 pointer-events-none flex flex-col items-center gap-1.5 px-14 sm:px-24 z-10">
        <div className="bg-[#2C3E50]/92 backdrop-blur px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-full border-2 border-[#FF6B6B] shadow-[0_4px_0_#111827] max-w-full">
          <p
            id="hud-turn-banner"
            className="text-white font-black uppercase tracking-widest text-[11px] sm:text-xs truncate"
          >
            {turnStatusLabel}
          </p>
        </div>

        {playerNames && (
          <div
            id="hud-score-mobile"
            className="flex sm:hidden items-center gap-2 bg-[#1A252F]/85 backdrop-blur border border-white/15 rounded-full px-3 py-1 text-[10px] font-black text-white shadow max-w-full"
          >
            <span className="inline-flex items-center gap-1 min-w-0">
              <span className="w-2 h-2 rounded-xs bg-[#FFE66D] shrink-0" />
              <span className="max-w-[5rem] truncate">{playerNames[0]}</span>
              <span className="text-[#FFE66D]">
                {(board[0] ?? 0) < 0 ? 'Base' : `L${board[0] ?? 0}`}
              </span>
            </span>
            <span className="opacity-35">·</span>
            <span className="inline-flex items-center gap-1 min-w-0">
              <span className="w-2 h-2 rounded-xs bg-[#FF6B6B] shrink-0" />
              <span className="max-w-[5rem] truncate">{playerNames[1]}</span>
              <span className="text-[#FF6B6B]">
                {(board[1] ?? 0) < 0 ? 'Base' : `L${board[1] ?? 0}`}
              </span>
            </span>
          </div>
        )}
      </div>

      {/* Compact Score Pill (Top-Left on Tablet / Landscape, Safe-Area Aware) */}
      {playerNames && (
        <div
          id="hud-score-desktop"
          className="absolute z-10 pointer-events-none hidden sm:flex items-center gap-2 bg-[#1A252F]/85 backdrop-blur border-2 border-white/15 rounded-2xl px-3 py-1.5 text-[11px] font-black text-white shadow-lg"
          style={{
            top: 'max(0.75rem, calc(var(--sat) + 0.5rem))',
            left: 'max(0.75rem, calc(var(--sal) + 0.5rem))',
          }}
        >
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#FFE66D] inline-block" />
            <span className="max-w-[7rem] truncate">{playerNames[0]}</span>
            <span className="text-[#FFE66D]">
              {(board[0] ?? 0) < 0 ? 'Base' : `L${board[0] ?? 0}`}
            </span>
          </span>
          <span className="opacity-35">·</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#FF6B6B] inline-block" />
            <span className="max-w-[7rem] truncate">{playerNames[1]}</span>
            <span className="text-[#FF6B6B]">
              {(board[1] ?? 0) < 0 ? 'Base' : `L${board[1] ?? 0}`}
            </span>
          </span>
        </div>
      )}

      {/* Draw Card CTA */}
      <AnimatePresence>
        {status === 'playing' && phase === 'idle' && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: '-140%', x: '-50%' }}
            animate={{
              opacity: 1,
              scale: 1,
              y: '-50%',
              x: '-50%',
              transition: { type: 'spring', bounce: 0.2, duration: 0.3 },
            }}
            exit={{ opacity: 0, scale: 0.9, y: '-140%', x: '-50%', transition: { duration: 0.2 } }}
            className="absolute top-[28%] sm:top-1/3 left-1/2 transform pointer-events-auto z-10 max-w-[calc(100vw-2rem)]"
          >
            {hasAttemptedBonusThisTurn && !isBotTurn ? (
              <div className="bg-[#2C3E50]/90 text-white border-2 border-white/25 font-black py-2.5 px-5 rounded-full text-xs sm:text-sm tracking-wider shadow-lg whitespace-nowrap">
                Bonus Used · Waiting for Opponent…
              </div>
            ) : (
              <button
                id="btn-start-turn"
                type="button"
                onClick={handleStartTurn}
                className="bg-[#FFE66D] hover:bg-[#FFD166] text-[#2C3E50] border-3 sm:border-4 border-[#2C3E50] font-black py-2.5 sm:py-3.5 px-5 sm:px-7 rounded-full transition-all shadow-[3px_3px_0_#2C3E50] sm:shadow-[4px_4px_0_#2C3E50] active:shadow-none active:translate-y-1 active:translate-x-1 text-xs sm:text-base tracking-wider flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <span>
                  {isPassAndPlay
                    ? `DRAW CARD (${activePlayerIndex === 0 ? 'P1' : 'P2'})`
                    : isMyTurn
                      ? "I'M READY, LET'S GO!"
                      : 'READY (BONUS CHANCE)'}
                </span>
                <MoveRight className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bonuses Dock (Safe-Area Bottom) */}
      <AnimatePresence>
        {status === 'playing' && phase === 'idle' && bonuses && bonuses.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 120, x: '-50%' }}
            animate={{
              opacity: 1,
              y: 0,
              x: '-50%',
              transition: { type: 'spring', bounce: 0.2, duration: 0.3 },
            }}
            exit={{ opacity: 0, y: 120, x: '-50%', transition: { duration: 0.2 } }}
            className="safe-area-hud-bottom absolute left-1/2 transform z-10 pointer-events-auto"
          >
            <div className="flex flex-wrap justify-center gap-2 max-w-[calc(100vw-1.5rem)]">
              {bonuses.map((b: string, i: number) => {
                let badge = { label: b, bg: 'bg-[#FFE66D]', border: 'border-[#2C3E50]', icon: '⭐' };
                if (b === 'slope_opponent') {
                  badge = { label: 'Slide', bg: 'bg-[#FF6B6B]', border: 'border-[#2C3E50]', icon: '⛷️' };
                } else if (b === 'stay_fixed') {
                  badge = { label: 'Freeze', bg: 'bg-[#4ECDC4]', border: 'border-[#1A535C]', icon: '❄️' };
                } else if (b === 'add_steps') {
                  badge = { label: '+2 Levels', bg: 'bg-[#9D4EDD]', border: 'border-[#3C096C]', icon: '🏔️' };
                }

                const canUseBonus = isMyTurn || isPassAndPlay;
                return (
                  <button
                    key={`${b}-${i}`}
                    type="button"
                    disabled={!canUseBonus}
                    onClick={() => {
                      triggerHapticImpact('heavy');
                      onApplyBonus?.(b, i);
                    }}
                    className={`flex items-center gap-1.5 text-xs sm:text-sm font-black px-3 py-2 sm:px-3.5 sm:py-2.5 rounded-xl border-2 whitespace-nowrap shadow-[2px_2px_0_#2C3E50] transition-all uppercase tracking-wider ${
                      canUseBonus
                        ? `${badge.bg} ${badge.border} hover:-translate-y-0.5 text-white`
                        : 'bg-slate-100 border-slate-300 text-slate-400 opacity-65 shadow-none'
                    }`}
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

      {/* Trivia Answer Overlay (Safe-Area + Landscape-Responsive) */}
      {(phase === 'answering' || phase === 'bot_answering') && question && (
        <div
          id="trivia-card-modal"
          className="safe-area-modal fixed inset-0 z-30 flex items-center justify-center pointer-events-auto bg-black/35 backdrop-blur-sm"
        >
          <div className="safe-area-dialog bg-white max-w-none sm:max-w-[520px] rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-8 border-4 sm:border-6 border-[#2C3E50] shadow-[6px_6px_0_#2C3E50] flex flex-col justify-between gap-3 sm:gap-4 overflow-y-auto">
            <div className="flex justify-between items-center gap-2 text-[10px] sm:text-xs font-black uppercase text-slate-400 tracking-widest border-b-2 border-slate-100 pb-2 shrink-0">
              <span>{isMyTurn || isPassAndPlay ? 'Trivia Challenge' : 'Bonus Card Challenge'}</span>
              {phase === 'bot_answering' ? (
                <span id="trivia-bot-status" className="text-[#FF6B6B] animate-pulse">
                  {bonusStatusText || 'Bot is answering…'}
                </span>
              ) : isBotTurn ? (
                <button
                  id="btn-skip-bonus"
                  type="button"
                  onClick={handleSkipBonusForBot}
                  className="text-[#2C3E50] bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded-lg border border-slate-300 text-[10px] font-black uppercase tracking-wider"
                >
                  Skip Bonus
                </button>
              ) : null}
            </div>

            <h2
              id="trivia-question-text"
              className="font-display text-base sm:text-xl md:text-2xl font-bold text-[#2C3E50] text-center leading-snug py-1 sm:py-3"
            >
              {question.q}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3 shrink-0">
              {question.options.map((opt: string, i: number) => {
                const isChosen = selectedOption === i;
                const isCorrectChoice = isChosen && i === question.a;
                const isWrongChoice = isChosen && i !== question.a;
                return (
                  <button
                    key={i}
                    data-option-index={i}
                    type="button"
                    onClick={() => handleAnswer(i)}
                    disabled={phase === 'bot_answering' || selectedOption !== null}
                    className={`border-2 sm:border-3 font-bold py-2.5 sm:py-3.5 px-3 sm:px-4 rounded-xl sm:rounded-2xl transition-all shadow-[2px_2px_0_#2C3E50] text-xs sm:text-sm md:text-base leading-snug ${
                      isCorrectChoice
                        ? 'bg-emerald-500 border-emerald-700 text-white shadow-none translate-y-0.5'
                        : isWrongChoice
                          ? 'bg-red-500 border-red-700 text-white shadow-none translate-y-0.5'
                          : selectedOption !== null
                            ? 'bg-slate-100 border-slate-300 text-slate-400 shadow-none'
                            : 'bg-[#4ECDC4] hover:bg-[#3BA9A2] text-white border-[#2C3E50] active:shadow-none active:translate-y-0.5'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Victory / Game Over Floating Overlay */}
      {status === 'finished' && (
        <div
          id="victory-overlay"
          className="safe-area-modal fixed inset-0 z-20 pointer-events-none flex items-end sm:items-center justify-center"
        >
          <div className="pointer-events-auto bg-[#FFF9F2] border-4 border-[#2C3E50] rounded-3xl p-5 sm:p-6 shadow-[8px_8px_0_#2C3E50] max-w-sm w-full text-center">
            <div className="inline-block bg-[#FFE66D] border-2 border-[#2C3E50] rounded-full px-3 py-1 text-[11px] font-black uppercase tracking-widest text-[#2C3E50] mb-2">
              Match Complete
            </div>
            <h3 className="font-display text-2xl sm:text-3xl font-bold text-[#2C3E50] mb-1">
              {isPassAndPlay
                ? `${winnerName || 'Winner'} Wins!`
                : didIWin
                  ? 'Victory!'
                  : 'Game Over'}
            </h3>
            <p className="text-xs sm:text-sm font-semibold text-slate-600 mb-4">
              {isPassAndPlay
                ? 'Reached the top of the 3D stepped podium!'
                : didIWin
                  ? 'You climbed to the summit first!'
                  : `${winnerName || 'Your opponent'} reached the summit first.`}
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5">
              {canRestart && onRestart && (
                <button
                  id="btn-play-again"
                  type="button"
                  onClick={() => {
                    triggerHapticImpact('medium');
                    onRestart();
                  }}
                  className="flex-1 bg-[#4ECDC4] hover:bg-[#3BA9A2] text-white border-2 border-[#2C3E50] font-black py-2.5 px-4 rounded-xl shadow-[3px_3px_0_#2C3E50] active:shadow-none active:translate-y-0.5 text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Play Again</span>
                </button>
              )}
              {onLeave && (
                <button
                  id="btn-victory-menu"
                  type="button"
                  onClick={onLeave}
                  className="flex-1 bg-white hover:bg-slate-100 text-[#2C3E50] border-2 border-[#2C3E50] font-black py-2.5 px-4 rounded-xl shadow-[3px_3px_0_#2C3E50] active:shadow-none active:translate-y-0.5 text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5"
                >
                  <Home className="w-4 h-4" />
                  <span>Main Menu</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SlideShape({
  x,
  startH,
  stepHeight,
  stepDepth,
  width = 0.8,
}: {
  x: number;
  startH: number;
  stepHeight: number;
  stepDepth: number;
  width?: number;
}) {
  const slideLength = Math.sqrt(stepHeight * stepHeight + stepDepth * stepDepth);
  const angle = Math.atan2(stepHeight, stepDepth);
  const zCenter = 0.78;

  const ref = useRef<THREE.Group>(null);
  const startTime = useRef(performance.now());

  useFrame(() => {
    if (ref.current) {
      const elapsed = (performance.now() - startTime.current) / 1000.0;
      const duration = 0.875;
      const t = Math.min(elapsed / duration, 1.0);
      const easeRise = 1 - Math.pow(1 - t, 3);
      ref.current.position.y = startH - stepHeight / 2 - 1.5 * (1 - easeRise);
    }
  });

  return (
    <group
      ref={ref}
      position={[x, startH - stepHeight / 2 - 1.5, zCenter]}
      rotation={[angle, 0, 0]}
    >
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
      <mesh castShadow position={[-width / 2 - 0.015, 0.04, 0]}>
        <boxGeometry args={[0.03, 0.08, slideLength]} />
        <meshPhysicalMaterial color="#FFE66D" roughness={0.3} />
      </mesh>
      <mesh castShadow position={[width / 2 + 0.015, 0.04, 0]}>
        <boxGeometry args={[0.03, 0.08, slideLength]} />
        <meshPhysicalMaterial color="#FFE66D" roughness={0.3} />
      </mesh>
    </group>
  );
}

function Board({
  board,
  slopes = [false, false],
  isFrozen = [false, false],
  extraSteps = [0, 0],
  activePlayerIndex = -1,
  onCollision,
}: {
  board: number[];
  slopes?: [boolean, boolean];
  isFrozen?: [boolean, boolean];
  extraSteps?: [number, number];
  activePlayerIndex?: number;
  onCollision?: () => void;
}) {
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
      const z = 1.0 - stepIdx * stepDepth;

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
        const z = 1.0 - idx * stepDepth;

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

      {board.map((tier, pIdx) => {
        const xPos = pIdx === 0 ? -0.8 : 0.8;
        const boundedTier = Math.min(tier, 3 + extraSteps[pIdx]);
        const yTop = stepHeight * (boundedTier + 1);
        const zPos = 1.0 - boundedTier * stepDepth;

        return (
          <Piece
            key={pIdx}
            piece={pIdx + 1}
            yPos={yTop}
            x={xPos}
            z={zPos}
            isActive={activePlayerIndex === pIdx}
            isFrozen={isFrozen[pIdx]}
            isSloping={slopes[pIdx]}
            onCollision={onCollision}
          />
        );
      })}
    </group>
  );
}

const MAX_SLIDE_PARTICLES = 64;

interface SlideParticle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  size: number;
  color: string;
}

function Piece({
  piece,
  yPos,
  x,
  z,
  isActive = false,
  isFrozen = false,
  isSloping = false,
  onCollision,
}: {
  piece: number;
  yPos: number;
  x: number;
  z: number;
  isActive?: boolean;
  isFrozen?: boolean;
  isSloping?: boolean;
  onCollision?: () => void;
}) {
  const ref = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const slideParticlesRef = useRef<THREE.InstancedMesh>(null);
  const collidedRef = useRef(false);

  const particleArrayRef = useRef<SlideParticle[]>([]);
  const particleDummy = useMemo(() => new THREE.Object3D(), []);
  const particleColor = useMemo(() => new THREE.Color(), []);
  const activeEmissiveColor = useMemo(
    () => new THREE.Color(piece === 1 ? '#FFE66D' : '#FF6B6B'),
    [piece],
  );

  const anim = useRef({
    active: false,
    start: new THREE.Vector3(x, yPos + 0.01, z),
    end: new THREE.Vector3(x, yPos + 0.01, z),
    startTime: 0,
    isSlideAnimation: false,
  });

  useEffect(() => {
    if (anim.current.end.z !== z || anim.current.end.y !== yPos + 0.01) {
      const startPos = ref.current
        ? ref.current.position.clone()
        : new THREE.Vector3(x, yPos + 0.01, z);
      const endPos = new THREE.Vector3(x, yPos + 0.01, z);
      const isDownward = startPos.y > endPos.y;
      const isSlideAnimation = isDownward && isSloping;

      anim.current = {
        active: true,
        start: startPos,
        end: endPos,
        startTime: performance.now(),
        isSlideAnimation,
      };

      collidedRef.current = false;

      if (isSlideAnimation) {
        soundEngine.play('slide');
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
          const t = Math.min(elapsed / duration, 1.0);
          const stepHeight = 0.3;
          const stepDepth = 0.8;

          const startPos = anim.current.start;
          const endPos = anim.current.end;

          if (t < 0.25) {
            const tRise = t / 0.25;
            const easeRise = 1 - Math.pow(1 - tRise, 3);
            ref.current.position.x = startPos.x;
            ref.current.position.z = startPos.z;
            ref.current.position.y = startPos.y - 1.5 + easeRise * 1.65;
            const angle = Math.atan2(stepHeight, stepDepth);
            meshRef.current.rotation.x = THREE.MathUtils.lerp(
              -Math.PI / 2,
              -Math.PI / 2 + angle,
              easeRise,
            );
            meshRef.current.rotation.y = 0;
            meshRef.current.rotation.z = 0;
          } else if (t >= 0.25 && t < 0.6) {
            const tSlide = (t - 0.25) / 0.35;
            const easeSlide = tSlide * tSlide;
            const slideEndPos = new THREE.Vector3(startPos.x, 0.31, 1.0);
            ref.current.position.x = startPos.x;
            ref.current.position.z = THREE.MathUtils.lerp(startPos.z, slideEndPos.z, easeSlide);
            ref.current.position.y = THREE.MathUtils.lerp(
              startPos.y + 0.15,
              slideEndPos.y,
              easeSlide,
            );
            const angle = Math.atan2(stepHeight, stepDepth);
            meshRef.current.rotation.x = -Math.PI / 2 + angle;
            meshRef.current.rotation.y = Math.sin(tSlide * 40) * 0.12;
            meshRef.current.rotation.z = 0;
          } else if (t >= 0.6 && t < 0.8) {
            const tSkid = (t - 0.6) / 0.2;
            if (tSkid >= 0.9 && !collidedRef.current) {
              collidedRef.current = true;
              soundEngine.play('crash');
              triggerHapticImpact('heavy');
              onCollision?.();
            }

            const skidStartPos = new THREE.Vector3(startPos.x, 0.31, 1.0);
            const skidImpactPos = new THREE.Vector3(0.0, 0.05, 2.3);
            ref.current.position.x = THREE.MathUtils.lerp(skidStartPos.x, skidImpactPos.x, tSkid);
            ref.current.position.z = THREE.MathUtils.lerp(skidStartPos.z, skidImpactPos.z, tSkid);
            const arc = Math.sin(tSkid * Math.PI) * 0.35;
            ref.current.position.y =
              THREE.MathUtils.lerp(skidStartPos.y, skidImpactPos.y, tSkid) + arc;
            const angle = Math.atan2(stepHeight, stepDepth);
            meshRef.current.rotation.x = -Math.PI / 2 + angle + tSkid * Math.PI * 4;
            meshRef.current.rotation.y = tSkid * Math.PI * 2;
            meshRef.current.rotation.z = tSkid * Math.PI;
          } else {
            const tBack = (t - 0.8) / 0.2;
            const tBackEase = 1 - Math.pow(1 - tBack, 3);
            const skidImpactPos = new THREE.Vector3(0.0, 0.05, 2.3);
            ref.current.position.x = THREE.MathUtils.lerp(skidImpactPos.x, endPos.x, tBackEase);
            ref.current.position.z = THREE.MathUtils.lerp(skidImpactPos.z, endPos.z, tBackEase);
            const bounceArc = Math.sin(tBack * Math.PI) * 0.45;
            ref.current.position.y =
              THREE.MathUtils.lerp(skidImpactPos.y, endPos.y, tBackEase) + bounceArc;
            const angle = Math.atan2(stepHeight, stepDepth);
            meshRef.current.rotation.x = THREE.MathUtils.lerp(
              -Math.PI / 2 + angle + Math.PI * 4,
              -Math.PI / 2,
              tBackEase,
            );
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
          const t = Math.min(elapsed / duration, 1.0);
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
          material.emissive.copy(activeEmissiveColor);
        } else {
          material.emissiveIntensity = 0;
          material.emissive.setHex(0x000000);
        }
      }
    }

    const list = particleArrayRef.current;
    let writeIdx = 0;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      p.life -= delta * 1.8;
      if (p.life <= 0) continue;
      p.pos.x += p.vel.x * delta;
      p.pos.y += p.vel.y * delta;
      p.pos.z += p.vel.z * delta;
      p.vel.y -= delta * 0.5;
      list[writeIdx++] = p;
    }
    list.length = writeIdx;

    if (anim.current.active && anim.current.isSlideAnimation && ref.current) {
      const duration = 3.5;
      const now = performance.now();
      const elapsed = (now - anim.current.startTime) / 1000.0;
      const t = Math.min(elapsed / duration, 1.0);

      if (t < 0.5) {
        const count = Math.random() > 0.3 ? 2 : 1;
        for (let k = 0; k < count && list.length < MAX_SLIDE_PARTICLES; k++) {
          const spawnPos = ref.current.position
            .clone()
            .add(new THREE.Vector3((Math.random() - 0.5) * 0.3, -0.15, (Math.random() - 0.5) * 0.3));
          list.push({
            pos: spawnPos,
            vel: new THREE.Vector3(
              (Math.random() - 0.5) * 0.4,
              Math.random() * 0.5 + 0.2,
              -Math.random() * 0.8 - 0.2,
            ),
            life: 1.0,
            size: 0.08 + Math.random() * 0.08,
            color: Math.random() > 0.6 ? '#E5E5E5' : '#CCCCCC',
          });
        }
      } else if (t >= 0.5 && t < 0.75) {
        for (let k = 0; k < 4 && list.length < MAX_SLIDE_PARTICLES; k++) {
          const spawnPos = ref.current.position
            .clone()
            .add(
              new THREE.Vector3(
                (Math.random() - 0.5) * 0.2,
                (Math.random() - 0.5) * 0.2,
                (Math.random() - 0.5) * 0.2,
              ),
            );
          const speed = 1.5 + Math.random() * 2.0;
          const theta = Math.random() * Math.PI * 2;
          const phi = Math.acos(Math.random() * 2 - 1);
          list.push({
            pos: spawnPos,
            vel: new THREE.Vector3(
              speed * Math.sin(phi) * Math.cos(theta),
              Math.abs(speed * Math.sin(phi) * Math.sin(theta)) + 0.5,
              speed * Math.cos(phi),
            ),
            life: 0.8 + Math.random() * 0.4,
            size: 0.04 + Math.random() * 0.05,
            color: Math.random() > 0.5 ? '#FFE66D' : '#FF6B6B',
          });
        }
      }
    }

    const instMesh = slideParticlesRef.current;
    if (instMesh) {
      if (list.length === 0) {
        instMesh.visible = false;
      } else {
        instMesh.visible = true;
        const originX = ref.current ? ref.current.position.x : 0;
        const originY = ref.current ? ref.current.position.y : 0;
        const originZ = ref.current ? ref.current.position.z : 0;
        const count = Math.min(list.length, MAX_SLIDE_PARTICLES);
        for (let i = 0; i < count; i++) {
          const p = list[i];
          const s = Math.max(0.001, p.size * Math.min(1, p.life));
          particleDummy.position.set(p.pos.x - originX, p.pos.y - originY, p.pos.z - originZ);
          particleDummy.scale.set(s, s, s);
          particleDummy.updateMatrix();
          instMesh.setMatrixAt(i, particleDummy.matrix);
          particleColor.set(p.color);
          instMesh.setColorAt(i, particleColor);
        }
        instMesh.count = count;
        instMesh.instanceMatrix.needsUpdate = true;
        if (instMesh.instanceColor) instMesh.instanceColor.needsUpdate = true;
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
      {isFrozen && <FreezeEffect />}
      <instancedMesh
        ref={slideParticlesRef}
        args={[undefined, undefined, MAX_SLIDE_PARTICLES]}
        visible={false}
        frustumCulled={false}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial transparent opacity={0.75} depthWrite={false} />
      </instancedMesh>
    </group>
  );
}

function FreezeEffect() {
  const ref = useRef<THREE.Mesh>(null);
  useFrame((_, delta) => {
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

let cachedBonusTexture: THREE.CanvasTexture | null = null;

const getBonusTexture = () => {
  if (!cachedBonusTexture) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 768;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 512, 768);
      grad.addColorStop(0, '#A8E6CF');
      grad.addColorStop(1, '#4ECDC4');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 512, 768);

      ctx.lineWidth = 15;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
      for (let i = -512; i < 1500; i += 30) {
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(512, i + 512);
        ctx.stroke();
      }

      ctx.lineWidth = 20;
      ctx.strokeStyle = '#2C3E50';
      ctx.strokeRect(30, 30, 512 - 60, 768 - 60);

      ctx.setLineDash([15, 10]);
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#FFE66D';
      ctx.strokeRect(50, 50, 512 - 100, 768 - 100);
      ctx.setLineDash([]);

      ctx.save();
      ctx.translate(256, 384);
      ctx.rotate(Math.PI / 2);

      const drawPill = (x: number, y: number, w: number, h: number, radius: number) => {
        ctx.beginPath();
        ctx.moveTo(x + radius, y);
        ctx.lineTo(x + w - radius, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
        ctx.lineTo(x + w, y + h - radius);
        ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
        ctx.lineTo(x + radius, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
        ctx.lineTo(x, y + radius);
        ctx.quadraticCurveTo(x, y, x + radius, y);
        ctx.closePath();
      };

      drawPill(-240, -90, 480, 180, 90);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
      ctx.fill();

      ctx.translate(-10, -10);
      drawPill(-240, -90, 480, 180, 90);
      ctx.fillStyle = '#2C3E50';
      ctx.fill();
      ctx.lineWidth = 12;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();

      ctx.font = '900 110px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#FFE66D';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('BONUS', 10, 8);
      ctx.restore();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    cachedBonusTexture = tex;
  }
  return cachedBonusTexture;
};

function DeckCard({
  index,
  scattered,
  triviaTexture,
  bonusTexture,
  deckType,
}: {
  index: number;
  scattered: boolean;
  triviaTexture: THREE.Texture;
  bonusTexture: THREE.Texture;
  deckType: 'trivia' | 'bonus';
}) {
  const ref = useRef<THREE.Mesh>(null);

  const standardPos = useMemo(() => new THREE.Vector3(0, index * 0.02, 0), [index]);
  const standardRot = useMemo(
    () => new THREE.Euler(-Math.PI / 2, 0, (index - 5) * 0.015 + 0.04 * ((index % 3) - 1)),
    [index],
  );
  const scratchQuat = useMemo(() => new THREE.Quaternion(), []);

  const CARD_SCATTER_DATA = useMemo(
    () => [
      { pos: new THREE.Vector3(-0.7, 0.005, 0.1), rot: new THREE.Euler(-Math.PI / 2, 0, 0.9) },
      { pos: new THREE.Vector3(0.6, 0.005, 0.35), rot: new THREE.Euler(-Math.PI / 2, 0, -1.1) },
      { pos: new THREE.Vector3(-0.3, 0.005, 0.55), rot: new THREE.Euler(-Math.PI / 2, 0.08, 0.4) },
      { pos: new THREE.Vector3(0.9, 0.005, -0.45), rot: new THREE.Euler(-Math.PI / 2, -0.08, 1.7) },
      { pos: new THREE.Vector3(-0.8, 0.005, 0.45), rot: new THREE.Euler(-Math.PI / 2, 0, -0.6) },
      { pos: new THREE.Vector3(0.2, 0.005, -0.15), rot: new THREE.Euler(-Math.PI / 2, 0, 2.1) },
      { pos: new THREE.Vector3(-0.45, 0.005, -0.65), rot: new THREE.Euler(-Math.PI / 2, 0, -1.8) },
      { pos: new THREE.Vector3(0.45, 0.005, -0.55), rot: new THREE.Euler(-Math.PI / 2, 0.15, 0.6) },
      { pos: new THREE.Vector3(-0.15, 0.005, 0.25), rot: new THREE.Euler(-Math.PI / 2, -0.15, -0.7) },
      { pos: new THREE.Vector3(0.7, 0.005, 0.05), rot: new THREE.Euler(-Math.PI / 2, 0, 1.2) },
    ],
    [],
  );

  useFrame((_, delta) => {
    if (!ref.current) return;
    const targetP = scattered ? CARD_SCATTER_DATA[index % 10].pos : standardPos;
    const targetR = scattered ? CARD_SCATTER_DATA[index % 10].rot : standardRot;

    ref.current.position.lerp(targetP, delta * 9);
    scratchQuat.setFromEuler(targetR);
    ref.current.quaternion.slerp(scratchQuat, delta * 9);
  });

  return (
    <mesh ref={ref} position={standardPos} rotation={standardRot} castShadow receiveShadow>
      <boxGeometry args={[0.5, 0.7, 0.01]} />
      <meshStandardMaterial color="#FFFFFF" roughness={0.8} />
      <mesh position={[0, 0, 0.006]}>
        <planeGeometry args={[0.4, 0.6]} />
        <meshStandardMaterial map={deckType === 'trivia' ? triviaTexture : bonusTexture} roughness={0.6} />
      </mesh>
    </mesh>
  );
}

function CardsDeck({
  position = [0, 0, 2.3],
  rotation = [0, 0, 0],
  deckType = 'trivia',
  scattered = false,
}: {
  position?: [number, number, number];
  rotation?: [number, number, number];
  deckType?: 'trivia' | 'bonus';
  scattered?: boolean;
}) {
  const triviaTexture = useTexture(cardBackUrl);
  triviaTexture.colorSpace = THREE.SRGBColorSpace;
  const bonusTexture = useMemo(() => getBonusTexture(), []);

  return (
    <group position={position} rotation={rotation}>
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

  useFrame((_, delta) => {
    if (!ref.current || !childRef.current) return;

    if (phase === 'card_flying_in' || phase === 'answering' || phase === 'bot_answering') {
      const frontDist = 3.2;
      const camDir = new THREE.Vector3();
      camera.getWorldDirection(camDir);
      const targetPos = camera.position.clone().add(camDir.multiplyScalar(frontDist));
      targetPos.y += 0.5;
      ref.current.position.lerp(targetPos, delta * 8);
      ref.current.quaternion.slerp(camera.quaternion, delta * 8);
      ref.current.scale.lerp(new THREE.Vector3(3.5, 3.5, 1), delta * 8);
      childRef.current.rotation.y = THREE.MathUtils.lerp(childRef.current.rotation.y, 0, delta * 6);
      ref.current.visible = true;
    } else if (phase === 'card_flying_to_player') {
      const camDir = new THREE.Vector3();
      camera.getWorldDirection(camDir);
      const targetPos = camera.position
        .clone()
        .add(camDir.multiplyScalar(1))
        .add(new THREE.Vector3(0, -1, 0));
      ref.current.position.lerp(targetPos, delta * 12);
      ref.current.rotation.x += delta * 10;
      ref.current.rotation.y += delta * 15;
      ref.current.scale.lerp(new THREE.Vector3(0.5, 0.5, 0.5), delta * 12);
    } else if (phase === 'card_flying_out') {
      const targetPos = new THREE.Vector3(10, 5, -5);
      ref.current.position.lerp(targetPos, delta * 6);
      ref.current.rotation.x += delta * 8;
      ref.current.rotation.y += delta * 6;
      ref.current.scale.lerp(new THREE.Vector3(1, 1, 1), delta * 6);
    } else {
      ref.current.position.copy(deckPos);
      ref.current.rotation.set(-Math.PI / 2, 0, 0);
      ref.current.scale.set(1, 1, 1);
      childRef.current.rotation.y = Math.PI;
      ref.current.visible = false;
    }
  });

  return (
    <group ref={ref} visible={false}>
      <group ref={childRef}>
        <mesh castShadow>
          <boxGeometry args={[0.5, 0.7, 0.02]} />
          <meshStandardMaterial color="#FFFFFF" roughness={0.8} />
          <mesh position={[0, 0, -0.011]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[0.4, 0.6]} />
            <meshStandardMaterial map={triviaTexture} roughness={0.6} />
          </mesh>
          <mesh position={[0, 0, 0.011]}>
            <planeGeometry args={[0.4, 0.6]} />
            <meshStandardMaterial color="#F8F9FA" />
          </mesh>
        </mesh>
      </group>
    </group>
  );
}

function Mote({
  radius,
  speed,
  yOffset,
  color,
  size = 0.05,
}: {
  radius: number;
  speed: number;
  yOffset: number;
  color: string;
  size?: number;
}) {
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
      if (trailRef.current?.material) {
        trailRef.current.material.transparent = true;
        trailRef.current.material.opacity = fade * 0.8;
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

  const initPos = useMemo<[number, number, number]>(
    () => [Math.cos(0) * radius, yOffset + Math.sin(0) * 0.5, Math.sin(0) * radius],
    [radius, yOffset],
  );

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

function FireworkMote({
  x,
  z,
  delay,
  color,
  targetY,
  size = 0.05,
}: {
  x: number;
  z: number;
  delay: number;
  color: string;
  targetY: number;
  size?: number;
}) {
  const ref = useRef<THREE.Group>(null);
  const particlesRef = useRef<THREE.InstancedMesh>(null);
  const timeRef = useRef(0);
  const [isFlying, setIsFlying] = useState(false);
  const isFlyingRef = useRef(false);

  const fireworkDummy = useMemo(() => new THREE.Object3D(), []);
  const particleVels = useMemo(() => {
    const vels = [];
    for (let i = 0; i < 40; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 2 + Math.random() * 4;
      vels.push(
        new THREE.Vector3(
          Math.sin(phi) * Math.cos(theta) * speed,
          Math.sin(phi) * Math.sin(theta) * speed,
          Math.cos(phi) * speed,
        ),
      );
    }
    return vels;
  }, []);

  useFrame((_, delta) => {
    timeRef.current += delta;
    const t = timeRef.current;
    const cycleLen = 4;
    const gt = t % cycleLen;

    if (gt >= delay && gt < delay + 1.5) {
      if (!isFlyingRef.current) {
        isFlyingRef.current = true;
        setIsFlying(true);
      }
    } else if (isFlyingRef.current) {
      isFlyingRef.current = false;
      setIsFlying(false);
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
          const animProgress = explodedTime / 1.5;
          for (let i = 0; i < 40; i++) {
            const vel = particleVels[i];
            const pX = x + vel.x * explodedTime;
            const pY = targetY + vel.y * explodedTime - 3.5 * explodedTime * explodedTime;
            const pZ = z + vel.z * explodedTime;
            fireworkDummy.position.set(pX, pY, pZ);
            const pScale = Math.max(0, 1 - animProgress);
            fireworkDummy.scale.set(pScale, pScale, pScale);
            fireworkDummy.updateMatrix();
            particlesRef.current.setMatrixAt(i, fireworkDummy.matrix);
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
    { x: -1.6, delay: 0.0, color: '#4ECDC4', targetY: 4.0 },
    { x: -0.8, delay: 0.5, color: '#FFE66D', targetY: 3.5 },
    { x: 0.0, delay: 0.2, color: '#FF6B6B', targetY: 5.0 },
    { x: 0.8, delay: 0.7, color: '#A8E6CF', targetY: 3.0 },
    { x: 1.6, delay: 0.3, color: '#FFD3B6', targetY: 4.5 },
  ];
  return (
    <group>
      {motes.map((m, i) => (
        <FireworkMote
          key={i}
          x={m.x}
          z={-2.0}
          delay={m.delay}
          color={m.color}
          targetY={m.targetY}
        />
      ))}
    </group>
  );
}
