"""Invented marks with known problems. Used by the tests and by evaluate.py, never by the service."""

from dataclasses import dataclass, field

import numpy as np

from method import Pair

SCALE = 100
USUAL_SCATTER = 4.0


@dataclass
class Plan:
    """Leaning and scatter are given only for the markers that differ from the others."""

    markers: int = 8
    per_marker: int = 30
    leaning: dict[int, float] = field(default_factory=dict)
    scatter: dict[int, float] = field(default_factory=dict)
    # Two markers from the first half get work that is this much better, and a mixed pair gets half of it.
    # Plain averages then blame the wrong people.
    uneven_work: float = 0.0
    # Markers who work in separate groups, with this many submissions between a group and the next one.
    groups: int = 1
    links: int = 0


def simulate(plan: Plan, seed: int) -> list[Pair]:
    rng = np.random.default_rng(seed)
    leaning = np.array([plan.leaning.get(m, 0.0) for m in range(plan.markers)])
    scatter = np.array([plan.scatter.get(m, USUAL_SCATTER) for m in range(plan.markers)])
    pairs = []
    for first, second in _allocate_groups(plan, rng):
        quality = rng.normal(68, 12)
        half = plan.markers // 2
        quality += plan.uneven_work * ((first < half) + (second < half)) / 2
        marks = [quality + leaning[m] + rng.normal(0, scatter[m]) for m in (first, second)]
        # Markers give half points between zero and the maximum, so the simulation does too.
        rounded = [float(np.clip(np.round(mark * 2) / 2, 0, SCALE)) for mark in marks]
        pairs.append(Pair(f"m{first}", rounded[0], f"m{second}", rounded[1]))
    return pairs


def _allocate_groups(plan: Plan, rng: np.random.Generator) -> list[tuple[int, int]]:
    size = plan.markers // plan.groups
    chosen = []
    for group in range(plan.groups):
        chosen += [(group * size + a, group * size + b) for a, b in _allocate(size, plan.per_marker, rng)]
    # A ring, so three groups have three connections. Two groups have one.
    for group in range(plan.groups if plan.groups > 2 else plan.groups - 1):
        other = (group + 1) % plan.groups
        for _ in range(plan.links):
            a, b = rng.integers(size, size=2)
            chosen.append((group * size + int(a), other * size + int(b)))
    return chosen


def _allocate(markers: int, per_marker: int, rng: np.random.Generator) -> list[tuple[int, int]]:
    """The two markers with the least work, ties by chance.

    The API also gives a marker somebody they met less often, so its real plans are linked better.
    """
    load = np.zeros(markers)
    chosen = []
    for _ in range(markers * per_marker // 2):
        order = np.argsort(load + rng.random(markers) / 2)
        first, second = int(order[0]), int(order[1])
        load[[first, second]] += 1
        chosen.append((first, second))
    return chosen
