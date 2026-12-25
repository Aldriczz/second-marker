import tracemalloc

import numpy as np
import pytest
from scipy import stats

from method import Pair, analyse
from simulate import Plan, simulate

SEEDS = range(100)


def is_alarm(marker) -> bool:
    return marker.leaning_signal in ("strict", "lenient") or marker.scatter_signal == "inconsistent"


def results(plan: Plan, seed: int) -> dict:
    return {marker.id: marker for marker in analyse(simulate(plan, seed), 100).markers}


def rate(plan: Plan, marker: str, attribute: str, expected: str) -> float:
    return np.mean([getattr(results(plan, seed)[marker], attribute) == expected for seed in SEEDS])


def test_finds_a_strict_and_a_lenient_marker():
    plan = Plan(per_marker=40, leaning={0: -6, 5: 6})
    assert rate(plan, "m0", "leaning_signal", "strict") > 0.9
    assert rate(plan, "m5", "leaning_signal", "lenient") > 0.9


def test_finds_an_inconsistent_marker():
    plan = Plan(per_marker=60, scatter={3: 10})
    assert rate(plan, "m3", "scatter_signal", "inconsistent") > 0.9
    # Scatter is not a leaning.
    assert rate(plan, "m3", "leaning_signal", "no_signal") > 0.9


def test_rarely_raises_a_false_alarm_when_nobody_is_different():
    alarms = [
        any(
            m.leaning_signal in ("strict", "lenient") or m.scatter_signal == "inconsistent"
            for m in found.values()
        )
        for found in (results(Plan(per_marker=30), seed) for seed in SEEDS)
    ]
    assert np.mean(alarms) < 0.1


def test_rarely_raises_a_false_alarm_with_many_markers_and_little_data():
    alarms = [
        any(is_alarm(m) for m in results(Plan(markers=60, per_marker=10), seed).values())
        for seed in range(200)
    ]
    assert np.mean(alarms) < 0.03


def test_one_very_strict_marker_does_not_make_the_others_lenient():
    plan = Plan(per_marker=20, leaning={0: -8})
    blamed = [
        any(
            marker.leaning_signal != "no_signal"
            for marker in results(plan, seed).values()
            if marker.id != "m0"
        )
        for seed in SEEDS
    ]
    assert np.mean(blamed) < 0.08


def test_easy_work_does_not_make_a_marker_lenient():
    plan = Plan(per_marker=40, uneven_work=20)
    alarms = [m.leaning_signal != "no_signal" for seed in SEEDS for m in results(plan, seed).values()]
    assert np.mean(alarms) < 0.02


def test_estimates_the_leaning_in_points():
    estimates = [results(Plan(per_marker=60, leaning={0: -6}), seed)["m0"].leaning for seed in SEEDS]
    assert np.mean(estimates) == pytest.approx(-6, abs=0.3)


def test_the_interval_holds_the_true_leaning_about_95_times_out_of_100():
    plan = Plan(per_marker=40, leaning={0: -6})
    hits = [m.leaning_low <= -6 <= m.leaning_high for m in (results(plan, seed)["m0"] for seed in SEEDS)]
    assert np.mean(hits) > 0.9


def test_the_interval_is_wide_enough_with_little_data_and_an_inconsistent_marker():
    plan = Plan(per_marker=10, scatter={3: 12})
    markers = [marker for seed in SEEDS for marker in results(plan, seed).values()]
    known = [marker for marker in markers if marker.leaning is not None]
    assert np.mean([marker.leaning_low <= 0 <= marker.leaning_high for marker in known]) > 0.95


def test_stays_exact_with_thousands_of_submissions():
    for seed in range(10):
        found = results(Plan(markers=20, per_marker=500, leaning={0: -5}), seed)
        assert found["m0"].leaning == pytest.approx(-5, abs=1)
        assert all(marker.leaning_high - marker.leaning_low < 3 for marker in found.values())
        assert [marker.id for marker in found.values() if is_alarm(marker)] == ["m0"]


def test_the_largest_allowed_analysis_needs_little_memory():
    pairs = simulate(Plan(markers=60, per_marker=667), 1)
    tracemalloc.start()
    analyse(pairs, 100)
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    assert len(pairs) > 20_000
    assert peak < 150e6


def test_a_difference_that_is_certain_but_small_is_no_signal():
    found = results(Plan(per_marker=600, leaning={0: -1.2}, scatter={3: 4.9}), 1)
    assert found["m0"].leaning_high < 0
    assert found["m0"].leaning_signal == "no_signal"
    assert found["m3"].scatter > 4.5
    assert found["m3"].scatter_signal == "no_signal"


def test_says_not_enough_data_below_the_minimum():
    found = results(Plan(markers=6, per_marker=9, leaning={0: -20}), 1)
    assert {m.leaning_signal for m in found.values()} == {"not_enough_data"}
    assert {m.scatter_signal for m in found.values()} == {"not_enough_data"}


def test_two_markers_can_never_be_told_apart():
    pairs = [Pair("a", 60, "b", 70) for _ in range(100)]
    found = analyse(pairs, 100)
    assert [m.leaning_signal for m in found.markers] == ["not_enough_data"] * 2
    assert found.markers[0].leaning is None


def test_groups_that_never_met_are_not_compared():
    one = simulate(Plan(markers=6, per_marker=40), 1)
    other = [
        Pair(p.first.replace("m", "x"), p.first_points - 30, p.second.replace("m", "x"), p.second_points - 30)
        for p in simulate(Plan(markers=4, per_marker=40), 2)
    ]
    found = {m.id: m for m in analyse(one + other, 100).markers}
    assert found["m0"].leaning_signal == "no_signal"
    assert found["x0"].leaning_signal == "not_enough_data"


@pytest.mark.parametrize(("links", "compared"), [(1, 6), (4, 6), (5, 10)])
def test_two_groups_need_enough_submissions_between_them(links, compared):
    one = simulate(Plan(markers=6, per_marker=40), 1)
    other = [
        Pair(p.first.replace("m", "x"), p.first_points, p.second.replace("m", "x"), p.second_points)
        for p in simulate(Plan(markers=4, per_marker=40), 2)
    ]
    # One of the marks between the groups is a typing mistake.
    between = [Pair("m0", 90, "x0", 9), *[Pair(f"m{n}", 70, f"x{n % 4}", 70) for n in range(1, links)]]
    found = {m.id: m for m in analyse([*one, *other, *between], 100).markers}
    assert found["m0"].leaning_signal == "no_signal"
    assert len([m for m in found.values() if m.leaning is not None]) == compared
    assert (found["x0"].leaning is None) == (compared == 6)


@pytest.mark.parametrize("links", [1, 2, 3])
def test_a_weak_chain_of_pairs_raises_no_false_alarm(links):
    plan = Plan(per_marker=40, groups=4, links=links)
    alarms = [any(is_alarm(m) for m in results(plan, seed).values()) for seed in SEEDS]
    assert np.mean(alarms) < 0.05


def test_agreement_follows_its_definition():
    pairs = simulate(Plan(per_marker=10), 1)
    found = analyse(pairs, 100).agreement
    # One-way analysis of variance, calculated by scipy, with a group for each submission.
    ratio = stats.f_oneway(*[(p.first_points, p.second_points) for p in pairs]).statistic
    assert found.icc == pytest.approx((ratio - 1) / (ratio + 1))
    # At each end of the interval, a ratio as far away as the one that was found has a chance of 2.5%.
    count = len(pairs)
    for end, tail in [(found.icc_low, stats.f.sf), (found.icc_high, stats.f.cdf)]:
        expected = (1 + end) / (1 - end)
        assert tail(ratio / expected, count - 1, count) == pytest.approx(0.025)


def test_the_typical_difference_is_the_middle_one():
    pairs = [Pair("a", 50, "b", 50 + gap) for gap in [*[1] * 10, *[3] * 11, *[40] * 10]]
    assert analyse(pairs, 100).agreement.typical_difference == 3


def test_perfect_agreement_and_no_agreement():
    rng = np.random.default_rng(1)
    same = [Pair("a", x, "b", x) for x in rng.uniform(0, 100, 50)]
    assert analyse(same, 100).agreement.icc == pytest.approx(1)
    unrelated = [Pair("a", x, "b", y) for x, y in rng.uniform(0, 100, (400, 2))]
    assert abs(analyse(unrelated, 100).agreement.icc) < 0.15


def test_no_spread_at_all_gives_no_signal_and_no_crash():
    pairs = [Pair(p.first, 70, p.second, 70) for p in simulate(Plan(), 1)]
    found = analyse(pairs, 100)
    assert {m.leaning_signal for m in found.markers} == {"no_signal"}
    assert {m.scatter_signal for m in found.markers} == {"no_signal"}


def test_the_same_marks_give_the_same_answer_in_any_order():
    pairs = simulate(Plan(leaning={0: -5}), 3)
    again = [Pair(p.second, p.second_points, p.first, p.first_points) for p in reversed(pairs)]
    for one, two in zip(analyse(pairs, 100).markers, analyse(again, 100).markers, strict=True):
        assert one.id == two.id
        assert one.leaning == pytest.approx(two.leaning)
        assert (one.leaning_signal, one.scatter_signal) == (two.leaning_signal, two.scatter_signal)


def test_nothing_to_analyse():
    found = analyse([], 100)
    assert found.markers == []
    assert found.agreement is None
