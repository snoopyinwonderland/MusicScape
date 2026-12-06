"""Plan a fan expedition: sweep a map box and find where each phrase of one song can be hidden.

    uv run python scripts/plan_expedition.py --title "Ode To Joy" --box 37.42 37.72 126.80 127.20
    uv run python scripts/plan_expedition.py --melody my-song.json --box ... --step-km 2

`--melody` is a local JSON file {"title": "...", "pitches": [MIDI, ...]} (one vocal line). Keep such
files and the output out of git (data/expeditions/ is ignored). Needs the DEM provider
(MUSICSCAPE_REFERENCE_PROVIDER=dem) and, for --title, the shape index.

Output: data/expeditions/<slug>.json with the grid, per place × phrase best score and heading, and a
printed report (places per phrase at each floor, ready phrases, highest floor for all phrases).
Grid points are map samples chosen by the box, not anyone's position.
"""

import argparse
import json
import math
import re
import sys
import time
from dataclasses import dataclass
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import get_settings  # noqa: E402
from app.expedition import (  # noqa: E402
    Phrase,
    highest_floor,
    pick_phrases,
    place_scores,
    readiness,
    shape_scorer,
)
from app.music.shape_index import MIN_WINDOW_NOTES, ShapeIndex, window_vectors  # noqa: E402
from app.pipeline.reference.dem import get_dem_provider  # noqa: E402
from app.schemas import CaptureMeta  # noqa: E402

PANORAMA_STEP = 0.5
FLOORS = (0.5, 0.6, 0.7, 0.8, 0.9)


@dataclass(frozen=True)
class Song:
    title: str
    artist: str
    license: str
    pitches: np.ndarray
    onsets: np.ndarray  # quarter notes
    durations: np.ndarray
    phrases: list[Phrase]


def load_song(title: str | None, melody: str | None) -> Song:
    """An indexed song by title substring, or a local melody file {title, pitches[, durations]}."""
    if melody:
        data = json.loads(Path(melody).read_text(encoding="utf-8"))
        pitches = np.asarray(data["pitches"], dtype=float)
        durations = np.asarray(data.get("durations") or [0.5] * pitches.size, dtype=float)
        windows, _ = window_vectors(pitches, (MIN_WINDOW_NOTES,), min_turns=2)
        return Song(
            str(data.get("title", Path(melody).stem)), str(data.get("artist", "")),
            str(data.get("license", "local")), pitches,
            np.r_[0, np.cumsum(durations)[:-1]], durations, pick_phrases(windows, pitches),
        )
    index = ShapeIndex.load(get_settings().shape_index_dir)
    wanted = (title or "").casefold()
    matches = [i for i, s in enumerate(index.streams) if wanted in str(s["title"]).casefold()]
    if not matches:
        raise SystemExit(f"no indexed song title contains {title!r}")
    lengths = np.diff(index.offsets)
    stream = min(matches, key=lambda i: abs(int(lengths[i]) - 200))  # a song-length version
    rows = index.windows[index.windows[:, 0] == stream][:, 1:]
    notes = index.stream_notes(stream)
    meta = index.streams[stream]
    return Song(
        str(meta["title"]), str(meta["artist"]), str(meta["license"]),
        notes.pitches.astype(float), notes.onsets.astype(float), notes.durations.astype(float),
        pick_phrases(rows, notes.pitches),
    )


def grid(
    lat0: float, lat1: float, lon0: float, lon1: float, step_km: float
) -> list[tuple[float, float]]:
    points = []
    for lat in np.arange(lat0, lat1 + 1e-9, step_km / 111.0):
        dlon = step_km / (111.0 * math.cos(math.radians(lat)))
        points += [(float(lat), float(lon)) for lon in np.arange(lon0, lon1 + 1e-9, dlon)]
    return points


def main() -> None:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    which = ap.add_mutually_exclusive_group(required=True)
    which.add_argument("--title", help="substring of an indexed song title")
    which.add_argument("--melody", help="local JSON {title, pitches[, durations]}")
    ap.add_argument(
        "--box", nargs=4, type=float, metavar=("LAT0", "LAT1", "LON0", "LON1"), required=True
    )
    ap.add_argument("--step-km", type=float, default=1.0)
    ap.add_argument("--heading-step", type=float, default=5.0)
    ap.add_argument("--fov", type=float, default=60.0)
    ap.add_argument("--eye-height", type=float, default=1.6)
    ap.add_argument("--min-places", type=int, default=2)
    ap.add_argument("--out", type=Path)
    args = ap.parse_args()

    settings = get_settings()
    provider = get_dem_provider(settings)
    song = load_song(args.title, args.melody)
    title, notes, phrases = song.title, song.pitches.size, song.phrases
    if not phrases:
        raise SystemExit("the song has no searchable phrase")
    print(f"{title}: {notes} notes → {len(phrases)} phrases of {phrases[0].length} notes")
    scorer = shape_scorer(phrases)
    points = grid(*args.box, args.step_km)
    bearings = np.arange(0, 360, PANORAMA_STEP)
    scores = np.full((len(points), len(phrases)), np.nan)
    headings = np.full_like(scores, np.nan)
    views, t0 = 0, time.time()
    for i, (lat, lon) in enumerate(points):
        profile = provider.horizon_profile(CaptureMeta(lat=lat, lon=lon), bearings, args.eye_height)
        if profile.angles is not None:
            scores[i], headings[i], n = place_scores(
                profile.angles, bearings, scorer, len(phrases), args.fov, args.heading_step,
                settings.contour_samples, settings.min_query_span, settings.min_query_turns,
            )
            views += n
        if (i + 1) % 100 == 0:
            elapsed = time.time() - t0
            print(f"  {i + 1}/{len(points)} places, {views} views, {elapsed:.0f}s", flush=True)

    print(f"{len(points)} places, {views} matchable views, {time.time() - t0:.0f}s")
    print("best per phrase:", np.round(np.nanmax(scores, axis=0), 2).tolist())
    for floor in FLOORS:
        r = readiness(scores, floor, args.min_places)
        print(f"floor {floor:.0%}: places per phrase {r.places_per_phrase}, "
              f"ready {sum(r.ready)}/{len(phrases)}, shared places {r.shared_places}")
    for k in (len(phrases), math.ceil(len(phrases) * 0.8)):
        f = highest_floor(scores, k, args.min_places)
        shown = None if f is None else round(f, 2)
        print(f"{k}/{len(phrases)} phrases with {args.min_places} places: floor ≤ {shown}")

    slug = re.sub(r"\W+", "-", title.casefold()).strip("-") or "song"
    out = args.out or Path(__file__).resolve().parents[1] / "data" / "expeditions" / f"{slug}.json"
    out.parent.mkdir(parents=True, exist_ok=True)

    def rows(a: np.ndarray) -> list[list[float | None]]:
        return [[None if math.isnan(v) else round(float(v), 4) for v in row] for row in a]

    out.write_text(json.dumps({
        "title": title, "notes": notes, "song": {"title": args.title, "melody": args.melody},
        "phrases": [[p.start, p.length] for p in phrases],
        "settings": {"box": args.box, "step_km": args.step_km, "heading_step": args.heading_step,
                     "fov": args.fov, "eye_height": args.eye_height, "score": "shape_correlation"},
        "places": [[round(la, 5), round(lo, 5)] for la, lo in points],
        "scores": rows(scores), "headings": rows(headings),
    }), encoding="utf-8")
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
