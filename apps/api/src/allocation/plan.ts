// Who marks what. No database and no framework, so it can be tried on thousands of invented cases.
//
// For each submission:
//   1. take a marker with the least work,
//   2. give them the partner with the least work, and among those the one they met least often,
//   3. let chance decide when several are equal.
//
// Why the workload stays even: the two chosen markers always have the least work. If all markers have
// n or n + 1 submissions, then after the next one they still have n or n + 1, or n + 1 or n + 2.

import { setImmediate } from 'node:timers/promises';

export interface MetPair {
  first: string;
  second: string;
  count: number;
}

type Plan = [string, string][];

// Chance sometimes makes a poor start, such as groups that never meet. The best of a few plans is kept.
const TRIES = 20;

// Larger than any number of meetings, so the meetings count only between markers with equal work.
const WORK_FIRST = 1e9;

export const pairKey = (first: string, second: string) => [first, second].sort().join(' ');

export async function planAllocation(submissions: number, markers: string[], met: MetPair[], seed: number): Promise<Plan> {
  if (markers.length < 2) throw new Error('An allocation needs at least two markers.');
  // The order in which the markers arrive must not change the plan.
  const sorted = [...markers].sort();
  const random = randomNumbers(seed);
  let best: { plan: Plan; score: number } | null = null;
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const candidate = planOnce(submissions, sorted, met, random);
    if (!best || candidate.score < best.score) best = candidate;
    // Lets the server answer other requests between two tries.
    await setImmediate();
  }
  return best!.plan;
}

function planOnce(submissions: number, markers: string[], met: MetPair[], random: () => number) {
  const load = markers.map(() => 0);
  const together = markers.map(() => markers.map(() => 0));
  for (const { first, second, count } of met) {
    const [a, b] = [markers.indexOf(first), markers.indexOf(second)];
    // A partner who is not chosen this time still counts as work.
    if (a !== -1) load[a]! += count;
    if (b !== -1) load[b]! += count;
    if (a !== -1 && b !== -1) {
      together[a]![b]! += count;
      together[b]![a]! += count;
    }
  }

  const plan: Plan = [];
  for (let submission = 0; submission < submissions; submission++) {
    const a = pickLeast(load.length, (marker) => load[marker]!, random);
    const cost = (marker: number) => load[marker]! * WORK_FIRST + together[a]![marker]!;
    const b = pickLeast(load.length, (marker) => (marker === a ? Infinity : cost(marker)), random);
    load[a]!++;
    load[b]!++;
    together[a]![b]!++;
    together[b]![a]!++;
    plan.push([markers[a]!, markers[b]!]);
  }

  // Squares punish one pair that meets often more than many pairs that meet a little more.
  const repeats = together.flat().reduce((sum, count) => sum + count ** 2, 0);
  const all: Plan = [...plan, ...met.map((pair): [string, string] => [pair.first, pair.second])];
  return { plan, score: isLinked(markers, all) ? repeats : repeats + 1e12 };
}

/** The position with the smallest cost. Chance decides between equals. */
function pickLeast(count: number, cost: (position: number) => number, random: () => number): number {
  let least = Infinity;
  let choices: number[] = [];
  for (let position = 0; position < count; position++) {
    const here = cost(position);
    if (here > least) continue;
    if (here < least) choices = [];
    least = here;
    choices.push(position);
  }
  return choices[Math.floor(random() * choices.length)]!;
}

/** The analysis can compare two markers only when a chain of shared submissions joins them. */
export function isLinked(markers: string[], pairs: Iterable<[string, string]>): boolean {
  const partners = new Map<string, Set<string>>();
  for (const [first, second] of pairs) {
    partners.set(first, (partners.get(first) ?? new Set()).add(second));
    partners.set(second, (partners.get(second) ?? new Set()).add(first));
  }
  const reached = new Set([markers[0]!]);
  // A Set also visits what is added while it is being read.
  for (const marker of reached) for (const partner of partners.get(marker) ?? []) reached.add(partner);
  return markers.every((marker) => reached.has(marker));
}

/** mulberry32, a small public-domain generator. Math.random cannot be started from a seed. */
function randomNumbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
