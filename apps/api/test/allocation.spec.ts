import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AllocationPreview, AllocationView } from '../src/contract.ts';
import { TestApi, type TestUser } from './helpers.ts';

let api: TestApi;
let coordinator: TestUser;
let markers: TestUser[];
let markerIds: string[];
let id: string;

beforeAll(async () => {
  api = await TestApi.start();
  markers = await Promise.all(Array.from({ length: 5 }, (_, n) => api.user('marker', `Marker ${n}`)));
  markerIds = markers.map((marker) => marker.id);
});
afterAll(() => api.stop());

beforeEach(async () => {
  coordinator = await api.user('coordinator');
  id = (await api.submission(coordinator)).assignment.id;
  await add(1, 41);
});

const add = (from: number, count: number) =>
  api.db.rows(
    `insert into submission (assignment_id, reference, work)
     select $1, 'A-' || n, 'x' from generate_series($2::int, $2::int + $3::int - 1) n`,
    [id, from, count],
  );
const url = () => `/api/assignments/${id}/allocation`;
const view = async () => (await api.get(url(), coordinator).expect(200)).body as AllocationView;
const preview = async (ids = markerIds) =>
  (await api.post(`${url()}/preview`, coordinator, { markerIds: ids }).expect(200)).body as AllocationPreview;
const confirm = (plan: AllocationPreview, ids = markerIds) =>
  api.post(url(), coordinator, { markerIds: ids, seed: plan.seed, hash: plan.hash });
const mine = async () => (await view()).markers.filter((marker) => markerIds.includes(marker.id));

describe('automatic allocation', () => {
  it('shows a plan without storing it, and then stores exactly that plan', async () => {
    const plan = await preview();
    expect(plan.submissions).toBe(42);
    expect((await view()).unassigned).toBe(42);
    await confirm(plan).expect(204);

    const after = await view();
    expect(after.unassigned).toBe(0);
    expect(Object.fromEntries((await mine()).map((marker) => [marker.id, marker.assigned]))).toEqual(
      Object.fromEntries(plan.added.map((entry) => [entry.markerId, entry.count])),
    );
    const sorted = (pairs: AllocationView['pairs']) => pairs.map((pair) => `${pair.first} ${pair.second} ${pair.count}`).sort();
    expect(sorted(after.pairs)).toEqual(sorted(plan.pairs));
  });

  it('gives each submission two different markers and an entry in the history', async () => {
    await confirm(await preview()).expect(204);
    const rows = await api.db.rows(
      `select count(distinct m.marker_id)::int as markers, s.status,
              (select count(*)::int from mark_event e where e.submission_id = s.id and e.kind = 'allocated') as events
       from submission s join mark m on m.submission_id = s.id where s.assignment_id = $1 group by s.id`,
      [id],
    );
    expect(rows).toHaveLength(42);
    for (const row of rows) expect(row).toEqual({ markers: 2, status: 'marking', events: 1 });
  });

  it('evens out the work when more submissions arrive later', async () => {
    await confirm(await preview(markerIds.slice(0, 4)), markerIds.slice(0, 4)).expect(204);
    await add(1000, 28);
    await confirm(await preview()).expect(204);
    const loads = (await mine()).map((marker) => marker.assigned);
    expect(loads.reduce((sum, load) => sum + load, 0)).toBe(2 * 70);
    // The fifth marker starts at zero and catches up: 140 marks for five people is 28 each.
    expect(loads).toEqual([28, 28, 28, 28, 28]);
  });

  it('refuses a plan that is out of date', async () => {
    const plan = await preview();
    await add(2000, 1);
    await confirm(plan).expect(409);
    expect((await view()).unassigned).toBe(43);
  });

  it('refuses a plan when the number is the same and the work is not', async () => {
    const plan = await preview();
    const [one] = await api.db.rows<{ id: string }>(
      `select id from submission where assignment_id = $1 order by id limit 1`,
      [id],
    );
    await api.post(`/api/assignments/${id}/allocations`, coordinator, { submissionIds: [one!.id], markerIds: markerIds.slice(0, 2) }).expect(204);
    await add(2000, 1);
    expect((await view()).unassigned).toBe(plan.submissions);
    await confirm(plan).expect(409);
    expect((await view()).unassigned).toBe(plan.submissions);
  });

  it('two confirmations at once store one plan', async () => {
    const plan = await preview();
    const responses = await Promise.all([confirm(plan), confirm(plan), confirm(plan)]);
    expect(responses.map((response) => response.status).sort()).toEqual([204, 409, 409]);
    const [row] = await api.db.rows(
      'select count(*)::int as marks from mark m join submission s on s.id = m.submission_id where s.assignment_id = $1',
      [id],
    );
    expect(row).toEqual({ marks: 84 });
  });

  it('needs two different people who are markers', async () => {
    for (const ids of [[markerIds[0]], [markerIds[0], markerIds[0]], [markerIds[0], coordinator.id]]) {
      await api.post(`${url()}/preview`, coordinator, { markerIds: ids }).expect(400);
      await api.post(url(), coordinator, { markerIds: ids, seed: 1, hash: 'a'.repeat(64) }).expect(400);
    }
  });
});
