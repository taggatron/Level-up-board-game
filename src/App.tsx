import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Bot,
  Users,
  Wifi,
  Plus,
  LogOut,
  Minimize2,
  Maximize2,
  Share2,
  ShieldCheck,
  Volume2,
  VolumeX,
  Loader2,
  ArrowLeft,
  Sparkles,
  BookOpen,
  User as UserIcon,
  Star,
  Lock,
  Check,
  Palette,
} from 'lucide-react';
import { GameScene, preloadGameSceneAssets, type ScenePhase } from './GameScene';
import { AboutPrivacyModal } from './components/AboutPrivacyModal';
import {
  APP_VERSION,
  hideNativeSplashScreen,
  initNativeMobileExperience,
  shareRoomCode,
  triggerHapticImpact,
} from './native/mobileBridge';
import { soundEngine } from './lib/soundEngine';
import { ASCENT_KEY } from './science/ascent';
import './science/entry.css';
import {
  formatFirebaseAuthError,
  formatFirestoreError,
  getOnlineDb,
  isOnlineMultiplayerAvailable,
  OperationType,
  signInOnlineEmail,
  signInOnlineGuest,
  signOutOnline,
  signUpOnlineEmail,
  subscribeOnlineAuth,
} from './lib/firebase';
import {
  applyBonusEffect,
  awardBonusToPlayer,
  createLocalGameState,
  QUESTION_DECKS,
  QUESTION_SETS,
  resolveLocalTurn,
  restartLocalGame,
  rollNextBonus,
  type BonusType,
  type LocalGameState,
  type QuestionSetKey,
} from './game/localGameEngine';
import {
  awardRewardPoints,
  BOARD_THEMES,
  getBoardThemeDef,
  getNextLockedBoard,
  isBoardUnlocked,
  loadPlayerRewards,
  resetPlayerRewards,
  REWARD_POINTS,
  savePlayerRewards,
  selectBoardTheme,
  type BoardThemeId,
  type PlayerRewardsState,
} from './game/boardThemes';

const ScienceAscent = React.lazy(() => import('./science/ScienceAscent'));
const LOCAL_PLAYER1_KEY = 'tiered_tactics_p1_name_v1';
const LOCAL_PLAYER2_KEY = 'tiered_tactics_p2_name_v1';
const LOCAL_DECK_KEY = 'tiered_tactics_deck_v1';

function readStoredString(key: string, fallback: string): string {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    return window.localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function writeStoredString(key: string, value: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, value);
  } catch {
    // ignore storage failures
  }
}

function clearLocalProfileStorage(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(LOCAL_PLAYER1_KEY);
    window.localStorage.removeItem(LOCAL_PLAYER2_KEY);
    window.localStorage.removeItem(LOCAL_DECK_KEY);
    window.localStorage.removeItem(ASCENT_KEY);
  } catch {
    // ignore
  }
}

export default function App() {
  const [deckKey, setDeckKey] = useState<QuestionSetKey>(() => {
    const saved = readStoredString(LOCAL_DECK_KEY, 'biology');
    return saved in QUESTION_SETS ? (saved as QuestionSetKey) : 'biology';
  });
  const [player1Name, setPlayer1Name] = useState<string>(() =>
    readStoredString(LOCAL_PLAYER1_KEY, 'Player 1'),
  );
  const [player2Name, setPlayer2Name] = useState<string>(() =>
    readStoredString(LOCAL_PLAYER2_KEY, 'Player 2'),
  );
  const [isMuted, setIsMuted] = useState<boolean>(() => soundEngine.isMuted());
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [rewards, setRewards] = useState<PlayerRewardsState>(() => loadPlayerRewards());
  const [rewardToast, setRewardToast] = useState<{
    id: number;
    text: string;
    isUnlock?: boolean;
  } | null>(null);
  const rewardToastTimerRef = useRef<number | null>(null);
  const rewardToastIdRef = useRef(0);

  // Active match state (either offline local OR online room ID)
  const [localGame, setLocalGame] = useState<LocalGameState | null>(null);
  const [scienceOpen, setScienceOpen] = useState(false);
  const scienceBack = useRef<(() => void) | null>(null);
  const scienceSnapshot = useRef<() => Record<string, unknown>>(() => ({}));
  const [onlineGameId, setOnlineGameId] = useState<string | null>(null);
  const [showOnlinePanel, setShowOnlinePanel] = useState(false);
  const [scenePhase, setScenePhase] = useState<ScenePhase>('idle');

  // Optional Firebase Online Multiplayer auth state (never blocks offline play)
  const [onlineUser, setOnlineUser] = useState<User | null>(null);
  const [onlineBusy, setOnlineBusy] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [shareToast, setShareToast] = useState<string | null>(null);

  const showAboutRef = useRef(showAboutModal);
  const showOnlinePanelRef = useRef(showOnlinePanel);
  const activeMatchRef = useRef(Boolean(localGame || onlineGameId));
  showAboutRef.current = showAboutModal;
  showOnlinePanelRef.current = showOnlinePanel;
  activeMatchRef.current = Boolean(localGame || onlineGameId);

  // Persist player preferences locally
  useEffect(() => {
    writeStoredString(LOCAL_PLAYER1_KEY, player1Name);
  }, [player1Name]);

  useEffect(() => {
    writeStoredString(LOCAL_PLAYER2_KEY, player2Name);
  }, [player2Name]);

  useEffect(() => {
    writeStoredString(LOCAL_DECK_KEY, deckKey);
  }, [deckKey]);

  // Native mobile lifecycle + Web Audio unlock + Splash Screen fade-out
  useEffect(() => {
    void hideNativeSplashScreen();

    // Silently decode & pre-warm 3D textures/geometries while on the Home screen
    let idleId: number | null = null;
    let timeoutId: number | null = null;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(() => preloadGameSceneAssets(), { timeout: 1200 });
    } else {
      timeoutId = window.setTimeout(() => preloadGameSceneAssets(), 350);
    }

    const unlockOnce = () => {
      soundEngine.unlock();
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });

    const onVisibilityChange = () => {
      soundEngine.setAppActive(!document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const disposeNative = initNativeMobileExperience({
      onAppActiveChange: (isActive) => {
        soundEngine.setAppActive(isActive);
      },
      onHardwareBackButton: () => {
        if (scienceBack.current) {
          scienceBack.current();
          return true;
        }
        if (showAboutRef.current) {
          setShowAboutModal(false);
          return true;
        }
        if (activeMatchRef.current) {
          setLocalGame(null);
          setOnlineGameId(null);
          window.location.hash = '';
          return true;
        }
        if (showOnlinePanelRef.current) {
          setShowOnlinePanel(false);
          return true;
        }
        return false;
      },
    });

    return () => {
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      disposeNative();
    };
  }, []);

  // Only subscribe to Firebase Auth when user opens Online Rooms or has a room hash
  useEffect(() => {
    const hash = window.location.hash.slice(1).trim();
    if (hash) {
      setShowOnlinePanel(true);
    }
  }, []);

  useEffect(() => {
    if (!showOnlinePanel && !onlineGameId) return;
    if (!isOnlineMultiplayerAvailable()) return;
    const unsub = subscribeOnlineAuth((u) => {
      setOnlineUser(u);
    });
    return unsub;
  }, [showOnlinePanel, onlineGameId]);

  useEffect(() => {
    savePlayerRewards(rewards);
  }, [rewards]);

  useEffect(() => {
    return () => {
      if (rewardToastTimerRef.current !== null) {
        window.clearTimeout(rewardToastTimerRef.current);
      }
    };
  }, []);

  const showRewardToast = useCallback((text: string, isUnlock = false) => {
    if (rewardToastTimerRef.current !== null) {
      window.clearTimeout(rewardToastTimerRef.current);
    }
    const id = ++rewardToastIdRef.current;
    setRewardToast({ id, text, isUnlock });
    rewardToastTimerRef.current = window.setTimeout(() => {
      setRewardToast((cur) => (cur?.id === id ? null : cur));
      rewardToastTimerRef.current = null;
    }, isUnlock ? 3600 : 2200);
  }, []);

  const grantPoints = useCallback(
    (delta: number, label: string) => {
      if (delta <= 0) return;
      setRewards((prev) => {
        const { nextState, newlyUnlocked } = awardRewardPoints(prev, delta);
        if (newlyUnlocked.length > 0) {
          soundEngine.play('victory');
          showRewardToast(`Unlocked: ${newlyUnlocked[0].name}!`, true);
        } else {
          showRewardToast(`+${delta} pts · ${label}`, false);
        }
        return nextState;
      });
    },
    [showRewardToast],
  );

  const handleSelectBoardTheme = useCallback((boardId: BoardThemeId) => {
    setRewards((prev) => selectBoardTheme(prev, boardId));
  }, []);

  // Deterministic state snapshot for automated verification
  useEffect(() => {
      (window as unknown as { render_game_to_text?: () => string }).render_game_to_text = () =>
        JSON.stringify(scienceOpen ? {
          ...scienceSnapshot.current(), points: rewards.points, muted: isMuted,
        } : {
          screen: localGame ? 'local_game' : onlineGameId ? 'online_game' : 'home',
          mode: localGame?.mode ?? (onlineGameId ? 'online' : null),
          deckKey,
          status: localGame?.status ?? null,
          board: localGame?.board ?? null,
          turn: localGame?.turn ?? null,
          turnCount: localGame?.turnCount ?? 0,
          bonuses: localGame ? localGame.bonuses : null,
          winner: localGame?.winner ?? null,
          phase: scenePhase,
          muted: isMuted,
          points: rewards.points,
          selectedBoard: rewards.selectedBoard,
          aboutOpen: showAboutModal,
          onlinePanelOpen: showOnlinePanel,
        });
  }, [scienceOpen, localGame, onlineGameId, deckKey, scenePhase, isMuted, rewards.points, rewards.selectedBoard, showAboutModal, showOnlinePanel]);

  const handleToggleMute = useCallback(() => {
    const next = soundEngine.toggleMute();
    setIsMuted(next);
    triggerHapticImpact('light');
  }, []);

  const handleResetLocalData = useCallback(() => {
    clearLocalProfileStorage();
    setRewards(resetPlayerRewards());
    setPlayer1Name('Player 1');
    setPlayer2Name('Player 2');
    setDeckKey('biology');
    soundEngine.setMuted(false);
    setIsMuted(false);
  }, []);

  const startLocalMatch = (mode: 'solo' | 'pass_and_play') => {
    soundEngine.unlock();
    triggerHapticImpact('medium');
    const game = createLocalGameState({
      mode,
      player1Name,
      player2Name: mode === 'pass_and_play' ? player2Name : undefined,
      deckKey,
    });
    setOnlineGameId(null);
    setLocalGame(game);
  };

  const ensureOnlineProfile = async (user: User) => {
    const db = getOnlineDb();
    if (!db) return;
    const cleanName = player1Name.trim().slice(0, 50) || 'Player 1';
    await setDoc(
      doc(db, 'users', user.uid),
      { name: cleanName, updatedAt: serverTimestamp() },
      { merge: true },
    ).catch(() => {});
  };

  const handleOnlineCreateGame = async () => {
    if (!onlineUser) return;
    const db = getOnlineDb();
    if (!db) return;
    setOnlineBusy(true);
    setOnlineError(null);
    try {
      await ensureOnlineProfile(onlineUser);
      const cleanName = player1Name.trim().slice(0, 30) || 'Player 1';
      const gameRef = doc(collection(db, 'games'));
      await setDoc(gameRef, {
        id: gameRef.id,
        deckKey,
        status: 'waiting',
        players: [onlineUser.uid],
        playerNames: { [onlineUser.uid]: cleanName },
        turn: onlineUser.uid,
        board: [0, 0],
        winner: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setOnlineGameId(gameRef.id);
      window.location.hash = gameRef.id;
    } catch (error) {
      setOnlineError(formatFirestoreError(error, OperationType.CREATE, 'games'));
    } finally {
      setOnlineBusy(false);
    }
  };

  const handleOnlineJoinGame = async (rawGameId: string) => {
    const gameId = rawGameId.trim();
    if (!onlineUser || !gameId) return;
    if (/^SA-[A-Z0-9]{8}$/i.test(gameId)) {
      setOnlineError('This code is for Science Ascent. Select Online on the island map to join.');
      return;
    }
    const db = getOnlineDb();
    if (!db) return;
    setOnlineBusy(true);
    setOnlineError(null);
    try {
      await ensureOnlineProfile(onlineUser);
      const cleanName = player1Name.trim().slice(0, 30) || 'Player 2';
      const gRef = doc(db, 'games', gameId);
      const gSnap = await getDoc(gRef);
      if (!gSnap.exists()) {
        setOnlineError('Room not found. Double-check the Room ID.');
        return;
      }
      const data = gSnap.data();
      if (String(data.deckKey ?? '').startsWith('ascent_')) {
        setOnlineError('Open Science Ascent and select Online to join this race.');
        return;
      }
      const existingPlayers: string[] = Array.isArray(data.players) ? data.players : [];
      const alreadyParticipant = existingPlayers.includes(onlineUser.uid);
      if (!alreadyParticipant && data.status !== 'waiting') {
        setOnlineError('This room is already full or finished. Join an open room or create a new one.');
        return;
      }
      if (data.status === 'waiting' && existingPlayers[0] !== onlineUser.uid) {
        await updateDoc(gRef, {
          status: 'playing',
          players: [existingPlayers[0], onlineUser.uid],
          playerNames: {
            ...(data.playerNames || {}),
            [onlineUser.uid]: cleanName,
          },
          updatedAt: serverTimestamp(),
        });
      }
      setOnlineGameId(gameId);
      window.location.hash = gameId;
    } catch (error) {
      setOnlineError(formatFirestoreError(error, OperationType.UPDATE, `games/${gameId}`));
    } finally {
      setOnlineBusy(false);
    }
  };

  const handleShareCode = async (roomId: string) => {
    const res = await shareRoomCode(roomId, player1Name);
    if (res.ok) {
      setShareToast(res.method === 'clipboard' ? 'Room code copied!' : 'Invite shared!');
      window.setTimeout(() => setShareToast(null), 2200);
    } else if (!res.canceled && res.error) {
      setShareToast(res.error);
      window.setTimeout(() => setShareToast(null), 2600);
    }
  };

  if (scienceOpen) {
    return (
      <React.Suspense fallback={<div className="sa-loading" role="status">Finding the islands…</div>}>
        <ScienceAscent muted={isMuted} toggleMute={handleToggleMute} onLeave={() => setScienceOpen(false)}
          grantPoints={grantPoints} points={rewards.points} toast={rewardToast?.text}
          hardwareBack={scienceBack} snapshot={scienceSnapshot} />
      </React.Suspense>
    );
  }

  // === ACTIVE OFFLINE MATCH VIEW (FULL-BLEED 3D GAMEPLAY) ===
  if (localGame) {
    const activeTurnIndex: 0 | 1 = localGame.turn === localGame.players[0] ? 0 : 1;
    const isPassAndPlay = localGame.mode === 'pass_and_play';
    const isBotTurn = localGame.mode === 'solo' && activeTurnIndex === 1;
    const isMyTurn = isPassAndPlay ? true : activeTurnIndex === 0;
    const activeUid = localGame.players[activeTurnIndex];
    const displayedBonuses = isPassAndPlay
      ? localGame.bonuses[activeUid] || []
      : localGame.bonuses[localGame.players[0]] || [];
    const winnerName = localGame.winner ? localGame.playerNames[localGame.winner] : undefined;
    const isLightArena = getBoardThemeDef(rewards.selectedBoard).isLight;
    const hudButtonClass = isLightArena
      ? 'p-2.5 rounded-full bg-white/82 text-[#2C3E50] hover:bg-[#FFE66D]/70 border border-[#2C3E50]/15 transition-colors shadow-md backdrop-blur-[10px]'
      : 'p-2.5 rounded-full bg-[#141D29]/75 text-white hover:bg-[#4ECDC4]/30 border border-white/12 transition-colors shadow-lg backdrop-blur-[10px]';

    return (
      <div
        className={`game-viewport relative overflow-hidden ${
          isLightArena ? 'bg-[#EEF6F8]' : 'bg-[#0C1522]'
        }`}
      >
        <GameScene
          board={localGame.board}
          myPlayerIndex={isPassAndPlay ? activeTurnIndex : 0}
          myPlayerUid={localGame.players[0]}
          isMyTurn={isMyTurn}
          isBotTurn={isBotTurn}
          isPassAndPlay={isPassAndPlay}
          activeTurnPlayerIndex={activeTurnIndex}
          activeTurnPlayerName={localGame.playerNames[activeUid]}
          playerNames={[
            localGame.playerNames[localGame.players[0]],
            localGame.playerNames[localGame.players[1]],
          ]}
          onTurnEnd={(correct, isBot) => {
            setLocalGame((prev) => {
              if (!prev) return null;
              const turnIdx: 0 | 1 = isBot ? 1 : prev.turn === prev.players[0] ? 0 : 1;
              const next = resolveLocalTurn(prev, turnIdx, correct);
              if (!isBot && correct) {
                if (next.status === 'finished') {
                  grantPoints(REWARD_POINTS.MATCH_WIN, 'Victory!');
                } else {
                  grantPoints(REWARD_POINTS.CORRECT_ANSWER, 'Correct Answer');
                }
              } else if (isBot && next.status === 'finished') {
                grantPoints(REWARD_POINTS.MATCH_COMPLETE, 'Match Complete');
              }
              return next;
            });
          }}
          onBonusEarned={() => {
            setLocalGame((prev) => (prev ? awardBonusToPlayer(prev, prev.players[0]) : null));
            grantPoints(REWARD_POINTS.BONUS_EARNED, 'Bonus Earned');
          }}
          status={localGame.status}
          turnCount={localGame.turnCount}
          gameId={localGame.id}
          winner={localGame.winner}
          winnerName={winnerName}
          slopes={[
            Boolean(localGame.slopes[localGame.players[0]]),
            Boolean(localGame.slopes[localGame.players[1]]),
          ]}
          isFrozen={[
            localGame.activeEffects[localGame.players[0]] === 'fixed',
            localGame.activeEffects[localGame.players[1]] === 'fixed',
          ]}
          extraSteps={[
            localGame.extraSteps[localGame.players[0]] || 0,
            localGame.extraSteps[localGame.players[1]] || 0,
          ]}
          bonuses={displayedBonuses}
          onApplyBonus={(_, index) => {
            setLocalGame((prev) => {
              if (!prev) return null;
              const actor = prev.mode === 'pass_and_play' ? prev.turn : prev.players[0];
              return applyBonusEffect(prev, actor, index);
            });
            grantPoints(REWARD_POINTS.BONUS_USED, 'Power-Up Used');
          }}
          questions={QUESTION_SETS[localGame.deckKey]}
          deckKey={localGame.deckKey}
          boardTheme={rewards.selectedBoard}
          rewardPoints={rewards.points}
          onSelectBoardTheme={handleSelectBoardTheme}
          rewardToast={rewardToast}
          canRestart
          onRestart={() => setLocalGame((prev) => (prev ? restartLocalGame(prev) : null))}
          onLeave={() => {
            setLocalGame(null);
            setScenePhase('idle');
          }}
          onPhaseChange={setScenePhase}
        />

        {/* Floating Top-Right Frosted-Glass Controls (Safe-Area Aware) */}
        <div
          className="absolute z-20 flex items-center gap-1.5 sm:gap-2"
          style={{
            top: 'max(0.75rem, calc(var(--sat) + 0.5rem))',
            right: 'max(0.75rem, calc(var(--sar) + 0.5rem))',
          }}
        >
          <button
            id="btn-hud-mute"
            type="button"
            aria-label={isMuted ? 'Unmute sound' : 'Mute sound'}
            onClick={handleToggleMute}
            className={hudButtonClass}
          >
            {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            id="btn-hud-about"
            type="button"
            aria-label="About and Privacy"
            onClick={() => setShowAboutModal(true)}
            className={hudButtonClass}
          >
            <ShieldCheck className="w-4 h-4" />
          </button>
          <button
            id="btn-hud-leave"
            type="button"
            aria-label="Back to main menu"
            onClick={() => {
              triggerHapticImpact('light');
              setLocalGame(null);
              setScenePhase('idle');
            }}
            className="p-2.5 rounded-full bg-[#FF6B6B]/85 text-white hover:bg-[#E05252] border border-white/20 transition-colors shadow-lg backdrop-blur-[10px]"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
        </div>

        {showAboutModal && (
          <AboutPrivacyModal
            onClose={() => setShowAboutModal(false)}
            isMuted={isMuted}
            onToggleMute={handleToggleMute}
            onResetLocalData={handleResetLocalData}
            onlineUser={
              onlineUser
                ? {
                    uid: onlineUser.uid,
                    email: onlineUser.email,
                    isAnonymous: onlineUser.isAnonymous,
                  }
                : null
            }
            onOnlineAccountDeleted={() => setOnlineUser(null)}
          />
        )}
      </div>
    );
  }

  // === ACTIVE ONLINE ROOM VIEW ===
  if (onlineGameId && onlineUser) {
    return (
      <div className="app-scroll-shell bg-[#FFF9F2] flex flex-col relative">
        <div
          className="fixed inset-0 opacity-20 pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(#FF6B6B 0.5px, transparent 0.5px)',
            backgroundSize: '24px 24px',
          }}
        />
        <OnlineGameRoom
          gameId={onlineGameId}
          user={onlineUser}
          questions={QUESTION_SETS[deckKey]}
          isMuted={isMuted}
          onToggleMute={handleToggleMute}
          onOpenAbout={() => setShowAboutModal(true)}
          onShareCode={handleShareCode}
          shareToast={shareToast}
          boardTheme={rewards.selectedBoard}
          rewardPoints={rewards.points}
          onSelectBoardTheme={handleSelectBoardTheme}
          rewardToast={rewardToast}
          onGrantPoints={grantPoints}
          onLeave={() => {
            setOnlineGameId(null);
            window.location.hash = '';
            setScenePhase('idle');
          }}
          onPhaseChange={setScenePhase}
        />

        {showAboutModal && (
          <AboutPrivacyModal
            onClose={() => setShowAboutModal(false)}
            isMuted={isMuted}
            onToggleMute={handleToggleMute}
            onResetLocalData={handleResetLocalData}
            onlineUser={{
              uid: onlineUser.uid,
              email: onlineUser.email,
              isAnonymous: onlineUser.isAnonymous,
            }}
            onOnlineAccountDeleted={() => {
              setOnlineUser(null);
              setOnlineGameId(null);
              window.location.hash = '';
            }}
          />
        )}
      </div>
    );
  }

  // === HOME / SETUP SCREEN (OFFLINE-FIRST, MOBILE RESPONSIVE) ===
  return (
    <div id="home-screen" className="app-scroll-shell bg-[#FFF9F2] flex flex-col relative">
      <div
        className="fixed inset-0 opacity-20 pointer-events-none"
        style={{
          backgroundImage: 'radial-gradient(#FF6B6B 0.6px, transparent 0.6px)',
          backgroundSize: '24px 24px',
        }}
      />

      {/* Safe-Area Header */}
      <header className="safe-area-header bg-white border-b-4 border-[#FF6B6B] flex items-center justify-between gap-2 z-10 relative shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 sm:w-11 sm:h-11 bg-[#4ECDC4] rounded-xl border-2 border-[#2C3E50] flex items-center justify-center shadow-[3px_3px_0px_#2C3E50] shrink-0">
            <span className="font-display text-white font-bold text-lg sm:text-2xl">T</span>
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-2xl font-bold text-[#2C3E50] tracking-tight truncate leading-none">
              TIERED TACTICS
            </h1>
            <p className="text-[10px] sm:text-xs font-extrabold text-[#FF6B6B] uppercase tracking-widest mt-0.5 truncate">
              3D Science Trivia · v{APP_VERSION}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            id="btn-header-mute"
            type="button"
            aria-label={isMuted ? 'Unmute sound' : 'Mute sound'}
            onClick={handleToggleMute}
            className="p-2 sm:p-2.5 rounded-xl bg-[#FFF9F2] hover:bg-[#FFE66D]/40 border-2 border-[#2C3E50] shadow-[2px_2px_0px_#2C3E50] active:shadow-none active:translate-y-0.5 text-[#2C3E50]"
          >
            {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            id="btn-header-about-privacy"
            type="button"
            onClick={() => setShowAboutModal(true)}
            className="px-2.5 sm:px-3.5 py-2 rounded-xl bg-[#FFE66D] hover:bg-[#FFD166] border-2 border-[#2C3E50] shadow-[2px_2px_0px_#2C3E50] active:shadow-none active:translate-y-0.5 text-[#2C3E50] font-black text-[11px] sm:text-xs uppercase tracking-wider inline-flex items-center gap-1.5"
          >
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span className="hidden xs:inline sm:inline">Privacy</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main
        className="flex-1 w-full max-w-5xl mx-auto px-3.5 sm:px-6 py-4 sm:py-6 flex flex-col gap-5 relative z-10"
        style={{
          paddingBottom: 'max(1.5rem, calc(var(--sab) + 1rem))',
          paddingLeft: 'max(0.875rem, calc(var(--sal) + 0.75rem))',
          paddingRight: 'max(0.875rem, calc(var(--sar) + 0.75rem))',
        }}
      >
        <button type="button" id="btn-science-ascent" className="sa-entry"
          onClick={() => {
            soundEngine.unlock();
            triggerHapticImpact('light');
            setScienceOpen(true);
          }}>
          <span className="sa-entry-copy">
            <span>3D · Bot &amp; multiplayer</span>
            <strong>Science <em>Ascent</em></strong>
            <span className="sa-explore">Explore islands <ArrowLeft size={16} className="rotate-180" /></span>
          </span>
          <span className="sa-entry-art" aria-hidden="true">
            <span className="sa-sprite sprite-physics" />
            <span className="sa-sprite sprite-chemistry" />
            <span className="sa-sprite sprite-biology" />
            <span className="sa-sprite sprite-optics" />
          </span>
        </button>

        {/* Hero Play Mode Cards */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-4">
          {/* Solo vs Bot */}
          <div className="bg-white rounded-3xl border-4 border-[#FF6B6B] p-4 sm:p-5 shadow-[6px_6px_0px_#2C3E50] flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="w-11 h-11 rounded-2xl bg-[#FF6B6B] border-2 border-[#2C3E50] shadow-[3px_3px_0px_#2C3E50] flex items-center justify-center text-white">
                  <Bot className="w-6 h-6" />
                </div>
                <span className="text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                  Offline Ready
                </span>
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#2C3E50]">
                Solo vs Bot
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 font-medium mt-1">
                Race an AI rival up the 3D stepped board. Earn bonus power-ups on bot turns!
              </p>
            </div>
            <button
              id="btn-play-solo"
              type="button"
              onClick={() => startLocalMatch('solo')}
              className="w-full bg-[#FF6B6B] hover:bg-[#E05252] text-white border-2 border-[#2C3E50] font-black py-3 px-4 rounded-2xl transition-all shadow-[0_4px_0_#2C3E50] active:shadow-none active:translate-y-1 text-xs sm:text-sm uppercase tracking-widest inline-flex items-center justify-center gap-2"
            >
              <Sparkles className="w-4 h-4" />
              <span>Play Solo Now</span>
            </button>
          </div>

          {/* 2P Pass & Play */}
          <div className="bg-white rounded-3xl border-4 border-[#4ECDC4] p-4 sm:p-5 shadow-[6px_6px_0px_#2C3E50] flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="w-11 h-11 rounded-2xl bg-[#4ECDC4] border-2 border-[#2C3E50] shadow-[3px_3px_0px_#2C3E50] flex items-center justify-center text-white">
                  <Users className="w-6 h-6" />
                </div>
                <span className="text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full bg-cyan-100 text-cyan-900 border border-cyan-300">
                  2P Same Device
                </span>
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#2C3E50]">
                Pass &amp; Play
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 font-medium mt-1">
                Challenge a friend head-to-head on one screen with zero internet needed.
              </p>
            </div>
            <button
              id="btn-play-pass-and-play"
              type="button"
              onClick={() => startLocalMatch('pass_and_play')}
              className="w-full bg-[#4ECDC4] hover:bg-[#3BA9A2] text-white border-2 border-[#2C3E50] font-black py-3 px-4 rounded-2xl transition-all shadow-[0_4px_0_#2C3E50] active:shadow-none active:translate-y-1 text-xs sm:text-sm uppercase tracking-widest inline-flex items-center justify-center gap-2"
            >
              <Users className="w-4 h-4" />
              <span>Start 2P Match</span>
            </button>
          </div>

          {/* Optional Online Rooms */}
          <div className="bg-white rounded-3xl border-4 border-[#2C3E50] p-4 sm:p-5 shadow-[6px_6px_0px_#FFE66D] flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="w-11 h-11 rounded-2xl bg-[#FFE66D] border-2 border-[#2C3E50] shadow-[3px_3px_0px_#2C3E50] flex items-center justify-center text-[#2C3E50]">
                  <Wifi className="w-6 h-6" />
                </div>
                <span className="text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                  Optional Cloud
                </span>
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#2C3E50]">
                Online Rooms
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 font-medium mt-1">
                Host a live room, share your room code, or join a friend&apos;s match online.
              </p>
            </div>
            <button
              id="btn-toggle-online-rooms"
              type="button"
              onClick={() => {
                triggerHapticImpact('light');
                setShowOnlinePanel((v) => !v);
              }}
              className="w-full bg-[#2C3E50] hover:bg-[#1A252F] text-white border-2 border-[#2C3E50] font-black py-3 px-4 rounded-2xl transition-all shadow-[0_4px_0_#FF6B6B] active:shadow-none active:translate-y-1 text-xs sm:text-sm uppercase tracking-widest inline-flex items-center justify-center gap-2"
            >
              <Wifi className="w-4 h-4" />
              <span>{showOnlinePanel ? 'Hide Online Rooms' : 'Open Online Rooms'}</span>
            </button>
          </div>
        </section>

        {/* Subject Deck Picker + Player Names */}
        <section className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          {/* Subject Deck Selector */}
          <div className="lg:col-span-3 bg-white rounded-3xl border-4 border-[#2C3E50] p-4 sm:p-5 shadow-[5px_5px_0px_#4ECDC4]">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#FF6B6B]" />
                <h3 className="font-display text-base sm:text-lg font-bold text-[#2C3E50]">
                  Science Question Deck
                </h3>
              </div>
              <span className="text-[11px] font-black text-slate-400 uppercase tracking-wider">
                {QUESTION_SETS[deckKey].length} Cards
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {QUESTION_DECKS.map((deck) => {
                const selected = deckKey === deck.key;
                return (
                  <button
                    key={deck.key}
                    id={`btn-deck-${deck.key}`}
                    type="button"
                    onClick={() => {
                      triggerHapticImpact('light');
                      setDeckKey(deck.key);
                    }}
                    className={`text-left p-2.5 sm:p-3 rounded-2xl border-2 transition-all ${
                      selected
                        ? 'bg-[#FFE66D] border-[#2C3E50] shadow-[3px_3px_0px_#2C3E50] -translate-y-0.5'
                        : 'bg-[#FFF9F2] border-slate-200 hover:border-[#2C3E50]/50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 border border-[#2C3E50]/40"
                        style={{ backgroundColor: deck.accent }}
                      />
                      <span className="font-black text-xs sm:text-sm text-[#2C3E50] truncate">
                        {deck.label}
                      </span>
                    </div>
                    <p className="text-[10px] sm:text-[11px] text-slate-600 font-medium mt-1 line-clamp-2">
                      {deck.subtitle}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Player Names Card */}
          <div className="lg:col-span-2 bg-white rounded-3xl border-4 border-[#2C3E50] p-4 sm:p-5 shadow-[5px_5px_0px_#FF6B6B] flex flex-col justify-between gap-3">
            <div className="flex items-center gap-2">
              <UserIcon className="w-4 h-4 text-[#4ECDC4]" />
              <h3 className="font-display text-base sm:text-lg font-bold text-[#2C3E50]">
                Player Names
              </h3>
            </div>
            <div className="flex flex-col gap-2.5">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                  Player 1 (Yellow Square)
                </span>
                <input
                  id="input-player1-name"
                  type="text"
                  maxLength={24}
                  value={player1Name}
                  onChange={(e) => setPlayer1Name(e.target.value)}
                  placeholder="Player 1"
                  className="w-full rounded-xl border-2 border-slate-300 focus:border-[#4ECDC4] focus:outline-none px-3 py-2 text-sm font-bold text-[#2C3E50] bg-[#FFF9F2]"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                  Player 2 (Pass &amp; Play Red Triangle)
                </span>
                <input
                  id="input-player2-name"
                  type="text"
                  maxLength={24}
                  value={player2Name}
                  onChange={(e) => setPlayer2Name(e.target.value)}
                  placeholder="Player 2"
                  className="w-full rounded-xl border-2 border-slate-300 focus:border-[#FF6B6B] focus:outline-none px-3 py-2 text-sm font-bold text-[#2C3E50] bg-[#FFF9F2]"
                />
              </label>
            </div>
          </div>
        </section>

        {/* 3D Board Styles & Points Rewards */}
        {(() => {
          const nextLocked = getNextLockedBoard(rewards.points);
          const progressPct = nextLocked
            ? Math.min(100, Math.round((rewards.points / nextLocked.unlockPoints) * 100))
            : 100;
          return (
            <section
              id="board-rewards-section"
              className="bg-white rounded-3xl border-4 border-[#2C3E50] p-4 sm:p-5 shadow-[5px_5px_0px_#FFE66D]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <Palette className="w-4 h-4 text-[#4ECDC4]" />
                  <h3 className="font-display text-base sm:text-lg font-bold text-[#2C3E50]">
                    3D Board Styles &amp; Rewards
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FFE66D]/50 border-2 border-[#2C3E50] text-[11px] font-black text-[#2C3E50]">
                    <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-600" />
                    <span>{rewards.points} pts</span>
                  </span>
                  <span className="text-[11px] font-bold text-slate-500 hidden sm:inline">
                    {nextLocked
                      ? `${nextLocked.unlockPoints - rewards.points} pts to ${nextLocked.name}`
                      : 'All 4 Boards Unlocked!'}
                  </span>
                </div>
              </div>

              <div className="w-full h-2 rounded-full bg-slate-100 border border-slate-200 overflow-hidden mb-3.5">
                <div
                  className="h-full bg-gradient-to-r from-[#4ECDC4] to-[#FFE66D] transition-all duration-500"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                {BOARD_THEMES.map((def) => {
                  const unlocked = isBoardUnlocked(def.id, rewards.points);
                  const active = rewards.selectedBoard === def.id;
                  return (
                    <button
                      key={def.id}
                      id={`btn-board-${def.id}`}
                      type="button"
                      disabled={!unlocked}
                      onClick={() => {
                        if (!unlocked) return;
                        triggerHapticImpact('light');
                        handleSelectBoardTheme(def.id);
                      }}
                      className={`text-left rounded-2xl border-2 p-2.5 transition-all flex flex-col gap-2 ${
                        active
                          ? 'bg-[#FFE66D]/30 border-[#2C3E50] shadow-[3px_3px_0px_#2C3E50] -translate-y-0.5'
                          : unlocked
                            ? 'bg-[#FFF9F2] border-slate-200 hover:border-[#2C3E50]/60'
                            : 'bg-slate-50 border-slate-200 opacity-65 cursor-not-allowed'
                      }`}
                    >
                      <div
                        className="w-full h-14 rounded-xl border border-[#2C3E50]/20 relative overflow-hidden flex items-center justify-center"
                        style={{ background: def.swatchBg }}
                      >
                        <div
                          className="w-12 h-5 rounded-md border border-white/40 shadow-md -rotate-6 flex items-center justify-center"
                          style={{ backgroundColor: def.swatchSurface }}
                        >
                          <span
                            className="w-3 h-3 rounded-sm"
                            style={{ backgroundColor: def.swatchAccent }}
                          />
                        </div>
                        {!unlocked && (
                          <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-0.5 rounded-full bg-[#2C3E50]/85 text-white px-1.5 py-0.5 text-[9px] font-black">
                            <Lock className="w-2.5 h-2.5" />
                            {def.unlockPoints}
                          </span>
                        )}
                      </div>
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-black text-xs text-[#2C3E50] truncate">
                            {def.name}
                          </span>
                          {active && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                        </div>
                        <p className="text-[10px] text-slate-600 font-medium line-clamp-1 mt-0.5">
                          {def.subtitle}
                        </p>
                      </div>
                      <span
                        className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full w-fit ${
                          active
                            ? 'bg-[#2C3E50] text-[#FFE66D]'
                            : unlocked
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {active ? 'Active' : unlocked ? 'Unlocked' : `${def.unlockPoints} pts`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })()}

        {/* Optional Online Multiplayer Panel */}
        {showOnlinePanel && (
          <OnlineLobbyPanel
            user={onlineUser}
            busy={onlineBusy}
            error={onlineError}
            onClearError={() => setOnlineError(null)}
            onCreateGame={() => void handleOnlineCreateGame()}
            onJoinGame={(id) => void handleOnlineJoinGame(id)}
            onAuthUserChange={(u) => setOnlineUser(u)}
            onError={(msg) => setOnlineError(msg)}
          />
        )}
      </main>

      {showAboutModal && (
        <AboutPrivacyModal
          onClose={() => setShowAboutModal(false)}
          isMuted={isMuted}
          onToggleMute={handleToggleMute}
          onResetLocalData={handleResetLocalData}
          onlineUser={
            onlineUser
              ? {
                  uid: onlineUser.uid,
                  email: onlineUser.email,
                  isAnonymous: onlineUser.isAnonymous,
                }
              : null
          }
          onOnlineAccountDeleted={() => setOnlineUser(null)}
        />
      )}
    </div>
  );
}

function OnlineLobbyPanel({
  user,
  busy,
  error,
  onClearError,
  onCreateGame,
  onJoinGame,
  onAuthUserChange,
  onError,
}: {
  user: User | null;
  busy: boolean;
  error: string | null;
  onClearError: () => void;
  onCreateGame: () => void;
  onJoinGame: (id: string) => void;
  onAuthUserChange: (u: User | null) => void;
  onError: (msg: string) => void;
}) {
  const [authMode, setAuthMode] = useState<'guest' | 'signin' | 'signup'>('guest');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [joinId, setJoinId] = useState(() =>
    typeof window !== 'undefined' ? window.location.hash.slice(1).trim() : '',
  );
  const [waitingGames, setWaitingGames] = useState<Array<{ id: string }>>([]);

  useEffect(() => {
    if (!user) {
      setWaitingGames([]);
      return;
    }
    const db = getOnlineDb();
    if (!db) return;
    const q = query(collection(db, 'games'), where('status', '==', 'waiting'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setWaitingGames(snap.docs.filter(d => !String(d.get('deckKey') ?? '').startsWith('ascent_')).map(d => ({ id: d.id })));
      },
      (err) => {
        onError(formatFirestoreError(err, OperationType.LIST, 'games'));
      },
    );
    return unsub;
  }, [user, onError]);

  const handleGuestConnect = async () => {
    setAuthLoading(true);
    onClearError();
    try {
      const u = await signInOnlineGuest();
      onAuthUserChange(u);
    } catch (err) {
      onError(formatFirebaseAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    onClearError();
    try {
      const u =
        authMode === 'signup'
          ? await signUpOnlineEmail(email, password)
          : await signInOnlineEmail(email, password);
      onAuthUserChange(u);
      setPassword('');
    } catch (err) {
      onError(formatFirebaseAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  return (
    <section
      id="online-lobby-panel"
      className="bg-white rounded-3xl border-4 border-[#2C3E50] p-4 sm:p-6 shadow-[6px_6px_0px_#2C3E50] flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-lg sm:text-xl font-bold text-[#2C3E50]">
            Online Multiplayer Rooms
          </h3>
          <p className="text-xs text-slate-500 font-medium">
            Connect as a quick guest or with an optional email account to play across devices.
          </p>
        </div>
        {user && (
          <button
            type="button"
            onClick={() => void signOutOnline().then(() => onAuthUserChange(null))}
            className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 border-2 border-[#2C3E50] text-xs font-black uppercase tracking-wider inline-flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border-2 border-[#FF6B6B] px-3.5 py-2.5 text-xs font-bold text-[#B91C1C]">
          {error}
        </div>
      )}

      {!user ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setAuthMode('guest')}
              className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider border-2 ${
                authMode === 'guest'
                  ? 'bg-[#4ECDC4] text-white border-[#2C3E50]'
                  : 'bg-[#FFF9F2] text-[#2C3E50] border-slate-200'
              }`}
            >
              Quick Guest
            </button>
            <button
              type="button"
              onClick={() => setAuthMode('signin')}
              className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider border-2 ${
                authMode === 'signin'
                  ? 'bg-[#FFE66D] text-[#2C3E50] border-[#2C3E50]'
                  : 'bg-[#FFF9F2] text-[#2C3E50] border-slate-200'
              }`}
            >
              Email Sign In
            </button>
            <button
              type="button"
              onClick={() => setAuthMode('signup')}
              className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider border-2 ${
                authMode === 'signup'
                  ? 'bg-[#FFE66D] text-[#2C3E50] border-[#2C3E50]'
                  : 'bg-[#FFF9F2] text-[#2C3E50] border-slate-200'
              }`}
            >
              Create Account
            </button>
          </div>

          {authMode === 'guest' ? (
            <button
              id="btn-online-guest-signin"
              type="button"
              disabled={authLoading}
              onClick={() => void handleGuestConnect()}
              className="w-full sm:w-auto self-start bg-[#4ECDC4] hover:bg-[#3BA9A2] disabled:opacity-50 text-white border-2 border-[#2C3E50] font-black py-3 px-6 rounded-2xl shadow-[0_3px_0_#2C3E50] active:shadow-none active:translate-y-0.5 text-xs uppercase tracking-widest inline-flex items-center gap-2"
            >
              {authLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wifi className="w-4 h-4" />}
              <span>{authLoading ? 'Connecting…' : 'Connect as Guest'}</span>
            </button>
          ) : (
            <form onSubmit={handleEmailSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email address"
                className="rounded-xl border-2 border-slate-300 focus:border-[#4ECDC4] focus:outline-none px-3 py-2.5 text-sm font-bold text-[#2C3E50] bg-[#FFF9F2]"
              />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password (6+ chars)"
                className="rounded-xl border-2 border-slate-300 focus:border-[#4ECDC4] focus:outline-none px-3 py-2.5 text-sm font-bold text-[#2C3E50] bg-[#FFF9F2]"
              />
              <button
                type="submit"
                disabled={authLoading}
                className="bg-[#2C3E50] hover:bg-[#1A252F] disabled:opacity-50 text-white border-2 border-[#2C3E50] font-black py-2.5 px-4 rounded-xl text-xs uppercase tracking-widest"
              >
                {authLoading ? 'Please wait…' : authMode === 'signup' ? 'Create Account' : 'Sign In'}
              </button>
            </form>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl bg-[#FFF9F2] border-2 border-[#FF6B6B] p-4 flex flex-col justify-between gap-3">
            <div>
              <h4 className="font-display text-base font-bold text-[#2C3E50]">Host New Room</h4>
              <p className="text-xs text-slate-600 font-medium mt-0.5">
                Create a live 3D board room and invite a friend with a shareable room code.
              </p>
            </div>
            <button
              id="btn-online-create-room"
              type="button"
              disabled={busy}
              onClick={onCreateGame}
              className="w-full bg-[#FF6B6B] hover:bg-[#E05252] disabled:opacity-50 text-white border-2 border-[#2C3E50] font-black py-2.5 px-4 rounded-xl shadow-[0_3px_0_#2C3E50] active:shadow-none active:translate-y-0.5 text-xs uppercase tracking-widest inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>{busy ? 'Creating…' : 'Create Online Room'}</span>
            </button>
          </div>

          <div className="rounded-2xl bg-[#FFF9F2] border-2 border-[#2C3E50] p-4 flex flex-col justify-between gap-3">
            <div>
              <h4 className="font-display text-base font-bold text-[#2C3E50]">Join via Room ID</h4>
              <p className="text-xs text-slate-600 font-medium mt-0.5">
                Paste a friend&apos;s room code to jump straight into their game.
              </p>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Room ID"
                value={joinId}
                onChange={(e) => setJoinId(e.target.value)}
                className="flex-1 min-w-0 rounded-xl border-2 border-slate-300 focus:border-[#4ECDC4] focus:outline-none px-3 py-2 text-xs sm:text-sm font-bold text-[#2C3E50] bg-white"
              />
              <button
                type="button"
                disabled={!joinId.trim() || busy}
                onClick={() => onJoinGame(joinId)}
                className="bg-[#2C3E50] hover:bg-[#1A252F] disabled:opacity-40 text-white font-black py-2 px-4 rounded-xl text-xs uppercase tracking-widest shrink-0"
              >
                Join
              </button>
            </div>
          </div>

          {waitingGames.length > 0 && (
            <div className="md:col-span-2">
              <h4 className="text-[11px] font-black uppercase tracking-widest text-slate-400 mb-2">
                Open Waiting Rooms
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {waitingGames.map((g) => (
                  <div
                    key={g.id}
                    className="bg-[#FFF9F2] border-2 border-[#4ECDC4] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2"
                  >
                    <span className="font-mono text-xs font-bold text-[#2C3E50] truncate">
                      {g.id}
                    </span>
                    <button
                      type="button"
                      onClick={() => onJoinGame(g.id)}
                      className="bg-[#4ECDC4] hover:bg-[#3BA9A2] text-white font-black text-[11px] px-3 py-1.5 rounded-lg uppercase tracking-wider shrink-0"
                    >
                      Join
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function OnlineGameRoom({
  gameId,
  user,
  questions,
  isMuted,
  onToggleMute,
  onOpenAbout,
  onShareCode,
  shareToast,
  boardTheme,
  rewardPoints,
  onSelectBoardTheme,
  rewardToast,
  onGrantPoints,
  onLeave,
  onPhaseChange,
}: {
  gameId: string;
  user: User;
  questions: (typeof QUESTION_SETS)[QuestionSetKey];
  isMuted: boolean;
  onToggleMute: () => void;
  onOpenAbout: () => void;
  onShareCode: (roomId: string) => void;
  shareToast: string | null;
  boardTheme: BoardThemeId;
  rewardPoints: number;
  onSelectBoardTheme: (boardId: BoardThemeId) => void;
  rewardToast: { id: number; text: string; isUnlock?: boolean } | null;
  onGrantPoints: (delta: number, label: string) => void;
  onLeave: () => void;
  onPhaseChange: (phase: ScenePhase) => void;
}) {
  const [game, setGame] = useState<any>(null);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (game?.status === 'playing') {
      setIsFullscreen(true);
    }
  }, [game?.status]);

  useEffect(() => {
    const db = getOnlineDb();
    if (!db) {
      setRoomError('Online connection unavailable.');
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'games', gameId),
      (docSnap) => {
        if (docSnap.exists() && !String(docSnap.get('deckKey') ?? '').startsWith('ascent_')) {
          setGame(docSnap.data());
        } else {
          setRoomError('This room no longer exists.');
        }
      },
      (err) => {
        setRoomError(formatFirestoreError(err, OperationType.GET, `games/${gameId}`));
      },
    );
    return unsub;
  }, [gameId]);

  const isHost = game?.players?.[0] === user.uid;
  const isBotTurn = Boolean(game?.turn?.startsWith('bot_'));

  const handleAddBot = async () => {
    const db = getOnlineDb();
    if (!db || !game || game.status !== 'waiting' || !isHost) return;
    const botId = `bot_${Math.random().toString(36).slice(2, 11)}`;
    const botNames = ['Bot Alpha', 'Circuit', 'Byte', 'Bot Omega', 'Crank', 'Sprocket'];
    const botName = botNames[Math.floor(Math.random() * botNames.length)];
    try {
      await updateDoc(doc(db, 'games', gameId), {
        status: 'playing',
        players: [game.players[0], botId],
        playerNames: {
          ...(game.playerNames || {}),
          [botId]: `🤖 ${botName}`,
        },
        updatedAt: serverTimestamp(),
      });
    } catch (e) {
      setRoomError(formatFirestoreError(e, OperationType.UPDATE, `games/${gameId}`));
    }
  };

  const handleRestart = async () => {
    const db = getOnlineDb();
    if (!db || !game || game.status !== 'finished' || !isHost) return;
    try {
      await updateDoc(doc(db, 'games', gameId), {
        status: 'playing',
        board: [0, 0],
        turn: game.players[0],
        turnCount: 0,
        winner: '',
        bonuses: {},
        activeEffects: {},
        slopes: {},
        extraSteps: {},
        lastEarnedBonus: {},
        updatedAt: serverTimestamp(),
      });
    } catch (e) {
      setRoomError(formatFirestoreError(e, OperationType.UPDATE, `games/${gameId}`));
    }
  };

  if (roomError) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="bg-white border-4 border-[#2C3E50] rounded-3xl p-6 max-w-sm w-full text-center shadow-[6px_6px_0_#2C3E50]">
          <p className="font-bold text-sm text-[#B91C1C] mb-4">{roomError}</p>
          <button
            type="button"
            onClick={onLeave}
            className="w-full bg-[#4ECDC4] text-white border-2 border-[#2C3E50] font-black py-2.5 rounded-xl text-xs uppercase tracking-widest"
          >
            Back to Menu
          </button>
        </div>
      </div>
    );
  }

  if (!game) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <Loader2 className="animate-spin text-[#FF6B6B] h-10 w-10" />
      </div>
    );
  }

  const myPlayerIndex = game.players.indexOf(user.uid);
  const isMyTurn = game.turn === user.uid;

  const handleTurnEnd = async (correct: boolean, isBot = false) => {
    const db = getOnlineDb();
    if (!db || game.status !== 'playing') return;
    if (!isBot && !isMyTurn) return;
    if (isBot && (!isHost || !isBotTurn)) return;

    const turnIndex = isBot ? 1 : myPlayerIndex;
    const playerUid = isBot ? game.players[1] : user.uid;
    const isFixed = game.activeEffects?.[playerUid] === 'fixed';

    const newBoard = [...game.board];
    const newEffects = { ...(game.activeEffects || {}) };
    const newSlopes = { ...(game.slopes || {}) };

    if (correct) {
      if (isFixed) {
        delete newEffects[playerUid];
      } else {
        newBoard[turnIndex] += 1;
      }
    } else if (isFixed) {
      delete newEffects[playerUid];
    }

    if (newSlopes[playerUid]) {
      delete newSlopes[playerUid];
    }

    const targetSteps = 3 + (game.extraSteps?.[playerUid] || 0);
    const hasWon = newBoard[turnIndex] >= targetSteps;
    const nextTurn = isBot ? game.players[0] : game.players[1];

    try {
      const gRef = doc(db, 'games', gameId);
      if (hasWon) {
        await updateDoc(gRef, {
          board: newBoard,
          activeEffects: newEffects,
          status: 'finished',
          winner: isBot ? game.turn : user.uid,
          updatedAt: serverTimestamp(),
        });
        if (!isBot) {
          onGrantPoints(REWARD_POINTS.MATCH_WIN, 'Victory!');
        } else {
          onGrantPoints(REWARD_POINTS.MATCH_COMPLETE, 'Match Complete');
        }
      } else {
        await updateDoc(gRef, {
          board: newBoard,
          activeEffects: newEffects,
          slopes: newSlopes,
          turn: nextTurn,
          turnCount: (game.turnCount || 0) + 1,
          botBonusAnswered: false,
          updatedAt: serverTimestamp(),
        });
        if (!isBot && correct) {
          onGrantPoints(REWARD_POINTS.CORRECT_ANSWER, 'Correct Answer');
        }
      }
    } catch (error) {
      setRoomError(formatFirestoreError(error, OperationType.UPDATE, `games/${gameId}`));
    }
  };

  const handleBonusEarned = async () => {
    const db = getOnlineDb();
    if (!db) return;
    const lastBonus = game.lastEarnedBonus?.[user.uid] as BonusType | undefined;
    const randomBonus = rollNextBonus(lastBonus);
    const userBonuses = game.bonuses?.[user.uid] || [];
    try {
      await updateDoc(doc(db, 'games', gameId), {
        bonuses: {
          ...(game.bonuses || {}),
          [user.uid]: [...userBonuses, randomBonus],
        },
        lastEarnedBonus: {
          ...(game.lastEarnedBonus || {}),
          [user.uid]: randomBonus,
        },
        updatedAt: serverTimestamp(),
      });
      onGrantPoints(REWARD_POINTS.BONUS_EARNED, 'Bonus Earned');
    } catch {
      // Non-fatal
    }
  };

  const applyBonus = async (bonus: string, index: number) => {
    const db = getOnlineDb();
    if (!db || !isMyTurn) return;

    const userBonuses = [...(game.bonuses?.[user.uid] || [])];
    userBonuses.splice(index, 1);

    const opIdx = myPlayerIndex === 0 ? 1 : 0;
    const opUid = game.players[opIdx];

    const dbUpdate: Record<string, unknown> = {
      bonuses: {
        ...(game.bonuses || {}),
        [user.uid]: userBonuses,
      },
      updatedAt: serverTimestamp(),
    };

    if (bonus === 'slope_opponent') {
      dbUpdate.slopes = { ...(game.slopes || {}), [opUid]: true };
      const newBoard = [...game.board];
      newBoard[opIdx] = -1;
      dbUpdate.board = newBoard;
    } else if (bonus === 'stay_fixed') {
      dbUpdate.activeEffects = { ...(game.activeEffects || {}), [opUid]: 'fixed' };
    } else if (bonus === 'add_steps') {
      dbUpdate.extraSteps = {
        ...(game.extraSteps || {}),
        [opUid]: (game.extraSteps?.[opUid] || 0) + 2,
      };
    }

    try {
      await updateDoc(doc(db, 'games', gameId), dbUpdate);
    } catch {
      // Non-fatal
    }
  };

  const winnerName = game.winner ? game.playerNames?.[game.winner] : undefined;
  const syncedQuestions =
    typeof game.deckKey === 'string' && game.deckKey in QUESTION_SETS
      ? QUESTION_SETS[game.deckKey as QuestionSetKey]
      : questions;

  return (
    <div
      className="flex-1 max-w-6xl w-full mx-auto p-3.5 sm:p-6 flex flex-col md:flex-row gap-4 md:gap-6 relative z-10"
      style={{
        paddingTop: 'max(0.875rem, calc(var(--sat) + 0.5rem))',
        paddingBottom: 'max(1rem, calc(var(--sab) + 0.75rem))',
      }}
    >
      {/* 3D Viewport */}
      <div
        className={
          isFullscreen
            ? 'fixed inset-0 z-[100] bg-[#1A252F]'
            : 'flex-1 rounded-3xl overflow-hidden shadow-xl border-4 border-[#2C3E50] bg-[#1A252F] h-[52dvh] md:h-auto md:min-h-[60dvh] relative'
        }
      >
        <div
          className="absolute z-20 flex items-center gap-1.5"
          style={
            isFullscreen
              ? {
                  top: 'max(0.75rem, calc(var(--sat) + 0.5rem))',
                  right: 'max(0.75rem, calc(var(--sar) + 0.5rem))',
                }
              : { top: '0.75rem', right: '0.75rem' }
          }
        >
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted ? 'Unmute sound' : 'Mute sound'}
            className="p-2.5 rounded-full bg-[#2C3E50]/85 text-white hover:bg-[#4ECDC4] border border-white/20 shadow-lg backdrop-blur"
          >
            {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onOpenAbout}
            aria-label="About and Privacy"
            className="p-2.5 rounded-full bg-[#2C3E50]/85 text-white hover:bg-[#4ECDC4] border border-white/20 shadow-lg backdrop-blur"
          >
            <ShieldCheck className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            aria-label={isFullscreen ? 'Show room details' : 'Expand 3D board'}
            className="p-2.5 rounded-full bg-[#2C3E50]/85 text-white hover:bg-[#4ECDC4] border border-white/20 shadow-lg backdrop-blur"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>

        <GameScene
          board={game.board}
          myPlayerIndex={myPlayerIndex}
          myPlayerUid={user.uid}
          isMyTurn={isMyTurn}
          isBotTurn={isBotTurn && isHost}
          playerNames={[
            game.playerNames?.[game.players[0]] || 'Player 1',
            game.playerNames?.[game.players[1]] || 'Waiting…',
          ]}
          onTurnEnd={handleTurnEnd}
          onBonusEarned={handleBonusEarned}
          status={game.status}
          turnCount={game.turnCount || 0}
          gameId={gameId}
          winner={game.winner}
          winnerName={winnerName}
          slopes={[Boolean(game.slopes?.[game.players[0]]), Boolean(game.slopes?.[game.players[1]])]}
          isFrozen={[
            game.activeEffects?.[game.players[0]] === 'fixed',
            game.activeEffects?.[game.players[1]] === 'fixed',
          ]}
          extraSteps={[
            game.extraSteps?.[game.players[0]] || 0,
            game.extraSteps?.[game.players[1]] || 0,
          ]}
          bonuses={game.bonuses?.[user.uid] || []}
          onApplyBonus={applyBonus}
          questions={syncedQuestions}
          deckKey={
            typeof game.deckKey === 'string' && game.deckKey in QUESTION_SETS
              ? (game.deckKey as QuestionSetKey)
              : undefined
          }
          boardTheme={boardTheme}
          rewardPoints={rewardPoints}
          onSelectBoardTheme={onSelectBoardTheme}
          rewardToast={rewardToast}
          canRestart={isHost}
          onRestart={() => void handleRestart()}
          onLeave={onLeave}
          onPhaseChange={onPhaseChange}
        />
      </div>

      {/* Room Sidebar */}
      <div className="w-full md:w-80 flex flex-col gap-4">
        <div className="bg-white p-4 sm:p-5 rounded-3xl border-4 border-[#FF6B6B] text-center shadow-[5px_5px_0px_#2C3E50]">
          <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-2.5">
            Online Room Code
          </h3>
          <div className="flex items-center gap-2 mb-3">
            <span className="text-xs font-mono bg-[#FFF9F2] border-2 border-[#2C3E50] py-2 px-3 rounded-xl font-bold text-[#2C3E50] select-all break-all flex-1 text-center">
              {gameId}
            </span>
            <button
              type="button"
              onClick={() => onShareCode(gameId)}
              aria-label="Share room code"
              className="p-2.5 rounded-xl bg-[#FFE66D] hover:bg-[#FFD166] border-2 border-[#2C3E50] text-[#2C3E50] shadow-[2px_2px_0px_#2C3E50] active:shadow-none active:translate-y-0.5 shrink-0"
            >
              <Share2 className="w-4 h-4" />
            </button>
          </div>
          {shareToast && (
            <p className="text-[11px] font-black text-emerald-700 mb-2">{shareToast}</p>
          )}

          <div className="space-y-2.5 text-left">
            <div
              className={`p-3 rounded-xl border-2 flex items-center justify-between ${
                game.turn === game.players[0]
                  ? 'bg-[#FFE66D] border-[#2C3E50]'
                  : 'bg-slate-50 border-transparent opacity-65'
              }`}
            >
              <span className="font-bold text-[#2C3E50] text-sm truncate">
                {game.playerNames?.[game.players[0]] || 'Player 1'} (Yellow)
              </span>
              {myPlayerIndex === 0 && (
                <span className="text-[10px] bg-black/10 px-2 py-0.5 rounded-lg uppercase font-black">
                  You
                </span>
              )}
            </div>
            {game.players[1] ? (
              <div
                className={`p-3 rounded-xl border-2 flex items-center justify-between ${
                  game.turn === game.players[1]
                    ? 'bg-[#FF6B6B] text-white border-[#2C3E50]'
                    : 'bg-slate-50 text-[#2C3E50] border-transparent opacity-65'
                }`}
              >
                <span className="font-bold text-sm truncate">
                  {game.playerNames?.[game.players[1]] || 'Player 2'} (Red)
                </span>
                {myPlayerIndex === 1 && (
                  <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-lg uppercase font-black">
                    You
                  </span>
                )}
              </div>
            ) : (
              <div className="p-3 bg-slate-50 rounded-xl border-2 border-dashed border-slate-300 flex flex-col gap-2 items-center">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Waiting for Player 2…
                </span>
                {isHost && (
                  <button
                    type="button"
                    onClick={() => void handleAddBot()}
                    className="bg-[#4ECDC4] hover:bg-[#3BA9A2] text-white font-black py-2 px-4 rounded-xl text-xs uppercase tracking-wider w-full inline-flex items-center justify-center gap-1.5"
                  >
                    <Bot className="w-4 h-4" />
                    <span>Add Bot Opponent</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onLeave}
          className="mt-auto bg-white border-4 border-[#2C3E50] text-[#2C3E50] hover:bg-slate-50 font-black py-3.5 px-5 rounded-2xl shadow-[0_4px_0_#2C3E50] active:shadow-none active:translate-y-1 text-xs uppercase tracking-widest"
        >
          Leave Room
        </button>
      </div>
    </div>
  );
}
