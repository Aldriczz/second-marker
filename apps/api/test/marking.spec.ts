import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TestApi, type TestSubmission, type TestUser } from './helpers.ts';

let api: TestApi;
let coordinator: TestUser;
let first: TestUser;
let second: TestUser;
let submission: TestSubmission;
let url: string;

beforeAll(async () => {
  api = await TestApi.start();
});
afterAll(() => api.stop());

beforeEach(async () => {
  coordinator = await api.user('coordinator', 'Coordinator');
  first = await api.user('marker', 'First Marker');
  second = await api.user('marker', 'Second Marker');
  submission = await api.submission(coordinator, [first, second]);
  url = `/api/submissions/${submission.submissionId}`;
});

const comparison = async () => (await api.get(`${url}/comparison`, coordinator).expect(200)).body;

describe('comparing two marks', () => {
  it('averages marks within the tolerance', async () => {
    expect((await api.submit(submission, first, 70)).body).toEqual({ outcome: 'waiting' });
    expect((await api.submit(submission, second, 78)).body).toEqual({ outcome: 'final' });
    const view = await comparison();
    expect(view.status).toBe('final');
    expect(view.finalMark).toMatchObject({ points: 74, method: 'average', decidedBy: null });
  });

  it('opens a review above the tolerance, with no final mark', async () => {
    await api.submit(submission, first, 70).expect(200);
    expect((await api.submit(submission, second, 78.5)).body).toEqual({ outcome: 'review' });
    const view = await comparison();
    expect(view).toMatchObject({ status: 'review', difference: 8.5, average: 74.25, finalMark: null });
  });
});

describe('comparing the rubric lines', () => {
  // Design is out of 60 and writing out of 40, so half of them is 30 and 20.
  const mark = (design: number, writing: number) => {
    const [first, second] = submission.lines(0);
    return { version: 0, lines: [{ ...first, points: design }, { ...second, points: writing }] };
  };
  const submitBoth = async (one: object, two: object) => {
    await api.post(`${url}/mark/submit`, first, one).expect(200);
    return (await api.post(`${url}/mark/submit`, second, two).expect(200)).body.outcome;
  };
  const useLineTolerance = async (percent: number) => {
    submission = await api.submission(coordinator, [first, second], percent);
    url = `/api/submissions/${submission.submissionId}`;
  };

  it('opens a review for one line that is far apart, although the totals are the same', async () => {
    await useLineTolerance(50);
    expect(await submitBoth(mark(50, 10), mark(20, 40))).toBe('review');
    const view = await comparison();
    expect(view).toMatchObject({ difference: 0, status: 'review', finalMark: null, lineTolerance: 50 });
    // 30 of 60 is exactly the half and allowed, 30 of 40 is not.
    expect(view.linesFarApart).toEqual([submission.assignment.rubric[1]!.id]);
    expect(view.history.at(-1)).toMatchObject({ kind: 'review_opened', newPoints: 0, note: 'Writing' });
  });

  it('averages lines that are exactly at the limit', async () => {
    await useLineTolerance(50);
    expect(await submitBoth(mark(40, 20), mark(30, 33))).toBe('final');
    expect((await comparison()).linesFarApart).toEqual([]);
  });

  it('looks at the total only when the assignment has no line tolerance', async () => {
    expect(await submitBoth(mark(60, 0), mark(20, 40))).toBe('final');
  });
});

describe('submitting a mark', () => {
  it('refuses a mark with a line left empty', async () => {
    const lines = submission.lines(70);
    lines[1]!.points = null;
    await api.post(`${url}/mark/submit`, first, { lines }).expect(400);
    await api.post(`${url}/mark/submit`, first, { version: 0, lines: lines.slice(0, 1) }).expect(400);
  });

  it('refuses points above the maximum, quarter points and lines of another rubric', async () => {
    const other = await api.submission(coordinator);
    const [line, rest] = submission.lines(60);
    for (const bad of [
      { ...line!, points: 60.5 },
      { ...line!, points: 10.25 },
      { ...line!, points: -1 },
      { ...line!, rubricLineId: other.assignment.rubric[0]!.id },
    ]) {
      await api.put(`${url}/mark`, first, { version: 0, lines: [bad, rest] }).expect(400);
    }
    await api.put(`${url}/mark`, first, { version: 0, lines: [line, line] }).expect(400);
  });

  it('cannot be changed or submitted again afterwards', async () => {
    await api.submit(submission, first, 70).expect(200);
    await api.submit(submission, first, 90).expect(409);
    await api.put(`${url}/mark`, first, { version: 1, lines: submission.lines(90) }).expect(409);
  });

  it('keeps a draft, and lets part of it be empty', async () => {
    const lines = submission.lines(55, 'Clear keys');
    lines[1]!.points = null;
    await api.put(`${url}/mark`, first, { version: 0, lines }).expect(200);
    const sheet = await api.get(`${url}/mark`, first).expect(200);
    expect(sheet.body.lines).toEqual(lines);
    expect(sheet.body.outcome).toBe('open');
  });

  it('refuses a save from an older version, and changes nothing', async () => {
    const saved = await api.put(`${url}/mark`, first, { version: 0, lines: submission.lines(55) }).expect(200);
    expect(saved.body).toEqual({ version: 1 });
    await api.put(`${url}/mark`, first, { version: 0, lines: submission.lines(20) }).expect(409);
    await api.submit(submission, first, 20).expect(409);
    const sheet = await api.get(`${url}/mark`, first).expect(200);
    expect(sheet.body).toMatchObject({ version: 1, outcome: 'open' });
    expect(sheet.body.lines[0].points).toBe(55);
  });

  it('two saves at the same moment from the same version leave one', async () => {
    const answers = await Promise.all(
      [30, 40].map((total) => api.put(`${url}/mark`, first, { version: 0, lines: submission.lines(total) })),
    );
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
  });

  it('saves a part of the lines and leaves the others alone', async () => {
    const [design, writing] = submission.lines(70);
    await api.put(`${url}/mark`, first, { version: 0, lines: [design] }).expect(200);
    await api.put(`${url}/mark`, first, { version: 1, lines: [writing] }).expect(200);
    const sheet = await api.get(`${url}/mark`, first).expect(200);
    expect(sheet.body.lines).toEqual([design, writing]);
  });
});

describe('settling a review', () => {
  const settle = (user: TestUser, body: object) => api.post(`${url}/settlement`, user, body);

  it('is refused before there is a review', async () => {
    await settle(coordinator, { points: 70, reason: 'Too early' }).expect(409);
    await api.submit(submission, first, 70).expect(200);
    await settle(coordinator, { points: 70, reason: 'Too early' }).expect(409);
  });

  it('is refused when the marks agreed', async () => {
    await api.submit(submission, first, 70);
    await api.submit(submission, second, 71);
    await settle(coordinator, { points: 90, reason: 'I prefer 90' }).expect(409);
  });

  describe('with an open review', () => {
    beforeEach(async () => {
      await api.submit(submission, first, 80);
      await api.submit(submission, second, 50);
    });

    it('stores the mark, the reason and the person, once', async () => {
      await settle(coordinator, { points: 66.5, reason: 'The design holds.' }).expect(204);
      const view = await comparison();
      expect(view.status).toBe('final');
      expect(view.finalMark).toMatchObject({
        points: 66.5,
        method: 'decision',
        reason: 'The design holds.',
        decidedBy: 'Coordinator',
      });
      await settle(coordinator, { points: 90, reason: 'Again' }).expect(409);
    });

    it('needs a reason and a possible mark', async () => {
      await settle(coordinator, { points: 66, reason: '   ' }).expect(400);
      await settle(coordinator, { points: 101, reason: 'Too high' }).expect(400);
      await settle(coordinator, { points: 66.1, reason: 'Not a quarter' }).expect(400);
    });

    it('two decisions at the same moment leave one', async () => {
      const responses = await Promise.all([
        settle(coordinator, { points: 60, reason: 'One' }),
        settle(coordinator, { points: 70, reason: 'Two' }),
      ]);
      expect(responses.map((response) => response.status).sort()).toEqual([204, 409]);
    });
  });
});

describe('history', () => {
  it('records every change of points with the old and the new value', async () => {
    await api.put(`${url}/mark`, first, { version: 0, lines: submission.lines(40) }).expect(200);
    await api.put(`${url}/mark`, first, { version: 1, lines: submission.lines(45) }).expect(200);
    await api.submit(submission, first, 45, '', 2).expect(200);
    await api.submit(submission, second, 45).expect(200);
    const { history } = await comparison();
    const changes = history.filter(
      (event: { actorName: string; kind: string }) =>
        event.actorName === 'First Marker' && event.kind === 'points_changed',
    );
    expect(changes).toMatchObject([
      { lineTitle: 'Design', oldPoints: null, newPoints: 40 },
      { lineTitle: 'Writing', oldPoints: null, newPoints: 0 },
      { lineTitle: 'Design', oldPoints: 40, newPoints: 45 },
    ]);
    expect(history[0].kind).toBe('allocated');
    expect(history.at(-1)).toMatchObject({ kind: 'averaged', newPoints: 45 });
  });

  it('cannot be edited or deleted, even by the owner of the table', async () => {
    const id = submission.submissionId;
    await expect(
      api.owner.query('update mark_event set new_points = 100 where submission_id = $1', [id]),
    ).rejects.toThrow('append-only');
    await expect(
      api.owner.query('delete from mark_event where submission_id = $1', [id]),
    ).rejects.toThrow('append-only');
  });
});

describe('correcting a final mark', () => {
  const correct = (user: TestUser, body: object) => api.post(`${url}/corrections`, user, body);
  const body = { points: 75.25, reason: 'A page was missing.', previousPoints: 72 };

  it('is refused while there is no final mark', async () => {
    await correct(coordinator, body).expect(409);
    await api.submit(submission, first, 80).expect(200);
    await api.submit(submission, second, 50).expect(200);
    await correct(coordinator, body).expect(409);
  });

  describe('with a final mark of 72', () => {
    beforeEach(async () => {
      await api.submit(submission, first, 70).expect(200);
      await api.submit(submission, second, 74).expect(200);
    });

    it('changes the mark and keeps the old one, where both markers can read it', async () => {
      await correct(coordinator, body).expect(204);
      const view = await comparison();
      expect(view.finalMark).toMatchObject({ points: 75.25, method: 'decision', decidedBy: 'Coordinator' });
      expect(view.history.at(-1)).toMatchObject({ kind: 'corrected', oldPoints: 72, newPoints: 75.25 });
      for (const marker of [first, second]) {
        const { body: seen } = await api.get(`${url}/comparison`, marker).expect(200);
        expect(seen.history).toBeNull();
        expect(seen.finalMark.corrections).toMatchObject([
          { oldPoints: 72, newPoints: 75.25, reason: 'A page was missing.', correctedBy: 'Coordinator' },
        ]);
        expect((await api.get('/api/queue', marker)).body[0].finalMark).toBe(75.25);
      }
      const csv = await api.get(`/api/assignments/${submission.assignment.id}/final-marks.csv`, coordinator).expect(200);
      expect(csv.text).toContain('75.25');
    });

    it('does not overwrite a mark that the coordinator has not seen', async () => {
      await correct(coordinator, body).expect(204);
      await correct(coordinator, { ...body, points: 60 }).expect(409);
      await correct(coordinator, { ...body, points: 60, previousPoints: 75.25 }).expect(204);
      expect((await comparison()).finalMark.corrections).toHaveLength(2);
    });

    it('two corrections at the same moment leave one', async () => {
      const answers = await Promise.all([60, 61].map((points) => correct(coordinator, { ...body, points })));
      expect(answers.map((answer) => answer.status).sort()).toEqual([204, 409]);
      expect((await comparison()).finalMark.corrections).toHaveLength(1);
    });

    it('needs a reason, a possible mark, a change, and the owner of the assignment', async () => {
      await correct(coordinator, { ...body, reason: ' ' }).expect(400);
      for (const points of [-1, 100.25, 70.1, 72]) await correct(coordinator, { ...body, points }).expect(400);
      await correct(first, body).expect(403);
      await correct(await api.user('coordinator'), body).expect(404);
      expect((await comparison()).finalMark.points).toBe(72);
    });

    it('is impossible in the database without an entry in the history', async () => {
      const change = 'update final_mark set points = 99 where submission_id = $1';
      await expect(api.db.rows(change, [submission.submissionId])).rejects.toThrow(/without a correction/);
      await correct(coordinator, body).expect(204);
      await correct(coordinator, { ...body, points: 72, previousPoints: 75.25 }).expect(204);
      // An entry about other points does not count.
      const other = api.db.transaction(async (client) => {
        await client.query(
          `insert into mark_event (submission_id, kind, old_points, new_points) values ($1, 'corrected', 72, 80)`,
          [submission.submissionId],
        );
        await client.query(change, [submission.submissionId]);
      });
      await expect(other).rejects.toThrow(/without a correction/);
      // The entry of an earlier correction does not open the door again.
      const again = 'update final_mark set points = 75.25 where submission_id = $1';
      await expect(api.db.rows(again, [submission.submissionId])).rejects.toThrow(/without a correction/);
    });
  });
});
