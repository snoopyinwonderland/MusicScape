"""Cut the measures around a matched window out of one melody, with rhythm, for the staff.

All times are in quarter notes. Pure numpy over one stream's note arrays — shared by the shape
index and the sample catalog, and unit-tested.
"""

from dataclasses import dataclass
from typing import TYPE_CHECKING

import numpy as np

if TYPE_CHECKING:
    from app.music.musicxml import ScoreMeasure

MAX_EXCERPT_NOTES = 96
FALLBACK_CONTEXT_NOTES = 4
# Measure lengths this close (quarters) are the same length.
LENGTH_EPS = 0.02


@dataclass
class StreamNotes:
    """One melody's notes, in order. Arrays share a length."""

    pitches: np.ndarray  # int
    onsets: np.ndarray  # quarters from the start of the piece
    durations: np.ndarray  # quarters
    measures: np.ndarray  # measure index (increasing)
    beats: np.ndarray  # 1-based position in the measure, in quarters
    pickups: np.ndarray  # bool: note is in an anacrusis (pickup) measure


@dataclass
class ExcerptMeasureData:
    start: float  # quarters from the excerpt start
    length: float
    pickup: bool


@dataclass
class ExcerptNoteData:
    pitch: int
    onset: float  # quarters from the excerpt start
    duration: float
    measure: int  # index into the excerpt's measures
    matched: bool


@dataclass
class ExcerptData:
    measures: list[ExcerptMeasureData]
    notes: list[ExcerptNoteData]


def _measure_starts(s: StreamNotes) -> dict[int, float]:
    starts: dict[int, float] = {}
    for m, o, b in zip(s.measures.tolist(), s.onsets.tolist(), s.beats.tolist(), strict=True):
        starts.setdefault(int(m), float(o) - (float(b) - 1.0))
    return starts


def build_excerpt(s: StreamNotes, start: int, end: int) -> ExcerptData:
    """Whole measures containing notes start..end (inclusive), matched notes flagged.

    Falls back to the window ± a few notes when the measures would hold too many notes.
    """
    n = len(s.pitches)
    m_first, m_last = int(s.measures[start]), int(s.measures[end])
    idx = np.flatnonzero((s.measures >= m_first) & (s.measures <= m_last))
    if idx.size > MAX_EXCERPT_NOTES:
        lo = max(0, start - FALLBACK_CONTEXT_NOTES)
        hi = min(n - 1, end + FALLBACK_CONTEXT_NOTES)
        idx = np.arange(lo, hi + 1)
        m_first, m_last = int(s.measures[lo]), int(s.measures[hi])

    starts = _measure_starts(s)
    ordered = sorted(starts)
    present = set(s.measures[idx].tolist())
    numbers = [m for m in ordered if m_first <= m <= m_last and m in present]
    origin = starts[numbers[0]]

    lengths: list[float] = []
    for m in numbers:
        later = [k for k in ordered if k > m]
        if later:
            lengths.append(starts[later[0]] - starts[m])
        else:  # last measure of the piece: until its last note ends
            in_m = s.measures == m
            lengths.append(float((s.onsets[in_m] + s.durations[in_m]).max()) - starts[m])
    measures = [
        ExcerptMeasureData(
            start=round(starts[m] - origin, 4),
            length=round(max(lengths[i], 0.0), 4),
            pickup=bool(s.pickups[s.measures == m].any()),
        )
        for i, m in enumerate(numbers)
    ]
    position = {m: i for i, m in enumerate(numbers)}
    notes = [
        ExcerptNoteData(
            pitch=int(s.pitches[i]),
            onset=round(float(s.onsets[i]) - origin, 4),
            duration=round(float(s.durations[i]), 4),
            measure=position[int(s.measures[i])],
            matched=bool(start <= i <= end),
        )
        for i in idx.tolist()
    ]
    return ExcerptData(measures=measures, notes=notes)


def measure_grid(s: StreamNotes) -> tuple[np.ndarray, float | None]:
    """(start of every measure index 0..last, in quarters; the song's usual measure length).

    A measure with no note in it (a whole-bar rest) gets its start between its neighbours', so
    the bar lines keep coming. Starts before the first known measure step back by the usual length.
    """
    known = _measure_starts(s)
    last = int(s.measures.max()) if len(s.measures) else -1
    if not known:
        return np.zeros(0), None
    lengths = [known[m + 1] - known[m] for m in known if m + 1 in known and known[m + 1] > known[m]]
    usual = None
    if lengths:
        values, counts = np.unique(np.round(lengths, 2), return_counts=True)
        # Free bars (chant, recitative) have no usual length.
        if counts.max() >= 0.6 * len(lengths):
            usual = float(values[np.argmax(counts)])
    ms = sorted(known)
    starts = np.interp(np.arange(last + 1), ms, [known[m] for m in ms])
    if usual is not None:
        for m in range(ms[0]):
            starts[m] = known[ms[0]] - (ms[0] - m) * usual
    return starts, usual


def time_signature(length: float, compound: bool) -> tuple[int, int] | None:
    """A measure of `length` quarters as a time signature: 3 → 3/4 (6/8 when `compound`), 3.5 → 7/8,
    8 → 4/2 (as old music writes it). Lengths a hair off (3.006, from tied-over data) round."""
    if not 1 <= length <= 12:
        return None
    if abs(length - round(length)) < LENGTH_EPS:
        whole = round(length)
        if compound and whole in (3, 6):
            return (whole * 2, 8)
        return (4, 2) if whole == 8 else (whole, 4)
    if abs(length * 2 - round(length * 2)) < LENGTH_EPS:
        return (round(length * 2), 8)
    return None


def is_compound(s: StreamNotes, starts: np.ndarray, length: float) -> bool:
    """Do measures of `length` quarters (3 or 6) beat in dotted quarters (6/8, 12/8)?

    Each note held a quarter or longer votes. One that starts on a quarter beat that is not a
    dotted-quarter beat, or is held across the middle of the bar's dotted beats (a quarter on beat
    two of 3/4), votes 3/4. One that starts on a dotted-quarter beat that is not a quarter beat
    (a quarter from the second dotted beat), or is held from a dotted beat across a quarter beat
    (a dotted quarter from the downbeat), votes 6/8. A note that does both or neither (a half note
    from the downbeat, eighths) does not vote; a tie stays 3/4.
    """
    if round(length) not in (3, 6) or abs(length - round(length)) > LENGTH_EPS:
        return False
    quarters = [float(q) for q in range(1, round(length)) if q % 1.5]
    dotted = [k * 1.5 for k in range(1, round(length / 1.5)) if (k * 1.5) % 1]
    lengths = np.diff(starts, append=np.nan)
    eps = 1e-3
    for_six = for_three = 0
    for m, o, d in zip(s.measures.tolist(), s.onsets.tolist(), s.durations.tolist(), strict=True):
        if d < 1 - eps or not 0 <= m < len(starts) or abs(lengths[m] - length) > LENGTH_EPS:
            continue
        pos = o - starts[m]
        end = pos + d

        def on(beats: list[float], at: float = pos) -> bool:
            return any(abs(at - b) < eps for b in beats)

        def across(beats: list[float], at: float = pos, to: float = end) -> bool:
            return any(at + eps < b < to - eps for b in beats)

        from_dotted = abs(pos / 1.5 - round(pos / 1.5)) < eps
        three = on(quarters) or across(dotted)
        six = on(dotted) or (from_dotted and across(quarters))
        for_three += three and not six
        for_six += six and not three
    return for_six > for_three


def phrase_staff(s: StreamNotes, start: int, end: int) -> dict[str, object]:
    """How notes start..end (inclusive) sit in the song's measures, for bar lines on the staff.

    `meter` is the time signature (null when the bar length has none), `at` where the first note
    falls in its measure, `measures` the lengths of the measures from the first note's to the last
    note's, `onsets` each note's time from the first (rests kept, unlike the played phrase).
    All in quarters. Only the phrase's notes are written; the rest of its measures stays blank.
    """
    starts, usual = measure_grid(s)
    first, last = int(s.measures[start]), int(s.measures[end])
    lengths = []
    for m in range(first, last + 1):
        if m + 1 < len(starts):
            lengths.append(float(starts[m + 1] - starts[m]))
        else:  # the song's last measure
            lengths.append(usual or float(s.onsets[end] + s.durations[end] - starts[m]))
    values, counts = np.unique(np.round(lengths, 2), return_counts=True)
    own = float(values[np.argmax(counts)])
    common = usual if usual is not None and counts.max() == 1 and len(lengths) > 1 else own
    # Free bars of differing lengths have no time signature.
    free = usual is None and len(values) > 1
    meter = None if free else time_signature(common, is_compound(s, starts, common))
    origin = float(s.onsets[start])
    return {
        "meter": list(meter) if meter else None,
        "at": round(origin - float(starts[first]), 3),
        "measures": [round(v, 3) for v in lengths],
        "onsets": [round(float(o) - origin, 3) for o in s.onsets[start : end + 1]],
        "number": None,  # the stream keeps bar places, not the numbers printed in the score
    }


def score_staff(
    s: StreamNotes, start: int, end: int, score: list["ScoreMeasure"]
) -> dict[str, object] | None:
    """`phrase_staff` from the score's own measures (`app.music.musicxml.part_measures`): its time
    signature, its bar lengths (a pickup as short as it is) and the first bar's number.

    A stream note's measure is its place in the part from 1, its beat the quarter it starts on
    from 1. Returns None when the notes point past the score (a different edition).
    """
    first, last = int(s.measures[start]), int(s.measures[end])
    if first < 1 or last > len(score):
        return None
    span = score[first - 1 : last]
    starts = np.concatenate([[0.0], np.cumsum([m.length for m in span])])
    at = float(s.beats[start]) - 1.0
    onsets = [
        round(float(starts[int(s.measures[i]) - first] + s.beats[i] - 1.0) - at, 3)
        for i in range(start, end + 1)
    ]
    if any(b < a - 1e-3 for a, b in zip(onsets, onsets[1:], strict=False)):
        return None  # out of order: the beats do not fit these measures
    head = span[0]
    return {
        "meter": list(head.time) if head.time else None,
        "at": round(at, 3),
        "measures": [round(m.length, 3) for m in span],
        "onsets": onsets,
        "number": None if head.implicit else head.number,
    }


def straight_stream(
    pitches: list[int], durations: list[float], beats_per_bar: int = 4
) -> StreamNotes:
    """Notes with durations only (the sample catalog): assume x/4 bars from the first note."""
    d = np.asarray(durations, dtype=np.float64)
    onsets = np.concatenate([[0.0], np.cumsum(d)[:-1]])
    measures = (onsets // beats_per_bar).astype(int)
    return StreamNotes(
        pitches=np.asarray(pitches),
        onsets=onsets,
        durations=d,
        measures=measures,
        beats=onsets - measures * beats_per_bar + 1,
        pickups=np.zeros(len(pitches), dtype=bool),
    )
