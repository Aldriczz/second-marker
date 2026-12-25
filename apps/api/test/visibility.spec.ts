import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Listener, TestApi, type TestSubmission, type TestUser } from './helpers.ts';

// The secret is written into the first mark. No response may contain it while the second is open.
const SECRET = 'SECRET-COMMENT-OF-THE-FIRST-MARKER';
const SECRET_TOTAL = 73.5;

let api: TestApi;
let coordinator: TestUser;
let first: TestUser;
let second: TestUser;
let submission: TestSubmission;

beforeAll(async () => {
  api = await TestApi.start();
});
afterAll(() => api.stop());

beforeEach(async () => {
  coordinator = await api.user('coordinator');
  first = await api.user('marker', 'First Marker');
  second = await api.user('marker', 'Second Marker');
  submission = await api.submission(coordinator, [first, second]);
  await api.submit(submission, first, SECRET_TOTAL, SECRET).expect(200);
});

const everyReadableRoute = (s: TestSubmission) => [
  '/api/auth/me',
  '/api/queue',
  `/api/submissions/${s.submissionId}/mark`,
  `/api/submissions/${s.submissionId}/comparison`,
  `/api/submissions/${s.submissionId}/file`,
  '/api/assignments',
  `/api/assignments/${s.assignment.id}`,
  `/api/assignments/${s.assignment.id}/final-marks.csv`,
  '/api/markers',
  `/api/assignments/${s.assignment.id}/allocation`,
  `/api/assignments/${s.assignment.id}/analysis`,
  `/api/assignments/${s.assignment.id}/imports`,
];

describe('before both marks are submitted', () => {
  it('no route shows the second marker anything about the first mark', async () => {
    for (const path of everyReadableRoute(submission)) {
      const response = await api.get(path, second);
      expect(response.text, path).not.toContain(SECRET);
      expect(response.text, path).not.toContain(String(SECRET_TOTAL));
      expect(response.text, path).not.toContain('13.5');
      expect(response.text, path).not.toContain('First Marker');
    }
  });

  it('answers a direct request for the comparison with 409 and no marks', async () => {
    const response = await api.get(`/api/submissions/${submission.submissionId}/comparison`, second);
    expect(response.status).toBe(409);
    expect(response.body).not.toHaveProperty('marks');
  });

  it('does not tell the second marker that the first mark is in', async () => {
    const sheet = await api.get(`/api/submissions/${submission.submissionId}/mark`, second).expect(200);
    const queue = await api.get('/api/queue', second).expect(200);
    expect(sheet.body.outcome).toBe('open');
    expect(queue.body[0].outcome).toBe('open');
  });

  it('saving a draft does not reveal the other mark either', async () => {
    const response = await api
      .put(`/api/submissions/${submission.submissionId}/mark`, second, { version: 0, lines: submission.lines(10) })
      .expect(200);
    // Counts the saves of this marker only. The first one has saved and submitted by now.
    expect(response.body).toEqual({ version: 1 });
  });

  it('the coordinator sees who has submitted, but no points', async () => {
    const dashboard = await api.get(`/api/assignments/${submission.assignment.id}`, coordinator).expect(200);
    expect(dashboard.text).not.toContain(String(SECRET_TOTAL));
    expect(dashboard.body.submissions[0].marks).toEqual([
      { markerName: 'First Marker', state: 'submitted', total: null },
      { markerName: 'Second Marker', state: 'not_started', total: null },
    ]);
    await api.get(`/api/submissions/${submission.submissionId}/comparison`, coordinator).expect(409);
  });
});

describe('live events', () => {
  /** Something the second marker certainly hears, sent after everything else. */
  async function flush(listeners: Listener[], marker: TestUser) {
    await api.submission(coordinator, [marker, await api.user('marker')]);
    for (const listener of listeners) await listener.waitFor((event) => event.type === 'queue');
  }

  it('the second marker hears nothing at all when the first one saves and submits', async () => {
    const fresh = await api.submission(coordinator, [first, second]);
    const mark = `/api/submissions/${fresh.submissionId}/mark`;
    const listener = await Listener.open(api, second);
    const owner = await Listener.open(api, coordinator);

    await api.put(mark, first, { version: 0, lines: fresh.lines(SECRET_TOTAL, SECRET) }).expect(200);
    await api.submit(fresh, first, SECRET_TOTAL, SECRET, 1).expect(200);
    await owner.waitFor((event) => event.type === 'assignment' && event.id === fresh.assignment.id);
    // Notices arrive in the order of the commits, so anything about the first mark would be here by now.
    await flush([listener], second);
    expect(listener.events).toEqual([{ type: 'queue' }]);
    listener.close();
    owner.close();
  });

  it('the coordinator hears that something changed, and nothing about the mark', async () => {
    const fresh = await api.submission(coordinator, [first, second]);
    const owner = await Listener.open(api, coordinator);
    await api.submit(fresh, first, SECRET_TOTAL, SECRET).expect(200);
    await owner.waitFor((event) => event.type === 'assignment');
    expect(owner.events).toEqual([{ type: 'assignment', id: fresh.assignment.id }]);
    for (const secret of [SECRET, String(SECRET_TOTAL), '13.5', 'First Marker', first.id, fresh.submissionId]) {
      expect(owner.text).not.toContain(secret);
    }
    owner.close();
  });

  it('both markers hear it when both marks are in, and a stranger never does', async () => {
    const stranger = await api.user('marker');
    const otherCoordinator = await api.user('coordinator');
    const [one, two, three, four] = await Promise.all(
      [first, second, stranger, otherCoordinator].map((user) => Listener.open(api, user)),
    );
    await api.submit(submission, second, 50).expect(200);
    await one!.waitFor((event) => event.type === 'queue');
    await two!.waitFor((event) => event.type === 'queue');
    expect(one!.text + two!.text).not.toContain(submission.submissionId);
    await flush([three!], stranger);
    expect(three!.events).toEqual([{ type: 'queue' }]);
    expect(four!.events).toEqual([]);
    for (const listener of [one, two, three, four]) listener!.close();
  });
});

describe('after both marks are submitted', () => {
  beforeEach(() => api.submit(submission, second, 50).expect(200));

  it('shows both marks to both markers and the coordinator', async () => {
    for (const user of [first, second, coordinator]) {
      const response = await api
        .get(`/api/submissions/${submission.submissionId}/comparison`, user)
        .expect(200);
      expect(response.body.marks.map((mark: { total: number }) => mark.total)).toEqual([73.5, 50]);
      expect(response.text).toContain(SECRET);
    }
  });

  it('still hides the submission from a marker who is not assigned to it', async () => {
    const stranger = await api.user('marker');
    for (const path of ['comparison', 'mark']) {
      await api.get(`/api/submissions/${submission.submissionId}/${path}`, stranger).expect(404);
    }
  });
});
