// Usage stats rules shared by the game, which records what players do
// (src/track.ts), the Worker, which stores it and adds it up
// (worker/stats.ts), and the stats page (src/stats.ts). Kept free of DOM code
// for that reason.

/**
 * What the game records, and what each event carries:
 * - visit: the app was opened. `entry` says how (the menu, a battle link or a challenge link), `first` whether it is this browser's first time.
 * - load: the body finished loading (`ok`), after `ms`.
 * - round_start, round_end, round_quit: a round was started, finished, or left before its end (closing the app counts; a battle's end is recorded by src/battle-ui.ts).
 *   They carry the round's `mode`, `system`, `level` and `play`, and all but Explore and Practice their `length` ("10", "20" or "all"); an end has its `score` and `max` (and `place` in a battle),
 *   a quit how many questions were `asked`, and both how long it took in `seconds`. Leaving Explore or Practice ends it (ENDLESS_MODES); Practice's end says how many questions were `asked`.
 * - question: one question of a round, answered or not: the `structure`, its `outcome`, `points`, `misses` and `ms` to answer.
 *   In Practice, also the `kind` of question it was asked as: find, name or function.
 * - feature: a button or tool was used (`feature`, one of FEATURES), with the `mode` on screen and sometimes a `detail`.
 * - tutorial: How to play: `action` start, step (reached `step`), skip (at `step`) or finish.
 */
export const EVENTS = ['visit', 'load', 'round_start', 'round_end', 'round_quit', 'question', 'feature', 'tutorial'] as const;
export type EventName = (typeof EVENTS)[number];

/**
 * Modes with no end to reach: leaving one ends it and records its round_end.
 * The stats don't count them among the rounds finished.
 */
export const ENDLESS_MODES: readonly string[] = ['explore', 'practice'];

/** How a round is played. */
export type PlayKind = 'solo' | 'challenge' | 'battle';
export const PLAY_LABELS: Record<PlayKind, string> = { solo: 'Solo', challenge: 'Challenge', battle: 'Battle' };

/** How a question ended: right, out of tries, Show me, or the battle's time ran out. */
export type QuestionOutcome = 'right' | 'missed' | 'shown' | 'timeout';

/** The buttons and tools whose use is counted, as the stats page names them. */
export const FEATURES = {
  peel: 'Peel',
  restore: 'Put back',
  undo: 'Undo (peel)',
  layer: 'Layers (switched)',
  whole_body: 'Whole body',
  isolate: 'Isolate',
  hide: 'Hide',
  find: 'Find (opened)',
  find_pick: 'Find (picked a result)',
  show_me: 'Show me',
  summary_part: 'Summary: tapped a structure',
  play_again: 'Play again',
  menu_options: 'Menu: opened the round options (phone)',
  high_scores: 'High scores (menu)',
  scores_filter: 'High scores filter',
  scores_all: 'High scores: Show all',
  score_submit: 'Submitted a high score',
  challenge_share: 'Challenge a friend',
  challenge_open: 'Opened a challenge link',
  challenge_accept: 'Accepted a challenge',
  battle_create: 'Created a battle',
  battle_join: 'Joined a battle',
  battle_start: 'Started a battle (host)',
  battle_leave: 'Left a battle',
  rematch: 'Rematch',
  install_offered: 'Install offered',
  install_click: 'Install the app (tapped)',
  installed: 'Installed the app',
} as const;
export type FeatureId = keyof typeof FEATURES;

export type Device = 'phone' | 'tablet' | 'desktop';
export const DEVICES: Device[] = ['phone', 'tablet', 'desktop'];

export type Props = Record<string, string | number | boolean>;

export interface TrackedEvent {
  name: EventName;
  /** When it happened, in ms since the epoch, by the player's clock. */
  at: number;
  props: Props;
}

/** What the game sends to /api/events: a few events, and who and what sent them. */
export interface Batch {
  /** A random id kept in the browser: the same for every visit from it. No name, no IP. */
  player: string;
  /** A random id for one opening of the app. */
  session: string;
  device: Device;
  /** Opened as an installed app rather than in a browser tab. */
  installed: boolean;
  events: TrackedEvent[];
}

export const MAX_EVENTS_PER_BATCH = 50;
const MAX_PROPS = 12;
const MAX_TEXT = 80;
/** Queued events older than this, kept offline, are dropped when they reach the server. */
export const MAX_EVENT_AGE_MS = 30 * 86_400_000;

const ID = /^[a-z0-9]{8,32}$/;

/** A random id for a player or a session. */
export function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 20);
}

function cleanProps(raw: unknown): Props | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: Props = {};
  for (const [key, value] of Object.entries(raw).slice(0, MAX_PROPS)) {
    if (!/^[a-z_]{1,20}$/.test(key)) continue;
    if (typeof value === 'string') out[key] = value.slice(0, MAX_TEXT);
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    else if (typeof value === 'boolean') out[key] = value;
  }
  return out;
}

/**
 * Checks a batch from a request: null unless it is shaped as the game sends
 * it. Events with an unknown name or feature are dropped, and times are held
 * to the last MAX_EVENT_AGE_MS before `now`, so a wrong clock can't put an
 * event in the future. It keeps out junk, not lies: anyone can post events.
 */
export function parseBatch(body: unknown, now: number): Batch | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (typeof b.player !== 'string' || !ID.test(b.player) || typeof b.session !== 'string' || !ID.test(b.session)) return null;
  if (!DEVICES.includes(b.device as Device) || typeof b.installed !== 'boolean' || !Array.isArray(b.events)) return null;
  if (b.events.length > MAX_EVENTS_PER_BATCH) return null;
  const events: TrackedEvent[] = [];
  for (const raw of b.events as unknown[]) {
    const e = raw as Record<string, unknown> | null;
    if (!e || !EVENTS.includes(e.name as EventName) || typeof e.at !== 'number' || !Number.isFinite(e.at)) continue;
    if (e.at < now - MAX_EVENT_AGE_MS) continue;
    const props = cleanProps(e.props ?? {});
    if (!props) continue;
    if (e.name === 'feature' && !(typeof props.feature === 'string' && props.feature in FEATURES)) continue;
    events.push({ name: e.name as EventName, at: Math.min(Math.round(e.at), now), props });
  }
  return { player: b.player, session: b.session, device: b.device as Device, installed: b.installed, events };
}

/** The periods the stats page offers, in days; 0 is all time. */
export const RANGES = [7, 30, 90, 365, 0] as const;
export type Range = (typeof RANGES)[number];
export const RANGE_LABELS: Record<Range, string> = { 7: '7 days', 30: '30 days', 90: '90 days', 365: 'A year', 0: 'All time' };

/** A count of something, and how many players it came from. */
export interface Count {
  key: string;
  count: number;
  players: number;
}

/** The rounds of one kind (a mode, a system, a level or a way to play) over the period. */
export interface RoundStats {
  key: string;
  started: number;
  finished: number;
  quit: number;
  players: number;
  /** The average share of the most a round could score, over finished rounds; null when none has a score. */
  avgShare: number | null;
  flawless: number;
  /** How long a finished round took on average, or, in Explore, a visit to it. */
  avgSeconds: number | null;
  /** How many questions a quit round had asked, on average. */
  avgAskedAtQuit: number | null;
}

export interface QuestionStats {
  structure: string;
  mode: string;
  asked: number;
  /** Right the first time. */
  firstTry: number;
  right: number;
  shown: number;
  avgMs: number | null;
}

/** What /api/stats answers: everything the stats page shows for a period. */
export interface Report {
  from: number;
  to: number;
  /** The viewer's offset from UTC, in minutes, that days and hours are counted in. */
  tz: number;
  totals: {
    players: number;
    newPlayers: number;
    /** Players who were here on two days or more of the period. */
    returning: number;
    sessions: number;
    avgSessionSeconds: number | null;
    roundsStarted: number;
    roundsFinished: number;
    questions: number;
    events: number;
  };
  /** One row a day: the day as ms since the epoch at its local midnight. */
  daily: { day: number; players: number; newPlayers: number; sessions: number; rounds: number; finished: number }[];
  /** Sessions started in each hour of the day, local time. */
  hours: { hour: number; sessions: number }[];
  modes: RoundStats[];
  systems: RoundStats[];
  levels: RoundStats[];
  /** How many questions rounds asked: "10", "20" or "all". */
  lengths: RoundStats[];
  plays: RoundStats[];
  /** Mode, system, level and length together, most played first: "find:skeleton:1", "find:skeleton:1:20". */
  rounds: RoundStats[];
  features: Count[];
  /** The layers switched, by "layer:on" and "layer:off". */
  layers: Count[];
  hardest: QuestionStats[];
  easiest: QuestionStats[];
  /** Each level's questions together: how often right the first time. */
  questionLevels: { key: string; asked: number; firstTry: number; shown: number }[];
  tutorial: { started: number; finished: number; steps: { step: string; reached: number; skipped: number }[] };
  devices: Count[];
  installed: Count[];
  countries: Count[];
  entries: Count[];
  load: { count: number; failed: number; avgMs: number | null; buckets: { key: string; count: number }[] };
}
