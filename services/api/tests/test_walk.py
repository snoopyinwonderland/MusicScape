import numpy as np
import pytest

from app.walk import (
    corridor_points,
    pick_from,
    pick_spots,
    plane_m,
    project_onto,
    repeat_share,
    route_points,
    same_points,
    spot_id,
)


def test_spot_id_names_the_phrase_not_the_order() -> None:
    assert spot_id("gwanghwamun", "oh-susanna", 0) == "gwanghwamun-oh-susanna-1"
    assert spot_id("gwanghwamun", "oh-susanna", 4) != spot_id("gwanghwamun", "string-quartet-3", 4)


def test_same_points_tells_a_street_moved_a_few_meters() -> None:
    points = np.round(np.array([[37.57, 126.977], [37.571, 126.977]]), 6)
    assert same_points(points.copy(), points)
    # 3 m east at longitude 127: np.allclose would call this the same place.
    moved = points + [0.0, 3 / 88_000]
    assert np.allclose(points, np.round(moved, 6))
    assert not same_points(points, np.round(moved, 6))
    assert not same_points(points[:1], points)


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


def test_corridor_points_spread_across_the_street_to_the_right_of_walking() -> None:
    vertices = [(37.570, 126.977), (37.572, 126.977)]  # walking north: right is east
    points, along, side = corridor_points(vertices, 50.0, [-12.0, 0.0, 12.0])
    centers, at = route_points(vertices, 50.0)
    assert points.shape == (3 * len(centers), 2)
    assert np.allclose(along, np.repeat(at, 3))
    assert list(side[:3]) == [-12.0, 0.0, 12.0]
    assert np.allclose(points[1::3], centers)
    east_m = (points[2::3, 1] - centers[:, 1]) * 111_000 * np.cos(np.radians(37.571))
    assert np.allclose(east_m, 12.0, atol=0.05)
    assert np.allclose(points[0::3, 1] < centers[:, 1], True)
    assert np.allclose(points[2::3, 0], centers[:, 0])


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


def test_pick_spots_on_branches_measure_the_gap_straight() -> None:
    # Two branches restart `at` from 0: their first points share `at` but lie 500 m apart, while
    # the main line's last point sits 20 m from the branch's start (the junction).
    at = np.array([0.0, 500.0, 0.0, 0.0])
    xy = np.array([[0.0, 0.0], [0.0, 500.0], [20.0, 500.0], [0.0, -500.0]])
    scores = np.full((4, 1, 4), np.nan)
    scores[0, 0, 0] = 0.95
    scores[1, 0, 1] = 0.94
    scores[2, 0, 2] = 0.93  # 20 m from point 1: too close, though 500 m apart along the walk
    scores[3, 0, 3] = 0.92  # same `at` as point 0, but 500 m away
    # Along `at` alone, points 2 and 3 look like point 0's neighbours and are dropped.
    assert pick_spots(scores, at, 0.8, 4, 100) == [(0, 0, 0), (1, 0, 1)]
    assert sorted(pick_spots(scores, at, 0.8, 4, 100, xy_m=xy)) == [(0, 0, 0), (1, 0, 1), (3, 0, 3)]


def test_pick_from_candidates_matches_the_whole_table() -> None:
    rng = np.random.default_rng(3)
    scores = rng.uniform(0.6, 1.0, size=(12, 4, 6))
    scores[2] = np.nan
    scores[5, 1, 2] = scores[7, 0, 2] = 0.97  # a tie: the earlier row wins, as in the full sort
    at = np.arange(12) * 60.0
    found = np.argwhere(scores >= 0.85)
    assert pick_from(found, scores[tuple(found.T)], at, 5, 100) == \
        pick_spots(scores, at, 0.85, 5, 100)


def test_project_onto_finds_where_a_branch_leaves_the_main_street() -> None:
    main = [(37.570, 126.977), (37.572, 126.977)]  # about 222 m due north
    other = [(37.560, 126.990), (37.561, 126.990)]
    line, along, off = project_onto([other, main], (37.571, 126.977))
    assert line == 1 and along == pytest.approx(111, abs=1) and off < 0.01
    line, along, off = project_onto([main], (37.571, 126.9771))  # ~9 m east of the street
    assert line == 0 and along == pytest.approx(111, abs=1) and off == pytest.approx(8.8, abs=0.3)


def test_plane_m_keeps_distances() -> None:
    points = np.array([[37.570, 126.977], [37.571, 126.977], [37.570, 126.978]])
    xy = plane_m(points)
    assert np.hypot(*(xy[1] - xy[0])) == pytest.approx(111, abs=0.5)
    assert np.hypot(*(xy[2] - xy[0])) == pytest.approx(111 * np.cos(np.radians(37.5703)), abs=0.5)


def test_repeat_share_counts_repeated_notes() -> None:
    assert repeat_share(np.array([60, 60, 62, 62, 62])) == pytest.approx(0.75)
    assert repeat_share(np.array([60])) == 0.0
