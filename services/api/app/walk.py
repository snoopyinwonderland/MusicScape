"""City walk (docs/GAME_DESIGN.md §14): a character walks one street and stops where a view sings.

Pure helpers over precomputed scores; DEM, buildings and index I/O stay in `scripts/build_walk.py`.

- `route_points`: a hand-drawn street (vertices) cut into points every few tens of meters, with
  each point's distance along the walk.
- `pick_spots`: where to stop, which way to look and which phrase plays there. Unlike the main
  page's scenes, a near wall that hides the mountains is kept: that is the street's own skyline.
"""

import math
from collections.abc import Callable

import numpy as np

EARTH_M_PER_DEG = 111_000.0


def _local_m(a: tuple[float, float], b: tuple[float, float]) -> tuple[float, float]:
    """(east, north) meters from a to b, short range."""
    north = (b[0] - a[0]) * EARTH_M_PER_DEG
    east = (b[1] - a[1]) * EARTH_M_PER_DEG * math.cos(math.radians((a[0] + b[0]) / 2))
    return east, north


def _sample(
    vertices: list[tuple[float, float]], step_m: float
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Points every `step_m` along the polyline, their distance along it and their leg index."""
    if len(vertices) < 2:
        raise ValueError("a route needs at least two vertices")
    if step_m <= 0:
        raise ValueError("step_m must be positive")
    lengths = [math.hypot(*_local_m(a, b)) for a, b in zip(vertices, vertices[1:], strict=False)]
    total = float(sum(lengths))
    count = max(1, round(total / step_m))
    targets = np.linspace(0.0, total, count + 1)
    starts = np.concatenate([[0.0], np.cumsum(lengths)])
    out = np.zeros((targets.size, 2))
    legs = np.zeros(targets.size, dtype=int)
    for i, d in enumerate(targets):
        k = int(np.clip(np.searchsorted(starts, d, side="right") - 1, 0, len(lengths) - 1))
        t = 0.0 if lengths[k] == 0 else (d - starts[k]) / lengths[k]
        a, b = vertices[k], vertices[k + 1]
        out[i] = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
        legs[i] = k
    return out, targets, legs


def route_points(
    vertices: list[tuple[float, float]], step_m: float
) -> tuple[np.ndarray, np.ndarray]:
    """Points every `step_m` along the polyline (both ends included) and their distance along it.

    Returns ((N, 2) lat/lon, (N,) meters from the start).
    """
    points, at, _ = _sample(vertices, step_m)
    return points, at


def corridor_points(
    vertices: list[tuple[float, float]], step_m: float, offsets_m: list[float]
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """A grid across the street: every route point shifted sideways by each offset.

    Positive offsets are to the right of the walking direction. Where the player may roam, each
    grid point carries its own skyline. Returns ((N, 2) lat/lon, (N,) meters along, (N,) offset),
    route point by route point, offsets in the given order.
    """
    centers, at, legs = _sample(vertices, step_m)
    points, along, side = [], [], []
    for (lat, lon), d, k in zip(centers, at, legs, strict=True):
        east, north = _local_m(vertices[k], vertices[k + 1])
        norm = math.hypot(east, north) or 1.0
        right_e, right_n = north / norm, -east / norm
        for off in offsets_m:
            points.append((
                lat + right_n * off / EARTH_M_PER_DEG,
                lon + right_e * off / (EARTH_M_PER_DEG * math.cos(math.radians(lat))),
            ))
            along.append(d)
            side.append(off)
    return np.array(points), np.array(along), np.array(side, dtype=float)


def project_onto(
    lines: list[list[tuple[float, float]]], point: tuple[float, float]
) -> tuple[int, float, float]:
    """(line, meters along it, meters off it) of the line passing nearest to `point`.

    A branch of a walk starts on an earlier line; this finds where (its junction)."""
    best = (0, 0.0, math.inf)
    for li, vertices in enumerate(lines):
        start = 0.0
        for a, b in zip(vertices, vertices[1:], strict=False):
            ex, ny = _local_m(a, b)
            px, py = _local_m(a, point)
            length2 = ex * ex + ny * ny
            t = 0.0 if length2 == 0 else min(1.0, max(0.0, (px * ex + py * ny) / length2))
            off = math.hypot(px - ex * t, py - ny * t)
            if off < best[2]:
                best = (li, start + t * math.sqrt(length2), off)
            start += math.sqrt(length2)
    return best


def plane_m(points: np.ndarray) -> np.ndarray:
    """(N, 2) lat/lon as (east, north) meters around their mean, for distances between lines."""
    lat0 = float(points[:, 0].mean())
    lon0 = float(points[:, 1].mean())
    return np.column_stack([
        (points[:, 1] - lon0) * EARTH_M_PER_DEG * math.cos(math.radians(lat0)),
        (points[:, 0] - lat0) * EARTH_M_PER_DEG,
    ])


def pick_spots(
    scores: np.ndarray,
    at_m: np.ndarray,
    floor: float,
    count: int,
    min_gap_m: float,
    accept: Callable[[int, int, int], bool] | None = None,
    xy_m: np.ndarray | None = None,
) -> list[tuple[int, int, int]]:
    """(point, heading index, phrase) stops, in walking order.

    `scores` is (points, headings, phrases), NaN where the view is not matchable (a wall with no
    bends). Best first, every phrase at most once, stops at least `min_gap_m` apart along the walk
    (too close is noisy, too far is dull). `accept` is the final check, asked last. A walk with
    branches passes `xy_m`, each point's (east, north) meters: the gap is then measured straight,
    since `at_m` restarts on every branch.
    """
    found = np.argwhere(scores >= floor)  # NaN never passes
    return pick_from(found, scores[tuple(found.T)], at_m, count, min_gap_m, accept, xy_m)


def pick_from(
    found: np.ndarray,
    values: np.ndarray,
    at_m: np.ndarray,
    count: int,
    min_gap_m: float,
    accept: Callable[[int, int, int], bool] | None = None,
    xy_m: np.ndarray | None = None,
) -> list[tuple[int, int, int]]:
    """`pick_spots` over the candidates alone: (K, 3) point/heading/phrase rows that passed the
    floor, in row-major order, and their scores. A long street's full score table does not fit
    in memory (300 points x 180 headings x 29k phrases is 12 GB); its passing entries do."""
    picked: list[tuple[int, int, int]] = []
    phrases: set[int] = set()

    def gap(p: int, q: int) -> float:
        if xy_m is None:
            return float(abs(at_m[p] - at_m[q]))
        return float(np.hypot(*(xy_m[p] - xy_m[q])))

    # Best first; equal scores keep row-major order, as a stable sort of the whole table would.
    for k in np.argsort(-np.asarray(values), kind="stable"):
        if len(picked) >= count:
            break
        p, h, j = (int(x) for x in found[k])
        if j in phrases:
            continue
        if any(gap(p, q) < min_gap_m for q, _, _ in picked):
            continue
        if accept is not None and not accept(p, h, j):
            continue
        picked.append((p, h, j))
        phrases.add(j)
    return sorted(picked, key=lambda s: at_m[s[0]])


def spot_id(route: str, song: str, phrase: int) -> str:
    """A stop's id names its phrase (song and 0-based phrase number), not its order on the walk:
    the music box stores these ids, and a rebuilt walk must not turn a collected phrase into
    another song. `pick_spots` uses every phrase at most once, so the id is unique in a walk."""
    return f"{route}-{song}-{phrase + 1}"


def same_points(saved: np.ndarray, points: np.ndarray) -> bool:
    """Whether cached panoramas were taken at exactly these points (both rounded to 1e-6°).

    `np.allclose`'s relative tolerance is ~1e-3° at longitude 127 (about 100 m): a street slid
    a few meters sideways would reuse the old skylines."""
    return saved.shape == points.shape and bool(np.all(np.abs(saved - points) <= 5e-7))


def repeat_share(pitches: np.ndarray) -> float:
    """Share of note changes that repeat the note: how much a phrase stands still (flat roofs)."""
    steps = np.diff(np.asarray(pitches, dtype=np.float64))
    return float(np.mean(steps == 0)) if steps.size else 0.0
