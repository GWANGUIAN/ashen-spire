// Settings and the meta-progression, kept in localStorage.

export interface Settings {
  sfx: number;
  music: number;
  shake: number; // 0..1
  flashes: boolean;
  damageNumbers: boolean;
}

export interface Meta {
  shards: number;
  unlocked: string[]; // unlock ids
  runs: number;
  wins: number;
  bestDepth: number;
  bestTime: number; // seconds, 0 if never won
}

export interface SaveData {
  v: 1;
  settings: Settings;
  meta: Meta;
}

const KEY = "ashen-spire.save.v1";

export const defaultSave = (): SaveData => ({
  v: 1,
  settings: { sfx: 0.7, music: 0.45, shake: 1, flashes: true, damageNumbers: true },
  meta: { shards: 0, unlocked: [], runs: 0, wins: 0, bestDepth: 0, bestTime: 0 },
});

export function load(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultSave();
    const d = JSON.parse(raw);
    const def = defaultSave();
    return { v: 1, settings: { ...def.settings, ...d.settings }, meta: { ...def.meta, ...d.meta } };
  } catch {
    return defaultSave();
  }
}

export function store(d: SaveData) {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    /* private mode */
  }
}
