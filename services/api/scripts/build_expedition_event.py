"""Turn a plan (scripts/plan_expedition.py) into an event file the web prototype plays.

    uv run python scripts/build_expedition_event.py data/expeditions/ode-to-joy.json \
        --floor 0.85 --out ../../apps/web/public/expeditions/ode-to-joy.json

Per required bar: its notes (pitch, onset, length in quarters) and icon places, each with the view's
ridge (elevation angles over the field of view) and terrain layers by distance for the ink-wash
drawing. Bars without a place over the floor become bridge bars (played, not collected).
Places are map samples picked by the planner, not anyone's position.
"""

import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from plan_expedition import load_song  # noqa: E402

from app.config import get_settings  # noqa: E402
from app.expedition import choose_places, compact_rests, played_spans  # noqa: E402
from app.pipeline.reference.dem import get_dem_provider  # noqa: E402
from app.pipeline.reference.horizon import column_azimuths  # noqa: E402
from app.schemas import CaptureMeta  # noqa: E402

LAYER_EDGES_M = [0, 1_500, 5_000, 15_000, 50_000]
SAMPLES = 128


def rounded(values: np.ndarray, digits: int = 2) -> list[float | None]:
    return [None if not math.isfinite(v) else round(float(v), digits) for v in values]


def main() -> None:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("plan", type=Path)
    ap.add_argument("--melody", help="the local melody file the plan used, if any")
    ap.add_argument("--floor", type=float, default=0.85)
    ap.add_argument("--per-bar", type=int, default=2)
    ap.add_argument("--min-gap-km", type=float, default=1.5)
    # Slow enough for a music box to ring: the expedition plays softly, not at the song's own tempo.
    ap.add_argument("--bpm", type=float, default=80)
    ap.add_argument("--id", help="event id (default: file stem)")
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()

    plan = json.loads(args.plan.read_text(encoding="utf-8"))
    song_args = plan.get("song") or {}
    melody = args.melody or song_args.get("melody")
    song = load_song(song_args.get("title") or plan["title"], melody)
    if [[p.start, p.length] for p in song.phrases] != plan["phrases"]:
        raise SystemExit("the song's phrases differ from the plan; re-run plan_expedition.py")
    scores = np.array([[np.nan if v is None else v for v in row] for row in plan["scores"]])
    headings = np.array([[np.nan if v is None else v for v in row] for row in plan["headings"]])
    latlon = np.array(plan["places"])
    fov = float(plan["settings"]["fov"])
    eye = float(plan["settings"]["eye_height"])
    chosen = choose_places(scores, latlon, args.floor, args.per_bar, args.min_gap_km)

    provider = get_dem_provider(get_settings())
    bars = []
    spans = played_spans(song.phrases, len(song.pitches))
    for j, phrase in enumerate(song.phrases):
        s, e = phrase.start, phrase.start + phrase.length
        end = spans[j][1]
        # One clock for the phrase and the notes after it, so the ending plays them on.
        onsets = compact_rests(song.onsets[s:end], song.durations[s:end])
        played = [
            [int(song.pitches[s + k]), round(float(onsets[k]), 3),
             round(float(song.durations[s + k]), 3)]
            for k in range(end - s)
        ]
        notes, tail = played[: e - s], played[e - s :]
        places = []
        for i in chosen[j]:
            lat, lon = (float(v) for v in latlon[i])
            heading = float(headings[i, j])
            az = column_azimuths(heading, fov, SAMPLES)
            meta = CaptureMeta(lat=lat, lon=lon, eye_height_m=eye)
            ridge = provider.horizon_profile(meta, az, eye).angles
            layers = provider.horizon_bands(meta, az, LAYER_EDGES_M)
            if ridge is None or layers is None:
                continue
            places.append({
                "id": f"{j + 1}-{len(places) + 1}", "lat": round(lat, 5), "lon": round(lon, 5),
                "heading": heading, "score": round(float(scores[i, j]), 3),
                "ridge": rounded(ridge), "layers": [rounded(row) for row in layers],
            })
        bars.append({"index": j, "start": s, "length": phrase.length, "notes": notes,
                     **({"tail": tail} if tail else {}),
                     "required": bool(places), "places": places})
        status = f"{len(places)} places" if places else "bridge"
        print(f"bar {j + 1}: {status} {[p['score'] for p in places]}")

    event = {
        "version": 1, "id": args.id or args.out.stem, "title": song.title, "artist": song.artist,
        "license": song.license, "bpm": args.bpm, "fov": fov, "eye_height": eye,
        "floor": args.floor, "score": plan["settings"].get("score", "shape_correlation"),
        "layer_edges_m": LAYER_EDGES_M, "bars": bars,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(event, ensure_ascii=False), encoding="utf-8")
    required = sum(b["required"] for b in bars)
    print(f"wrote {args.out}: {required}/{len(bars)} required bars, "
          f"{sum(len(b['places']) for b in bars)} icons")


if __name__ == "__main__":
    main()
