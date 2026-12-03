"""Measure skyline error and coverage against manually labeled photographs."""

import argparse
import json
from pathlib import Path

import numpy as np

from app.config import SERVICE_ROOT, Settings
from app.pipeline.preprocess import load_image
from app.pipeline.segmentation import get_segmenter
from app.pipeline.skyline import extract_skyline

PHOTOS = SERVICE_ROOT / "tests" / "fixtures" / "photos"
EXTENSIONS = {".jpg", ".jpeg", ".png", ".heic", ".heif"}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photos", type=Path, default=PHOTOS)
    parser.add_argument(
        "--segmenters",
        nargs="+",
        choices=["heuristic", "semantic"],
        default=["heuristic", "semantic"],
    )
    args = parser.parse_args()
    settings = Settings()
    photos = sorted(p for p in args.photos.iterdir() if p.suffix.lower() in EXTENSIONS)
    if not photos:
        parser.error("no fixture photos")
    print("| Segmenter | Photos | Valid / labeled bins | MAE (height fraction) | Coverage |")
    print("|---|---:|---:|---:|---:|")
    for name in args.segmenters:
        segmenter = get_segmenter(name, settings.segmentation_model, settings.device)
        error = 0.0
        valid_bins = labeled_bins = 0
        for path in photos:
            truth = np.asarray(json.loads(path.with_suffix(".json").read_text()), dtype=float)
            if truth.shape != (128,) or np.any((truth < 0) | (truth > 1)):
                parser.error(f"expected 128 normalized heights or null in {path.stem}.json")
            frame = load_image(path.read_bytes(), settings.max_image_side, None)
            seg = segmenter.segment(frame.rgb)
            if seg.model_unavailable:
                parser.exit(
                    1, f"{name}: model_unavailable; install ml extra and check the model.\n"
                )
            profile = extract_skyline(seg, 128, settings.skyline_min_width_px)
            valid = np.isfinite(truth) & np.isfinite(profile)
            error += np.abs(truth[valid] - profile[valid]).sum()
            valid_bins += int(valid.sum())
            labeled_bins += int(np.isfinite(truth).sum())
        mae = f"{error / valid_bins:.5f}" if valid_bins else "n/a"
        coverage = f"{valid_bins / labeled_bins:.1%}" if labeled_bins else "n/a"
        print(f"| {name} | {len(photos)} | {valid_bins} / {labeled_bins} | {mae} | {coverage} |")


if __name__ == "__main__":
    main()
