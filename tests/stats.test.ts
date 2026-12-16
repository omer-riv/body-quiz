// Usage stats: what the Worker accepts from the game, and the report it adds
// up, run against a real SQLite database standing in for D1.
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { FEATURES, MAX_EVENT_AGE_MS, parseBatch, randomId, type Batch, type Props } from '../src/analytics';
import { STEPS } from '../src/tutorial';
import worker, { type D1Database, type Env } from '../worker/index';
import { MIN_ASKED, authorized, parseRange, report, storeEvents } from '../worker/stats';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 9, 15, 0);

/** D1's API over an in-memory SQLite database: enough of it for the Worker. */
function fakeD1(): D1Database {
  const db = new DatabaseSync(':memory:');
  const statement = (sql: string, args: unknown[] = []) => {
    const run = () => db.prepare(sql).all(...(args as never[])) as Record<string, unknown>[];
    return {
      run,
      bind: (...values: unknown[]) => statement(sql, values),
      all: async <T>() => ({ results: run() as T[] }),
      first: async <T>() => (run()[0] ?? null) as T | null,
    };
  };
  return {
    prepare: (sql: string) => statement(sql),
    batch: async <T>(statements: unknown[]) => (statements as ReturnType<typeof statement>[]).map((s) => ({ results: s.run() as T[] })),
  } as unknown as D1Database;
}

const event = (name: string, props: Props = {}, at = NOW - 1000) => ({ name, at, props });
const batch = (events: ReturnType<typeof event>[], over: Partial<Batch> = {}) => ({
  player: 'player0001',
  session: 'session001',
  device: 'phone',
  installed: false,
  events,
  ...over,
});

describe('events from the game', () => {
  it('keep what the game sends', () => {
    const b = parseBatch(batch([event('round_start', { mode: 'find', system: 'all', level: 1, play: 'solo' })]), NOW);
    expect(b?.events).toEqual([event('round_start', { mode: 'find', system: 'all', level: 1, play: 'solo' })]);
  });

  it('turn away batches that aren’t shaped like the game’s', () => {
    expect(parseBatch(null, NOW)).toBeNull();
    expect(parseBatch(batch([], { player: 'x' }), NOW)).toBeNull();
    expect(parseBatch(batch([], { device: 'fridge' as never }), NOW)).toBeNull();
    expect(parseBatch(batch(Array.from({ length: 51 }, () => event('visit'))), NOW)).toBeNull();
  });

  it('drop unknown events and features, old events, and odd props, and keep times out of the future', () => {
    const b = parseBatch(
      batch([
        event('nope'),
        event('feature', { feature: 'teleport' }),
        event('visit', {}, NOW - MAX_EVENT_AGE_MS - 1),
        event('feature', { feature: 'peel', 'Bad-Key': 1, list: [1] as never, long: 'x'.repeat(200) }, NOW + DAY),
      ]),
      NOW,
    );
    expect(b?.events).toEqual([event('feature', { feature: 'peel', long: 'x'.repeat(80) }, NOW)]);
  });

  it('use ids the server accepts', () => {
    for (let i = 0; i < 20; i++) expect(parseBatch(batch([], { player: randomId(), session: randomId() }), NOW)).not.toBeNull();
  });

  it('name every feature for the stats page', () => {
    for (const label of Object.values(FEATURES)) expect(label.length).toBeGreaterThan(0);
  });
});

describe('the report', () => {
  async function seeded(): Promise<D1Database> {
    const db = fakeD1();
    const round = { mode: 'find', system: 'skeleton', level: 1, play: 'solo' };
    // A player on two days: a finished round, a feature, How to play.
    await storeEvents(
      db,
      batch([
        event('visit', { entry: 'menu', first: true }, NOW - 2 * DAY),
        event('load', { ok: true, ms: 3000 }, NOW - 2 * DAY),
        event('tutorial', { action: 'start', from: 'play' }, NOW - 2 * DAY),
        event('tutorial', { action: 'step', step: 'turn' }, NOW - 2 * DAY),
        event('tutorial', { action: 'skip', step: 'turn' }, NOW - 2 * DAY),
        event('round_start', round, NOW - 2 * DAY),
        ...Array.from({ length: MIN_ASKED }, () => event('question', { ...round, structure: 'Skull', outcome: 'right', points: 150, misses: 0, ms: 2000 }, NOW - 2 * DAY)),
        event('round_end', { ...round, score: 900, max: 1500, flawless: false, seconds: 120 }, NOW - 2 * DAY),
        event('visit', { entry: 'menu', first: false }, NOW - 1000),
        event('feature', { feature: 'peel', mode: 'find' }, NOW - 1000),
        event('feature', { feature: 'layer', mode: 'find', detail: 'skin:off' }, NOW - 1000),
      ]),
      'IL',
      NOW,
    );
    // A new player today who leaves a round of all the questions, in Name It, as an installed app.
    // The first player's round, like those recorded before there was a choice of length, carries none.
    const other = { player: 'player0002', session: 'session002', device: 'desktop' as const, installed: true };
    const named = { mode: 'name', system: 'all', level: 2, length: 'all', play: 'challenge' };
    await storeEvents(
      db,
      batch(
        [
          event('visit', { entry: 'challenge link', first: true }),
          event('round_start', named),
          ...Array.from({ length: MIN_ASKED }, () => event('question', { ...named, structure: 'Spleen', outcome: 'shown', points: 0, misses: 0, ms: 9000 })),
          event('round_quit', { ...named, asked: 3, seconds: 40 }),
          event('feature', { feature: 'peel', mode: 'find' }),
        ],
        other,
      ),
      null,
      NOW,
    );
    return db;
  }

  it('adds up players, rounds and features', async () => {
    const r = await report(await seeded(), 30, 0, NOW);
    expect(r.totals).toMatchObject({ players: 2, newPlayers: 2, returning: 1, sessions: 2, roundsStarted: 2, roundsFinished: 1, questions: 6 });
    expect(r.daily).toHaveLength(30);
    expect(r.daily.at(-1)).toMatchObject({ players: 2, newPlayers: 1, rounds: 1 });
    expect(r.daily.at(-3)).toMatchObject({ players: 1, newPlayers: 1, rounds: 1, finished: 1 });
    expect(r.modes.map((m) => [m.key, m.started, m.finished, m.quit])).toEqual([
      ['find', 1, 1, 0],
      ['name', 1, 0, 1],
    ]);
    expect(r.modes[0]).toMatchObject({ avgShare: 0.6, avgSeconds: 120 });
    expect(r.modes[1]).toMatchObject({ avgAskedAtQuit: 3 });
    expect(r.plays.map((p) => p.key).sort()).toEqual(['challenge', 'solo']);
    expect(r.rounds.map((p) => p.key).sort()).toEqual(['find:skeleton:1', 'name:all:2:all']);
    expect(r.lengths.map((p) => [p.key, p.started])).toEqual([
      ['10', 1],
      ['all', 1],
    ]);
    expect(r.features).toEqual([
      { key: 'peel', count: 2, players: 2 },
      { key: 'layer', count: 1, players: 1 },
    ]);
    expect(r.layers).toEqual([{ key: 'skin:off', count: 1, players: 1 }]);
    expect(r.hardest[0]).toMatchObject({ structure: 'Spleen', asked: 3, firstTry: 0, shown: 3 });
    expect(r.easiest[0]).toMatchObject({ structure: 'Skull', asked: 3, firstTry: 3, avgMs: 2000 });
    expect(r.tutorial).toEqual({ started: 1, finished: 0, steps: [{ step: 'turn', reached: 1, skipped: 1 }] });
    expect(r.devices.map((d) => d.key).sort()).toEqual(['desktop', 'phone']);
    expect(r.installed.find((d) => d.key === 'app')?.players).toBe(1);
    expect(r.countries.map((c) => c.key).sort()).toEqual(['??', 'IL']);
    expect(r.entries.find((e) => e.key === 'challenge link')?.players).toBe(1);
    expect(r.load).toMatchObject({ count: 1, failed: 0, avgMs: 3000 });
    expect(r.load.buckets[1].count).toBe(1);
    expect(r.hours.reduce((a, h) => a + h.sessions, 0)).toBe(3);
  });

  it('counts Practice like Explore: left, never finished, and only among the modes', async () => {
    const db = await seeded();
    const practice = { mode: 'practice', system: 'organs', level: 1, play: 'solo' };
    await storeEvents(
      db,
      batch([
        event('round_start', practice),
        event('question', { ...practice, kind: 'name', structure: 'Heart', outcome: 'right', points: 140, misses: 0, ms: 3000 }),
        event('round_end', { ...practice, asked: 1, seconds: 30 }),
      ]),
      'IL',
      NOW,
    );
    const r = await report(db, 30, 0, NOW);
    expect(r.totals).toMatchObject({ roundsStarted: 3, roundsFinished: 1, questions: 7 });
    expect(r.modes.find((m) => m.key === 'practice')).toMatchObject({ started: 1, finished: 0, quit: 0, avgSeconds: 30 });
    for (const rows of [r.systems, r.levels, r.lengths, r.plays, r.rounds]) expect(rows.reduce((n, row) => n + row.started, 0)).toBe(2);
    expect(r.questionLevels.map((q) => q.key)).toContain('practice:1');
  });

  it('counts only the period asked for, in the viewer’s time zone', async () => {
    const db = await seeded();
    const today = await report(db, 7, 0, NOW);
    expect(today.from).toBe(NOW - (NOW % DAY) - 6 * DAY);
    const all = await report(db, 0, 0, NOW);
    expect(all.daily).toHaveLength(3);
    // In UTC+12, 15:00 UTC is already the next day.
    const east = await report(db, 7, 12 * 60, NOW);
    expect(east.daily.at(-1)!.players).toBe(2);
    expect(east.daily.at(-1)!.day).toBe(Date.UTC(2026, 11, 10) - 12 * 3600_000);
  });

  it('is empty, not broken, before anything is recorded', async () => {
    const r = await report(fakeD1(), 7, 0, NOW);
    expect(r.totals.events).toBe(0);
    expect(r.daily).toHaveLength(7);
    expect(r.modes).toEqual([]);
  });

  it('has a step for each of How to play’s', () => {
    expect(STEPS.map((s) => s.id)).toContain('turn');
  });
});

describe('the stats endpoints', () => {
  const env = (over: Partial<Env> = {}) => ({ DB: fakeD1(), ASSETS: { fetch: async () => new Response('page') }, ...over }) as unknown as Env;

  it('need the password', async () => {
    const ask = (auth?: string) => new Request('https://x/api/stats?days=7', { headers: auth ? { Authorization: auth } : {} });
    expect(await authorized(ask('Bearer secret'), 'secret')).toBe(true);
    expect(await authorized(ask('Bearer wrong'), 'secret')).toBe(false);
    expect(await authorized(ask(), 'secret')).toBe(false);
    expect(await authorized(ask('Bearer secret'), undefined)).toBe(false);
    expect((await worker.fetch(ask('Bearer secret'), env())).status).toBe(503);
    expect((await worker.fetch(ask('Bearer wrong'), env({ STATS_PASSWORD: 'secret' }))).status).toBe(401);
    const ok = await worker.fetch(ask('Bearer secret'), env({ STATS_PASSWORD: 'secret' }));
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { daily: unknown[] }).daily).toHaveLength(7);
  });

  it('take events, as sendBeacon posts them', async () => {
    const e = env();
    const post = (body: string) => worker.fetch(new Request('https://x/api/events', { method: 'POST', body, headers: { 'content-type': 'text/plain' } }), e);
    expect((await post(JSON.stringify(batch([event('visit', {}, Date.now())])))).status).toBe(204);
    expect((await post('{nope')).status).toBe(400);
    expect((await post(JSON.stringify({ player: 'x' }))).status).toBe(400);
  });

  it('only offer the periods the page has', () => {
    expect(parseRange(new URLSearchParams('days=30&tz=-300'))).toEqual({ days: 30, tz: -300 });
    expect(parseRange(new URLSearchParams('days=12'))).toBeNull();
    expect(parseRange(new URLSearchParams('days=7&tz=9999'))).toBeNull();
  });
});
