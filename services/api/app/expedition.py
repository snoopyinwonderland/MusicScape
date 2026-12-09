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
    return curve_scorer([p.pitches for p in phrases])


def curve_scorer(curves: list[np.ndarray], detail: bool = False) -> Scorer:
    """`shape_scorer` over any curves, e.g. phrases sampled in time (`app.showcase.timed_curve`).

    With `detail`, the score is the lower of the plain correlation and the correlation after
    removing each curve's straight-line slope. A ridge falling away from a summit otherwise matches
    any falling phrase at 0.9 whatever its bends; the eye compares the bends.
    """
    shapes = znorm(
        np.stack([resample(np.asarray(c, dtype=np.float64), QUERY_LENGTH) for c in curves]), axis=1
    )
    bends = detrend(shapes)

    def score(query: np.ndarray, turns: int) -> np.ndarray:
        q = znorm(resample(np.asarray(query, dtype=np.float64), QUERY_LENGTH))
        out = shapes @ q / QUERY_LENGTH
        if detail:
            out = np.minimum(out, bends @ detrend(q[None, :])[0] / QUERY_LENGTH)
        return np.clip(out, 0.0, 1.0)

    return score


def detrend(rows: np.ndarray) -> np.ndarray:
    """Each row minus its least-squares straight line, then z-normalized (flat → zeros)."""
    t = np.arange(rows.shape[-1], dtype=np.float64)
    t -= t.mean()
    slope = rows @ t / (t @ t)
    centered = rows - rows.mean(axis=-1, keepdims=True)
    return znorm(centered - slope[..., None] * t, axis=-1)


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
    headings, table = heading_scores(
        panorama, bearings, scorer, phrase_count, hfov_deg, heading_step, bins, min_span, min_turns
    )
    matchable = ~np.isnan(table).all(axis=1)
    views = int(matchable.sum())
    if views == 0:
        return np.full(phrase_count, np.nan), np.full(phrase_count, np.nan), 0
    rows = np.nan_to_num(table, nan=-np.inf).argmax(axis=0)  # first heading on ties
    columns = np.arange(phrase_count)
    return table[rows, columns], headings[rows].astype(float), views


def heading_scores(
    panorama: np.ndarray,
    bearings: np.ndarray,
    scorer: Scorer,
    phrase_count: int,
    hfov_deg: float,
    heading_step: float,
    bins: int,
    min_span: float,
    min_turns: int,
) -> tuple[np.ndarray, np.ndarray]:
    """Every heading at one place and its (headings, phrases) scores; NaN rows are not matchable."""
    headings = np.arange(0, 360, heading_step)
    table = np.full((headings.size, phrase_count), np.nan)
    for k, h in enumerate(headings):
        window = np.interp(column_azimuths(h, hfov_deg, bins), bearings, panorama, period=360)
        valid = eligible_query(interpolate_nans(window), coverage(window), min_span, min_turns, [])
        if valid:
            table[k] = scorer(*valid)
    return headings, table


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


def choose_places(
    scores: np.ndarray,
    latlon: np.ndarray,
    floor: float,
    per_phrase: int = 2,
    min_gap_km: float = 1.5,
) -> list[list[int]]:
    """Icon places per phrase: best first, passing the floor, `min_gap_km` apart within a phrase.

    A place hosts one phrase only, so every bar gets its own scene; phrases with the fewest
    candidates choose first. An empty list makes that phrase a bridge bar.
    """
    passing = np.nan_to_num(scores, nan=-1.0) >= floor
    order = np.argsort(passing.sum(axis=0), kind="stable")
    used: set[int] = set()
    chosen: list[list[int]] = [[] for _ in range(scores.shape[1])]
    for j in order:
        for i in np.argsort(-np.nan_to_num(scores[:, j], nan=-1.0), kind="stable"):
            if len(chosen[j]) >= per_phrase or not passing[i, j]:
                break
            if int(i) in used or any(
                distance_km(latlon[i], latlon[k]) < min_gap_km for k in chosen[j]
            ):
                continue
            chosen[j].append(int(i))
            used.add(int(i))
    return chosen


def distance_km(a: np.ndarray, b: np.ndarray) -> float:
    """Short-range distance between two (lat, lon) points."""
    dy = (a[0] - b[0]) * 111.0
    dx = (a[1] - b[1]) * 111.0 * np.cos(np.radians((a[0] + b[0]) / 2))
    return float(np.hypot(dx, dy))


def compact_rests(
    onsets: np.ndarray, durations: np.ndarray, max_rest: float = 1.0
) -> np.ndarray:
    """Onsets (from 0) with every silence between notes cut to at most `max_rest` quarters.

    A phrase window can span a long rest or a section break in the source; played on its own
    in a scene it should still sound like one phrase.
    """
    out = np.zeros(len(onsets))
    for k in range(1, len(onsets)):
        gap = onsets[k] - (onsets[k - 1] + durations[k - 1])
        step = onsets[k] - onsets[k - 1] - max(0.0, gap - max_rest)
        out[k] = out[k - 1] + max(0.0, step)
    return out


def played_spans(phrases: list[Phrase], note_count: int) -> list[tuple[int, int]]:
    """(start, end) notes each bar plays: its phrase, then what follows up to the next phrase.

    Phrases are the shortest indexed windows and need not touch (and the song's last notes can
    fall after the last one). Bars played in a row must still be the whole song, so the notes
    between are carried by the bar before them. A song that starts before its first phrase has
    no bar for those notes: ValueError rather than a silent cut.
    """
    if not phrases:
        return []
    if phrases[0].start > 0:
        raise ValueError(f"notes 0..{phrases[0].start - 1} come before the first phrase")
    ends = [p.start for p in phrases[1:]] + [note_count]
    return [(p.start, end) for p, end in zip(phrases, ends, strict=True)]


def highest_floor(scores: np.ndarray, ready_phrases: int, min_places: int = 2) -> float | None:
    """Highest floor at which `ready_phrases` phrases each have `min_places` places."""
    if scores.size == 0 or not 1 <= ready_phrases <= scores.shape[1]:
        return None
    if scores.shape[0] < min_places:
        return None
    kth = np.sort(np.nan_to_num(scores, nan=-1.0), axis=0)[-min_places]  # per phrase
    floor = float(np.sort(kth)[::-1][ready_phrases - 1])
    return floor if floor >= 0 else None
