from pathlib import Path

import numpy as np
import pytest

from app.music.calibration import (
    CALIBRATION_FILE,
    TURN_EDGES,
    Calibration,
    calibrate,
    random_skyline,
    turn_bucket,
)
from app.music.query import eligible_query, match_query
from app.music.shape_index import ShapeIndex
from app.music.source import LoadedSource
from tests.test_shape_index import _write_index

TARGET = [60, 62, 64, 67, 69, 67, 64, 62, 60, 59, 57, 59, 60, 64, 67, 72,
          71, 69, 67, 64, 62, 64, 60, 57, 55, 57, 60, 62, 64, 62, 60, 59]


def linear(lo: float, hi: float) -> tuple[float, ...]:
    return tuple(np.linspace(lo, hi, 101).tolist())


def test_turn_buckets() -> None:
    assert [turn_bucket(t) for t in (2, 3, 4, 5, 7, 8, 30)] == [0, 1, 1, 2, 2, 3, 3]


def test_similarity_is_share_of_random_skylines_that_match_worse() -> None:
    cal = Calibration(
        quantiles=(linear(0.1, 0.2), linear(0.2, 0.4), linear(0.3, 0.6), linear(0.4, 0.8)),
        samples=(100,) * 4,
        index_windows=10,
    )
    assert cal.similarity(0.05, 2) == 1.0  # closer than every random skyline
    assert cal.similarity(0.15, 2) == pytest.approx(0.5)  # a typical random skyline
    assert cal.similarity(0.25, 2) == 0.0
    # The same distance is a better match for a busier skyline, which is harder to match.
    assert cal.similarity(0.3, 3) == pytest.approx(0.5)
    assert cal.similarity(0.3, 9) == 1.0


def test_calibration_round_trip_and_staleness(tmp_path: Path) -> None:
    assert Calibration.load(tmp_path, 10) is None
    cal = Calibration(quantiles=(linear(0.1, 0.2),) * 4, samples=(30,) * 4, index_windows=10)
    (tmp_path / CALIBRATION_FILE).write_text(cal.to_json(), encoding="utf-8")
    loaded = Calibration.load(tmp_path, 10)
    assert loaded is not None and loaded.similarity(0.15, 2) == pytest.approx(0.5)
    assert Calibration.load(tmp_path, 11) is None  # made for another index


def test_calibrate_fills_every_bend_bucket() -> None:
    def eligible(curve: np.ndarray) -> tuple[np.ndarray, int] | None:
        return eligible_query(curve, 1.0, 0.4, 2, [])

    cal = calibrate(lambda q: float(np.abs(np.diff(q)).mean()), eligible, 5, per_bucket=30)
    assert cal.samples == (30,) * len(TURN_EDGES)
    assert all(np.all(np.diff(q) >= 0) for q in cal.quantiles)


def test_random_skylines_are_mostly_usable_queries() -> None:
    rng = np.random.default_rng(3)
    usable = [eligible_query(random_skyline(rng), 1.0, 0.4, 2, []) for _ in range(200)]
    assert sum(u is not None for u in usable) > 120


def test_index_uses_calibration_and_warns_without_it(tmp_path: Path) -> None:
    _write_index(tmp_path, {"target": TARGET})
    query = np.interp(np.linspace(0, 23, 128), np.arange(24), np.asarray(TARGET[:24], float))
    valid = eligible_query(query, 1.0, 0.4, 2, [])
    assert valid is not None

    index = ShapeIndex.load(tmp_path)
    assert not index.calibrated
    warnings: list[str] = []
    match_query(valid[0], LoadedSource(index), 1, warnings)
    assert any(w.startswith("score_uncalibrated") for w in warnings)

    windows = len(np.load(tmp_path / "windows.npy"))
    cal = Calibration(quantiles=(linear(0.1, 0.3),) * 4, samples=(50,) * 4, index_windows=windows)
    (tmp_path / CALIBRATION_FILE).write_text(cal.to_json(), encoding="utf-8")
    index = ShapeIndex.load(tmp_path)
    assert index.calibrated
    warnings = []
    best = match_query(valid[0], LoadedSource(index), 1, warnings)[0]
    assert warnings == []
    assert best.similarity == 1.0  # its own melody beats every random skyline
