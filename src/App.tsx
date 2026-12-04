import React, { useEffect, useState } from 'react';
import { GoogleAuthProvider, signInWithPopup, onAuthStateChanged, User } from 'firebase/auth';
import { collection, setDoc, doc, updateDoc, onSnapshot, serverTimestamp, getDocs, query, where, getDoc, deleteDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './lib/firebase';
import { GameScene } from './GameScene';
import { Loader2, Plus, LogIn, Bot, User as UserIcon, Minimize2, Maximize2, Trash2 } from 'lucide-react';

import {
  BIOLOGY_QUESTIONS,
  PHYSICS_QUESTIONS,
  CHEMISTRY_C1_QUESTIONS,
  CHEMISTRY_C2_QUESTIONS,
  CHEMISTRY_C1_C2_QUESTIONS
} from './questions';

const QUESTION_SETS = {
  biology: BIOLOGY_QUESTIONS,
  physics: PHYSICS_QUESTIONS,
  chemistry_c1_c2: CHEMISTRY_C1_C2_QUESTIONS,
  chemistry_c1: CHEMISTRY_C1_QUESTIONS,
  chemistry_c2: CHEMISTRY_C2_QUESTIONS
} as const;

type QuestionSetKey = keyof typeof QUESTION_SETS;

export default function App() {
  const [questionSet, setQuestionSet] = useState<QuestionSetKey>('biology');
  const [user, setUser] = useState<User | null>(null);
  const [userName, setUserName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [currentGameId, setCurrentGameId] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (!currentUser) {
        setLoading(false);
        setUserName(null);
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (user) {
      const timeout = setTimeout(() => {
        setLoading(false);
      }, 2000);

      const unsub = onSnapshot(doc(db, 'users', user.uid), (docSnap) => {
        if (docSnap.exists()) {
          setUserName(docSnap.data().name);
        } else {
          setUserName(''); // Needs to setup profile
        }
        setLoading(false);
        clearTimeout(timeout);
      }, (error) => {
        console.error("Error reading profile", error);
        setLoading(false);
        clearTimeout(timeout);
      });
      return () => {
        unsub();
        clearTimeout(timeout);
      };
    }
  }, [user]);

  const handleLogin = async () => {
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (error) {
      console.error("Error signing in", error);
    }
  };

  // Check URL hash for game ID (for sharing links)
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (hash) {
      setCurrentGameId(hash);
    }
  }, []);

  const handleCreateGame = async () => {
    if (!user || !userName) return;
    setLoading(true);
    try {
      const gameRef = doc(collection(db, 'games'));
      const newGame = {
        id: gameRef.id,
        status: 'waiting',
        players: [user.uid],
        playerNames: {
          [user.uid]: userName
        },
        turn: user.uid,
        board: [0, 0], // Player 1 level, Player 2 level
        winner: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      
      await setDoc(gameRef, newGame);
      setCurrentGameId(gameRef.id);
      window.location.hash = gameRef.id;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'games');
    } finally {
      setLoading(false);
    }
  };

  const joinGame = async (gameId: string) => {
    if (!user || !userName) return;
    try {
      const gRef = doc(db, 'games', gameId);
      const gSnap = await getDoc(gRef);
      if (gSnap.exists()) {
        const data = gSnap.data();
        if (data.status === 'waiting' && data.players[0] !== user.uid) {
          await updateDoc(gRef, {
            status: 'playing',
            players: [data.players[0], user.uid],
            playerNames: {
              ...(data.playerNames || {}),
              [user.uid]: userName
            },
            updatedAt: serverTimestamp()
          });
        }
        setCurrentGameId(gameId);
        window.location.hash = gameId;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `games/${gameId}`);
    }
  };

  if (loading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-[#FFF9F2] text-[#2C3E50] relative overflow-hidden">
        <div className="absolute inset-0 opacity-20 pointer-events-none" style={{ backgroundImage: "radial-gradient(#FF6B6B 0.5px, transparent 0.5px)", backgroundSize: "24px 24px" }}></div>
        <Loader2 className="animate-spin text-[#FF6B6B] h-12 w-12 relative z-10" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-[#FFF9F2] text-[#2C3E50] relative overflow-hidden">
        <div className="absolute inset-0 opacity-20 pointer-events-none" style={{ backgroundImage: "radial-gradient(#FF6B6B 0.5px, transparent 0.5px)", backgroundSize: "24px 24px" }}></div>
        <div className="text-center relative z-10 flex flex-col items-center">
          <div className="w-16 h-16 bg-[#4ECDC4] rounded-2xl flex items-center justify-center shadow-[4px_4px_0px_#2C3E50] mb-6">
            <span className="text-white font-bold text-3xl">B</span>
          </div>
          <h1 className="text-4xl font-black mb-4 tracking-tight">TIERED TACTICS</h1>
          <p className="text-slate-600 font-bold mb-8">Sign in with your Google account to play.</p>
          <button 
            onClick={handleLogin}
            className="bg-[#FF6B6B] hover:bg-[#D64545] text-white font-black py-4 px-8 rounded-full transition-all shadow-[0_4px_0_#2C3E50] active:shadow-none active:translate-y-1 text-sm uppercase tracking-widest inline-flex items-center gap-2"
          >
            <LogIn className="w-5 h-5" />
            Sign in with Google
          </button>
        </div>
      </div>
    );
  }

  if (userName === '') {
    return <ProfileSetup user={user} onComplete={() => {}} />;
  }

  return (
    <div className="min-h-screen bg-[#FFF9F2] flex flex-col font-sans relative overflow-hidden">
      <div className="absolute inset-0 opacity-20 pointer-events-none" style={{ backgroundImage: "radial-gradient(#FF6B6B 0.5px, transparent 0.5px)", backgroundSize: "24px 24px" }}></div>
      <header className="min-h-20 h-auto sm:h-20 bg-white border-b-4 border-[#FF6B6B] px-4 sm:px-8 py-3 sm:py-4 flex flex-col sm:flex-row items-center justify-between gap-3 sm:gap-4 z-10 relative">
        <div className="flex items-center gap-3 sm:gap-4">
          <div className="w-10 h-10 sm:w-12 sm:h-12 bg-[#4ECDC4] rounded-xl flex items-center justify-center shadow-[3px_3px_0px_#2C3E50] sm:shadow-[4px_4px_0px_#2C3E50]">
            <span className="text-white font-bold text-xl sm:text-2xl">T</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-[#2C3E50] tracking-tight">TIERED TACTICS <span className="text-[#FF6B6B] text-xs sm:text-sm uppercase tracking-widest ml-2 hidden sm:inline">v.1.0</span></h1>
        </div>
        <div className="flex items-center gap-2 sm:gap-4 w-full sm:w-auto justify-end">
          {user && ['danieltagg@googlemail.com', 'danielptagg@gmail.com', 'danieltagg@googlemai.com', 'danielptagg@googlemail.com'].includes(user.email || '') && (
            <select 
              value={questionSet} 
              onChange={(e) => setQuestionSet(e.target.value as QuestionSetKey)}
              className="border-2 border-[#2C3E50] rounded-lg px-2 py-1 text-xs sm:text-sm font-bold bg-[#FFE66D] text-[#2C3E50]"
            >
              <option value="biology">Biology (Orig)</option>
              <option value="physics">Physics (P2)</option>
              <option value="chemistry_c1_c2">Chemistry (C1 & C2 Foundation)</option>
              <option value="chemistry_c1">Chemistry (C1 Particles)</option>
              <option value="chemistry_c2">Chemistry (C2 Mixtures & Bonding)</option>
            </select>
          )}
          <div className="text-xs sm:text-sm font-bold text-[#2C3E50] bg-[#FFE66D] border-2 border-[#2C3E50] px-3 sm:px-4 py-1.5 sm:py-2 rounded-full shadow-[2px_2px_0px_#2C3E50] flex items-center gap-1.5 sm:gap-2">
            <UserIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            {userName}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 flex flex-col relative z-10">
        {currentGameId ? (
          <GameRoom gameId={currentGameId} user={user} userName={userName} onLeave={() => { setCurrentGameId(null); window.location.hash = ''; }} questions={QUESTION_SETS[questionSet]} />
        ) : (
          <Lobby onCreate={handleCreateGame} onJoin={joinGame} user={user} />
        )}
      </main>
    </div>
  );
}

// ... ProfileSetup and Lobby remain effectively same but replace GameRoom usage


function ProfileSetup({ user, onComplete }: { user: User, onComplete: () => void }) {
  const [name, setName] = useState(user.displayName || '');
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await setDoc(doc(db, 'users', user.uid), {
        name: name.trim().slice(0, 50),
        updatedAt: serverTimestamp()
      });
      onComplete();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
      setSaving(false);
    }
  };

  return (
    <div className="flex h-screen w-full items-center justify-center bg-[#FFF9F2] text-[#2C3E50] relative overflow-hidden">
      <div className="absolute inset-0 opacity-20 pointer-events-none" style={{ backgroundImage: "radial-gradient(#FF6B6B 0.5px, transparent 0.5px)", backgroundSize: "24px 24px" }}></div>
      <div className="bg-white p-8 rounded-3xl border-4 border-[#FF6B6B] text-center shadow-[8px_8px_0px_#2C3E50] relative z-10 max-w-md w-full mx-4">
        <h2 className="text-3xl font-black mb-2 text-[#2C3E50]">Choose Player Name</h2>
        <p className="text-gray-500 mb-6 font-medium">What should we call you in the game?</p>
        <form onSubmit={handleSave} className="flex flex-col gap-4">
          <input 
            type="text" 
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="E.g. CoolPlayer99"
            maxLength={20}
            className="w-full border-4 border-gray-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[#4ECDC4] font-bold text-[#2C3E50] transition-colors"
          />
          <button 
            type="submit"
            disabled={saving || !name.trim()}
            className="w-full bg-[#4ECDC4] hover:bg-[#3BA9A2] disabled:opacity-50 disabled:cursor-not-allowed text-white font-black py-4 px-4 rounded-xl transition-all shadow-[0_4px_0_#2C3E50] active:shadow-none active:translate-y-1 text-sm uppercase tracking-widest"
          >
            {saving ? 'Saving...' : 'Start Playing'}
          </button>
        </form>
      </div>
    </div>
  );
}

function Lobby({ onCreate, onJoin, user }: { onCreate: () => void, onJoin: (id: string) => void, user: User | null }) {
  const [waitingGames, setWaitingGames] = useState<any[]>([]);
  const [joinId, setJoinId] = useState('');

  useEffect(() => {
    // Listen for waiting games
    const q = query(collection(db, 'games'), where('status', '==', 'waiting'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const games = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setWaitingGames(games);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'games'));
    return unsubscribe;
  }, []);

  return (
    <div className="max-w-md mx-auto w-full mt-12 space-y-8">
      <div className="bg-white p-8 rounded-3xl border-4 border-[#FF6B6B] text-center shadow-[8px_8px_0px_#2C3E50]">
        <div className="w-16 h-16 bg-[#4ECDC4] text-white rounded-2xl flex items-center justify-center mx-auto mb-6 shadow-[4px_4px_0px_#2C3E50]">
          <Plus className="w-8 h-8" />
        </div>
        <h2 className="text-3xl font-black mb-2 text-[#2C3E50]">Host a Game</h2>
        <p className="text-gray-500 mb-8 font-medium">Create a new puzzle room and play.</p>
        <button 
          onClick={onCreate}
          className="w-full bg-[#FF6B6B] hover:bg-[#D64545] text-white font-black py-4 px-4 rounded-full transition-all shadow-[0_4px_0_#2C3E50] active:shadow-none active:translate-y-1 text-sm uppercase tracking-widest"
        >
          Create Game
        </button>
      </div>

      <div className="flex items-center gap-4">
        <div className="h-1 bg-[#2C3E50] flex-1 rounded-full opacity-20"></div>
        <span className="text-[#2C3E50] text-sm font-black uppercase tracking-widest opacity-50">OR JOIN</span>
        <div className="h-1 bg-[#2C3E50] flex-1 rounded-full opacity-20"></div>
      </div>

      <div className="bg-white p-6 rounded-3xl border-4 border-[#2C3E50] shadow-[8px_8px_0px_#FF6B6B]">
        <h3 className="text-xl font-black mb-4 text-[#2C3E50]">Join via Code</h3>
        <div className="flex gap-3">
          <input 
            type="text" 
            placeholder="Game ID"
            value={joinId}
            onChange={(e) => setJoinId(e.target.value)}
            className="flex-1 border-4 border-gray-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[#4ECDC4] font-bold text-[#2C3E50] transition-colors"
          />
          <button 
            onClick={() => joinId && onJoin(joinId)}
            disabled={!joinId}
            className="bg-[#2C3E50] hover:bg-[#1A252F] disabled:bg-gray-200 disabled:text-gray-400 disabled:shadow-none text-white font-black py-3 px-8 rounded-xl transition-all shadow-[0_4px_0_#FF6B6B] active:shadow-none active:translate-y-1 text-sm uppercase tracking-widest"
          >
            Join
          </button>
        </div>
      </div>

      {waitingGames.length > 0 && (
        <div className="pt-4">
          <h3 className="text-xs font-black text-gray-400 uppercase tracking-widest mb-4 text-center">Public Waiting Rooms</h3>
          <div className="space-y-3">
            {waitingGames.map(g => (
              <div key={g.id} className="bg-white border-4 border-[#4ECDC4] rounded-2xl p-4 flex items-center justify-between shadow-[4px_4px_0px_#2C3E50]">
                <span className="font-mono text-sm font-bold text-[#2C3E50]">{g.id.slice(0, 8)}...</span>
                <div className="flex gap-2">
                  <button 
                    onClick={() => onJoin(g.id)}
                    className="text-white bg-[#4ECDC4] hover:bg-[#3BA9A2] font-black text-xs px-4 py-2 rounded-lg uppercase tracking-widest shadow-[0_2px_0_#2C3E50] active:shadow-none active:translate-y-0.5 transition-all"
                  >
                    Join Game
                  </button>
                  {user && ['danieltagg@googlemai.com', 'danielptagg@gmail.com', 'danieltagg@googlemail.com', 'danielptagg@googlemail.com'].includes(user.email || '') && (
                    <button 
                      onClick={async (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (confirm('Delete this game?')) {
                          try {
                            await deleteDoc(doc(db, 'games', g.id));
                          } catch (err) {
                            console.error('Failed to delete game', err);
                            const msg = err instanceof Error ? err.message : String(err);
                            alert('Failed to delete game: ' + msg);
                          }
                        }
                      }}
                      className="text-white bg-red-400 hover:bg-red-500 font-black text-xs px-3 py-2 rounded-lg uppercase tracking-widest shadow-[0_2px_0_#2C3E50] active:shadow-none active:translate-y-0.5 transition-all flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function GameRoom({ gameId, user, userName, onLeave, questions }: { gameId: string, user: User, userName: string, onLeave: () => void, questions: any[] }) {
  const [game, setGame] = useState<any>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (game?.status === 'playing') {
      setIsFullscreen(true);
    } else {
      setIsFullscreen(false);
    }
  }, [game?.status]);

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'games', gameId), (docSnap) => {
      if (docSnap.exists()) {
        setGame(docSnap.data());
      } else {
        alert("Game not found.");
        onLeave();
      }
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, `games/${gameId}`);
    });
    return unsub;
  }, [gameId, onLeave]);

  const isHost = game?.players?.[0] === user.uid;
  const isBotTurn = game?.turn?.startsWith('bot_');

  const handleAddBot = async () => {
    if (!game || game.status !== 'waiting' || !isHost) return;
    const botId = `bot_${Math.random().toString(36).substr(2, 9)}`;
    const botNames = ['Bot Alpha', 'Circuit', 'Byte', 'Bot Omega', 'Crank', 'Glitch', 'Sprocket', 'Rusty'];
    const botName = botNames[Math.floor(Math.random() * botNames.length)];
    try {
      await updateDoc(doc(db, 'games', gameId), {
        status: 'playing',
        players: [game.players[0], botId],
        playerNames: {
          ...(game.playerNames || {}),
          [botId]: `🤖 ${botName}`
        },
        updatedAt: serverTimestamp()
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, `games/${gameId}`);
    }
  };

  const handleRestart = async () => {
    if (game.status !== 'finished' || !isHost) return;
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
        updatedAt: serverTimestamp()
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, `games/${gameId}`);
    }
  };

  if (!game) return (
    <div className="flex-1 flex items-center justify-center">
      <Loader2 className="animate-spin text-[#FF6B6B] h-12 w-12" />
    </div>
  );

  const myPlayerIndex = game.players.indexOf(user.uid);
  const isMyTurn = game.turn === user.uid;

  const handleTurnEnd = async (correct: boolean, isBot: boolean = false) => {
    if (game.status !== 'playing') return;
    if (!isBot && !isMyTurn) return;
    // Only host drives bot actions
    if (isBot && (!isHost || !isBotTurn)) return;
    
    const turnIndex = isBot ? 1 : myPlayerIndex; // bot is always player 2
    
    // Check for fixed effect
    const playerUid = isBot ? game.players[1] : user.uid;
    const isFixed = game.activeEffects?.[playerUid] === 'fixed';
    
    const newBoard = [...game.board];
    let newEffects = { ...(game.activeEffects || {}) };
    let newSlopes = { ...(game.slopes || {}) };

    if (correct) {
      if (isFixed) {
        // Clear the effect, but don't move
        delete newEffects[playerUid];
      } else {
        newBoard[turnIndex] += 1;
      }
    } else {
      if (isFixed) {
         // Optionally clear it even if they get it wrong? Yes, next correct answer is nullified, or just next turn is.
         delete newEffects[playerUid];
      }
    }
    
    // Clear slope for the current player after their turn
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
          updatedAt: serverTimestamp()
        });
      } else {
        await updateDoc(gRef, {
          board: newBoard,
          activeEffects: newEffects,
          slopes: newSlopes,
          turn: nextTurn,
          turnCount: (game.turnCount || 0) + 1,
          botBonusAnswered: false, // Reset bot's answer attempt flag
          updatedAt: serverTimestamp()
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `games/${gameId}`);
    }
  };

  const handleBonusEarned = async () => {
    // Only fetch bonus once per turn per player
    // This is simple so we don't spam if multiple questions are right
    const bonuses = ['slope_opponent', 'stay_fixed', 'add_steps'];
    
    // Get last earned bonus for this user to avoid giving the same bonus consecutively
    const lastBonus = game.lastEarnedBonus?.[user.uid];
    const availableBonuses = lastBonus 
      ? bonuses.filter(b => b !== lastBonus)
      : bonuses;
      
    const randomBonus = availableBonuses[Math.floor(Math.random() * availableBonuses.length)];
    
    // For bot, it auto uses it? Let's just give it to them
    const userBonuses = game.bonuses?.[user.uid] || [];
    
    try {
      await updateDoc(doc(db, 'games', gameId), {
        bonuses: {
          ...(game.bonuses || {}),
          [user.uid]: [...userBonuses, randomBonus]
        },
        lastEarnedBonus: {
          ...(game.lastEarnedBonus || {}),
          [user.uid]: randomBonus
        },
        updatedAt: serverTimestamp()
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, `games/${gameId}`);
    }
  };

  const applyBonus = async (bonus: string, index: number) => {
    if (!isMyTurn) return;
    
    const userBonuses = [...(game.bonuses?.[user.uid] || [])];
    userBonuses.splice(index, 1);
    
    const opIdx = myPlayerIndex === 0 ? 1 : 0;
    const opUid = game.players[opIdx];
    
    let dbUpdate: any = {
      bonuses: {
        ...(game.bonuses || {}),
        [user.uid]: userBonuses
      },
      updatedAt: serverTimestamp()
    };
    
    if (bonus === 'slope_opponent') {
       dbUpdate['slopes'] = { ...(game.slopes || {}), [opUid]: true };
       // and drop them to bottom
       let newBoard = [...game.board];
       newBoard[opIdx] = -1;
       dbUpdate['board'] = newBoard;
    } else if (bonus === 'stay_fixed') {
       dbUpdate['activeEffects'] = { ...(game.activeEffects || {}), [opUid]: 'fixed' };
    } else if (bonus === 'add_steps') {
       dbUpdate['extraSteps'] = { ...(game.extraSteps || {}), [opUid]: (game.extraSteps?.[opUid] || 0) + 2 };
    }
    
    try {
      await updateDoc(doc(db, 'games', gameId), dbUpdate);
    } catch (e) {}
  };

  return (
    <div className="flex-1 flex flex-col md:flex-row gap-4 md:gap-6">
      {/* 3D Viewport */}
      <div 
        className={isFullscreen 
          ? "fixed inset-0 z-[100] bg-[#1A252F] pb-[env(safe-area-inset-bottom)]" 
          : "flex-1 rounded-3xl md:rounded-[40px] overflow-hidden shadow-[0_20px_40px_-20px_rgba(44,62,80,0.5)] border-4 md:border-8 border-[#2C3E50] bg-[#1A252F] h-[50vh] md:h-auto md:min-h-[50vh] relative"
        }
      >
        <button 
          onClick={() => setIsFullscreen(!isFullscreen)}
          className={`absolute z-10 p-2.5 sm:p-3 rounded-full bg-[#2C3E50]/80 text-white hover:bg-[#4ECDC4] transition-colors shadow-lg backdrop-blur ${isFullscreen ? 'top-[max(1rem,env(safe-area-inset-top))] right-[max(1rem,env(safe-area-inset-right))]' : 'top-3 sm:top-4 right-3 sm:right-4'}`}
        >
          {isFullscreen ? <Minimize2 className="w-4.5 h-4.5 sm:w-5 sm:h-5" /> : <Maximize2 className="w-4.5 h-4.5 sm:w-5 sm:h-5" />}
        </button>
        <GameScene 
          board={game.board} 
          myPlayerIndex={myPlayerIndex} 
          myPlayerUid={user.uid}
          isMyTurn={isMyTurn} 
          isBotTurn={isBotTurn && isHost}
          onTurnEnd={handleTurnEnd} 
          onBonusEarned={handleBonusEarned}
          status={game.status} 
          turnCount={game.turnCount || 0}
          gameId={gameId}
          winner={game.winner}
          slopes={[!!game.slopes?.[game.players[0]], !!game.slopes?.[game.players[1]]]}
          isFrozen={[game.activeEffects?.[game.players[0]] === 'fixed', game.activeEffects?.[game.players[1]] === 'fixed']}
          extraSteps={[game.extraSteps?.[game.players[0]] || 0, game.extraSteps?.[game.players[1]] || 0]}
          bonuses={game.bonuses?.[user.uid] || []}
          onApplyBonus={applyBonus}
          questions={questions}
        />
      </div>

      {/* Side Panel */}
      <div className="w-full md:w-80 flex flex-col gap-4 md:gap-6">
        <div className="bg-white p-4 sm:p-6 rounded-2xl sm:rounded-3xl border-4 border-[#FF6B6B] text-center shadow-[4px_4px_0px_#2C3E50]">
          <h3 className="text-xs font-black text-gray-400 uppercase tracking-widest mb-3 sm:mb-4">Game Room</h3>
          <div className="flex items-center justify-center gap-2 mb-4 sm:mb-6">
            <span className="text-xs sm:text-sm font-mono bg-[#FFF9F2] border-2 border-[#2C3E50] py-2 px-3 rounded-xl font-bold text-[#2C3E50] shadow-sm select-all break-all w-full text-center">
              {gameId}
            </span>
          </div>
          
          <div className="space-y-3 text-left">
            <div className={`p-3 sm:p-4 rounded-xl border-2 transition-all flex items-center justify-between shadow-sm ${game.turn === game.players[0] ? 'bg-[#FFE66D] border-[#2C3E50] opacity-100' : 'bg-gray-50 border-transparent opacity-60'}`}>
              <div className="flex items-center gap-2 font-bold text-[#2C3E50] text-sm sm:text-base">
                {game.playerNames?.[game.players[0]] || 'Player 1'} (Yellow)
              </div>
              {myPlayerIndex === 0 && <span className="text-[10px] bg-black/10 px-2 py-1 rounded-lg uppercase tracking-widest font-black text-[#2C3E50]">You</span>}
            </div>
            {game.players[1] ? (
              <div className={`p-3 sm:p-4 rounded-xl border-2 transition-all flex items-center justify-between shadow-sm ${game.turn === game.players[1] ? 'bg-[#FF6B6B] text-white border-[#2C3E50] opacity-100' : 'bg-gray-50 text-[#2C3E50] border-transparent opacity-60'}`}>
                <div className="flex items-center gap-2 font-bold text-sm sm:text-base">
                  {game.playerNames?.[game.players[1]] || 'Player 2'} (Red)
                </div>
                {myPlayerIndex === 1 && <span className="text-[10px] bg-white/20 px-2 py-1 rounded-lg uppercase tracking-widest font-black text-white">You</span>}
              </div>
            ) : (
              <div className="p-3 sm:p-4 bg-gray-50 rounded-xl border-2 border-transparent border-dashed border-gray-300 flex flex-col gap-2 sm:gap-3 items-center justify-center opacity-90">
                <span className="text-xs font-bold text-gray-500 uppercase tracking-wider text-center">Waiting... Share ID</span>
                {isHost && (
                  <button 
                    onClick={handleAddBot}
                    className="bg-[#4ECDC4] hover:bg-[#3BA9A2] text-white font-bold py-2 px-4 rounded-xl shadow-sm transition-colors text-sm w-full flex items-center justify-center gap-2"
                  >
                    <Bot size={16} /> Add Bot
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {game.status === 'finished' && (
          <div className="bg-[#4ECDC4] border-4 border-[#2C3E50] p-6 rounded-3xl text-center shadow-[8px_8px_0px_#2C3E50]">
            <h3 className="text-[#2C3E50] font-black text-xl uppercase tracking-tight mb-2">
              {game.winner === game.players[myPlayerIndex] ? '🎊 Congratulations! 🎊' : 'Game Over!'}
            </h3>
            <p className="text-white font-bold text-lg mb-4">
              {game.winner === 'draw' ? "It's a draw!" : (game.winner === game.players[myPlayerIndex] ? 'Victory!' : 'Defeat!')}
            </p>
            {isHost && (
              <button
                onClick={handleRestart}
                className="bg-[#FFE66D] hover:bg-[#FFD166] text-[#2C3E50] border-4 border-[#2C3E50] font-black py-3 px-6 rounded-xl transition-all shadow-[4px_4px_0_#2C3E50] active:shadow-none active:translate-y-1 active:translate-x-1 text-sm uppercase tracking-widest w-full"
              >
                Play Again
              </button>
            )}
          </div>
        )}

        <button 
          onClick={onLeave}
          className="mt-auto bg-white border-4 border-[#2C3E50] text-[#2C3E50] hover:bg-gray-50 font-black py-4 px-6 rounded-2xl transition-all shadow-[0_4px_0_#2C3E50] active:shadow-none active:translate-y-1 text-sm uppercase tracking-widest"
        >
          Leave Room
        </button>
      </div>
    </div>
  );
}

