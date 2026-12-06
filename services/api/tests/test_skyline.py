import numpy as np

from app.pipeline.alignment import align
from app.pipeline.segmentation import HeuristicSegmenter
from app.pipeline.skyline import (
    bin_columns,
    column_heights,
    exclude_bins,
    extract_skyline,
    overlay_manual,
    rasterize_polyline,
    remove_thin_spikes,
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


def _with_pole_and_building(h: int = 200, w: int = 400) -> np.ndarray:
    """Synthetic ridge with a 6 px pole and a 60 px building rising above it."""
    img, ridge = _synthetic_mountain(h, w)
    img[20:, 100:106] = (60, 60, 60)  # pole: from row 20 down, well above the ridge
    img[60:, 250:310] = (90, 80, 70)  # building: wide, also above the ridge
    return img


def test_thin_spikes_are_removed_only_on_request_and_buildings_stay() -> None:
    seg = HeuristicSegmenter().segment(_with_pole_and_building())
    columns = column_heights(seg)
    assert columns[103] > 0.85  # the pole reaches near the top of the frame

    cleaned, count = remove_thin_spikes(columns, max_width_px=10, min_rise=0.02)
    assert count == 1
    assert np.isnan(cleaned[100:106]).all()
    assert not np.isnan(cleaned[250:310]).any()  # 60 px is wider than the window: kept
    np.testing.assert_array_equal(cleaned[110:240], columns[110:240])  # the ridge is untouched

    # Binned: the pole's bins become gaps that fusion can fill; nothing else changes.
    binned = bin_columns(cleaned, 40)
    assert np.isnan(binned[10])
    assert np.isfinite(np.delete(binned, 10)).all()


def test_spike_removal_leaves_smooth_or_gappy_profiles_alone() -> None:
    smooth = np.sin(np.linspace(0, 3, 300)) * 0.2 + 0.5
    same, count = remove_thin_spikes(smooth, 10, 0.02)
    assert count == 0
    np.testing.assert_array_equal(same, smooth)
    gappy = smooth.copy()
    gappy[100:140] = np.nan  # an existing gap's edges are not spikes
    _, count = remove_thin_spikes(gappy, 10, 0.02)
    assert count == 0
    assert remove_thin_spikes(np.full(5, np.nan), 10, 0.02)[1] == 0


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
