import { describe, expect, it } from 'vitest';
import { gapOnScale, niceLimit, parsePoints, place, spread } from './scale';

describe('gapOnScale', () => {
  it('splits a gap into the part inside the tolerance and the part above it', () => {
    expect(gapOnScale(80, 60, 100, 8)).toEqual({ start: 60, allowed: 8, excess: 12 });
  });

  it('has no excess when the gap is inside the tolerance', () => {
    expect(gapOnScale(60, 65, 100, 8)).toEqual({ start: 60, allowed: 5, excess: 0 });
  });

  it('returns percentages of the maximum', () => {
    expect(gapOnScale(10, 5, 20, 0)).toEqual({ start: 25, allowed: 0, excess: 25 });
  });
});

describe('parsePoints', () => {
  it('reads whole and half points, with a dot or a comma', () => {
    expect(parsePoints('7', 10)).toBe(7);
    expect(parsePoints('7.5', 10)).toBe(7.5);
    expect(parsePoints(' 7,5 ', 10)).toBe(7.5);
  });

  it('reads an empty field as no points yet, which is not zero', () => {
    expect(parsePoints('', 10)).toBeNull();
    expect(parsePoints('0', 10)).toBe(0);
  });

  it('refuses what the API would refuse', () => {
    for (const text of ['11', '-1', '7.25', 'seven', '1e1', '7.']) {
      expect(parsePoints(text, 10), text).toBe('invalid');
    }
  });
});

describe('parsePoints for a final mark', () => {
  it('allows quarter points, because an average can end in one', () => {
    expect(parsePoints('70.25', 100, 0.25)).toBe(70.25);
    expect(parsePoints('70.1', 100, 0.25)).toBe('invalid');
  });
});

describe('place', () => {
  it('gives the position in percent and stays on the scale', () => {
    expect(place(0, -10, 10)).toBe(50);
    expect(place(5, 0, 20)).toBe(25);
    expect(place(99, 0, 20)).toBe(100);
    expect(place(-99, 0, 20)).toBe(0);
  });
});

describe('niceLimit', () => {
  it('holds the largest value and divides into four round steps', () => {
    expect(niceLimit(3.2)).toBe(4);
    expect(niceLimit(4.1)).toBe(8);
    expect(niceLimit(17)).toBe(20);
    expect(niceLimit(500)).toBe(500);
  });
});

describe('spread', () => {
  it('says how even an allocation is', () => {
    expect(spread([5, 5])).toBe('5');
    expect(spread([5, 6, 5])).toBe('5 or 6');
    expect(spread([0, 9])).toBe('0 to 9');
  });
});
