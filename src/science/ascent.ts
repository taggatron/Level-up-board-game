export const ASCENT_KEY = 'tiered_tactics_science_ascent_v1';
export const SUMMIT = 7;
export const ISLANDS = ['physics', 'chemistry', 'biology', 'optics'] as const;
export type Island = typeof ISLANDS[number];
export type Climb = {
  level: number;
  // Keep the next puzzle independent of the level so boosts never skip questions.
  cursor: number;
  missed: boolean;
  power: 'ready' | 'active' | 'spent';
  charged: boolean;
  summits: number;
};
export type Expedition = Record<Island, Climb>;

export const POWERS = {
  physics: { title: 'Slingshot', detail: 'Jump three levels on your next correct launch.' },
  chemistry: { title: 'Set on Fire', detail: 'Climb two levels per correct answer for the rest of this climb.' },
  biology: { title: 'Cell Division', detail: 'Climb two levels on every second correct identification.' },
  optics: { title: 'Perfect Reflection', detail: 'Climb two levels when you aim correctly on your first try.' },
} as const;

export function freshClimb(previous?: Climb): Climb {
  return { level: 0, cursor: previous?.cursor ?? 0, missed: false, power: 'ready', charged: false, summits: previous?.summits ?? 0 };
}

export function activate(climb: Climb): Climb {
  if (climb.level === 0 || climb.level >= SUMMIT || climb.power !== 'ready') return climb;
  return { ...climb, power: 'active' };
}

export function climbAfterSuccess(island: Island, climb: Climb): Climb {
  if (climb.level >= SUMMIT) return climb;
  let step = 1;
  let power = climb.power;
  let charged = false;
  if (power === 'active') {
    switch (island) {
      case 'chemistry': step = 2; break;
      case 'physics': step = 3; power = 'spent'; break;
      case 'biology':
        step = climb.charged ? 2 : 1;
        charged = !climb.charged;
        break;
      case 'optics': step = climb.missed ? 1 : 2; break;
    }
  }
  const level = Math.min(SUMMIT, climb.level + step);
  return { level, power, charged, cursor: climb.cursor + 1, missed: false,
    summits: climb.summits + Number(level === SUMMIT) };
}

function validEntry(entry: unknown): entry is Climb {
  if (!entry || typeof entry !== 'object') return false;
  const c = entry as Climb;
  return [c.level, c.cursor, c.summits].every(n => Number.isSafeInteger(n) && n >= 0)
    && c.level <= SUMMIT && typeof c.missed === 'boolean' && typeof c.charged === 'boolean'
    && ['ready', 'active', 'spent'].includes(c.power) && (c.level > 0 || c.power === 'ready');
}

export function loadExpedition(): Expedition {
  let data: Partial<Expedition> | null = null;
  try { data = JSON.parse(localStorage.getItem(ASCENT_KEY) || '{}'); } catch { /* Private browsing */ }
  return Object.fromEntries(ISLANDS.map(id => {
    const entry = data?.[id];
    return [id, validEntry(entry) ? entry : freshClimb()];
  })) as Expedition;
}

export function saveExpedition(value: Expedition) {
  try { localStorage.setItem(ASCENT_KEY, JSON.stringify(value)); } catch { /* Continue in memory */ }
}
