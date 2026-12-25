"""How often does the analysis find a planted problem, and how often is it wrong?

    uv run python evaluate.py            prints the tables of README.md, takes about half an hour

Every number is the share of many invented assignments, each made with its own seed.
"""

import sys
import time

import numpy as np

import method
from simulate import USUAL_SCATTER, Plan, simulate

SEEDS = int(sys.argv[1]) if len(sys.argv) > 1 else 1000
AMOUNTS = [6, 10, 15, 20, 30, 50, 100]


def is_alarm(marker: method.MarkerResult) -> bool:
    return marker.leaning_signal in ("strict", "lenient") or marker.scatter_signal == "inconsistent"


def share(values: list[bool]) -> str:
    return f"{100 * np.mean(values):.1f}%"


def table(title: str, header: list[str], rows: list[list[str]]) -> None:
    print(f"\n{title}\n\n| {' | '.join(header)} |\n|{'---|' * len(header)}")
    for row in rows:
        print(f"| {' | '.join(row)} |")


def found(plan: Plan, wanted: dict[str, str]) -> tuple[list[str], str]:
    """The share of seeds that find each planted marker, and that blame at least one other marker."""
    hits: dict[str, list[bool]] = {marker: [] for marker in wanted}
    wrong = []
    for seed in range(SEEDS):
        markers = method.analyse(simulate(plan, seed), 100).markers
        signals = {m.id: (m.leaning_signal, m.scatter_signal) for m in markers}
        for marker, signal in wanted.items():
            hits[marker].append(signal in signals[marker])
        wrong.append(any(is_alarm(m) for m in markers if m.id not in wanted))
    return [share(values) for values in hits.values()], share(wrong)


def looks(per_marker: int, first: int, every: int) -> list[str]:
    """False alarms with one look at the end, and with a look each time that more submissions are done."""
    at_the_end, at_any_look = [], []
    for seed in range(SEEDS):
        pairs = simulate(Plan(per_marker=per_marker), seed)
        # Marking does not finish in the order of the allocation.
        np.random.default_rng(seed).shuffle(pairs)
        alarms = [
            any(is_alarm(m) for m in method.analyse(pairs[:done], 100).markers)
            for done in range(first, len(pairs) + 1, every)
        ]
        at_the_end.append(alarms[-1])
        at_any_look.append(any(alarms))
    return [share(at_the_end), share(at_any_look)]


def interval_holds(plan: Plan) -> str:
    """How often the interval of a marker holds the true distance to the middle marker."""
    truth = np.array([plan.leaning.get(m, 0.0) for m in range(plan.markers)])
    truth -= np.median(truth)
    holds = [
        marker.leaning_low <= truth[int(marker.id[1:])] <= marker.leaning_high
        for seed in range(SEEDS)
        for marker in method.analyse(simulate(plan, seed), 100).markers
        if marker.leaning is not None
    ]
    return share(holds)


def advantage(plan: Plan) -> float:
    """How much better the work of the first half of the markers is on average, in points."""
    gaps = []
    for seed in range(100):
        work: dict[bool, list[float]] = {True: [], False: []}
        for pair in simulate(plan, seed):
            for marker in (pair.first, pair.second):
                work[int(marker[1:]) < plan.markers // 2].append((pair.first_points + pair.second_points) / 2)
        gaps.append(np.mean(work[True]) - np.mean(work[False]))
    return float(np.mean(gaps))


def naive_alarm(plan: Plan) -> str:
    """The method that this service replaces: a t-test of each marker's average against the rest."""
    from scipy import stats

    wrong = []
    for seed in range(SEEDS):
        marks: dict[str, list[float]] = {}
        for pair in simulate(plan, seed):
            marks.setdefault(pair.first, []).append(pair.first_points)
            marks.setdefault(pair.second, []).append(pair.second_points)
        chances = []
        for marker, own in marks.items():
            rest = [value for other, values in marks.items() if other != marker for value in values]
            chances.append(stats.ttest_ind(own, rest, equal_var=False).pvalue)
        wrong.append(min(chances) < 0.05 / len(chances))
    return share(wrong)


def main() -> None:
    started = time.perf_counter()
    print(f"{SEEDS} seeds for each row, marks out of 100, usual scatter {USUAL_SCATTER:g} points")
    print("8 markers in one group, unless a table says something else")

    rows = [[str(n), found(Plan(per_marker=n), {})[1]] for n in AMOUNTS]
    table("Nobody is different", ["Submissions for each marker", "At least one false alarm"], rows)

    rows = [
        [str(markers), str(n), found(Plan(markers=markers, per_marker=n), {})[1]]
        for markers in (3, 20, 40, 60)
        for n in (10, 20, 30)
    ]
    header = ["Markers", "Submissions for each marker", "At least one false alarm"]
    table("Nobody is different, smaller and larger teams", header, rows)

    rows = []
    for name, groups, per_marker in (("two groups of 4", 2, 30), ("four pairs in a ring", 4, 40)):
        for links in (1, 2, 3, 4, 5, 10):
            plan = Plan(per_marker=per_marker, groups=groups, links=links)
            rows.append([name, str(links), found(plan, {})[1]])
    header = ["Markers", "Submissions between two groups", "At least one false alarm"]
    table("Nobody is different, and groups share few submissions", header, rows)

    header = [
        "Submissions for each marker",
        "One look at the end",
        "A look after every 10 finished submissions",
    ]
    table("Nobody is different, and somebody looks again and again", header, [["50", *looks(50, 40, 10)]])

    rows = [
        [name, interval_holds(plan)]
        for name, plan in (
            ("8 markers, nobody is different", Plan()),
            ("8 markers, one is 6 points too strict", Plan(leaning={0: -6})),
            ("8 markers, one scatters by 12", Plan(scatter={3: 12})),
            (
                "5 markers, leanings of -6, -3, 0, 3 and 6",
                Plan(markers=5, leaning={0: -6, 1: -3, 3: 3, 4: 6}),
            ),
            (
                "5 markers, one scatters by 1 and four by 8",
                Plan(markers=5, scatter={0: 1, 1: 8, 2: 8, 3: 8, 4: 8}),
            ),
        )
    ]
    table(
        "How often the 95% interval holds the true leaning, 30 submissions for each marker",
        ["Case", "Share"],
        rows,
    )

    rows = []
    for size in (3, 5, 8):
        for n in AMOUNTS:
            (hit,), wrong = found(Plan(per_marker=n, leaning={0: -size}), {"m0": "strict"})
            rows.append([str(size), str(n), hit, wrong])
    header = ["Points too strict", "Submissions for each marker", "Found", "Another marker is blamed"]
    table("One strict marker", header, rows)

    rows = []
    for size in (6, 8, 12):
        for n in AMOUNTS:
            (hit,), wrong = found(Plan(per_marker=n, scatter={3: size}), {"m3": "inconsistent"})
            rows.append([f"{size} instead of {USUAL_SCATTER:g}", str(n), hit, wrong])
    header = ["Scatter in points", "Submissions for each marker", "Found", "Another marker is blamed"]
    table("One inconsistent marker", header, rows)

    rows = []
    wanted = {"m0": "strict", "m5": "lenient", "m3": "inconsistent"}
    for n in AMOUNTS:
        hits, wrong = found(Plan(per_marker=n, leaning={0: -5, 5: 5}, scatter={3: 10}), wanted)
        rows.append([str(n), *hits, wrong])
    header = [
        "Submissions for each marker",
        "Strict by 5",
        "Lenient by 5",
        "Scatter of 10",
        "Another marker is blamed",
    ]
    table("All three together", header, rows)

    rows = []
    for n in (30, 100):
        plan = Plan(per_marker=n, uneven_work=10)
        rows.append([str(n), naive_alarm(plan), found(plan, {})[1]])
    header = ["Submissions for each marker", "Plain averages", "This service"]
    gap = advantage(Plan(per_marker=100, uneven_work=10))
    table(
        f"False alarms when half of the markers get work that is {gap:.1f} points better on average",
        header,
        rows,
    )
    print(f"\n{time.perf_counter() - started:.0f} seconds")


if __name__ == "__main__":
    main()
