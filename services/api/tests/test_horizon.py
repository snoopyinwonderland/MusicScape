import numpy as np

from app.pipeline.reference.horizon import (
    column_azimuths,
    compute_horizon,
    compute_horizon_bands,
)


def test_flat_terrain_horizon_is_below_zero() -> None:
    def flat(lat: np.ndarray, lon: np.ndarray) -> np.ndarray:
        return np.zeros_like(lat)

    h = compute_horizon(flat, 37.5, 127.0, 1.6, np.array([0.0, 90.0, 180.0]), 5_000, 50)
    assert np.all(h < 0.1)


def test_hill_to_the_north_raises_north_azimuth() -> None:
    lat0, lon0 = 37.5, 127.0

    def hill(lat: np.ndarray, lon: np.ndarray) -> np.ndarray:
        # 500 m hill ~2 km north of the observer.
        north_m = (lat - lat0) * 111_000
        east_m = (lon - lon0) * 111_000 * np.cos(np.radians(lat0))
        return 500 * np.exp(-(((north_m - 2000) / 400) ** 2 + (east_m / 400) ** 2))

    h = compute_horizon(hill, lat0, lon0, 1.6, np.array([0.0, 180.0]), 5_000, 25)
    assert h[0] > 10  # atan(500/2000) ≈ 14°
    assert h[1] < 1


def test_distance_bands_split_a_near_hill_from_a_far_range() -> None:
    lat0, lon0 = 37.5, 127.0

    def two_ridges(lat: np.ndarray, lon: np.ndarray) -> np.ndarray:
        # A low hill 2 km north, a high range 12 km north (both only to the north).
        north_m = (lat - lat0) * 111_000
        east_m = (lon - lon0) * 111_000 * np.cos(np.radians(lat0))
        across = np.exp(-((east_m / 3000) ** 2))
        hill = 120 * np.exp(-(((north_m - 2_000) / 300) ** 2))
        ridge = 1_500 * np.exp(-(((north_m - 12_000) / 1_500) ** 2))
        return (hill + ridge) * across

    az = np.array([0.0, 180.0])
    bands = compute_horizon_bands(two_ridges, lat0, lon0, 1.6, az, [0, 5_000, 20_000], 25)
    whole = compute_horizon(two_ridges, lat0, lon0, 1.6, az, 20_000, 25)
    assert bands.shape == (2, 2)
    assert 2 < bands[0, 0] < 4.5  # the hill: atan(120/2000) ≈ 3.4°
    assert bands[1, 0] > 5  # the range peeks above it: atan(~1500/12000) ≈ 7°
    assert np.allclose(np.nanmax(bands, axis=0), whole)  # layers stack up to the horizon
    assert bands[0, 1] < 1 and bands[1, 1] < 1


def test_column_azimuths_centered_on_heading() -> None:
    az = column_azimuths(350.0, 60.0, 4)
    assert az[0] > 300 and az[-1] < 30  # wraps around north
