"""Click visible skyline points from left to right and save 128 normalized bin heights."""

import argparse
import json
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np

from app.config import Settings
from app.pipeline.preprocess import load_image


def sample_clicks(points: list[tuple[float, float]]) -> list[float | None]:
    x, heights = np.array(points).T
    if len(x) < 2 or not np.all(np.diff(x) > 0):
        raise ValueError("Click at least two points, strictly from left to right.")
    centers = (np.arange(128) + 0.5) / 128
    values = np.interp(centers, x, heights, left=np.nan, right=np.nan)
    return [round(float(v), 5) if np.isfinite(v) else None for v in values]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("photo", type=Path)
    args = parser.parse_args()
    rgb = load_image(args.photo.read_bytes(), Settings().max_image_side, None).rgb
    _, ax = plt.subplots()
    ax.imshow(rgb, extent=(0, 1, 0, 1), aspect=rgb.shape[0] / rgb.shape[1])
    ax.set_title("Click ridge left to right | right click: undo | Enter: save")
    points = plt.ginput(n=-1, timeout=0)
    plt.close()
    if points:
        labels = sample_clicks(points)
        args.photo.with_suffix(".json").write_text(json.dumps(labels) + "\n", encoding="utf8")


if __name__ == "__main__":
    main()
