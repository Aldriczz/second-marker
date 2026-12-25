import { once } from 'node:events';
import { type AddressInfo, connect, createServer, type Socket } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LiveService } from '../src/live/live.service.ts';
import { eventually, Listener, TestApi, type TestUser } from './helpers.ts';

// Two servers on one database, as behind a load balancer.
let api: TestApi;
let other: TestApi;
let coordinator: TestUser;

beforeAll(async () => {
  [api, other] = await Promise.all([TestApi.start(), TestApi.start()]);
  coordinator = await api.user('coordinator');
  Object.assign(other.app.get(LiveService), { retryAfter: 50, checkDatabaseEvery: 100, databaseTimeout: 500 });
});
afterAll(() => Promise.all([api.stop(), other.stop()]));

/** The connection on which the second server listens. */
const database = () =>
  other.app.get(LiveService)['client'] as unknown as { processID: number; connection: { stream: Socket } };

/** A second listener in the same server would deliver every notice twice. */
async function hearsOneNotice() {
  let listener: Listener | null = null;
  await eventually(async () => {
    listener = await Listener.open(other, coordinator).catch(() => null);
    return listener !== null;
  }, 'a new stream');
  await new Promise((resolve) => setTimeout(resolve, 300));
  const { assignment } = await api.submission(coordinator);
  await listener!.waitFor((event) => event.type === 'assignment' && event.id === assignment.id);
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(listener!.events).toHaveLength(1);
  listener!.close();
}

const addSubmission = (id: string, reference: string) =>
  api.post(`/api/assignments/${id}/submissions`, coordinator, { reference, work: 'x' });

describe('live updates', () => {
  it('reach a browser that is connected to another API server', async () => {
    const { assignment } = await api.submission(coordinator);
    const listener = await Listener.open(other, coordinator);
    await addSubmission(assignment.id, 'S-002').expect(201);
    await listener.waitFor((event) => event.type === 'assignment' && event.id === assignment.id);
    listener.close();
  });

  it('are not sent for a change that did not happen', async () => {
    const { assignment } = await api.submission(coordinator);
    const listener = await Listener.open(api, coordinator);
    await addSubmission(assignment.id, 'S-001').expect(409);
    const next = await api.submission(coordinator);
    await listener.waitFor((event) => event.type === 'assignment' && event.id === next.assignment.id);
    expect(listener.events).toEqual([{ type: 'assignment', id: next.assignment.id }]);
    listener.close();
  });

  it('start with "refresh" after a lost connection, so a change in the gap is not missed', async () => {
    const { assignment } = await api.submission(coordinator);
    const before = await Listener.open(api, coordinator);
    before.close();
    await addSubmission(assignment.id, 'S-002').expect(201); // Nobody is listening.
    // open() waits for the refresh. The browser then reads the page again, as it always does.
    const after = await Listener.open(api, coordinator);
    const page = await api.get(`/api/assignments/${assignment.id}`, coordinator).expect(200);
    expect(page.body.matching).toBe(2);
    after.close();
  });

  it('end when the database drops the connection of the server, and then come back', async () => {
    const listener = await Listener.open(other, coordinator);
    const { rowCount } = await api.db.pool.query('select pg_terminate_backend($1)', [database().processID]);
    expect(rowCount).toBe(1);
    // The browser says "Not live" and connects again.
    await eventually(() => !listener.isOpen, 'the end of the stream');
    await hearsOneNotice();
  });

  it('end when the database goes silent and the connection stays open', async () => {
    const listener = await Listener.open(other, coordinator);
    const silent = database();
    silent.connection.stream.pause();
    await eventually(() => !listener.isOpen, 'the end of the stream');
    await hearsOneNotice();
    expect(database()).not.toBe(silent);
  });

  it('are refused while the server cannot hear the database', async () => {
    const [port, closed] = [process.env.PGPORT, '1'];
    process.env.PGPORT = closed;
    try {
      database().connection.stream.destroy();
      await eventually(async () => (await other.get('/api/events', coordinator)).status === 503, 'the refusal');
    } finally {
      process.env.PGPORT = port;
    }
    await hearsOneNotice();
  });

  it('leave one listener when the connection is cut while it starts to listen', async () => {
    const real = Number(process.env.PGPORT);
    let cuts = 0;
    const proxy = createServer((socket) => {
      const server = connect(real, '127.0.0.1');
      server.on('error', () => {}).on('data', (data) => socket.write(data)).on('close', () => socket.destroy());
      socket.on('error', () => {}).on('close', () => server.destroy());
      socket.on('data', (data) => {
        if (!data.includes('listen live')) return void server.write(data);
        cuts++;
        socket.destroy();
      });
    });
    await once(proxy.listen(0, '127.0.0.1'), 'listening');
    process.env.PGPORT = String((proxy.address() as AddressInfo).port);
    try {
      database().connection.stream.destroy();
      await eventually(() => cuts >= 2, 'two cuts');
    } finally {
      process.env.PGPORT = String(real);
    }
    await hearsOneNotice();
    proxy.close();
  });

  it('end when the person signs out', async () => {
    api.app.get(LiveService).checkEvery = 100;
    const user = await api.user('marker');
    const listener = await Listener.open(api, user);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(listener.isOpen).toBe(true);
    await api.post('/api/auth/logout', user).expect(204);
    await eventually(() => !listener.isOpen, 'the end of the stream');
  });
});
