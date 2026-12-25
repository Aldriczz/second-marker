from fastapi.testclient import TestClient

from service import app
from simulate import Plan, simulate

client = TestClient(app)


def body(**extra) -> dict:
    pairs = simulate(Plan(per_marker=40, leaning={2: -8}), 1)
    return {
        "maxTotal": 100,
        "submissions": [
            {
                "first": {"marker": p.first, "points": p.first_points},
                "second": {"marker": p.second, "points": p.second_points},
            }
            for p in pairs
        ],
        **extra,
    }


def test_answers_with_a_signal_for_each_marker():
    response = client.post("/analyse", json=body())
    assert response.status_code == 200
    markers = {marker["id"]: marker for marker in response.json()["markers"]}
    assert markers["m2"]["leaningSignal"] == "strict"
    assert len(markers) == 8


def test_refuses_anything_it_does_not_need():
    named = body()
    named["submissions"][0]["first"]["name"] = "A Person"
    assert client.post("/analyse", json=named).status_code == 422


def test_refuses_impossible_marks():
    for first, second in [
        ({"marker": "a", "points": 101}, {"marker": "b", "points": 50}),
        ({"marker": "a", "points": -1}, {"marker": "b", "points": 50}),
        ({"marker": "a", "points": 50}, {"marker": "a", "points": 50}),
    ]:
        wrong = {"maxTotal": 100, "submissions": [{"first": first, "second": second}]}
        assert client.post("/analyse", json=wrong).status_code == 422


def test_health():
    assert client.get("/health").json() == {"status": "ok"}
