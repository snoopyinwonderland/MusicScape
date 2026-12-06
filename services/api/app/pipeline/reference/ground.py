"""Bare-earth elevation for observers and roof bases. Inputs are WGS84 point vectors."""

import numpy as np

from app.pipeline.reference.horizon import EARTH_RADIUS_M, ElevationSampler

# Twelve neighbors in a disk around each point, in half-radius steps (east, north):
# four at 1 step, four diagonal at √2 steps, four at 2 steps. The center comes first.
_GRID = np.arange(-2, 3)
_EAST, _NORTH = np.meshgrid(_GRID, _GRID)
_RING = (_EAST**2 + _NORTH**2 <= 4) & ((_EAST != 0) | (_NORTH != 0))
RING_EAST, RING_NORTH = _EAST[_RING].astype(float), _NORTH[_RING].astype(float)
# Quadratic surface z = c0 + c1·e + c2·n + c3·e² + c4·n² + c5·e·n, fitted to the ring only.
_DESIGN = np.column_stack(
    [np.ones_like(RING_EAST), RING_EAST, RING_NORTH, RING_EAST**2, RING_NORTH**2,
     RING_EAST * RING_NORTH]
)
_FIT = np.linalg.pinv(_DESIGN)  # (6, 12)


def surface_ground(samples: np.ndarray) -> np.ndarray:
    """Estimate bare ground under each center from (P, 13) surface samples, center first.

    The surface (DSM) holds canopy and roofs. A plain minimum over the disk assumes flat land,
    so on a summit or ridge it returns a point down the slope and buries the observer. Instead,
    fit a quadratic to the neighbors (the center cell may be a tree), extrapolate it to the
    center, then lower it by the deepest neighbor below that trend (a road or clearing).
    The result stays between the disk minimum and the center's own surface.
    """
    center, ring = samples[:, 0], samples[:, 1:]
    lowest = np.fmin.reduce(samples, axis=1)
    complete = np.isfinite(ring).all(axis=1)
    estimate = lowest.copy()
    if complete.any():
        coef = ring[complete] @ _FIT.T
        residual = ring[complete] - coef @ _DESIGN.T
        trend = coef[:, 0] + np.minimum(residual.min(axis=1), 0)
        ceiling = np.where(np.isfinite(center[complete]), center[complete], np.inf)
        estimate[complete] = np.clip(trend, lowest[complete], ceiling)
    return estimate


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
    scale = np.degrees(radius_m / (2 * EARTH_RADIUS_M))
    y, x = lat[missing, None], lon[missing, None]
    dy = np.r_[0, RING_NORTH] * scale
    dx = np.r_[0, RING_EAST] * scale / np.maximum(1e-8, np.cos(np.radians(y)))
    samples = surface(y + dy, (x + dx + 180) % 360 - 180)
    neighborhood = np.isfinite(samples[:, 1:]).any(axis=1)
    heights[missing] = surface_ground(samples)
    sources[missing] = np.where(neighborhood, "surface_min", "surface")
    return heights, sources
