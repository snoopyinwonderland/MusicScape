"""Ray-marched horizon from an elevation sampler. Pure numpy, no I/O — unit-testable."""

from collections.abc import Callable

import numpy as np

EARTH_RADIUS_M = 6_371_000.0
REFRACTION_K = 0.13  # standard atmospheric refraction coefficient
EYE_HEIGHT_M = 1.6

# (lat[A, D], lon[A, D]) -> elevation_m[A, D]; NaN outside coverage.
ElevationSampler = Callable[[np.ndarray, np.ndarray], np.ndarray]


def column_azimuths(heading_deg: float, hfov_deg: float, n_samples: int) -> np.ndarray:
    """Azimuth of each contour bin centre for a pinhole camera pointing at `heading_deg`."""
    half = np.tan(np.radians(hfov_deg) / 2)
    # Bin centres in normalized image x ∈ (-1, 1).
    x = (np.arange(n_samples) + 0.5) / n_samples * 2 - 1
    offsets = np.degrees(np.arctan(x * half))
    return (heading_deg + offsets) % 360


def compute_horizon(
    sample_elevation: ElevationSampler,
    lat: float,
    lon: float,
    observer_elevation_m: float,
    azimuths_deg: np.ndarray,
    max_distance_m: float = 50_000,
    step_m: float = 30,
) -> np.ndarray:
    """Max elevation angle (deg) along each azimuth, with earth curvature + refraction.

    Uses a local flat-earth offset for lat/lon, fine for < ~100 km.
    TODO(codex): adaptive step (fine near, coarse far) and geodesic offsets via pyproj.
    """
    d = np.arange(step_m, max_distance_m + step_m, step_m)  # (D,)
    az = np.radians(np.asarray(azimuths_deg, dtype=np.float64))[:, None]  # (A, 1)

    north = d[None, :] * np.cos(az)
    east = d[None, :] * np.sin(az)
    lat_p = lat + np.degrees(north / EARTH_RADIUS_M)
    lon_p = lon + np.degrees(east / (EARTH_RADIUS_M * np.cos(np.radians(lat))))

    z = sample_elevation(lat_p, lon_p)  # (A, D)
    curvature_drop = d**2 * (1 - REFRACTION_K) / (2 * EARTH_RADIUS_M)
    angles = np.degrees(np.arctan2(z - curvature_drop[None, :] - observer_elevation_m, d[None, :]))

    with np.errstate(all="ignore"):
        result = np.nanmax(np.where(np.isnan(angles), -np.inf, angles), axis=1)
    result[np.isneginf(result)] = np.nan
    return result
