"""Measure how well random skylines match the shape index and store it as calibration.json.

The match percentage shown to users is the share of random skylines (same bend count) whose
best match is worse. Re-run after every index rebuild; build_shape_index.py does it itself.

    uv run python scripts/calibrate_shape_index.py              # default index
    uv run python scripts/calibrate_shape_index.py --per-bucket 300
"""

import argparse
import time
from pathlib import Path

import numpy as np

from app.config import Settings
from app.music.calibration import CALIBRATION_FILE, calibrate, random_skyline
from app.music.query import eligible_query
from app.music.shape_index import ShapeIndex


def run(directory: Path, per_bucket: int, seed: int = 0) -> None:
    settings = Settings()
    index = ShapeIndex.load(directory)
    index.calibration = None

    def eligible(curve: np.ndarray) -> tuple[np.ndarray, int] | None:
        return eligible_query(curve, 1.0, settings.min_query_span, settings.min_query_turns, [])

    def best(query: np.ndarray) -> float | None:
        ranked = index.rank(query, 1)
        return ranked[0][1] if ranked else None

    t0 = time.time()
    calibration = calibrate(best, eligible, len(index.windows), per_bucket=per_bucket, seed=seed)
    (directory / CALIBRATION_FILE).write_text(calibration.to_json(), encoding="utf-8")
    print(f"calibrated {sum(calibration.samples)} random skylines in {time.time() - t0:.0f}s")
    print("median best distance per bend bucket:", [round(q[50], 4) for q in calibration.quantiles])

    # Sanity check with fresh draws: random skylines should spread around 50 %,
    # melodies from the index drawn as skylines should come out near 100 %.
    index.calibration = calibration
    rng = np.random.default_rng(seed + 1)
    chance: list[float] = []
    while len(chance) < 40:
        valid = eligible(random_skyline(rng))
        if valid:
            chance.append(index.match(valid[0], 1)[0].similarity)
    own: list[float] = []
    for row in rng.choice(len(index.windows), 40, replace=False):
        p = index.window_pitches(int(row))
        valid = eligible(np.interp(np.linspace(0, p.size - 1, 128), np.arange(p.size), p))
        if valid:
            own.append(index.match(valid[0], 1)[0].similarity)
    print(f"check: random skylines median {np.median(chance):.0%} "
          f"(25–75 %: {np.percentile(chance, 25):.0%}–{np.percentile(chance, 75):.0%}); "
          f"melodies drawn as skylines median {np.median(own):.0%} (min {min(own):.0%})")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--index", type=Path, default=Settings().shape_index_dir)
    parser.add_argument("--per-bucket", type=int, default=150)
    parser.add_argument("--seed", type=int, default=0)
    args = parser.parse_args()
    run(args.index, args.per_bucket, args.seed)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
