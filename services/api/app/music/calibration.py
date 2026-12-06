"""Turn raw shape distances into a match percentage people can read.

With over a million melody windows, almost any smooth skyline finds a window whose shape is
close: the raw score exp(-d / TAU) sits around 80 % even for random curves. So the shown
percentage compares a match with chance instead: it is the share of random skylines, with the
same number of bends, whose best match is worse. 50 % is what a random skyline gets; an actual
melody drawn as a skyline gets close to 100 %.

The reference distribution is measured once per index (`scripts/calibrate_shape_index.py`)
and stored next to it as `calibration.json`.
"""

import json
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import numpy as np

CALIBRATION_FILE = "calibration.json"
CALIBRATION_VERSION = 1
# Bend-count buckets: simple skylines find close matches far more easily than busy ones.
TURN_EDGES = (2, 3, 5, 8)  # buckets [2], [3, 4], [5, 7], [8, ∞)
PERCENTILES = np.linspace(0, 100, 101)


def turn_bucket(turns: int) -> int:
    return max(0, int(np.searchsorted(TURN_EDGES, turns, side="right")) - 1)


@dataclass(frozen=True)
class Calibration:
    """Per bucket, best-match distances of random skylines at percentiles 0..100."""

    quantiles: tuple[tuple[float, ...], ...]
    samples: tuple[int, ...]
    index_windows: int

    def similarity(self, distance: float, turns: int) -> float:
        q = self.quantiles[min(turn_bucket(turns), len(self.quantiles) - 1)]
        worse_share = 1 - np.interp(distance, q, PERCENTILES) / 100
        return float(np.clip(worse_share, 0.0, 1.0))

    def to_json(self) -> str:
        return json.dumps(
            {
                "version": CALIBRATION_VERSION,
                "turn_edges": TURN_EDGES,
                "index_windows": self.index_windows,
                "samples": self.samples,
                "quantiles": [[round(v, 6) for v in q] for q in self.quantiles],
            },
            indent=1,
        )

    @classmethod
    def load(cls, directory: Path, index_windows: int) -> "Calibration | None":
        """None when missing or made for another index (it would mislead, not just be off)."""
        path = directory / CALIBRATION_FILE
        if not path.exists():
            return None
        data = json.loads(path.read_text(encoding="utf-8"))
        if (
            data.get("version") != CALIBRATION_VERSION
            or tuple(data.get("turn_edges", ())) != TURN_EDGES
            or data.get("index_windows") != index_windows
        ):
            return None
        return cls(
            quantiles=tuple(tuple(float(v) for v in q) for q in data["quantiles"]),
            samples=tuple(int(n) for n in data["samples"]),
            index_windows=index_windows,
        )


def random_skyline(rng: np.random.Generator, n: int = 128) -> np.ndarray:
    """A plausible random skyline: ridges, rolling hills, noisy walks or city blocks."""
    x = np.linspace(0, 1, n)
    kind = rng.integers(4)
    if kind == 0:  # ridge line through random vertices
        k = rng.integers(3, 11)
        xs = np.r_[0, np.sort(rng.uniform(0, 1, k - 2)), 1]
        return np.interp(x, xs, rng.uniform(0, 1, k))
    if kind == 1:  # rolling hills
        c = np.zeros(n)
        for _ in range(rng.integers(2, 7)):
            width = rng.uniform(0.02, 0.15)
            c += rng.uniform(0.2, 1) * np.exp(-((x - rng.uniform()) ** 2) / (2 * width**2))
        return c + rng.normal(0, 0.01, n)
    if kind == 2:  # smoothed random walk
        walk = np.cumsum(rng.normal(size=n))
        width = int(rng.integers(3, 16))
        kernel = np.ones(width) / width
        return np.convolve(np.pad(walk, width, mode="edge"), kernel, mode="same")[width:-width]
    # city blocks: flat roofs of random widths and heights
    edges = np.r_[0, np.sort(rng.integers(1, n, rng.integers(4, 16))), n]
    heights = rng.uniform(0, 1, len(edges) - 1)
    return np.repeat(heights, np.diff(edges)).astype(float)


def calibrate(
    best_distance: Callable[[np.ndarray], float | None],
    eligible: Callable[[np.ndarray], tuple[np.ndarray, int] | None],
    index_windows: int,
    per_bucket: int = 150,
    seed: int = 0,
    max_draws: int = 20_000,
) -> Calibration:
    """Draw random skylines until every bend bucket holds `per_bucket` best-match distances."""
    rng = np.random.default_rng(seed)
    buckets: list[list[float]] = [[] for _ in TURN_EDGES]
    for _ in range(max_draws):
        if all(len(b) >= per_bucket for b in buckets):
            break
        valid = eligible(random_skyline(rng))
        if valid is None:
            continue
        query, turns = valid
        bucket = buckets[turn_bucket(turns)]
        if len(bucket) >= per_bucket:
            continue
        distance = best_distance(query)
        if distance is not None:
            bucket.append(distance)
    if any(len(b) < 20 for b in buckets):
        raise RuntimeError(f"too few random skylines per bucket: {[len(b) for b in buckets]}")
    return Calibration(
        quantiles=tuple(tuple(np.percentile(b, PERCENTILES).tolist()) for b in buckets),
        samples=tuple(len(b) for b in buckets),
        index_windows=index_windows,
    )
