// Practice: how well the player knows each structure, kept in the browser, and
// the question that comes next. It follows Landfall's Practice: a structure
// climbs from naming it to finding it to finding it by what it does, and a
// miss brings it back within a couple of questions. Nothing here touches the screen.
import { clueFor } from './facts';
import type { ModeId } from './game';
import type { Rng } from './rng';
import type { Entry, Level } from './structures';

/** How a practice question is asked: as in Name It, Find It or Find by Function. */
export type PracticeKind = Extract<ModeId, 'name' | 'find' | 'function'>;

export interface Known {
  /** 0 to MAX_LEVEL: how well the structure is known. */
  level: number;
  /** The practice tick at which it is due again. */
  due: number;
  seen: number;
  correct: number;
  wrong: number;
}

interface PracticeData {
  /** How many practice questions have been answered, ever: the clock `due` counts in. */
  tick: number;
  /** By structure name, the same at every level: "Ribs" is one structure at Easy and at Hard. */
  structures: Record<string, Known>;
}

export const MAX_LEVEL = 5;
export const MASTERED_LEVEL = 4;
/** Questions to wait before asking again, by the level after a right answer. */
const INTERVALS = [1, 3, 6, 12, 25, 50];
/** Questions to wait after a miss. */
const AGAIN_AFTER_MISS = 2;
/** How many structures not yet mastered practice juggles before it brings in new ones. */
export const ACTIVE_LIMIT = 5;
/**
 * The kind of question at each level: recognising it (Name It), then finding
 * it (Find It), then finding it by what it does (Find by Function), and once
 * mastered both ways of finding it in turn. A structure without a clue is found
 * by name instead. Knowing one the first time skips to level 2, so to finding it.
 */
const KINDS: PracticeKind[] = ['name', 'find', 'find', 'function', 'find', 'function'];

export function practiceKind(target: Entry, level: number): PracticeKind {
  const kind = KINDS[Math.min(Math.max(level, 0), MAX_LEVEL)];
  return kind === 'function' && !clueFor(target.name) ? 'find' : kind;
}

const KEY = 'body-quiz:practice';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function browserStorage(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export class Practice {
  private data: PracticeData;

  constructor(private readonly storage: Store | null = browserStorage()) {
    this.data = this.load();
  }

  private load(): PracticeData {
    try {
      const raw = this.storage?.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PracticeData>;
        return { tick: Number(parsed.tick) || 0, structures: parsed.structures ?? {} };
      }
    } catch {
      // Unreadable: start again.
    }
    return { tick: 0, structures: {} };
  }

  private save(): void {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.data));
    } catch {
      // Private windows may refuse; practice still works, it just isn't remembered.
    }
  }

  get(name: string): Known | undefined {
    return this.data.structures[name];
  }

  level(name: string): number {
    return this.get(name)?.level ?? 0;
  }

  /** Records an answer and says when to ask again. Only right the first time counts as right. */
  record(name: string, correct: boolean): void {
    const tick = ++this.data.tick;
    const k = this.data.structures[name] ?? { level: 0, due: 0, seen: 0, correct: 0, wrong: 0 };
    const first = k.seen === 0;
    k.seen++;
    if (correct) {
      k.correct++;
      // Knowing it the very first time it comes up skips the easy steps.
      k.level = Math.min(MAX_LEVEL, first ? 2 : k.level + 1);
      k.due = tick + INTERVALS[k.level];
    } else {
      k.wrong++;
      k.level = Math.max(0, k.level - 1);
      k.due = tick + AGAIN_AFTER_MISS;
    }
    this.data.structures[name] = k;
    this.save();
  }

  /**
   * The next question from the pool, the first of these there is:
   * 1. one being learnt that is due, the longest overdue first;
   * 2. a new one, while few are being learnt, the best known first (`easiest`,
   *    the easiest level a structure is asked at);
   * 3. a mastered one due for review, the longest overdue first;
   * 4. the one due soonest.
   * Reviews come after new structures: with more mastered than the longest wait
   * between reviews, one would always be due, and the last new ones would never come.
   * Never the same structure twice in a row, while the pool has another.
   */
  next(pool: readonly Entry[], last: string | null, rng: Rng, easiest: (e: Entry) => Level): { target: Entry; kind: PracticeKind } {
    const tick = this.data.tick;
    const candidates = pool.length > 1 ? pool.filter((e) => e.name !== last) : pool;
    const known = (e: Entry) => this.get(e.name);
    const mastered = (e: Entry) => this.level(e.name) >= MASTERED_LEVEL;
    const seen = candidates.filter((e) => known(e)?.seen);
    const pick = (target: Entry) => ({ target, kind: practiceKind(target, this.level(target.name)) });

    const due = seen.filter((e) => known(e)!.due <= tick).sort((a, b) => known(a)!.due - known(b)!.due || this.level(a.name) - this.level(b.name));
    const dueLearning = due.find((e) => !mastered(e));
    if (dueLearning) return pick(dueLearning);

    const learning = pool.filter((e) => known(e)?.seen && !mastered(e)).length;
    const unseen = candidates.filter((e) => !known(e)?.seen);
    if (unseen.length && (learning < ACTIVE_LIMIT || !seen.length)) {
      const best = Math.min(...unseen.map(easiest));
      const first = unseen.filter((e) => easiest(e) === best);
      return pick(first[Math.floor(rng() * first.length)]);
    }

    if (due.length) return pick(due[0]);
    const soonest = [...seen].sort((a, b) => known(a)!.due - known(b)!.due);
    return pick(soonest[0] ?? candidates[0]);
  }

  /** How many of the pool's structures are mastered, being learnt, and not yet seen. */
  summary(pool: readonly Entry[]): { mastered: number; learning: number; unseen: number } {
    let mastered = 0;
    let learning = 0;
    for (const e of pool) {
      const k = this.get(e.name);
      if (!k?.seen) continue;
      if (k.level >= MASTERED_LEVEL) mastered++;
      else learning++;
    }
    return { mastered, learning, unseen: pool.length - mastered - learning };
  }
}
