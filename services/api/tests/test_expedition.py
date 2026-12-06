import numpy as np

from app.expedition import (
    Phrase,
    highest_floor,
    pick_phrases,
    place_scores,
    readiness,
    shape_scorer,
)


def test_required_phrases_do_not_overlap_and_use_the_shortest_windows():
    pitches = np.arange(60, 100)
    windows = np.array([[0, 16], [8, 16], [16, 16], [24, 16], [0, 24], [16, 24]])
    phrases = pick_phrases(windows, pitches)
    assert [(p.start, p.length) for p in phrases] == [(0, 16), (16, 16)]
    assert phrases[1].pitches[0] == 76
    assert pick_phrases(np.zeros((0, 2), dtype=int), pitches) == []


def test_a_place_finds_the_heading_where_its_ridge_draws_the_phrase():
    # Phrase: up-down-up-down. The panorama draws that shape only east (60°..120°), flat elsewhere
    # apart from a gentle unrelated slope west.
    phrase = np.array([60, 64, 67, 64, 60, 62, 65, 69, 72, 69, 65, 62, 60, 59, 57, 55], dtype=float)
    other = np.array([60, 59, 57, 55, 53, 55, 57, 60, 64, 67, 72, 76, 79, 76, 72, 67], dtype=float)

    phrases = [Phrase(0, 16, phrase), Phrase(16, 16, other)]
    bearings = np.arange(0, 360, 0.5)
    panorama = np.zeros_like(bearings)
    east = (bearings >= 60) & (bearings < 120)
    panorama[east] = np.interp(bearings[east], np.linspace(60, 120, 16), (phrase - 60) / 10)
    west = (bearings >= 240) & (bearings < 300)
    panorama[west] = np.interp(bearings[west], np.linspace(240, 300, 16), (other - 50) / 30)

    best, heading, views = place_scores(
        panorama, bearings, shape_scorer(phrases), 2, hfov_deg=60, heading_step=5,
        bins=128, min_span=0.4, min_turns=2,
    )
    assert views > 0
    assert best[0] > 0.95 and heading[0] == 90
    assert best[1] > 0.95 and heading[1] == 270


def test_a_flat_place_offers_nothing():
    bearings = np.arange(0, 360, 0.5)
    scorer = shape_scorer(pick_phrases(np.array([[0, 16]]), np.arange(16.0)))
    flat = np.zeros_like(bearings)
    best, heading, views = place_scores(flat, bearings, scorer, 1, 60, 5, 128, 0.4, 2)
    assert views == 0 and np.isnan(best).all() and np.isnan(heading).all()


def test_readiness_needs_two_distinct_places_per_phrase():
    scores = np.array([
        [0.9, 0.2, np.nan],
        [0.85, 0.9, 0.4],
        [0.3, 0.95, 0.45],
    ])
    r = readiness(scores, 0.8)
    assert r.places_per_phrase == [2, 2, 0]
    assert r.ready == [True, True, False]
    assert r.shared_places == 1  # place 1 passes for two bars
    # All three phrases ready only if the floor drops to the third phrase's second place (0.4).
    assert highest_floor(scores, 3) == 0.4
    assert highest_floor(scores, 2) == 0.85
    assert highest_floor(scores, 4) is None
