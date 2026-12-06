"""Fan expedition planning (docs/GAME_DESIGN.md §8): where is each phrase of one song hidden?

A song is cut into required phrases. A map place (one grid point; nearby headings at one point are
the same place for a player) gets, per phrase, the best score over the headings it looks along.
A phrase is "ready" when at least `min_places` distinct places pass the floor; a phrase that can
never be ready becomes a bridge bar in the ending. Pure functions; DEM and index I/O stay in
`scripts/plan_expedition.py`.
"""

from collections.abc import Callable
from dataclasses import dataclass

import numpy as np

from app.music.query import eligible_query
from app.pipeline.alignment import interpolate_nans
from app.pipeline.features import QUERY_LENGTH, resample, znorm
from app.pipeline.reference.horizon import column_azimuths
from app.pipeline.skyline import coverage

# (query, turns) → one score per phrase, 0..1, higher is more alike.
Scorer = Callable[[np.ndarray, int], np.ndarray]


@dataclass(frozen=True)
class Phrase:
    start: int  # first note index in the song
    length: int  # notes
    pitches: np.ndarray


def pick_phrases(windows: np.ndarray, pitches: np.ndarray) -> list[Phrase]:
    """Required phrases: non-overlapping indexed windows of the shortest length, left to right.

    `windows` is (K, 2) = start, length of one song's searchable windows (the shape index's).
    """
    if len(windows) == 0:
        return []
    shortest = int(windows[:, 1].min())
    starts = sorted(int(s) for s, n in windows if n == shortest)
    phrases: list[Phrase] = []
    end = -1
    for start in starts:
        if start > end:
            phrases.append(Phrase(start, shortest, pitches[start : start + shortest].astype(float)))
            end = start + shortest - 1
    return phrases


def shape_scorer(phrases: list[Phrase]) -> Scorer:
    """Absolute shape likeness: correlation of the normalized curves, negatives as 0.

    Unlike the app's match %, it does not depend on how many other songs the index holds,
    so one song's phrases can be scored on their own.
    """
    shapes = znorm(np.stack([resample(p.pitches, QUERY_LENGTH) for p in phrases]), axis=1)

    def score(query: np.ndarray, turns: int) -> np.ndarray:
        q = znorm(resample(np.asarray(query, dtype=np.float64), QUERY_LENGTH))
        return np.clip(shapes @ q / QUERY_LENGTH, 0.0, 1.0)

    return score


def place_scores(
    panorama: np.ndarray,
    bearings: np.ndarray,
    scorer: Scorer,
    phrase_count: int,
    hfov_deg: float,
    heading_step: float,
    bins: int,
    min_span: float,
    min_turns: int,
) -> tuple[np.ndarray, np.ndarray, int]:
    """Best score and its heading per phrase at one place, and how many headings were matchable."""
    best = np.full(phrase_count, np.nan)
    heading = np.full(phrase_count, np.nan)
    views = 0
    for h in np.arange(0, 360, heading_step):
        window = np.interp(column_azimuths(h, hfov_deg, bins), bearings, panorama, period=360)
        valid = eligible_query(interpolate_nans(window), coverage(window), min_span, min_turns, [])
        if not valid:
            continue
        views += 1
        scores = scorer(*valid)
        better = ~(scores <= best)  # NaN best → True
        best[better] = scores[better]
        heading[better] = h
    return best, heading, views


@dataclass(frozen=True)
class Readiness:
    floor: float
    places_per_phrase: list[int]
    ready: list[bool]  # ≥ min_places distinct places
    shared_places: int  # places passing for two or more phrases (one view, several bars)


def readiness(scores: np.ndarray, floor: float, min_places: int = 2) -> Readiness:
    """`scores` is (places, phrases); NaN = nothing matchable there."""
    passing = np.nan_to_num(scores, nan=-1.0) >= floor
    counts = passing.sum(axis=0)
    return Readiness(
        floor=floor,
        places_per_phrase=[int(c) for c in counts],
        ready=[bool(c >= min_places) for c in counts],
        shared_places=int((passing.sum(axis=1) >= 2).sum()),
    )


def highest_floor(scores: np.ndarray, ready_phrases: int, min_places: int = 2) -> float | None:
    """Highest floor at which `ready_phrases` phrases each have `min_places` places."""
    if scores.size == 0 or not 1 <= ready_phrases <= scores.shape[1]:
        return None
    if scores.shape[0] < min_places:
        return None
    kth = np.sort(np.nan_to_num(scores, nan=-1.0), axis=0)[-min_places]  # per phrase
    floor = float(np.sort(kth)[::-1][ready_phrases - 1])
    return floor if floor >= 0 else None
