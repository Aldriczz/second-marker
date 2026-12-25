import { monitorEventLoopDelay } from 'node:perf_hooks';
import { setTimeout } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { isLinked, type MetPair, pairKey, planAllocation } from './plan.ts';

const names = (count: number) => Array.from({ length: count }, (_, n) => `m${n}`);

function summarise(plan: [string, string][], markers: string[], before: MetPair[] = []) {
  const load = new Map(markers.map((marker) => [marker, 0]));
  const met = new Map<string, number>();
  const add = (first: string, second: string, count: number) => {
    for (const marker of [first, second]) if (load.has(marker)) load.set(marker, load.get(marker)! + count);
    met.set(pairKey(first, second), (met.get(pairKey(first, second)) ?? 0) + count);
  };
  for (const pair of before) add(pair.first, pair.second, pair.count);
  for (const [first, second] of plan) add(first, second, 1);
  const loads = [...load.values()];
  return { loads, difference: Math.max(...loads) - Math.min(...loads), mostMet: Math.max(0, ...met.values()) };
}

/** Small and large cases, each with its own seed. */
function* cases(): Generator<{ submissions: number; markers: string[]; seed: number }> {
  let seed = 0;
  for (let markers = 2; markers <= 25; markers++) {
    for (const submissions of [1, 2, 3, markers - 1, markers, markers + 1, markers * 3 + 1, markers * 11]) {
      for (let repeat = 0; repeat < 4; repeat++) yield { submissions, markers: names(markers), seed: seed++ };
    }
  }
}

describe('planAllocation', () => {
  it('gives every submission two different markers, in 768 generated cases', async () => {
    let count = 0;
    for (const { submissions, markers, seed } of cases()) {
      const plan = await planAllocation(submissions, markers, [], seed);
      expect(plan).toHaveLength(submissions);
      for (const [first, second] of plan) {
        expect(first).not.toBe(second);
        expect(markers).toContain(first);
        expect(markers).toContain(second);
      }
      count++;
    }
    expect(count).toBe(768);
  });

  it('never lets two markers differ by more than one submission', async () => {
    for (const { submissions, markers, seed } of cases()) {
      const { difference } = summarise(await planAllocation(submissions, markers, [], seed), markers);
      expect(difference, `${submissions} submissions, ${markers.length} markers`).toBeLessThanOrEqual(1);
    }
  });

  it('spreads the pairs: no pair meets more than once above an even share, rounded up', async () => {
    for (const { submissions, markers, seed } of cases()) {
      const even = Math.ceil(submissions / ((markers.length * (markers.length - 1)) / 2));
      const { mostMet } = summarise(await planAllocation(submissions, markers, [], seed), markers);
      expect(mostMet, `${submissions} submissions, ${markers.length} markers`).toBeLessThanOrEqual(even + 1);
    }
  });

  it('links all markers as soon as there are as many submissions as markers', async () => {
    for (const { submissions, markers, seed } of cases()) {
      if (submissions < markers.length) continue;
      expect(isLinked(markers, await planAllocation(submissions, markers, [], seed)), `seed ${seed}`).toBe(true);
    }
  });

  it('counts the work that markers already have', async () => {
    const before = [
      { first: 'm0', second: 'm1', count: 10 },
      { first: 'm2', second: 'm3', count: 4 },
    ];
    for (let seed = 0; seed < 50; seed++) {
      const { loads } = summarise(await planAllocation(20, names(4), before, seed), names(4), before);
      expect(loads.sort()).toEqual([17, 17, 17, 17]);
    }
  });

  it('gives nothing to a marker who is far ahead', async () => {
    const before = [{ first: 'm0', second: 'left the team', count: 50 }];
    const plan = await planAllocation(9, names(4), before, 1);
    expect(plan.flat()).not.toContain('m0');
    expect(summarise(plan, ['m1', 'm2', 'm3']).loads).toEqual([6, 6, 6]);
  });

  it('gives the same plan for the same seed, and another one for another seed', async () => {
    expect(await planAllocation(40, names(7), [], 5)).toEqual(await planAllocation(40, names(7), [], 5));
    expect(await planAllocation(40, names(7), [], 5)).not.toEqual(await planAllocation(40, names(7), [], 6));
  });

  // The API answers nobody else while it plans. 60 markers and 20,000 rows are its limits.
  it('plans the largest allowed case without blocking the server for long', async () => {
    const delay = monitorEventLoopDelay({ resolution: 5 });
    delay.enable();
    await setTimeout(20);
    const { difference, mostMet } = summarise(await planAllocation(20_000, names(60), [], 1), names(60));
    // A pause is noticed only when the timer runs before it and after it.
    await setTimeout(20);
    delay.disable();
    // Usually about 80 ms. In one piece it would be more than 1,000, and the room between is for a busy computer.
    expect(delay.max / 1e6, 'longest pause in ms').toBeLessThan(500);
    expect(difference).toBeLessThanOrEqual(1);
    expect(mostMet).toBeLessThanOrEqual(13);
  });

  it('needs two markers', async () => {
    await expect(planAllocation(1, ['m0'], [], 1)).rejects.toThrow('two markers');
  });
});

describe('isLinked', () => {
  it('is false when two groups never meet', () => {
    expect(isLinked(names(4), [['m0', 'm1'], ['m2', 'm3']])).toBe(false);
    expect(isLinked(names(4), [['m0', 'm1'], ['m2', 'm3'], ['m1', 'm2']])).toBe(true);
  });
});
