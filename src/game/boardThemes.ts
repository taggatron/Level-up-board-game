export type BoardThemeId =
  | 'sunlit_wood'
  | 'classic_wood'
  | 'toybox_bright'
  | 'obsidian_glass';

export interface BoardThemeDefinition {
  id: BoardThemeId;
  name: string;
  shortName: string;
  subtitle: string;
  unlockPoints: number;
  isLight: boolean;
  swatchBg: string;
  swatchAccent: string;
  swatchSurface: string;
}

export const BOARD_THEMES: readonly BoardThemeDefinition[] = [
  {
    id: 'sunlit_wood',
    name: 'Boutique Tabletop',
    shortName: 'Boutique',
    subtitle: 'Sunlit walnut, satin stairs & brass',
    unlockPoints: 0,
    isLight: true,
    swatchBg: 'linear-gradient(135deg, #DDE8EE 0%, #EFECE4 55%, #FAF6ED 100%)',
    swatchAccent: '#4EA89E',
    swatchSurface: '#5C311E',
  },
  {
    id: 'classic_wood',
    name: 'Evening Walnut',
    shortName: 'Walnut',
    subtitle: 'Pendant-lit walnut & satin wood',
    unlockPoints: 0,
    isLight: false,
    swatchBg: 'linear-gradient(135deg, #0E131B 0%, #1C232E 58%, #3B2D1F 100%)',
    swatchAccent: '#C8A24A',
    swatchSurface: '#4B2616',
  },
  {
    id: 'toybox_bright',
    name: 'Crisp Toybox',
    shortName: 'Toybox',
    subtitle: 'Soft-touch matte & bright studio',
    unlockPoints: 100,
    isLight: true,
    swatchBg: 'linear-gradient(135deg, #C9DBF2 0%, #E3EEF9 55%, #F4F7FC 100%)',
    swatchAccent: '#4ECDC4',
    swatchSurface: '#FFE66D',
  },
  {
    id: 'obsidian_glass',
    name: 'Neo-Lounge Glass',
    shortName: 'Obsidian',
    subtitle: 'Smoked glass, cyan LED & frosted acrylic',
    unlockPoints: 200,
    isLight: false,
    swatchBg: 'linear-gradient(135deg, #090D14 0%, #121A26 55%, #2B2118 100%)',
    swatchAccent: '#4DEEEA',
    swatchSurface: '#0E1520',
  },
] as const;

export const REWARD_POINTS = {
  CORRECT_ANSWER: 25,
  BONUS_EARNED: 15,
  BONUS_USED: 10,
  MATCH_WIN: 100,
  MATCH_COMPLETE: 30,
} as const;

export interface PlayerRewardsState {
  points: number;
  selectedBoard: BoardThemeId;
}

const STORAGE_KEY = 'tiered_tactics_rewards_v1';
const LEGACY_THEME_KEY = 'tiered_tactics_arena_theme_v1';

const DEFAULT_REWARDS: PlayerRewardsState = {
  points: 0,
  selectedBoard: 'sunlit_wood',
};

function isValidBoardId(value: unknown): value is BoardThemeId {
  return BOARD_THEMES.some((b) => b.id === value);
}

export function getBoardThemeDef(boardId?: BoardThemeId): BoardThemeDefinition {
  const found = BOARD_THEMES.find((b) => b.id === boardId);
  return found ?? BOARD_THEMES[0];
}

export function getUnlockedBoardIds(points: number): BoardThemeId[] {
  const safePoints = Number.isFinite(points) ? Math.max(0, points) : 0;
  return BOARD_THEMES.filter((b) => safePoints >= b.unlockPoints).map((b) => b.id);
}

export function isBoardUnlocked(boardId: BoardThemeId, points: number): boolean {
  const def = getBoardThemeDef(boardId);
  const safePoints = Number.isFinite(points) ? Math.max(0, points) : 0;
  return safePoints >= def.unlockPoints;
}

export function getNextLockedBoard(points: number): BoardThemeDefinition | null {
  const safePoints = Number.isFinite(points) ? Math.max(0, points) : 0;
  return BOARD_THEMES.find((b) => safePoints < b.unlockPoints) ?? null;
}

export function awardRewardPoints(
  state: PlayerRewardsState,
  delta: number,
): { nextState: PlayerRewardsState; newlyUnlocked: BoardThemeDefinition[] } {
  const prevPoints = Number.isFinite(state.points) ? Math.max(0, Math.floor(state.points)) : 0;
  const add = Number.isFinite(delta) ? Math.max(0, Math.floor(delta)) : 0;
  const nextPoints = prevPoints + add;

  const newlyUnlocked = BOARD_THEMES.filter(
    (b) => prevPoints < b.unlockPoints && nextPoints >= b.unlockPoints,
  );

  const selectedBoard = isBoardUnlocked(state.selectedBoard, nextPoints)
    ? state.selectedBoard
    : 'sunlit_wood';

  return {
    nextState: { points: nextPoints, selectedBoard },
    newlyUnlocked,
  };
}

export function selectBoardTheme(
  state: PlayerRewardsState,
  boardId: BoardThemeId,
): PlayerRewardsState {
  if (!isValidBoardId(boardId) || !isBoardUnlocked(boardId, state.points)) {
    return state;
  }
  return { ...state, selectedBoard: boardId };
}

export function loadPlayerRewards(): PlayerRewardsState {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_REWARDS };
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const legacy = window.localStorage.getItem(LEGACY_THEME_KEY);
      if (legacy === 'dark') {
        return { points: 0, selectedBoard: 'classic_wood' };
      }
      return { ...DEFAULT_REWARDS };
    }
    const parsed = JSON.parse(raw) as Partial<PlayerRewardsState>;
    const points =
      typeof parsed.points === 'number' && Number.isFinite(parsed.points)
        ? Math.max(0, Math.floor(parsed.points))
        : 0;
    const candidate = isValidBoardId(parsed.selectedBoard) ? parsed.selectedBoard : 'sunlit_wood';
    const selectedBoard = isBoardUnlocked(candidate, points) ? candidate : 'sunlit_wood';
    return { points, selectedBoard };
  } catch {
    return { ...DEFAULT_REWARDS };
  }
}

export function savePlayerRewards(state: PlayerRewardsState): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const safePoints = Number.isFinite(state.points) ? Math.max(0, Math.floor(state.points)) : 0;
    const safeBoard = isBoardUnlocked(state.selectedBoard, safePoints)
      ? state.selectedBoard
      : 'sunlit_wood';
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ points: safePoints, selectedBoard: safeBoard }),
    );
  } catch {
    // ignore storage errors
  }
}

export function resetPlayerRewards(): PlayerRewardsState {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_THEME_KEY);
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_REWARDS };
}
