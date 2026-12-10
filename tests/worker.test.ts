import { describe, expect, it } from 'vitest';
import { periodStart } from '../src/leaderboard';
import worker, { handleApi, type Env } from '../worker/index';

describe('worker', () => {
  it('answers /api/health', async () => {
    const res = handleApi(new URL('https://x/api/health'));
    expect(res?.status).toBe(200);
    expect(await res!.json()).toMatchObject({ ok: true });
  });

  it('404s unknown API paths and hands the rest to the assets', async () => {
    const env = { ASSETS: { fetch: async () => new Response('page') } } as unknown as Env;
    const api = await worker.fetch(new Request('https://x/api/nope'), env);
    expect(api.status).toBe(404);
    const page = await worker.fetch(new Request('https://x/'), env);
    expect(await page.text()).toBe('page');
  });

  describe('Show all', () => {
    // A database that records the query it was asked and answers with one row.
    const stub = () => {
      const asked: { sql: string; args: unknown[] }[] = [];
      const row = { id: 1, category: 'name:brain:3', name: 'Ada', score: 1200, at: 5 };
      const prepare = (sql: string) => ({
        bind: (...args: unknown[]) => ({ all: async () => (asked.push({ sql, args }), { results: [row] }) }),
      });
      const DB = { prepare, batch: async () => [] };
      return { env: { DB } as unknown as Env, asked, row };
    };

    it('lists every round kind of the period, newest first by default', async () => {
      const { env, asked, row } = stub();
      const res = await worker.fetch(new Request('https://x/api/scores?all=1&period=month'), env);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual([row]);
      expect(asked[0].sql).not.toMatch(/category =/);
      expect(asked[0].sql).toMatch(/ORDER BY created_at DESC/);
      expect((asked[0].args[0] as number) - periodStart('month', Date.now())).toBe(0);
    });

    it('orders by score when asked', async () => {
      const { env, asked } = stub();
      await worker.fetch(new Request('https://x/api/scores?all=1&period=all&order=score'), env);
      expect(asked[0].sql).toMatch(/ORDER BY score DESC/);
      expect(asked[0].args).toEqual([0]);
    });

    it('turns away an unknown period or order', async () => {
      const { env } = stub();
      expect((await worker.fetch(new Request('https://x/api/scores?all=1&period=year'), env)).status).toBe(400);
      expect((await worker.fetch(new Request('https://x/api/scores?all=1&period=week&order=name'), env)).status).toBe(400);
    });
  });
});
