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
from app.walk import (  # noqa: E402
    corridor_points,
    pick_from,
    plane_m,
    project_onto,
    repeat_share,
    route_points,
    same_points,
    spot_id,
)

# Hand-drawn along the middle of the road (checked against the local building footprints: every
# point is outside buildings). Landmarks name the stops; coordinates are approximate.
ROUTES = {
    "gwanghwamun": {
        "city": "서울",
        "name": "광화문에서 숭례문·흥인지문까지",
        "line_name": "세종대로 (숭례문)",
        "vertices": [
            (37.5755, 126.9769),  # in front of Gwanghwamun gate
            (37.5730, 126.9770),
            (37.5710, 126.9770),
            (37.5702, 126.9771),  # Sejongno crossing (Jongno branches off here)
            (37.5690, 126.9773),  # Cheonggye Plaza corner
            (37.5660, 126.9773),  # past the library's corner
            (37.5657, 126.9779),  # Seoul Plaza
            (37.5645, 126.9771),  # west of the Plaza Hotel's corner
            (37.5630, 126.9767),
            (37.5620, 126.9762),
            (37.5607, 126.9756),  # before Sungnyemun's roundabout
        ],
        # Each branch starts on an earlier line. Centred between the footprints, which are sparse
        # east of Jongno 3-ga (the surface model carries the roofs there).
        "branches": [
            {"name": "종로 (흥인지문)", "vertices": [
                (37.5702, 126.9771),  # Sejongno crossing
                (37.57027, 126.97780),
                (37.57015, 126.98290),  # Jonggak
                (37.57020, 126.98450),
                (37.57020, 126.98750),
                (37.57030, 126.98900),  # by Tapgol Park
                (37.57040, 126.99200),  # Jongno 3-ga
                (37.57080, 126.99850),  # Jongno 4-ga
                (37.57100, 127.00400),  # Jongno 5-ga
                (37.57108, 127.00840),  # before Heunginjimun's roundabout
            ]},
        ],
        "landmarks": [
            Landmark("광화문 앞", 37.5757, 126.9769),
            Landmark("세종대왕상", 37.5727, 126.9769),
            Landmark("이순신 장군상", 37.5710, 126.9769),
            Landmark("청계광장", 37.5690, 126.9780),
            Landmark("서울광장", 37.5657, 126.9779),
            Landmark("숭례문 앞", 37.5606, 126.9755),
            Landmark("보신각", 37.5699, 126.9834),
            Landmark("탑골공원", 37.5708, 126.9883),
            Landmark("광장시장", 37.5703, 126.9995),
            Landmark("흥인지문 앞", 37.5711, 127.0086),
        ],
    },
    # Other cities: buildings from OSM through Overpass (fetch_buildings.py --overpass), DEM from
    # Copernicus. Vertices checked against those footprints like the Seoul route.
    "london": {
        "city": "런던",
        "name": "트래펄가 광장에서 국회의사당까지",
        "vertices": [
            (51.50795, -0.12830),  # Trafalgar Square, by the fountains
            (51.50725, -0.12760),  # Charing Cross
            (51.50580, -0.12690),  # Whitehall
            (51.50440, -0.12650),
            (51.50270, -0.12610),  # the Cenotaph
            (51.50110, -0.12590),  # Parliament Square corner
            (51.50094, -0.12420),  # Bridge Street, under the clock tower
            (51.50086, -0.12280),  # onto Westminster Bridge
        ],
        "landmarks": [
            Landmark("트래펄가 광장", 51.5080, -0.1281),
            Landmark("호스 가즈", 51.5047, -0.1272),
            Landmark("다우닝가 입구", 51.5033, -0.1268),
            Landmark("빅벤", 51.5007, -0.1246),
            Landmark("웨스트민스터 다리", 51.5008, -0.1225),
        ],
    },
    "paris": {
        "city": "파리",
        "name": "샹젤리제, 롱푸앵에서 개선문까지",
        "vertices": [
            (48.86920, 2.31010),  # Rond-Point des Champs-Élysées
            (48.87050, 2.30560),
            (48.87180, 2.30120),  # George V
            (48.87290, 2.29720),  # where the avenue meets the Étoile
        ],
        "landmarks": [
            Landmark("롱푸앵", 48.8692, 2.3101),
            Landmark("조르주 생크", 48.8720, 2.3004),
            Landmark("개선문", 48.8738, 2.2950),
        ],
    },
    "shanghai": {
        "city": "상하이",
        "name": "와이탄 강변과 난징둥루",
        "line_name": "와이탄 강변",
        # WGS84 (OSM, Copernicus), not the offset coordinates of Chinese web maps: the promenade
        # runs along the west bank, found where the DSM drops to the river's level.
        "vertices": [
            (31.24250, 121.48585),  # Huangpu Park end
            (31.24050, 121.48555),
            (31.23850, 121.48575),  # across from the Customs House
            (31.23650, 121.48660),
            (31.23450, 121.48895),
            (31.23345, 121.48898),  # before the building at the promenade's south end
        ],
        # Nanjing East Road's OSM centreline (pedestrian from the Bund), checked against the
        # footprints: 10-15 m clear on both sides, sparse west of Henan Road.
        "branches": [
            {"name": "난징둥루 (보행가)", "vertices": [
                (31.24089, 121.48561),  # on the Bund, by the Peace Hotel
                (31.24089, 121.48531),
                (31.24084, 121.48490),
                (31.24074, 121.48436),
                (31.24063, 121.48387),
                (31.24045, 121.48323),
                (31.24026, 121.48261),
                (31.24003, 121.48178),
                (31.23982, 121.48109),
                (31.23954, 121.48033),  # Henan Road, where the pedestrian street begins
                (31.23920, 121.47950),
                (31.23859, 121.47799),
                (31.23827, 121.47707),
                (31.23798, 121.47630),
                (31.23779, 121.47581),  # Fujian Road
            ]},
        ],
        "landmarks": [
            Landmark("황푸 공원", 31.2427, 121.4860),
            Landmark("난징둥루 끝", 31.2409, 121.4854),
            Landmark("세관 시계탑", 31.2385, 121.4850),
            Landmark("와이탄 남쪽", 31.2340, 121.4888),
            Landmark("보행가 입구", 31.2395, 121.4803),
            Landmark("푸젠중루", 31.2378, 121.4758),
        ],
    },
    "newyork": {
        "city": "뉴욕",
        "name": "5번가, 센트럴파크에서 록펠러 센터까지",
        "vertices": [
            # Centred between the building fronts (a few meters west of a first guess).
            (40.76385, -73.97332),  # 59th Street, Grand Army Plaza
            (40.76015, -73.97603),
            (40.75648, -73.97869),  # 47th Street
        ],
        "landmarks": [
            Landmark("그랜드 아미 플라자", 40.7644, -73.9737),
            Landmark("세인트 패트릭 대성당", 40.7585, -73.9760),
            Landmark("록펠러 센터", 40.7587, -73.9787),
        ],
    },
    "tokyo": {
        "city": "도쿄",
        "name": "긴자 주오도리",
        "vertices": [
            # Centred in the gap between the building fronts.
            (35.67380, 139.76788),  # Ginza 1-chome
            (35.67150, 139.76528),  # Ginza 4-chome crossing
            (35.66900, 139.76268),
            (35.66660, 139.76008),  # Ginza 8-chome
        ],
        "landmarks": [
            Landmark("긴자 잇초메", 35.6740, 139.7676),
            Landmark("긴자 욘초메 교차로", 35.6717, 139.7650),
            Landmark("긴자 핫초메", 35.6668, 139.7598),
        ],
    },
}
LOOK_STEP = 2.0  # degrees between samples of a stop's all-around skyline (turning to listen)
STOPS_PER_KM = 8  # at most; the floor usually leaves fewer


def route_lines(route: dict) -> list[dict]:
    """The walk's lines: the main street first, then branches that each start on an earlier one."""
    return [{"name": route.get("line_name", route["name"]), "vertices": route["vertices"]},
            *route.get("branches", [])]


def route_panoramas(
    provider: DemReferenceProvider, points: np.ndarray, eye: float, cache: Path
) -> tuple[np.ndarray, np.ndarray]:
    """360° skylines with buildings, and whether each point fell inside a footprint."""
    latlon = np.round(points, 6)
    if cache.exists():
        saved = np.load(cache)
        if same_points(saved["latlon"], latlon) and float(saved["eye"]) == eye:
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


LAND_FROM_M = 500.0  # the DEM is a surface model: nearer than this it is mostly smeared buildings


def land_panoramas(
    provider: DemReferenceProvider, points: np.ndarray, eye: float, cache: Path
) -> np.ndarray:
    """360° terrain-only skylines from LAND_FROM_M out, so the street view can tell a building
    (rising above the land) from the hills behind it and draw each its own way."""
    latlon = np.round(points, 6)
    if cache.exists():
        saved = np.load(cache)
        if same_points(saved["latlon"], latlon) and float(saved["eye"]) == eye:
            print(f"land from {cache}")
            return np.asarray(saved["angles"])
    bearings = np.arange(0, 360, PANORAMA_STEP)
    out = np.full((len(points), bearings.size), np.nan)
    t0 = time.time()
    for i, (lat, lon) in enumerate(points):
        meta = CaptureMeta(lat=float(lat), lon=float(lon), eye_height_m=eye)
        limit = meta.distance_limit(provider.max_distance_m)
        bands = provider.horizon_bands(meta, bearings, [LAND_FROM_M, limit])
        if bands is not None and len(bands):
            finite = np.where(np.isfinite(bands), bands, -np.inf).max(axis=0)
            out[i] = np.where(np.isfinite(finite), finite, np.nan)
    print(f"  {len(points)} land skylines, {time.time() - t0:.0f}s")
    cache.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(cache, latlon=latlon, eye=eye, angles=out)
    return out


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
    ap.add_argument("--floor", type=float, default=0.9)  # as build_showcase: a thousand songs
    ap.add_argument("--stops", type=int, default=None,
                    help=f"most stops (default {STOPS_PER_KM} per km, at least 8)")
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

    lines = route_lines(route)
    vertex_lists = [line["vertices"] for line in lines]
    sampled = [route_points(v, args.step_m) for v in vertex_lists]
    points = np.concatenate([p for p, _ in sampled])
    at_m = np.concatenate([a for _, a in sampled])
    line_of = np.concatenate([np.full(len(a), li) for li, (_, a) in enumerate(sampled)])
    lengths = [float(a[-1]) for _, a in sampled]
    junctions = []
    for li, v in enumerate(vertex_lists[1:], start=1):
        parent, along, off = project_onto(vertex_lists[:li], v[0])
        if off > 10:
            raise SystemExit(f"branch {lines[li]['name']} starts {off:.0f} m off the earlier lines")
        junctions.append({"line": parent, "at": round(along, 1)})
    stops = args.stops or max(8, round(STOPS_PER_KM * sum(lengths) / 1000))
    pano, inside = route_panoramas(provider, points, args.eye_height,
                                   args.cache_dir / f"walk-{args.route}-panoramas.npz")
    walls = [(int(line_of[i]), round(float(at_m[i]))) for i in np.flatnonzero(inside)]
    print(f"{len(points)} points over {sum(lengths):.0f} m in {len(lines)} line(s), "
          f"inside a building at {walls} (line, m)")
    bearings = np.arange(0, 360, PANORAMA_STEP)

    def scan(rows: np.ndarray, skip: np.ndarray | None = None) -> tuple[np.ndarray, np.ndarray,
                                                                         np.ndarray]:
        """Score every row over headings and phrases, one row at a time (a long street's whole
        table does not fit in memory). Returns each row's best per phrase (-1 where nothing is
        matchable), and the (point, heading, phrase) entries at or above the floor with scores."""
        best = np.full((len(rows), len(owners)), -1.0, dtype=np.float32)
        found, values = [np.zeros((0, 3), dtype=int)], [np.zeros(0)]
        t0 = time.time()
        for i, row in enumerate(rows):
            if (skip is not None and skip[i]) or np.isnan(row).all():
                continue
            _, table = heading_scores(
                row, bearings, scorer, len(owners), args.fov, args.heading_step,
                settings.contour_samples, settings.min_query_span, settings.min_query_turns,
            )
            table = np.nan_to_num(table, nan=-1.0)
            best[i] = table.max(axis=0)
            hj = np.argwhere(table >= args.floor)
            found.append(np.column_stack([np.full(len(hj), i), hj]))
            values.append(table[hj[:, 0], hj[:, 1]])
        print(f"  {len(rows)} rows scored, {time.time() - t0:.0f}s")
        return best, np.concatenate(found), np.concatenate(values)

    city, found, values = scan(pano, inside)
    headings = np.arange(0, 360, args.heading_step)
    search = {(int(p), int(h), int(j)): float(v) for (p, h, j), v in zip(found, values,
                                                                         strict=True)}
    print(f"{len(found)} (point, heading, phrase) entries at or above {args.floor}")

    mountain = None
    showcase_cache = args.cache_dir / "showcase-panoramas.npz"
    if showcase_cache.exists():
        from build_showcase import LANDMARKS

        views = sum(1 for lm in LANDMARKS if lm.view)
        mountain = scan(np.load(showcase_cache)["angles"][:views])[0]
    report_repeats(songs, owners, city, mountain, args.floor)
    best_here = city.max(axis=1)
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

    land = land_panoramas(provider, points, args.eye_height,
                          args.cache_dir / f"walk-{args.route}-land.npz")
    spots = []
    used: set[str] = set()
    look_idx = np.round(np.arange(0, 360, LOOK_STEP) / PANORAMA_STEP).astype(int)
    branched = len(lines) > 1
    picks = pick_from(found, values, at_m, stops, args.min_gap_m, shown_ok,
                      xy_m=plane_m(points) if branched else None)
    for p, h, j in sorted(picks, key=lambda s: (line_of[s[0]], at_m[s[0]])):
        k, jj = owners[j]
        song = songs[k]
        sid = spot_id(args.route, song.id, jj)
        place = dict(place_at(p, h) or {}, id=sid, score=round(final[(p, h, j)], 3))
        spot = {"id": sid, "at": round(float(at_m[p]), 1), "song": song.id,
                "bar": bar(song, jj, place), "look": rounded(pano[p][look_idx], 1),
                "land": rounded(land[p][look_idx], 1)}
        if branched:
            spot["line"] = int(line_of[p])
        spots.append(spot)
        used.add(song.id)
        print(f"{lines[line_of[p]]['name']} {at_m[p]:5.0f} m {place['label']} "
              f"{headings[h]:.0f}°: {song.ko} phrase {jj + 1} "
              f"{place['score']:.3f} (search {search[(p, h, j)]:.3f}, "
              f"repeats {repeat_share(timed_phrase(song, jj).pitches):.0%})")

    # Where the player may roam: the street's width, each point with its own skyline so turning
    # anywhere shows (and plays) what is in front. A point inside a footprint is a wall: null.
    side_offsets = [o for o in args.corridor if o != 0]
    side = np.concatenate([corridor_points(v, args.step_m, side_offsets)[0] for v in vertex_lists])
    side_pano, side_inside = route_panoramas(
        provider, side, args.eye_height, args.cache_dir / f"walk-{args.route}-sides.npz")
    side_land = land_panoramas(provider, side, args.eye_height,
                               args.cache_dir / f"walk-{args.route}-sides-land.npz")
    grid = np.concatenate([points, side])
    grid_pano = np.concatenate([pano, side_pano])
    grid_land = np.concatenate([land, side_land])
    blocked = np.concatenate([inside, side_inside]) | np.isnan(grid_pano).all(axis=1)
    # [lat, lon, skyline, land-only skyline]; a wall has neither.
    views = [
        [round(float(lat), 6), round(float(lon), 6),
         None if blocked[i] else rounded(grid_pano[i][look_idx], 1),
         None if blocked[i] else rounded(grid_land[i][look_idx], 1)]
        for i, (lat, lon) in enumerate(grid)
    ]
    print(f"{len(views)} views across the street, {int(blocked.sum())} walls")

    args.out.mkdir(parents=True, exist_ok=True)
    walk = {
        "version": 1, "id": args.route, "city": route["city"], "name": route["name"],
        "bpm": args.bpm, "fov": args.fov,
        "eye_height": args.eye_height, "floor": args.floor, "look_step": LOOK_STEP,
        "length_m": round(sum(lengths), 1),
        "route": [[round(a, 6), round(b, 6)] for a, b in route["vertices"]],
        "spots": spots,
        "views": views,
        "landmarks": [{"name": lm.name, "lat": lm.lat, "lon": lm.lon} for lm in route["landmarks"]],
        "songs": [{"id": s.id, "ko": s.ko, "title": s.title, "composer": s.composer}
                  for s in songs if s.id in used],
    }
    if branched:
        # Every line by name; `route` above stays the first, for readers that know one line.
        walk["lines"] = [
            {"name": line["name"],
             "route": [[round(a, 6), round(b, 6)] for a, b in line["vertices"]],
             **({"from": junctions[li - 1]} if li else {})}
            for li, line in enumerate(lines)
        ]
    path = args.out / f"{args.route}.json"
    path.write_text(json.dumps(walk, ensure_ascii=False), encoding="utf-8")
    print(f"wrote {path}: {len(spots)} stops, {len(used)} songs")
    write_index(args.out, {"id": args.route, "city": route["city"], "name": route["name"],
                           "length_m": walk["length_m"], "stops": len(spots)})


def write_index(out: Path, entry: dict) -> None:
    """The walks the page offers: this route updated in place, the others kept, in ROUTES order."""
    path = out / "index.json"
    walks = json.loads(path.read_text(encoding="utf-8"))["walks"] if path.exists() else []
    walks = [w for w in walks if w["id"] != entry["id"] and w["id"] in ROUTES] + [entry]
    order = list(ROUTES)
    walks.sort(key=lambda w: order.index(w["id"]))
    path.write_text(json.dumps({"version": 1, "walks": walks}, ensure_ascii=False),
                    encoding="utf-8")


if __name__ == "__main__":
    main()
