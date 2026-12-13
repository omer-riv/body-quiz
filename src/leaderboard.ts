// Shared high-score rules, used by the game in the browser and by the Worker
// that stores scores (worker/index.ts). Kept free of DOM code for that reason.
import { MODE_NAMES, ROUND_LENGTH, maxPoints, type ModeId } from './game';
import { LEVEL_NAMES, SYSTEMS, SYSTEM_NAMES, type Level, type SystemId } from './structures';

export type Period = 'week' | 'month' | 'all';
export const PERIODS: Period[] = ['week', 'month', 'all'];
/** Entries shown per table. */
export const BOARD_SIZE = 10;
export const MAX_NAME_LENGTH = 20;

export interface Entry {
  id: number;
  name: string;
  score: number;
  /** When it was scored, in ms since the epoch. */
  at: number;
}

export type Boards = Record<Period, Entry[]>;

/** How the Show all list is ordered: newest first, or highest first. */
export type Order = 'date' | 'score';
export const ORDERS: Order[] = ['date', 'score'];
/** The most scores the Show all list holds, so an all-time list stays quick to load. */
export const ALL_LIMIT = 200;
/** A score in the Show all list, which holds every round kind's: it says which table it is on. */
export interface RoundEntry extends Entry {
  category: string;
}

/** What the server answers to a submitted score: the tables, and where the new score landed in each (1-based). */
export interface Placement {
  id: number;
  boards: Boards;
  ranks: Record<Period, number | null>;
}

/** A round's system: one of the body's, or all of them together. */
export type RoundSystem = SystemId | 'all';

/** Modes with a score. Explore has none. */
export const RANKED_MODES: ModeId[] = ['find', 'name', 'function'];
export const BOARD_SYSTEMS: RoundSystem[] = ['all', ...SYSTEMS];
/**
 * The systems a mode can be played on. Find by Function needs a clue for every
 * structure (CLUES in src/facts.ts), and only the brain's and the organs' have one.
 */
export const systemsFor = (mode: ModeId): RoundSystem[] => (mode === 'function' ? ['organs', 'brain'] : BOARD_SYSTEMS);
export const LEVELS: Level[] = [1, 2, 3];

/**
 * How many questions a round asks: 10, 20, or every structure of its system
 * at its level.
 */
export type RoundLength = 10 | 20 | 'all';
export const LENGTHS: RoundLength[] = [10, 20, 'all'];
export const LENGTH_NAMES: Record<`${RoundLength}`, string> = { 10: '10', 20: '20', all: 'All' };

/**
 * How many structures each system has at each level, by `system:level`: what
 * a round of All asks. The Worker can't count the model's structures itself,
 * so they are written down here; a test checks them against the model, and
 * fails when a rule in RULES changes one.
 */
const STRUCTURE_COUNTS: Record<string, number> = {
  'all:1': 53, 'skeleton:1': 17, 'muscles:1': 13, 'organs:1': 17, 'brain:1': 6,
  'all:2': 111, 'skeleton:2': 34, 'muscles:2': 33, 'organs:2': 32, 'brain:2': 12,
  'all:3': 361, 'skeleton:3': 59, 'muscles:3': 203, 'organs:3': 58, 'brain:3': 41,
};

export const structureCount = (system: RoundSystem, level: Level): number => STRUCTURE_COUNTS[`${system}:${level}`] ?? 0;

/**
 * The lengths that make different rounds on a system at a level. 20 is offered
 * only when there are more than 20 structures, and All when there are more
 * than 10, so no two lengths ask the same questions: Brain at Easy, with 6
 * structures, is played at 10 alone, and Brain at Medium, with 12, at 10 or All.
 */
export function lengthsFor(system: RoundSystem, level: Level): RoundLength[] {
  const n = structureCount(system, level);
  return LENGTHS.filter((l) => l === 10 || (l === 20 ? n > 20 : n > ROUND_LENGTH));
}

/** The length a round is played at: the one picked, or the nearest offered one that asks as many questions. */
export function fitLength(c: Pick<Category, 'system' | 'level' | 'length'>): RoundLength {
  const offered = lengthsFor(c.system, c.level);
  if (offered.includes(c.length)) return c.length;
  // 20 on a system with 20 or fewer structures is All; All or 20 on one with 10 or fewer is 10.
  return c.length === 20 && offered.includes('all') ? 'all' : 10;
}

/** How many questions a round asks. */
export function roundLength(c: Pick<Category, 'system' | 'level' | 'length'>): number {
  const n = structureCount(c.system, c.level);
  const length = fitLength(c);
  return length === 'all' ? n : Math.min(length, n);
}

export interface Category {
  mode: ModeId;
  system: RoundSystem;
  level: Level;
  length: RoundLength;
}

export const systemName = (system: RoundSystem) => (system === 'all' ? 'Everything' : SYSTEM_NAMES[system]);
/** How many questions a round asks, in words: "10 questions", "all 59 questions". */
export function questionsName(c: Pick<Category, 'system' | 'level' | 'length'>): string {
  const n = roundLength(c);
  return `${fitLength(c) === 'all' ? 'all ' : ''}${n} ${n === 1 ? 'question' : 'questions'}`;
}
/** A round kind, as the screens name it: "Find It · Skeleton · Easy · 10 questions". */
export const roundName = (c: Category) => `${MODE_NAMES[c.mode]} · ${systemName(c.system)} · ${LEVEL_NAMES[c.level]} · ${questionsName(c)}`;

/**
 * A round kind's id: "find:skeleton:1" for a round of 10, as before there was
 * a choice, and "find:skeleton:1:20" or "find:skeleton:1:all" for the longer
 * ones. The length is the one the round is played at (fitLength), so two
 * lengths that ask the same questions share a table.
 */
export function categoryOf(c: Category): string {
  const length = fitLength(c);
  return `${c.mode}:${c.system}:${c.level}${length === 10 ? '' : `:${length}`}`;
}

/** The table a round's score goes on, or null when the mode isn't ranked. */
export function categoryFor(s: Category): string | null {
  return RANKED_MODES.includes(s.mode) && systemsFor(s.mode).includes(s.system) ? categoryOf(s) : null;
}

/** The table the high scores screen opens on: the round picked in the menu, or Find It when that is Explore. */
export function scoresViewFor(s: Category): Category {
  const mode = RANKED_MODES.includes(s.mode) ? s.mode : 'find';
  const system = systemsFor(mode).includes(s.system) ? s.system : systemsFor(mode)[0];
  return { mode, system, level: s.level, length: fitLength({ system, level: s.level, length: s.length }) };
}

/** Reads a length as a link or a request gives it: "10", "20" or "all". */
export function parseLength(raw: unknown): RoundLength | null {
  return LENGTHS.find((l) => String(l) === String(raw)) ?? null;
}

/** Checks a category from a request; null unless it is one the game can produce, spelled as categoryOf spells it. */
export function parseCategory(category: string): Category | null {
  const parts = category.split(':');
  if (parts.length !== 3 && parts.length !== 4) return null;
  const [mode, system, lvl, len] = parts as [ModeId, RoundSystem, string, string | undefined];
  const level = Number(lvl) as Level;
  if (!RANKED_MODES.includes(mode) || !systemsFor(mode).includes(system) || !/^\d$/.test(lvl) || !LEVELS.includes(level)) return null;
  const length = len === undefined ? 10 : parseLength(len);
  if (length === null || (len !== undefined && length === 10)) return null;
  const c: Category = { mode, system, level, length };
  return categoryOf(c) === category ? c : null;
}

/**
 * The most a round can score: every question right the first time, with the
 * whole speed bonus. It keeps
 * out obvious junk, but it is not cheat protection: with names only and no
 * accounts, anyone can post any score a round could reach.
 */
export function maxScore(c: Category): number {
  return roundLength(c) * maxPoints(c.mode);
}

/** Tidies a typed name: no control characters, single spaces, at most MAX_NAME_LENGTH characters. */
export function cleanName(raw: string): string {
  const chars = [...raw.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim()];
  return chars.slice(0, MAX_NAME_LENGTH).join('').trim();
}

/** Names that differ only in case or width count as the same player. */
export const nameKey = (name: string) => cleanName(name).normalize('NFKC').toLocaleLowerCase('en');

/** Midnight UTC on the Monday of this week, or on the 1st of this month; 0 for all time. */
export function periodStart(period: Period, now: number): number {
  if (period === 'all') return 0;
  const d = new Date(now);
  if (period === 'month') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const daysSinceMonday = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - daysSinceMonday);
}

/** Whether a score would make a table: it isn't full yet, or the score beats its last entry. */
export function wouldPlace(board: Entry[], score: number): boolean {
  if (score <= 0) return false;
  return board.length < BOARD_SIZE || score > board[board.length - 1].score;
}
