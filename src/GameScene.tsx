import React, { useState, useMemo, useRef, useEffect, Suspense } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, ContactShadows, useTexture, RoundedBox, Trail } from '@react-three/drei';
import * as THREE from 'three';
import { MoveRight, RotateCcw, Home, Sun, Moon, Gem, Sparkles, Lock, Check, Star } from 'lucide-react';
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
import { pickTurnQuestion, type QuestionSetKey } from './game/localGameEngine';
import type { Question } from './questions';
import {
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
      bumpScale={0.008}
      roughnessMap={rough}
      roughness={0.86}
      metalness={0.0}
      clearcoat={0.1}
      clearcoatRoughness={0.72}
      envMapIntensity={0.55}
    />
  );
}

function IntroCameraAnimation({ setIsIntroDone }: { setIsIntroDone: (val: boolean) => void }) {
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
  const [isBoardPickerOpen, setIsBoardPickerOpen] = useState(false);
  const [isTriviaDeckScattered, setIsTriviaDeckScattered] = useState(false);
  const [drawBurstCount, setDrawBurstCount] = useState(0);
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
      className={`absolute inset-0 font-body select-none transition-colors duration-500 ${
        isLightTheme ? 'bg-[#EEF6F8]' : isObsidian ? 'bg-[#090D14]' : 'bg-[#0C1522]'
      }`}
    >
      <Canvas
        shadows={{ type: THREE.PCFShadowMap }}
        dpr={[1, 2]}
        camera={{ position: [5.77, 3.16, 14.43], fov: 45 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
      >
        <Suspense fallback={null}>
          <IntroCameraAnimation setIsIntroDone={setIntroDone} />
          <color attach="background" args={[deckTheme.skyMid]} />
          <fog
            attach="fog"
            args={isObsidian ? [deckTheme.fog, 12, 32] : [deckTheme.fog, 24, 58]}
          />

          <ProceduralSkyDome deckTheme={deckTheme} />
          <StudioEnvironment accentColor={deckTheme.accent} boardTheme={boardTheme} />

          <hemisphereLight
            args={
              isLightTheme
                ? ['#FFFBF5', '#E8DAC6', boardTheme === 'sunlit_wood' ? 0.92 : 1.25]
                : isObsidian
                  ? ['#CBD5E1', '#070D16', 0.72]
                  : ['#FFF9F2', deckTheme.skyMid, 1.15]
            }
          />
          <ambientLight
            intensity={boardTheme === 'sunlit_wood' ? 0.32 : isLightTheme ? 0.45 : isObsidian ? 0.22 : 0.42}
          />
          <directionalLight
            position={isObsidian ? [6, 12, 8] : [8, 13, 7]}
            intensity={boardTheme === 'sunlit_wood' ? 1.55 : isLightTheme ? 1.65 : isObsidian ? 1.45 : 1.65}
            color={isLightTheme ? '#FFF9EE' : isObsidian ? '#FFF1D6' : '#FFF8EC'}
            castShadow
            shadow-mapSize={[1024, 1024]}
            shadow-camera-left={-5.5}
            shadow-camera-right={5.5}
            shadow-camera-top={5.5}
            shadow-camera-bottom={-5.5}
            shadow-camera-near={1}
            shadow-camera-far={30}
            shadow-bias={-0.0005}
            shadow-normalBias={0.02}
          />
          <directionalLight
            position={[-8, 6, -6]}
            intensity={isLightTheme ? 0.48 : isObsidian ? 0.95 : 0.85}
            color={isObsidian ? '#4DEEEA' : deckTheme.accent}
          />
          <directionalLight
            position={[0, 8, -10]}
            intensity={isLightTheme ? 0.38 : isObsidian ? 0.45 : 0.7}
            color={isObsidian ? '#FBBF24' : '#FFE66D'}
          />

          <ActiveTurnSpotLight
            activePlayerIndex={activePlayerIndex}
            isPlaying={status === 'playing'}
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
          />
          <ShootingComets accentColor={deckTheme.accent} boardTheme={boardTheme} />

          {/* Tabletop Arena — Boutique Walnut, Evening Walnut, Crisp Toybox, or Neo-Lounge Glass */}
          <group position={[0, -0.5, 0]}>
            {isObsidian ? (
              <RoundedBox
                args={[6, 0.18, 6]}
                radius={0.08}
                smoothness={4}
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
                args={[6, 0.2, 6]}
                radius={0.1}
                smoothness={4}
                receiveShadow
                castShadow
                position={[0, -0.1, 0]}
              >
                <meshStandardMaterial color="#F4EFE6" roughness={0.72} metalness={0.0} />
              </RoundedBox>
            ) : (
              <RoundedBox
                args={[6, 0.2, 6]}
                radius={0.05}
                smoothness={4}
                receiveShadow
                castShadow
                position={[0, -0.1, 0]}
              >
                <DeskMaterial />
              </RoundedBox>
            )}

            <TableFrame boardTheme={boardTheme} accentColor={deckTheme.accent} />
            <FloatingPedestalOrrery
              accentColor={deckTheme.accent}
              activeTurnColor={activeTurnColor}
              isVictory={status === 'finished'}
              boardTheme={boardTheme}
            />

            {status === 'finished' && <FireworkMotes />}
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

          <ContactShadows
            position={[0, -0.49, 0]}
            color={isLightTheme ? '#2B1A10' : '#000000'}
            opacity={isLightTheme ? 0.34 : isObsidian ? 0.55 : 0.45}
            scale={10}
            blur={isLightTheme ? 2.4 : 2.2}
            far={4}
          />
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
        {status === 'playing' && phase === 'idle' && (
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
}: {
  activePlayerIndex: number;
  isPlaying: boolean;
}) {
  const lightRef = useRef<THREE.PointLight>(null);
  const targetColor = useMemo(
    () => new THREE.Color(activePlayerIndex === 0 ? '#FFE66D' : '#FF6B6B'),
    [activePlayerIndex],
  );

  useFrame((state, delta) => {
    if (!lightRef.current) return;
    const targetX = activePlayerIndex === 0 ? -1.1 : 1.1;
    const targetIntensity = isPlaying ? 2.4 + Math.sin(state.clock.getElapsedTime() * 3.0) * 0.45 : 0.4;
    lightRef.current.position.x = THREE.MathUtils.lerp(lightRef.current.position.x, targetX, delta * 4.5);
    lightRef.current.intensity = THREE.MathUtils.lerp(lightRef.current.intensity, targetIntensity, delta * 4.0);
    lightRef.current.color.lerp(targetColor, delta * 4.5);
  });

  return (
    <pointLight
      ref={lightRef}
      position={[0, 2.8, 0.2]}
      intensity={1.5}
      distance={9}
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
const cachedRiserEtchedTextures = new Map<string, THREE.CanvasTexture>();

function getSoftShadowTexture(): THREE.CanvasTexture {
  if (cachedSoftShadowTexture) return cachedSoftShadowTexture;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 16, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, 'rgba(10, 14, 22, 0.72)');
    grad.addColorStop(0.55, 'rgba(10, 14, 22, 0.36)');
    grad.addColorStop(0.85, 'rgba(10, 14, 22, 0.1)');
    grad.addColorStop(1.0, 'rgba(10, 14, 22, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  cachedSoftShadowTexture = tex;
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
  const circuitTex = useMemo(() => getObsidianCircuitTexture(), []);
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
      <group name="table-frame-obsidian">
        <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[5.9, 5.9]} />
          <meshBasicMaterial map={circuitTex} transparent depthWrite={false} />
        </mesh>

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
      <group name="table-frame-toybox">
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
    <group name="table-frame-walnut">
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
      <pointLight
        color="#FFE66D"
        intensity={isVictory ? 2.2 : 0.9}
        distance={3.8}
        decay={2}
      />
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

  const sageWoodColors = ['#4EA89E', '#5BB9AE', '#6EC8BE', '#54B2A8'];
  const toyboxColors = ['#4ECDC4', '#5CD7CE', '#74E3DB', '#45C4BB'];

  const riserLabels = useMemo(
    () => [
      getRiserEtchedTexture('L1', isToybox ? 'rgba(20, 62, 62, 0.7)' : 'rgba(255, 255, 255, 0.62)'),
      getRiserEtchedTexture('L2', isToybox ? 'rgba(20, 62, 62, 0.7)' : 'rgba(255, 255, 255, 0.62)'),
      getRiserEtchedTexture('L3', isToybox ? 'rgba(20, 62, 62, 0.7)' : 'rgba(255, 255, 255, 0.62)'),
      getRiserEtchedTexture('L4', isToybox ? 'rgba(20, 62, 62, 0.78)' : 'rgba(255, 243, 196, 0.85)'),
    ],
    [isToybox],
  );

  const obsLabels = useMemo(
    () => [
      getObsidianCornerLabelTexture('L1'),
      getObsidianCornerLabelTexture('L2'),
      getObsidianCornerLabelTexture('L3'),
      getObsidianCornerLabelTexture('L4'),
    ],
    [],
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
            {isObsidian ? (
              <meshPhysicalMaterial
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
                color={EXTRA_TIER_COLOR}
                roughness={isToybox ? 0.62 : 0.48}
                metalness={0.04}
                clearcoat={isToybox ? 0.08 : 0.22}
                clearcoatRoughness={0.45}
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
          {slopes[playerIdx] && (
            <SlideShape x={0} startH={h} stepHeight={stepHeight} stepDepth={stepDepth} width={0.8} />
          )}
        </group>
      );
    });
  };

  return (
    <group position={[0, 0.05, 0]}>
      {/* Soft grounding AO shadow beneath the entire staircase */}
      <mesh position={[0, -0.046, -0.2]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[3.55, 3.7]} />
        <meshBasicMaterial
          map={shadowTex}
          transparent
          opacity={isObsidian ? 0.55 : 0.42}
          depthWrite={false}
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
              smoothness={4}
              receiveShadow
              castShadow
              position={[0, yCenter, 0]}
            >
              {isObsidian ? (
                <meshPhysicalMaterial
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
                  color={toyboxColors[idx]}
                  roughness={0.62}
                  metalness={0.0}
                  clearcoat={0.08}
                  clearcoatRoughness={0.5}
                />
              ) : (
                <meshPhysicalMaterial
                  color={sageWoodColors[idx]}
                  roughness={0.48}
                  metalness={0.04}
                  clearcoat={0.22}
                  clearcoatRoughness={0.45}
                />
              )}
            </RoundedBox>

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

            {idx > 0 && slopes[0] && (
              <SlideShape x={-0.8} startH={h} stepHeight={stepHeight} stepDepth={stepDepth} width={0.8} />
            )}
            {idx > 0 && slopes[1] && (
              <SlideShape x={0.8} startH={h} stepHeight={stepHeight} stepDepth={stepDepth} width={0.8} />
            )}
          </group>
        );
      })}

      {/* Sculpted golden Victory Crown spectacle when match finishes; subtle star on Toybox idle */}
      {isVictory ? (
        <VictoryCrownSpectacle
          position={[0, stepHeight * 4 + 1.05, 1.0 - 3 * stepDepth]}
          active
        />
      ) : isToybox ? (
        <SummitTrophy
          position={[0, stepHeight * 4 + 0.58, 1.0 - 3 * stepDepth]}
          isVictory={false}
        />
      ) : null}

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
            shadowTex={shadowTex}
            onCollision={onCollision}
            onLanded={(pos) => onPieceLanded?.(pIdx, pos)}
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
  isObsidian = false,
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
  shadowTex?: THREE.CanvasTexture;
  onCollision?: () => void;
  onLanded?: (pos: [number, number, number]) => void;
}) {
  const ref = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const beaconRef = useRef<THREE.Mesh>(null);
  const rippleRef = useRef<THREE.Mesh>(null);
  const rippleStartRef = useRef<number | null>(null);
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
            rippleStartRef.current = performance.now();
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

  const beaconColor = isFrozen ? '#7DD3FC' : piece === 1 ? '#FFE66D' : '#FF6B6B';

  return (
    <group ref={ref} position={[x, yPos + 0.01, z]}>
      {/* Soft grounding contact shadow directly beneath piece (+ warm/coral glow on Obsidian frosted glass) */}
      {shadowTex && (
        <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.25, 24]} />
          <meshBasicMaterial map={shadowTex} transparent opacity={0.48} depthWrite={false} />
        </mesh>
      )}
      {isObsidian && (
        <mesh position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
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
      {/* Rotating turn beacon halo directly underneath active/frozen piece */}
      <mesh
        ref={beaconRef}
        position={[0, 0.008, 0]}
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
  isTopCardHighlighted = false,
}: {
  index: number;
  scattered: boolean;
  triviaTexture: THREE.Texture;
  bonusTexture: THREE.Texture;
  deckType: 'trivia' | 'bonus';
  isTopCardHighlighted?: boolean;
}) {
  const ref = useRef<THREE.Mesh>(null);

  const standardPos = useMemo(() => new THREE.Vector3(0, 0.014 + index * 0.02, 0), [index]);
  const standardRot = useMemo(
    () => new THREE.Euler(-Math.PI / 2, 0, (index - 5) * 0.015 + 0.04 * ((index % 3) - 1)),
    [index],
  );
  const scratchQuat = useMemo(() => new THREE.Quaternion(), []);
  const scratchPos = useMemo(() => new THREE.Vector3(), []);
  const scratchRot = useMemo(() => new THREE.Euler(), []);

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

  useFrame((state, delta) => {
    if (!ref.current) return;
    if (scattered) {
      ref.current.position.lerp(CARD_SCATTER_DATA[index % 10].pos, delta * 9);
      scratchQuat.setFromEuler(CARD_SCATTER_DATA[index % 10].rot);
      ref.current.quaternion.slerp(scratchQuat, delta * 9);
      return;
    }

    if (isTopCardHighlighted) {
      const t = state.clock.getElapsedTime();
      scratchPos.set(standardPos.x, standardPos.y + 0.048 + Math.sin(t * 3.2) * 0.015, standardPos.z);
      scratchRot.set(standardRot.x + 0.045, standardRot.y, standardRot.z + Math.sin(t * 1.6) * 0.03);
      ref.current.position.lerp(scratchPos, delta * 6);
      scratchQuat.setFromEuler(scratchRot);
      ref.current.quaternion.slerp(scratchQuat, delta * 6);
    } else {
      ref.current.position.lerp(standardPos, delta * 9);
      scratchQuat.setFromEuler(standardRot);
      ref.current.quaternion.slerp(scratchQuat, delta * 9);
    }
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
  const shadowTex = useMemo(() => getSoftShadowTexture(), []);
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

  return (
    <group position={position} rotation={rotation}>
      {/* Soft grounding contact shadow beneath the card stack */}
      <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.88, 1.08]} />
        <meshBasicMaterial map={shadowTex} transparent opacity={isObsidian ? 0.52 : 0.42} depthWrite={false} />
      </mesh>

      <DeckDrawBurst position={[0, 0, 0]} triggerCount={drawBurstCount} color={rimColor} />

      {isObsidian ? (
        <group position={[0, 0.006, 0]}>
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
        <group position={[0, 0.002, 0]}>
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
        <group position={[0, 0.002, 0]}>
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
