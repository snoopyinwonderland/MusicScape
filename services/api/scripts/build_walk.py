"""Build a city walk (docs/GAME_DESIGN.md §14) from the DEM, local buildings and the shape index.

    uv run python scripts/build_walk.py --out ../../apps/web/public/walk

One static file per route, `<route>.json`, that the web reads without the API: the street to walk,
and the stops where the skyline (roofs and the mountains behind them) plays a showcase phrase.
Songs are the showcase's public-domain list; the street is a hand-drawn line along public roads.
Panoramas are cached in data/expeditions/ (git-ignored).
"""

import argparse
import json
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_showcase import (  # noqa: E402
    PANORAMA_STEP,
    Song,
    bar,
    load_songs,
    rounded,
    scene_place,
    timed_phrase,
)

from app.config import get_settings  # noqa: E402
from app.expedition import heading_scores  # noqa: E402
from app.music.shape_index import ShapeIndex  # noqa: E402
from app.pipeline.reference.dem import DemReferenceProvider, get_dem_provider  # noqa: E402
from app.schemas import CaptureMeta  # noqa: E402
from app.showcase import Landmark, describe_place, final_score, melody_scorer  # noqa: E402
from app.walk import corridor_points, pick_spots, repeat_share, route_points  # noqa: E402

# Hand-drawn along the middle of the road (checked against the local building footprints: every
# point is outside buildings). Landmarks name the stops; coordinates are approximate.
ROUTES = {
    "gwanghwamun": {
        "name": "광화문에서 서울광장까지",
        "vertices": [
            (37.5755, 126.9769),  # in front of Gwanghwamun gate
            (37.5730, 126.9770),
            (37.5710, 126.9770),
            (37.5702, 126.9771),  # Sejongno crossing
            (37.5690, 126.9773),  # Cheonggye Plaza corner
            (37.5660, 126.9773),  # past the library's corner
            (37.5657, 126.9779),  # Seoul Plaza
        ],
        "landmarks": [
            Landmark("광화문 앞", 37.5757, 126.9769),
            Landmark("세종대왕상", 37.5727, 126.9769),
            Landmark("이순신 장군상", 37.5710, 126.9769),
            Landmark("청계광장", 37.5690, 126.9780),
            Landmark("서울광장", 37.5657, 126.9779),
        ],
    },
}
LOOK_STEP = 2.0  # degrees between samples of a stop's all-around skyline (turning to listen)


def route_panoramas(
    provider: DemReferenceProvider, points: np.ndarray, eye: float, cache: Path
) -> tuple[np.ndarray, np.ndarray]:
    """360° skylines with buildings, and whether each point fell inside a footprint."""
    latlon = np.round(points, 6)
    if cache.exists():
        saved = np.load(cache)
        if saved["latlon"].shape == latlon.shape and np.allclose(saved["latlon"], latlon) and float(
            saved["eye"]
        ) == eye:
            print(f"panoramas from {cache}")
            return np.asarray(saved["angles"]), np.asarray(saved["inside"])
    bearings = np.arange(0, 360, PANORAMA_STEP)
    out = np.full((len(points), bearings.size), np.nan)
    inside = np.zeros(len(points), dtype=bool)
    t0 = time.time()
    for i, (lat, lon) in enumerate(points):
        meta = CaptureMeta(lat=float(lat), lon=float(lon))
        profile = provider.horizon_profile(meta, bearings, eye)
        inside[i] = "observer_in_building" in profile.warnings
        if profile.angles is not None:
            out[i] = profile.angles
    print(f"  {len(points)} panoramas, {time.time() - t0:.0f}s")
    cache.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(cache, latlon=latlon, eye=eye, angles=out, inside=inside)
    return out, inside


def report_repeats(
    songs: list[Song], owners: list[tuple[int, int]], city: np.ndarray, mountain: np.ndarray | None,
    floor: float,
) -> None:
    """§14.1's claim, checked: do phrases that repeat notes pass more often in the street?

    `city` and `mountain` are (places, phrases) best scores over headings.
    """
    share = np.array([repeat_share(timed_phrase(songs[k], j).pitches) for k, j in owners])
    groups = {"repeats ≥ 30%": share >= 0.3, "repeats < 30%": share < 0.3}
    for name, best in [("street", city), ("mountain viewpoints", mountain)]:
        if best is None:
            continue
        top = np.nan_to_num(best, nan=-1.0).max(axis=0)
        line = ", ".join(
            f"{g}: {int((top[m] >= floor).sum())}/{int(m.sum())} pass, "
            f"median best {np.median(top[m]):.2f}" for g, m in groups.items()
        )
        print(f"  {name}: {line}")


def main() -> None:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("--route", choices=sorted(ROUTES), default="gwanghwamun")
    ap.add_argument("--step-m", type=float, default=15.0)
    # Street skylines change fast with heading (a near corner sweeps across the view).
    ap.add_argument("--heading-step", type=float, default=2.0)
    ap.add_argument("--fov", type=float, default=60.0)
    ap.add_argument("--eye-height", type=float, default=1.6)
    ap.add_argument("--floor", type=float, default=0.8)
    ap.add_argument("--stops", type=int, default=8)
    ap.add_argument("--min-gap-m", type=float, default=100.0)
    ap.add_argument("--bpm", type=float, default=80)
    ap.add_argument("--corridor", nargs="+", type=float, default=[-24, -12, 0, 12, 24],
                    help="sideways offsets (m) of the roaming grid; stops stay on the line (0)")
    ap.add_argument("--cache-dir", type=Path,
                    default=Path(__file__).resolve().parents[1] / "data" / "expeditions")
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()

    route = ROUTES[args.route]
    settings = get_settings()
    provider = get_dem_provider(settings)
    songs = load_songs(ShapeIndex.load(settings.shape_index_dir))
    owners = [(k, j) for k, song in enumerate(songs) for j in range(len(song.phrases))]
    scorer = melody_scorer([timed_phrase(songs[k], j) for k, j in owners])
    print(f"{len(songs)} songs, {len(owners)} phrases")

    points, at_m = route_points(route["vertices"], args.step_m)
    pano, inside = route_panoramas(provider, points, args.eye_height,
                                   args.cache_dir / f"walk-{args.route}-panoramas.npz")
    print(f"{len(points)} points over {at_m[-1]:.0f} m, inside a building at "
          f"{[round(float(at_m[i])) for i in np.flatnonzero(inside)]} m")
    bearings = np.arange(0, 360, PANORAMA_STEP)

    def score_table(rows: np.ndarray) -> np.ndarray:
        table = np.full((len(rows), int(360 / args.heading_step), len(owners)), np.nan)
        for i, row in enumerate(rows):
            if np.isnan(row).all():
                continue
            _, table[i] = heading_scores(
                row, bearings, scorer, len(owners), args.fov, args.heading_step,
                settings.contour_samples, settings.min_query_span, settings.min_query_turns,
            )
        return table

    scores = score_table(pano)
    scores[inside] = np.nan
    headings = np.arange(0, 360, args.heading_step)

    mountain = None
    showcase_cache = args.cache_dir / "showcase-panoramas.npz"
    if showcase_cache.exists():
        from build_showcase import LANDMARKS

        views = sum(1 for lm in LANDMARKS if lm.view)
        mountain = np.nan_to_num(score_table(np.load(showcase_cache)["angles"][:views]),
                                 nan=-1.0).max(axis=1)
    report_repeats(songs, owners, np.nan_to_num(scores, nan=-1.0).max(axis=1), mountain,
                   args.floor)
    best_here = np.nan_to_num(scores, nan=-1.0).max(axis=(1, 2))
    print("best per point:", " ".join(f"{v:.2f}" for v in best_here))

    places: dict[tuple[int, int], dict | None] = {}
    final: dict[tuple[int, int, int], float] = {}

    def place_at(p: int, h: int) -> dict | None:
        if (p, h) not in places:
            lat, lon = (float(v) for v in points[p])
            label = describe_place(lat, lon, route["landmarks"], at_km=0.06)
            places[(p, h)] = scene_place(provider, "", lat, lon, float(headings[h]), 0.0, label,
                                         args.fov, args.eye_height)
        return places[(p, h)]

    def shown_ok(p: int, h: int, j: int) -> bool:
        place = place_at(p, h)
        if place is None:
            return False
        ridge = np.array([np.nan if v is None else v for v in place["ridge"]], dtype=float)
        k, jj = owners[j]
        score = final_score(timed_phrase(songs[k], jj), ridge, settings.min_query_span,
                            settings.min_query_turns)
        if score is None or score < args.floor:
            return False
        final[(p, h, j)] = score
        return True

    spots = []
    used: set[str] = set()
    look_idx = np.round(np.arange(0, 360, LOOK_STEP) / PANORAMA_STEP).astype(int)
    for p, h, j in pick_spots(scores, at_m, args.floor, args.stops, args.min_gap_m, shown_ok):
        k, jj = owners[j]
        song = songs[k]
        sid = f"{args.route}-{len(spots) + 1}"
        place = dict(place_at(p, h) or {}, id=sid, score=round(final[(p, h, j)], 3))
        spots.append({"id": sid, "at": round(float(at_m[p]), 1), "song": song.id,
                      "bar": bar(song, jj, place), "look": rounded(pano[p][look_idx], 1)})
        used.add(song.id)
        print(f"{at_m[p]:5.0f} m {place['label']} {headings[h]:.0f}°: {song.ko} phrase {jj + 1} "
              f"{place['score']:.3f} (search {scores[p, h, j]:.3f}, "
              f"repeats {repeat_share(timed_phrase(song, jj).pitches):.0%})")

    # Where the player may roam: the street's width, each point with its own skyline so turning
    # anywhere shows (and plays) what is in front. A point inside a footprint is a wall: null.
    side_offsets = [o for o in args.corridor if o != 0]
    side, _, _ = corridor_points(route["vertices"], args.step_m, side_offsets)
    side_pano, side_inside = route_panoramas(
        provider, side, args.eye_height, args.cache_dir / f"walk-{args.route}-sides.npz")
    grid = np.concatenate([points, side])
    grid_pano = np.concatenate([pano, side_pano])
    blocked = np.concatenate([inside, side_inside]) | np.isnan(grid_pano).all(axis=1)
    views = [
        [round(float(lat), 6), round(float(lon), 6),
         None if blocked[i] else rounded(grid_pano[i][look_idx], 1)]
        for i, (lat, lon) in enumerate(grid)
    ]
    print(f"{len(views)} views across the street, {int(blocked.sum())} walls")

    args.out.mkdir(parents=True, exist_ok=True)
    walk = {
        "version": 1, "id": args.route, "name": route["name"], "bpm": args.bpm, "fov": args.fov,
        "eye_height": args.eye_height, "floor": args.floor, "look_step": LOOK_STEP,
        "length_m": round(float(at_m[-1]), 1),
        "route": [[round(a, 6), round(b, 6)] for a, b in route["vertices"]],
        "spots": spots,
        "views": views,
        "landmarks": [{"name": lm.name, "lat": lm.lat, "lon": lm.lon} for lm in route["landmarks"]],
        "songs": [{"id": s.id, "ko": s.ko, "title": s.title, "composer": s.composer}
                  for s in songs if s.id in used],
    }
    path = args.out / f"{args.route}.json"
    path.write_text(json.dumps(walk, ensure_ascii=False), encoding="utf-8")
    print(f"wrote {path}: {len(spots)} stops, {len(used)} songs")


if __name__ == "__main__":
    main()
