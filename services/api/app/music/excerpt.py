"""Cut the measures around a matched window out of one melody, with rhythm, for the staff.

All times are in quarter notes. Pure numpy over one stream's note arrays — shared by the shape
index and the sample catalog, and unit-tested.
"""

from dataclasses import dataclass

import numpy as np

MAX_EXCERPT_NOTES = 96
FALLBACK_CONTEXT_NOTES = 4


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
