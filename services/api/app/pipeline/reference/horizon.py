"""Ray-marched horizon from an elevation sampler. Pure numpy, no I/O — unit-testable."""

from collections.abc import Callable

import numpy as np

EARTH_RADIUS_M = 6_371_000.0
REFRACTION_K = 0.13  # standard atmospheric refraction coefficient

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
    return compute_horizons(
        sample_elevation, lat, lon, [observer_elevation_m], azimuths_deg, max_distance_m, step_m
    )[0]


def compute_horizons(
    sample_elevation: ElevationSampler,
    lat: float,
    lon: float,
    observers_m: list[float],
    azimuths_deg: np.ndarray,
    max_distance_m: float,
    step_m: float = 30,
) -> np.ndarray:
    """Max elevation angle (deg) along each azimuth, with earth curvature + refraction.

    Distances progress from native DEM spacing to coarser steps at long range.
    Sample locations follow great-circle bearings, including across the antimeridian.
    """
    d, corrected = _corrected_terrain(
        sample_elevation, lat, lon, azimuths_deg, max_distance_m, step_m
    )
    slopes = [np.fmax.reduce((corrected - observer) / d, axis=1) for observer in observers_m]
    return np.degrees(np.arctan(slopes))


def compute_horizon_bands(
    sample_elevation: ElevationSampler,
    lat: float,
    lon: float,
    observer_m: float,
    azimuths_deg: np.ndarray,
    edges_m: list[float],
    step_m: float = 30,
) -> np.ndarray:
    """(bands, azimuths) max elevation angle (deg) within each distance band [edges[i], edges[i+1]).

    Drawn far to near as filled silhouettes, the bands give layered ridges whose overall top is
    the ordinary horizon. NaN where a band has no terrain.
    """
    d, corrected = _corrected_terrain(
        sample_elevation, lat, lon, azimuths_deg, edges_m[-1], step_m
    )
    angles = np.degrees(np.arctan((corrected - observer_m) / d))
    bands = []
    for lo, hi in zip(edges_m[:-1], edges_m[1:], strict=True):
        inside = (d >= lo) & ((d < hi) | (hi == edges_m[-1]))
        bands.append(np.fmax.reduce(angles[:, inside], axis=1) if inside.any()
                     else np.full(angles.shape[0], np.nan))
    return np.stack(bands)


def _corrected_terrain(
    sample_elevation: ElevationSampler,
    lat: float,
    lon: float,
    azimuths_deg: np.ndarray,
    max_distance_m: float,
    step_m: float,
) -> tuple[np.ndarray, np.ndarray]:
    """Ray distances (D,) and terrain heights (A, D) lowered for curvature and refraction."""
    near = np.arange(step_m, min(2_000, max_distance_m), step_m)
    far = np.arange(0, max(0, np.log(max_distance_m / 2_000)), np.log1p(step_m / 2_000))
    d = np.r_[near, 2_000 * np.exp(far), max_distance_m]
    az = np.radians(azimuths_deg)[:, None]
    phi = np.radians(lat)
    arc = d / EARTH_RADIUS_M
    sin_lat = np.sin(phi) * np.cos(arc) + np.cos(phi) * np.sin(arc) * np.cos(az)
    lat_p = np.arcsin(np.clip(sin_lat, -1, 1))
    delta_lon = np.arctan2(np.sin(az) * np.sin(arc) * np.cos(phi),
                           np.cos(arc) - np.sin(phi) * np.sin(lat_p))
    lon_p = (lon + np.degrees(delta_lon) + 180) % 360 - 180
    lat_p = np.degrees(lat_p)

    z = sample_elevation(lat_p, lon_p)  # (A, D)
    curvature_drop = d**2 * (1 - REFRACTION_K) / (2 * EARTH_RADIUS_M)
    return d, z - curvature_drop
