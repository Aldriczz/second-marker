/** The gap between two marks as percentages of a scale, split at the tolerance. */
export function gapOnScale(first: number, second: number, max: number, tolerance: number) {
  const gap = Math.abs(first - second);
  const allowed = Math.min(gap, tolerance);
  const percent = (points: number) => (points / max) * 100;
  return {
    start: percent(Math.min(first, second)),
    allowed: percent(allowed),
    excess: percent(gap - allowed),
  };
}

/** Points as typed. An empty field is null, which is different from zero points. */
export function parsePoints(text: string, max: number, step = 0.5): number | null | 'invalid' {
  const typed = text.trim().replace(',', '.');
  if (typed === '') return null;
  if (!/^\d+(\.\d+)?$/.test(typed)) return 'invalid';
  const points = Number(typed);
  return points <= max && Number.isInteger(points / step) ? points : 'invalid';
}

/** Where a value sits between two ends, in percent, never outside them. */
export function place(value: number, low: number, high: number): number {
  return Math.min(100, Math.max(0, ((value - low) / (high - low)) * 100));
}

/** The smallest end of a scale that holds every value and divides into four round steps. */
export function niceLimit(largest: number): number {
  const step = [1, 2, 3, 4, 5, 10, 20, 25, 50].find((size) => size * 4 >= largest) ?? Math.ceil(largest / 4);
  return step * 4;
}

/** "60", or "60 or 61" when it cannot be divided evenly. */
export function spread(counts: number[]): string {
  const [low, high] = [Math.min(...counts), Math.max(...counts)];
  if (low === high) return String(low);
  return high - low === 1 ? `${low} or ${high}` : `${low} to ${high}`;
}
