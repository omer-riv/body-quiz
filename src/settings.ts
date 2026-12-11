// What the player has chosen, kept in the browser.
import type { ModeId } from './game';
import { categoryOf, parseLength, type Category, type RoundLength } from './leaderboard';
import type { Level, SystemId } from './structures';

export interface Settings {
  mode: ModeId;
  system: SystemId | 'all';
  level: Level;
  /** How many questions a round asks. */
  length: RoundLength;
}

const KEY = 'body-quiz:settings';
const DEFAULTS: Settings = { mode: 'find', system: 'all', level: 1, length: 10 };

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private windows may refuse; the game works without it.
  }
}

export function loadSettings(): Settings {
  const s = read(KEY, { ...DEFAULTS });
  return { ...s, length: parseLength(s.length) ?? DEFAULTS.length };
}
export function saveSettings(settings: Settings): void {
  write(KEY, settings);
}

const BEST = 'body-quiz:best';
/** A personal best is kept under its round's high-score category: "find:skeleton:1", "find:skeleton:1:20". */
export function bestKey(s: Category): string {
  return categoryOf(s);
}
export function bestScore(key: string): number {
  return read<Record<string, number>>(BEST, {})[key] ?? 0;
}
/** Records a score and says whether it is a new best. */
export function recordScore(key: string, score: number): boolean {
  const all = read<Record<string, number>>(BEST, {});
  if (score <= (all[key] ?? 0)) return false;
  write(BEST, { ...all, [key]: score });
  return true;
}

const TUTORIAL = 'body-quiz:tutorial';
/** Whether the player has had How to play: it starts by itself before their first round. */
export function tutorialSeen(): boolean {
  return read<{ seen?: boolean }>(TUTORIAL, {}).seen === true;
}
export function markTutorialSeen(): void {
  write(TUTORIAL, { seen: true });
}
