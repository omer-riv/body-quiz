import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLUE_ASKS, clueFor } from '../src/facts';
import { ACTIVE_LIMIT, MASTERED_LEVEL, MAX_LEVEL, Practice, practiceKind } from '../src/practice';
import { makeRng } from '../src/rng';
import { SYSTEMS, entries, type Entry, type Level, type PartInfo } from '../src/structures';

const parts: PartInfo[] = JSON.parse(readFileSync('public/body/manifest.json', 'utf8')).parts;
const LEVELS: Level[] = [1, 2, 3];
const easiestOf = new Map<string, Level>();
for (const level of [3, 2, 1] as const) for (const e of entries(parts, level)) easiestOf.set(e.name, level);
const easiest = (e: Entry) => easiestOf.get(e.name)!;

/** Storage that lives in memory, as localStorage does in the browser. */
function memory(): Pick<Storage, 'getItem' | 'setItem'> & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

const pool = (system: (typeof SYSTEMS)[number] | 'all', level: Level) => entries(parts, level).filter((e) => system === 'all' || e.system === system);

describe('practice questions', () => {
  it('climb from naming a structure to finding it, and to finding it by what it does where it has a clue', () => {
    const heart = pool('organs', 1).find((e) => e.name === 'Heart')!;
    const femur = pool('skeleton', 1).find((e) => e.name === 'Thigh bone (femur)')!;
    expect([0, 1, 2, 3, 4, 5].map((l) => practiceKind(heart, l))).toEqual(['name', 'find', 'find', 'function', 'find', 'function']);
    expect([0, 1, 2, 3, 4, 5].map((l) => practiceKind(femur, l))).toEqual(['name', 'find', 'find', 'find', 'find', 'find']);
  });

  it('ask by what a structure does only where Find by Function could', () => {
    for (const level of LEVELS) {
      for (const e of pool('all', level)) {
        for (let l = 0; l <= MAX_LEVEL; l++) {
          if (practiceKind(e, l) !== 'function') continue;
          expect(clueFor(e.name), e.name).toBeTruthy();
          expect(CLUE_ASKS[e.system], e.name).toBeTruthy();
        }
      }
    }
  });

  it('start with the best known structures, and never ask the same one twice in a row', () => {
    const p = new Practice(memory());
    const asked = pool('all', 3);
    const rng = makeRng(1);
    let last: string | null = null;
    for (let i = 0; i < 200; i++) {
      const { target } = p.next(asked, last, rng, easiest);
      expect(target.name).not.toBe(last);
      if (i < ACTIVE_LIMIT) expect(easiest(target), target.name).toBe(1);
      p.record(target.name, i % 3 !== 0);
      last = target.name;
    }
  });

  it('bring a miss back within a couple of questions', () => {
    const p = new Practice(memory());
    const asked = pool('organs', 2);
    const rng = makeRng(2);
    let last: string | null = null;
    // Learn a few first, so there is something else to ask in between.
    for (let i = 0; i < 6; i++) {
      last = p.next(asked, last, rng, easiest).target.name;
      p.record(last, true);
    }
    const missed = p.next(asked, last, rng, easiest).target.name;
    const before = p.level(missed);
    p.record(missed, false);
    expect(p.level(missed)).toBe(Math.max(0, before - 1));
    const next: string[] = [];
    let previous = missed;
    for (let i = 0; i < 3; i++) {
      previous = p.next(asked, previous, rng, easiest).target.name;
      next.push(previous);
      p.record(previous, true);
    }
    expect(next.slice(0, 1)).not.toContain(missed);
    expect(next).toContain(missed);
  });

  it('juggle only a few structures at a time while they are being learnt', () => {
    const p = new Practice(memory());
    const asked = pool('muscles', 3);
    const rng = makeRng(3);
    let last: string | null = null;
    // A player who gets nothing right never has more than ACTIVE_LIMIT on the go.
    for (let i = 0; i < 100; i++) {
      last = p.next(asked, last, rng, easiest).target.name;
      p.record(last, false);
      expect(p.summary(asked).learning).toBeLessThanOrEqual(ACTIVE_LIMIT);
    }
  });

  // Reviews of what is mastered could crowd out the last new structures, once there are more than the longest wait between reviews.
  it('master every structure of a system at every level, given right answers, and keep asking after that', () => {
    for (const level of LEVELS) {
      for (const system of [...SYSTEMS, 'all'] as const) {
        const p = new Practice(memory());
        const asked = pool(system, level);
        const rng = makeRng(4);
        let last: string | null = null;
        for (let i = 0; i < asked.length * 5 + 20; i++) {
          last = p.next(asked, last, rng, easiest).target.name;
          p.record(last, true);
        }
        expect(p.summary(asked), `${system} ${level}`).toEqual({ mastered: asked.length, learning: 0, unseen: 0 });
        expect(asked.map((e) => e.name)).toContain(p.next(asked, last, rng, easiest).target.name);
      }
    }
  });

  it('are the same for the same seed', () => {
    const run = (seed: number) => {
      const p = new Practice(memory());
      const rng = makeRng(seed);
      const asked = pool('all', 2);
      const out: string[] = [];
      let last: string | null = null;
      for (let i = 0; i < 30; i++) {
        const q = p.next(asked, last, rng, easiest);
        out.push(`${q.target.name}:${q.kind}`);
        p.record(q.target.name, i % 4 !== 0);
        last = q.target.name;
      }
      return out;
    };
    expect(run(5)).toEqual(run(5));
    expect(run(5)).not.toEqual(run(6));
  });
});

describe('practice progress', () => {
  it('moves up on a right answer, straight to 2 the first time, and down on a miss', () => {
    const p = new Practice(memory());
    p.record('Heart', true);
    expect(p.level('Heart')).toBe(2);
    p.record('Heart', true);
    p.record('Heart', true);
    expect(p.level('Heart')).toBe(MASTERED_LEVEL);
    for (let i = 0; i < 5; i++) p.record('Heart', true);
    expect(p.level('Heart')).toBe(MAX_LEVEL);
    p.record('Liver', false);
    expect(p.level('Liver')).toBe(0);
    p.record('Liver', true);
    expect(p.level('Liver')).toBe(1);
    p.record('Heart', false);
    expect(p.level('Heart')).toBe(MAX_LEVEL - 1);
    expect(p.get('Heart')).toMatchObject({ seen: 9, correct: 8, wrong: 1 });
  });

  it('counts mastered, learning and unseen structures in a pool', () => {
    const p = new Practice(memory());
    const asked = pool('brain', 1);
    for (let i = 0; i < 3; i++) p.record(asked[0].name, true);
    p.record(asked[1].name, false);
    expect(p.summary(asked)).toEqual({ mastered: 1, learning: 1, unseen: asked.length - 2 });
  });

  it('is kept in the browser, and starts again when what is kept is unreadable', () => {
    const store = memory();
    new Practice(store).record('Heart', true);
    expect(new Practice(store).level('Heart')).toBe(2);
    store.data.set('body-quiz:practice', '{not json');
    expect(new Practice(store).level('Heart')).toBe(0);
    expect(new Practice(null).level('Heart')).toBe(0);
  });
});
