import { ISLANDS, SUMMIT, type Island } from '../ascent';
import { challengeFor, type Challenge } from './courses';

export type Seat = 0 | 1;
export type Power = 'gust' | 'ice' | 'shield' | 'fire';
export const POWERS = {
  gust: { name: 'Gust', cost: 2, detail: 'Blow your rival down one tier.' },
  ice: { name: 'Freeze', cost: 2, detail: 'Your rival must spend their next turn thawing, even if correct.' },
  shield: { name: 'Shield', cost: 1, detail: 'Block the next Gust or Freeze.' },
  fire: { name: 'Fire', cost: 3, detail: 'Climb two tiers on this and every future correct answer.' },
} as const;
export const MAX_CHARGE = 3;
export type RaceAction = { answer: number; power: Power | null };
export type RaceMove = RaceAction & {
  actor: Seat;
  from: [number, number];
  correct: boolean;
  blocked: boolean;
  thawed: boolean;
};
export type RaceState = {
  island: Island;
  variant: number;
  board: [number,number];
  turn: Seat;
  turnCount: number;
  winner: Seat | null;
  energy: [number, number];
  frozen: [boolean, boolean];
  shield: [boolean, boolean];
  burning: [boolean, boolean];
  last: RaceMove | null;
};

export function newRace(island: Island, variant = 0): RaceState {
  return { island, variant, board: [0,0], turn: 0, turnCount: 0, winner: null,
    energy: [0,0], frozen: [false,false], shield: [false,false], burning: [false,false], last: null };
}
export const rival = (seat: Seat): Seat => seat === 0 ? 1 : 0;
export const puzzleAt = (state: RaceState, seat: Seat, tier: number) =>
  challengeFor(state.island, tier, (state.variant + seat) % 3);

export function canArm(state: RaceState, power: Power) {
  const actor = state.turn;
  const other = rival(actor);
  if (state.winner !== null || state.frozen[actor] || state.energy[actor] < POWERS[power].cost) return false;
  if (power === 'gust') return state.board[other] > 0;
  if (power === 'shield') return !state.shield[actor];
  if (power === 'fire') return state.island === 'chemistry' && !state.burning[actor] && state.board[actor] < SUMMIT - 1;
  return !state.frozen[other];
}

function validValue(q: Challenge, n: number) {
  if (!Number.isFinite(n)) return false;
  if (q.choices) return Number.isInteger(n) && n >= 0 && n < q.choices.length;
  const units = (n - q.min!) / (q.step ?? 1);
  return n >= q.min! && n <= q.max! && Math.abs(units - Math.round(units)) < 1e-6;
}

export function resolveRace(state: RaceState, action: RaceAction): RaceState {
  const { turn: actor, board } = state;
  const other = rival(actor);
  const { power, answer } = action;
  if (state.winner !== null || (power !== null && (!Object.hasOwn(POWERS, power) || !canArm(state, power)))) return state;
  const question = puzzleAt(state, actor, board[actor]);
  if (!validValue(question, answer)) return state;
  const correct = Math.abs(question.answer - answer) < 1e-6;
  const move: RaceMove = { actor, answer, power, from: [...board], correct, blocked: false, thawed: state.frozen[actor] };
  const next: RaceState = { ...state, board: [...board], energy: [...state.energy],
    frozen: [...state.frozen], shield: [...state.shield], burning: [...state.burning], last: move,
    turn: other, turnCount: state.turnCount + 1 };
  next.frozen[actor] = false;

  if (correct) {
    if (power) {
      next.energy[actor] -= POWERS[power].cost;
      if (power === 'shield') next.shield[actor] = true;
      else if (power === 'fire') next.burning[actor] = true;
      else if (state.shield[other]) {
        next.shield[other] = false;
        move.blocked = true;
      } else if (power === 'gust') next.board[other]--;
      else next.frozen[other] = true;
    }
    if (!move.thawed) next.board[actor] = Math.min(SUMMIT, board[actor] + (next.burning[actor] ? 2 : 1));
    next.energy[actor] = Math.min(MAX_CHARGE, next.energy[actor] + 1);
    if (next.board[actor] === SUMMIT) {
      next.winner = actor;
      next.turn = actor;
    }
  }
  return next;
}

export function botAction(state: RaceState, rng = Math.random): RaceAction {
  const i = state.turn;
  const q = puzzleAt(state, i, state.board[i]);
  const power = canArm(state, 'fire') && rng() < .65 ? 'fire' :
    canArm(state, 'gust') && rng() < .45 ? 'gust' :
    canArm(state, 'ice') && rng() < .55 ? 'ice' :
    canArm(state, 'shield') && state.energy[rival(i)] >= 2 && rng() < .6 ? 'shield' : null;
  let answer = q.answer;
  if (rng() > .7) {
    const step = q.choices ? 1 : q.step ?? 1;
    const offset = rng() < .5 ? step : -step;
    const candidate = answer + offset;
    answer = Number((validValue(q, candidate) ? candidate : answer - offset).toFixed(6));
  }
  return { answer, power };
}

const integer = (n: unknown, max: number): n is number => Number.isInteger(n) && Number(n) >= 0 && Number(n) <= max;
const pair = (xs: unknown, max: number) => Array.isArray(xs) && xs.length === 2 && xs.every(v => integer(v, max));
const flags = (xs: unknown) => Array.isArray(xs) && xs.length === 2 && xs.every(v => typeof v === 'boolean');

// Only render known, bounded indices from a shared room.
export function isRaceState(value: unknown): value is RaceState {
  if (!value || typeof value !== 'object') return false;
  const s = value as RaceState;
  if (!ISLANDS.includes(s.island) || !integer(s.variant, 2) || !integer(s.turn, 1)
    || !integer(s.turnCount, Number.MAX_SAFE_INTEGER) || !pair(s.board, SUMMIT)
    || !pair(s.energy, MAX_CHARGE) || !flags(s.shield) || !flags(s.frozen) || !flags(s.burning)
    || ((s.island !== 'chemistry' || s.turnCount === 0) && s.burning.some(Boolean))
    || !(s.winner === null ? s.board.every(n => n < SUMMIT)
      : integer(s.winner, 1) && s.board[s.winner] === SUMMIT && s.turn === s.winner)) return false;
  if (s.turnCount === 0) return s.last === null && s.turn === 0 && s.board.every(n => n === 0);
  const m = s.last;
  return !!m && integer(m.actor, 1) && pair(m.from, SUMMIT - 1)
    && m.actor === (s.winner ?? rival(s.turn))
    && (m.power === null || typeof m.power === 'string' && Object.hasOwn(POWERS, m.power))
    && (m.power !== 'fire' || (s.island === 'chemistry' && m.from[m.actor] < SUMMIT - 1
      && !m.blocked && !m.thawed && s.burning[m.actor] === m.correct
      && s.board[m.actor] === m.from[m.actor] + (m.correct ? 2 : 0)))
    && [m.correct, m.thawed, m.blocked].every(b => typeof b === 'boolean')
    && validValue(puzzleAt(s,m.actor,m.from[m.actor]), m.answer);
}
