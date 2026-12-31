import assert from 'node:assert/strict';
import * as THREE from 'three';
import { activate, climbAfterSuccess, freshClimb, ISLANDS, SUMMIT } from '../src/science/ascent.ts';
import { createSpaceEnvironment } from '../src/science/spaceBackground.ts';
import { challengeFor } from '../src/science/race/courses.ts';
import {
  apparatusPoint, bungeeAnchorPoint, courseLinks, createCourseLink, createIsland, createMaterialSet,
  deckClusterIds, isApparatusConduit, isPhysicalLink, linkAnchors, linkEndpoints, linkFrame,
  linkKind, linkSurfacePoint, PLATFORM_BASE_HALF_D, PLATFORM_BASE_HALF_W, PLATFORM_TOP_HALF_D,
  PLATFORM_TOP_HALF_W, tierPosition, updateCourseLink, winchPulleyPoint,
} from '../src/science/race/models.ts';
import {
  computeFramedCamera, COUNTER_CORE_Y, COUNTER_DOCK_OFFSET, COUNTER_DOCK_X, createCounterCore,
  createCounterLeaf, createCounterOverlays, createSummitCelebration, createTransitionPose,
  evaluateCounterTransition, minFrameIntervalMs,
} from '../src/science/race/scene.ts';
import {
  botAction, canArm, isRaceState, MAX_CHARGE, newRace, puzzleAt, resolveRace,
  type Power, type RaceState,
} from '../src/science/race/raceEngine.ts';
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
import {
  applyOrbitDragDelta,
  clampPreviewPitch,
  computeCarouselScrollTarget,
  computePreviewCameraDistance,
  createInitialOrbitState,
  DEFAULT_PREVIEW_PITCH,
  DEFAULT_PREVIEW_YAW,
  IDLE_RESUME_DELAY,
  MAX_PREVIEW_PITCH,
  MIN_PREVIEW_PITCH,
  normalizePreviewYaw,
  resolveCarouselActiveIndex,
  stepPreviewOrbit,
} from '../src/game/miniBoardOrbit.ts';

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
  for (const level of [3, 4]) {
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
  assert.equal(spent.level, 3);
  assert.equal(activate(spent).power, 'spent');
  assert.equal(climbAfterSuccess('physics', spent).level, 4);
  const charge = climbAfterSuccess('biology', start);
  assert.equal(charge.level, 2);
  assert.equal(climbAfterSuccess('biology', charge).level, 4);
  const retry = climbAfterSuccess('optics', { ...start, missed: true });
  assert.equal(retry.level, 2);
  assert.equal(climbAfterSuccess('optics', retry).level, 4);
});

function solveRaceTurn(state: RaceState, power: Power | null = null): RaceState {
  const q = puzzleAt(state, state.turn, state.board[state.turn]);
  return resolveRace(state, { answer: q.answer, power });
}

test('All four race courses have four distinct stages (five tiers) and three playable variants', () => {
  assert.equal(ISLANDS.length, 4);
  assert.equal(SUMMIT, 4);
  for (const island of ISLANDS) {
    const variants = new Set<string>();
    for (const variant of [0, 1, 2]) {
      const start = newRace(island, variant);
      const course = Array.from({ length: SUMMIT }, (_, tier) => challengeFor(island, tier, variant));
      assert.equal(new Set(course.map(q => q.title)).size, SUMMIT);
      variants.add(JSON.stringify(course));
      course.forEach((q, tier) => {
        assert.deepEqual(puzzleAt(start, 0, tier), q);
        assert.deepEqual(puzzleAt(start, 1, tier), challengeFor(island, tier, (variant + 1) % 3));
        assert.ok([q.prompt, q.hint, q.explanation, q.action].every(text => text.trim()));
        if (q.choices) {
          assert.equal(q.choices.length, 3);
          assert.equal(new Set(q.choices).size, 3);
          assert.ok(Number.isInteger(q.answer) && q.choices[q.answer]);
        } else {
          assert.ok(q.unit && q.step! > 0);
          for (const value of [q.initial!, q.answer]) {
            assert.ok(value >= q.min! && value <= q.max!);
            assert.ok(Number.isInteger((value - q.min!) / q.step!));
          }
          assert.notEqual(q.initial, q.answer);
        }
      });
    }
    assert.equal(variants.size, 3);
  }
});

test('Either seat can win each race, misses pass the turn and the summit ends play', () => {
  for (const island of ISLANDS) for (const variant of [0, 1, 2]) for (const winner of [0, 1] as const) {
    let state = newRace(island, variant);
    assert.ok(isRaceState(state));
    if (winner === 1) state = resolveRace(state, botAction(state, () => .99));
    for (let tier = 0; tier < SUMMIT; tier++) {
      assert.equal(state.turn, winner);
      assert.deepEqual(state.board, [tier, tier]);
      const miss = resolveRace(state, botAction(state, () => .99));
      assert.equal(miss.last?.correct, false);
      assert.deepEqual(miss.board, state.board);
      assert.deepEqual(miss.energy, state.energy);
      assert.equal(miss.turn, 1 - winner);
      assert.ok(isRaceState(miss));
      state = solveRaceTurn(state);
      assert.ok(isRaceState(state));
      assert.equal(state.board[winner], tier + 1);
      assert.equal(state.energy[winner], Math.min(tier + 1, MAX_CHARGE));
      if (tier + 1 < SUMMIT) {
        assert.equal(state.winner, null);
        state = solveRaceTurn(state);
      }
    }
    assert.equal(state.winner, winner);
    assert.equal(state.turn, winner);
    assert.equal(state.turnCount, 2 * SUMMIT - 1 + winner);
    assert.equal(resolveRace(state, { answer: 0, power: null }), state);
    assert.equal(canArm(state, 'gust'), false);
  }
});

test('Race powers need charge and a correct answer, and the bot can spend charge on Gust', () => {
  let state = newRace('physics');
  assert.equal(solveRaceTurn(state, 'shield'), state);
  for (let i = 0; i < 4; i++) state = solveRaceTurn(state);
  const miss = resolveRace(state, { ...botAction(state, () => .99), power: 'ice' });
  assert.deepEqual(miss.energy, [2, 2]);
  assert.deepEqual(miss.frozen, [false, false]);
  const bot = botAction(miss, () => 0);
  assert.equal(bot.power, 'gust');
  const gust = resolveRace(miss, bot);
  assert.deepEqual(gust.board, [1, 3]);
  assert.deepEqual(gust.energy, [2, 1]);
  assert.deepEqual(miss.board, [2, 2]);
  assert.equal(canArm({ ...miss, board: [0, 2] }, 'gust'), false);
});

test('Freeze consumes one climb and Shield absorbs one Gust or Freeze', () => {
  let state = newRace('biology');
  for (let i = 0; i < 4; i++) state = solveRaceTurn(state);
  const frozen = solveRaceTurn(state, 'ice');
  assert.deepEqual(frozen.frozen, [false, true]);
  assert.equal(solveRaceTurn(frozen, 'shield'), frozen);
  const thawed = solveRaceTurn(frozen);
  assert.equal(thawed.last?.thawed, true);
  assert.deepEqual(thawed.board, [3, 2]);
  assert.deepEqual(thawed.frozen, [false, false]);
  // Yellow climbs 3->4 (wins)
  const won = solveRaceTurn(thawed);
  assert.deepEqual(won.board, [4, 2]);
  assert.equal(won.winner, 0);

  const shielded = solveRaceTurn(state, 'shield');
  assert.deepEqual(shielded.shield, [true, false]);
  for (const attack of ['gust', 'ice'] as const) {
    const blocked = solveRaceTurn(shielded, attack);
    assert.equal(blocked.last?.blocked, true);
    assert.deepEqual(blocked.shield, [false, false]);
    assert.deepEqual(blocked.frozen, [false, false]);
    assert.deepEqual(blocked.board, [3, 3]);
    assert.deepEqual(blocked.energy, [2, 1]);
  }
});

test('Fire needs two charges and a correct chemistry answer, and only boosts its owner', () => {
  let state = newRace('chemistry');
  state = solveRaceTurn(solveRaceTurn(state)); // [1,1], energy [1,1]
  assert.equal(canArm(state, 'fire'), false);
  state = solveRaceTurn(solveRaceTurn(state)); // [2,2], energy [2,2]
  assert.equal(canArm({ ...state, island: 'physics' }, 'fire'), false);
  assert.equal(canArm({ ...state, board: [SUMMIT - 1, 2] }, 'fire'), false);
  const miss = resolveRace(state, { ...botAction(state, () => .99), power: 'fire' });
  assert.deepEqual(miss.burning, [false, false]);
  assert.deepEqual(miss.energy, [2, 2]);
  assert.ok(isRaceState(miss));
  // Bot at tier 2 with 2 energy arms Fire and blasts 2 -> 4 (SUMMIT)!
  const bot = botAction(miss, () => 0);
  assert.equal(bot.power, 'fire');
  const litWin = resolveRace(miss, bot);
  assert.deepEqual(litWin.burning, [false, true]);
  assert.deepEqual(litWin.board, [2, SUMMIT]);
  assert.deepEqual(litWin.energy, [2, 1]);
  assert.equal(litWin.winner, 1);
  assert.ok(isRaceState(litWin));
  assert.equal(isRaceState({ ...litWin, island: 'biology' }), false);
  assert.equal(isRaceState({ ...litWin, burning: [false, false] }), false);
});

test('Fire survives misses, leaves opposing shields intact and caps climbs at the summit', () => {
  // Knock Yellow back with Gust so Yellow has 2 energy at tier 1 and can ignite Fire mid-course
  let race = newRace('chemistry', 2);
  for (let i = 0; i < 4; i++) race = solveRaceTurn(race); // [2,2], energy [2,2], turn 0
  race = solveRaceTurn(race, 'shield'); // Yellow -> [3,2], shield [T,F], energy [2,2], turn 1
  race = solveRaceTurn(race, 'gust');   // Red blocked by Yellow's shield -> [3,3], shield [F,F], turn 0
  // Set up Red knocked back to tier 1 with energy 2, Yellow shielded
  let mid = newRace('chemistry', 1);
  for (let i = 0; i < 4; i++) mid = solveRaceTurn(mid); // [2,2], energy [2,2], turn 0
  mid = solveRaceTurn(mid, 'gust'); // Yellow knocks Red to 1 -> [3,1], energy [1,2], turn 1
  // Red ignites Fire at tier 1 -> jumps 1 -> 3!
  const lit = solveRaceTurn(mid, 'fire');
  assert.deepEqual(lit.burning, [false, true]);
  assert.deepEqual(lit.board, [3, 3]);
  // Yellow misses, Red misses (Fire survives miss!)
  const yMiss = resolveRace(lit, botAction(lit, () => .99));
  const rMiss = resolveRace(yMiss, botAction(yMiss, () => .99));
  assert.deepEqual(rMiss.burning, [false, true]);
  assert.deepEqual(rMiss.board, [3, 3]);
  // Yellow misses again, Red answers right -> climbs 3 -> 4 (capped at SUMMIT)
  const yMiss2 = resolveRace(rMiss, botAction(rMiss, () => .99));
  const won = solveRaceTurn(yMiss2);
  assert.deepEqual(won.board, [3, SUMMIT]);
  assert.equal(won.winner, 1);
  assert.ok(isRaceState(won));
});

test('Invalid race inputs leave the turn untouched and invalid shared indices are rejected', () => {
  for (const island of ['physics', 'chemistry'] as const) {
    const race = newRace(island);
    for (const answer of [-1, .5, 999, NaN, Infinity]) {
      assert.equal(resolveRace(race, { answer, power: null }), race);
    }
    assert.equal(isRaceState({ ...race, variant: 3 }), false);
    assert.equal(isRaceState({ ...race, burning: [false, 1] }), false);
    assert.equal(isRaceState({ ...race, board: [SUMMIT + 1, 0] }), false);
    assert.equal(isRaceState({ ...race, energy: [0, MAX_CHARGE + 1] }), false);
    assert.equal(isRaceState({ ...solveRaceTurn(race), last: null }), false);
  }
});

test('3D diagonal courses use bespoke apparatus-driven links across all 16 transitions with zero generic stairs/ladders/ramps', () => {
  const mats = createMaterialSet(true);
  const mobileMats = createMaterialSet(false);
  assert.ok(mats.glass instanceof THREE.MeshPhysicalMaterial, 'High-tier glass should use MeshPhysicalMaterial clearcoat');
  assert.ok(mats.frosted instanceof THREE.MeshPhysicalMaterial, 'High-tier frosted acrylic should use MeshPhysicalMaterial clearcoat');
  assert.ok(
    mobileMats.glass instanceof THREE.MeshStandardMaterial && !(mobileMats.glass instanceof THREE.MeshPhysicalMaterial),
    'Mobile-tier glass should avoid expensive MeshPhysicalMaterial clearcoat',
  );
  assert.ok(
    mobileMats.frosted instanceof THREE.MeshStandardMaterial && !(mobileMats.frosted instanceof THREE.MeshPhysicalMaterial),
    'Mobile-tier frosted acrylic should avoid expensive MeshPhysicalMaterial clearcoat',
  );
  let physicalCount = 0;
  let openSpaceCount = 0;
  let apparatusConduitCount = 0;

  for (const island of ISLANDS) {
    const links = courseLinks(island);
    assert.equal(links.length, SUMMIT, `${island} must define ${SUMMIT} tier transitions`);
    assert.equal(isPhysicalLink(island, -1), false);
    assert.equal(isPhysicalLink(island, SUMMIT), false);
    assert.equal(createCourseLink(island, -1, mats), null);
    assert.equal(createCourseLink(island, SUMMIT, mats), null);

    const clusters = deckClusterIds(island);
    assert.equal(clusters.length, SUMMIT + 1);
    if (island === 'physics') {
      assert.deepEqual(clusters, [0, 1, 2, 2, 2]);
    } else {
      assert.deepEqual(clusters, [0, 0, 0, 0, 0]);
    }

    for (let tier = 0; tier <= SUMMIT; tier++) {
      const deck = createIsland(island, tier, tier % 2 ? mobileMats : mats);
      let meshCount = 0;
      deck.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          meshCount++;
          const pos = obj.geometry.getAttribute('position');
          assert.ok(pos && pos.count > 0);
          for (let i = 0; i < pos.count; i++) {
            assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)));
          }
        }
      });
      assert.ok(meshCount >= 3, `${island} tier ${tier} should produce multi-layer Obsidian/Frosted meshes`);
    }

    for (let tier = 0; tier < SUMMIT; tier++) {
      const kind = linkKind(island, tier);
      const expectOpenSpace = island === 'physics' && (tier === 0 || tier === 1);
      assert.equal(
        kind === 'rail_launch' || kind === 'gate_flight',
        expectOpenSpace,
        `${island} ${tier}->${tier + 1} open-space launch classification`,
      );
      assert.equal(isPhysicalLink(island, tier), !expectOpenSpace);

      const group = createCourseLink(island, tier, mats);
      if (expectOpenSpace) {
        openSpaceCount++;
        assert.equal(group, null, `Open-space launch ${island} ${tier}->${tier + 1} must not have a physical bridge`);
        continue;
      }

      physicalCount++;
      assert.ok(group instanceof THREE.Group, `Bespoke link ${island} ${tier}->${tier + 1} must build a 3D group`);
      assert.equal(typeof group.userData.baseY, 'number', `Link ${island} ${tier}->${tier + 1} must record baseY for bobbing sync`);
      group.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(group);
      assert.ok(!box.isEmpty(), `Link ${island} ${tier}->${tier + 1} must have non-empty bounds`);
      for (const coord of [...box.min.toArray(), ...box.max.toArray()]) {
        assert.ok(Number.isFinite(coord), `Link ${island} ${tier}->${tier + 1} bounds must be finite`);
      }

      const lowerCenter = tierPosition(tier);
      const upperCenter = tierPosition(tier + 1);
      const anchors = linkAnchors(island, tier);

      if (isApparatusConduit(kind)) {
        apparatusConduitCount++;
        // Apparatus conduits (Optics light beams, Chemistry glass tubes, Biology DNA helix) connect apparatus-to-apparatus cleanly above deck!
        assert.ok(box.min.y > lowerCenter.y + 0.15, `Apparatus conduit ${island} ${tier}->${tier + 1} (${kind}) must float apparatus-to-apparatus above floor`);
        assert.ok(box.containsPoint(anchors.start) || anchors.start.distanceTo(box.clampPoint(anchors.start, new THREE.Vector3())) < 0.08,
          `Conduit ${island} ${tier}->${tier + 1} must connect to start apparatus`);
        assert.ok(box.containsPoint(anchors.end) || anchors.end.distanceTo(box.clampPoint(anchors.end, new THREE.Vector3())) < 0.08,
          `Conduit ${island} ${tier}->${tier + 1} must connect to end apparatus`);
      } else {
        // Deck-anchored systems (Biology conveyors/slide track, Chemistry pneumatic lift, Physics bungee/winch) bolt flush with zero overhang!
        const { start, end } = linkEndpoints(tier);
        const frame = linkFrame(tier);
        assert.ok(box.min.y <= lowerCenter.y + 0.05, `${island} ${tier}->${tier + 1} (${kind}) must bolt to lower deck`);
        assert.ok(box.max.y >= upperCenter.y + 0.1, `${island} ${tier}->${tier + 1} (${kind}) must bolt to upper deck`);
        assert.ok(Math.cos(frame.frontYaw) > 0.5, `${island} ${tier}->${tier + 1} frontYaw must orient counters toward camera`);
        assert.ok(frame.pitch > 0.4 && frame.pitch < 0.70, `${island} ${tier}->${tier + 1} incline must stay moderate (< 40 deg)`);

        const dx = end.x - start.x, dz = end.z - start.z;
        const len = Math.hypot(dx, dz);
        const px = -dz / len, pz = dx / len;
        for (const lateral of [-0.25, 0.25]) {
          const sx = (start.x - lowerCenter.x) + lateral * px;
          const sz = (start.z - lowerCenter.z) + lateral * pz;
          const ex = (end.x - upperCenter.x) + lateral * px;
          const ez = (end.z - upperCenter.z) + lateral * pz;
          assert.ok(
            Math.abs(sx) < PLATFORM_TOP_HALF_W && Math.abs(sz) < PLATFORM_TOP_HALF_D,
            `${island} ${tier}->${tier + 1} start corner (${lateral}) overhangs frosted terrace: (${sx.toFixed(3)}, ${sz.toFixed(3)})`,
          );
          assert.ok(
            Math.abs(ex) < PLATFORM_TOP_HALF_W && Math.abs(ez) < PLATFORM_TOP_HALF_D,
            `${island} ${tier}->${tier + 1} end corner (${lateral}) overhangs frosted terrace: (${ex.toFixed(3)}, ${ez.toFixed(3)})`,
          );
        }
        for (const padX of [COUNTER_DOCK_X[0], COUNTER_DOCK_X[1]]) {
          const startDist = Math.hypot((start.x - lowerCenter.x) - padX, (start.z - lowerCenter.z) - COUNTER_DOCK_OFFSET.z);
          const endDist = Math.hypot((end.x - upperCenter.x) - padX, (end.z - upperCenter.z) - COUNTER_DOCK_OFFSET.z);
          assert.ok(startDist > 0.65, `Start landing on ${island} tier ${tier} must clear counter bays (${startDist.toFixed(3)})`);
          assert.ok(endDist > 0.65, `End landing on ${island} tier ${tier + 1} must clear counter bays (${endDist.toFixed(3)})`);
        }
      }

      if (kind === 'slide_conveyor' || kind === 'pneumatic_lift' || kind === 'winch_cable') {
        // Mechanical carriers must rest stably docked at u = 0 when idle from mount (no ghost oscillation/teleport!)
        updateCourseLink(group, 0, false, 0);
        group.updateMatrixWorld(true);
        const idleBox0 = new THREE.Box3().setFromObject(group);
        updateCourseLink(group, 0, false, 3.2);
        group.updateMatrixWorld(true);
        const idleBox3 = new THREE.Box3().setFromObject(group);
        assert.ok(
          idleBox0.min.distanceTo(idleBox3.min) < 1e-4 && idleBox0.max.distanceTo(idleBox3.max) < 1e-4,
          `${island} ${kind} must stay stably docked at u=0 when idle instead of ghost-oscillating`,
        );
      }

      // Verify animated link runner stays finite across active & idle states
      for (const [p, act, tm] of [[0, true, 3.3], [0.5, true, 4.0], [1, true, 4.6], [0, false, 5.4]] as const) {
        updateCourseLink(group, p, act, tm);
        group.updateMatrixWorld(true);
        const animBox = new THREE.Box3().setFromObject(group);
        for (const coord of [...animBox.min.toArray(), ...animBox.max.toArray()]) {
          assert.ok(Number.isFinite(coord), `Animated link ${island} ${tier}->${tier + 1} must stay finite`);
        }
      }

      if (kind === 'bungee_cable') {
        const anchor = bungeeAnchorPoint(tier);
        assert.ok(anchor.y >= upperCenter.y + 0.98, 'Bungee anchor crossbar must clear tall counters + shield/fire');
        assert.ok(box.containsPoint(anchor), 'bungeeAnchorPoint must sit inside the physical bungee_cable mesh bounds');
      }
      if (kind === 'winch_cable') {
        const pulley = winchPulleyPoint(tier);
        assert.ok(pulley.y >= upperCenter.y + 0.80, 'Winch pulley crossbar must sit above Summit edge');
        assert.ok(box.containsPoint(pulley), 'winchPulleyPoint must sit inside the physical winch_cable mesh bounds');
      }
      if (kind === 'pneumatic_lift') {
        assert.ok(box.max.y >= upperCenter.y + 0.85, 'Chemistry pneumatic_lift top gantry must clear tall counters');
      }
      if (kind === 'gas_tube') {
        const l1HoodMinY = tierPosition(1).y + 1.15 * 0.74;
        assert.ok(anchors.end.y > l1HoodMinY, 'Chemistry gas_tube must enter overhead L1 collector hood strictly above max tilting balance pan');
      }
      if (kind === 'siphon_tube') {
        const l1HoodMinY = tierPosition(1).y + 1.15 * 0.74;
        assert.ok(anchors.start.y > l1HoodMinY, 'Chemistry siphon_tube must exit overhead L1 collector hood strictly above max tilting balance pan');
      }
      if (kind === 'light_reflection') {
        // Verify Optics L0 link supports dimmed mode when player turns mirror away from prism alignment (zero double beam)
        updateCourseLink(group, 0, false, 1.0, true);
        const dimmedVis = group.children.filter(c => c instanceof THREE.Group && c.visible).length;
        updateCourseLink(group, 0, false, 1.0, false);
        const litVis = group.children.filter(c => c instanceof THREE.Group && c.visible).length;
        assert.ok(dimmedVis < litVis, `Optics light_reflection should hide bright core/pulse when dimmed (${dimmedVis} vs ${litVis})`);
      }

      const p0 = linkSurfacePoint(island, tier, 0);
      const pMid = linkSurfacePoint(island, tier, 0.5);
      const p1 = linkSurfacePoint(island, tier, 1);
      assert.deepEqual(linkSurfacePoint(island, tier, -5).toArray(), p0.toArray());
      assert.deepEqual(linkSurfacePoint(island, tier, 5).toArray(), p1.toArray());
      assert.ok(Math.hypot(p0.x - anchors.start.x, p0.z - anchors.start.z) < 1e-6);
      assert.ok(Math.hypot(p1.x - anchors.end.x, p1.z - anchors.end.z) < 1e-6);
      assert.ok(Number.isFinite(pMid.x) && Number.isFinite(pMid.y) && Number.isFinite(pMid.z));

      // Verify NO link surface point ever clips inside the upper platform's exact two-layer solid slab
      // (obsidian base ±1.24×±0.94×[-0.34,-0.20] OR frosted terrace ±1.02×±0.72×[-0.20,0.00])!
      const sp = new THREE.Vector3();
      for (let s = 0; s <= 40; s++) {
        linkSurfacePoint(island, tier, s / 40, sp);
        const rx = sp.x - upperCenter.x;
        const ry = sp.y - upperCenter.y;
        const rz = sp.z - upperCenter.z;
        const inObsidian =
          Math.abs(rx) < PLATFORM_BASE_HALF_W &&
          Math.abs(rz) < PLATFORM_BASE_HALF_D &&
          ry > -0.35 &&
          ry < -0.195;
        const inFrosted =
          Math.abs(rx) < PLATFORM_TOP_HALF_W &&
          Math.abs(rz) < PLATFORM_TOP_HALF_D &&
          ry >= -0.205 &&
          ry < -0.005;
        assert.equal(
          inObsidian || inFrosted,
          false,
          `Link ${island} ${tier}->${tier + 1} (${kind}) at u=${(s / 40).toFixed(2)} clips inside upper solid slab: rel=(${rx.toFixed(3)}, ${ry.toFixed(3)}, ${rz.toFixed(3)})`,
        );
      }
    }
  }

  assert.equal(openSpaceCount, 2, 'Exactly the 2 Physics launch stages should remain open-space trajectories');
  assert.equal(physicalCount, 14, 'All 14 other transitions should build bespoke apparatus conduits/conveyors/cables');
  assert.equal(apparatusConduitCount, 8, 'All 4 Optics beams, 3 Chemistry glass tubes, and Biology DNA helix should connect apparatus-to-apparatus');
  Object.values(mats).forEach((m) => m.dispose());
  Object.values(mobileMats).forEach((m) => m.dispose());
});

test('All 16 bespoke counter transition choreographies animate smoothly, deform/shrink as designed, and land flush on docks', () => {
  const pose = createTransitionPose();
  const dockA = new THREE.Vector3();
  const dockB = new THREE.Vector3();
  const halfBottomBelowCore: Record<0 | 1, number> = { 0: 0, 1: 0 };
  const coreMaxY: Record<0 | 1, number> = { 0: 0, 1: 0 };
  const coreHalfW: Record<0 | 1, number> = { 0: 0, 1: 0 };
  const coreHalfD: Record<0 | 1, number> = { 0: 0, 1: 0 };
  const coreOuterR: Record<0 | 1, number> = { 0: 0, 1: 0 };
  const vScratch = new THREE.Vector3();
  for (const s of [0, 1] as const) {
    const c = createCounterCore(s, false);
    c.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(c);
    halfBottomBelowCore[s] = COUNTER_CORE_Y[s] - b.min.y;
    coreMaxY[s] = b.max.y;
    coreHalfW[s] = Math.max(Math.abs(b.min.x), Math.abs(b.max.x));
    coreHalfD[s] = Math.max(Math.abs(b.min.z), Math.abs(b.max.z));
    c.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const pos = o.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          vScratch.fromBufferAttribute(pos, i);
          coreOuterR[s] = Math.max(coreOuterR[s], Math.hypot(vScratch.x, vScratch.y));
        }
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
  }

  for (const island of ISLANDS) {
    for (let tier = 0; tier < SUMMIT; tier++) {
      const kind = linkKind(island, tier);
      for (const seat of [0, 1] as const) {
        const pA = tierPosition(tier);
        const pB = tierPosition(tier + 1);
        dockA.set(pA.x + COUNTER_DOCK_X[seat], pA.y + COUNTER_DOCK_OFFSET.y, pA.z + COUNTER_DOCK_OFFSET.z);
        dockB.set(pB.x + COUNTER_DOCK_X[seat], pB.y + COUNTER_DOCK_OFFSET.y, pB.z + COUNTER_DOCK_OFFSET.z);

        // Edge clamping k <= 0 and k >= 1
        evaluateCounterTransition(island, tier, seat, -0.5, dockA, dockB, 0, 0, pose);
        assert.ok(pose.position.distanceTo(dockA) < 1e-6, `${island} ${tier}->${tier + 1} seat ${seat} k<0 must clamp to dockA`);
        assert.equal(pose.leafMorph, 0);
        assert.equal(pose.photonGlow, 0);
        assert.equal(pose.gasBubble, 0);

        evaluateCounterTransition(island, tier, seat, 1.5, dockA, dockB, 0, 0, pose);
        assert.ok(pose.position.distanceTo(dockB) < 1e-6, `${island} ${tier}->${tier + 1} seat ${seat} k>1 must clamp to dockB`);
        assert.deepEqual(pose.coreScale.toArray(), [1, 1, 1]);
        assert.equal(pose.leafMorph, 0);
        assert.equal(pose.photonGlow, 0);
        assert.equal(pose.gasBubble, 0);

        let minScale = Infinity;
        let maxLeafMorph = 0;
        let maxIodine = 0;
        let maxPhoton = 0;
        let maxGas = 0;
        let sawLinkActive = false;
        let sawTether = false;
        let sawTrail = false;
        let minDistToGenTop = Infinity;
        let minDistToMirror = Infinity;
        let minDistToFlightGate = Infinity;
        const genTop = apparatusPoint(0, -0.30, 1.56, 0);
        const mirrorPt = apparatusPoint(0, -0.30, 0.442, 0);
        const flightGate = apparatusPoint(1, 0.72, 1.00, 0.04);
        const centerScratch = new THREE.Vector3();

        for (let step = 0; step <= 60; step++) {
          const k = step / 60;
          evaluateCounterTransition(island, tier, seat, k, dockA, dockB, 0, 0, pose);
          for (const val of [
            pose.position.x, pose.position.y, pose.position.z,
            pose.coreScale.x, pose.coreScale.y, pose.coreScale.z,
            pose.rotation.x, pose.rotation.y, pose.rotation.z,
          ]) {
            assert.ok(Number.isFinite(val), `${island} ${tier}->${tier + 1} (${kind}) produced non-finite value at k=${k}`);
          }
          // Counter physical bottom must NEVER pass inside the upper platform's exact two-layer solid slab!
          const crx = pose.position.x - pB.x;
          const bottomYOffset = pose.leafMorph > 0.5
            ? 0.022
            : COUNTER_CORE_Y[seat] - halfBottomBelowCore[seat] * pose.coreScale.y;
          const cry = pose.position.y + bottomYOffset - pB.y;
          const crz = pose.position.z - pB.z;
          const inUpperObsidian =
            Math.abs(crx) < PLATFORM_BASE_HALF_W &&
            Math.abs(crz) < PLATFORM_BASE_HALF_D &&
            cry > -0.35 &&
            cry < -0.195;
          const inUpperFrosted =
            Math.abs(crx) < PLATFORM_TOP_HALF_W &&
            Math.abs(crz) < PLATFORM_TOP_HALF_D &&
            cry >= -0.205 &&
            cry < -0.005;
          assert.equal(
            inUpperObsidian || inUpperFrosted,
            false,
            `${island} ${tier}->${tier + 1} (${kind}) seat ${seat} at k=${k.toFixed(2)} clips inside upper solid slab: rel=(${crx.toFixed(3)}, ${cry.toFixed(3)}, ${crz.toFixed(3)})`,
          );
          minScale = Math.min(minScale, pose.coreScale.x, pose.coreScale.y, pose.coreScale.z);
          maxLeafMorph = Math.max(maxLeafMorph, pose.leafMorph);
          maxIodine = Math.max(maxIodine, pose.iodinePulse);
          maxPhoton = Math.max(maxPhoton, pose.photonGlow);
          maxGas = Math.max(maxGas, pose.gasBubble);
          if (pose.linkActive) sawLinkActive = true;
          if (pose.hasTether) sawTether = true;
          if (pose.showTrail) sawTrail = true;

          centerScratch.set(pose.position.x, pose.position.y + COUNTER_CORE_Y[seat], pose.position.z);
          minDistToGenTop = Math.min(minDistToGenTop, centerScratch.distanceTo(genTop));
          minDistToMirror = Math.min(minDistToMirror, centerScratch.distanceTo(mirrorPt));
          minDistToFlightGate = Math.min(minDistToFlightGate, centerScratch.distanceTo(flightGate));

          // Apparatus-specific clearance guards for full-size upright hollow counters:
          if (kind === 'winch_cable') {
            if (pose.hasTether) {
              assert.ok(
                pose.tetherFrom.y > pose.tetherTo.y + 0.25,
                `Winch seat ${seat} tether at k=${k.toFixed(2)} must pull strictly upward to Summit pulley (dy=${(pose.tetherFrom.y - pose.tetherTo.y).toFixed(3)})`,
              );
            }
            if (k >= 0.20 && k <= 0.82) {
              const counterTopY = pose.position.y + coreMaxY[seat];
              const jibY = pB.y + 0.68;
              assert.ok(
                counterTopY < jibY - 0.03,
                `Winch seat ${seat} at k=${k.toFixed(2)} top (${counterTopY.toFixed(3)}) must clear overhead jib (${jibY.toFixed(3)})`,
              );
              assert.ok(
                coreMaxY[seat] < 0.47,
                `Winch seat ${seat} height (${coreMaxY[seat].toFixed(3)}) must fit inside cradle headroom (<0.47)`,
              );
            }
          } else if (kind === 'pneumatic_lift' && k >= 0.22 && k <= 0.80) {
            const cosY = Math.abs(Math.cos(pose.rotation.y));
            const sinY = Math.abs(Math.sin(pose.rotation.y));
            const rotHalfX = coreHalfW[seat] * cosY + coreHalfD[seat] * sinY;
            assert.ok(
              rotHalfX < 0.244,
              `Pneumatic lift seat ${seat} at k=${k.toFixed(2)} halfX (${rotHalfX.toFixed(4)}) must clear twin glass guide columns (<0.244)`,
            );
          } else if (kind === 'gate_flight' && Math.abs(k - 0.42) < 0.015) {
            const scaledR = coreOuterR[seat] * Math.max(pose.coreScale.x, pose.coreScale.y);
            assert.ok(
              scaledR < 0.1325,
              `Flight gate seat ${seat} at gate (k=${k.toFixed(2)}) outer radius (${scaledR.toFixed(4)}) must fit inside glowing inner hoop (<0.1325)`,
            );
          }
        }

        if (kind === 'light_reflection') {
          assert.ok(minDistToGenTop < 0.08, `Optics L0->L1 seat ${seat} must enter top of light beam generator (dist=${minDistToGenTop.toFixed(3)})`);
          assert.ok(minDistToMirror < 0.08, `Optics L0->L1 seat ${seat} must reflect off L0 mirror (dist=${minDistToMirror.toFixed(3)})`);
          assert.ok(minScale < 0.30, `Optics L0->L1 seat ${seat} must shrink into light beam (minScale=${minScale.toFixed(3)})`);
          assert.ok(maxPhoton > 0.95 && sawLinkActive && sawTrail, 'Optics L0->L1 must illuminate photon aura & beam trail');
        } else if (kind === 'rainbow_beam' || kind === 'focused_beam' || kind === 'beacon_beam') {
          assert.ok(minScale < 0.35 && maxPhoton > 0.95 && sawLinkActive && sawTrail, `Optics ${kind} must shrink & follow light path`);
          if (kind === 'focused_beam') {
            assert.ok(minScale < 0.22, `Optics focused_beam must pinch tightly at mid-air real focal point (minScale=${minScale.toFixed(3)})`);
          }
        } else if (kind === 'leaf_conveyor' || kind === 'sun_conveyor') {
          assert.ok(maxLeafMorph > 0.98 && sawLinkActive, `Biology ${kind} must deform into leaf and ride conveyor`);
        } else if (kind === 'slide_conveyor') {
          assert.ok(maxLeafMorph > 0.98 && maxIodine > 0.9 && sawLinkActive, 'Biology slide_conveyor must deform into iodine-tested leaf on slide track');
        } else if (kind === 'helix_conduit') {
          assert.ok(minScale < 0.35 && maxPhoton > 0.95 && sawLinkActive && sawTrail, 'Biology helix_conduit must shrink & spiral up DNA helix');
        } else if (kind === 'gas_tube' || kind === 'siphon_tube' || kind === 'fizz_manifold') {
          assert.ok(minScale < 0.35 && maxGas > 0.95 && sawLinkActive, `Chemistry ${kind} must shrink into CO2 gas bubble inside glass tube`);
        } else if (kind === 'pneumatic_lift') {
          assert.ok(minScale === 1 && sawLinkActive, 'Chemistry pneumatic_lift must carry standing full-size counter on CO2 lift carriage');
        } else if (kind === 'rail_launch') {
          assert.ok(sawTrail, 'Physics rail_launch must fire across open space with trajectory trail');
        } else if (kind === 'gate_flight') {
          assert.ok(minDistToFlightGate < 0.08 && sawTrail, `Physics gate_flight must pass through Flight Gate bullseye (dist=${minDistToFlightGate.toFixed(3)})`);
        } else if (kind === 'bungee_cable' || kind === 'winch_cable') {
          assert.ok(sawTether && sawLinkActive, `Physics ${kind} must engage dynamic tether & link motion`);
        }
      }
    }
  }
});

test('All 5 diagonal levels fit simultaneously inside one screen across portrait phone, landscape phone, tablet, and desktop (idle and with tall dock + HUD)', () => {
  const viewports: [string, number, number, number][] = [
    ['iPhone SE Portrait', 375 / 667, 0.44, 0.14],
    ['iPhone Portrait', 390 / 844, 0.38, 0.12],
    ['iPhone SE Landscape', 667 / 375, 0.42, 0.13],
    ['iPhone Landscape', 852 / 393, 0.40, 0.12],
    ['iPad Portrait', 820 / 1180, 0.30, 0.10],
    ['Desktop 16:9', 1440 / 900, 0.26, 0.09],
  ];
  const cam = new THREE.PerspectiveCamera(36, 1, 0.1, 140);
  const corner = new THREE.Vector3();

  for (const [label, aspect, dockClearance, hudClearance] of viewports) {
    for (const [clearance, topClearance] of [[0, hudClearance], [dockClearance, hudClearance]] as const) {
      cam.aspect = aspect;
      cam.updateProjectionMatrix();
      const { position, target } = computeFramedCamera(aspect, 36, 0, SUMMIT, 0, 0, clearance, topClearance);
      cam.position.copy(position);
      cam.lookAt(target);
      cam.updateMatrixWorld(true);

      const minAllowedY = clearance > 0 ? 2 * clearance - 1.01 : -1.0;
      const maxAllowedY = 1.01 - 2 * topClearance;
      for (let tier = 0; tier <= SUMMIT; tier++) {
        const p = tierPosition(tier);
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            for (const sy of [-0.36, 1.15]) {
              corner.set(p.x + sx * PLATFORM_BASE_HALF_W, p.y + sy, p.z + sz * PLATFORM_BASE_HALF_D);
              corner.project(cam);
              assert.ok(
                corner.x >= -1.0 && corner.x <= 1.0,
                `${label} (dock=${clearance}) tier ${tier} clipped horizontally: ndc.x=${corner.x.toFixed(3)}`,
              );
              assert.ok(
                corner.y >= minAllowedY && corner.y <= maxAllowedY,
                `${label} (dock=${clearance}) tier ${tier} clipped vertically: ndc.y=${corner.y.toFixed(3)} (allowed [${minAllowedY.toFixed(3)}, ${maxAllowedY.toFixed(3)}])`,
              );
            }
          }
        }
      }
    }
  }
});

test('3D Space Environment builds finite geometry across all palettes and graphics tiers with zero dynamic lights', () => {
  for (const palette of ['atlas', ...ISLANDS] as const) {
    for (const tier of ['high', 'medium', 'low'] as const) {
      const space = createSpaceEnvironment(palette, tier, { showPlanet: true });
      let lights = 0;
      let renderables = 0;
      space.root.traverse((o) => {
        if ((o as THREE.Light).isLight) lights++;
        if (o instanceof THREE.Mesh || o instanceof THREE.Points) {
          renderables++;
          const pos = o.geometry.getAttribute('position');
          assert.ok(pos && pos.count > 0);
        }
      });
      assert.equal(lights, 0, `Space environment ${palette}/${tier} must add zero dynamic lights`);
      assert.ok(renderables >= 6, `Space environment ${palette}/${tier} must include dome, star layers, motes, planet, moon & comets`);
      space.setPrewarm(true);
      space.setPrewarm(false);
      space.update(4.2, false, 1.6);
      space.update(4.2, true, 0.46);
      space.dispose();
    }
  }
});

test('3D race counters ground flush on landing bays, overlays fit cleanly, summit celebration clears trophy rim, and medium tier runs unthrottled', () => {
  assert.equal(COUNTER_DOCK_OFFSET.y, 0.006, 'Counters must anchor at landing dock top y=0.006');
  assert.equal(COUNTER_DOCK_OFFSET.z, 0.46, 'Counters must align with landing bay center z=0.46');

  for (const useClearcoat of [true, false]) {
    for (const seat of [0, 1] as const) {
      const core = createCounterCore(seat, useClearcoat);
      const { bubble, shell } = createCounterOverlays(seat, useClearcoat);
      core.updateMatrixWorld(true);
      bubble.updateMatrixWorld(true);
      shell.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(core);
      const bBox = new THREE.Box3().setFromObject(bubble);
      const sBox = new THREE.Box3().setFromObject(shell);
      const worldBottomY = COUNTER_DOCK_OFFSET.y + box.min.y;
      assert.ok(
        worldBottomY >= 0.006 && worldBottomY <= 0.012,
        `Seat ${seat} bottom must rest flush on landing bay (0.006..0.012), got ${worldBottomY.toFixed(4)}`,
      );
      // Shield & Frozen overlays must stay strictly above the obsidian slab bottom (-0.28)
      assert.ok(
        COUNTER_DOCK_OFFSET.y + bBox.min.y > -0.27,
        `Seat ${seat} Shield bubble must not poke beneath slab bottom (-0.28), got ${(COUNTER_DOCK_OFFSET.y + bBox.min.y).toFixed(4)}`,
      );
      assert.ok(
        COUNTER_DOCK_OFFSET.y + sBox.min.y > -0.27,
        `Seat ${seat} Frozen shell must not poke beneath slab bottom (-0.28), got ${(COUNTER_DOCK_OFFSET.y + sBox.min.y).toFixed(4)}`,
      );
      const rx = seat ? 0.48 : 0.45;
      const ry = rx * (seat ? 0.88 : 0.86);
      const cy = bubble.position.y;
      const v = new THREE.Vector3();
      // Build exact 20 convex face half-spaces for Frozen Icosahedron shell containment
      const shellPos = shell.geometry.getAttribute('position');
      const shellIdx = shell.geometry.getIndex();
      const shellPlanes: THREE.Plane[] = [];
      const pa = new THREE.Vector3(), pb = new THREE.Vector3(), pc = new THREE.Vector3();
      const triCount = shellIdx ? shellIdx.count / 3 : shellPos.count / 3;
      for (let t = 0; t < triCount; t++) {
        const i0 = shellIdx ? shellIdx.getX(t * 3) : t * 3;
        const i1 = shellIdx ? shellIdx.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = shellIdx ? shellIdx.getX(t * 3 + 2) : t * 3 + 2;
        pa.fromBufferAttribute(shellPos, i0).applyMatrix4(shell.matrixWorld);
        pb.fromBufferAttribute(shellPos, i1).applyMatrix4(shell.matrixWorld);
        pc.fromBufferAttribute(shellPos, i2).applyMatrix4(shell.matrixWorld);
        const plane = new THREE.Plane().setFromCoplanarPoints(pa, pb, pc);
        if (plane.distanceToPoint(shell.position) > 0) plane.negate();
        shellPlanes.push(plane);
      }
      core.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          const pos = o.geometry.getAttribute('position');
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
            const norm = (v.x * v.x + v.z * v.z) / (rx * rx) + ((v.y - cy) ** 2) / (ry * ry);
            assert.ok(norm < 1.0, `Seat ${seat} core vertex pokes outside Shield bubble (norm=${norm.toFixed(4)})`);
            for (const pl of shellPlanes) {
              const dist = pl.distanceToPoint(v);
              assert.ok(dist < -0.02, `Seat ${seat} core vertex pokes outside/near Frozen icosahedron face (dist=${dist.toFixed(4)})`);
            }
          }
        }
      });

      // Science Ascent counters are TRUE hollow open-centered frames (no center fills/inlays/emblems)
      assert.equal(core.children.length, 1, `Seat ${seat} counter must have a single clean hollow frame mesh`);
      assert.equal(core.getObjectByName('red-emblem-front'), undefined, 'Red counter must not have front center emblem');
      assert.equal(core.getObjectByName('red-emblem-back'), undefined, 'Red counter must not have back center emblem');

      const bodyMesh = core.children[0] as THREE.Mesh;
      assert.ok(bodyMesh.geometry instanceof THREE.ExtrudeGeometry, `Seat ${seat} counter must use ExtrudeGeometry hollow frame`);
      const probeMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
      const probeMesh = new THREE.Mesh(bodyMesh.geometry, probeMat);
      probeMesh.position.copy(core.position);
      probeMesh.updateMatrixWorld(true);
      const raycaster = new THREE.Raycaster();
      const holeCenter = new THREE.Vector3(0, COUNTER_CORE_Y[seat], 0);
      // 1) Straight-on center ray + actual Desktop (-0.16, 0.38) and Portrait (-0.72, 0.34) camera rays must pass cleanly through open center!
      const sightDirections = [
        ['front', new THREE.Vector3(0, 0, -1)],
        ['desktop-cam', new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(-0.38, -0.16, 0, 'YXZ'))],
        ['portrait-cam', new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(-0.34, -0.72, 0, 'YXZ'))],
      ] as const;
      for (const [viewLabel, dir] of sightDirections) {
        raycaster.set(holeCenter.clone().addScaledVector(dir, -3), dir);
        const hits = raycaster.intersectObject(probeMesh, false);
        assert.equal(
          hits.length,
          0,
          `Seat ${seat} counter must have an open hollow center from ${viewLabel} (got ${hits.length} hits)`,
        );
      }
      // 2) Outer frame walls must be solid continuous bars enclosing the open center
      const wallProbes: readonly [string, number, number][] = seat === 0
        ? [['top', 0, 0.16], ['bottom', 0, -0.16], ['left', -0.16, 0], ['right', 0.16, 0]]
        : [['bottom', 0, -0.105], ['left-wall', -0.095, 0.04], ['right-wall', 0.095, 0.04]];
      for (const [wallLabel, wx, wy] of wallProbes) {
        raycaster.set(new THREE.Vector3(wx, COUNTER_CORE_Y[seat] + wy, 2), new THREE.Vector3(0, 0, -1));
        const hits = raycaster.intersectObject(probeMesh, false);
        assert.ok(hits.length > 0, `Seat ${seat} hollow frame must have solid ${wallLabel} wall`);
      }
      probeMat.dispose();

      // Biology leaf-morph counter form builds finite sculpted leaf geometry + hidden iodine sheen
      const { leaf, iodine } = createCounterLeaf(seat, useClearcoat);
      assert.equal(leaf.visible, false, 'Leaf morph form starts hidden at rest');
      assert.equal(iodine.visible, false, 'Leaf iodine sheen starts hidden at rest');
      leaf.visible = true;
      iodine.visible = true;
      leaf.updateMatrixWorld(true);
      const leafBox = new THREE.Box3().setFromObject(leaf);
      assert.ok(!leafBox.isEmpty() && leafBox.min.toArray().every(Number.isFinite) && leafBox.max.toArray().every(Number.isFinite),
        `Seat ${seat} leaf-morph geometry must be non-empty and finite`);

      const geos = new Set<THREE.BufferGeometry>();
      const mats = new Set<THREE.Material>();
      for (const obj of [core, bubble, shell, leaf]) {
        obj.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            geos.add(o.geometry);
            if (Array.isArray(o.material)) o.material.forEach((m) => mats.add(m));
            else mats.add(o.material);
          }
        });
      }
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    }
  }

  // Summit celebration: zero dynamic lights, clears scaled trophy chalice rim (0.92) & flagpole (0.70)
  for (const lowTier of [false, true]) {
    const cel = createSummitCelebration(lowTier);
    assert.equal(cel.root.visible, false, 'Celebration should start hidden before victory');
    cel.root.visible = true;
    let lights = 0;
    cel.root.traverse((o) => { if ((o as THREE.Light).isLight) lights++; });
    assert.equal(lights, 0, 'Summit celebration must add zero dynamic lights');
    const v = new THREE.Vector3();
    for (const winner of [0, 1] as const) {
      cel.setWinner(winner);
      for (const reduced of [false, true]) {
        for (let step = 0; step <= 16; step++) {
          const t = (step / 16) * Math.PI * 2;
          cel.update(t, 0.85 + step * 0.1, reduced);
          cel.root.updateWorldMatrix(true, true);
          cel.root.children[0].traverse((o) => {
            if (o instanceof THREE.Mesh) {
              const pos = o.geometry.getAttribute('position');
              for (let k = 0; k < pos.count; k++) {
                v.fromBufferAttribute(pos, k).applyMatrix4(o.matrixWorld);
                assert.ok(v.y > 0.92, `Orbital ring vertex (${v.y.toFixed(4)}) must clear scaled trophy rim (0.92)`);
                assert.ok(Math.hypot(v.x, v.z + 0.20) < 0.68, 'Orbital rings must clear scaled summit flagpole (0.70)');
              }
            }
          });
          const burst = cel.root.children[1] as THREE.Mesh;
          const bPos = burst.geometry.getAttribute('position');
          for (let k = 0; k < bPos.count; k++) {
            v.fromBufferAttribute(bPos, k).applyMatrix4(burst.matrixWorld);
            assert.ok(v.y > 0.92, `Burst ring vertex (${v.y.toFixed(4)}) must clear scaled trophy rim (0.92)`);
            assert.ok(Math.hypot(v.x, v.z + 0.20) < 0.68, 'Burst ring must clear scaled summit flagpole (0.70)');
          }
        }
      }
    }
    const cGeos = new Set<THREE.BufferGeometry>();
    const cMats = new Set<THREE.Material>();
    cel.root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        cGeos.add(o.geometry);
        if (Array.isArray(o.material)) o.material.forEach((m) => cMats.add(m));
        else cMats.add(o.material);
      }
    });
    cel.fountain.dispose();
    cGeos.forEach((g) => g.dispose());
    cMats.forEach((m) => m.dispose());
  }

  assert.equal(minFrameIntervalMs('high'), 0, 'High tier should run at native rAF cadence (0ms throttle)');
  assert.equal(minFrameIntervalMs('medium'), 0, 'Medium mobile tier should run at native 60/90/120Hz cadence (0ms throttle)');
  assert.ok(minFrameIntervalMs('low') >= 31, 'Low tier should keep 30 FPS battery/thermal throttle');
});

test('Mini 3D board preview orbit clamps pitch, wraps yaw, handles inertia, respects reduced motion, and frames safely across aspects', () => {
  assert.equal(clampPreviewPitch(-5), MIN_PREVIEW_PITCH);
  assert.equal(clampPreviewPitch(5), MAX_PREVIEW_PITCH);
  assert.equal(clampPreviewPitch(Number.NaN), DEFAULT_PREVIEW_PITCH);
  assert.equal(clampPreviewPitch(Number.POSITIVE_INFINITY), DEFAULT_PREVIEW_PITCH);

  assert.equal(normalizePreviewYaw(Number.NaN), DEFAULT_PREVIEW_YAW);
  const wrappedPos = normalizePreviewYaw(Math.PI * 3.5);
  assert.ok(wrappedPos >= -Math.PI && wrappedPos <= Math.PI, `Expected wrapped yaw in [-PI, PI], got ${wrappedPos}`);
  const wrappedNeg = normalizePreviewYaw(-Math.PI * 4.25);
  assert.ok(wrappedNeg >= -Math.PI && wrappedNeg <= Math.PI, `Expected wrapped negative yaw in [-PI, PI], got ${wrappedNeg}`);

  for (const aspect of [0.6, 1.0, 1.6, 2.5, 0, -2, Number.NaN]) {
    const dist = computePreviewCameraDistance(aspect, 34);
    assert.ok(Number.isFinite(dist) && dist >= 11.2, `Expected finite framing distance >= 11.2 for aspect ${aspect}, got ${dist}`);
  }
  assert.ok(
    computePreviewCameraDistance(0.75) > computePreviewCameraDistance(2.0),
    'Narrow preview aspect must pull camera farther back than wide aspect so horizontal corners never clip',
  );

  // Dragging updates yaw/pitch, clamps pitch, ignores NaN, and populates velocity
  const orbit = createInitialOrbitState(0);
  const startYaw = orbit.yaw;
  orbit.isDragging = true;
  applyOrbitDragDelta(orbit, 80, 40, 0.016);
  assert.notEqual(orbit.yaw, startYaw);
  assert.ok(orbit.pitch >= MIN_PREVIEW_PITCH && orbit.pitch <= MAX_PREVIEW_PITCH);
  assert.equal(orbit.idlePauseRemaining, IDLE_RESUME_DELAY);
  assert.ok(Math.abs(orbit.velYaw) > 0.1);

  const yawBeforeBadDrag = orbit.yaw;
  applyOrbitDragDelta(orbit, Number.NaN, 10, 0.016);
  assert.equal(orbit.yaw, yawBeforeBadDrag, 'NaN drag delta must be ignored');

  // Extreme vertical drag must never flip pitch past bounds
  applyOrbitDragDelta(orbit, 0, 10000, 0.016);
  assert.equal(orbit.pitch, MAX_PREVIEW_PITCH);
  applyOrbitDragDelta(orbit, 0, -10000, 0.016);
  assert.equal(orbit.pitch, MIN_PREVIEW_PITCH);

  // While dragging, stepPreviewOrbit does not advance automatically
  assert.equal(stepPreviewOrbit(orbit, 0.016, { reducedMotion: false }), false);

  // After releasing drag, inertia decays smoothly to zero
  orbit.isDragging = false;
  let stepped = 0;
  for (let i = 0; i < 160; i++) {
    if (stepPreviewOrbit(orbit, 0.016, { reducedMotion: true })) stepped++;
  }
  assert.ok(stepped > 0, 'Flick release should produce inertial spin frames');
  assert.equal(orbit.velYaw, 0, 'Inertial yaw velocity should settle cleanly to 0');
  assert.equal(orbit.velPitch, 0, 'Inertial pitch velocity should settle cleanly to 0');
  // In reducedMotion mode, once inertia settles, idle drift stays strictly off
  assert.equal(stepPreviewOrbit(orbit, 0.05, { reducedMotion: true }), false);

  // In normal motion mode, idle drift pauses for IDLE_RESUME_DELAY then gently orbits
  const normalOrbit = createInitialOrbitState(1);
  normalOrbit.idlePauseRemaining = 0.04;
  assert.equal(stepPreviewOrbit(normalOrbit, 0.02, { reducedMotion: false }), false);
  assert.equal(stepPreviewOrbit(normalOrbit, 0.03, { reducedMotion: false }), false);
  const yawBeforeDrift = normalOrbit.yaw;
  assert.equal(stepPreviewOrbit(normalOrbit, 0.03, { reducedMotion: false }), true);
  assert.notEqual(normalOrbit.yaw, yawBeforeDrift);

  // All 4 initial card yaw offsets stay inside a clear front-3/4 sweet spot (never sideways-occluded)
  for (let i = 0; i < 4; i++) {
    const init = createInitialOrbitState(i);
    assert.ok(
      init.yaw >= 0.3 && init.yaw <= 0.6,
      `Card ${i} initial yaw ${init.yaw} should stay in front-3/4 range [0.3, 0.6]`,
    );
  }
});

test('Board style horizontal carousel targets and active index round-trip monotonically across 320px..1023px', () => {
  // Simulate track clientWidth & cardWidth matching BoardStyleShowcase responsive widths
  const layouts: Array<[string, number, number]> = [
    ['Slide Over 320', 252, 207],
    ['iPhone Portrait 393', 325, 266],
    ['sm 640', 548, 300],
    ['iPad Portrait 768', 684, 328],
    ['iPhone Landscape 852', 768, 328],
    ['Narrow Desktop 960', 876, 328],
    ['Max Carousel 1023', 923, 328],
  ];
  const gap = 12;
  const pad = 2;

  for (const [label, clientW, cardW] of layouts) {
    const cards = Array.from({ length: 4 }, (_, i) => ({
      offsetLeft: pad + i * (cardW + gap),
      offsetWidth: cardW,
    }));
    const scrollW = pad * 2 + 4 * cardW + 3 * gap;
    const targets = cards.map((c) => computeCarouselScrollTarget(c, clientW, scrollW));

    for (let i = 1; i < targets.length; i++) {
      assert.ok(
        targets[i] > targets[i - 1] + 20,
        `${label}: expected strictly increasing carousel stops (>20px apart), got ${JSON.stringify(targets)}`,
      );
    }
    for (let i = 0; i < targets.length; i++) {
      const resolved = resolveCarouselActiveIndex(cards, targets[i], clientW, scrollW);
      assert.equal(
        resolved,
        i,
        `${label}: target[${i}]=${targets[i]} should resolve back to slide ${i}, got ${resolved}`,
      );
    }
  }

  // Degenerate / desktop grid (no horizontal overflow) and NaN inputs fail safely to 0
  assert.equal(computeCarouselScrollTarget({ offsetLeft: Number.NaN, offsetWidth: 200 }, 500, 1000), 0);
  assert.equal(computeCarouselScrollTarget({ offsetLeft: 200, offsetWidth: 200 }, 1000, 850), 0);
  assert.equal(resolveCarouselActiveIndex([], 120, 400, 1000), 0);
  assert.equal(resolveCarouselActiveIndex([{ offsetLeft: 0, offsetWidth: 200 }], Number.NaN, 400, 1000), 0);
});

console.log(`\nGame engine unit tests: ${passed} passed, 0 failed.`);
