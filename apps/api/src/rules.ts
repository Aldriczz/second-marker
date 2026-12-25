// The marking rules, with no database and no framework, so each one can be read and tested alone.
//
// Markers give whole or half points. An average can therefore end in a quarter. Halves and
// quarters are stored exactly by a JavaScript number, so no result here needs rounding.

export const SUBMISSION_STATUSES = ['unassigned', 'marking', 'review', 'final'] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];
export type SubmissionEvent = 'allocate' | 'marks_agree' | 'marks_differ' | 'settle' | 'correct';

export interface LinePair {
  first: number;
  second: number;
  maxPoints: number;
}

export interface Comparison {
  difference: number;
  average: number;
}

export function compareMarks(first: number, second: number): Comparison {
  return { difference: Math.abs(first - second), average: (first + second) / 2 };
}

/** The line tolerance is a share of the maximum in percent. Null means that only the total counts. */
export function isFarApart({ first, second, maxPoints }: LinePair, lineTolerance: number | null): boolean {
  return lineTolerance !== null && Math.abs(first - second) * 100 > lineTolerance * maxPoints;
}

/** Two marks can have the same total and still disagree about everything, so the lines count too. */
export function needsReview(difference: number, tolerance: number, linesFarApart: number): boolean {
  return difference > tolerance || linesFarApart > 0;
}

const TRANSITIONS: Record<SubmissionStatus, Partial<Record<SubmissionEvent, SubmissionStatus>>> = {
  unassigned: { allocate: 'marking' },
  marking: { marks_agree: 'final', marks_differ: 'review' },
  review: { settle: 'final' },
  final: { correct: 'final' },
};

/** Returns null when the event is not allowed in this status. */
export function nextStatus(status: SubmissionStatus, event: SubmissionEvent): SubmissionStatus | null {
  return TRANSITIONS[status][event] ?? null;
}

/** A submission leaves "marking" only when both marks are in, so its status answers the question. */
export function canSeeBothMarks(status: SubmissionStatus): boolean {
  return status === 'review' || status === 'final';
}

export function isValidPoints(points: number, maxPoints: number): boolean {
  return Number.isInteger(points * 2) && points >= 0 && points <= maxPoints;
}

export function isValidFinalMark(points: number, maxTotal: number): boolean {
  return Number.isInteger(points * 4) && points >= 0 && points <= maxTotal;
}
