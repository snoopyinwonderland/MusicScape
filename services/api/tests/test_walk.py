import numpy as np
import pytest

from app.walk import pick_spots, repeat_share, route_points


def test_route_points_are_evenly_spaced_and_end_on_the_last_vertex() -> None:
    # About 222 m due north, then about 88 m due east.
    vertices = [(37.570, 126.977), (37.572, 126.977), (37.572, 126.978)]
    points, at = route_points(vertices, 25.0)
    assert at[0] == 0.0
    assert np.allclose(points[0], vertices[0])
    assert np.allclose(points[-1], vertices[-1])
    gaps = np.diff(at)
    assert np.allclose(gaps, gaps[0]) and 20 < gaps[0] < 30
    assert at[-1] == pytest.approx(222 + 88, abs=2)
    # The corner is on the route: no point cuts across it.
    assert np.all((points[:, 0] <= 37.572 + 1e-9) & (points[:, 1] >= 126.977 - 1e-9))


def test_route_points_reject_a_single_vertex() -> None:
    with pytest.raises(ValueError):
        route_points([(37.57, 126.97)], 10.0)


def test_pick_spots_keeps_stops_apart_and_each_phrase_once() -> None:
    at = np.array([0.0, 30.0, 60.0, 150.0, 300.0])
    scores = np.full((5, 2, 3), np.nan)  # points, headings, phrases
    scores[1, 0, 0] = 0.95  # best
    scores[2, 1, 1] = 0.90  # too close to point 1
    scores[3, 1, 0] = 0.88  # phrase 0 already used
    scores[3, 0, 1] = 0.85
    scores[4, 1, 2] = 0.70  # below the floor
    spots = pick_spots(scores, at, floor=0.8, count=5, min_gap_m=100)
    assert spots == [(1, 0, 0), (3, 0, 1)]


def test_pick_spots_are_in_walking_order_and_respect_the_final_check() -> None:
    at = np.array([0.0, 200.0, 400.0])
    scores = np.full((3, 1, 3), np.nan)
    scores[2, 0, 0] = 0.9
    scores[0, 0, 1] = 0.85
    scores[1, 0, 2] = 0.84
    refused = {(2, 0, 0)}
    spots = pick_spots(scores, at, 0.8, 3, 100, accept=lambda p, h, j: (p, h, j) not in refused)
    assert spots == [(0, 0, 1), (1, 0, 2)]


def test_repeat_share_counts_repeated_notes() -> None:
    assert repeat_share(np.array([60, 60, 62, 62, 62])) == pytest.approx(0.75)
    assert repeat_share(np.array([60])) == 0.0
