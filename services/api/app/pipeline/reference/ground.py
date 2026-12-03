"""Bare-earth elevation for observers and roof bases. Inputs are WGS84 point vectors."""

import numpy as np

from app.pipeline.reference.horizon import EARTH_RADIUS_M, ElevationSampler


def ground_heights(
    lat: np.ndarray,
    lon: np.ndarray,
    surface: ElevationSampler,
    dtm: ElevationSampler | None,
    radius_m: float,
) -> tuple[np.ndarray, np.ndarray]:
    heights = dtm(lat, lon).copy() if dtm is not None else np.full(lat.shape, np.nan)
    sources = np.full(lat.shape, "dtm", dtype="U11")
    missing = ~np.isfinite(heights)
    if not missing.any():
        return heights, sources
    # Thirteen samples in a disk: center, cardinal offsets and diagonal neighbors.
    grid = np.arange(-2, 3)
    east, north = np.meshgrid(grid, grid)
    disk = (east**2 + north**2 <= 4) & ((east != 0) | (north != 0))
    scale = np.degrees(radius_m / (2 * EARTH_RADIUS_M))
    y, x = lat[missing, None], lon[missing, None]
    dy = np.r_[0, north[disk]] * scale
    dx = np.r_[0, east[disk]] * scale / np.maximum(1e-8, np.cos(np.radians(y)))
    samples = surface(y + dy, (x + dx + 180) % 360 - 180)
    neighborhood = np.isfinite(samples[:, 1:]).any(axis=1)
    heights[missing] = np.fmin.reduce(samples, axis=1)
    sources[missing] = np.where(neighborhood, "surface_min", "surface")
    return heights, sources
