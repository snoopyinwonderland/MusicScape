import numpy as np

from app.music.excerpt import (
    MAX_EXCERPT_NOTES,
    StreamNotes,
    build_excerpt,
    phrase_staff,
    time_signature,
)


def _stream(notes: list[tuple[int, float, float, int, float, bool]]) -> StreamNotes:
    p, o, d, m, b, pk = zip(*notes, strict=True)
    return StreamNotes(
        pitches=np.asarray(p),
        onsets=np.asarray(o, dtype=float),
        durations=np.asarray(d, dtype=float),
        measures=np.asarray(m),
        beats=np.asarray(b, dtype=float),
        pickups=np.asarray(pk),
    )


# A 3/4 tune with a one-beat pickup (MusicSearch writes pickup notes from beat 1 of "bar 0").
TUNE = _stream([
    (67, 0.0, 1.0, 1, 1.0, True),  # pickup
    (72, 3.0, 1.5, 2, 1.0, False),
    (74, 4.5, 0.5, 2, 2.5, False),
    (76, 5.0, 1.0, 2, 3.0, False),
    (77, 6.0, 2.0, 3, 1.0, False),  # bar 3: half note, then a quarter rest
    (79, 9.0, 3.0, 4, 1.0, False),
])


def test_whole_bars_with_rhythm_and_matched_flags() -> None:
    ex = build_excerpt(TUNE, 2, 4)  # matched: 74, 76, 77 (bars 2–3)
    assert [(m.start, m.length, m.pickup) for m in ex.measures] == [(0, 3, False), (3, 3, False)]
    assert [(n.pitch, n.onset, n.duration, n.measure, n.matched) for n in ex.notes] == [
        (72, 0, 1.5, 0, False),
        (74, 1.5, 0.5, 0, True),
        (76, 2.0, 1.0, 0, True),
        (77, 3.0, 2.0, 1, True),
    ]


def test_pickup_bar_is_flagged_and_last_bar_length_comes_from_its_notes() -> None:
    ex = build_excerpt(TUNE, 0, 5)
    assert ex.measures[0].pickup
    assert ex.measures[-1].length == 3  # final bar: until the last note ends
    assert sum(n.matched for n in ex.notes) == 6


def _bars(length: float, rhythm: list[float], bars: int, rest_bar: int | None = None
          ) -> StreamNotes:
    """`bars` measures of `length` quarters, each played as `rhythm`; `rest_bar` left silent."""
    notes = []
    for m in range(bars):
        if m == rest_bar:
            continue
        pos = 0.0
        for k, d in enumerate(rhythm):
            notes.append((60 + (m + k) % 7, m * length + pos, d, m, 1 + pos, False))
            pos += d
    return _stream(notes)


def test_time_signatures_from_bar_lengths() -> None:
    assert time_signature(4, False) == (4, 4)
    assert time_signature(2, False) == (2, 4)
    assert time_signature(3, True) == (6, 8)
    assert time_signature(1.5, False) == (3, 8)
    assert time_signature(3.5, False) == (7, 8)
    assert time_signature(4, True) == (4, 4)  # only 3 and 6 quarters can beat in dotted quarters
    assert time_signature(0.75, False) is None
    assert time_signature(8, False) == (4, 2)
    assert time_signature(3.006, True) == (6, 8)  # a hair off, from tied-over data


def test_free_bars_have_no_time_signature() -> None:
    chant = _stream([
        (60 + k, float(o), 1.0, m, 1.0, False)
        for k, (m, o) in enumerate([(0, 0), (1, 8), (2, 15), (3, 22), (4, 30), (5, 39.5), (6, 49)])
    ])
    assert phrase_staff(chant, 0, 6)["meter"] is None


def test_three_four_and_six_eight_told_apart_by_what_notes_hold_across() -> None:
    waltz = _bars(3, [1, 1, 1], 8)  # quarters: the one on beat two holds across 1.5
    assert phrase_staff(waltz, 2, 17)["meter"] == [3, 4]
    barcarolle = _bars(3, [1, 0.5, 1, 0.5], 8)  # quarter-eighth twice: holds across 2
    assert phrase_staff(barcarolle, 2, 17)["meter"] == [6, 8]
    lilt = _bars(3, [1.5, 1.5], 8)  # dotted quarters hold across 1 and 2
    assert phrase_staff(lilt, 2, 9)["meter"] == [6, 8]


def test_a_phrase_from_mid_bar_keeps_its_rests_and_its_measures() -> None:
    song = _bars(4, [1, 1, 2], 6, rest_bar=3)  # bar 3 is a whole-bar rest
    staff = phrase_staff(song, 4, 12)  # from beat 2 of bar 1 to the first note of bar 5
    assert staff["meter"] == [4, 4]
    assert staff["at"] == 1
    assert staff["measures"] == [4, 4, 4, 4, 4]  # the silent bar still counts
    # The rest bar kept as time, not closed up.
    assert staff["onsets"] == [0, 1, 3, 4, 5, 11, 12, 13, 15]


def test_a_phrase_from_a_pickup_starts_with_the_short_bar() -> None:
    staff = phrase_staff(TUNE, 0, 3)
    assert staff["at"] == 0
    assert staff["measures"][0] == 3 and staff["meter"] == [3, 4]


def test_long_excerpts_fall_back_to_a_few_notes_of_context() -> None:
    n = MAX_EXCERPT_NOTES + 40
    one_bar = _stream([(60 + i % 12, i * 0.25, 0.25, 1, 1 + i * 0.25, False) for i in range(n)])
    ex = build_excerpt(one_bar, 50, 65)
    assert len(ex.notes) == 16 + 8
    assert [x.matched for x in ex.notes].count(True) == 16
