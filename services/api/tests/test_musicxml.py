import io
import zipfile

import numpy as np

from app.music.excerpt import StreamNotes, score_staff
from app.music.musicxml import part_measures, score_xml


def _note(duration: int, chord: bool = False, grace: bool = False) -> str:
    return (f"<note>{'<grace/>' if grace else ''}{'<chord/>' if chord else ''}"
            f"<pitch><step>C</step><octave>5</octave></pitch><duration>{duration}</duration></note>")


# 6/8 with an eighth-note pickup (divisions 2 = two per quarter), a full bar, a bar with a second
# voice (backup), and a change to 3/4 where a dotted half fills the bar.
SCORE = f"""<?xml version="1.0"?>
<score-partwise><part-list><score-part id="P1"/><score-part id="P2"/></part-list>
<part id="P1">
  <measure number="0" implicit="yes"><attributes><divisions>2</divisions>
    <time><beats>6</beats><beat-type>8</beat-type></time></attributes>{_note(1)}</measure>
  <measure number="1">{_note(3)}{_note(3, chord=True)}{_note(1, grace=True)}{_note(3)}</measure>
  <measure number="2">{_note(6)}<backup><duration>6</duration></backup>
    {_note(2)}{_note(4)}</measure>
  <measure number="3"><attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>
    {_note(6)}</measure>
</part>
<part id="P2"><measure number="1">{_note(2)}</measure></part>
</score-partwise>""".encode()


def test_measures_read_from_the_score() -> None:
    measures = part_measures(SCORE, "P1")
    assert [(m.number, m.implicit, m.time, m.length) for m in measures] == [
        ("0", True, (6, 8), 0.5),  # the pickup is as short as it is
        ("1", False, (6, 8), 3.0),  # chord and grace notes take no time
        ("2", False, (6, 8), 3.0),  # two voices reach as far as the longer
        ("3", False, (3, 4), 3.0),
    ]
    assert part_measures(SCORE, "P9") == []


def test_mxl_archives_are_opened_in_memory() -> None:
    raw = io.BytesIO()
    with zipfile.ZipFile(raw, "w") as z:
        z.writestr(
            "META-INF/container.xml",
            '<container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>',
        )
        z.writestr("score.xml", SCORE)
    assert score_xml(raw.getvalue()) == SCORE
    assert score_xml(SCORE) == SCORE


def _stream(rows: list[tuple[int, int, float, float]]) -> StreamNotes:
    """(pitch, measure place from 1, beat from 1, duration) per note; onsets as MusicSearch lays
    them, the pickup bar padded to a full 3 quarters."""
    p, m, b, d = (np.asarray(v) for v in zip(*rows, strict=True))
    return StreamNotes(pitches=p, onsets=(m - 1) * 3.0 + b - 1, durations=d.astype(float),
                       measures=m, beats=b.astype(float), pickups=m == 1)


def test_a_phrase_from_the_pickup_keeps_the_pickup_short_and_shows_no_number() -> None:
    s = _stream([(72, 1, 1, 0.5), (74, 2, 1, 1.5), (76, 2, 2.5, 1.5), (77, 3, 1, 3)])
    staff = score_staff(s, 0, 3, part_measures(SCORE, "P1"))
    assert staff == {"meter": [6, 8], "at": 0, "measures": [0.5, 3.0, 3.0],
                     "onsets": [0, 0.5, 2.0, 3.5], "number": None}


def test_a_phrase_from_mid_bar_carries_its_first_bar_number() -> None:
    s = _stream([
        (72, 1, 1, 0.5), (74, 2, 1, 1.5), (76, 2, 2.5, 1.5), (77, 3, 1, 3), (79, 4, 1, 3),
    ])
    staff = score_staff(s, 2, 4, part_measures(SCORE, "P1"))
    assert staff is not None
    assert staff["number"] == "1" and staff["at"] == 1.5 and staff["meter"] == [6, 8]
    assert staff["measures"] == [3.0, 3.0, 3.0] and staff["onsets"] == [0, 1.5, 4.5]
    # Notes pointing past the score (another edition) are not placed.
    assert score_staff(s, 2, 4, part_measures(SCORE, "P1")[:2]) is None
