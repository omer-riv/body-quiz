// Usage stats in the Worker: /api/events stores what the game records
// (src/track.ts) in D1, and /api/stats adds it up for the stats page
// (stats.html), for whoever has the password. The rules both sides share are
// in src/analytics.ts.
import { ENDLESS_MODES, RANGES, parseBatch, type Count, type QuestionStats, type Range, type Report, type RoundStats } from '../src/analytics';
import type { D1Database } from './index';

const DAY = 86_400_000;

// Created on first use, like the scores table. props is the event's JSON.
// device, installed and country are the sender's, from the batch and from
// Cloudflare; no IP address is kept.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    player TEXT NOT NULL,
    session TEXT NOT NULL,
    name TEXT NOT NULL,
    props TEXT NOT NULL,
    device TEXT NOT NULL,
    installed INTEGER NOT NULL,
    country TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS events_by_name ON events (name, at)',
  'CREATE INDEX IF NOT EXISTS events_by_time ON events (at)',
  'CREATE INDEX IF NOT EXISTS events_by_player ON events (player, at)',
];
const schemaReady = new WeakMap<D1Database, Promise<unknown>>();

export function ensureStatsSchema(db: D1Database): Promise<unknown> {
  let ready = schemaReady.get(db);
  if (!ready) {
    ready = db.batch(SCHEMA.map((sql) => db.prepare(sql))).catch((err: unknown) => {
      schemaReady.delete(db);
      throw err;
    });
    schemaReady.set(db, ready);
  }
  return ready;
}

/** Stores a batch of events; false when it isn't one the game could send. */
export async function storeEvents(db: D1Database, body: unknown, country: string | null, now: number): Promise<boolean> {
  const batch = parseBatch(body, now);
  if (!batch) return false;
  if (!batch.events.length) return true;
  await ensureStatsSchema(db);
  const insert = 'INSERT INTO events (at, player, session, name, props, device, installed, country) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)';
  await db.batch(
    batch.events.map((e) =>
      db.prepare(insert).bind(e.at, batch.player, batch.session, e.name, JSON.stringify(e.props), batch.device, batch.installed ? 1 : 0, country),
    ),
  );
  return true;
}

/** Whether the request carries the stats password, as `Authorization: Bearer …`. Compared by hash, so in constant time. */
export async function authorized(request: Request, password: string | undefined): Promise<boolean> {
  const given = /^Bearer (.+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!password || !given) return false;
  const digest = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  const [a, b] = await Promise.all([digest(given), digest(password)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** The period and time zone the stats page asks for; null when they aren't ones it offers. */
export function parseRange(params: URLSearchParams): { days: Range; tz: number } | null {
  const days = Number(params.get('days') ?? '30') as Range;
  const tz = Number(params.get('tz') ?? '0');
  if (!RANGES.includes(days) || !Number.isInteger(tz) || Math.abs(tz) > 14 * 60) return null;
  return { days, tz };
}

// A prop of the event's JSON.
const p = (key: string) => `json_extract(props, '$.${key}')`;
// Rounds that can be finished: not Explore or Practice, which go on until they are left.
const FINISHABLE = `${p('mode')} NOT IN (${ENDLESS_MODES.map((m) => `'${m}'`).join(', ')})`;
// ?1 and ?2 are the period, ?3 the time zone in ms.
const IN_RANGE = 'at >= ?1 AND at < ?2';
// CAST: D1 may bind numbers as REAL, and a day must be a whole number.
const LOCAL_DAY = 'CAST((at + ?3) / 86400000 AS INTEGER)';

function roundSql(key: string, where = '1', limit = 100): string {
  return `
    SELECT ${key} AS key,
      SUM(name = 'round_start') AS started,
      SUM(name = 'round_end' AND ${FINISHABLE}) AS finished,
      SUM(name = 'round_quit') AS quit,
      COUNT(DISTINCT CASE WHEN name = 'round_start' THEN player END) AS players,
      AVG(CASE WHEN name = 'round_end' AND ${p('max')} > 0 THEN CAST(${p('score')} AS REAL) / ${p('max')} END) AS avgShare,
      COALESCE(SUM(name = 'round_end' AND ${p('flawless')} = 1), 0) AS flawless,
      AVG(CASE WHEN name = 'round_end' THEN ${p('seconds')} END) AS avgSeconds,
      AVG(CASE WHEN name = 'round_quit' THEN ${p('asked')} END) AS avgAskedAtQuit
    FROM events
    WHERE name IN ('round_start', 'round_end', 'round_quit') AND ${IN_RANGE} AND ${key} IS NOT NULL AND ${where}
    GROUP BY key ORDER BY started DESC, key LIMIT ${limit}`;
}

const countSql = (key: string, where: string, limit = 50) => `
  SELECT ${key} AS key, COUNT(*) AS count, COUNT(DISTINCT player) AS players
  FROM events WHERE ${where} AND ${IN_RANGE} AND ${key} IS NOT NULL
  GROUP BY key ORDER BY players DESC, count DESC, key LIMIT ${limit}`;

/** A question needs this many askings before it counts among the hardest or easiest. */
export const MIN_ASKED = 3;
const questionSql = (order: 'ASC' | 'DESC') => `
  SELECT ${p('structure')} AS structure, ${p('mode')} AS mode, COUNT(*) AS asked,
    SUM(${p('outcome')} = 'right' AND ${p('misses')} = 0) AS firstTry,
    SUM(${p('outcome')} = 'right') AS answered,
    SUM(${p('outcome')} = 'shown') AS shown,
    AVG(CASE WHEN ${p('outcome')} = 'right' THEN ${p('ms')} END) AS avgMs
  FROM events WHERE name = 'question' AND ${IN_RANGE} AND ${p('structure')} IS NOT NULL
  GROUP BY structure, mode HAVING asked >= ${MIN_ASKED}
  ORDER BY CAST(firstTry AS REAL) / asked ${order}, asked DESC, structure LIMIT 15`;

// Rounds recorded before there was a choice of length carry none: they were rounds of 10.
const LENGTH = `COALESCE(${p('length')}, '10')`;

const FIRSTS = 'SELECT player, MIN(at) AS first FROM events GROUP BY player';

/** Every statement of the report, in the order report() reads them. */
const QUERIES = {
  totals: `SELECT COUNT(DISTINCT player) AS players, COUNT(DISTINCT session) AS sessions, COUNT(*) AS events,
      COALESCE(SUM(name = 'round_start'), 0) AS roundsStarted, COALESCE(SUM(name = 'round_end' AND ${FINISHABLE}), 0) AS roundsFinished,
      COALESCE(SUM(name = 'question'), 0) AS questions, MIN(at) AS first
    FROM events WHERE ${IN_RANGE}`,
  newPlayers: `SELECT COUNT(*) AS n FROM (${FIRSTS}) WHERE first >= ?1 AND first < ?2`,
  returning: `SELECT COUNT(*) AS n FROM (SELECT player FROM events WHERE ${IN_RANGE} GROUP BY player HAVING COUNT(DISTINCT ${LOCAL_DAY}) >= 2)`,
  sessionLength: `SELECT AVG(seconds) AS avg FROM (SELECT (MAX(at) - MIN(at)) / 1000.0 AS seconds FROM events WHERE ${IN_RANGE} GROUP BY session)`,
  daily: `SELECT ${LOCAL_DAY} AS d, COUNT(DISTINCT player) AS players, COUNT(DISTINCT session) AS sessions,
      SUM(name = 'round_start') AS rounds, SUM(name = 'round_end' AND ${FINISHABLE}) AS finished
    FROM events WHERE ${IN_RANGE} GROUP BY d`,
  dailyNew: `SELECT CAST((first + ?3) / 86400000 AS INTEGER) AS d, COUNT(*) AS n FROM (${FIRSTS}) WHERE first >= ?1 AND first < ?2 GROUP BY d`,
  hours: `SELECT CAST((((at + ?3) % 86400000 + 86400000) % 86400000) / 3600000 AS INTEGER) AS hour, COUNT(*) AS sessions
    FROM events WHERE name = 'visit' AND ${IN_RANGE} GROUP BY hour`,
  modes: roundSql(p('mode')),
  // Explore and Practice are only in modes: they have no end to finish, and Explore no system to speak of, since anything can be tapped.
  systems: roundSql(p('system'), FINISHABLE),
  levels: roundSql(`CAST(${p('level')} AS TEXT)`, FINISHABLE),
  lengths: roundSql(LENGTH, FINISHABLE),
  plays: roundSql(p('play'), FINISHABLE),
  // Spelled as the high-score categories are: no length for a round of 10.
  rounds: roundSql(
    `${p('mode')} || ':' || ${p('system')} || ':' || ${p('level')} || CASE ${LENGTH} WHEN '10' THEN '' ELSE ':' || ${LENGTH} END`,
    FINISHABLE,
    20,
  ),
  features: countSql(p('feature'), "name = 'feature'"),
  layers: countSql(p('detail'), `name = 'feature' AND ${p('feature')} = 'layer'`),
  hardest: questionSql('ASC'),
  easiest: questionSql('DESC'),
  questionLevels: `SELECT ${p('mode')} || ':' || ${p('level')} AS key, COUNT(*) AS asked,
      SUM(${p('outcome')} = 'right' AND ${p('misses')} = 0) AS firstTry, SUM(${p('outcome')} = 'shown') AS shown
    FROM events WHERE name = 'question' AND ${IN_RANGE} GROUP BY key HAVING key IS NOT NULL ORDER BY key`,
  tutorial: `SELECT ${p('action')} AS action, ${p('step')} AS step, COUNT(DISTINCT player) AS players
    FROM events WHERE name = 'tutorial' AND ${IN_RANGE} GROUP BY action, step`,
  devices: countSql('device', "name = 'visit'"),
  installed: countSql("CASE installed WHEN 1 THEN 'app' ELSE 'browser' END", "name = 'visit'"),
  countries: countSql("COALESCE(country, '??')", "name = 'visit'", 15),
  entries: countSql(p('entry'), "name = 'visit'"),
  load: `SELECT COUNT(*) AS count, COALESCE(SUM(${p('ok')} = 0), 0) AS failed, AVG(CASE WHEN ${p('ok')} = 1 THEN ${p('ms')} END) AS avgMs,
      COALESCE(SUM(${p('ok')} = 1 AND ${p('ms')} < 2000), 0) AS b1, COALESCE(SUM(${p('ok')} = 1 AND ${p('ms')} >= 2000 AND ${p('ms')} < 5000), 0) AS b2,
      COALESCE(SUM(${p('ok')} = 1 AND ${p('ms')} >= 5000 AND ${p('ms')} < 10000), 0) AS b3, COALESCE(SUM(${p('ok')} = 1 AND ${p('ms')} >= 10000), 0) AS b4
    FROM events WHERE name = 'load' AND ${IN_RANGE}`,
};
type QueryName = keyof typeof QUERIES;

/** Everything the stats page shows, for the last `days` days (today included, in the viewer's time zone `tz`), or all time. */
export async function report(db: D1Database, days: Range, tz: number, now: number): Promise<Report> {
  await ensureStatsSchema(db);
  const tzMs = tz * 60_000;
  const today = Math.floor((now + tzMs) / DAY);
  const from = days ? (today - days + 1) * DAY - tzMs : 0;
  const to = now + 1;
  const names = Object.keys(QUERIES) as QueryName[];
  // Each statement gets only the values it uses: D1 refuses more.
  const args = [from, to, tzMs];
  const bind = (sql: string) => args.slice(0, Math.max(0, ...[...sql.matchAll(/\?(\d)/g)].map((m) => Number(m[1]))));
  const results = await db.batch<Record<string, unknown>>(names.map((n) => db.prepare(QUERIES[n]).bind(...bind(QUERIES[n]))));
  const rows = Object.fromEntries(names.map((n, i) => [n, results[i].results])) as Record<QueryName, Record<string, unknown>[]>;
  const num = (v: unknown) => Number(v ?? 0);
  const orNull = (v: unknown) => (v == null ? null : Number(v));

  const totals = rows.totals[0] ?? {};
  // Every day of the period, quiet ones too; all time starts on the first day anything happened.
  const firstDay = days ? today - days + 1 : totals.first == null ? today : Math.floor((num(totals.first) + tzMs) / DAY);
  const byDay = new Map(rows.daily.map((r) => [num(r.d), r]));
  const newByDay = new Map(rows.dailyNew.map((r) => [num(r.d), num(r.n)]));
  const daily: Report['daily'] = [];
  for (let d = firstDay; d <= today; d++) {
    const r = byDay.get(d);
    daily.push({ day: d * DAY - tzMs, players: num(r?.players), newPlayers: newByDay.get(d) ?? 0, sessions: num(r?.sessions), rounds: num(r?.rounds), finished: num(r?.finished) });
  }
  const hourly = new Map(rows.hours.map((r) => [num(r.hour), num(r.sessions)]));

  const round = (r: Record<string, unknown>): RoundStats => ({
    key: String(r.key),
    started: num(r.started),
    finished: num(r.finished),
    quit: num(r.quit),
    players: num(r.players),
    avgShare: orNull(r.avgShare),
    flawless: num(r.flawless),
    avgSeconds: orNull(r.avgSeconds),
    avgAskedAtQuit: orNull(r.avgAskedAtQuit),
  });
  const count = (r: Record<string, unknown>): Count => ({ key: String(r.key), count: num(r.count), players: num(r.players) });
  const question = (r: Record<string, unknown>): QuestionStats => ({
    structure: String(r.structure),
    mode: String(r.mode),
    asked: num(r.asked),
    firstTry: num(r.firstTry),
    right: num(r.answered),
    shown: num(r.shown),
    avgMs: orNull(r.avgMs),
  });

  const tutorial: Report['tutorial'] = { started: 0, finished: 0, steps: [] };
  const steps = new Map<string, { step: string; reached: number; skipped: number }>();
  for (const r of rows.tutorial) {
    const n = num(r.players);
    if (r.action === 'start') tutorial.started += n;
    else if (r.action === 'finish') tutorial.finished += n;
    else if ((r.action === 'step' || r.action === 'skip') && typeof r.step === 'string') {
      const s = steps.get(r.step) ?? { step: r.step, reached: 0, skipped: 0 };
      if (r.action === 'step') s.reached += n;
      else s.skipped += n;
      steps.set(r.step, s);
    }
  }
  tutorial.steps = [...steps.values()];

  const load = rows.load[0] ?? {};
  return {
    from: days ? from : daily[0].day,
    to: now,
    tz,
    totals: {
      players: num(totals.players),
      newPlayers: num(rows.newPlayers[0]?.n),
      returning: num(rows.returning[0]?.n),
      sessions: num(totals.sessions),
      avgSessionSeconds: orNull(rows.sessionLength[0]?.avg),
      roundsStarted: num(totals.roundsStarted),
      roundsFinished: num(totals.roundsFinished),
      questions: num(totals.questions),
      events: num(totals.events),
    },
    daily,
    hours: Array.from({ length: 24 }, (_, hour) => ({ hour, sessions: hourly.get(hour) ?? 0 })),
    modes: rows.modes.map(round),
    systems: rows.systems.map(round),
    levels: rows.levels.map(round),
    lengths: rows.lengths.map(round),
    plays: rows.plays.map(round),
    rounds: rows.rounds.map(round),
    features: rows.features.map(count),
    layers: rows.layers.map(count),
    hardest: rows.hardest.map(question),
    easiest: rows.easiest.map(question),
    questionLevels: rows.questionLevels.map((r) => ({ key: String(r.key), asked: num(r.asked), firstTry: num(r.firstTry), shown: num(r.shown) })),
    tutorial,
    devices: rows.devices.map(count),
    installed: rows.installed.map(count),
    countries: rows.countries.map(count),
    entries: rows.entries.map(count),
    load: {
      count: num(load.count),
      failed: num(load.failed),
      avgMs: orNull(load.avgMs),
      buckets: [
        { key: 'Under 2 s', count: num(load.b1) },
        { key: '2–5 s', count: num(load.b2) },
        { key: '5–10 s', count: num(load.b3) },
        { key: '10 s or more', count: num(load.b4) },
      ],
    },
  };
}
