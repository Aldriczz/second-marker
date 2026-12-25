import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, TestApi, type TestSubmission, type TestUser } from './helpers.ts';

let api: TestApi;
let coordinator: TestUser;
let otherCoordinator: TestUser;
let marker: TestUser;
let second: TestUser;
let submission: TestSubmission;

beforeAll(async () => {
  api = await TestApi.start();
  coordinator = await api.user('coordinator');
  otherCoordinator = await api.user('coordinator');
  marker = await api.user('marker');
  second = await api.user('marker');
  submission = await api.submission(coordinator, [marker, second]);
});
afterAll(() => api.stop());

const coordinatorRoutes = () => {
  const assignment = `/api/assignments/${submission.assignment.id}`;
  return [
    ['get', '/api/markers'],
    ['get', '/api/people'],
    ['post', '/api/people'],
    ['post', `/api/people/${marker.id}/invitation`],
    ['get', '/api/assignments'],
    ['post', '/api/assignments'],
    ['get', assignment],
    ['post', `${assignment}/submissions`],
    ['post', `${assignment}/allocations`],
    ['get', `${assignment}/final-marks.csv`],
    ['post', `${assignment}/import-uploads`],
    ['post', `${assignment}/imports`],
    ['post', `/api/submissions/${submission.submissionId}/file-uploads`],
    ['put', `/api/submissions/${submission.submissionId}/file`],
    ['get', `${assignment}/imports`],
    ['get', `${assignment}/imports/${submission.assignment.id}/rejected.csv`],
    ['get', `${assignment}/allocation`],
    ['post', `${assignment}/allocation/preview`],
    ['post', `${assignment}/allocation`],
    ['get', `${assignment}/analysis`],
    ['post', `/api/submissions/${submission.submissionId}/settlement`],
    ['post', `/api/submissions/${submission.submissionId}/corrections`],
  ] as const;
};
const markerRoutes = () =>
  [
    ['get', '/api/queue'],
    ['get', `/api/submissions/${submission.submissionId}/mark`],
    ['put', `/api/submissions/${submission.submissionId}/mark`],
    ['post', `/api/submissions/${submission.submissionId}/mark/submit`],
  ] as const;

const sharedRoutes = () =>
  [
    ['get', '/api/auth/me'],
    ['post', '/api/auth/logout'],
    ['post', '/api/auth/password'],
    ['get', '/api/events'],
    ['get', `/api/submissions/${submission.submissionId}/comparison`],
    ['get', `/api/submissions/${submission.submissionId}/file`],
  ] as const;
const PUBLIC = [
  'get /api/health',
  'post /api/auth/login',
  'post /api/auth/password-reset-requests',
  'post /api/auth/password-resets',
];

describe('roles', () => {
  it('no route of the API is missing in the lists of this file', async () => {
    const file = await readFile(new URL('../../../openapi.json', import.meta.url), 'utf8');
    const { paths } = JSON.parse(file) as { paths: Record<string, object> };
    const all = Object.entries(paths).flatMap(([path, methods]) => Object.keys(methods).map((method) => `${method} ${path}`));
    const pattern = (path: string) => path.replace(/[0-9a-f-]{36}/, '{id}').replace(/[0-9a-f-]{36}/, '{importId}');
    const listed = [...coordinatorRoutes(), ...markerRoutes(), ...sharedRoutes()].map(
      ([method, path]) => `${method} ${pattern(path)}`,
    );
    expect([...listed, ...PUBLIC].sort()).toEqual(all.sort());
  });

  it('every route needs a session', async () => {
    for (const [method, path] of [...coordinatorRoutes(), ...markerRoutes(), ...sharedRoutes()]) {
      const response = await api.send(method, path);
      expect(response.status, `${method} ${path}`).toBe(401);
    }
  });

  it('a marker cannot use coordinator routes, and the other way round', async () => {
    for (const [method, path] of coordinatorRoutes()) {
      expect((await api.send(method, path, marker)).status, `${method} ${path}`).toBe(403);
    }
    for (const [method, path] of markerRoutes()) {
      expect((await api.send(method, path, coordinator)).status, `${method} ${path}`).toBe(403);
    }
  });
});

describe('ownership', () => {
  it('a coordinator cannot reach the assignment of another coordinator', async () => {
    const assignment = `/api/assignments/${submission.assignment.id}`;
    await api.get(assignment, otherCoordinator).expect(404);
    await api.get(`${assignment}/final-marks.csv`, otherCoordinator).expect(404);
    await api
      .post(`${assignment}/submissions`, otherCoordinator, { reference: 'X', work: 'X' })
      .expect(404);
    await api
      .post(`${assignment}/allocations`, otherCoordinator, {
        submissionIds: [submission.submissionId],
        markerIds: [marker.id, second.id],
      })
      .expect(404);
    await api.get(`/api/submissions/${submission.submissionId}/comparison`, otherCoordinator).expect(404);
    await api
      .post(`/api/submissions/${submission.submissionId}/settlement`, otherCoordinator, {
        points: 1,
        reason: 'Not mine',
      })
      .expect(404);
    const markerIds = [marker.id, second.id];
    await api.get(`${assignment}/imports`, otherCoordinator).expect(404);
    await api.get(`${assignment}/allocation`, otherCoordinator).expect(404);
    await api.post(`${assignment}/allocation/preview`, otherCoordinator, { markerIds }).expect(404);
    await api
      .post(`${assignment}/allocation`, otherCoordinator, { markerIds, seed: 1, hash: 'a'.repeat(64) })
      .expect(404);
    await api.get(`${assignment}/analysis`, otherCoordinator).expect(404);
    await api.post(`${assignment}/import-uploads`, otherCoordinator, { name: 'a.csv', size: 10 }).expect(404);
    await api
      .post(`/api/submissions/${submission.submissionId}/file-uploads`, otherCoordinator, { type: 'application/pdf', size: 10 })
      .expect(404);
    expect(await api.db.rows('select 1 from stored_file where created_by = $1', [otherCoordinator.id])).toEqual([]);
    const list = await api.get('/api/assignments', otherCoordinator).expect(200);
    expect(list.body).toEqual([]);
  });

  it('a marker cannot write to a submission that is not assigned to them', async () => {
    const stranger = await api.user('marker');
    await api
      .put(`/api/submissions/${submission.submissionId}/mark`, stranger, { version: 0, lines: submission.lines(10) })
      .expect(404);
    await api.submit(submission, stranger, 10).expect(404);
  });
});

describe('requests from another site', () => {
  const assignment = { course: 'C', title: 'T', tolerance: 5, lineTolerance: null, rubric: [{ title: 'D', guidance: '', maxPoints: 20 }] };
  const host = () => new URL(api.get('/').url).host;

  it('cannot change anything, and cannot sign a visitor in', async () => {
    const user = await api.user('marker');
    const foreign: Record<string, string>[] = [
      { origin: 'https://evil.example' },
      { origin: 'null' },
      { origin: 'not an address' },
      { 'sec-fetch-site': 'cross-site' },
      { 'sec-fetch-site': 'same-site' },
      { 'sec-fetch-site': 'cross-site', origin: `http://${host()}` },
    ];
    for (const headers of foreign) {
      const about = JSON.stringify(headers);
      const created = await api.post('/api/assignments', coordinator, assignment).set(headers);
      expect(created.status, about).toBe(403);
      const signedIn = await api.post('/api/auth/login', undefined, { email: user.email, password: PASSWORD }).set(headers);
      expect(signedIn.status, about).toBe(403);
      expect(signedIn.headers['set-cookie'], about).toBeUndefined();
    }
  });

  it('are told apart from our own page, from a page behind a proxy, and from a script', async () => {
    const own: Record<string, string>[] = [
      { 'sec-fetch-site': 'same-origin', origin: `http://${host()}` },
      { 'sec-fetch-site': 'none' },
      { origin: 'https://marks.example', 'x-forwarded-host': 'marks.example' },
      {},
    ];
    for (const headers of own) {
      const created = await api.post('/api/assignments', coordinator, assignment).set(headers);
      expect(created.status, JSON.stringify(headers)).toBe(201);
    }
    await api.get('/api/assignments', coordinator).set('sec-fetch-site', 'cross-site').expect(200);
  });

  it('cannot use a form, which a browser sends without asking', async () => {
    const user = await api.user('marker');
    await api
      .send('post', '/api/auth/login')
      .type('form')
      .send({ email: user.email, password: PASSWORD })
      .expect(400);
  });
});

describe('a character that the database cannot store', () => {
  it('is refused as bad input, wherever it is typed', async () => {
    const nul = 'a\0b';
    const line = { title: 'D', guidance: '', maxPoints: 20 };
    const valid = { course: 'C', title: 'T', tolerance: 5, lineTolerance: null, rubric: [line] };
    await api.post('/api/assignments', coordinator, { ...valid, title: nul }).expect(400);
    await api.post('/api/assignments', coordinator, { ...valid, rubric: [{ ...line, guidance: nul }] }).expect(400);
    await api.post('/api/auth/login', undefined, { email: nul, password: 'x' }).expect(400);
    await api.get(`/api/assignments/${submission.assignment.id}?search=a%00b`, coordinator).expect(400);
    const path = `/api/submissions/${submission.submissionId}`;
    await api.put(`${path}/mark`, marker, { version: 0, lines: submission.lines(10, nul) }).expect(400);
    await api.post(`${path}/settlement`, coordinator, { points: 1, reason: nul }).expect(400);
  });
});

describe('assignments', () => {
  const valid = {
    course: 'Databases',
    title: 'Report',
    tolerance: 5,
    lineTolerance: null,
    rubric: [{ title: 'Design', guidance: '', maxPoints: 20 }],
  };

  it('validates input and names the field', async () => {
    const response = await api
      .post('/api/assignments', coordinator, { ...valid, tolerance: -1, rubric: [] })
      .expect(400);
    expect(response.body.message.join(' ')).toMatch(/tolerance.*rubric/);
    await api.get('/api/assignments/not-a-uuid', coordinator).expect(400);
  });

  it('refuses the same reference twice', async () => {
    const path = `/api/assignments/${submission.assignment.id}/submissions`;
    await api.post(path, coordinator, { reference: 'S-001', work: 'Again' }).expect(409);
  });

  it('needs two different markers, who are markers', async () => {
    const fresh = await api.submission(coordinator);
    const allocate = (markerIds: string[]) =>
      api.post(`/api/assignments/${fresh.assignment.id}/allocations`, coordinator, {
        submissionIds: [fresh.submissionId],
        markerIds,
      });
    await allocate([marker.id, marker.id]).expect(400);
    await allocate([marker.id, coordinator.id]).expect(400);
    await allocate([marker.id, second.id]).expect(204);
    await allocate([marker.id, second.id]).expect(409);
  });
});

describe('the list of submissions', () => {
  it('comes in pages, with a search and a filter, and the counts stay complete', async () => {
    const many = await api.submission(coordinator, [marker, second]);
    const id = many.assignment.id;
    await api.db.rows(
      `insert into submission (assignment_id, reference, work)
       select $1, 'P-' || lpad(n::text, 3, '0'), 'x' from generate_series(1, 120) n`,
      [id],
    );
    await api.db.rows(`insert into submission (assignment_id, reference, work) values ($1, '100%_done', 'x')`, [id]);
    const page = async (query: string) => (await api.get(`/api/assignments/${id}?${query}`, coordinator).expect(200)).body;

    const first = await page('');
    expect(first).toMatchObject({ matching: 122, page: 1, pages: 3 });
    expect(first.progress).toEqual({ unassigned: 121, marking: 1, review: 0, final: 0 });
    expect(first.submissions).toHaveLength(50);
    expect(first.unassigned).toHaveLength(50);
    const all = [first, await page('page=2'), await page('page=3')].flatMap((view) =>
      view.submissions.map((row: { reference: string }) => row.reference),
    );
    expect(new Set(all).size).toBe(122);
    expect(await page('page=99')).toMatchObject({ page: 3 });

    expect((await page('search=p-01')).matching).toBe(10);
    expect(await page('status=marking')).toMatchObject({ matching: 1, submissions: [{ reference: 'S-001' }] });
    // % and _ are letters here, not patterns.
    expect((await page('search=%25_')).matching).toBe(1);
    await api.get(`/api/assignments/${id}?status=secret`, coordinator).expect(400);
  });

  it('shows the reviews with the largest difference first', async () => {
    const done = await api.submission(coordinator, [marker, second]);
    const id = done.assignment.id;
    await api.submit(done, marker, 70);
    await api.submit(done, second, 50);
    const added = await api.post(`/api/assignments/${id}/submissions`, coordinator, { reference: 'A-2', work: 'x' });
    const wider = { ...done, submissionId: added.body.id };
    await api
      .post(`/api/assignments/${id}/allocations`, coordinator, { submissionIds: [added.body.id], markerIds: [marker.id, second.id] })
      .expect(204);
    await api.submit(wider, marker, 90);
    await api.submit(wider, second, 20);
    const { body } = await api.get(`/api/assignments/${id}`, coordinator).expect(200);
    expect(body.reviews.map((row: { difference: number }) => row.difference)).toEqual([70, 20]);
  });
});

describe('CSV export', () => {
  it('holds final marks only, and disarms spreadsheet formulas', async () => {
    const done = await api.submission(coordinator, [marker, second]);
    const path = `/api/assignments/${done.assignment.id}`;
    await api
      .post(`${path}/submissions`, coordinator, { reference: 'S-002', work: 'Not marked' })
      .expect(201);
    await api.submit(done, marker, 80).expect(200);
    await api.submit(done, second, 50).expect(200);
    const empty = await api.get(`${path}/final-marks.csv`, coordinator).expect(200);
    expect(empty.text.trim().split('\r\n')).toHaveLength(1);
    await api
      .post(`/api/submissions/${done.submissionId}/settlement`, coordinator, {
        points: 65,
        reason: '=SUM(A1), "quoted"',
      })
      .expect(204);
    const response = await api.get(`${path}/final-marks.csv`, coordinator).expect(200);
    expect(response.headers['content-type']).toContain('text/csv');
    expect(response.headers['content-disposition']).toContain('attachment');
    const lines = response.text.trim().split('\r\n');
    expect(lines).toHaveLength(2);
    // Without the byte order mark, a spreadsheet shows "Café" as "CafÃ©".
    expect(response.text.startsWith('\uFEFF"reference"')).toBe(true);
    expect(lines[1]).toBe(
      `"S-001","Test marker","80","Test marker","50","30","65","decision","'=SUM(A1), ""quoted"""`,
    );
  });
});

describe('signing in', () => {
  const login = (email: string, password: string) => api.post('/api/auth/login', undefined, { email, password });

  it('sets an httpOnly cookie and never returns the password hash', async () => {
    const user = await api.user('marker');
    const response = await login(user.email.toUpperCase(), PASSWORD).expect(200);
    const cookie = String(response.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Secure/);
    expect(response.body).toEqual({ id: user.id, name: user.name, email: user.email, role: 'marker' });
    const [stored] = await api.db.rows('select password_hash from app_user where id = $1', [user.id]);
    expect(stored!.password_hash).not.toContain(PASSWORD);
  });

  it('gives the same answer for a wrong password and an unknown address', async () => {
    const user = await api.user('marker');
    const wrong = await login(user.email, 'wrong').expect(401);
    const unknown = await login('nobody@example.com', 'wrong').expect(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it('blocks an account after five failures, also when they arrive together', async () => {
    const user = await api.user('marker');
    const responses = await Promise.all(Array.from({ length: 8 }, () => login(user.email, 'wrong')));
    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 401)).toHaveLength(5);
    expect(statuses.filter((status) => status === 429)).toHaveLength(3);
    await login(user.email, PASSWORD).expect(429);
  });

  it('ends the session on the server when signing out', async () => {
    const user = await api.user('marker');
    await api.get('/api/auth/me', user).expect(200);
    await api.post('/api/auth/logout', user).expect(204);
    await api.get('/api/auth/me', user).expect(401);
  });

  it('refuses an expired session', async () => {
    const user = await api.user('marker');
    await api.owner.query(`update session set expires_at = now() - interval '1 minute' where user_id = $1`, [user.id]);
    await api.get('/api/auth/me', user).expect(401);
  });
});
