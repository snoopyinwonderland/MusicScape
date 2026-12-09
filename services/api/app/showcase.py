"""Main-page showcase (docs/GAME_DESIGN.md §13): landscapes that sing, and where a song is hidden.

Phrases are scored the way the strip on screen draws them (`melody_scorer`): in time, by their
bends rather than the ridge's overall slope, and note by note in direction.
Two picks over precomputed scores, both pure:

- `pick_scenes`: for the opening screen, which (viewpoint, heading, song) to show. A viewpoint keeps
  a few headings far enough apart that turning around plays a different song.
- `pick_finds`: for "where is my song?", the places one song's phrases are hidden, the opening
  phrase first because it is the one people recognize.

DEM and index I/O stay in `scripts/build_showcase.py`.
"""

import math
from collections.abc import Callable
from dataclasses import dataclass

import numpy as np

from app.expedition import Scorer, curve_scorer, distance_km
from app.music.query import eligible_query
from app.pipeline.alignment import interpolate_nans
from app.pipeline.features import QUERY_LENGTH, resample, znorm
from app.pipeline.skyline import coverage

COMPASS = ("북", "북동", "동", "남동", "남", "남서", "서", "북서")


@dataclass(frozen=True)
class Landmark:
    name: str
    lat: float
    lon: float
    view: bool = False  # an opening-screen viewpoint, not only a name to describe places by


def compass(bearing_deg: float) -> str:
    return COMPASS[int(((bearing_deg % 360) + 22.5) // 45) % 8]


def bearing_deg(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Initial bearing from a to b, degrees clockwise from north (short range)."""
    dy = (b[0] - a[0]) * 111.0
    dx = (b[1] - a[1]) * 111.0 * math.cos(math.radians((a[0] + b[0]) / 2))
    return math.degrees(math.atan2(dx, dy)) % 360


def describe_place(lat: float, lon: float, anchors: list[Landmark], at_km: float = 0.4) -> str:
    """'인왕산 정상' when on a named place, else '인왕산 정상에서 남서쪽 1.2km'."""
    if not anchors:
        return ""
    here = np.array([lat, lon])
    nearest = min(anchors, key=lambda a: distance_km(here, np.array([a.lat, a.lon])))
    d = distance_km(here, np.array([nearest.lat, nearest.lon]))
    if d <= at_km:
        return nearest.name
    direction = compass(bearing_deg((nearest.lat, nearest.lon), (lat, lon)))
    return f"{nearest.name}에서 {direction}쪽 {d:.1f}km"


def timed_curve(
    pitches: np.ndarray, onsets: np.ndarray, durations: np.ndarray, samples: int = QUERY_LENGTH
) -> np.ndarray:
    """A phrase as the music-box strip draws it: each note holds its pitch across its length.

    Scoring by note order alone ignores rhythm, so a ridge could match a phrase whose long notes
    stretch it into another shape on screen. `onsets` start at 0 (rests already closed up).
    """
    onsets = np.asarray(onsets, dtype=np.float64)
    end = float(np.max(onsets + np.asarray(durations, dtype=np.float64)))
    t = (np.arange(samples) + 0.5) / samples * end
    which = np.clip(np.searchsorted(onsets, t, side="right") - 1, 0, len(onsets) - 1)
    return np.asarray(pitches, dtype=np.float64)[which]


FLAT_STEP = 0.12  # ridge change (z units of the 64-point query) below which a step counts as level
# Stray notes (`stray_notes`): one may sit out per this many notes, at most MAX_SKIPS a phrase.
NOTES_PER_SKIP = 8
MAX_SKIPS = 2


@dataclass(frozen=True)
class TimedPhrase:
    pitches: np.ndarray
    onsets: np.ndarray  # from 0, rests closed up
    durations: np.ndarray


def skip_allowance(notes: int) -> int:
    return min(MAX_SKIPS, notes // NOTES_PER_SKIP)


@dataclass(frozen=True)
class _Steps:
    """Note-by-note directions of phrases, padded to the longest (rows = phrases)."""

    centers: np.ndarray  # note centers in time, 0..1
    moves: np.ndarray  # sign of each note change
    used: np.ndarray
    leaps: np.ndarray  # sign from note k to k+2, as if note k+1 sat out
    leap_used: np.ndarray
    allow: np.ndarray  # stray notes each phrase may leave out

    @staticmethod
    def of(phrases: list[TimedPhrase]) -> "_Steps":
        longest = max(len(p.pitches) for p in phrases)
        rows = len(phrases)
        centers = np.zeros((rows, longest))
        moves = np.zeros((rows, max(longest - 1, 0)))
        leaps = np.zeros((rows, max(longest - 2, 0)))
        allow = np.zeros(rows, dtype=int)
        used = np.zeros_like(moves, dtype=bool)
        leap_used = np.zeros_like(leaps, dtype=bool)
        for i, p in enumerate(phrases):
            onsets = np.asarray(p.onsets, dtype=np.float64)
            durations = np.asarray(p.durations, dtype=np.float64)
            pitches = np.asarray(p.pitches, dtype=np.float64)
            n = len(onsets)
            centers[i, :n] = (onsets + durations / 2) / float(np.max(onsets + durations))
            moves[i, : n - 1] = np.sign(np.diff(pitches))
            used[i, : n - 1] = True
            if n >= 3:
                leaps[i, : n - 2] = np.sign(pitches[2:] - pitches[:-2])
                leap_used[i, : n - 2] = True
            allow[i] = skip_allowance(n)
        return _Steps(centers, moves, used, leaps, leap_used, allow)

    def fit(self, q: np.ndarray, flat_step: float) -> tuple[np.ndarray, np.ndarray]:
        """(step score per phrase, stray mask: column j = note j + 1 sits out) for one query."""
        grid = np.linspace(0, 1, q.size)
        ridge = np.interp(self.centers, grid, q)

        def directions(change: np.ndarray) -> np.ndarray:
            return np.where(np.abs(change) < flat_step, 0.0, np.sign(change))

        agree = (directions(np.diff(ridge, axis=1)) == self.moves) & self.used
        leap_ok = directions(ridge[:, 2:] - ridge[:, :-2]) == self.leaps
        # A stray note: the ridge goes against it on both sides, and the line from the note
        # before to the note after goes the ridge's way. Taken left to right, never two in a row
        # (they would share a step), up to the phrase's allowance.
        candidates = self.leap_used & leap_ok & ~agree[:, :-1] & ~agree[:, 1:]
        stray = np.zeros_like(candidates)
        taken = np.zeros(candidates.shape[0], dtype=int)
        for j in range(candidates.shape[1]):
            ok = candidates[:, j] & (taken < self.allow)
            if j > 0:
                ok &= ~stray[:, j - 1]
            stray[:, j] = ok
            taken += ok
        # Leaving a note out turns its two wrong steps into one right step; the count of steps
        # stays the phrase's own, so a skipped note still costs a step.
        counts = np.maximum(self.used.sum(axis=1), 1)
        return (agree.sum(axis=1) + stray.sum(axis=1)) / counts, stray


def melody_scorer(phrases: list[TimedPhrase], flat_step: float = FLAT_STEP) -> Scorer:
    """What the eye checks between the strip and the ridge, as the lowest of three, 0..1:

    - shape: correlation of the ridge and the phrase drawn in time (`timed_curve`);
    - bends: the same after removing both straight-line slopes (a ridge falling from a summit
      otherwise matches any falling phrase);
    - steps: share of note changes where the ridge goes the same way between the two notes'
      centers — up, down, or level for a repeated note. Mountains rarely hold still, many melodies
      repeat notes; this is the score that notices. A stray note or two may sit out
      (`stray_notes`): a tune is still recognized with one note off.
    """
    shape = curve_scorer(
        [timed_curve(p.pitches, p.onsets, p.durations) for p in phrases], detail=True
    )
    steps = _Steps.of(phrases)

    def score(query: np.ndarray, turns: int) -> np.ndarray:
        q = znorm(resample(np.asarray(query, dtype=np.float64), QUERY_LENGTH))
        return np.minimum(shape(query, turns), steps.fit(q, flat_step)[0])

    return score


def stray_notes(phrase: TimedPhrase, query: np.ndarray, flat_step: float = FLAT_STEP) -> list[int]:
    """Notes of the phrase that go against the ridge on both sides: shown, not played.

    The same choice `melody_scorer` makes, so what is skipped on screen is what was scored.
    """
    q = znorm(resample(np.asarray(query, dtype=np.float64), QUERY_LENGTH))
    _, stray = _Steps.of([phrase]).fit(q, flat_step)
    return [int(j) + 1 for j in np.flatnonzero(stray[0])]


def final_score(
    phrase: TimedPhrase, ridge: np.ndarray, min_span: float, min_turns: int,
    flat_step: float = FLAT_STEP,
) -> float | None:
    """The score of the ridge a scene actually shows (its own columns), None if unmatchable.

    Candidates are searched on a panorama interpolated to each heading; the ridge computed for
    the published scene differs slightly, and the step score moves in whole note changes, so a
    borderline candidate can fall below the floor. What is shown is scored again with this.
    """
    fit = final_fit(phrase, ridge, min_span, min_turns, flat_step)
    return None if fit is None else fit[0]


def final_fit(
    phrase: TimedPhrase, ridge: np.ndarray, min_span: float, min_turns: int,
    flat_step: float = FLAT_STEP,
) -> tuple[float, list[int]] | None:
    """`final_score` and the phrase's stray notes on that ridge, None if unmatchable."""
    window = np.asarray(ridge, dtype=np.float64)
    valid = eligible_query(interpolate_nans(window), coverage(window), min_span, min_turns, [])
    if not valid:
        return None
    score = float(melody_scorer([phrase], flat_step)(*valid)[0])
    return score, stray_notes(phrase, valid[0], flat_step)


def terrain_share(ridge: np.ndarray, layers: np.ndarray, tolerance_deg: float = 1.0) -> float:
    """Share of the view where the skyline is the land itself, not a building in front of it.

    `ridge` is the full skyline (buildings included); `layers` the terrain-only ridges by distance.
    The opening screen shows mountains, so it skips views a near wall fills. (Photo matching keeps
    near occluders: that is what a person there sees.)
    """
    terrain = np.nanmax(np.where(np.isfinite(layers), layers, -np.inf), axis=0)
    both = np.isfinite(ridge) & np.isfinite(terrain)
    if not both.any():
        return 0.0
    return float(np.mean(ridge[both] - terrain[both] <= tolerance_deg))


def _turn(a: float, b: float) -> float:
    return abs((a - b + 180) % 360 - 180)


def pick_scenes(
    scores: np.ndarray,
    headings: np.ndarray,
    floor: float,
    per_viewpoint: int = 2,
    min_turn: float = 60.0,
    accept: Callable[[int, int, int], bool] | None = None,
) -> list[tuple[int, int, int]]:
    """(viewpoint, heading index, song) triples, best first, every song at most once.

    `scores` is (viewpoints, headings, songs), NaN where the view is not matchable. Within a
    viewpoint the chosen headings are at least `min_turn` degrees apart. `accept` is asked last,
    only for a candidate that would otherwise be picked (the final check, e.g. the shown ridge's
    own score); a refused one is skipped.
    """
    flat = np.nan_to_num(scores, nan=-1.0)
    order = np.argsort(-flat, axis=None, kind="stable")
    picked: list[tuple[int, int, int]] = []
    songs: set[int] = set()
    for at in order:
        v, h, s = (int(x) for x in np.unravel_index(at, flat.shape))
        if flat[v, h, s] < floor:
            break
        if s in songs:
            continue
        mine = [hh for vv, hh, _ in picked if vv == v]
        if len(mine) >= per_viewpoint:
            continue
        if any(_turn(headings[h], headings[hh]) < min_turn for hh in mine):
            continue
        if accept is not None and not accept(v, h, s):
            continue
        picked.append((v, h, s))
        songs.add(s)
    return picked


def pick_finds(
    scores: np.ndarray,
    latlon: np.ndarray,
    floor: float,
    per_song: int = 3,
    min_gap_km: float = 1.5,
    accept: Callable[[int, int], bool] | None = None,
) -> list[tuple[int, int]]:
    """(place, phrase) pairs for one song: the opening phrase's best place first if it passes,
    then the best of the rest, one find per phrase where possible, places `min_gap_km` apart.

    `scores` is (places, phrases), NaN = nothing matchable there. `accept` is the final check
    (as in `pick_scenes`), asked once per candidate that would otherwise be picked.
    """
    flat = np.nan_to_num(scores, nan=-1.0)
    picked: list[tuple[int, int]] = []
    verdicts: dict[tuple[int, int], bool] = {}

    def fits(p: int) -> bool:
        return all(distance_km(latlon[p], latlon[q]) >= min_gap_km for q, _ in picked)

    def accepted(p: int, j: int) -> bool:
        if accept is None:
            return True
        if (p, j) not in verdicts:
            verdicts[(p, j)] = accept(p, j)
        return verdicts[(p, j)]

    def take(candidates: np.ndarray, phrase_free: bool) -> None:
        for at in candidates:
            if len(picked) >= per_song:
                return
            p, j = (int(x) for x in np.unravel_index(at, flat.shape))
            if flat[p, j] < floor:
                return
            if phrase_free and any(j == jj for _, jj in picked):
                continue
            if (p, j) not in picked and fits(p) and accepted(p, j):
                picked.append((p, j))

    if flat.size == 0:
        return picked
    opening = np.argsort(-flat[:, 0], kind="stable") * flat.shape[1]  # flat indices of column 0
    take(opening, phrase_free=True)  # its best place, or the next if the final check refuses
    order = np.argsort(-flat, axis=None, kind="stable")
    take(order, phrase_free=True)
    take(order, phrase_free=False)
    return picked
