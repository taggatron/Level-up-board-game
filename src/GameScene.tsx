import React, { useState, useMemo, useRef, useEffect, Suspense } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, useTexture, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { MoveRight, RotateCcw, Home, Sun, Moon, Gem, Sparkles, Lock, Check, Star } from 'lucide-react';
import confetti from 'canvas-confetti';
import { motion, AnimatePresence } from 'motion/react';

import diffUrl from './assets/textures/wood_table_diff.webp';
import dispUrl from './assets/textures/wood_table_disp.webp';
import roughUrl from './assets/textures/wood_table_rough.webp';
import cardBackUrl from './assets/textures/card_back.webp';
import { soundEngine } from './lib/soundEngine';
import {
  hideNativeSplashScreen,
  triggerHapticImpact,
  triggerHapticNotification,
} from './native/mobileBridge';
import { pickTurnQuestion, type QuestionSetKey } from './game/localGameEngine';
import type { Question } from './questions';
import {
  AdaptivePerformanceMonitor,
  AmbientStardustField,
  BoardClimbSurge,
  DeckDrawBurst,
  FloatingPedestalOrrery,
  FloatingScienceProps,
  getDeckTheme,
  ProceduralSkyDome,
  ShootingComets,
  StudioEnvironment,
  VictoryCrownSpectacle,
} from './components/BoardEnvironment';
import {
  getRuntimeGraphicsProfile,
  type GraphicsProfile,
} from './game/graphicsProfile';
import {
  BOARD_THEMES,
  getBoardThemeDef,
  isBoardUnlocked,
  type BoardThemeId,
} from './game/boardThemes';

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
  deckKey?: QuestionSetKey;
  boardTheme?: BoardThemeId;
  rewardPoints?: number;
  onSelectBoardTheme?: (boardId: BoardThemeId) => void;
  rewardToast?: { id: number; text: string; isUnlock?: boolean } | null;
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

let cachedSquarePieceGeo: THREE.ExtrudeGeometry | null = null;
let cachedTrianglePieceGeo: THREE.ExtrudeGeometry | null = null;
let didPreloadSceneAssets = false;

function getPieceGeometry(piece: number): THREE.ExtrudeGeometry {
  if (piece === 1) {
    if (!cachedSquarePieceGeo) {
      cachedSquarePieceGeo = new THREE.ExtrudeGeometry(squareHoleShape, extrudeSettings);
    }
    return cachedSquarePieceGeo;
  }
  if (!cachedTrianglePieceGeo) {
    cachedTrianglePieceGeo = new THREE.ExtrudeGeometry(triangleHoleShape, extrudeSettings);
  }
  return cachedTrianglePieceGeo;
}

export function preloadGameSceneAssets(): void {
  if (didPreloadSceneAssets || typeof window === 'undefined') return;
  didPreloadSceneAssets = true;
  try {
    useTexture.preload([diffUrl, dispUrl, roughUrl, cardBackUrl]);
    getSoftShadowTexture();
    getRectContactShadowTexture('soft');
    getRectContactShadowTexture('tight');
    getRiserCreviceShadowTexture();
    getBonusTexture();
    getDustPuffTexture();
    getPieceGeometry(1);
    getPieceGeometry(2);
  } catch {
    // Non-fatal: assets still load on demand when GameScene mounts
  }
}

function DeskMaterial({
  useBumpMap = true,
  anisotropy = 4,
}: {
  useBumpMap?: boolean;
  anisotropy?: number;
}) {
  const [diff, disp, rough] = useTexture([diffUrl, dispUrl, roughUrl]);

  useMemo(() => {
    [diff, disp, rough].forEach((tex) => {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(2, 2);
      tex.anisotropy = anisotropy;
    });
    diff.colorSpace = THREE.SRGBColorSpace;
    disp.colorSpace = THREE.NoColorSpace;
    rough.colorSpace = THREE.NoColorSpace;
  }, [diff, disp, rough, anisotropy]);

  return (
    <meshPhysicalMaterial
      map={diff}
      color="#F2E4D4"
      bumpMap={useBumpMap ? disp : null}
      bumpScale={useBumpMap ? 0.012 : 0}
      roughnessMap={rough}
      roughness={0.86}
      metalness={0.0}
      clearcoat={0.0}
      specularIntensity={0.22}
      envMapIntensity={0.36}
    />
  );
}

function SceneReadyGate({ onReady }: { onReady: () => void }) {
  const { gl, scene, camera } = useThree();
  const frameCountRef = useRef(0);
  const compiledRef = useRef(false);
  const doneRef = useRef(false);

  useFrame(() => {
    if (doneRef.current) return;
    if (!compiledRef.current) {
      compiledRef.current = true;
      try {
        gl.compile(scene, camera);
      } catch {
        // Continue gracefully if precompile throws on restricted drivers
      }
      return;
    }
    frameCountRef.current += 1;
    if (frameCountRef.current >= 2) {
      doneRef.current = true;
      onReady();
    }
  });

  return null;
}

function IntroCameraAnimation({
  ready,
  setIsIntroDone,
}: {
  ready: boolean;
  setIsIntroDone: (val: boolean) => void;
}) {
  const { camera, size } = useThree();
  const [done, setDone] = useState(false);
  const time = useRef(0);

  // Pull back smoothly on narrow portrait screens so the full 3D table, brass corners & decks stay framed
  const aspect = size.width / Math.max(1, size.height);
  const distanceScale = aspect < 0.72 ? 1.5 : aspect < 1.0 ? 1.2 : 1.0;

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
    if (!ready || done) return;

    time.current += Math.min(delta, 0.05);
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
  deckKey = 'biology',
  boardTheme = 'sunlit_wood',
  rewardPoints = 0,
  onSelectBoardTheme,
  rewardToast = null,
  canRestart = false,
  onRestart,
  onLeave,
  onPhaseChange,
}: SceneProps) {
  const [phase, setPhase] = useState<ScenePhase>('idle');
  const [question, setQuestion] = useState<Question | null>(null);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [introDone, setIntroDone] = useState(false);
  const [isSceneReady, setIsSceneReady] = useState(false);
  const [isBoardPickerOpen, setIsBoardPickerOpen] = useState(false);
  const [isTriviaDeckScattered, setIsTriviaDeckScattered] = useState(false);
  const [drawBurstCount, setDrawBurstCount] = useState(0);
  const graphicsProfile = useMemo(() => getRuntimeGraphicsProfile(), []);

  // Safety fallback so the loading veil can never get stuck on degraded WebGL contexts
  useEffect(() => {
    if (isSceneReady) return;
    const fallbackTimer = window.setTimeout(() => {
      setIsSceneReady(true);
    }, 2600);
    return () => window.clearTimeout(fallbackTimer);
  }, [isSceneReady]);
  const [climbSurgeState, setClimbSurgeState] = useState<{
    key: number;
    color: string;
    landingPos: [number, number, number];
  }>({ key: 0, color: '#FFE66D', landingPos: [-0.8, 0.35, 1.0] });
  const boardPickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isBoardPickerOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (boardPickerRef.current && !boardPickerRef.current.contains(e.target as Node)) {
        setIsBoardPickerOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    return () => window.removeEventListener('pointerdown', handlePointerDown);
  }, [isBoardPickerOpen]);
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
      let secondBurstTimer: number | null = null;
      let cleanupTimer: number | null = null;

      const startTimer = window.setTimeout(() => {
        soundEngine.play('victory');
        triggerHapticNotification('success');

        if (graphicsProfile.reducedMotion || graphicsProfile.confettiCount <= 0) {
          return;
        }

        confettiCanvas = document.createElement('canvas');
        confettiCanvas.style.position = 'fixed';
        confettiCanvas.style.inset = '0px';
        confettiCanvas.style.width = '100vw';
        confettiCanvas.style.height = '100vh';
        confettiCanvas.style.pointerEvents = 'none';
        confettiCanvas.style.zIndex = '9999';
        document.body.appendChild(confettiCanvas);

        confettiRunner = confetti.create(confettiCanvas, { resize: true });
        const total = graphicsProfile.confettiCount;
        const firstCount = Math.ceil(total * 0.55);
        const secondCount = Math.max(0, total - firstCount);

        // Staggered lightweight bursts keep frame times smooth on mobile GPUs
        confettiRunner({
          particleCount: firstCount,
          spread: 115,
          startVelocity: 38,
          ticks: 135,
          origin: { y: 0.58 },
          colors: ['#FFE66D', '#FF6B6B', '#4ECDC4'],
          disableForReducedMotion: true,
        });

        if (secondCount > 0) {
          secondBurstTimer = window.setTimeout(() => {
            confettiRunner?.({
              particleCount: secondCount,
              spread: 135,
              startVelocity: 32,
              ticks: 120,
              origin: { y: 0.54 },
              colors: ['#FFE66D', '#FF6B6B', '#4ECDC4'],
              disableForReducedMotion: true,
            });
          }, 380);
        }

        cleanupTimer = window.setTimeout(() => {
          try {
            confettiRunner?.reset();
            if (confettiCanvas && confettiCanvas.parentNode) {
              confettiCanvas.parentNode.removeChild(confettiCanvas);
            }
          } catch {
            // ignore cleanup errors
          }
        }, 4200);
      }, 550);

      return () => {
        window.clearTimeout(startTimer);
        if (secondBurstTimer !== null) window.clearTimeout(secondBurstTimer);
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
  }, [status, winner, graphicsProfile.reducedMotion, graphicsProfile.confettiCount]);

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
      const q = pickTurnQuestion(questions, gameId, turnCount);
      if (!q) {
        setPhase('idle');
        return;
      }
      setQuestion(q);
      setPhase('card_flying_in');
      setDrawBurstCount((c) => c + 1);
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
  const activeBoardDef = useMemo(() => getBoardThemeDef(boardTheme), [boardTheme]);
  const isLightTheme = activeBoardDef.isLight;
  const isObsidian = boardTheme === 'obsidian_glass';
  const deckTheme = useMemo(() => getDeckTheme(deckKey, boardTheme), [deckKey, boardTheme]);
  const activeTurnColor =
    status === 'finished'
      ? '#FFE66D'
      : activePlayerIndex === 0
        ? '#FFE66D'
        : activePlayerIndex === 1
          ? '#FF6B6B'
          : deckTheme.accent;

  const isTriviaDeckHighlighted =
    status === 'playing' && phase === 'idle' && (isMyTurn || isPassAndPlay);
  const isBonusDeckHighlighted =
    status === 'playing' &&
    phase === 'idle' &&
    !isMyTurn &&
    !isPassAndPlay &&
    !hasAttemptedBonusThisTurn;

  const renderBoardIcon = (id: BoardThemeId, className = 'w-4 h-4 shrink-0') => {
    if (id === 'sunlit_wood') return <Sun className={`${className} text-amber-500`} />;
    if (id === 'classic_wood') return <Moon className={className} />;
    if (id === 'obsidian_glass') return <Gem className={`${className} text-[#4DEEEA]`} />;
    return <Sparkles className={`${className} text-teal-500`} />;
  };

  return (
    <div
      id="game-scene-viewport"
      className="absolute inset-0 font-body select-none transition-colors duration-500"
      style={{
        background: `radial-gradient(ellipse 75% 65% at 50% 44%, ${deckTheme.skyCenter} 0%, ${deckTheme.skyMid} 52%, ${deckTheme.skyCorner} 100%)`,
      }}
    >
      <Canvas
        shadows={{ type: THREE.PCFShadowMap }}
        dpr={graphicsProfile.dpr}
        camera={{ position: [5.77, 3.16, 14.43], fov: 45 }}
        gl={{
          antialias: graphicsProfile.antialias,
          powerPreference: 'high-performance',
          stencil: false,
          depth: true,
          alpha: false,
        }}
        onCreated={({ gl }) => {
          const canvas = gl.domElement;
          const handleContextLost = (e: Event) => {
            e.preventDefault();
          };
          const handleContextRestored = () => {
            gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, graphicsProfile.dpr[1]));
          };
          canvas.addEventListener('webglcontextlost', handleContextLost, false);
          canvas.addEventListener('webglcontextrestored', handleContextRestored, false);
        }}
      >
        <Suspense fallback={null}>
          <AdaptivePerformanceMonitor minDpr={1} />
          <SceneReadyGate onReady={() => setIsSceneReady(true)} />
          <IntroCameraAnimation ready={isSceneReady} setIsIntroDone={setIntroDone} />
          <color attach="background" args={[deckTheme.skyCorner]} />
          <fog
            attach="fog"
            args={isObsidian ? [deckTheme.fog, 16, 40] : [deckTheme.fog, 26, 62]}
          />

          <ProceduralSkyDome deckTheme={deckTheme} />
          <StudioEnvironment accentColor={deckTheme.accent} boardTheme={boardTheme} />

          {/* Soft ambient fill base (balanced so walnut grain reads warmly while contact AO holds depth) */}
          <hemisphereLight
            args={
              isLightTheme
                ? ['#FFF8EC', '#D6C4AE', boardTheme === 'sunlit_wood' ? 0.66 : 0.72]
                : isObsidian
                  ? ['#B8CFE6', '#080D18', 0.48]
                  : ['#FFEEDB', '#28211C', 0.62]
            }
          />
          <ambientLight
            intensity={
              boardTheme === 'sunlit_wood'
                ? 0.24
                : isLightTheme
                  ? 0.26
                  : isObsidian
                    ? 0.16
                    : 0.24
            }
          />

          {/* Warm Key Light — 3/4 overhead studio pendant angle (off mirror axis to eliminate wood glare) */}
          <directionalLight
            position={[7.5, 11.5, 6.5]}
            intensity={
              boardTheme === 'sunlit_wood'
                ? 1.3
                : isLightTheme
                  ? 1.28
                  : isObsidian
                    ? 1.18
                    : 1.42
            }
            color={
              boardTheme === 'sunlit_wood'
                ? '#FFF1DA'
                : isLightTheme
                  ? '#FFF6E8'
                  : isObsidian
                    ? '#FFE5C2'
                    : '#FFE8C8'
            }
            castShadow
            shadow-mapSize={[graphicsProfile.shadowMapSize, graphicsProfile.shadowMapSize]}
            shadow-radius={graphicsProfile.shadowRadius}
            shadow-camera-left={-3.9}
            shadow-camera-right={3.9}
            shadow-camera-top={3.9}
            shadow-camera-bottom={-3.9}
            shadow-camera-near={2}
            shadow-camera-far={26}
            shadow-bias={-0.0003}
            shadow-normalBias={0.025}
          />

          {/* Cool Fill Light — opposite front-left to sculpt shadow sides with warm/cool contrast */}
          <directionalLight
            position={[-8.5, 5.5, 4.5]}
            intensity={
              boardTheme === 'sunlit_wood'
                ? 0.52
                : isLightTheme
                  ? 0.5
                  : isObsidian
                    ? 0.62
                    : 0.54
            }
            color={
              isObsidian
                ? '#5BCDE8'
                : isLightTheme
                  ? '#B6D4F0'
                  : '#9CC4EA'
            }
          />

          {/* Delicate high back-edge rim to separate the summit cleanly without tabletop specular glare */}
          <directionalLight
            position={[-2.0, 10.5, -5.5]}
            intensity={isLightTheme ? 0.2 : isObsidian ? 0.34 : 0.24}
            color={isObsidian ? '#4DEEEA' : '#C8DCF0'}
          />

          <ActiveTurnSpotLight
            activePlayerIndex={activePlayerIndex}
            isPlaying={status === 'playing'}
            isVictory={status === 'finished'}
          />

          {/* Calm floating science background tailored per board */}
          <FloatingScienceProps
            deckTheme={deckTheme}
            isVictory={status === 'finished'}
            boardTheme={boardTheme}
          />
          <AmbientStardustField
            accentColor={deckTheme.accent}
            isVictory={status === 'finished'}
            boardTheme={boardTheme}
            densityScale={graphicsProfile.stardustScale}
          />
          <ShootingComets accentColor={deckTheme.accent} boardTheme={boardTheme} />

          {/* Tabletop Arena — Boutique Walnut, Evening Walnut, Crisp Toybox, or Neo-Lounge Glass */}
          <group position={[0, -0.5, 0]}>
            {isObsidian ? (
              <RoundedBox
                key="table-obsidian"
                args={[6, 0.18, 6]}
                radius={0.08}
                smoothness={graphicsProfile.roundedBoxSmoothness}
                receiveShadow
                castShadow
                position={[0, -0.09, 0]}
              >
                <meshPhysicalMaterial
                  color="#0A0F17"
                  roughness={0.12}
                  metalness={0.28}
                  clearcoat={1.0}
                  clearcoatRoughness={0.08}
                  envMapIntensity={0.65}
                />
              </RoundedBox>
            ) : boardTheme === 'toybox_bright' ? (
              <RoundedBox
                key="table-toybox"
                args={[6, 0.2, 6]}
                radius={0.1}
                smoothness={graphicsProfile.roundedBoxSmoothness}
                receiveShadow
                castShadow
                position={[0, -0.1, 0]}
              >
                <meshStandardMaterial color="#F4EFE6" roughness={0.72} metalness={0.0} />
              </RoundedBox>
            ) : (
              <RoundedBox
                key="table-walnut"
                args={[6, 0.2, 6]}
                radius={0.05}
                smoothness={graphicsProfile.roundedBoxSmoothness}
                receiveShadow
                castShadow
                position={[0, -0.1, 0]}
              >
                <DeskMaterial
                  useBumpMap={graphicsProfile.useDeskBumpMap}
                  anisotropy={graphicsProfile.anisotropy}
                />
              </RoundedBox>
            )}

            <TableFrame boardTheme={boardTheme} accentColor={deckTheme.accent} />
            <FloatingPedestalOrrery
              accentColor={deckTheme.accent}
              activeTurnColor={activeTurnColor}
              isVictory={status === 'finished'}
              boardTheme={boardTheme}
            />

            <FireworkSpectacle
              active={status === 'finished' && !graphicsProfile.reducedMotion}
              rocketCount={graphicsProfile.fireworkCount}
              sparksPerRocket={graphicsProfile.fireworkSparksPerRocket}
            />
            <BoardClimbSurge
              triggerKey={climbSurgeState.key}
              color={climbSurgeState.color}
              landingPos={climbSurgeState.landingPos}
            />
            <Board
              board={board}
              slopes={slopes}
              isFrozen={isFrozen}
              extraSteps={extraSteps}
              activePlayerIndex={activePlayerIndex}
              isVictory={status === 'finished'}
              boardTheme={boardTheme}
              graphicsProfile={graphicsProfile}
              onCollision={() => setIsTriviaDeckScattered(true)}
              onPieceLanded={(pIdx, pos) => {
                setClimbSurgeState((prev) => ({
                  key: prev.key + 1,
                  color: pIdx === 0 ? '#FFE66D' : '#FF6B6B',
                  landingPos: pos,
                }));
              }}
            />
            <CardsDeck
              position={[0, 0, 2.3]}
              rotation={[0, 0, 0]}
              deckType="trivia"
              scattered={isTriviaDeckScattered}
              highlighted={isTriviaDeckHighlighted}
              boardTheme={boardTheme}
              drawBurstCount={isTriviaDeckHighlighted || phase === 'card_flying_in' ? drawBurstCount : 0}
            />
            <CardsDeck
              position={[1.5, 0, 2.3]}
              rotation={[0, -Math.PI / 8, 0]}
              deckType="bonus"
              highlighted={isBonusDeckHighlighted}
              boardTheme={boardTheme}
              drawBurstCount={!isMyTurn && !isPassAndPlay && phase === 'card_flying_in' ? drawBurstCount : 0}
            />
            <MovingCard phase={phase} />
          </group>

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

      {/* Unified Frosted-Glass Top HUD Bar (Highlights Active Player Chip + Turn Status) */}
      <div
        className="absolute z-10 pointer-events-none flex flex-col items-start sm:items-center gap-1.5"
        style={{
          top: 'max(0.75rem, calc(var(--sat) + 0.5rem))',
          left: 'max(0.75rem, calc(var(--sal) + 0.5rem))',
          right: 'max(0.75rem, calc(var(--sar) + 0.5rem))',
        }}
      >
        <div
          id="hud-score-mobile"
          className={`flex items-center gap-1 sm:gap-2 px-1.5 py-1 sm:px-2.5 sm:py-1.5 rounded-full backdrop-blur-[10px] border transition-colors max-w-[calc(100vw-9.75rem)] sm:max-w-[calc(100vw-16rem)] ${
            isLightTheme
              ? 'bg-white/82 text-[#2C3E50] border-[#2C3E50]/15 shadow-[0_6px_20px_rgba(15,23,42,0.08)]'
              : 'bg-[#121923]/76 text-white border-white/12 shadow-[0_6px_24px_rgba(0,0,0,0.38)]'
          }`}
        >
          {/* Player 1 Chip */}
          {playerNames && (
            <div
              className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-full px-1.5 sm:px-2.5 py-0.5 sm:py-1 border text-[10px] sm:text-[11px] font-black transition-all duration-300 min-w-0 ${
                status === 'playing' && activePlayerIndex === 0
                  ? isLightTheme
                    ? 'bg-[#FFE66D]/45 border-[#D97706] sm:scale-[1.03] shadow-[0_0_12px_rgba(245,158,11,0.35)]'
                    : 'bg-[#FFE66D]/22 border-[#FFE66D] sm:scale-[1.03] shadow-[0_0_14px_rgba(255,230,109,0.35)]'
                  : 'border-transparent opacity-50'
              }`}
            >
              <span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-xs bg-[#FFE66D] border border-[#2C3E50]/30 shrink-0" />
              <span className="max-w-[4.25rem] sm:max-w-[6.5rem] truncate">{playerNames[0]}</span>
              <span className={isLightTheme ? 'text-[#B45309]' : 'text-[#FFE66D]'}>
                {(board[0] ?? 0) < 0 ? 'B' : `L${board[0] ?? 0}`}
              </span>
            </div>
          )}

          {/* Compact Turn Status Tag (Desktop inline; Mobile shows sleek chip below) */}
          <p
            id="hud-turn-banner"
            className={`hidden sm:block px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider truncate border shrink-0 ${
              status === 'finished'
                ? 'bg-[#FFE66D] text-[#2C3E50] border-[#2C3E50]/30'
                : activePlayerIndex === 0 && status === 'playing'
                  ? isLightTheme
                    ? 'bg-[#2C3E50]/8 text-[#2C3E50] border-[#2C3E50]/12'
                    : 'bg-white/10 text-[#FFE66D] border-[#FFE66D]/30'
                  : isLightTheme
                    ? 'bg-[#FF6B6B]/14 text-[#B91C1C] border-[#FF6B6B]/35'
                    : 'bg-[#FF6B6B]/18 text-[#FCA5A5] border-[#FF6B6B]/40'
            }`}
          >
            {turnStatusLabel}
          </p>

          {/* Player 2 / Bot Chip */}
          {playerNames && (
            <div
              className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-full px-1.5 sm:px-2.5 py-0.5 sm:py-1 border text-[10px] sm:text-[11px] font-black transition-all duration-300 min-w-0 ${
                status === 'playing' && activePlayerIndex === 1
                  ? isLightTheme
                    ? 'bg-[#FF6B6B]/22 border-[#DC2626] sm:scale-[1.03] shadow-[0_0_12px_rgba(239,68,68,0.3)]'
                    : 'bg-[#FF6B6B]/24 border-[#FF6B6B] sm:scale-[1.03] shadow-[0_0_14px_rgba(255,107,107,0.38)]'
                  : 'border-transparent opacity-50'
              }`}
            >
              <span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-xs bg-[#FF6B6B] shrink-0" />
              <span className="max-w-[4.25rem] sm:max-w-[6.5rem] truncate">{playerNames[1]}</span>
              <span className={isLightTheme ? 'text-[#DC2626]' : 'text-[#FF6B6B]'}>
                {(board[1] ?? 0) < 0 ? 'B' : `L${board[1] ?? 0}`}
              </span>
            </div>
          )}
        </div>

        {/* Mobile-only compact turn pill tucked cleanly underneath score strip */}
        <p
          className={`sm:hidden px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest border backdrop-blur-[10px] ${
            status === 'finished'
              ? 'bg-[#FFE66D] text-[#2C3E50] border-[#2C3E50]/30'
              : activePlayerIndex === 0 && status === 'playing'
                ? isLightTheme
                  ? 'bg-white/82 text-[#2C3E50] border-[#2C3E50]/15'
                  : 'bg-[#121923]/76 text-[#FFE66D] border-[#FFE66D]/30'
                : isLightTheme
                  ? 'bg-[#FF6B6B]/14 text-[#B91C1C] border-[#FF6B6B]/35'
                  : 'bg-[#FF6B6B]/18 text-[#FCA5A5] border-[#FF6B6B]/40'
          }`}
        >
          {turnStatusLabel}
        </p>

        {/* Reward Points / Board Unlock Floating Toast */}
        <AnimatePresence>
          {rewardToast && (
            <motion.div
              key={rewardToast.id}
              initial={{ opacity: 0, y: -12, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.92 }}
              className={`px-3.5 py-1.5 rounded-full border text-[11px] font-black tracking-wide shadow-lg inline-flex items-center gap-1.5 backdrop-blur-md ${
                rewardToast.isUnlock
                  ? 'bg-[#FFE66D] text-[#2C3E50] border-[#2C3E50]/35'
                  : isLightTheme
                    ? 'bg-emerald-600 text-white border-emerald-700'
                    : 'bg-[#12263A]/88 text-[#FFE66D] border-[#FFE66D]/60'
              }`}
            >
              <Star className="w-3.5 h-3.5 fill-current shrink-0" />
              <span>{rewardToast.text}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* In-Game Board Style Switcher & Popover (Bottom-Left Safe Area) */}
      <div
        ref={boardPickerRef}
        className="absolute z-20 flex flex-col items-start gap-2"
        style={{
          bottom: 'max(0.75rem, calc(var(--sab) + 0.5rem))',
          left: 'max(0.75rem, calc(var(--sal) + 0.5rem))',
        }}
      >
        <AnimatePresence>
          {isBoardPickerOpen && (
            <motion.div
              id="board-theme-popover"
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.16 }}
              className={`w-60 rounded-2xl border-2 p-2.5 backdrop-blur-xl shadow-2xl ${
                isLightTheme
                  ? 'bg-white/95 text-[#2C3E50] border-[#2C3E50]/25'
                  : 'bg-[#101826]/95 text-white border-white/20'
              }`}
            >
              <div className="flex items-center justify-between px-1.5 pb-2 mb-1.5 border-b border-current/10">
                <span className="text-[10px] font-black uppercase tracking-widest opacity-70">
                  Board Style
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-black text-amber-500">
                  <Star className="w-3 h-3 fill-current" />
                  <span>{rewardPoints} pts</span>
                </span>
              </div>
              <div className="flex flex-col gap-1">
                {BOARD_THEMES.map((def) => {
                  const unlocked = isBoardUnlocked(def.id, rewardPoints);
                  const active = boardTheme === def.id;
                  return (
                    <button
                      key={def.id}
                      id={`btn-popover-board-${def.id}`}
                      type="button"
                      disabled={!unlocked}
                      onClick={() => {
                        if (!unlocked) return;
                        triggerHapticImpact('light');
                        onSelectBoardTheme?.(def.id);
                        setIsBoardPickerOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 rounded-xl px-2 py-2 text-left transition-all border ${
                        active
                          ? isLightTheme
                            ? 'bg-[#FFE66D]/45 border-[#2C3E50] font-black'
                            : 'bg-white/15 border-[#4DEEEA] font-black'
                          : unlocked
                            ? isLightTheme
                              ? 'border-transparent hover:bg-slate-100 font-bold'
                              : 'border-transparent hover:bg-white/10 font-bold'
                            : 'border-transparent opacity-55 cursor-not-allowed'
                      }`}
                    >
                      <span
                        className="w-6 h-6 rounded-lg border border-black/20 shrink-0 flex items-center justify-center shadow-inner"
                        style={{ background: def.swatchBg }}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/50"
                          style={{ backgroundColor: def.swatchAccent }}
                        />
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-xs truncate">{def.name}</span>
                        <span className="block text-[10px] opacity-65 truncate">
                          {unlocked ? def.subtitle : `Unlock at ${def.unlockPoints} pts`}
                        </span>
                      </span>
                      {active ? (
                        <Check className="w-4 h-4 shrink-0 text-emerald-500" />
                      ) : !unlocked ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-black opacity-80 shrink-0">
                          <Lock className="w-3 h-3" />
                          <span>{def.unlockPoints}</span>
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <button
          id="btn-hud-theme"
          type="button"
          aria-label="Choose 3D board style"
          aria-expanded={isBoardPickerOpen}
          onClick={() => {
            triggerHapticImpact('light');
            setIsBoardPickerOpen((o) => !o);
          }}
          className={`inline-flex items-center gap-1.5 rounded-full border-2 p-2.5 sm:px-3.5 sm:py-2 text-[11px] font-black uppercase tracking-wider backdrop-blur-md transition-colors shadow-lg ${
            isLightTheme
              ? 'bg-white/92 text-[#2C3E50] border-[#2C3E50]/25 hover:bg-[#FFE66D]/60'
              : 'bg-[#121E2D]/85 text-white border-white/20 hover:bg-white/15'
          }`}
        >
          {renderBoardIcon(boardTheme)}
          <span className="hidden sm:inline">{activeBoardDef.shortName}</span>
        </button>
      </div>

      {/* Bottom-Center Dock: Optional Bonuses + Primary Draw CTA (Unobstructed 3D Board!) */}
      <AnimatePresence>
        {isSceneReady && status === 'playing' && phase === 'idle' && (
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 0, x: '-50%' }}
            animate={{
              opacity: 1,
              scale: 1,
              y: 0,
              x: '-50%',
              transition: { type: 'spring', bounce: 0.2, duration: 0.26 },
            }}
            exit={{ opacity: 0, scale: 0.94, y: 0, x: '-50%', transition: { duration: 0.16 } }}
            className="safe-area-hud-bottom absolute left-1/2 flex flex-col items-center gap-2 pointer-events-auto z-10 max-w-[calc(100vw-6.5rem)]"
          >
            {bonuses && bonuses.length > 0 && (
              <div className="flex flex-wrap justify-center gap-1.5 sm:gap-2">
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
                      className={`flex items-center gap-1.5 text-[11px] sm:text-xs font-black px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl border-2 whitespace-nowrap shadow-[2px_2px_0_rgba(15,23,42,0.35)] transition-all uppercase tracking-wider ${
                        canUseBonus
                          ? `${badge.bg} ${badge.border} hover:-translate-y-0.5 text-white`
                          : 'bg-white/60 border-slate-300 text-slate-400 opacity-65 shadow-none'
                      }`}
                    >
                      <span>{badge.icon}</span>
                      <span>{badge.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {hasAttemptedBonusThisTurn && !isBotTurn ? (
              <div
                className={`backdrop-blur-md border font-black py-2 px-4 rounded-full text-xs sm:text-sm tracking-wider shadow-lg whitespace-nowrap ${
                  isLightTheme
                    ? 'bg-white/88 text-[#2C3E50] border-[#2C3E50]/20'
                    : 'bg-[#121923]/80 text-white border-white/15'
                }`}
              >
                Bonus Used · Waiting…
              </div>
            ) : (
              <button
                id="btn-start-turn"
                type="button"
                onClick={handleStartTurn}
                className={
                  isObsidian
                    ? 'bg-[#2C2115]/82 hover:bg-[#3B2C1B]/92 text-[#FEF3C7] border-2 border-[#FBBF24] font-black py-2.5 sm:py-3 px-5 sm:px-7 rounded-full transition-all shadow-[0_0_24px_rgba(251,191,36,0.45),inset_0_0_12px_rgba(251,191,36,0.18)] backdrop-blur-md active:scale-95 text-xs sm:text-sm tracking-wider flex items-center justify-center gap-2 whitespace-nowrap'
                    : 'bg-[#FFE66D] hover:bg-[#FFD166] text-[#2C3E50] border-2 sm:border-3 border-[#2C3E50] font-black py-2.5 sm:py-3 px-5 sm:px-7 rounded-full transition-all shadow-[0_4px_0_#2C3E50,0_10px_24px_rgba(15,23,42,0.18)] active:shadow-none active:translate-y-1 text-xs sm:text-sm tracking-wider flex items-center justify-center gap-2 whitespace-nowrap'
                }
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

      {/* Victory / Game Over Bottom Dock (Keeps 3D Board, Summit Crown & Fireworks Unobstructed) */}
      {status === 'finished' && (
        <div
          id="victory-overlay"
          className="safe-area-modal fixed inset-0 z-20 pointer-events-none flex items-end justify-center"
        >
          <div
            className={`pointer-events-auto mb-12 sm:mb-0 w-full max-w-xs sm:max-w-[min(36rem,calc(100vw-9.5rem))] rounded-2xl sm:rounded-3xl border-3 sm:border-4 px-4 py-3 sm:px-5 sm:py-3.5 backdrop-blur-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-5 text-center sm:text-left transition-colors ${
              isLightTheme
                ? 'bg-[#FFF9F2]/94 border-[#2C3E50] text-[#2C3E50] shadow-[6px_6px_0_#2C3E50]'
                : 'bg-[#101826]/88 border-[#FFE66D]/75 text-white shadow-[0_12px_36px_rgba(0,0,0,0.48),0_0_24px_rgba(255,230,109,0.2)]'
            }`}
          >
            <div className="min-w-0 flex flex-col items-center sm:items-start gap-0.5">
              <div className="inline-block bg-[#FFE66D] border-2 border-[#2C3E50] rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest text-[#2C3E50]">
                Match Complete
              </div>
              <h3 className="font-display text-xl sm:text-2xl font-bold leading-tight truncate max-w-full">
                {isPassAndPlay
                  ? `${winnerName || 'Winner'} Wins!`
                  : didIWin
                    ? 'Victory!'
                    : 'Game Over'}
              </h3>
              <p
                className={`text-[11px] sm:text-xs font-semibold leading-snug ${
                  isLightTheme ? 'text-slate-600' : 'text-slate-300'
                }`}
              >
                {isPassAndPlay
                  ? 'Reached the top of the 3D stepped podium!'
                  : didIWin
                    ? 'You climbed to the summit first!'
                    : `${winnerName || 'Your opponent'} reached the summit first.`}
              </p>
            </div>
            <div className="flex flex-row sm:flex-col lg:flex-row gap-2 shrink-0 justify-center">
              {canRestart && onRestart && (
                <button
                  id="btn-play-again"
                  type="button"
                  onClick={() => {
                    triggerHapticImpact('medium');
                    onRestart();
                  }}
                  className="flex-1 sm:flex-initial bg-[#4ECDC4] hover:bg-[#3BA9A2] text-white border-2 border-[#2C3E50] font-black py-2 px-3.5 rounded-xl shadow-[3px_3px_0_#2C3E50] active:shadow-none active:translate-y-0.5 text-[11px] uppercase tracking-wider inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>Play Again</span>
                </button>
              )}
              {onLeave && (
                <button
                  id="btn-victory-menu"
                  type="button"
                  onClick={onLeave}
                  className="flex-1 sm:flex-initial bg-white hover:bg-slate-100 text-[#2C3E50] border-2 border-[#2C3E50] font-black py-2 px-3.5 rounded-xl shadow-[3px_3px_0_#2C3E50] active:shadow-none active:translate-y-0.5 text-[11px] uppercase tracking-wider inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Home className="w-3.5 h-3.5 shrink-0" />
                  <span>Main Menu</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Smooth Theme-Matched Loading Veil While 3D Board, Textures & Shaders Warm Up */}
      <AnimatePresence>
        {!isSceneReady && (
          <motion.div
            id="scene-loading-overlay"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 1.02 }}
            transition={{ duration: 0.36, ease: 'easeOut' }}
            className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 px-6 pointer-events-none"
            style={{
              background: `radial-gradient(ellipse 75% 65% at 50% 44%, ${deckTheme.skyCenter} 0%, ${deckTheme.skyMid} 52%, ${deckTheme.skyCorner} 100%)`,
            }}
          >
            <div
              className={`rounded-3xl border px-7 py-6 flex flex-col items-center gap-3.5 backdrop-blur-xl shadow-2xl ${
                isLightTheme
                  ? 'bg-white/78 border-[#2C3E50]/15 text-[#2C3E50]'
                  : 'bg-[#101826]/78 border-white/15 text-white'
              }`}
            >
              {/* Animated 3-step miniature podium */}
              <div className="flex items-end gap-1.5 h-9" aria-hidden="true">
                <span
                  className="w-4 h-4 rounded-sm animate-pulse"
                  style={{ backgroundColor: deckTheme.accent, animationDelay: '0ms' }}
                />
                <span
                  className="w-4 h-6 rounded-sm animate-pulse"
                  style={{ backgroundColor: deckTheme.accent, animationDelay: '150ms' }}
                />
                <span
                  className="w-4 h-8 rounded-sm animate-pulse"
                  style={{ backgroundColor: '#FFE66D', animationDelay: '300ms' }}
                />
              </div>

              <div className="text-center">
                <p className="font-display text-lg font-bold tracking-tight">
                  Setting up the 3D Board…
                </p>
                <p
                  className={`text-xs font-semibold mt-0.5 ${
                    isLightTheme ? 'text-slate-600' : 'text-slate-300'
                  }`}
                >
                  {activeBoardDef.name}
                </p>
              </div>

              <div
                className={`w-44 h-1.5 rounded-full overflow-hidden ${
                  isLightTheme ? 'bg-[#2C3E50]/12' : 'bg-white/12'
                }`}
              >
                <motion.div
                  className="h-full w-1/2 rounded-full"
                  style={{ backgroundColor: deckTheme.accent }}
                  initial={{ x: '-100%' }}
                  animate={{ x: '200%' }}
                  transition={{ duration: 1.05, repeat: Infinity, ease: 'easeInOut' }}
                />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const SLIDE_STEP_HEIGHT = 0.3;
const SLIDE_STEP_DEPTH = 0.8;
const SLIDE_SLOPE_TAN = SLIDE_STEP_HEIGHT / SLIDE_STEP_DEPTH; // 0.375
const SLIDE_SLOPE_ANGLE = Math.atan2(SLIDE_STEP_HEIGHT, SLIDE_STEP_DEPTH); // ~0.35877 rad (20.556°)
const SLIDE_SURFACE_CLEARANCE = 0.044; // clears every step's front nose (y=0.3*(idx+1), z=1.38-0.8*idx)
const SLIDE_THICKNESS = 0.036;
const SLIDE_EXIT_Z = 1.54; // cleanly past L1 nose (1.38) and behind base tier -1 piece back edge (1.59)
const SLIDE_RISE_DELTA = SLIDE_SURFACE_CLEARANCE + SLIDE_SLOPE_TAN * 0.38; // 0.1865 above ANY step center
const SLIDE_APPEAR_DURATION = 0.68; // seconds for ramp emergence & counter slope pitch-match
const PIECE_SLIDE_SURFACE_OFFSET = 0.004; // bottom bevel of meshRef sits flush on slide top

function getSlideTopY(z: number): number {
  return SLIDE_STEP_HEIGHT + SLIDE_SURFACE_CLEARANCE + SLIDE_SLOPE_TAN * (1.38 - z);
}

const cachedSlideChuteTextures = new Map<BoardThemeId, THREE.CanvasTexture>();
let cachedDustPuffTexture: THREE.CanvasTexture | null = null;

function getSlideChuteTexture(boardTheme: BoardThemeId): THREE.CanvasTexture {
  const existing = cachedSlideChuteTextures.get(boardTheme);
  if (existing) return existing;

  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const baseTop =
      boardTheme === 'obsidian_glass'
        ? '#9F1239'
        : boardTheme === 'toybox_bright'
          ? '#D9434F'
          : '#A83232';
    const baseBot =
      boardTheme === 'obsidian_glass'
        ? '#680D2B'
        : boardTheme === 'toybox_bright'
          ? '#B8323E'
          : '#842424';

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, baseTop);
    grad.addColorStop(1, baseBot);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle longitudinal glide grooves / brushed lacquer streaks
    for (let x = 14; x < w; x += 12) {
      ctx.fillStyle =
        x % 24 === 0 ? 'rgba(255, 255, 255, 0.065)' : 'rgba(20, 8, 12, 0.06)';
      ctx.fillRect(x, 0, 3, h);
    }

    // Soft side edge shading to give the chute a tactile recessed channel feel
    const leftShade = ctx.createLinearGradient(0, 0, 38, 0);
    leftShade.addColorStop(0, 'rgba(18, 8, 10, 0.28)');
    leftShade.addColorStop(1, 'rgba(18, 8, 10, 0)');
    ctx.fillStyle = leftShade;
    ctx.fillRect(0, 0, 38, h);

    const rightShade = ctx.createLinearGradient(w, 0, w - 38, 0);
    rightShade.addColorStop(0, 'rgba(18, 8, 10, 0.28)');
    rightShade.addColorStop(1, 'rgba(18, 8, 10, 0)');
    ctx.fillStyle = rightShade;
    ctx.fillRect(w - 38, 0, 38, h);

    // Subtle downward speed chevrons pointing toward +Y (down the ramp toward +Z)
    ctx.strokeStyle =
      boardTheme === 'obsidian_glass'
        ? 'rgba(253, 230, 138, 0.5)'
        : 'rgba(255, 244, 214, 0.42)';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let cy = 62; cy < h - 30; cy += 76) {
      ctx.beginPath();
      ctx.moveTo(w * 0.28, cy - 18);
      ctx.lineTo(w * 0.5, cy + 12);
      ctx.lineTo(w * 0.72, cy - 18);
      ctx.stroke();
    }

    // Crisp outer rim highlight stripes
    ctx.fillStyle =
      boardTheme === 'obsidian_glass'
        ? 'rgba(251, 191, 36, 0.32)'
        : 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(10, 0, 4, h);
    ctx.fillRect(w - 14, 0, 4, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cachedSlideChuteTextures.set(boardTheme, tex);
  return tex;
}

function getDustPuffTexture(): THREE.CanvasTexture {
  if (cachedDustPuffTexture) return cachedDustPuffTexture;

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const lobes = [
      { x: 128, y: 128, r: 98, a: 0.78 },
      { x: 100, y: 112, r: 72, a: 0.64 },
      { x: 158, y: 118, r: 68, a: 0.6 },
      { x: 118, y: 152, r: 68, a: 0.56 },
      { x: 152, y: 148, r: 62, a: 0.52 },
      { x: 126, y: 94, r: 58, a: 0.48 },
      { x: 86, y: 138, r: 52, a: 0.4 },
      { x: 170, y: 136, r: 48, a: 0.36 },
    ];
    for (const lobe of lobes) {
      const g = ctx.createRadialGradient(lobe.x, lobe.y, 4, lobe.x, lobe.y, lobe.r);
      g.addColorStop(0.0, `rgba(255, 255, 255, ${lobe.a})`);
      g.addColorStop(0.45, `rgba(255, 255, 255, ${lobe.a * 0.64})`);
      g.addColorStop(0.78, `rgba(255, 255, 255, ${lobe.a * 0.2})`);
      g.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(lobe.x, lobe.y, lobe.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Strictly feather edges to 0 alpha so billboarded quads can never reveal borders
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    const mask = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      size * 0.26,
      size * 0.5,
      size * 0.5,
      size * 0.49,
    );
    mask.addColorStop(0.0, 'rgba(0,0,0,1)');
    mask.addColorStop(0.78, 'rgba(0,0,0,0.92)');
    mask.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedDustPuffTexture = tex;
  return tex;
}

function LaneSlideRamp({
  x,
  topTier,
  boardTheme = 'sunlit_wood',
}: {
  x: number;
  topTier: number;
  boardTheme?: BoardThemeId;
}) {
  const zTop = 1.0 - topTier * SLIDE_STEP_DEPTH - 0.34;
  const zBottom = SLIDE_EXIT_Z;
  const dz = zBottom - zTop;
  const dy = dz * SLIDE_SLOPE_TAN;
  const slideLength = Math.hypot(dz, dy);
  const zCenter = (zTop + zBottom) * 0.5;
  const ySlabCenter =
    getSlideTopY(zCenter) - (SLIDE_THICKNESS * 0.5) / Math.cos(SLIDE_SLOPE_ANGLE);
  const width = 0.66;

  const isObsidian = boardTheme === 'obsidian_glass';
  const isToybox = boardTheme === 'toybox_bright';
  const chuteTex = useMemo(() => getSlideChuteTexture(boardTheme), [boardTheme]);

  const legZ = SLIDE_EXIT_Z - 0.08;
  const legFullHeight = Math.max(
    0.08,
    getSlideTopY(legZ) - SLIDE_THICKNESS / Math.cos(SLIDE_SLOPE_ANGLE),
  );

  const rampGroupRef = useRef<THREE.Group>(null);
  const railsGroupRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Mesh>(null);
  const rightLegRef = useRef<THREE.Mesh>(null);
  const chuteMatRef = useRef<THREE.MeshPhysicalMaterial>(null);
  const railMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const startTime = useRef(performance.now());

  useFrame((state) => {
    const elapsed = (performance.now() - startTime.current) / 1000.0;
    const riseT = Math.min(elapsed / SLIDE_APPEAR_DURATION, 1.0);
    const easeRise = 1 - Math.pow(1 - riseT, 3);

    if (rampGroupRef.current) {
      rampGroupRef.current.position.y = ySlabCenter - SLIDE_RISE_DELTA * (1 - easeRise);
    }

    if (railsGroupRef.current) {
      const railScaleY = THREE.MathUtils.smoothstep(riseT, 0.08, 0.84);
      railsGroupRef.current.scale.y = Math.max(0.001, railScaleY);
      railsGroupRef.current.visible = railScaleY > 0.02;
    }

    const legScale = THREE.MathUtils.smoothstep(riseT, 0.16, 1.0);
    const legH = Math.max(0.001, legFullHeight * legScale);
    if (leftLegRef.current) {
      leftLegRef.current.scale.y = legScale;
      leftLegRef.current.position.y = legH * 0.5;
      leftLegRef.current.visible = legScale > 0.02;
    }
    if (rightLegRef.current) {
      rightLegRef.current.scale.y = legScale;
      rightLegRef.current.position.y = legH * 0.5;
      rightLegRef.current.visible = legScale > 0.02;
    }

    const pulse =
      riseT < 1.0
        ? Math.sin(riseT * Math.PI) * 0.55
        : Math.sin(state.clock.getElapsedTime() * 3.2) * 0.06;

    if (chuteMatRef.current) {
      if (isObsidian) {
        chuteMatRef.current.emissiveIntensity = 0.24 + Math.max(0, pulse);
      } else {
        chuteMatRef.current.emissiveIntensity = riseT < 1.0 ? pulse * 0.45 : 0;
      }
    }
    if (railMatRef.current && isObsidian) {
      railMatRef.current.emissiveIntensity = 1.05 + Math.max(0, pulse) * 0.9;
    }
  });

  const railColor = isObsidian ? '#FBBF24' : isToybox ? '#FFE66D' : '#D4AF37';
  const railMetalness = isObsidian ? 0.45 : isToybox ? 0.05 : 0.78;
  const railRoughness = isObsidian ? 0.2 : isToybox ? 0.48 : 0.28;
  const legColor = isObsidian ? '#2B3646' : isToybox ? '#E2EAEF' : '#3B1E12';

  return (
    <group name="lane-slide-ramp">
      {/* Grounded vertical exit support legs pinned to tabletop y=0 */}
      <mesh
        ref={leftLegRef}
        position={[x - width * 0.41, 0.001, legZ]}
        castShadow
        receiveShadow
        visible={false}
      >
        <boxGeometry args={[0.045, legFullHeight, 0.055]} />
        <meshStandardMaterial
          color={legColor}
          metalness={isObsidian ? 0.8 : 0.05}
          roughness={isObsidian ? 0.25 : 0.72}
        />
      </mesh>
      <mesh
        ref={rightLegRef}
        position={[x + width * 0.41, 0.001, legZ]}
        castShadow
        receiveShadow
        visible={false}
      >
        <boxGeometry args={[0.045, legFullHeight, 0.055]} />
        <meshStandardMaterial
          color={legColor}
          metalness={isObsidian ? 0.8 : 0.05}
          roughness={isObsidian ? 0.25 : 0.72}
        />
      </mesh>

      {/* Main continuous sloped chute body */}
      <group
        ref={rampGroupRef}
        position={[x, ySlabCenter - SLIDE_RISE_DELTA, zCenter]}
        rotation={[SLIDE_SLOPE_ANGLE, 0, 0]}
      >
        <mesh castShadow receiveShadow>
          <boxGeometry args={[width, SLIDE_THICKNESS, slideLength]} />
          {isObsidian ? (
            <meshPhysicalMaterial
              key="slide-body-obsidian"
              ref={chuteMatRef}
              color="#9F1239"
              transparent
              opacity={0.86}
              depthWrite
              roughness={0.14}
              metalness={0.1}
              clearcoat={1.0}
              clearcoatRoughness={0.08}
              emissive="#BE123C"
              emissiveIntensity={0.22}
            />
          ) : (
            <meshPhysicalMaterial
              key={`slide-body-${boardTheme}`}
              ref={chuteMatRef}
              color={isToybox ? '#D9434F' : '#A83232'}
              transparent={false}
              opacity={1}
              roughness={isToybox ? 0.34 : 0.28}
              metalness={0.05}
              clearcoat={isToybox ? 0.4 : 0.55}
              clearcoatRoughness={0.18}
              emissive="#FF857A"
              emissiveIntensity={0}
            />
          )}
        </mesh>

        {/* Crisp top glide surface with subtle brushed streaks & downward speed chevrons */}
        <mesh position={[0, SLIDE_THICKNESS * 0.5 + 0.001, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[width - 0.03, slideLength - 0.02]} />
          <meshStandardMaterial
            key={`slide-top-${boardTheme}`}
            map={chuteTex}
            roughness={isObsidian ? 0.16 : isToybox ? 0.34 : 0.28}
            metalness={isObsidian ? 0.12 : 0.04}
            transparent={isObsidian}
            opacity={isObsidian ? 0.9 : 1}
            polygonOffset
            polygonOffsetFactor={-1}
          />
        </mesh>

        {/* Sleek rounded front exit lip cap */}
        <mesh
          position={[0, 0, slideLength * 0.5]}
          rotation={[0, 0, Math.PI / 2]}
          castShadow
        >
          <cylinderGeometry args={[SLIDE_THICKNESS * 0.52, SLIDE_THICKNESS * 0.52, width + 0.04, 12]} />
          <meshStandardMaterial
            color={isObsidian ? '#5EEAD4' : railColor}
            emissive={isObsidian ? '#5EEAD4' : '#000000'}
            emissiveIntensity={isObsidian ? 0.9 : 0}
            metalness={railMetalness}
            roughness={railRoughness}
          />
        </mesh>

        {/* Side rails emerging smoothly upward from the chute edges */}
        <group ref={railsGroupRef} position={[0, SLIDE_THICKNESS * 0.5, 0]}>
          <mesh castShadow position={[-width / 2 - 0.018, 0.034, 0]}>
            <boxGeometry args={[0.036, 0.068, slideLength + 0.02]} />
            <meshStandardMaterial
              ref={railMatRef}
              color={railColor}
              emissive={isObsidian ? '#FBBF24' : '#000000'}
              emissiveIntensity={isObsidian ? 1.05 : 0}
              metalness={railMetalness}
              roughness={railRoughness}
              toneMapped={!isObsidian}
            />
          </mesh>
          <mesh castShadow position={[width / 2 + 0.018, 0.034, 0]}>
            <boxGeometry args={[0.036, 0.068, slideLength + 0.02]} />
            <meshStandardMaterial
              color={railColor}
              emissive={isObsidian ? '#FBBF24' : '#000000'}
              emissiveIntensity={isObsidian ? 1.05 : 0}
              metalness={railMetalness}
              roughness={railRoughness}
              toneMapped={!isObsidian}
            />
          </mesh>
        </group>
      </group>
    </group>
  );
}

const TIER_COLORS = ['#2BB3A9', '#3EC8BE', '#5EE0D6', '#3CD3C8'] as const;
const EXTRA_TIER_COLOR = '#8B5CF6';

let cachedArenaMatTexture: THREE.CanvasTexture | null = null;
const cachedTierBadgeTextures = new Map<string, THREE.CanvasTexture>();

function getArenaMatTexture(): THREE.CanvasTexture {
  if (cachedArenaMatTexture) return cachedArenaMatTexture;

  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Rich deep slate base with subtle radial spotlight warmth toward center
    const bgGrad = ctx.createRadialGradient(
      size * 0.5,
      size * 0.44,
      size * 0.06,
      size * 0.5,
      size * 0.5,
      size * 0.65,
    );
    bgGrad.addColorStop(0, '#1D3347');
    bgGrad.addColorStop(0.58, '#142334');
    bgGrad.addColorStop(1, '#0F1A27');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, size, size);

    // Subtle science blueprint grid
    ctx.strokeStyle = 'rgba(78, 205, 196, 0.09)';
    ctx.lineWidth = 1.5;
    const step = size / 16;
    for (let i = step; i < size; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 36);
      ctx.lineTo(i, size - 36);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(36, i);
      ctx.lineTo(size - 36, i);
      ctx.stroke();
    }

    // Subtle circular constellation / astrolabe arcs centered under the podium
    ctx.save();
    ctx.translate(size * 0.5, size * 0.44);
    ctx.strokeStyle = 'rgba(255, 230, 109, 0.14)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([12, 14]);
    ctx.beginPath();
    ctx.arc(0, 0, 340, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(78, 205, 196, 0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 410, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Recessed double border piping
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
    ctx.lineWidth = 6;
    ctx.strokeRect(24, 24, size - 48, size - 48);

    ctx.strokeStyle = 'rgba(78, 205, 196, 0.35)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([14, 10]);
    ctx.strokeRect(42, 42, size - 84, size - 84);
    ctx.setLineDash([]);

    // Faint lane guide chevrons on the lower half pointing toward the staircase
    const drawLaneArrows = (cx: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let row = 0; row < 2; row++) {
        const y = 760 + row * 44;
        ctx.beginPath();
        ctx.moveTo(cx - 28, y + 16);
        ctx.lineTo(cx, y - 8);
        ctx.lineTo(cx + 28, y + 16);
        ctx.stroke();
      }
    };
    drawLaneArrows(size * 0.34, 'rgba(255, 230, 109, 0.24)');
    drawLaneArrows(size * 0.66, 'rgba(255, 107, 107, 0.24)');

    // Corner science diamond emblems
    const corners: [number, number][] = [
      [88, 88],
      [size - 88, 88],
      [88, size - 88],
      [size - 88, size - 88],
    ];
    for (const [cx, cy] of corners) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      ctx.strokeStyle = 'rgba(255, 230, 109, 0.45)';
      ctx.lineWidth = 3;
      ctx.strokeRect(-14, -14, 28, 28);
      ctx.fillStyle = 'rgba(78, 205, 196, 0.5)';
      ctx.fillRect(-5, -5, 10, 10);
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cachedArenaMatTexture = tex;
  return tex;
}

function getTierBadgeTexture(label: string, bgColor: string, textColor: string): THREE.CanvasTexture {
  const key = `${label}:${bgColor}:${textColor}`;
  const existing = cachedTierBadgeTextures.get(key);
  if (existing) return existing;

  const w = 160;
  const h = 96;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, w, h);

    // Rounded pill background
    const r = 24;
    const x = 8;
    const y = 10;
    const pw = w - 16;
    const ph = h - 20;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + pw - r, y);
    ctx.quadraticCurveTo(x + pw, y, x + pw, y + r);
    ctx.lineTo(x + pw, y + ph - r);
    ctx.quadraticCurveTo(x + pw, y + ph, x + pw - r, y + ph);
    ctx.lineTo(x + r, y + ph);
    ctx.quadraticCurveTo(x, y + ph, x, y + ph - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();

    ctx.fillStyle = bgColor;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.stroke();

    ctx.font = '900 44px Fredoka, system-ui, sans-serif';
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w / 2, h / 2 + 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cachedTierBadgeTextures.set(key, tex);
  return tex;
}

function ActiveTurnSpotLight({
  activePlayerIndex,
  isPlaying,
  isVictory = false,
}: {
  activePlayerIndex: number;
  isPlaying: boolean;
  isVictory?: boolean;
}) {
  const lightRef = useRef<THREE.PointLight>(null);
  const playerColor = useMemo(
    () => new THREE.Color(activePlayerIndex === 0 ? '#FFE66D' : '#FF6B6B'),
    [activePlayerIndex],
  );
  const victoryColor = useMemo(() => new THREE.Color('#FFE66D'), []);

  useFrame((state, delta) => {
    if (!lightRef.current) return;
    const k = Math.min(1, delta * 4.5);
    const t = state.clock.getElapsedTime();
    if (isVictory) {
      // Reuse the single always-mounted point light to warmly illuminate the summit & crown
      // (zero runtime NUM_POINT_LIGHTS changes -> zero WebGL shader recompilation stalls!)
      lightRef.current.position.x = THREE.MathUtils.lerp(lightRef.current.position.x, 0, k);
      lightRef.current.position.y = THREE.MathUtils.lerp(lightRef.current.position.y, 2.6, k);
      lightRef.current.position.z = THREE.MathUtils.lerp(lightRef.current.position.z, -1.2, k);
      lightRef.current.intensity = THREE.MathUtils.lerp(
        lightRef.current.intensity,
        1.5 + Math.sin(t * 3.5) * 0.35,
        k,
      );
      lightRef.current.color.lerp(victoryColor, k);
      return;
    }
    const targetX = activePlayerIndex === 0 ? -1.0 : 1.0;
    const targetIntensity = isPlaying ? 0.52 + Math.sin(t * 3.0) * 0.12 : 0.12;
    lightRef.current.position.x = THREE.MathUtils.lerp(lightRef.current.position.x, targetX, k);
    lightRef.current.position.y = THREE.MathUtils.lerp(lightRef.current.position.y, 2.2, k);
    lightRef.current.position.z = THREE.MathUtils.lerp(lightRef.current.position.z, 0.25, k);
    lightRef.current.intensity = THREE.MathUtils.lerp(lightRef.current.intensity, targetIntensity, k);
    lightRef.current.color.lerp(playerColor, k);
  });

  return (
    <pointLight
      ref={lightRef}
      position={[0, 2.2, 0.25]}
      intensity={0.45}
      distance={6.0}
      decay={2}
      color="#FFE66D"
    />
  );
}

let cachedObsidianCircuitTexture: THREE.CanvasTexture | null = null;
const cachedObsidianLabelTextures = new Map<string, THREE.CanvasTexture>();

function getObsidianCircuitTexture(): THREE.CanvasTexture {
  if (cachedObsidianCircuitTexture) return cachedObsidianCircuitTexture;

  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);

    // Outer technical frame border (crisp silver-ice blueprint matching reference)
    ctx.strokeStyle = 'rgba(215, 238, 255, 0.42)';
    ctx.lineWidth = 3.5;
    ctx.strokeRect(40, 40, size - 80, size - 80);

    // Subtle secondary inset rail
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.24)';
    ctx.lineWidth = 2;
    ctx.strokeRect(66, 66, size - 132, size - 132);

    // Diagonal geometric facet lines radiating from center
    ctx.strokeStyle = 'rgba(215, 238, 255, 0.22)';
    ctx.lineWidth = 2.2;
    const drawLine = (x1: number, y1: number, x2: number, y2: number) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };
    const drawNode = (x: number, y: number, r = 5.5, fill = 'rgba(186, 230, 253, 0.62)') => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };

    drawLine(66, 190, 280, 404);
    drawLine(size - 66, 190, size - 280, 404);
    drawLine(66, size - 220, 240, size - 394);
    drawLine(size - 66, size - 220, size - 240, size - 394);
    drawLine(280, 66, 430, 216);
    drawLine(size - 280, 66, size - 430, 216);

    // Sleek orthogonal circuit traces toward deck area
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.34)';
    ctx.lineWidth = 2.4;
    drawLine(145, 560, 145, 825);
    drawLine(145, 825, 355, 825);
    drawNode(145, 560, 5.5);
    drawNode(355, 825, 5.5);

    drawLine(size - 145, 560, size - 145, 825);
    drawLine(size - 145, 825, size - 355, 825);
    drawNode(size - 145, 560, 5.5);
    drawNode(size - 355, 825, 5.5);

    // Central lane trace divider
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.32)';
    drawLine(512, 740, 512, 955);
    drawNode(512, 740, 5);

    // Subtle left-side etched diamond + L3 blueprint marker
    ctx.save();
    ctx.translate(152, 468);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = 'rgba(215, 238, 255, 0.34)';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(-22, -22, 44, 44);
    ctx.restore();
    ctx.font = '700 20px Plus Jakarta Sans, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(215, 238, 255, 0.36)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('L3', 152, 468);

    // Subtle corner diamond accents
    const corners: [number, number][] = [
      [112, 112],
      [size - 112, 112],
      [112, size - 112],
      [size - 112, size - 112],
    ];
    for (const [cx, cy] of corners) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(-12, -12, 24, 24);
      ctx.restore();
    }

    // Subtle side diamond ticks
    ctx.save();
    ctx.translate(112, 470);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = 'rgba(77, 238, 234, 0.28)';
    ctx.lineWidth = 2;
    ctx.strokeRect(-10, -10, 20, 20);
    ctx.restore();

    ctx.save();
    ctx.translate(size - 112, 470);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = 'rgba(77, 238, 234, 0.28)';
    ctx.lineWidth = 2;
    ctx.strokeRect(-10, -10, 20, 20);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cachedObsidianCircuitTexture = tex;
  return tex;
}

function getObsidianCornerLabelTexture(label: string): THREE.CanvasTexture {
  const existing = cachedObsidianLabelTextures.get(label);
  if (existing) return existing;

  const w = 128;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    ctx.font = '800 38px Plus Jakarta Sans, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(235, 252, 255, 0.88)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 12, h / 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cachedObsidianLabelTextures.set(label, tex);
  return tex;
}

const cachedGlowDiscTextures = new Map<string, THREE.CanvasTexture>();

function getSoftGlowDiscTexture(hexColor: string): THREE.CanvasTexture {
  const existing = cachedGlowDiscTextures.get(hexColor);
  if (existing) return existing;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, `${hexColor}CC`);
    grad.addColorStop(0.35, `${hexColor}66`);
    grad.addColorStop(0.7, `${hexColor}1F`);
    grad.addColorStop(1.0, `${hexColor}00`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedGlowDiscTextures.set(hexColor, tex);
  return tex;
}

let cachedSoftShadowTexture: THREE.CanvasTexture | null = null;
const cachedRectShadowTextures = new Map<string, THREE.CanvasTexture>();
let cachedRiserCreviceTexture: THREE.CanvasTexture | null = null;
const cachedRiserEtchedTextures = new Map<string, THREE.CanvasTexture>();

function getSoftShadowTexture(): THREE.CanvasTexture {
  if (cachedSoftShadowTexture) return cachedSoftShadowTexture;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 8, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, 'rgba(8, 10, 14, 0.88)');
    grad.addColorStop(0.32, 'rgba(8, 10, 14, 0.62)');
    grad.addColorStop(0.62, 'rgba(8, 10, 14, 0.24)');
    grad.addColorStop(0.86, 'rgba(8, 10, 14, 0.06)');
    grad.addColorStop(1.0, 'rgba(8, 10, 14, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  cachedSoftShadowTexture = tex;
  return tex;
}

// Normalized inner footprint ratios of getRectContactShadowTexture so planes can be
// sized directly from object width/depth (planeW = objW / ratio) with zero edge clipping.
const RECT_SHADOW_INNER_RATIO = {
  tight: 0.78, // pad = 28px on 256px -> 200/256 ≈ 0.781
  soft: 0.62,  // pad = 48px on 256px -> 160/256 ≈ 0.625
} as const;

function getRectContactShadowTexture(variant: 'tight' | 'soft' = 'soft'): THREE.CanvasTexture {
  const existing = cachedRectShadowTextures.get(variant);
  if (existing) return existing;

  const size = 256;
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

    const passes =
      variant === 'tight'
        ? [
            { pad: 24, radius: 14, blur: 10, alpha: 0.44 },
            { pad: 27, radius: 11, blur: 5, alpha: 0.6 },
            { pad: 29, radius: 9, blur: 2, alpha: 0.55 },
          ]
        : [
            { pad: 48, radius: 22, blur: 22, alpha: 0.36 },
            { pad: 44, radius: 18, blur: 14, alpha: 0.34 },
            { pad: 42, radius: 14, blur: 7, alpha: 0.24 },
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

    // Feather outer 10px margin smoothly to zero alpha so plane borders can never show a hard edge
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
  cachedRectShadowTextures.set(variant, tex);
  return tex;
}

function getRiserCreviceShadowTexture(): THREE.CanvasTexture {
  if (cachedRiserCreviceTexture) return cachedRiserCreviceTexture;
  const w = 64;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Dark ambient-occlusion seam tucked against the vertical riser (top) fading softly forward onto the tread
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, 'rgba(6, 10, 16, 0.5)');
    grad.addColorStop(0.24, 'rgba(6, 10, 16, 0.24)');
    grad.addColorStop(0.62, 'rgba(6, 10, 16, 0.06)');
    grad.addColorStop(1.0, 'rgba(6, 10, 16, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  cachedRiserCreviceTexture = tex;
  return tex;
}

function getRiserEtchedTexture(label: string, color: string): THREE.CanvasTexture {
  const key = `${label}:${color}`;
  const existing = cachedRiserEtchedTextures.get(key);
  if (existing) return existing;
  const w = 160;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    ctx.font = '800 34px Plus Jakarta Sans, system-ui, sans-serif';
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w / 2, h / 2 + 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cachedRiserEtchedTextures.set(key, tex);
  return tex;
}

function TableFrame({
  boardTheme = 'sunlit_wood',
}: {
  boardTheme?: BoardThemeId;
  accentColor?: string;
}) {
  const circuitTex = useMemo(
    () => (boardTheme === 'obsidian_glass' ? getObsidianCircuitTexture() : null),
    [boardTheme],
  );
  const corners: [number, number][] = useMemo(
    () => [
      [-3.02, -3.02],
      [3.02, -3.02],
      [-3.02, 3.02],
      [3.02, 3.02],
    ],
    [],
  );

  // Neo-Lounge / Obsidian Glass: smoked glass + crisp circuit blueprint + bright cyan LED edge rails
  if (boardTheme === 'obsidian_glass') {
    return (
      <group key="table-frame-obsidian" name="table-frame-obsidian">
        {circuitTex && (
          <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[5.9, 5.9]} />
            <meshBasicMaterial map={circuitTex} transparent depthWrite={false} />
          </mesh>
        )}

        {/* Soft teal stair-reflection pool on the smoked obsidian glass */}
        <mesh position={[0, 0.003, 0.4]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[3.9, 4.1]} />
          <meshBasicMaterial
            map={getSoftGlowDiscTexture('#2DD4BF')}
            transparent
            opacity={0.18}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>

        {/* Bright rounded-bevel glowing cyan LED edge rails */}
        <mesh position={[0, -0.068, -3.01]}>
          <boxGeometry args={[5.82, 0.04, 0.03]} />
          <meshStandardMaterial color="#5EEAD4" emissive="#38BDF8" emissiveIntensity={1.85} toneMapped={false} />
        </mesh>
        <mesh position={[0, -0.068, 3.01]}>
          <boxGeometry args={[5.82, 0.04, 0.03]} />
          <meshStandardMaterial color="#5EEAD4" emissive="#38BDF8" emissiveIntensity={1.85} toneMapped={false} />
        </mesh>
        <mesh position={[-3.01, -0.068, 0]}>
          <boxGeometry args={[0.03, 0.04, 5.82]} />
          <meshStandardMaterial color="#5EEAD4" emissive="#38BDF8" emissiveIntensity={1.85} toneMapped={false} />
        </mesh>
        <mesh position={[3.01, -0.068, 0]}>
          <boxGeometry args={[0.03, 0.04, 5.82]} />
          <meshStandardMaterial color="#5EEAD4" emissive="#38BDF8" emissiveIntensity={1.85} toneMapped={false} />
        </mesh>

        {/* Sleek satin-graphite upper bevel frame */}
        <RoundedBox args={[6.08, 0.044, 0.05]} radius={0.014} smoothness={2} position={[0, -0.01, -3.0]}>
          <meshStandardMaterial color="#2B3646" metalness={0.85} roughness={0.22} />
        </RoundedBox>
        <RoundedBox args={[6.08, 0.044, 0.05]} radius={0.014} smoothness={2} position={[0, -0.01, 3.0]}>
          <meshStandardMaterial color="#2B3646" metalness={0.85} roughness={0.22} />
        </RoundedBox>
        <RoundedBox args={[0.05, 0.044, 6.08]} radius={0.014} smoothness={2} position={[-3.0, -0.01, 0]}>
          <meshStandardMaterial color="#2B3646" metalness={0.85} roughness={0.22} />
        </RoundedBox>
        <RoundedBox args={[0.05, 0.044, 6.08]} radius={0.014} smoothness={2} position={[3.0, -0.01, 0]}>
          <meshStandardMaterial color="#2B3646" metalness={0.85} roughness={0.22} />
        </RoundedBox>

        {/* Rounded metallic corner caps */}
        {corners.map(([cx, cz], i) => (
          <mesh key={i} position={[cx, -0.045, cz]}>
            <cylinderGeometry args={[0.075, 0.075, 0.13, 12]} />
            <meshStandardMaterial color="#334155" metalness={0.85} roughness={0.22} />
          </mesh>
        ))}
      </group>
    );
  }

  // Crisp Modern Toybox: soft-touch mint bumper rails + butter-yellow corner studs
  if (boardTheme === 'toybox_bright') {
    return (
      <group key="table-frame-toybox" name="table-frame-toybox">
        <RoundedBox args={[6.18, 0.14, 0.12]} radius={0.045} smoothness={3} position={[0, -0.04, -3.02]} castShadow receiveShadow>
          <meshStandardMaterial color="#4ECDC4" roughness={0.58} metalness={0.0} />
        </RoundedBox>
        <RoundedBox args={[6.18, 0.14, 0.12]} radius={0.045} smoothness={3} position={[0, -0.04, 3.02]} castShadow receiveShadow>
          <meshStandardMaterial color="#4ECDC4" roughness={0.58} metalness={0.0} />
        </RoundedBox>
        <RoundedBox args={[0.12, 0.14, 6.18]} radius={0.045} smoothness={3} position={[-3.02, -0.04, 0]} castShadow receiveShadow>
          <meshStandardMaterial color="#4ECDC4" roughness={0.58} metalness={0.0} />
        </RoundedBox>
        <RoundedBox args={[0.12, 0.14, 6.18]} radius={0.045} smoothness={3} position={[3.02, -0.04, 0]} castShadow receiveShadow>
          <meshStandardMaterial color="#4ECDC4" roughness={0.58} metalness={0.0} />
        </RoundedBox>

        {corners.map(([cx, cz], i) => (
          <mesh key={i} position={[cx, 0.0, cz]} castShadow receiveShadow>
            <cylinderGeometry args={[0.11, 0.11, 0.18, 16]} />
            <meshStandardMaterial color="#FFE66D" roughness={0.55} metalness={0.0} />
          </mesh>
        ))}
      </group>
    );
  }

  // Tactile Boutique Tabletop (sunlit_wood & classic_wood): raised oiled walnut lip + slim brass inner inlay
  return (
    <group key="table-frame-walnut" name="table-frame-walnut">
      {/* Raised mitered matte oiled walnut rim (+0.03 above board surface) */}
      <RoundedBox args={[6.16, 0.14, 0.12]} radius={0.024} smoothness={2} position={[0, -0.04, -3.02]} castShadow receiveShadow>
        <meshStandardMaterial color="#3B1E12" roughness={0.78} metalness={0.04} />
      </RoundedBox>
      <RoundedBox args={[6.16, 0.14, 0.12]} radius={0.024} smoothness={2} position={[0, -0.04, 3.02]} castShadow receiveShadow>
        <meshStandardMaterial color="#3B1E12" roughness={0.78} metalness={0.04} />
      </RoundedBox>
      <RoundedBox args={[0.12, 0.14, 6.16]} radius={0.024} smoothness={2} position={[-3.02, -0.04, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#3B1E12" roughness={0.78} metalness={0.04} />
      </RoundedBox>
      <RoundedBox args={[0.12, 0.14, 6.16]} radius={0.024} smoothness={2} position={[3.02, -0.04, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#3B1E12" roughness={0.78} metalness={0.04} />
      </RoundedBox>

      {/* Slim brushed-brass inner accent inlay */}
      <mesh position={[0, 0.004, -2.94]}>
        <boxGeometry args={[5.9, 0.012, 0.024]} />
        <meshStandardMaterial color="#C8A24A" metalness={0.78} roughness={0.34} />
      </mesh>
      <mesh position={[0, 0.004, 2.94]}>
        <boxGeometry args={[5.9, 0.012, 0.024]} />
        <meshStandardMaterial color="#C8A24A" metalness={0.78} roughness={0.34} />
      </mesh>
      <mesh position={[-2.94, 0.004, 0]}>
        <boxGeometry args={[0.024, 0.012, 5.9]} />
        <meshStandardMaterial color="#C8A24A" metalness={0.78} roughness={0.34} />
      </mesh>
      <mesh position={[2.94, 0.004, 0]}>
        <boxGeometry args={[0.024, 0.012, 5.9]} />
        <meshStandardMaterial color="#C8A24A" metalness={0.78} roughness={0.34} />
      </mesh>

      {/* Subtle brass corner pins */}
      {corners.map(([cx, cz], i) => (
        <mesh key={i} position={[cx, 0.02, cz]} castShadow receiveShadow>
          <cylinderGeometry args={[0.055, 0.06, 0.06, 12]} />
          <meshStandardMaterial color="#D4AF37" metalness={0.82} roughness={0.28} />
        </mesh>
      ))}
    </group>
  );
}

function TierRiserStrip({
  width,
  z,
  y,
  occupied,
  activeColor,
  isExtra = false,
}: {
  width: number;
  z: number;
  y: number;
  occupied: boolean;
  activeColor: string | null;
  isExtra?: boolean;
}) {
  const matRef = useRef<THREE.MeshStandardMaterial>(null);

  useFrame((state) => {
    if (!matRef.current) return;
    const pulse = activeColor ? 1.15 + Math.sin(state.clock.getElapsedTime() * 4.2) * 0.35 : 0;
    matRef.current.emissiveIntensity = activeColor ? pulse : occupied ? 0.8 : 0.28;
  });

  const stripColor = activeColor || (isExtra ? '#D8B4FE' : '#B4F0EC');

  return (
    <mesh position={[0, y, z]}>
      <boxGeometry args={[width, 0.04, 0.025]} />
      <meshStandardMaterial
        ref={matRef}
        color={stripColor}
        emissive={stripColor}
        emissiveIntensity={occupied ? 0.8 : 0.28}
        roughness={0.25}
        toneMapped={false}
      />
    </mesh>
  );
}

function SummitTrophy({
  position,
  isVictory,
}: {
  position: [number, number, number];
  isVictory: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const haloRef = useRef<THREE.Mesh>(null);
  const gemMatRef = useRef<THREE.MeshPhysicalMaterial>(null);

  useFrame((state, delta) => {
    const t = state.clock.getElapsedTime();
    const spin = isVictory ? 2.6 : 0.85;
    if (groupRef.current) {
      groupRef.current.position.y = position[1] + Math.sin(t * (isVictory ? 4.2 : 2.1)) * (isVictory ? 0.14 : 0.07);
      groupRef.current.rotation.y += delta * spin;
    }
    if (haloRef.current) {
      haloRef.current.rotation.z -= delta * spin * 0.9;
      haloRef.current.rotation.x = Math.PI / 2.6 + Math.sin(t * 1.4) * 0.22;
    }
    if (gemMatRef.current) {
      gemMatRef.current.emissiveIntensity = isVictory
        ? 0.95 + Math.sin(t * 7.0) * 0.35
        : 0.45 + Math.sin(t * 2.5) * 0.12;
    }
  });

  return (
    <group ref={groupRef} position={position} name="summit-trophy">
      {/* Playful golden diamond summit star */}
      <mesh scale={[1, 1.38, 1]} castShadow>
        <octahedronGeometry args={[0.17, 0]} />
        <meshPhysicalMaterial
          ref={gemMatRef}
          color="#FFE66D"
          emissive="#F5B700"
          emissiveIntensity={0.45}
          metalness={0.82}
          roughness={0.14}
          clearcoat={1.0}
          clearcoatRoughness={0.08}
        />
      </mesh>
      {/* Delicate tilting mini-halo ring */}
      <mesh ref={haloRef} rotation={[Math.PI / 2.6, 0, 0]}>
        <torusGeometry args={[0.3, 0.018, 10, 40]} />
        <meshBasicMaterial color="#FFF3B0" transparent opacity={0.85} toneMapped={false} />
      </mesh>
    </group>
  );
}

function LandingPad({
  x,
  y,
  z,
  accentColor,
  isOccupied,
  isActiveOccupied,
}: {
  x: number;
  y: number;
  z: number;
  accentColor: string;
  isOccupied: boolean;
  isActiveOccupied: boolean;
}) {
  const ringRef = useRef<THREE.MeshBasicMaterial>(null);

  useFrame((state) => {
    if (!ringRef.current) return;
    if (isActiveOccupied) {
      ringRef.current.opacity = 0.65 + Math.sin(state.clock.getElapsedTime() * 4.5) * 0.28;
    } else {
      ringRef.current.opacity = isOccupied ? 0.52 : 0.22;
    }
  });

  return (
    <group position={[x, y, z]}>
      {/* Subtle dark recessed pad disc */}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.26, 28]} />
        <meshStandardMaterial color="#0F1C28" roughness={0.65} metalness={0.25} transparent opacity={0.32} />
      </mesh>
      {/* Glowing perimeter ring */}
      <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.23, 0.275, 28]} />
        <meshBasicMaterial
          ref={ringRef}
          color={accentColor}
          transparent
          opacity={0.22}
          toneMapped={false}
        />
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
  isVictory = false,
  boardTheme = 'sunlit_wood',
  graphicsProfile,
  onCollision,
  onPieceLanded,
}: {
  board: number[];
  slopes?: [boolean, boolean];
  isFrozen?: [boolean, boolean];
  extraSteps?: [number, number];
  activePlayerIndex?: number;
  isVictory?: boolean;
  boardTheme?: BoardThemeId;
  graphicsProfile: GraphicsProfile;
  onCollision?: () => void;
  onPieceLanded?: (playerIndex: number, pos: [number, number, number]) => void;
}) {
  const stepHeight = 0.3;
  const stepDepth = 0.8;
  const stepWidth = 3;
  const isObsidian = boardTheme === 'obsidian_glass';
  const isToybox = boardTheme === 'toybox_bright';
  const isWoodBoutique = boardTheme === 'sunlit_wood' || boardTheme === 'classic_wood';
  const shadowTex = useMemo(() => getSoftShadowTexture(), []);
  const rectShadowSoft = useMemo(() => getRectContactShadowTexture('soft'), []);
  const rectShadowTight = useMemo(() => getRectContactShadowTexture('tight'), []);
  const riserCreviceTex = useMemo(() => getRiserCreviceShadowTexture(), []);

  const sageWoodColors = ['#4EA89E', '#5BB9AE', '#6EC8BE', '#54B2A8'];
  const toyboxColors = ['#4ECDC4', '#5CD7CE', '#74E3DB', '#45C4BB'];

  const riserLabels = useMemo(
    () =>
      isObsidian
        ? []
        : [
            getRiserEtchedTexture('L1', isToybox ? 'rgba(20, 62, 62, 0.7)' : 'rgba(255, 255, 255, 0.62)'),
            getRiserEtchedTexture('L2', isToybox ? 'rgba(20, 62, 62, 0.7)' : 'rgba(255, 255, 255, 0.62)'),
            getRiserEtchedTexture('L3', isToybox ? 'rgba(20, 62, 62, 0.7)' : 'rgba(255, 255, 255, 0.62)'),
            getRiserEtchedTexture('L4', isToybox ? 'rgba(20, 62, 62, 0.78)' : 'rgba(255, 243, 196, 0.85)'),
          ],
    [isObsidian, isToybox],
  );

  const obsLabels = useMemo(
    () =>
      isObsidian
        ? [
            getObsidianCornerLabelTexture('L1'),
            getObsidianCornerLabelTexture('L2'),
            getObsidianCornerLabelTexture('L3'),
            getObsidianCornerLabelTexture('L4'),
          ]
        : [],
    [isObsidian],
  );

  const generateSteps = (playerIdx: number) => {
    if (extraSteps[playerIdx] <= 0) return null;
    const xOffset = playerIdx === 0 ? -0.775 : 0.775;
    const width = 1.45;
    const playerColor = playerIdx === 0 ? '#FFE66D' : '#FF6B6B';

    return Array.from({ length: extraSteps[playerIdx] }).map((_, i) => {
      const stepIdx = 4 + i;
      const h = stepHeight * (stepIdx + 1);
      const yCenter = h / 2;
      const z = 1.0 - stepIdx * stepDepth;
      const isOccupied = board[playerIdx] === stepIdx;
      const isActiveOccupied = isOccupied && activePlayerIndex === playerIdx;
      const extraLabel = getRiserEtchedTexture(`L${stepIdx + 1}`, 'rgba(255, 255, 255, 0.75)');

      const extraSoftW = (width + 0.08) / RECT_SHADOW_INNER_RATIO.soft;
      const extraSoftD = (stepDepth * 0.95 + 0.08) / RECT_SHADOW_INNER_RATIO.soft;
      const extraTightW = (width + 0.04) / RECT_SHADOW_INNER_RATIO.tight;
      const extraTightD = (stepDepth * 0.95 + 0.04) / RECT_SHADOW_INNER_RATIO.tight;
      // Keep rear extra steps' AO strictly inside the 6x6 table inner rim (z >= -2.90)
      const maxRearExtent = Math.max(0.1, z - (-2.9));
      const clampedSoftD = Math.min(extraSoftD, maxRearExtent * 2);
      const clampedTightD = Math.min(extraTightD, maxRearExtent * 2);

      return (
        <group key={`extra-${playerIdx}-${stepIdx}`} position={[xOffset, 0, z]}>
          {/* Grounding contact AO beneath bonus extra step */}
          <mesh position={[-0.03, 0.0025, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[extraSoftW, clampedSoftD]} />
            <meshBasicMaterial
              map={rectShadowSoft}
              transparent
              opacity={isObsidian ? 0.62 : isToybox ? 0.36 : 0.48}
              depthWrite={false}
              polygonOffset
              polygonOffsetFactor={-1}
            />
          </mesh>
          <mesh position={[0, 0.0035, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[extraTightW, clampedTightD]} />
            <meshBasicMaterial
              map={rectShadowTight}
              transparent
              opacity={isObsidian ? 0.68 : isToybox ? 0.42 : 0.56}
              depthWrite={false}
              polygonOffset
              polygonOffsetFactor={-2}
            />
          </mesh>
          <RoundedBox
            args={[width, h, stepDepth * 0.95]}
            radius={0.05}
            smoothness={graphicsProfile.roundedBoxSmoothness}
            receiveShadow
            castShadow
            position={[0, yCenter, 0]}
          >
            {isObsidian ? (
              <meshPhysicalMaterial
                key="extra-obsidian"
                color="#A78BFA"
                transparent
                opacity={0.82}
                depthWrite
                roughness={0.14}
                metalness={0.08}
                clearcoat={1.0}
                clearcoatRoughness={0.08}
                emissive="#7C3AED"
                emissiveIntensity={0.2}
              />
            ) : (
              <meshPhysicalMaterial
                key={`extra-${boardTheme}`}
                color={EXTRA_TIER_COLOR}
                transparent={false}
                opacity={1}
                roughness={isToybox ? 0.64 : 0.54}
                metalness={0.04}
                clearcoat={graphicsProfile.useClearcoat ? (isToybox ? 0.06 : 0.14) : 0}
                clearcoatRoughness={0.52}
                envMapIntensity={0.55}
              />
            )}
          </RoundedBox>
          <mesh position={[0, h - 0.14, stepDepth * 0.478]}>
            <planeGeometry args={[0.4, 0.16]} />
            <meshBasicMaterial map={extraLabel} transparent depthWrite={false} />
          </mesh>
          {!isObsidian && (
            <LandingPad
              x={0}
              y={h + 0.004}
              z={0}
              accentColor={playerColor}
              isOccupied={isOccupied}
              isActiveOccupied={isActiveOccupied}
            />
          )}
        </group>
      );
    });
  };

  // Staircase footprint is 3.00 wide x 3.16 deep (z in [-1.78, +1.38], center z = -0.20)
  const stairTightW = (stepWidth + 0.08) / RECT_SHADOW_INNER_RATIO.tight;
  const stairTightD = (3.16 + 0.08) / RECT_SHADOW_INNER_RATIO.tight;
  const stairSoftW = (stepWidth + 0.14) / RECT_SHADOW_INNER_RATIO.soft;
  const stairSoftD = (3.16 + 0.14) / RECT_SHADOW_INNER_RATIO.soft;

  return (
    <group position={[0, 0, 0]}>
      {/* Two-layer calibrated rectangular contact AO grounding the staircase flush onto the tabletop */}
      <mesh position={[-0.06, 0.0025, -0.24]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[stairSoftW, stairSoftD]} />
        <meshBasicMaterial
          map={rectShadowSoft}
          transparent
          opacity={isObsidian ? 0.68 : isToybox ? 0.42 : 0.58}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
        />
      </mesh>
      <mesh position={[-0.02, 0.0035, -0.21]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[stairTightW, stairTightD]} />
        <meshBasicMaterial
          map={rectShadowTight}
          transparent
          opacity={isObsidian ? 0.72 : isToybox ? 0.48 : 0.68}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
        />
      </mesh>

      {Array.from({ length: 4 }).map((_, idx) => {
        const h = stepHeight * (idx + 1);
        const yCenter = h / 2;
        const z = 1.0 - idx * stepDepth;
        const isSummit = idx === 3;
        const p0OnTier = board[0] === idx;
        const p1OnTier = board[1] === idx;

        return (
          <group key={idx} position={[0, 0, z]}>
            <RoundedBox
              args={[stepWidth, h, stepDepth * 0.95]}
              radius={0.055}
              smoothness={graphicsProfile.roundedBoxSmoothness}
              receiveShadow
              castShadow
              position={[0, yCenter, 0]}
            >
              {isObsidian ? (
                <meshPhysicalMaterial
                  key="step-obsidian"
                  color="#7AEAE8"
                  transparent
                  opacity={0.76}
                  depthWrite
                  roughness={0.2}
                  metalness={0.04}
                  clearcoat={1.0}
                  clearcoatRoughness={0.1}
                  emissive="#147A82"
                  emissiveIntensity={0.22}
                />
              ) : isToybox ? (
                <meshPhysicalMaterial
                  key="step-toybox"
                  color={toyboxColors[idx]}
                  transparent={false}
                  opacity={1}
                  roughness={0.64}
                  metalness={0.0}
                  clearcoat={graphicsProfile.useClearcoat ? 0.06 : 0}
                  clearcoatRoughness={0.55}
                  envMapIntensity={0.5}
                />
              ) : (
                <meshPhysicalMaterial
                  key="step-wood"
                  color={sageWoodColors[idx]}
                  transparent={false}
                  opacity={1}
                  roughness={0.54}
                  metalness={0.04}
                  clearcoat={graphicsProfile.useClearcoat ? 0.14 : 0}
                  clearcoatRoughness={0.52}
                  envMapIntensity={0.55}
                />
              )}
            </RoundedBox>

            {/* Subtle step-to-riser ambient occlusion crease where the next tier meets this tread */}
            {!isSummit && (
              <mesh
                position={[0, h + 0.003, -stepDepth * 0.35]}
                rotation={[-Math.PI / 2, 0, 0]}
              >
                <planeGeometry args={[stepWidth - 0.08, 0.22]} />
                <meshBasicMaterial
                  map={riserCreviceTex}
                  transparent
                  opacity={isObsidian ? 0.55 : isToybox ? 0.34 : 0.46}
                  depthWrite={false}
                  polygonOffset
                  polygonOffsetFactor={-1}
                />
              </mesh>
            )}

            {/* Distinct summit top trim (brushed brass for wood, butter yellow for toybox, gold LED for obsidian) */}
            {isSummit && (
              <group position={[0, h - 0.015, 0]}>
                <mesh position={[0, 0, stepDepth * 0.45]}>
                  <boxGeometry args={[stepWidth - 0.04, isObsidian ? 0.032 : 0.04, isObsidian ? 0.035 : 0.05]} />
                  <meshStandardMaterial
                    color={isToybox ? '#FFE66D' : isObsidian ? '#FBBF24' : '#C8A24A'}
                    metalness={isToybox ? 0.05 : 0.82}
                    roughness={isToybox ? 0.52 : isObsidian ? 0.18 : 0.3}
                    emissive={isObsidian ? '#FBBF24' : '#000000'}
                    emissiveIntensity={isObsidian ? 0.45 : 0}
                  />
                </mesh>
                <mesh position={[0, 0, -stepDepth * 0.45]}>
                  <boxGeometry args={[stepWidth - 0.04, isObsidian ? 0.032 : 0.04, isObsidian ? 0.035 : 0.05]} />
                  <meshStandardMaterial
                    color={isToybox ? '#FFE66D' : isObsidian ? '#FBBF24' : '#C8A24A'}
                    metalness={isToybox ? 0.05 : 0.82}
                    roughness={isToybox ? 0.52 : isObsidian ? 0.18 : 0.3}
                    emissive={isObsidian ? '#FBBF24' : '#000000'}
                    emissiveIntensity={isObsidian ? 0.45 : 0}
                  />
                </mesh>
                <mesh position={[-stepWidth / 2 + 0.025, 0, 0]}>
                  <boxGeometry args={[isObsidian ? 0.035 : 0.05, isObsidian ? 0.032 : 0.04, stepDepth * 0.9]} />
                  <meshStandardMaterial
                    color={isToybox ? '#FFE66D' : isObsidian ? '#FBBF24' : '#C8A24A'}
                    metalness={isToybox ? 0.05 : 0.82}
                    roughness={isToybox ? 0.52 : isObsidian ? 0.18 : 0.3}
                    emissive={isObsidian ? '#FBBF24' : '#000000'}
                    emissiveIntensity={isObsidian ? 0.45 : 0}
                  />
                </mesh>
                <mesh position={[stepWidth / 2 - 0.025, 0, 0]}>
                  <boxGeometry args={[isObsidian ? 0.035 : 0.05, isObsidian ? 0.032 : 0.04, stepDepth * 0.9]} />
                  <meshStandardMaterial
                    color={isToybox ? '#FFE66D' : isObsidian ? '#FBBF24' : '#C8A24A'}
                    metalness={isToybox ? 0.05 : 0.82}
                    roughness={isToybox ? 0.52 : isObsidian ? 0.18 : 0.3}
                    emissive={isObsidian ? '#FBBF24' : '#000000'}
                    emissiveIntensity={isObsidian ? 0.45 : 0}
                  />
                </mesh>
              </group>
            )}

            {isObsidian ? (
              <>
                {/* Ultra-thin frosted glass top-front bevel highlight (exclusive gold trim sits on L4) */}
                {!isSummit && (
                  <mesh position={[0, h - 0.014, stepDepth * 0.458]}>
                    <boxGeometry args={[stepWidth - 0.08, 0.014, 0.018]} />
                    <meshBasicMaterial color="#B4F8F6" transparent opacity={0.55} />
                  </mesh>
                )}
                <mesh
                  position={[-stepWidth / 2 + 0.28, h + 0.006, stepDepth * 0.26]}
                  rotation={[-Math.PI / 2, 0, 0]}
                >
                  <planeGeometry args={[0.38, 0.19]} />
                  <meshBasicMaterial map={obsLabels[idx]} transparent depthWrite={false} />
                </mesh>
              </>
            ) : (
              <>
                {/* Etched minimalist L1–L4 marker directly on the front vertical riser */}
                <mesh position={[0, h - 0.145, stepDepth * 0.478]}>
                  <planeGeometry args={[0.42, 0.17]} />
                  <meshBasicMaterial map={riserLabels[idx]} transparent depthWrite={false} />
                </mesh>

                {/* Subtle low-profile wood/matte lane divider */}
                {isWoodBoutique && (
                  <mesh position={[0, h + 0.008, -0.02]}>
                    <boxGeometry args={[0.04, 0.014, stepDepth * 0.58]} />
                    <meshStandardMaterial
                      color={isSummit ? '#C8A24A' : '#356D68'}
                      metalness={isSummit ? 0.72 : 0.05}
                      roughness={isSummit ? 0.34 : 0.6}
                    />
                  </mesh>
                )}

                <LandingPad
                  x={-0.8}
                  y={h + 0.004}
                  z={0}
                  accentColor={isToybox ? '#EAB308' : '#FFE66D'}
                  isOccupied={p0OnTier}
                  isActiveOccupied={p0OnTier && activePlayerIndex === 0}
                />
                <LandingPad
                  x={0.8}
                  y={h + 0.004}
                  z={0}
                  accentColor="#FF6B6B"
                  isOccupied={p1OnTier}
                  isActiveOccupied={p1OnTier && activePlayerIndex === 1}
                />
              </>
            )}
          </group>
        );
      })}

      {/* Unified lane-spanning 3D slide chutes */}
      {slopes[0] && (
        <LaneSlideRamp
          key="slide-lane-0"
          x={-0.8}
          topTier={3 + extraSteps[0]}
          boardTheme={boardTheme}
        />
      )}
      {slopes[1] && (
        <LaneSlideRamp
          key="slide-lane-1"
          x={0.8}
          topTier={3 + extraSteps[1]}
          boardTheme={boardTheme}
        />
      )}

      {/* Pre-warmed golden Victory Crown spectacle (visible only on finish -> 0ms compile spike!) */}
      <VictoryCrownSpectacle
        position={[0, stepHeight * 4 + 1.05, 1.0 - 3 * stepDepth]}
        active={isVictory}
        particleScale={graphicsProfile.stardustScale}
      />
      {!isVictory && isToybox && (
        <SummitTrophy
          position={[0, stepHeight * 4 + 0.58, 1.0 - 3 * stepDepth]}
          isVictory={false}
        />
      )}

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
            isObsidian={isObsidian}
            boardTheme={boardTheme}
            maxDustPuffs={graphicsProfile.maxDustPuffs}
            shadowTex={shadowTex}
            onCollision={onCollision}
            onLanded={(pos) => onPieceLanded?.(pIdx, pos)}
          />
        );
      })}
    </group>
  );
}

const MAX_DUST_PUFFS = 160;
const MAX_SLIDE_SPARKS = 32;

const DUST_PALETTES: Record<BoardThemeId, readonly string[]> = {
  sunlit_wood: ['#F7F0E4', '#EFE4D2', '#E3D5BD', '#FFFDF8'],
  classic_wood: ['#F7F0E4', '#EFE4D2', '#E3D5BD', '#FFFDF8'],
  toybox_bright: ['#FFFFFF', '#F3F7F6', '#E5EFEF', '#FAF6EE'],
  obsidian_glass: ['#E2E8F0', '#BAE6FD', '#F1F5F9', '#CBD5E1'],
};

interface DustPuff {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxLife: number;
  startSize: number;
  endSize: number;
  maxAlpha: number;
  rot: number;
  rotSpeed: number;
  seed: number;
  color: string;
}

interface SlideSpark {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxLife: number;
  size: number;
  color: string;
}

const DUST_VERTEX_SHADER = /* glsl */ `
  attribute float aAlpha;
  attribute vec3 aTint;
  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vTint;

  void main() {
    vUv = uv;
    vAlpha = aAlpha;
    vTint = aTint;
    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const DUST_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uMap;
  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vTint;

  void main() {
    vec4 texel = texture2D(uMap, vUv);
    float alpha = texel.a * vAlpha;
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(vTint * texel.rgb, alpha);
    #include <colorspace_fragment>
  }
`;

function Piece({
  piece,
  yPos,
  x,
  z,
  isActive = false,
  isFrozen = false,
  isSloping = false,
  isObsidian = false,
  boardTheme = 'sunlit_wood',
  maxDustPuffs = MAX_DUST_PUFFS,
  shadowTex,
  onCollision,
  onLanded,
}: {
  piece: number;
  yPos: number;
  x: number;
  z: number;
  isActive?: boolean;
  isFrozen?: boolean;
  isSloping?: boolean;
  isObsidian?: boolean;
  boardTheme?: BoardThemeId;
  maxDustPuffs?: number;
  shadowTex?: THREE.CanvasTexture;
  onCollision?: () => void;
  onLanded?: (pos: [number, number, number]) => void;
}) {
  const ref = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const shadowGroupRef = useRef<THREE.Group>(null);
  const shadowCoreMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const shadowSoftMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const beaconRef = useRef<THREE.Mesh>(null);
  const rippleRef = useRef<THREE.Mesh>(null);
  const rippleStartRef = useRef<number | null>(null);
  const dustMeshRef = useRef<THREE.InstancedMesh>(null);
  const dustGeoRef = useRef<THREE.PlaneGeometry>(null);
  const sparksMeshRef = useRef<THREE.InstancedMesh>(null);
  const collidedRef = useRef(false);

  const dustArrayRef = useRef<DustPuff[]>([]);
  const sparkArrayRef = useRef<SlideSpark[]>([]);
  const particleDummy = useMemo(() => new THREE.Object3D(), []);
  const particleColor = useMemo(() => new THREE.Color(), []);
  const activeEmissiveColor = useMemo(
    () => new THREE.Color(piece === 1 ? '#FFE66D' : '#FF6B6B'),
    [piece],
  );
  const dustTex = useMemo(() => getDustPuffTexture(), []);

  const { dustMaterial, alphaAttr, tintAttr } = useMemo(() => {
    const aArray = new Float32Array(MAX_DUST_PUFFS);
    const tArray = new Float32Array(MAX_DUST_PUFFS * 3);
    const aAttr = new THREE.InstancedBufferAttribute(aArray, 1);
    const tAttr = new THREE.InstancedBufferAttribute(tArray, 3);
    aAttr.setUsage(THREE.DynamicDrawUsage);
    tAttr.setUsage(THREE.DynamicDrawUsage);

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: dustTex },
      },
      vertexShader: DUST_VERTEX_SHADER,
      fragmentShader: DUST_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    return { dustMaterial: mat, alphaAttr: aAttr, tintAttr: tAttr };
  }, [dustTex]);

  useEffect(() => {
    const geo = dustGeoRef.current;
    if (!geo) return;
    geo.setAttribute('aAlpha', alphaAttr);
    geo.setAttribute('aTint', tintAttr);
    return () => {
      geo.deleteAttribute('aAlpha');
      geo.deleteAttribute('aTint');
      dustMaterial.dispose();
    };
  }, [alphaAttr, tintAttr, dustMaterial]);

  const initialPosRef = useRef<[number, number, number]>([x, yPos + 0.01, z]);

  const anim = useRef({
    active: false,
    start: new THREE.Vector3(x, yPos + 0.01, z),
    end: new THREE.Vector3(x, yPos + 0.01, z),
    startTime: 0,
    isSlideAnimation: false,
    slideDuration: 1.0,
    slideSoundPlayed: false,
    exitBurstDone: false,
    dustCarry: 0,
  });

  const spawnDustPuff = (
    px: number,
    py: number,
    pz: number,
    vx: number,
    vy: number,
    vz: number,
    startSize: number,
    endSize: number,
    maxLife: number,
    maxAlpha: number,
  ) => {
    const list = dustArrayRef.current;
    if (list.length >= Math.min(maxDustPuffs, MAX_DUST_PUFFS)) return;
    const palette = DUST_PALETTES[boardTheme];
    list.push({
      pos: new THREE.Vector3(px, Math.max(0.03, py), pz),
      vel: new THREE.Vector3(vx, vy, vz),
      age: 0,
      maxLife,
      startSize,
      endSize,
      maxAlpha,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 2.4,
      seed: Math.random() * 100,
      color: palette[Math.floor(Math.random() * palette.length)],
    });
  };

  useEffect(() => {
    if (anim.current.end.z !== z || anim.current.end.y !== yPos + 0.01) {
      // Read the prior committed target if ref was already moved or inactive, so
      // downward slide transitions never lose their starting step height.
      const prevEnd = anim.current.end.clone();
      const startPos =
        anim.current.active && ref.current ? ref.current.position.clone() : prevEnd;
      const endPos = new THREE.Vector3(x, yPos + 0.01, z);
      const isDownward = startPos.y > endPos.y + 0.05;
      const isSlideAnimation = isDownward && isSloping;
      const zDist = Math.max(0.45, SLIDE_EXIT_Z - startPos.z);
      const slideDuration = THREE.MathUtils.clamp(0.48 + Math.sqrt(zDist) * 0.48, 0.75, 1.32);

      anim.current = {
        active: true,
        start: startPos,
        end: endPos,
        startTime: performance.now(),
        isSlideAnimation,
        slideDuration,
        slideSoundPlayed: false,
        exitBurstDone: false,
        dustCarry: 0,
      };

      collidedRef.current = false;
    }
  }, [x, yPos, z, isSloping]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const skidDuration = 0.62;
    const returnDuration = 0.62;

    if (ref.current && meshRef.current) {
      if (anim.current.active) {
        const now = performance.now();
        const elapsed = (now - anim.current.startTime) / 1000.0;

        if (anim.current.isSlideAnimation) {
          const startPos = anim.current.start;
          const endPos = anim.current.end;
          const tAppearEnd = SLIDE_APPEAR_DURATION;
          const tSlideEnd = tAppearEnd + anim.current.slideDuration;
          const tSkidEnd = tSlideEnd + skidDuration;
          const totalDuration = tSkidEnd + returnDuration;

          if (elapsed < tAppearEnd) {
            // Phase 1: Ramp rises cleanly beneath counter; counter lifts & pitches to exact slope angle
            const riseT = Math.min(elapsed / tAppearEnd, 1.0);
            const easeRise = 1 - Math.pow(1 - riseT, 3);
            const tiltEase = THREE.MathUtils.smoothstep(riseT, 0.06, 0.92);
            const slip = Math.pow(Math.max(0, (riseT - 0.78) / 0.22), 2) * 0.06;
            const currZ = startPos.z + slip;
            const currY = THREE.MathUtils.lerp(
              startPos.y,
              getSlideTopY(currZ) + PIECE_SLIDE_SURFACE_OFFSET,
              easeRise,
            );

            ref.current.position.set(startPos.x, currY, currZ);
            meshRef.current.rotation.set(-Math.PI / 2 + SLIDE_SLOPE_ANGLE * tiltEase, 0, 0);

            if (shadowGroupRef.current) {
              shadowGroupRef.current.visible = true;
              shadowGroupRef.current.rotation.x = SLIDE_SLOPE_ANGLE * tiltEase;
              shadowGroupRef.current.position.y = -0.002;
              shadowGroupRef.current.scale.set(1, 1, 1);
            }

            if (riseT >= 0.8 && !anim.current.slideSoundPlayed) {
              anim.current.slideSoundPlayed = true;
              soundEngine.play('slide');
            }

            // Gentle static-friction break-loose puffs as counter begins tilting & slipping
            if (riseT > 0.72) {
              anim.current.dustCarry += dt * 14;
              while (anim.current.dustCarry >= 1) {
                anim.current.dustCarry -= 1;
                const trailZ = currZ - 0.14;
                spawnDustPuff(
                  startPos.x + (Math.random() - 0.5) * 0.28,
                  getSlideTopY(trailZ) + 0.03,
                  trailZ,
                  (Math.random() - 0.5) * 0.22,
                  0.14 + Math.random() * 0.18,
                  -0.18 - Math.random() * 0.22,
                  0.07 + Math.random() * 0.03,
                  0.24 + Math.random() * 0.08,
                  0.58 + Math.random() * 0.24,
                  0.38 + Math.random() * 0.12,
                );
              }
            }
          } else if (elapsed < tSlideEnd) {
            // Phase 2: Gravity-accelerated descent locked mathematically onto the chute surface
            const tSlide = Math.min((elapsed - tAppearEnd) / anim.current.slideDuration, 1.0);
            const easeSlide = Math.pow(tSlide, 2.05);
            const slideStartZ = startPos.z + 0.06;
            const currZ = THREE.MathUtils.lerp(slideStartZ, SLIDE_EXIT_Z, easeSlide);
            const currY = getSlideTopY(currZ) + PIECE_SLIDE_SURFACE_OFFSET;
            const wobble = Math.sin(tSlide * 18) * tSlide;
            const currX = startPos.x + wobble * 0.022;

            ref.current.position.set(currX, currY, currZ);
            // Default XYZ Euler order applies R_z yaw wobble flat on the chute FIRST, then R_x slope pitch
            meshRef.current.rotation.set(
              -Math.PI / 2 + SLIDE_SLOPE_ANGLE + Math.sin(tSlide * 38) * 0.012 * tSlide,
              0,
              wobble * 0.09,
            );

            if (shadowGroupRef.current) {
              shadowGroupRef.current.visible = true;
              shadowGroupRef.current.rotation.x = SLIDE_SLOPE_ANGLE;
              shadowGroupRef.current.position.y = -0.002;
              shadowGroupRef.current.scale.set(1, 1, 1);
            }

            if (!anim.current.slideSoundPlayed) {
              anim.current.slideSoundPlayed = true;
              soundEngine.play('slide');
            }

            // Framerate-independent billowing dust wake trailing behind the counter's rear edge
            const speedNorm = tSlide;
            anim.current.dustCarry += (34 + 68 * speedNorm) * dt;
            while (anim.current.dustCarry >= 1) {
              anim.current.dustCarry -= 1;
              const side = Math.random() > 0.5 ? 1 : -1;
              const lateral = side * (0.06 + Math.random() * 0.16);
              const trailZ = currZ - 0.13 - Math.random() * 0.1;
              const trailY = getSlideTopY(trailZ) + 0.045 + Math.random() * 0.05;
              spawnDustPuff(
                currX + lateral,
                trailY,
                trailZ,
                side * (0.16 + Math.random() * 0.34) + (Math.random() - 0.5) * 0.16,
                0.34 + Math.random() * 0.52 * (0.6 + speedNorm),
                -(0.42 + Math.random() * 0.92 * (0.45 + speedNorm)),
                0.13 + Math.random() * 0.06,
                0.52 + Math.random() * 0.22 * (0.75 + speedNorm * 0.5),
                0.88 + Math.random() * 0.42,
                0.62 + Math.random() * 0.24,
              );
            }
          } else if (elapsed < tSkidEnd) {
            // Phase 3: Launch lip dust burst, skid arc across tabletop & Trivia deck impact
            const lipY = getSlideTopY(SLIDE_EXIT_Z);
            if (!anim.current.exitBurstDone) {
              anim.current.exitBurstDone = true;
              for (let k = 0; k < 14; k++) {
                const spreadAngle = (k / 14) * Math.PI * 2 + Math.random() * 0.4;
                const spd = 0.28 + Math.random() * 0.62;
                spawnDustPuff(
                  startPos.x + Math.cos(spreadAngle) * 0.12,
                  lipY + 0.05 + Math.random() * 0.05,
                  SLIDE_EXIT_Z - 0.05 + Math.sin(spreadAngle) * 0.1,
                  Math.cos(spreadAngle) * spd,
                  0.28 + Math.random() * 0.42,
                  Math.sin(spreadAngle) * spd * 0.65 - 0.22,
                  0.14 + Math.random() * 0.06,
                  0.54 + Math.random() * 0.24,
                  0.88 + Math.random() * 0.38,
                  0.66 + Math.random() * 0.2,
                );
              }
            }

            const tSkid = Math.min((elapsed - tSlideEnd) / skidDuration, 1.0);
            const skidStartY = lipY + PIECE_SLIDE_SURFACE_OFFSET;
            const arc = Math.sin(tSkid * Math.PI) * 0.24;
            const currX = THREE.MathUtils.lerp(startPos.x, 0.0, tSkid);
            const currZ = THREE.MathUtils.lerp(SLIDE_EXIT_Z, 2.3, tSkid);
            const baseY = THREE.MathUtils.lerp(skidStartY, 0.05, tSkid);
            ref.current.position.set(currX, baseY + arc, currZ);

            meshRef.current.rotation.set(
              -Math.PI / 2 + SLIDE_SLOPE_ANGLE + tSkid * Math.PI * 4,
              tSkid * Math.PI * 2,
              tSkid * Math.PI,
            );

            if (shadowGroupRef.current) {
              shadowGroupRef.current.visible = true;
              shadowGroupRef.current.rotation.x = THREE.MathUtils.lerp(SLIDE_SLOPE_ANGLE, 0, Math.min(1, tSkid * 2.2));
              shadowGroupRef.current.position.y = -arc - 0.005;
              const spread = 1.0 + Math.min(arc, 0.6) * 0.38;
              shadowGroupRef.current.scale.set(spread, 1, spread);
            }

            if (tSkid < 0.85) {
              anim.current.dustCarry += 20 * dt;
              while (anim.current.dustCarry >= 1) {
                anim.current.dustCarry -= 1;
                spawnDustPuff(
                  currX + (Math.random() - 0.5) * 0.24,
                  Math.max(0.04, baseY),
                  currZ - 0.1,
                  (Math.random() - 0.5) * 0.36,
                  0.14 + Math.random() * 0.22,
                  -0.28 - Math.random() * 0.3,
                  0.08 + Math.random() * 0.04,
                  0.3 + Math.random() * 0.14,
                  0.58 + Math.random() * 0.26,
                  0.36 + Math.random() * 0.16,
                );
              }
            }

            if (tSkid >= 0.88 && !collidedRef.current) {
              collidedRef.current = true;
              soundEngine.play('crash');
              triggerHapticImpact('heavy');
              onCollision?.();

              // Radial crash dust cloud across tabletop around Trivia deck
              for (let k = 0; k < 14; k++) {
                const ang = (k / 14) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
                const spd = 0.55 + Math.random() * 0.85;
                spawnDustPuff(
                  Math.cos(ang) * 0.12,
                  0.07 + Math.random() * 0.05,
                  2.3 + Math.sin(ang) * 0.12,
                  Math.cos(ang) * spd,
                  0.24 + Math.random() * 0.38,
                  Math.sin(ang) * spd,
                  0.12 + Math.random() * 0.06,
                  0.46 + Math.random() * 0.22,
                  0.78 + Math.random() * 0.36,
                  0.48 + Math.random() * 0.18,
                );
              }

              // Bright golden/coral impact sparks on collision
              const sparks = sparkArrayRef.current;
              for (let k = 0; k < 24 && sparks.length < MAX_SLIDE_SPARKS; k++) {
                const speed = 1.6 + Math.random() * 2.2;
                const theta = Math.random() * Math.PI * 2;
                const phi = Math.acos(Math.random() * 2 - 1);
                sparks.push({
                  pos: new THREE.Vector3(
                    (Math.random() - 0.5) * 0.18,
                    0.12 + Math.random() * 0.1,
                    2.3 + (Math.random() - 0.5) * 0.18,
                  ),
                  vel: new THREE.Vector3(
                    speed * Math.sin(phi) * Math.cos(theta),
                    Math.abs(speed * Math.sin(phi) * Math.sin(theta)) + 0.75,
                    speed * Math.cos(phi),
                  ),
                  age: 0,
                  maxLife: 0.48 + Math.random() * 0.28,
                  size: 0.045 + Math.random() * 0.04,
                  color: Math.random() > 0.45 ? '#FFE66D' : '#FF6B6B',
                });
              }
            }
          } else {
            // Phase 4: Recoil bounce back to base tier -1
            const tBack = Math.min((elapsed - tSkidEnd) / returnDuration, 1.0);
            const tBackEase = 1 - Math.pow(1 - tBack, 3);
            const bounceArc = Math.sin(tBack * Math.PI) * 0.36;
            const currX = THREE.MathUtils.lerp(0.0, endPos.x, tBackEase);
            const currZ = THREE.MathUtils.lerp(2.3, endPos.z, tBackEase);
            const baseY = THREE.MathUtils.lerp(0.05, endPos.y, tBackEase);
            ref.current.position.set(currX, baseY + bounceArc, currZ);

            meshRef.current.rotation.set(
              THREE.MathUtils.lerp(-Math.PI / 2 + SLIDE_SLOPE_ANGLE + Math.PI * 4, -Math.PI / 2, tBackEase),
              THREE.MathUtils.lerp(Math.PI * 2, 0, tBackEase),
              THREE.MathUtils.lerp(Math.PI, 0, tBackEase),
            );

            if (shadowGroupRef.current) {
              shadowGroupRef.current.visible = true;
              shadowGroupRef.current.rotation.x = 0;
              shadowGroupRef.current.position.y = -bounceArc - 0.005;
              const spread = 1.0 + Math.min(bounceArc, 0.8) * 0.35;
              shadowGroupRef.current.scale.set(spread, 1, spread);
            }

            if (elapsed >= totalDuration) {
              anim.current.active = false;
              ref.current.position.copy(endPos);
              meshRef.current.rotation.set(-Math.PI / 2, 0, 0);
              if (shadowGroupRef.current) {
                shadowGroupRef.current.rotation.x = 0;
                shadowGroupRef.current.position.y = -0.006;
                shadowGroupRef.current.scale.set(1, 1, 1);
              }
              rippleStartRef.current = performance.now();

              // Soft settling dust puffs around base tier -1 landing
              for (let k = 0; k < 6; k++) {
                const ang = (k / 6) * Math.PI * 2 + Math.random() * 0.5;
                spawnDustPuff(
                  endPos.x + Math.cos(ang) * 0.14,
                  endPos.y + 0.04,
                  endPos.z + Math.sin(ang) * 0.14,
                  Math.cos(ang) * 0.35,
                  0.1 + Math.random() * 0.12,
                  Math.sin(ang) * 0.35,
                  0.075,
                  0.26,
                  0.52 + Math.random() * 0.18,
                  0.38,
                );
              }
            }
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
            rippleStartRef.current = performance.now();
            onLanded?.([anim.current.end.x, anim.current.end.y, anim.current.end.z]);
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
          material.emissiveIntensity =
            (isObsidian ? (piece === 1 ? 0.72 : 0.62) : 0.3) + Math.sin(state.clock.getElapsedTime() * 4) * 0.18;
          material.emissive.set(isObsidian ? (piece === 1 ? '#F59E0B' : '#FF4D5A') : activeEmissiveColor);
        } else if (isObsidian) {
          material.emissiveIntensity = piece === 1 ? 0.56 : 0.48;
          material.emissive.set(piece === 1 ? '#F59E0B' : '#FF4D5A');
        } else {
          material.emissiveIntensity = 0;
          material.emissive.setHex(0x000000);
        }
      }
    }

    // Keep token contact shadow & turn beacon pinned to the stair surface when idle or jumping
    if (shadowGroupRef.current && ref.current) {
      if (!anim.current.active || !anim.current.isSlideAnimation) {
        shadowGroupRef.current.rotation.x = 0;
        let lift = 0;
        if (!anim.current.active) {
          lift = Math.max(0, ref.current.position.y - anim.current.end.y);
        } else {
          const elapsed = (performance.now() - anim.current.startTime) / 1000.0;
          const t = Math.min(elapsed / 0.8, 1.0);
          lift = Math.sin(t * Math.PI) * 0.8;
        }
        shadowGroupRef.current.visible = true;
        shadowGroupRef.current.position.y = -lift - 0.005;
        const spread = 1.0 + Math.min(lift, 0.8) * 0.35;
        shadowGroupRef.current.scale.set(spread, 1, spread);
        const heightFade = 1 / (1 + lift * 2.6);
        if (shadowCoreMatRef.current) {
          shadowCoreMatRef.current.opacity = (isObsidian ? 0.72 : 0.64) * heightFade;
        }
        if (shadowSoftMatRef.current) {
          shadowSoftMatRef.current.opacity = (isObsidian ? 0.54 : 0.46) * heightFade;
        }
      } else {
        const lift = Math.max(0, -(shadowGroupRef.current.position.y + 0.005));
        const heightFade = 1 / (1 + lift * 2.6);
        if (shadowCoreMatRef.current) {
          shadowCoreMatRef.current.opacity = (isObsidian ? 0.72 : 0.64) * heightFade;
        }
        if (shadowSoftMatRef.current) {
          shadowSoftMatRef.current.opacity = (isObsidian ? 0.54 : 0.46) * heightFade;
        }
      }
    }

    // Active turn beacon halo ring rotation & pulse
    if (beaconRef.current) {
      const showBeacon = isActive || isFrozen;
      beaconRef.current.visible = showBeacon;
      if (showBeacon) {
        beaconRef.current.rotation.z += delta * (isFrozen ? 0.6 : 1.8);
        const s = 1.0 + Math.sin(state.clock.getElapsedTime() * 4.2) * 0.08;
        beaconRef.current.scale.set(s, s, 1);
      }
    }

    // Landing shockwave ripple ring expansion & fade
    if (rippleRef.current) {
      if (rippleStartRef.current !== null) {
        const ripT = (performance.now() - rippleStartRef.current) / 550;
        if (ripT >= 1.0) {
          rippleStartRef.current = null;
          rippleRef.current.visible = false;
        } else {
          rippleRef.current.visible = true;
          const sc = 0.6 + ripT * 2.2;
          rippleRef.current.scale.set(sc, sc, 1);
          const ripMat = rippleRef.current.material as THREE.MeshBasicMaterial;
          if (ripMat) ripMat.opacity = (1 - ripT) * 0.85;
        }
      } else {
        rippleRef.current.visible = false;
      }
    }

    // Update volumetric camera-billboarded dust puffs (zero per-frame heap allocations)
    const dustList = dustArrayRef.current;
    const drag = Math.exp(-dt * 2.7);
    let dustWrite = 0;
    for (let i = 0; i < dustList.length; i++) {
      const p = dustList[i];
      p.age += dt;
      if (p.age >= p.maxLife) continue;
      p.vel.multiplyScalar(drag);
      p.vel.y += dt * 0.14;
      p.pos.x += p.vel.x * dt + Math.sin(p.age * 5.0 + p.seed) * 0.08 * dt;
      p.pos.y = Math.max(0.03, p.pos.y + p.vel.y * dt);
      p.pos.z += p.vel.z * dt;
      p.rot += p.rotSpeed * dt;
      dustList[dustWrite++] = p;
    }
    dustList.length = dustWrite;

    const dustMesh = dustMeshRef.current;
    if (dustMesh) {
      if (dustList.length === 0) {
        dustMesh.visible = false;
      } else {
        dustMesh.visible = true;
        const originX = ref.current ? ref.current.position.x : 0;
        const originY = ref.current ? ref.current.position.y : 0;
        const originZ = ref.current ? ref.current.position.z : 0;
        const count = Math.min(dustList.length, MAX_DUST_PUFFS);
        const alphaArr = alphaAttr.array as Float32Array;
        const tintArr = tintAttr.array as Float32Array;

        for (let i = 0; i < count; i++) {
          const p = dustList[i];
          const ageNorm = THREE.MathUtils.clamp(p.age / p.maxLife, 0, 1);
          const expandEase = 1 - Math.pow(1 - ageNorm, 2);
          const sc = THREE.MathUtils.lerp(p.startSize, p.endSize, expandEase);
          const fadeIn = THREE.MathUtils.smoothstep(ageNorm, 0.0, 0.14);
          const fadeOut = Math.pow(1 - ageNorm, 1.45);
          const alpha = fadeIn * fadeOut * p.maxAlpha;

          particleDummy.position.set(p.pos.x - originX, p.pos.y - originY, p.pos.z - originZ);
          particleDummy.quaternion.copy(state.camera.quaternion);
          particleDummy.rotateZ(p.rot);
          particleDummy.scale.set(sc, sc, 1);
          particleDummy.updateMatrix();
          dustMesh.setMatrixAt(i, particleDummy.matrix);

          alphaArr[i] = alpha;
          particleColor.set(p.color);
          tintArr[i * 3] = particleColor.r;
          tintArr[i * 3 + 1] = particleColor.g;
          tintArr[i * 3 + 2] = particleColor.b;
        }
        dustMesh.count = count;
        dustMesh.instanceMatrix.needsUpdate = true;
        alphaAttr.needsUpdate = true;
        tintAttr.needsUpdate = true;
      }
    }

    // Update crisp impact sparks
    const sparkList = sparkArrayRef.current;
    let sparkWrite = 0;
    for (let i = 0; i < sparkList.length; i++) {
      const sp = sparkList[i];
      sp.age += dt;
      if (sp.age >= sp.maxLife) continue;
      sp.pos.x += sp.vel.x * dt;
      sp.pos.y = Math.max(0.02, sp.pos.y + sp.vel.y * dt);
      sp.pos.z += sp.vel.z * dt;
      sp.vel.y -= dt * 5.2;
      sparkList[sparkWrite++] = sp;
    }
    sparkList.length = sparkWrite;

    const sparksMesh = sparksMeshRef.current;
    if (sparksMesh) {
      if (sparkList.length === 0) {
        sparksMesh.visible = false;
      } else {
        sparksMesh.visible = true;
        const originX = ref.current ? ref.current.position.x : 0;
        const originY = ref.current ? ref.current.position.y : 0;
        const originZ = ref.current ? ref.current.position.z : 0;
        const count = Math.min(sparkList.length, MAX_SLIDE_SPARKS);
        for (let i = 0; i < count; i++) {
          const sp = sparkList[i];
          const remain = Math.max(0, 1 - sp.age / sp.maxLife);
          const sc = Math.max(0.001, sp.size * remain);
          particleDummy.position.set(sp.pos.x - originX, sp.pos.y - originY, sp.pos.z - originZ);
          particleDummy.rotation.set(sp.age * 10, sp.age * 12, 0);
          particleDummy.scale.set(sc, sc * 1.4, sc);
          particleDummy.updateMatrix();
          sparksMesh.setMatrixAt(i, particleDummy.matrix);
          particleColor.set(sp.color);
          sparksMesh.setColorAt(i, particleColor);
        }
        sparksMesh.count = count;
        sparksMesh.instanceMatrix.needsUpdate = true;
        if (sparksMesh.instanceColor) sparksMesh.instanceColor.needsUpdate = true;
      }
    }
  });

  const beaconColor = isFrozen ? '#7DD3FC' : piece === 1 ? '#FFE66D' : '#FF6B6B';

  return (
    <group ref={ref} position={initialPosRef.current}>
      {/* Step-pinned dual-layer contact AO shadow beneath piece (tight dark core + soft outer penumbra) */}
      <group ref={shadowGroupRef} position={[0, -0.006, 0]}>
        {shadowTex && (
          <>
            <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.33, 28]} />
              <meshBasicMaterial
                ref={shadowSoftMatRef}
                map={shadowTex}
                transparent
                opacity={isObsidian ? 0.52 : 0.44}
                depthWrite={false}
                polygonOffset
                polygonOffsetFactor={-1}
              />
            </mesh>
            <mesh position={[0, 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.21, 24]} />
              <meshBasicMaterial
                ref={shadowCoreMatRef}
                map={shadowTex}
                transparent
                opacity={isObsidian ? 0.72 : 0.62}
                depthWrite={false}
                polygonOffset
                polygonOffsetFactor={-2}
              />
            </mesh>
          </>
        )}
        {isObsidian && (
          <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.76, 0.76]} />
            <meshBasicMaterial
              map={getSoftGlowDiscTexture(piece === 1 ? '#F59E0B' : '#FF4D5A')}
              transparent
              opacity={0.34}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        )}
        {/* Rotating turn beacon halo pinned cleanly on the step underneath active/frozen piece */}
        <mesh
          ref={beaconRef}
          position={[0, 0.006, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          visible={false}
        >
          <ringGeometry args={[0.25, 0.31, 6]} />
          <meshBasicMaterial
            color={beaconColor}
            transparent
            opacity={0.78}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      </group>
      {/* Tactile landing shockwave ripple */}
      <mesh
        ref={rippleRef}
        position={[0, 0.01, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        visible={false}
      >
        <ringGeometry args={[0.2, 0.26, 28]} />
        <meshBasicMaterial
          color={piece === 1 ? '#FFE66D' : '#FF6B6B'}
          transparent
          opacity={0}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <mesh
        ref={meshRef}
        geometry={getPieceGeometry(piece)}
        position={[0, 0.014, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[1.5, 1.5, 1.5]}
        castShadow
      >
        <meshPhysicalMaterial
          color={piece === 1 ? '#FFE66D' : '#FF6B6B'}
          roughness={0.2}
          metalness={0.1}
          clearcoat={1.0}
          clearcoatRoughness={0.1}
        />
      </mesh>
      {isFrozen && <FreezeEffect />}
      {/* Volumetric billowing dust wake (custom ShaderMaterial with per-instance alpha & tint) */}
      <instancedMesh
        ref={dustMeshRef}
        args={[undefined, undefined, MAX_DUST_PUFFS]}
        material={dustMaterial}
        visible={false}
        frustumCulled={false}
        renderOrder={6}
      >
        <planeGeometry ref={dustGeoRef} args={[1, 1]} />
      </instancedMesh>
      {/* Crisp impact sparks on Trivia deck crash */}
      <instancedMesh
        ref={sparksMeshRef}
        args={[undefined, undefined, MAX_SLIDE_SPARKS]}
        visible={false}
        frustumCulled={false}
        renderOrder={7}
      >
        <octahedronGeometry args={[0.5, 0]} />
        <meshBasicMaterial transparent opacity={0.92} depthWrite={false} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

const FREEZE_UNIT_SCALE = new THREE.Vector3(1, 1, 1);

function FreezeEffect() {
  const ref = useRef<THREE.Mesh>(null);
  useFrame((_, delta) => {
    if (ref.current) {
      ref.current.scale.lerp(FREEZE_UNIT_SCALE, Math.min(1, delta * 5));
      ref.current.rotation.y += delta * 0.5;
    }
  });
  // Glossy translucent frosted-ice shell (avoids `transmission` full-screen extra render pass on mobile!)
  return (
    <mesh ref={ref} position={[0, 0.15, 0]} scale={[0, 0, 0]}>
      <dodecahedronGeometry args={[0.3, 1]} />
      <meshPhysicalMaterial
        color="#CFFAFE"
        emissive="#38BDF8"
        emissiveIntensity={0.22}
        transparent
        opacity={0.5}
        roughness={0.12}
        metalness={0.15}
        clearcoat={0.85}
        clearcoatRoughness={0.1}
        depthWrite={false}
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

      ctx.font = '900 110px Fredoka, system-ui, sans-serif';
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
  trayTopY = 0.01,
  isTopCardHighlighted = false,
}: {
  index: number;
  scattered: boolean;
  triviaTexture: THREE.Texture;
  bonusTexture: THREE.Texture;
  deckType: 'trivia' | 'bonus';
  trayTopY?: number;
  isTopCardHighlighted?: boolean;
}) {
  const ref = useRef<THREE.Mesh>(null);

  const standardPos = useMemo(
    () => new THREE.Vector3(0, trayTopY + 0.007 + index * 0.019, 0),
    [index, trayTopY],
  );
  const standardRot = useMemo(
    () => new THREE.Euler(-Math.PI / 2, 0, (index - 5) * 0.015 + 0.04 * ((index % 3) - 1)),
    [index],
  );
  const scratchQuat = useMemo(() => new THREE.Quaternion(), []);
  const scratchPos = useMemo(() => new THREE.Vector3(), []);
  const scratchRot = useMemo(() => new THREE.Euler(), []);

  const CARD_SCATTER_DATA = useMemo(
    () => [
      { pos: new THREE.Vector3(-0.7, 0.008, 0.1), rot: new THREE.Euler(-Math.PI / 2, 0, 0.9) },
      { pos: new THREE.Vector3(0.6, 0.011, 0.35), rot: new THREE.Euler(-Math.PI / 2, 0, -1.1) },
      { pos: new THREE.Vector3(-0.3, 0.014, 0.55), rot: new THREE.Euler(-Math.PI / 2, 0.08, 0.4) },
      { pos: new THREE.Vector3(0.9, 0.008, -0.45), rot: new THREE.Euler(-Math.PI / 2, -0.08, 1.7) },
      { pos: new THREE.Vector3(-0.8, 0.011, 0.45), rot: new THREE.Euler(-Math.PI / 2, 0, -0.6) },
      { pos: new THREE.Vector3(0.2, 0.014, -0.15), rot: new THREE.Euler(-Math.PI / 2, 0, 2.1) },
      { pos: new THREE.Vector3(-0.45, 0.008, -0.65), rot: new THREE.Euler(-Math.PI / 2, 0, -1.8) },
      { pos: new THREE.Vector3(0.45, 0.011, -0.55), rot: new THREE.Euler(-Math.PI / 2, 0.15, 0.6) },
      { pos: new THREE.Vector3(-0.15, 0.014, 0.25), rot: new THREE.Euler(-Math.PI / 2, -0.15, -0.7) },
      { pos: new THREE.Vector3(0.7, 0.008, 0.05), rot: new THREE.Euler(-Math.PI / 2, 0, 1.2) },
    ],
    [],
  );

  const settledRef = useRef(true);

  useEffect(() => {
    settledRef.current = false;
  }, [scattered, isTopCardHighlighted]);

  useFrame((state, delta) => {
    if (!ref.current) return;
    if (!scattered && !isTopCardHighlighted && settledRef.current) return;

    const kFast = Math.min(1, delta * 9);
    const kHover = Math.min(1, delta * 6);
    if (scattered) {
      const target = CARD_SCATTER_DATA[index % 10];
      ref.current.position.lerp(target.pos, kFast);
      scratchQuat.setFromEuler(target.rot);
      ref.current.quaternion.slerp(scratchQuat, kFast);
      return;
    }

    if (isTopCardHighlighted) {
      const t = state.clock.getElapsedTime();
      scratchPos.set(standardPos.x, standardPos.y + 0.048 + Math.sin(t * 3.2) * 0.015, standardPos.z);
      scratchRot.set(standardRot.x + 0.045, standardRot.y, standardRot.z + Math.sin(t * 1.6) * 0.03);
      ref.current.position.lerp(scratchPos, kHover);
      scratchQuat.setFromEuler(scratchRot);
      ref.current.quaternion.slerp(scratchQuat, kHover);
    } else {
      ref.current.position.lerp(standardPos, kFast);
      scratchQuat.setFromEuler(standardRot);
      ref.current.quaternion.slerp(scratchQuat, kFast);
      if (ref.current.position.distanceToSquared(standardPos) < 0.000004) {
        ref.current.position.copy(standardPos);
        ref.current.quaternion.copy(scratchQuat);
        settledRef.current = true;
      }
    }
  });

  return (
    <mesh
      ref={ref}
      position={standardPos}
      rotation={standardRot}
      castShadow={index === 9 || scattered}
      receiveShadow
    >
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
  highlighted = false,
  boardTheme = 'sunlit_wood',
  drawBurstCount = 0,
}: {
  position?: [number, number, number];
  rotation?: [number, number, number];
  deckType?: 'trivia' | 'bonus';
  scattered?: boolean;
  highlighted?: boolean;
  boardTheme?: BoardThemeId;
  drawBurstCount?: number;
}) {
  const triviaTexture = useTexture(cardBackUrl);
  triviaTexture.colorSpace = THREE.SRGBColorSpace;
  const bonusTexture = useMemo(() => getBonusTexture(), []);
  const rectShadowSoft = useMemo(() => getRectContactShadowTexture('soft'), []);
  const rectShadowTight = useMemo(() => getRectContactShadowTexture('tight'), []);
  const rimMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const isObsidian = boardTheme === 'obsidian_glass';
  const isToybox = boardTheme === 'toybox_bright';
  const rimColor = deckType === 'trivia' ? '#C084FC' : '#4DEEEA';

  useFrame((state) => {
    if (!rimMatRef.current) return;
    if (highlighted) {
      rimMatRef.current.emissiveIntensity =
        (isObsidian ? 1.75 : 0.85) + Math.sin(state.clock.getElapsedTime() * 4.2) * 0.35;
    } else {
      rimMatRef.current.emissiveIntensity = isObsidian ? 1.05 : 0.14;
    }
  });

  const trayW = isObsidian ? 0.78 : 0.7;
  const trayD = isObsidian ? 0.98 : 0.87;
  const trayTopY = isObsidian ? 0.015 : 0.01;
  const trayTightW = (trayW + 0.04) / RECT_SHADOW_INNER_RATIO.tight;
  const trayTightD = (trayD + 0.04) / RECT_SHADOW_INNER_RATIO.tight;
  const traySoftW = (trayW + 0.1) / RECT_SHADOW_INNER_RATIO.soft;
  const traySoftD = (trayD + 0.1) / RECT_SHADOW_INNER_RATIO.soft;
  const stackTightW = 0.54 / RECT_SHADOW_INNER_RATIO.tight;
  const stackTightD = 0.74 / RECT_SHADOW_INNER_RATIO.tight;

  return (
    <group position={position} rotation={rotation}>
      {/* Two-layer calibrated rectangular contact AO grounding the card tray & stack onto the tabletop */}
      <mesh position={[-0.025, 0.002, -0.02]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[traySoftW, traySoftD]} />
        <meshBasicMaterial
          map={rectShadowSoft}
          transparent
          opacity={isObsidian ? 0.64 : isToybox ? 0.42 : 0.56}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
        />
      </mesh>
      <mesh position={[-0.01, 0.0028, -0.01]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[trayTightW, trayTightD]} />
        <meshBasicMaterial
          map={rectShadowTight}
          transparent
          opacity={isObsidian ? 0.68 : isToybox ? 0.46 : 0.64}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
        />
      </mesh>
      {/* Crisp inner contact shadow directly beneath the card stack resting on top of the tray */}
      {!scattered && (
        <mesh position={[-0.012, trayTopY + 0.001, -0.01]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[stackTightW, stackTightD]} />
          <meshBasicMaterial
            map={rectShadowTight}
            transparent
            opacity={isObsidian ? 0.62 : 0.54}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-2}
          />
        </mesh>
      )}

      <DeckDrawBurst position={[0, 0, 0]} triggerCount={drawBurstCount} color={rimColor} />

      {isObsidian ? (
        <group key="tray-obsidian" position={[0, 0.006, 0]}>
          {/* Soft neon violet/cyan radial light pool cast onto the smoked glass */}
          <mesh position={[0, -0.003, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[1.18, 1.38]} />
            <meshBasicMaterial
              map={getSoftGlowDiscTexture(deckType === 'trivia' ? '#C084FC' : '#5EEAD4')}
              transparent
              opacity={0.38}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
          <mesh position={[0, 0, 0]}>
            <boxGeometry args={[0.78, 0.012, 0.98]} />
            <meshStandardMaterial
              ref={rimMatRef}
              color={deckType === 'trivia' ? '#C084FC' : '#5EEAD4'}
              emissive={deckType === 'trivia' ? '#C084FC' : '#5EEAD4'}
              emissiveIntensity={1.25}
              roughness={0.2}
              metalness={0.3}
              toneMapped={false}
            />
          </mesh>
          <mesh position={[0, 0.003, 0]}>
            <boxGeometry args={[0.7, 0.012, 0.9]} />
            <meshStandardMaterial color="#0A1019" roughness={0.16} metalness={0.4} />
          </mesh>
        </group>
      ) : isToybox ? (
        <group key="tray-toybox" position={[0, 0.002, 0]}>
          <mesh position={[0, 0.002, 0]}>
            <boxGeometry args={[0.68, 0.008, 0.88]} />
            <meshStandardMaterial
              ref={rimMatRef}
              color={deckType === 'trivia' ? '#9D4EDD' : '#4ECDC4'}
              emissive={deckType === 'trivia' ? '#9D4EDD' : '#4ECDC4'}
              emissiveIntensity={0.14}
              roughness={0.62}
            />
          </mesh>
          <mesh position={[0, 0.004, 0]} receiveShadow>
            <boxGeometry args={[0.6, 0.008, 0.8]} />
            <meshStandardMaterial color="#E2EAEF" roughness={0.78} />
          </mesh>
        </group>
      ) : (
        /* Tactile Boutique Tabletop: recessed forest-teal felt card tray with slim brushed-brass border */
        <group key="tray-walnut" position={[0, 0.002, 0]}>
          <mesh position={[0, 0.002, 0]}>
            <boxGeometry args={[0.67, 0.008, 0.87]} />
            <meshStandardMaterial
              ref={rimMatRef}
              color={deckType === 'trivia' ? '#A78BFA' : '#5EEAD4'}
              emissive={deckType === 'trivia' ? '#7C3AED' : '#2DD4BF'}
              emissiveIntensity={0.14}
              roughness={0.4}
              metalness={0.2}
            />
          </mesh>
          <mesh position={[0, 0.004, 0]} receiveShadow>
            <boxGeometry args={[0.6, 0.008, 0.8]} />
            <meshStandardMaterial color="#1D3532" roughness={0.95} metalness={0.0} />
          </mesh>
          <mesh position={[0, 0.011, -0.435]} castShadow receiveShadow>
            <boxGeometry args={[0.7, 0.02, 0.028]} />
            <meshStandardMaterial color="#C8A24A" metalness={0.78} roughness={0.32} />
          </mesh>
          <mesh position={[0, 0.011, 0.435]} castShadow receiveShadow>
            <boxGeometry args={[0.7, 0.02, 0.028]} />
            <meshStandardMaterial color="#C8A24A" metalness={0.78} roughness={0.32} />
          </mesh>
          <mesh position={[-0.335, 0.011, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.028, 0.02, 0.87]} />
            <meshStandardMaterial color="#C8A24A" metalness={0.78} roughness={0.32} />
          </mesh>
          <mesh position={[0.335, 0.011, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.028, 0.02, 0.87]} />
            <meshStandardMaterial color="#C8A24A" metalness={0.78} roughness={0.32} />
          </mesh>
        </group>
      )}

      {Array.from({ length: 10 }).map((_, i) => (
        <DeckCard
          key={i}
          index={i}
          scattered={scattered}
          triviaTexture={triviaTexture}
          bonusTexture={bonusTexture}
          deckType={deckType}
          trayTopY={trayTopY}
          isTopCardHighlighted={highlighted && i === 9 && !scattered}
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

  const scratch = useMemo(
    () => ({
      deckPos: new THREE.Vector3(0, 0.2, 2.3),
      camDir: new THREE.Vector3(),
      targetPos: new THREE.Vector3(),
      flyOutPos: new THREE.Vector3(10, 5, -5),
      scaleBig: new THREE.Vector3(3.5, 3.5, 1),
      scaleSmall: new THREE.Vector3(0.5, 0.5, 0.5),
      scaleOne: new THREE.Vector3(1, 1, 1),
    }),
    [],
  );

  useFrame((_, delta) => {
    if (!ref.current || !childRef.current) return;

    if (phase === 'card_flying_in' || phase === 'answering' || phase === 'bot_answering') {
      const k8 = Math.min(1, delta * 8);
      const k6 = Math.min(1, delta * 6);
      camera.getWorldDirection(scratch.camDir);
      scratch.targetPos.copy(camera.position).addScaledVector(scratch.camDir, 3.2);
      scratch.targetPos.y += 0.5;
      ref.current.position.lerp(scratch.targetPos, k8);
      ref.current.quaternion.slerp(camera.quaternion, k8);
      ref.current.scale.lerp(scratch.scaleBig, k8);
      childRef.current.rotation.y = THREE.MathUtils.lerp(childRef.current.rotation.y, 0, k6);
      ref.current.visible = true;
    } else if (phase === 'card_flying_to_player') {
      const k12 = Math.min(1, delta * 12);
      camera.getWorldDirection(scratch.camDir);
      scratch.targetPos.copy(camera.position).addScaledVector(scratch.camDir, 1);
      scratch.targetPos.y -= 1;
      ref.current.position.lerp(scratch.targetPos, k12);
      ref.current.rotation.x += delta * 10;
      ref.current.rotation.y += delta * 15;
      ref.current.scale.lerp(scratch.scaleSmall, k12);
    } else if (phase === 'card_flying_out') {
      const k6 = Math.min(1, delta * 6);
      ref.current.position.lerp(scratch.flyOutPos, k6);
      ref.current.rotation.x += delta * 8;
      ref.current.rotation.y += delta * 6;
      ref.current.scale.lerp(scratch.scaleOne, k6);
    } else {
      ref.current.position.copy(scratch.deckPos);
      ref.current.rotation.set(-Math.PI / 2, 0, 0);
      ref.current.scale.copy(scratch.scaleOne);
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

const FIREWORK_PRESETS = [
  { x: -1.6, z: -2.0, delay: 0.0, color: '#4ECDC4', targetY: 4.0 },
  { x: -0.8, z: -2.0, delay: 0.55, color: '#FFE66D', targetY: 3.5 },
  { x: 0.0, z: -2.0, delay: 0.25, color: '#FF6B6B', targetY: 4.9 },
  { x: 0.8, z: -2.0, delay: 0.8, color: '#A8E6CF', targetY: 3.2 },
  { x: 1.6, z: -2.0, delay: 0.4, color: '#FFD3B6', targetY: 4.4 },
] as const;

const FIREWORK_TRAIL_BEADS = 7;
const FIREWORK_NODES_PER_ROCKET = 1 + FIREWORK_TRAIL_BEADS;
const MAX_FIREWORK_ROCKETS = FIREWORK_PRESETS.length;
const MAX_FIREWORK_ROCKET_INSTANCES = MAX_FIREWORK_ROCKETS * FIREWORK_NODES_PER_ROCKET;
const MAX_FIREWORK_SPARKS_PER_ROCKET = 32;
const MAX_FIREWORK_SPARK_INSTANCES = MAX_FIREWORK_ROCKETS * MAX_FIREWORK_SPARKS_PER_ROCKET;

/**
 * Zero-stall batched firework spectacle:
 * - Always mounted (pre-warmed GPU buffers & shaders before victory)
 * - ZERO dynamic <pointLight>s (prevents NUM_POINT_LIGHTS shader recompilation!)
 * - ZERO Drei <Trail> mounts or React setState inside useFrame
 * - Just 2 instanced draw calls total for all rockets, glowing analytic tails & burst sparks
 */
function FireworkSpectacle({
  active,
  rocketCount = 5,
  sparksPerRocket = 32,
}: {
  active: boolean;
  rocketCount?: number;
  sparksPerRocket?: number;
}) {
  const rocketsMeshRef = useRef<THREE.InstancedMesh>(null);
  const sparksMeshRef = useRef<THREE.InstancedMesh>(null);
  const timeRef = useRef(0);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const clampedRockets = Math.max(1, Math.min(MAX_FIREWORK_ROCKETS, rocketCount));
  const clampedSparks = Math.max(8, Math.min(MAX_FIREWORK_SPARKS_PER_ROCKET, sparksPerRocket));

  // Deterministic velocity seeds (zero Math.random allocations on mount/re-render)
  const sparkVels = useMemo(() => {
    let seed = 918273;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const arr = new Float32Array(MAX_FIREWORK_SPARK_INSTANCES * 3);
    for (let i = 0; i < MAX_FIREWORK_SPARK_INSTANCES; i++) {
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(2 * rand() - 1);
      const speed = 1.9 + rand() * 3.6;
      arr[i * 3] = Math.sin(phi) * Math.cos(theta) * speed;
      arr[i * 3 + 1] = Math.sin(phi) * Math.sin(theta) * speed;
      arr[i * 3 + 2] = Math.cos(phi) * speed;
    }
    return arr;
  }, []);

  useEffect(() => {
    const color = new THREE.Color();
    if (rocketsMeshRef.current) {
      for (let r = 0; r < MAX_FIREWORK_ROCKETS; r++) {
        color.set(FIREWORK_PRESETS[r].color);
        for (let b = 0; b < FIREWORK_NODES_PER_ROCKET; b++) {
          rocketsMeshRef.current.setColorAt(r * FIREWORK_NODES_PER_ROCKET + b, color);
        }
      }
      if (rocketsMeshRef.current.instanceColor) {
        rocketsMeshRef.current.instanceColor.needsUpdate = true;
      }
    }
    if (sparksMeshRef.current) {
      for (let r = 0; r < MAX_FIREWORK_ROCKETS; r++) {
        color.set(FIREWORK_PRESETS[r].color);
        for (let s = 0; s < MAX_FIREWORK_SPARKS_PER_ROCKET; s++) {
          sparksMeshRef.current.setColorAt(r * MAX_FIREWORK_SPARKS_PER_ROCKET + s, color);
        }
      }
      if (sparksMeshRef.current.instanceColor) {
        sparksMeshRef.current.instanceColor.needsUpdate = true;
      }
    }
  }, []);

  useEffect(() => {
    if (active) {
      timeRef.current = 0;
    }
  }, [active]);

  useFrame((_, delta) => {
    if (!active) return;
    const rocketsInst = rocketsMeshRef.current;
    const sparksInst = sparksMeshRef.current;
    if (!rocketsInst || !sparksInst) return;

    timeRef.current += Math.min(delta, 0.05);
    const cycleLen = 4.0;
    const t = timeRef.current;

    let rIdx = 0;
    let sIdx = 0;

    for (let r = 0; r < clampedRockets; r++) {
      const m = FIREWORK_PRESETS[r];
      const gt = (t + m.delay) % cycleLen;

      if (gt < 1.35) {
        // Ascending rocket head + smooth analytic glowing tail beads
        const progress = gt / 1.35;
        for (let b = 0; b < FIREWORK_NODES_PER_ROCKET; b++) {
          const p = Math.max(0, progress - b * 0.042);
          if (b > 0 && p <= 0.001) {
            dummy.scale.set(0, 0, 0);
          } else {
            const ease = p * (2 - p);
            const frac = 1 - b / FIREWORK_NODES_PER_ROCKET;
            const sc = b === 0 ? 1.15 : 0.35 + frac * frac * 0.7;
            dummy.position.set(m.x, ease * m.targetY, m.z);
            dummy.scale.set(sc, b === 0 ? sc : sc * 1.45, sc);
          }
          dummy.updateMatrix();
          rocketsInst.setMatrixAt(rIdx++, dummy.matrix);
        }
      } else {
        for (let b = 0; b < FIREWORK_NODES_PER_ROCKET; b++) {
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          rocketsInst.setMatrixAt(rIdx++, dummy.matrix);
        }
      }

      if (gt >= 1.35 && gt < 2.85) {
        const explodedTime = gt - 1.35;
        const animProgress = explodedTime / 1.5;
        const pScale = Math.max(0.001, (1 - animProgress) * 1.25);
        const velBase = r * MAX_FIREWORK_SPARKS_PER_ROCKET * 3;
        const gravY = 3.2 * explodedTime * explodedTime;

        for (let s = 0; s < clampedSparks; s++) {
          const vo = velBase + s * 3;
          dummy.position.set(
            m.x + sparkVels[vo] * explodedTime,
            m.targetY + sparkVels[vo + 1] * explodedTime - gravY,
            m.z + sparkVels[vo + 2] * explodedTime,
          );
          dummy.scale.set(pScale, pScale, pScale);
          dummy.updateMatrix();
          sparksInst.setMatrixAt(sIdx++, dummy.matrix);
        }
      } else {
        for (let s = 0; s < clampedSparks; s++) {
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          sparksInst.setMatrixAt(sIdx++, dummy.matrix);
        }
      }
    }

    rocketsInst.count = rIdx;
    rocketsInst.instanceMatrix.needsUpdate = true;
    sparksInst.count = sIdx;
    sparksInst.instanceMatrix.needsUpdate = true;
  });

  return (
    <group visible={active} name="victory-fireworks-spectacle">
      <instancedMesh
        ref={rocketsMeshRef}
        args={[undefined, undefined, MAX_FIREWORK_ROCKET_INSTANCES]}
        frustumCulled={false}
      >
        <sphereGeometry args={[0.048, 8, 8]} />
        <meshBasicMaterial transparent opacity={0.92} depthWrite={false} toneMapped={false} />
      </instancedMesh>
      <instancedMesh
        ref={sparksMeshRef}
        args={[undefined, undefined, MAX_FIREWORK_SPARK_INSTANCES]}
        frustumCulled={false}
      >
        <octahedronGeometry args={[0.045, 0]} />
        <meshBasicMaterial transparent opacity={0.95} depthWrite={false} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}
