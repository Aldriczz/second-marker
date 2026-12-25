import { describe, expect, it } from 'vitest';
import {
  canSeeBothMarks,
  compareMarks,
  isFarApart,
  isValidFinalMark,
  isValidPoints,
  needsReview,
  nextStatus,
  SUBMISSION_STATUSES,
} from './rules.ts';

describe('compareMarks', () => {
  it('gives the difference and the average, whoever is first', () => {
    expect(compareMarks(70, 75)).toEqual({ difference: 5, average: 72.5 });
    expect(compareMarks(75, 70)).toEqual(compareMarks(70, 75));
  });

  it('keeps the exact average of half points, without rounding', () => {
    expect(compareMarks(70, 70.5).average).toBe(70.25);
  });
});

describe('needsReview', () => {
  it('accepts a difference exactly equal to the tolerance, and nothing above it', () => {
    expect(needsReview(8, 8, 0)).toBe(false);
    expect(needsReview(8.5, 8, 0)).toBe(true);
  });

  it('with a tolerance of zero, only identical marks agree', () => {
    expect(needsReview(0, 0, 0)).toBe(false);
    expect(needsReview(0.5, 0, 0)).toBe(true);
  });

  it('is needed for one line that is far apart, also with the same total', () => {
    expect(needsReview(0, 8, 1)).toBe(true);
  });
});

describe('isFarApart', () => {
  it('accepts exactly the allowed share of the maximum, and nothing above it', () => {
    expect(isFarApart({ first: 5, second: 15, maxPoints: 20 }, 50)).toBe(false);
    expect(isFarApart({ first: 15, second: 4.5, maxPoints: 20 }, 50)).toBe(true);
  });

  it('does not lose a half point to rounding', () => {
    // 7% of 50 is 3.5, and 0.07 * 50 is a little more than that.
    expect(isFarApart({ first: 0, second: 3.5, maxPoints: 50 }, 7)).toBe(false);
    expect(isFarApart({ first: 0, second: 4, maxPoints: 50 }, 7)).toBe(true);
  });

  it('is never true without a line tolerance', () => {
    expect(isFarApart({ first: 0, second: 20, maxPoints: 20 }, null)).toBe(false);
  });
});

describe('nextStatus', () => {
  const allowed = {
    unassigned: { allocate: 'marking' },
    marking: { marks_agree: 'final', marks_differ: 'review' },
    review: { settle: 'final' },
    final: { correct: 'final' },
  } as const;
  const events = ['allocate', 'marks_agree', 'marks_differ', 'settle', 'correct'] as const;

  for (const status of SUBMISSION_STATUSES) {
    for (const event of events) {
      const expected = (allowed[status] as Record<string, string>)[event] ?? null;
      it(`${status} + ${event} gives ${expected ?? 'nothing'}`, () => {
        expect(nextStatus(status, event)).toBe(expected);
      });
    }
  }
});

describe('canSeeBothMarks', () => {
  it('is closed until both marks are submitted', () => {
    expect(canSeeBothMarks('unassigned')).toBe(false);
    expect(canSeeBothMarks('marking')).toBe(false);
  });

  it('is open once the marks have been compared', () => {
    expect(canSeeBothMarks('review')).toBe(true);
    expect(canSeeBothMarks('final')).toBe(true);
  });
});

describe('isValidPoints', () => {
  it('accepts whole and half points from zero to the maximum', () => {
    for (const points of [0, 0.5, 7, 9.5, 10]) expect(isValidPoints(points, 10)).toBe(true);
  });

  it('rejects anything else', () => {
    for (const points of [-0.5, 10.5, 3.25, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(isValidPoints(points, 10)).toBe(false);
    }
  });
});

describe('isValidFinalMark', () => {
  it('accepts quarter points, because the average of two half points can be one', () => {
    expect(isValidFinalMark(70.25, 100)).toBe(true);
    expect(isValidFinalMark(70.1, 100)).toBe(false);
    expect(isValidFinalMark(100.25, 100)).toBe(false);
    expect(isValidFinalMark(-1, 100)).toBe(false);
  });
});
