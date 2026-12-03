import numpy as np

from app.music.excerpt import MAX_EXCERPT_NOTES, StreamNotes, build_excerpt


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


def test_long_excerpts_fall_back_to_a_few_notes_of_context() -> None:
    n = MAX_EXCERPT_NOTES + 40
    one_bar = _stream([(60 + i % 12, i * 0.25, 0.25, 1, 1 + i * 0.25, False) for i in range(n)])
    ex = build_excerpt(one_bar, 50, 65)
    assert len(ex.notes) == 16 + 8
    assert [x.matched for x in ex.notes].count(True) == 16
