import numpy as np

from app.pipeline.alignment import align
from app.pipeline.segmentation import HeuristicSegmenter
from app.pipeline.skyline import (
    exclude_bins,
    extract_skyline,
    overlay_manual,
    rasterize_polyline,
)


def _synthetic_mountain(h: int = 200, w: int = 400) -> tuple[np.ndarray, np.ndarray]:
    x = np.arange(w)
    ridge = (h * (0.5 - 0.2 * np.sin(x / w * np.pi * 2))).astype(int)  # row index per column
    img = np.zeros((h, w, 3), dtype=np.uint8)
    rows = np.arange(h)[:, None]
    sky = rows < ridge[None, :]
    img[sky] = (150, 190, 240)
    img[~sky] = (40, 70, 40)
    return img, ridge


def test_heuristic_skyline_follows_ridge() -> None:
    img, ridge = _synthetic_mountain()
    seg = HeuristicSegmenter().segment(img)
    profile = extract_skyline(seg, 40)
    expected = 1 - ridge.reshape(40, -1).mean(axis=1) / img.shape[0]
    assert np.nanmax(np.abs(profile - expected)) < 0.03


def test_alignment_recovers_shift() -> None:
    n = 64
    ref = np.sin(np.linspace(0, 3 * np.pi, n)) * 5 + 3  # degrees
    photo = np.full(n, np.nan)
    photo[4:] = ref[:-4] * 0.02 + 0.5  # heading error of 4 bins
    result = align(photo, ref, max_shift_bins=8)
    assert result is not None
    assert result.shift_bins == 4
    assert result.fit > 0.99


def test_half_bin_and_disjoint_subintervals():
    original = np.ones(4)
    ranges = [(0, 1 / 8), (0.25, 0.374), (0.5, 0.5625), (0.625, 0.6875), (0.875, 1)]
    result = exclude_bins(original, ranges)
    np.testing.assert_array_equal(np.isnan(result), [True, False, True, True])
    assert original.all()


def test_rasterize_polyline_interpolates_within_span_only() -> None:
    profile = rasterize_polyline([(0.25, 0.2), (0.75, 0.6)], 8)
    # Bin centres: 0.0625, 0.1875, 0.3125, ... 0.9375
    assert np.isnan(profile[[0, 1, 6, 7]]).all()
    np.testing.assert_allclose(profile[2:6], [0.25, 0.35, 0.45, 0.55])


def test_rasterize_polyline_shorter_than_a_bin_is_empty() -> None:
    assert np.isnan(rasterize_polyline([(0.01, 0.5), (0.02, 0.5)], 8)).all()


def test_drawn_bins_override_auto_and_exclusions() -> None:
    auto = np.array([0.1, np.nan, 0.3, 0.4])
    manual = np.array([np.nan, 0.9, 0.8, np.nan])
    np.testing.assert_array_equal(overlay_manual(auto, manual), [0.1, 0.9, 0.8, 0.4])
