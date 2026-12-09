import numpy as np
import pytest

from app.expedition import (
    Phrase,
    choose_places,
    compact_rests,
    highest_floor,
    pick_phrases,
    place_scores,
    played_spans,
    readiness,
    shape_scorer,
)


def test_played_spans_cover_the_whole_song():
    # Ode to Joy's shape: phrases of 16 with a gap of 8 before the ninth, 2 notes after the last.
    starts = [0, 16, 32, 48, 64, 80, 96, 112, 136, 152, 168]
    phrases = [Phrase(s, 16, np.zeros(16)) for s in starts]
    spans = played_spans(phrases, 186)
    assert spans[7] == (112, 136) and spans[-1] == (168, 186)
    played = [k for s, e in spans for k in range(s, e)]
    assert played == list(range(186))
    assert played_spans([], 10) == []
    with pytest.raises(ValueError):
        played_spans([Phrase(4, 16, np.zeros(16))], 30)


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


def test_icons_spread_out_and_each_place_hosts_one_bar():
    latlon = np.array([[37.50, 127.0], [37.505, 127.0], [37.55, 127.0], [37.60, 127.0]])
    scores = np.array([
        [0.95, 0.90, 0.10],
        [0.94, 0.50, 0.10],  # 0.55 km from place 0: too close for a second icon of bar 0
        [0.91, 0.92, 0.20],
        [0.30, 0.88, 0.30],
    ])
    chosen = choose_places(scores, latlon, floor=0.85, per_phrase=2, min_gap_km=1.5)
    # Bar 1 has three candidates, bar 0 three: bar 0 goes first (stable order) and takes 0 and 2,
    # bar 1 then takes what is left. Bar 2 has none: it becomes a bridge.
    assert chosen[0] == [0, 2]
    assert chosen[1] == [3]
    assert chosen[2] == []


def test_long_rests_inside_a_phrase_shrink_to_one_beat():
    onsets = np.array([10.0, 11.0, 13.0, 77.0, 78.0])
    durations = np.array([1.0, 2.0, 1.0, 1.0, 1.0])
    # 11→13 is legato (no gap); 13+1 → 77 is a 63-beat rest, cut to 1.
    assert compact_rests(onsets, durations).tolist() == [0.0, 1.0, 3.0, 5.0, 6.0]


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
