import { describe, expect, it } from 'vitest';
import { isSame, mergeEntries } from './merge';

const entry = (points: string, comment = '') => ({ points, comment });
const base = { a: entry('10'), b: entry('', '') };

describe('mergeEntries', () => {
  it('takes a line from the only side that changed it', () => {
    const { entries, conflicts } = mergeEntries(base, { a: entry('12'), b: entry('') }, { a: entry('10'), b: entry('5') });
    expect(entries).toEqual({ a: entry('12'), b: entry('5') });
    expect(conflicts).toEqual({});
  });

  it('asks about a line that both sides changed, and keeps the own version until then', () => {
    const { entries, conflicts } = mergeEntries(base, { ...base, a: entry('12') }, { ...base, a: entry('14') });
    expect(entries.a).toEqual(entry('12'));
    expect(conflicts).toEqual({ a: entry('14') });
  });

  it('has nothing to ask when both sides made the same change', () => {
    const same = { ...base, a: entry('12', 'Good') };
    expect(mergeEntries(base, same, { ...base, a: entry('12', 'Good') }).conflicts).toEqual({});
  });

  it('does not call the clean-up of the server a change', () => {
    // The page sent "7,5" and "Good ", and the server stored 7.5 and "Good". Then the marker went on typing.
    const sent = { ...base, a: entry('7,5', 'Good ') };
    const stored = { ...base, a: entry('7.5', 'Good') };
    const { entries, conflicts } = mergeEntries(sent, { ...base, a: entry('7,5', 'Good work') }, stored);
    expect(entries.a!.comment).toBe('Good work');
    expect(conflicts).toEqual({});
  });
});

it('empty points are not zero points', () => {
  expect(isSame(entry(''), entry('0'))).toBe(false);
  expect(isSame(entry('7,50'), entry('7.5'))).toBe(true);
});
