"""Turn a sky mask into a 1-D skyline profile with occluded columns marked NaN."""

import numpy as np

from app.pipeline.mask_cleanup import clean_sky
from app.pipeline.segmentation import SegmentationResult

# A bin is valid only if at least this fraction of its columns are valid.
MIN_VALID_FRACTION = 0.5


def extract_skyline(seg: SegmentationResult, n_samples: int, min_width_px: int = 3) -> np.ndarray:
    """Return heights in [0, 1] (0 = bottom of frame) per bin, NaN where unreliable."""
    sky = clean_sky(seg.sky_mask, min_width_px)
    h, w = sky.shape

    # Skyline row = first non-sky pixel from the top (sky connected to the top edge).
    non_sky = ~sky
    has_ground = non_sky.any(axis=0)
    row = np.where(has_ground, non_sky.argmax(axis=0), h).astype(np.float64)

    heights = 1.0 - row / h
    heights[~has_ground] = np.nan
    # Column whose top is not sky at all → no skyline visible (e.g. a tree fills the frame).
    heights[row <= 0] = np.nan

    return _bin_columns(heights, n_samples)


def _bin_columns(heights: np.ndarray, n_samples: int) -> np.ndarray:
    w = heights.shape[0]
    edges = np.linspace(0, w, n_samples + 1).astype(int)
    out = np.full(n_samples, np.nan)
    for i in range(n_samples):
        chunk = heights[edges[i] : max(edges[i + 1], edges[i] + 1)]
        valid = chunk[~np.isnan(chunk)]
        if valid.size and valid.size / chunk.size >= MIN_VALID_FRACTION:
            out[i] = float(np.median(valid))
    return out


def exclude_bins(profile: np.ndarray, ranges: list[tuple[float, float]]) -> np.ndarray:
    """Blank bins at least half covered by the validated, disjoint ranges."""
    result = profile.copy()
    left = np.arange(profile.size)
    overlap = np.zeros(profile.size)
    for start, end in ranges:
        # Measure in bin widths so the threshold is exactly half a bin.
        overlap += np.maximum(0, np.minimum(left + 1, end * profile.size)
                              - np.maximum(left, start * profile.size))
    result[overlap >= 0.5] = np.nan
    return result


def rasterize_polyline(points: list[tuple[float, float]], n_samples: int) -> np.ndarray:
    """Heights at the bin centres inside the polyline's x-span; NaN elsewhere.

    `points` must be sorted by strictly increasing x (CaptureMeta validates this).
    """
    out = np.full(n_samples, np.nan)
    if len(points) < 2:
        return out
    xs, hs = np.asarray(points, dtype=np.float64).T
    centres = (np.arange(n_samples) + 0.5) / n_samples
    inside = (centres >= xs[0]) & (centres <= xs[-1])
    out[inside] = np.interp(centres[inside], xs, hs)
    return out


def overlay_manual(auto: np.ndarray, manual: np.ndarray) -> np.ndarray:
    """Drawn bins win over auto-detected (and user-excluded) bins."""
    combined = auto.copy()
    drawn = ~np.isnan(manual)
    combined[drawn] = manual[drawn]
    return combined


def coverage(profile: np.ndarray) -> float:
    return float(np.mean(~np.isnan(profile))) if profile.size else 0.0


def to_optional_list(profile: np.ndarray) -> list[float | None]:
    return [None if np.isnan(v) else round(float(v), 5) for v in profile]
