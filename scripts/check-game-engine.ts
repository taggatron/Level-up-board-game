import assert from 'node:assert/strict';
import { activate, climbAfterSuccess, freshClimb, ISLANDS, SUMMIT } from '../src/science/ascent.ts';
import {
  ALL_BONUSES,
  applyBonusEffect,
  awardBonusToPlayer,
  createLocalGameState,
  getTargetWinTier,
  pickTurnQuestion,
  QUESTION_DECKS,
  QUESTION_SETS,
  resolveLocalTurn,
  resolveTurnAnswer,
  restartLocalGame,
  rollNextBonus,
  type BonusType,
} from '../src/game/localGameEngine.ts';
import {
  awardRewardPoints,
  BOARD_THEMES,
  getNextLockedBoard,
  getUnlockedBoardIds,
  selectBoardTheme,
} from '../src/game/boardThemes.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

test('All 5 GCSE science decks are non-empty and every question has a valid answer index', () => {
  assert.equal(QUESTION_DECKS.length, 5);
  for (const deck of QUESTION_DECKS) {
    assert.ok(deck.questions.length >= 20, `Deck ${deck.key} should have at least 20 questions`);
    assert.equal(QUESTION_SETS[deck.key].length, deck.questions.length);
    for (const q of deck.questions) {
      assert.ok(q.q.trim().length > 5, 'Question prompt must be non-empty');
      assert.ok(q.options.length >= 2, 'Question must have >= 2 options');
      assert.ok(q.a >= 0 && q.a < q.options.length, `Answer index out of range for: ${q.q}`);
    }
  }
});

test('pickTurnQuestion is deterministic per (gameId, turnCount) and handles empty arrays', () => {
  assert.equal(pickTurnQuestion([], 'room-1', 0), null);
  const q1 = pickTurnQuestion(QUESTION_SETS.biology, 'match-42', 3);
  const q2 = pickTurnQuestion(QUESTION_SETS.biology, 'match-42', 3);
  assert.deepEqual(q1, q2);
});

test('Solo vs Bot creation sanitizes names and starts on Player 1 turn at [0, 0]', () => {
  const g = createLocalGameState({
    mode: 'solo',
    player1Name: '   ',
    deckKey: 'physics',
    seedId: 'solo-test',
    rng: () => 0.1,
  });
  assert.equal(g.playerNames[g.players[0]], 'Player 1');
  assert.ok(g.players[1].startsWith('bot_'));
  assert.equal(g.turn, g.players[0]);
  assert.deepEqual(g.board, [0, 0]);
  assert.equal(g.status, 'playing');
});

test('Pass & Play creation uses two local players and respects custom names', () => {
  const g = createLocalGameState({
    mode: 'pass_and_play',
    player1Name: 'Ada',
    player2Name: 'Newton',
    deckKey: 'chemistry_c1_c2',
    seedId: 'pnp-test',
  });
  assert.equal(g.players[0], 'local_p1');
  assert.equal(g.players[1], 'local_p2');
  assert.equal(g.playerNames.local_p1, 'Ada');
  assert.equal(g.playerNames.local_p2, 'Newton');
});

test('Correct answers climb tiers and reach victory at target tier 3', () => {
  let g = createLocalGameState({
    mode: 'pass_and_play',
    player1Name: 'P1',
    player2Name: 'P2',
    deckKey: 'biology',
    seedId: 'climb-test',
  });
  // P1 right -> 1, P2 wrong -> 0, P1 right -> 2, P2 wrong -> 0, P1 right -> 3 (win!)
  g = resolveTurnAnswer(g, 0, true);
  assert.deepEqual(g.board, [1, 0]);
  assert.equal(g.turn, g.players[1]);
  // Out-of-turn call is ignored
  const ignored = resolveTurnAnswer(g, 0, true);
  assert.deepEqual(ignored.board, [1, 0]);

  g = resolveTurnAnswer(g, 1, false);
  g = resolveTurnAnswer(g, 0, true);
  g = resolveTurnAnswer(g, 1, false);
  g = resolveTurnAnswer(g, 0, true);
  assert.deepEqual(g.board, [3, 0]);
  assert.equal(g.status, 'finished');
  assert.equal(g.winner, g.players[0]);

  // Further moves after finished are ignored
  const afterWin = resolveTurnAnswer(g, 1, true);
  assert.equal(afterWin.status, 'finished');
  assert.deepEqual(afterWin.board, [3, 0]);
});

test('Bonus effects: Slide drops rival to -1, Freeze nullifies next climb, +2 Levels extends win target to 5', () => {
  let g = createLocalGameState({
    mode: 'pass_and_play',
    player1Name: 'P1',
    player2Name: 'P2',
    deckKey: 'chemistry_c1',
    seedId: 'bonus-test',
  });
  // Give P1 all three bonuses directly via state copy
  g = {
    ...g,
    board: [2, 2],
    bonuses: {
      [g.players[0]]: ['slope_opponent', 'stay_fixed', 'add_steps'],
      [g.players[1]]: [],
    },
  };

  // Apply Slide (index 0) -> P2 drops to -1 & slopes[p2] = true
  g = applyBonusEffect(g, g.players[0], 0);
  assert.equal(g.board[1], -1);
  assert.equal(g.slopes[g.players[1]], true);
  assert.equal(g.bonuses[g.players[0]].length, 2);

  // Apply Freeze (now index 0) -> activeEffects[p2] = 'fixed'
  g = applyBonusEffect(g, g.players[0], 0);
  assert.equal(g.activeEffects[g.players[1]], 'fixed');

  // Apply +2 Levels (now index 0) -> extraSteps[p2] = 2 (win target becomes 5)
  g = applyBonusEffect(g, g.players[0], 0);
  assert.equal(g.extraSteps[g.players[1]], 2);
  assert.equal(getTargetWinTier(g.extraSteps[g.players[1]]), 5);

  // Invalid bonus index is a no-op
  const noop = applyBonusEffect(g, g.players[0], 99);
  assert.deepEqual(noop.board, g.board);

  // P1 answers wrong -> turn passes to P2
  g = resolveTurnAnswer(g, 0, false);
  // P2 answers right while frozen -> does NOT advance from -1, freeze & slope clear
  g = resolveTurnAnswer(g, 1, true);
  assert.equal(g.board[1], -1);
  assert.equal(g.activeEffects[g.players[1]], undefined);
  assert.equal(g.slopes[g.players[1]], undefined);
});

test('rollNextBonus & awardBonusToPlayer never repeat the same bonus consecutively', () => {
  let last: BonusType | undefined = undefined;
  let seq = 0;
  const deterministicRng = () => {
    seq = (seq + 1) % 7;
    return seq / 7;
  };
  for (let i = 0; i < 60; i++) {
    const next = rollNextBonus(last, deterministicRng);
    assert.ok(ALL_BONUSES.includes(next));
    if (last !== undefined) {
      assert.notEqual(next, last, 'Bonus should never repeat consecutively');
    }
    last = next;
  }

  let g = createLocalGameState({
    mode: 'solo',
    player1Name: 'Tester',
    deckKey: 'biology',
    seedId: 'award-test',
  });
  g = awardBonusToPlayer(g, g.players[0], () => 0);
  g = awardBonusToPlayer(g, g.players[0], () => 0);
  const earned = g.bonuses[g.players[0]];
  assert.equal(earned.length, 2);
  assert.notEqual(earned[0], earned[1]);
});

test('resolveLocalTurn awards tactical bonus cards in Pass & Play on climb while keeping solo turns clean', () => {
  let pnp = createLocalGameState({
    mode: 'pass_and_play',
    player1Name: 'P1',
    player2Name: 'P2',
    deckKey: 'biology',
    seedId: 'pnp-bonus',
  });
  pnp = resolveLocalTurn(pnp, 0, true, () => 0);
  assert.equal(pnp.board[0], 1);
  assert.equal(pnp.bonuses[pnp.players[0]].length, 1);

  pnp = resolveLocalTurn(pnp, 1, false, () => 0);
  assert.equal(pnp.bonuses[pnp.players[1]].length, 0);

  pnp = resolveLocalTurn(pnp, 0, true, () => 0);
  assert.equal(pnp.bonuses[pnp.players[0]].length, 2);
  // Capped at 2 held bonuses
  assert.notEqual(pnp.bonuses[pnp.players[0]][0], pnp.bonuses[pnp.players[0]][1]);

  let solo = createLocalGameState({
    mode: 'solo',
    player1Name: 'Solo',
    deckKey: 'biology',
    seedId: 'solo-no-auto-bonus',
  });
  solo = resolveLocalTurn(solo, 0, true, () => 0);
  assert.equal(solo.bonuses[solo.players[0]].length, 0);
});

test('restartLocalGame clears board, effects, slopes, extra steps, and winner', () => {
  let g = createLocalGameState({
    mode: 'solo',
    player1Name: 'Hero',
    deckKey: 'chemistry_c2',
    seedId: 'restart-test',
  });
  g = {
    ...g,
    status: 'finished',
    winner: g.players[0],
    board: [3, 1],
    turnCount: 8,
    extraSteps: { [g.players[1]]: 2 },
    activeEffects: { [g.players[1]]: 'fixed' },
    slopes: { [g.players[1]]: true },
  };
  const restarted = restartLocalGame(g);
  assert.equal(restarted.status, 'playing');
  assert.equal(restarted.winner, '');
  assert.deepEqual(restarted.board, [0, 0]);
  assert.equal(restarted.turn, restarted.players[0]);
  assert.equal(restarted.turnCount, 0);
  assert.deepEqual(restarted.extraSteps, {});
  assert.deepEqual(restarted.activeEffects, {});
  assert.deepEqual(restarted.slopes, {});
});

test('Board rewards unlock toybox_bright at 100 pts and obsidian_glass at 200 pts', () => {
  assert.equal(BOARD_THEMES.length, 4);
  assert.deepEqual(getUnlockedBoardIds(0), ['sunlit_wood', 'classic_wood']);
  assert.equal(getNextLockedBoard(0)?.id, 'toybox_bright');

  const initial = { points: 0, selectedBoard: 'sunlit_wood' as const };
  // Reject selecting locked boards
  assert.equal(selectBoardTheme(initial, 'toybox_bright').selectedBoard, 'sunlit_wood');
  assert.equal(selectBoardTheme(initial, 'obsidian_glass').selectedBoard, 'sunlit_wood');
  // Allow selecting free dark walnut board
  assert.equal(selectBoardTheme(initial, 'classic_wood').selectedBoard, 'classic_wood');

  // Earn 100 points -> unlock toybox_bright
  const step1 = awardRewardPoints(initial, 100);
  assert.equal(step1.nextState.points, 100);
  assert.deepEqual(
    step1.newlyUnlocked.map((b) => b.id),
    ['toybox_bright'],
  );
  assert.equal(selectBoardTheme(step1.nextState, 'toybox_bright').selectedBoard, 'toybox_bright');
  assert.equal(getNextLockedBoard(100)?.id, 'obsidian_glass');

  // Earn 100 more points (200 total) -> unlock obsidian_glass
  const step2 = awardRewardPoints(step1.nextState, 100);
  assert.equal(step2.nextState.points, 200);
  assert.deepEqual(
    step2.newlyUnlocked.map((b) => b.id),
    ['obsidian_glass'],
  );
  assert.equal(
    selectBoardTheme(step2.nextState, 'obsidian_glass').selectedBoard,
    'obsidian_glass',
  );
  assert.equal(getNextLockedBoard(200), null);
});

test('Science Ascent unlocks powers after one answer and caps progress at the summit', () => {
  for (const id of ISLANDS) {
    const initial = freshClimb();
    assert.equal(activate(initial), initial);
    let climb = initial;
    for (let i = 1; i <= SUMMIT; i++) {
      climb = climbAfterSuccess(id, climb);
      assert.equal(climb.level, i);
    }
    assert.equal(activate(climb), climb);
    assert.equal(climbAfterSuccess(id, climb), climb);
    assert.equal(climb.summits, 1);
    const replay = freshClimb(climb);
    assert.equal(replay.cursor, SUMMIT);
    assert.equal(replay.level, 0);
    assert.equal(replay.summits, 1);
  }
});

test('Set on Fire survives misses and advances two levels per answer without skipping puzzles', () => {
  let climb = activate(climbAfterSuccess('chemistry', freshClimb()));
  for (const level of [3, 5, 7]) {
    const next = climbAfterSuccess('chemistry', { ...climb, missed: true });
    assert.equal(next.level, level);
    assert.equal(next.cursor, climb.cursor + 1);
    assert.equal(next.power, 'active');
    climb = next;
  }
});

test('Slingshot fires once, Cell Division charges and Perfect Reflection requires a first hit', () => {
  const start = activate(climbAfterSuccess('physics', freshClimb()));
  const spent = climbAfterSuccess('physics', start);
  assert.equal(spent.level, 4);
  assert.equal(activate(spent).power, 'spent');
  assert.equal(climbAfterSuccess('physics', spent).level, 5);
  const charge = climbAfterSuccess('biology', start);
  assert.equal(charge.level, 2);
  assert.equal(climbAfterSuccess('biology', charge).level, 4);
  const retry = climbAfterSuccess('optics', { ...start, missed: true });
  assert.equal(retry.level, 2);
  assert.equal(climbAfterSuccess('optics', retry).level, 4);
});

console.log(`\nGame engine unit tests: ${passed} passed, 0 failed.`);
