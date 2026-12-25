import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TestApi, type TestUser } from './helpers.ts';

// A stand-in for the Python service, which has its own tests. Here it matters what is sent to it.
let received: string;
let answer: { status: number; body: unknown };
let service: Server;
let api: TestApi;
let coordinator: TestUser;
let first: TestUser;
let second: TestUser;

beforeAll(async () => {
  service = createServer((request, response) => {
    received = '';
    request.on('data', (part: Buffer) => (received += part.toString()));
    request.on('end', () => response.writeHead(answer.status).end(JSON.stringify(answer.body)));
  });
  await new Promise<void>((resolve) => service.listen(0, '127.0.0.1', resolve));
  process.env.ANALYSIS_URL = `http://127.0.0.1:${(service.address() as { port: number }).port}`;
  api = await TestApi.start();
});
afterAll(async () => {
  await api.stop();
  service.close();
});

beforeEach(async () => {
  received = '';
  coordinator = await api.user('coordinator');
  first = await api.user('marker', 'First Marker');
  second = await api.user('marker', 'Second Marker');
  answer = { status: 200, body: { submissions: 1, markers: [], agreement: null } };
});

const signal = (id: string) => ({
  id,
  compared: 1,
  partners: 1,
  leaningSignal: 'not_enough_data',
  leaning: null,
  leaningLow: null,
  leaningHigh: null,
  scatterSignal: 'not_enough_data',
  scatter: null,
});

describe('marker analysis', () => {
  it('sends ids and marks, and no name, address, reference or comment', async () => {
    const done = await api.submission(coordinator, [first, second]);
    await api.submit(done, first, 80, 'A comment');
    await api.submit(done, second, 50.5);
    answer.body = { submissions: 1, markers: [signal(second.id), signal(first.id)], agreement: null };
    const { body } = await api.get(`/api/assignments/${done.assignment.id}/analysis`, coordinator).expect(200);
    expect(JSON.parse(received)).toEqual({
      maxTotal: 100,
      submissions: [{ first: { marker: first.id, points: 80 }, second: { marker: second.id, points: 50.5 } }],
    });
    for (const secret of ['First Marker', first.email, 'S-001', 'A comment']) expect(received).not.toContain(secret);
    expect(body.markers).toMatchObject([
      { id: first.id, name: 'First Marker' },
      { id: second.id, name: 'Second Marker' },
    ]);
  });

  it('does not send a mark while the other one is missing', async () => {
    const open = await api.submission(coordinator, [first, second]);
    await api.submit(open, first, 73.5).expect(200);
    await api.get(`/api/assignments/${open.assignment.id}/analysis`, coordinator).expect(200);
    expect(JSON.parse(received)).toEqual({ maxTotal: 100, submissions: [] });
  });

  it('says how many submissions there are, so a preliminary result can be told from the last one', async () => {
    const { assignment } = await api.submission(coordinator);
    const { body } = await api.get(`/api/assignments/${assignment.id}/analysis`, coordinator).expect(200);
    expect(body).toMatchObject({ submissions: 1, total: 1 });
  });

  it('says so when there are more submissions than the service accepts', async () => {
    const { assignment } = await api.submission(coordinator, [first, second]);
    const addDone = (from: number, count: number) =>
      api.db.rows(
        `with added as (
           insert into submission (assignment_id, reference, work, status)
           select $1, 'B-' || n, 'x', 'final' from generate_series($4::int, $4::int + $5::int - 1) n
           returning id
         )
         insert into mark (submission_id, marker_id, position, total, submitted_at)
         select added.id, marker.id, marker.position, 50, now()
         from added cross join (values ($2::uuid, 1), ($3::uuid, 2)) as marker (id, position)`,
        [assignment.id, first.id, second.id, from, count],
      );
    await addDone(1, 20_000);
    await api.get(`/api/assignments/${assignment.id}/analysis`, coordinator).expect(200);
    expect(JSON.parse(received).submissions).toHaveLength(20_000);
    await addDone(20_001, 1);
    received = '';
    const { body } = await api.get(`/api/assignments/${assignment.id}/analysis`, coordinator).expect(422);
    expect(body.message).toContain('at most 20,000 submissions');
    expect(received).toBe('');
  });

  it('says so when the service is down or answers nonsense', async () => {
    const { assignment } = await api.submission(coordinator);
    for (const broken of [{ status: 500, body: {} }, { status: 200, body: { markers: 'many' } }]) {
      answer = broken;
      const response = await api.get(`/api/assignments/${assignment.id}/analysis`, coordinator).expect(503);
      expect(response.body.message).toContain('Everything else still works');
    }
  });
});
