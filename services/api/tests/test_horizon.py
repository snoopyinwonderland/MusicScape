import numpy as np

from app.pipeline.reference.horizon import column_azimuths, compute_horizon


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


def test_column_azimuths_centered_on_heading() -> None:
    az = column_azimuths(350.0, 60.0, 4)
    assert az[0] > 300 and az[-1] < 30  # wraps around north
