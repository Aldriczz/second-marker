import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestApi, type TestUser } from './helpers.ts';

let api: TestApi;
let coordinator: TestUser;
let first: TestUser;
let second: TestUser;

beforeAll(async () => {
  api = await TestApi.start();
  coordinator = await api.user('coordinator');
  first = await api.user('marker');
  second = await api.user('marker');
});
afterAll(() => api.stop());

describe('two markers submit at the same moment', () => {
  it('compares the marks once, never zero times or twice', async () => {
    for (let round = 0; round < 25; round++) {
      const submission = await api.submission(coordinator, [first, second]);
      const responses = await Promise.all([
        api.submit(submission, first, 70),
        api.submit(submission, second, 74),
      ]);
      expect(responses.map((response) => response.body.outcome).sort()).toEqual(['final', 'waiting']);
      const [stored] = await api.db.rows(
        `select s.status, f.points,
                (select count(*)::int from mark_event e
                 where e.submission_id = s.id and e.kind = 'averaged') as averaged
         from submission s left join final_mark f on f.submission_id = s.id where s.id = $1`,
        [submission.submissionId],
      );
      expect(stored, `round ${round}`).toEqual({ status: 'final', points: 72, averaged: 1 });
    }
  });

  it('makes both wait for the same row, so the second one sees the first', async () => {
    const submission = await api.submission(coordinator, [first, second]);
    const both = await api.whileBothWaitFor(submission.submissionId, () =>
      Promise.all([api.submit(submission, first, 90), api.submit(submission, second, 40)]),
    );
    const outcomes = both.map((response) => response.body.outcome).sort();
    expect(outcomes).toEqual(['review', 'waiting']);
  });

  it('the same marker submitting twice at once counts once', async () => {
    const submission = await api.submission(coordinator, [first, second]);
    const responses = await Promise.all([
      api.submit(submission, first, 70),
      api.submit(submission, first, 80),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
  });
});
