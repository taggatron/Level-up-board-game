import {
  BIOLOGY_QUESTIONS,
  PHYSICS_QUESTIONS,
  CHEMISTRY_C1_QUESTIONS,
  CHEMISTRY_C2_QUESTIONS,
  CHEMISTRY_C1_C2_QUESTIONS,
  type Question,
} from '../questions';

export type QuestionSetKey =
  | 'biology'
  | 'physics'
  | 'chemistry_c1_c2'
  | 'chemistry_c1'
  | 'chemistry_c2';

export interface QuestionDeckMeta {
  key: QuestionSetKey;
  label: string;
  shortLabel: string;
  subtitle: string;
  accent: string;
  questions: Question[];
}

export const QUESTION_DECKS: QuestionDeckMeta[] = [
  {
    key: 'biology',
    label: 'Biology',
    shortLabel: 'Bio',
    subtitle: 'Cells, Enzymes, Transport & Health',
    accent: '#4ECDC4',
    questions: BIOLOGY_QUESTIONS,
  },
  {
    key: 'physics',
    label: 'Physics (P2)',
    shortLabel: 'Phys',
    subtitle: 'Forces, Motion & Newton’s Laws',
    accent: '#FF6B6B',
    questions: PHYSICS_QUESTIONS,
  },
  {
    key: 'chemistry_c1_c2',
    label: 'Chemistry (C1 & C2)',
    shortLabel: 'Chem All',
    subtitle: 'Particles, Atoms, Bonding & Materials',
    accent: '#FFE66D',
    questions: CHEMISTRY_C1_C2_QUESTIONS,
  },
  {
    key: 'chemistry_c1',
    label: 'Chemistry C1',
    shortLabel: 'Chem C1',
    subtitle: 'Particle Model & Atomic Structure',
    accent: '#38BDF8',
    questions: CHEMISTRY_C1_QUESTIONS,
  },
  {
    key: 'chemistry_c2',
    label: 'Chemistry C2',
    shortLabel: 'Chem C2',
    subtitle: 'Mixtures, Purity & Bonding',
    accent: '#C084FC',
    questions: CHEMISTRY_C2_QUESTIONS,
  },
];

export const QUESTION_SETS: Record<QuestionSetKey, Question[]> = {
  biology: BIOLOGY_QUESTIONS,
  physics: PHYSICS_QUESTIONS,
  chemistry_c1_c2: CHEMISTRY_C1_C2_QUESTIONS,
  chemistry_c1: CHEMISTRY_C1_QUESTIONS,
  chemistry_c2: CHEMISTRY_C2_QUESTIONS,
};

export type BonusType = 'slope_opponent' | 'stay_fixed' | 'add_steps';

export const ALL_BONUSES: readonly BonusType[] = ['slope_opponent', 'stay_fixed', 'add_steps'] as const;

export type LocalGameMode = 'solo' | 'pass_and_play';

export interface LocalGameState {
  id: string;
  mode: LocalGameMode;
  deckKey: QuestionSetKey;
  status: 'playing' | 'finished';
  players: [string, string];
  playerNames: Record<string, string>;
  turn: string;
  turnCount: number;
  board: [number, number];
  winner: string;
  bonuses: Record<string, BonusType[]>;
  activeEffects: Record<string, 'fixed'>;
  slopes: Record<string, boolean>;
  extraSteps: Record<string, number>;
  lastEarnedBonus: Record<string, BonusType>;
}

const BOT_NAMES = ['Bot Alpha', 'Circuit', 'Byte', 'Bot Omega', 'Crank', 'Sprocket', 'Nova', 'Atlas'];

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (Math.imul(31, hash) + str.charCodeAt(i)) | 0;
  }
  return hash;
}

export function pickTurnQuestion(
  questions: readonly Question[],
  gameId: string,
  turnCount: number,
): Question | null {
  if (!questions || questions.length === 0) return null;
  const prng = mulberry32(hashString(`${gameId}-${turnCount}`));
  const idx = Math.floor(prng() * questions.length);
  return questions[idx] ?? questions[0];
}

export function getTargetWinTier(extraStepsForPlayer: number): number {
  const safeExtra = Number.isFinite(extraStepsForPlayer) && extraStepsForPlayer > 0 ? Math.floor(extraStepsForPlayer) : 0;
  return 3 + safeExtra;
}

export function rollNextBonus(
  lastBonus: BonusType | undefined,
  rng: () => number = Math.random,
): BonusType {
  const pool = lastBonus ? ALL_BONUSES.filter((b) => b !== lastBonus) : [...ALL_BONUSES];
  const idx = Math.min(pool.length - 1, Math.max(0, Math.floor(rng() * pool.length)));
  return pool[idx];
}

export function createLocalGameState(options: {
  mode: LocalGameMode;
  player1Name: string;
  player2Name?: string;
  deckKey: QuestionSetKey;
  seedId?: string;
  rng?: () => number;
}): LocalGameState {
  const rng = options.rng ?? Math.random;
  const cleanP1 = options.player1Name.trim().slice(0, 24) || 'Player 1';
  const p1Id = 'local_p1';
  const isSolo = options.mode === 'solo';
  const p2Id = isSolo ? `bot_${Math.floor(rng() * 1e6).toString(36)}` : 'local_p2';
  const randomBotName = BOT_NAMES[Math.floor(rng() * BOT_NAMES.length) % BOT_NAMES.length];
  const cleanP2 = isSolo
    ? `🤖 ${options.player2Name?.trim() || randomBotName}`
    : options.player2Name?.trim().slice(0, 24) || 'Player 2';
  const id = options.seedId || `local_${Date.now().toString(36)}_${Math.floor(rng() * 9999)}`;

  return {
    id,
    mode: options.mode,
    deckKey: options.deckKey,
    status: 'playing',
    players: [p1Id, p2Id],
    playerNames: {
      [p1Id]: cleanP1,
      [p2Id]: cleanP2,
    },
    turn: p1Id,
    turnCount: 0,
    board: [0, 0],
    winner: '',
    bonuses: {
      [p1Id]: [],
      [p2Id]: [],
    },
    activeEffects: {},
    slopes: {},
    extraSteps: {},
    lastEarnedBonus: {},
  };
}

export function resolveTurnAnswer(
  state: LocalGameState,
  turnIndex: 0 | 1,
  correct: boolean,
): LocalGameState {
  if (state.status !== 'playing') return state;
  const playerUid = state.players[turnIndex];
  if (state.turn !== playerUid) return state;

  const isFixed = state.activeEffects[playerUid] === 'fixed';
  const newBoard: [number, number] = [state.board[0], state.board[1]];
  const newEffects: Record<string, 'fixed'> = { ...state.activeEffects };
  const newSlopes: Record<string, boolean> = { ...state.slopes };

  if (correct) {
    if (isFixed) {
      delete newEffects[playerUid];
    } else {
      newBoard[turnIndex] = newBoard[turnIndex] + 1;
    }
  } else if (isFixed) {
    delete newEffects[playerUid];
  }

  if (newSlopes[playerUid]) {
    delete newSlopes[playerUid];
  }

  const targetSteps = getTargetWinTier(state.extraSteps[playerUid] || 0);
  const hasWon = newBoard[turnIndex] >= targetSteps;
  const nextTurn = state.players[turnIndex === 0 ? 1 : 0];

  if (hasWon) {
    return {
      ...state,
      board: newBoard,
      activeEffects: newEffects,
      slopes: newSlopes,
      status: 'finished',
      winner: playerUid,
    };
  }

  return {
    ...state,
    board: newBoard,
    activeEffects: newEffects,
    slopes: newSlopes,
    turn: nextTurn,
    turnCount: state.turnCount + 1,
  };
}

/**
 * Resolves a local match turn and, in 2-Player Pass & Play, awards a tactical bonus card
 * when a player climbs to Tier 1 or Tier 2 (capped at 2 held bonuses) so both local players
 * can trigger Slide, Freeze, and +2 Levels power-ups without needing a separate device.
 */
export function resolveLocalTurn(
  state: LocalGameState,
  turnIndex: 0 | 1,
  correct: boolean,
  rng: () => number = Math.random,
): LocalGameState {
  const prevTier = state.board[turnIndex];
  const actorUid = state.players[turnIndex];
  let next = resolveTurnAnswer(state, turnIndex, correct);
  if (
    state.mode === 'pass_and_play' &&
    next.status === 'playing' &&
    correct &&
    next.board[turnIndex] > prevTier &&
    next.board[turnIndex] >= 1 &&
    (next.bonuses[actorUid]?.length ?? 0) < 2
  ) {
    next = awardBonusToPlayer(next, actorUid, rng);
  }
  return next;
}

export function awardBonusToPlayer(
  state: LocalGameState,
  playerUid: string,
  rng: () => number = Math.random,
): LocalGameState {
  if (state.status !== 'playing' || !state.players.includes(playerUid)) return state;
  const nextBonus = rollNextBonus(state.lastEarnedBonus[playerUid], rng);
  const existing = state.bonuses[playerUid] || [];
  return {
    ...state,
    bonuses: {
      ...state.bonuses,
      [playerUid]: [...existing, nextBonus],
    },
    lastEarnedBonus: {
      ...state.lastEarnedBonus,
      [playerUid]: nextBonus,
    },
  };
}

export function applyBonusEffect(
  state: LocalGameState,
  actingPlayerUid: string,
  bonusIndex: number,
): LocalGameState {
  if (state.status !== 'playing') return state;
  if (state.turn !== actingPlayerUid) return state;
  const myIdx = state.players.indexOf(actingPlayerUid);
  if (myIdx !== 0 && myIdx !== 1) return state;

  const userBonuses = [...(state.bonuses[actingPlayerUid] || [])];
  if (bonusIndex < 0 || bonusIndex >= userBonuses.length) return state;
  const [bonus] = userBonuses.splice(bonusIndex, 1);

  const opIdx = myIdx === 0 ? 1 : 0;
  const opUid = state.players[opIdx];

  const nextState: LocalGameState = {
    ...state,
    bonuses: {
      ...state.bonuses,
      [actingPlayerUid]: userBonuses,
    },
    board: [state.board[0], state.board[1]],
    slopes: { ...state.slopes },
    activeEffects: { ...state.activeEffects },
    extraSteps: { ...state.extraSteps },
  };

  if (bonus === 'slope_opponent') {
    nextState.slopes[opUid] = true;
    nextState.board[opIdx] = -1;
  } else if (bonus === 'stay_fixed') {
    nextState.activeEffects[opUid] = 'fixed';
  } else if (bonus === 'add_steps') {
    nextState.extraSteps[opUid] = (nextState.extraSteps[opUid] || 0) + 2;
  }

  return nextState;
}

export function restartLocalGame(state: LocalGameState, rng: () => number = Math.random): LocalGameState {
  return {
    ...state,
    id: `local_${Date.now().toString(36)}_${Math.floor(rng() * 9999)}`,
    status: 'playing',
    board: [0, 0],
    turn: state.players[0],
    turnCount: 0,
    winner: '',
    bonuses: {
      [state.players[0]]: [],
      [state.players[1]]: [],
    },
    activeEffects: {},
    slopes: {},
    extraSteps: {},
    lastEarnedBonus: {},
  };
}
