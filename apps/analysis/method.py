"""Who is stricter, who is less consistent, and how well do the markers agree?

Two markers read the same work, so the difference between their marks does not depend on how good the
work is. Everything about single markers here is built on that difference. Plain averages are not used,
because one marker may simply have received better work than another.
"""

from dataclasses import dataclass
from typing import Literal

import numpy as np
from scipy import stats
from scipy.sparse import csr_array
from scipy.sparse.csgraph import breadth_first_order, maximum_flow

# Chosen from the results of evaluate.py. See the table in README.md.
MIN_COMPARED = 10
MIN_COMPARED_SCATTER = 20
MIN_MARKERS = 3
# Groups of markers are compared only when at least this many submissions connect them.
MIN_LINK = 5
MIN_AGREEMENT = 30
# Aims at one false alarm in twenty analyses, counted over all markers and over both questions
# (leaning and scatter), so each question gets half. evaluate.py measured up to 5.6%.
ALPHA = 0.05 / 2
# A leaning can be certain and still too small to matter.
SMALLEST_LEANING = 0.02
SMALLEST_SCATTER_RATIO = 1.5
SHUFFLES = 1999

LeaningSignal = Literal["strict", "lenient", "no_signal", "not_enough_data"]
ScatterSignal = Literal["inconsistent", "no_signal", "not_enough_data"]


@dataclass(frozen=True)
class Pair:
    first: str
    first_points: float
    second: str
    second_points: float


@dataclass
class MarkerResult:
    id: str
    compared: int
    partners: int
    leaning_signal: LeaningSignal = "not_enough_data"
    # Points above or below the middle marker, with a 95% interval. The interval treats the middle marker as
    # known, so it is somewhat too short with few markers who are very different. See README.md.
    leaning: float | None = None
    leaning_low: float | None = None
    leaning_high: float | None = None
    scatter_signal: ScatterSignal = "not_enough_data"
    # The usual size of what is left after the leaning is removed, in points.
    scatter: float | None = None


@dataclass
class Agreement:
    icc: float
    icc_low: float
    icc_high: float
    typical_difference: float


@dataclass
class Result:
    submissions: int
    markers: list[MarkerResult]
    agreement: Agreement | None


def analyse(pairs: list[Pair], max_total: float) -> Result:
    # A fixed order, so that the same marks always give the same answer.
    pairs = sorted(_ordered(pair) for pair in pairs)
    pairs = [Pair(*pair) for pair in pairs]
    ids = sorted({marker for pair in pairs for marker in (pair.first, pair.second)})
    markers = {marker: MarkerResult(marker, *_counts(marker, pairs)) for marker in ids}
    linked, design, difference = _linked_part(pairs, ids)
    if len(linked) >= MIN_MARKERS:
        _compare(design, difference, [markers[marker] for marker in linked], max_total)
    return Result(len(pairs), list(markers.values()), _agreement(pairs))


def _ordered(pair: Pair) -> tuple[str, float, str, float]:
    if pair.first <= pair.second:
        return (pair.first, pair.first_points, pair.second, pair.second_points)
    return (pair.second, pair.second_points, pair.first, pair.first_points)


def _counts(marker: str, pairs: list[Pair]) -> tuple[int, int]:
    others = [p.second if p.first == marker else p.first for p in pairs if marker in (p.first, p.second)]
    return len(others), len(set(others))


def _linked_part(pairs: list[Pair], ids: list[str]) -> tuple[list[str], np.ndarray, np.ndarray]:
    """The largest group of markers that can be compared, and one row for each of its submissions.

    A row has +1 for the first marker and -1 for the second. When only a few submissions connect two
    groups, the comparison of the groups depends on those few marks. They are left out then, and the
    groups stay apart.
    """
    if not pairs:
        return [], np.empty((0, 0)), np.empty(0)
    index = {marker: number for number, marker in enumerate(ids)}
    first = np.array([index[p.first] for p in pairs])
    second = np.array([index[p.second] for p in pairs])
    difference = np.array([p.first_points - p.second_points for p in pairs])
    met = np.zeros((len(ids), len(ids)), dtype=np.int32)
    np.add.at(met, (first, second), 1)
    met += met.T
    groups = _well_linked(met, np.arange(len(ids)))
    members = max(groups, key=lambda group: met[np.ix_(group, group)].sum())
    kept = np.isin(first, members) & np.isin(second, members)
    rows = np.arange(kept.sum())
    design = np.zeros((len(rows), len(members)))
    design[rows, np.searchsorted(members, first[kept])] = 1
    design[rows, np.searchsorted(members, second[kept])] = -1
    return [ids[m] for m in members], design, difference[kept]


def _well_linked(met: np.ndarray, group: np.ndarray) -> list[np.ndarray]:
    """Splits a group until no part of it hangs on fewer than MIN_LINK submissions.

    The maximum flow between two markers is the number of submissions that would have to go before the
    two are no longer connected. What the flow leaves over shows on which side of the split a marker is.
    """
    links = csr_array(met[np.ix_(group, group)])
    for other in range(1, len(group)):
        flow = maximum_flow(links, 0, other)
        if flow.flow_value < MIN_LINK:
            left = csr_array(links - flow.flow)
            left.eliminate_zeros()
            side = np.zeros(len(group), dtype=bool)
            side[breadth_first_order(left, 0, return_predecessors=False)] = True
            return _well_linked(met, group[side]) + _well_linked(met, group[~side])
    return [group]


def _solver(design: np.ndarray) -> np.ndarray:
    """The matrix that turns differences into leanings by least squares.

    Only differences are known, so one more equation says that the leanings add up to zero. Without it
    a general pseudo-inverse must guess what is zero, and guesses wrong with thousands of submissions.
    """
    return np.linalg.solve(design.T @ design + 1 / design.shape[1], design.T)


def _leverage(design: np.ndarray, inverse: np.ndarray) -> np.ndarray:
    """How much each submission pulls the fitted line to itself, from 0 to 1."""
    return np.einsum("ij,ji->i", design, inverse)


def _compare(
    design: np.ndarray, difference: np.ndarray, markers: list[MarkerResult], max_total: float
) -> None:
    """Fills in the leaning and the scatter of the markers that have enough submissions."""
    inverse = _solver(design)
    leaning = inverse @ difference
    leftover = difference - design @ leaning
    leverage = _leverage(design, inverse)
    compared = np.abs(design).sum(axis=0)
    _compare_leaning(leaning, leftover / (1 - leverage), inverse, compared, markers, max_total)
    _compare_scatter(np.abs(design), leftover / np.sqrt(1 - leverage), compared, markers)


def _compare_leaning(
    leaning: np.ndarray,
    enlarged: np.ndarray,
    inverse: np.ndarray,
    compared: np.ndarray,
    markers: list[MarkerResult],
    max_total: float,
) -> None:
    count = len(markers)
    weight = inverse**2
    # HC3 standard errors (MacKinnon and White, 1985). The usual ones assume that all markers scatter
    # equally, and that is exactly what this analysis doubts.
    # The middle marker is itself uncertain, so the error is that of a marker against the others.
    error = np.sqrt(weight @ enlarged**2) * count / (count - 1)
    # The number of submissions that a leaning really rests on (Satterthwaite, 1946, for equal scatter).
    # With few of them the error is itself uncertain, and the t distribution makes up for that. The number
    # of all submissions would be far too large: 60 markers with 10 each gave a false alarm in one of ten.
    freedom = weight.sum(axis=1) ** 2 / (weight**2).sum(axis=1)
    enough = np.flatnonzero(compared >= MIN_COMPARED)
    # Measured from the middle marker. The mean would move with one very strict marker, and make the
    # others look lenient.
    centred = leaning - np.median(leaning)
    # Rounding leaves tiny numbers where the marks are identical. They are zero.
    centred[np.abs(centred) < 1e-9] = 0
    chance = 2 * stats.t.sf(np.abs(centred) / np.maximum(error, 1e-9), freedom)
    unlikely = _holm(chance[enough])
    margin = stats.t.ppf(0.975, freedom) * error
    for position, number in enumerate(enough):
        marker = markers[number]
        value = float(centred[number])
        marker.leaning = value
        marker.leaning_low = value - float(margin[number])
        marker.leaning_high = value + float(margin[number])
        marker.leaning_signal = "no_signal"
        if unlikely[position] and abs(value) >= SMALLEST_LEANING * max_total:
            marker.leaning_signal = "strict" if value < 0 else "lenient"


def _holm(chance: np.ndarray) -> np.ndarray:
    """Holm (1979). Asking about ten markers gives ten chances to be wrong, so each one must be surer."""
    unlikely = np.zeros(len(chance), dtype=bool)
    for step, position in enumerate(np.argsort(chance)):
        if chance[position] > ALPHA / (len(chance) - step):
            break
        unlikely[position] = True
    return unlikely


def _compare_scatter(
    membership: np.ndarray, leftover: np.ndarray, compared: np.ndarray, markers: list[MarkerResult]
) -> None:
    """The square of each leftover is the scatter of one marker plus the scatter of the other.

    Least squares divides it over the two, as Grubbs (1948) did for measuring instruments. Then the
    leftovers are shuffled over the submissions. If nobody is different, the order does not matter, so
    the shuffled results show what chance gives. The largest marker of each shuffle is kept, which
    accounts for looking at many markers at once (Westfall and Young, 1993).
    """
    enough = np.flatnonzero(compared >= MIN_COMPARED_SCATTER)
    if len(enough) < MIN_MARKERS or np.linalg.matrix_rank(membership) < len(markers):
        return
    split = np.linalg.pinv(membership)[enough]
    squares = leftover**2
    variance = split @ squares
    typical = float(np.median(variance))

    rng = np.random.default_rng(1)
    # One at a time. All shuffles of 20,000 submissions together would need 320 MB.
    shuffled = np.stack([split @ rng.permutation(squares) for _ in range(SHUFFLES)], axis=1)
    centre = shuffled.mean(axis=1)
    spread = np.maximum(shuffled.std(axis=1), 1e-9)
    largest = ((shuffled - centre[:, None]) / spread[:, None]).max(axis=0)
    standing = (variance - centre) / spread
    for position, number in enumerate(enough):
        marker = markers[number]
        marker.scatter = float(np.sqrt(max(variance[position], 0)))
        chance = (1 + np.sum(largest >= standing[position])) / (SHUFFLES + 1)
        larger = variance[position] > SMALLEST_SCATTER_RATIO**2 * max(typical, 1e-9)
        marker.scatter_signal = "inconsistent" if chance <= ALPHA and larger else "no_signal"


def _agreement(pairs: list[Pair]) -> Agreement | None:
    """ICC(1) of Shrout and Fleiss (1979), for submissions that each have their own two markers."""
    count = len(pairs)
    if count < MIN_AGREEMENT:
        return None
    marks = np.array([[pair.first_points, pair.second_points] for pair in pairs])
    between = 2 * marks.mean(axis=1).var(ddof=1)
    within = float(np.mean((marks[:, 0] - marks[:, 1]) ** 2)) / 2
    typical = float(np.median(np.abs(marks[:, 0] - marks[:, 1])))
    if between + within == 0:
        # Every mark is the same number. There is nothing to tell apart, so agreement has no meaning.
        return None
    if within == 0:
        return Agreement(1.0, 1.0, 1.0, typical)
    ratio = between / within
    low = ratio / stats.f.ppf(0.975, count - 1, count)
    high = ratio * stats.f.ppf(0.975, count, count - 1)
    icc = [(value - 1) / (value + 1) for value in (ratio, low, high)]
    return Agreement(*(float(value) for value in icc), typical)
