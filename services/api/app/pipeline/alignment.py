"""Align the photo skyline (normalized image height) to the reference horizon (degrees).

Compass heading on phones is often off by 5–20°, and pitch/FOV are uncertain, so instead of
projecting angles exactly we search a horizontal shift and fit `photo ≈ a·reference + b`.
"""

from dataclasses import dataclass

import numpy as np

MIN_OVERLAP_FRACTION = 0.3
MIN_OVERLAP_BINS = 8


@dataclass
class AlignmentResult:
    reference_in_photo_space: np.ndarray  # same length as photo; NaN where no reference
    fit: float  # 0..1
    shift_bins: int
    scale: float
    offset: float


def align(
    photo: np.ndarray, reference_deg: np.ndarray, max_shift_bins: int
) -> AlignmentResult | None:
    n = photo.size
    min_overlap = max(MIN_OVERLAP_BINS, int(MIN_OVERLAP_FRACTION * n))
    best: AlignmentResult | None = None
    best_score = -np.inf

    for s in range(-max_shift_bins, max_shift_bins + 1):
        ref = _shift(reference_deg, s)
        mask = ~np.isnan(photo) & ~np.isnan(ref)
        if mask.sum() < min_overlap:
            continue
        x, y = ref[mask], photo[mask]
        if np.std(x) < 1e-6 or np.std(y) < 1e-6:
            continue

        a, b = np.polyfit(x, y, 1)
        if a <= 0:  # higher terrain must appear higher in the photo
            continue
        r = float(np.corrcoef(x, y)[0, 1])
        # Prefer larger overlap at equal correlation.
        score = r * np.sqrt(mask.sum() / n)
        if score > best_score:
            best_score = score
            best = AlignmentResult(
                reference_in_photo_space=a * ref + b,
                fit=float(np.clip(r, 0.0, 1.0)),
                shift_bins=s,
                scale=float(a),
                offset=float(b),
            )
    # TODO(codex): penalize implausible scale (implied vertical FOV) and large shifts.
    return best


def fuse(photo: np.ndarray, reference: np.ndarray | None) -> np.ndarray:
    """Fill occluded photo columns from the aligned reference, then interpolate the rest."""
    fused = photo.copy()
    if reference is not None:
        gaps = np.isnan(fused) & ~np.isnan(reference)
        fused[gaps] = reference[gaps]
    # TODO(codex): where photo is far *above* reference, it may be a static object missing from
    # the reference (new tower, tree) — keep it; far *below* may be a segmentation error.
    return interpolate_nans(fused)


def interpolate_nans(profile: np.ndarray) -> np.ndarray:
    valid = ~np.isnan(profile)
    if valid.sum() == 0:
        return profile.copy()
    idx = np.arange(profile.size)
    return np.interp(idx, idx[valid], profile[valid])


def _shift(arr: np.ndarray, s: int) -> np.ndarray:
    out = np.full_like(arr, np.nan, dtype=np.float64)
    if s > 0:
        out[s:] = arr[:-s]
    elif s < 0:
        out[:s] = arr[-s:]
    else:
        out[:] = arr
    return out
