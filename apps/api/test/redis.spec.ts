import { createServer, type Server } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { createClient } from 'redis';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnalysisView } from '../src/contract.ts';
import { Redis } from '../src/redis.ts';
import { eventually, TestApi, type TestSubmission, type TestUser } from './helpers.ts';

const { TEST_REDIS_URL } = process.env;
if (!TEST_REDIS_URL) console.warn('SKIPPED: the tests that need Redis. Set TEST_REDIS_URL to run them.');

const wrong = (api: TestApi, email: string) =>
  api.post('/api/auth/login', undefined, { email, password: 'wrong' });
const statuses = async (api: TestApi, email: string, times: number) => {
  const answers: number[] = [];
  for (let n = 0; n < times; n++) answers.push((await wrong(api, email)).status);
  return answers;
};

describe('without a Redis that answers', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(['nobody listens', 'it accepts and stays silent'])('everything works when %s', async (kind) => {
    const silent = createTcpServer(() => undefined);
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const { port } = silent.address() as { port: number };
    vi.stubEnv('REDIS_URL', `redis://127.0.0.1:${kind === 'nobody listens' ? 1 : port}`);
    const api = await TestApi.start();
    try {
      const { email } = await api.user('marker');
      expect(await statuses(api, email, 6)).toEqual([401, 401, 401, 401, 401, 429]);
    } finally {
      await api.stop();
      silent.close();
    }
  });
});

describe.skipIf(!TEST_REDIS_URL)('with Redis', () => {
  const direct = createClient({ url: TEST_REDIS_URL! });
  let api: TestApi;
  let second: TestApi;
  let service: Server;
  let asked = 0;

  beforeAll(async () => {
    service = createServer((request, response) => {
      asked++;
      let text = '';
      request.on('data', (part: Buffer) => (text += part.toString()));
      request.on('end', () => {
        const { submissions } = JSON.parse(text) as { submissions: { first: { marker: string } }[] };
        const ids = [...new Set(submissions.map((submission) => submission.first.marker))];
        const nothing = { leaning: null, leaningLow: null, leaningHigh: null, scatter: null };
        const signal = { compared: 1, partners: 1, leaningSignal: 'not_enough_data', scatterSignal: 'not_enough_data' };
        const markers = ids.map((id) => ({ id, ...signal, ...nothing }));
        response.end(JSON.stringify({ submissions: submissions.length, markers, agreement: null }));
      });
    });
    await new Promise<void>((resolve) => service.listen(0, '127.0.0.1', resolve));
    process.env.ANALYSIS_URL = `http://127.0.0.1:${(service.address() as { port: number }).port}`;
    vi.stubEnv('REDIS_URL', TEST_REDIS_URL);
    await direct.connect();
    [api, second] = [await TestApi.start(), await TestApi.start()];
    for (const one of [api, second]) await eventually(() => one.app.get(Redis).isReady, 'Redis');
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await Promise.all([api.stop(), second.stop()]);
    direct.destroy();
    service.close();
  });

  describe('the login limit', () => {
    it('is shared by two API servers, and writes nothing into the database', async () => {
      const { email } = await api.user('marker');
      const before = await api.db.rows('select key, tries from rate_limit order by key');
      expect(await statuses(api, email, 3)).toEqual([401, 401, 401]);
      expect(await statuses(second, email, 3)).toEqual([401, 401, 429]);
      expect(await api.db.rows('select key, tries from rate_limit order by key')).toEqual(before);
    });

    it('counts many tries that come together', async () => {
      const { email } = await api.user('marker');
      const answers = await Promise.all(Array.from({ length: 12 }, () => wrong(api, email)));
      expect(answers.filter((answer) => answer.status === 401)).toHaveLength(5);
    });

    it('ends by itself, and its key shows no address', async () => {
      const { email } = await api.user('marker');
      await wrong(api, email);
      const keys = await direct.keys('second-marker:limit:login-email:*');
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys) {
        expect(key).not.toContain(email);
        const seconds = await direct.ttl(key);
        expect(seconds).toBeGreaterThan(0);
        expect(seconds).toBeLessThanOrEqual(15 * 60);
      }
    });

    it('goes on in PostgreSQL when Redis stops answering', async () => {
      const { email } = await api.user('marker');
      await direct.sendCommand(['CLIENT', 'PAUSE', '1500', 'ALL']);
      expect((await wrong(api, email)).status).toBe(401);
      const [row] = await api.db.rows<{ tries: number }>('select max(tries)::int as tries from rate_limit');
      expect(row!.tries).toBeGreaterThanOrEqual(1);
      await direct.ping();
    });
  });

  describe('the kept analysis', () => {
    let coordinator: TestUser;
    let markers: [TestUser, TestUser];
    let submission: TestSubmission;
    let path: string;

    beforeEach(async () => {
      coordinator = await api.user('coordinator');
      markers = [await api.user('marker', 'Zoe Hidden'), await api.user('marker')];
      submission = await api.submission(coordinator, markers);
      path = `/api/assignments/${submission.assignment.id}/analysis`;
      asked = 0;
    });
    const finish = async () => {
      for (const marker of markers) await api.submit(submission, marker, 80).expect(200);
    };
    const read = async (from = api) => (await from.get(path, coordinator).expect(200)).body as AnalysisView;

    it('is calculated once, for both API servers', async () => {
      await finish();
      const answer = await read();
      expect(await read()).toEqual(answer);
      expect(await read(second)).toEqual(answer);
      expect(asked).toBe(1);
    });

    it('is never old: the next request after a new pair of marks sees it', async () => {
      expect((await read()).submissions).toBe(0);
      await api.submit(submission, markers[0], 80).expect(200);
      expect((await read()).submissions).toBe(0);
      expect(asked).toBe(1);
      await api.submit(submission, markers[1], 80).expect(200);
      expect((await read(second)).submissions).toBe(1);
      expect(asked).toBe(2);
    });

    it('is not shown to another coordinator or to a marker', async () => {
      await finish();
      await read();
      await api.get(path, await api.user('coordinator')).expect(404);
      await api.get(path, markers[0]).expect(403);
    });

    it('has no names in Redis, and shows a new name at once', async () => {
      await finish();
      expect((await read()).markers[0]!.name).toBe('Zoe Hidden');
      const [key] = await direct.keys(`second-marker:analysis:*${submission.assignment.id}*`);
      const kept = (await direct.get(key!))!;
      expect(kept).toContain(markers[0].id);
      expect(kept).not.toContain('Zoe');
      expect(await direct.ttl(key!)).toBeGreaterThan(0);
      await api.owner.query(`update app_user set name = 'Zoe Visible' where id = $1`, [markers[0].id]);
      expect((await read()).markers[0]!.name).toBe('Zoe Visible');
      expect(asked).toBe(1);
    });

    it('is calculated again when Redis holds nonsense, or hangs', async () => {
      await finish();
      const answer = await read();
      const [key] = await direct.keys(`second-marker:analysis:*${submission.assignment.id}*`);
      for (const nonsense of ['{', '{"markers":1}']) {
        await direct.set(key!, nonsense);
        expect(await read()).toEqual(answer);
      }
      expect(asked).toBe(3);
      await direct.sendCommand(['CLIENT', 'PAUSE', '1500', 'ALL']);
      const start = performance.now();
      expect(await read()).toEqual(answer);
      expect(performance.now() - start).toBeLessThan(1200);
      expect(asked).toBe(4);
      await direct.ping();
    });
  });
});
