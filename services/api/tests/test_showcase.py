import numpy as np

from app.expedition import Phrase, curve_scorer, heading_scores, place_scores, shape_scorer
from app.pipeline.features import resample, znorm
from app.showcase import (
    Landmark,
    TimedPhrase,
    _Steps,
    compass,
    describe_place,
    final_fit,
    final_score,
    melody_scorer,
    pick_finds,
    pick_scenes,
    skip_allowance,
    stray_notes,
    terrain_share,
    timed_curve,
)


def test_compass_names_eight_directions():
    assert [compass(b) for b in (0, 44, 46, 90, 180, 225, 270, 337, 359)] == [
        "북", "북동", "북동", "동", "남", "남서", "서", "북서", "북",
    ]


def test_places_are_described_by_the_nearest_named_place():
    anchors = [
        Landmark("인왕산 정상", 37.585, 126.9577),
        Landmark("남산 팔각정", 37.5512, 126.9882),
    ]
    assert describe_place(37.5851, 126.9578, anchors) == "인왕산 정상"
    # ~1.1 km south-west of 인왕산.
    text = describe_place(37.578, 126.949, anchors)
    assert text.startswith("인왕산 정상에서 남서쪽 ") and text.endswith("km")
    assert describe_place(37.5, 127.0, []) == ""


def test_timed_curve_holds_each_note_for_its_length():
    curve = timed_curve(np.array([60, 62]), np.array([0.0, 1.0]), np.array([1.0, 3.0]), samples=8)
    assert curve.tolist() == [60, 60, 62, 62, 62, 62, 62, 62]


def test_timed_scoring_prefers_the_ridge_the_strip_looks_like():
    # One short low note then a long high one: on screen a short dip and a long plateau.
    pitches, onsets, durations = np.array([60, 67, 60, 67]), np.array([0, 1, 5, 6.0]), np.ones(4)
    durations[[1, 3]] = 4.0
    timed = curve_scorer([timed_curve(pitches, onsets, durations)])
    by_order = curve_scorer([pitches])
    x = np.linspace(0, 1, 128)
    plateau = np.where((x % 0.5) < 0.1, 0.0, 1.0)  # short dip, long plateau, twice
    query = znorm(resample(plateau, 64))
    assert timed(query, 2)[0] > 0.9 > by_order(query, 2)[0]


def test_detail_scoring_ignores_a_shared_slope():
    x = np.linspace(0, 1, 64)
    falling_ridge = -3 * x + 0.25 * np.sin(2 * np.pi * 3 * x)  # mostly a slope, three small bumps
    falling_phrase = -3 * x - 0.25 * np.sin(2 * np.pi * 3 * x)  # same slope, opposite bumps
    q = znorm(falling_ridge)
    assert curve_scorer([falling_phrase])(q, 3)[0] > 0.9
    assert curve_scorer([falling_phrase], detail=True)(q, 3)[0] == 0.0
    assert curve_scorer([falling_ridge], detail=True)(q, 3)[0] > 0.99


def test_step_score_counts_repeated_notes_against_a_moving_ridge():
    up_down = TimedPhrase(np.array([60, 62, 64, 62, 60, 62, 64, 62.0]), np.arange(8.0), np.ones(8))
    repeats = TimedPhrase(np.array([60, 60, 64, 64, 60, 60, 64, 64.0]), np.arange(8.0), np.ones(8))
    x = np.linspace(0, 1, 64)
    ridge = znorm(-np.cos(2 * np.pi * 2 * (x - 1 / 16)))  # rises and falls with up_down
    scores = melody_scorer([up_down, repeats])(ridge, 3)
    assert scores[0] > 0.8
    assert scores[1] < 0.6  # half its steps hold a note while the ridge moves


def test_a_note_against_the_ridge_on_both_sides_sits_out():
    x = np.linspace(0, 1, 64)
    ridge = znorm(-np.cos(2 * np.pi * 2 * (x - 1 / 16)))  # peaks under notes 2 and 6
    up_down = TimedPhrase(np.array([60, 62, 64, 62, 60, 62, 64, 62.0]), np.arange(8.0), np.ones(8))
    # Note 6 dips where the ridge peaks: wrong on both sides, while 62 → 62 around it is as level
    # as the ridge across the peak.
    dip = TimedPhrase(np.array([60, 62, 64, 62, 60, 62, 58, 62.0]), np.arange(8.0), np.ones(8))
    assert stray_notes(up_down, ridge) == []
    assert stray_notes(dip, ridge) == [6]
    # Its two wrong steps count as one right one: 6 of 7 steps, not 5 of 7 and not 6 of 6.
    steps = _Steps.of([dip]).fit(ridge, 0.12)[0][0]
    assert steps == 6 / 7
    # Fewer than eight notes: nothing may sit out.
    short = TimedPhrase(dip.pitches[:7], dip.onsets[:7], dip.durations[:7])
    assert stray_notes(short, ridge) == []
    # At most two a phrase, never two side by side.
    assert skip_allowance(8) == 1 and skip_allowance(16) == 2 and skip_allowance(40) == 2
    zigzag = TimedPhrase(np.array([60, 67] * 12, dtype=float), np.arange(24.0), np.ones(24))
    level = np.zeros(64)
    skipped = stray_notes(zigzag, level)
    assert len(skipped) == 2 and skipped[1] - skipped[0] > 1
    # The published scene keeps the choice with its score.
    degrees = 10 - np.cos(2 * np.pi * 2 * (np.linspace(0, 1, 128) - 1 / 16))
    fit = final_fit(dip, degrees, min_span=0.05, min_turns=1)
    assert fit is not None and fit[1] == [6]


def test_terrain_share_spots_a_wall_in_front_of_the_mountains():
    layers = np.array([[0.5, 0.6, 0.4, 0.3], [1.0, 2.0, 1.5, np.nan]])
    assert terrain_share(np.array([1.0, 2.0, 1.5, 0.3]), layers) == 1.0
    wall = np.array([9.0, 9.0, 1.5, 0.3])  # a near building over the left half
    assert terrain_share(wall, layers) == 0.5
    assert terrain_share(np.array([np.nan] * 4), layers) == 0.0


def test_scenes_use_each_song_once_and_turn_far_enough_at_one_viewpoint():
    headings = np.arange(0, 360, 30.0)  # 12 headings
    scores = np.full((2, 12, 3), 0.5)
    scores[0, 0, 0] = 0.99  # viewpoint 0 north: song 0
    scores[0, 1, 1] = 0.98  # only 30° away: rejected at viewpoint 0
    scores[1, 4, 1] = 0.97  # song 1 then lands at viewpoint 1
    scores[0, 6, 0] = 0.96  # song 0 again: rejected
    scores[0, 6, 2] = 0.95  # viewpoint 0 south: song 2
    scores[1, 5, 2] = 0.94  # song 2 used
    scores[1, 9, 0] = np.nan
    picked = pick_scenes(scores, headings, floor=0.9, per_viewpoint=2, min_turn=60)
    assert picked == [(0, 0, 0), (1, 4, 1), (0, 6, 2)]
    assert pick_scenes(scores, headings, floor=0.999) == []


def test_finds_put_the_opening_phrase_first_and_spread_places():
    latlon = np.array([[37.50, 127.00], [37.505, 127.00], [37.60, 127.00], [37.70, 127.00]])
    scores = np.array([
        [0.80, 0.99, 0.70],  # place 0: best overall is phrase 1
        [0.90, 0.98, 0.97],  # place 1: 0.55 km from place 0
        [0.86, 0.60, 0.95],
        [np.nan, np.nan, np.nan],
    ])
    picked = pick_finds(scores, latlon, floor=0.85, per_song=3, min_gap_km=1.5)
    # Opening phrase at its best place (1); place 0 is too close for phrase 1's best; phrase 2 at 2.
    assert picked == [(1, 0), (2, 2)]
    assert pick_finds(scores, latlon, floor=0.999) == []


def test_picks_skip_what_the_final_check_refuses():
    # The published ridge of (place 1, phrase 0) scores below the floor: the opening phrase moves
    # to its next place, and the check is asked once per candidate.
    latlon = np.array([[37.50, 127.00], [37.60, 127.00], [37.70, 127.00]])
    scores = np.array([[0.86, 0.5], [0.90, 0.5], [0.5, 0.95]])
    asked: list[tuple[int, int]] = []

    def accept(p: int, j: int) -> bool:
        asked.append((p, j))
        return (p, j) != (1, 0)

    assert pick_finds(scores, latlon, floor=0.85, per_song=3, accept=accept) == [(0, 0), (2, 1)]
    assert len(asked) == len(set(asked))

    headings = np.arange(0, 360, 90.0)
    hero = np.full((1, 4, 2), 0.5)
    hero[0, 0, 0], hero[0, 2, 0], hero[0, 2, 1] = 0.99, 0.95, 0.9
    picked = pick_scenes(hero, headings, floor=0.85, accept=lambda v, h, s: (v, h, s) != (0, 0, 0))
    assert picked == [(0, 2, 0)]


def test_final_score_rescores_the_shown_ridge():
    up_down = TimedPhrase(np.array([60, 62, 64, 62, 60, 62, 64, 62.0]), np.arange(8.0), np.ones(8))
    x = np.linspace(0, 1, 128)
    ridge = 10 - np.cos(2 * np.pi * 2 * (x - 1 / 16))  # degrees, rises and falls with the phrase
    score = final_score(up_down, ridge, min_span=0.05, min_turns=1)
    assert score is not None and score > 0.8
    assert final_score(up_down, np.full(128, np.nan), min_span=0.05, min_turns=1) is None
    flat = final_score(up_down, np.full(128, 10.0), min_span=0.05, min_turns=1)
    assert flat is None or flat < 0.5


def test_heading_scores_agree_with_place_scores():
    phrase = np.array([60, 64, 67, 64, 60, 62, 65, 69, 72, 69, 65, 62, 60, 59, 57, 55], dtype=float)
    scorer = shape_scorer([Phrase(0, 16, phrase)])
    bearings = np.arange(0, 360, 0.5)
    panorama = np.zeros_like(bearings)
    east = (bearings >= 60) & (bearings < 120)
    panorama[east] = np.interp(bearings[east], np.linspace(60, 120, 16), (phrase - 60) / 10)
    args = (panorama, bearings, scorer, 1, 60.0, 5.0, 128, 0.4, 2)
    headings, table = heading_scores(*args)
    best, heading, views = place_scores(*args)
    assert table.shape == (72, 1)
    assert views == int((~np.isnan(table[:, 0])).sum()) > 0
    assert best[0] == np.nanmax(table[:, 0])
    assert heading[0] == headings[np.nanargmax(table[:, 0])] == 90
