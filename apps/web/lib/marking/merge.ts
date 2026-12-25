import type { MarkLine, RubricLine } from '@contract';
import { parsePoints } from '../scale';

/** One line as it is typed. The points can be half a number, or no number at all. */
export interface Entry {
  points: string;
  comment: string;
}
export type Entries = Record<string, Entry>;

export function toEntries(lines: MarkLine[]): Entries {
  return Object.fromEntries(
    lines.map((line) => [
      line.rubricLineId,
      { points: line.points === null ? '' : String(line.points), comment: line.comment },
    ]),
  );
}

/** The server removes spaces around a comment and turns "7,5" into 7.5. That is not a change. */
export function isSame(a: Entry, b: Entry): boolean {
  const plain = (points: string) => points.trim().replace(',', '.');
  return (
    a.comment.trim() === b.comment.trim() &&
    (plain(a.points) === plain(b.points) ||
      (plain(a.points) !== '' && plain(b.points) !== '' && Number(plain(a.points)) === Number(plain(b.points))))
  );
}

/**
 * Joins two sets of changes that started from the same state. A line that only one side changed is
 * taken from that side. A line that both changed in different ways stays as it is here, and the
 * other version is returned as a conflict.
 */
export function mergeEntries(base: Entries, mine: Entries, theirs: Entries): { entries: Entries; conflicts: Entries } {
  const entries: Entries = {};
  const conflicts: Entries = {};
  for (const [id, their] of Object.entries(theirs)) {
    const own = mine[id] ?? their;
    const before = base[id] ?? their;
    if (isSame(own, before) || isSame(own, their)) entries[id] = isSame(own, their) ? own : their;
    else {
      entries[id] = own;
      if (!isSame(their, before)) conflicts[id] = their;
    }
  }
  return { entries, conflicts };
}

export const pointsOf = (line: RubricLine, entry: Entry) => parsePoints(entry.points, line.maxPoints);
