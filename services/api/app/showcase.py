"""Main-page showcase (docs/GAME_DESIGN.md §13): landscapes that sing, and where a song is hidden.

Two picks over precomputed scores, both pure:

- `pick_scenes`: for the opening screen, which (viewpoint, heading, song) to show. A viewpoint keeps
  a few headings far enough apart that turning around plays a different song.
- `pick_finds`: for "where is my song?", the places one song's phrases are hidden, the opening
  phrase first because it is the one people recognize.

DEM and index I/O stay in `scripts/build_showcase.py`.
"""

import math
from dataclasses import dataclass

import numpy as np

from app.expedition import distance_km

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
) -> list[tuple[int, int, int]]:
    """(viewpoint, heading index, song) triples, best first, every song at most once.

    `scores` is (viewpoints, headings, songs), NaN where the view is not matchable. Within a
    viewpoint the chosen headings are at least `min_turn` degrees apart.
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
        picked.append((v, h, s))
        songs.add(s)
    return picked


def pick_finds(
    scores: np.ndarray,
    latlon: np.ndarray,
    floor: float,
    per_song: int = 3,
    min_gap_km: float = 1.5,
) -> list[tuple[int, int]]:
    """(place, phrase) pairs for one song: the opening phrase's best place first if it passes,
    then the best of the rest, one find per phrase where possible, places `min_gap_km` apart.

    `scores` is (places, phrases), NaN = nothing matchable there.
    """
    flat = np.nan_to_num(scores, nan=-1.0)
    picked: list[tuple[int, int]] = []

    def fits(p: int) -> bool:
        return all(distance_km(latlon[p], latlon[q]) >= min_gap_km for q, _ in picked)

    def take(candidates: np.ndarray, phrase_free: bool) -> None:
        for at in candidates:
            if len(picked) >= per_song:
                return
            p, j = (int(x) for x in np.unravel_index(at, flat.shape))
            if flat[p, j] < floor:
                return
            if phrase_free and any(j == jj for _, jj in picked):
                continue
            if (p, j) not in picked and fits(p):
                picked.append((p, j))

    if flat.size == 0:
        return picked
    opening = np.argsort(-flat[:, 0], kind="stable") * flat.shape[1]  # flat indices of column 0
    take(opening[:1], phrase_free=True)
    order = np.argsort(-flat, axis=None, kind="stable")
    take(order, phrase_free=True)
    take(order, phrase_free=False)
    return picked
