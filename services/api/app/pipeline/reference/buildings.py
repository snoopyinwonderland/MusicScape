"""Add nearby buildings (skyscraper edges) to a terrain horizon."""

import numpy as np

from app.schemas import CaptureMeta


def add_buildings(
    terrain_deg: np.ndarray,
    meta: CaptureMeta,
    azimuths_deg: np.ndarray,
    observer_elevation_m: float,
) -> np.ndarray:
    """Return max(terrain, building elevation angle) per azimuth.

    TODO(codex):
      - Fetch footprints within ~3 km from OSM (Overpass API) or a local extract; cache by tile.
      - Height = `height` tag, else `building:levels` × 3.2 m, else skip.
      - For each azimuth ray, intersect footprint polygons; angle = atan((base + h - observer) / d).
      - Respect Overpass usage policy (rate limit, generic User-Agent, no user data in queries).
    """
    return terrain_deg
