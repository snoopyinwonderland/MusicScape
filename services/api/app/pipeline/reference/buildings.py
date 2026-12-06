"""Local indexed building footprints and ray/roof intersections."""

import sqlite3
from contextlib import closing
from pathlib import Path

import numpy as np

from app.pipeline.reference.horizon import EARTH_RADIUS_M, REFRACTION_K, ElevationSampler


def add_buildings(
    terrain: np.ndarray,
    lat: float,
    lon: float,
    azimuths: np.ndarray,
    observer_m: float,
    ground: ElevationSampler,
    database: Path,
    radius: float,
) -> tuple[np.ndarray, bool]:
    profiles, inside = add_building_profiles(
        terrain[None, :], lat, lon, azimuths, [observer_m], ground, database, radius
    )
    return profiles[0], inside


def add_building_profiles(
    terrain: np.ndarray,
    lat: float,
    lon: float,
    azimuths: np.ndarray,
    observers_m: list[float],
    ground: ElevationSampler,
    database: Path,
    radius: float,
) -> tuple[np.ndarray, bool]:
    if not database.is_file():
        return terrain, False
    import shapely

    dy = np.degrees(radius / EARTH_RADIUS_M)
    dx = dy / max(1e-8, np.cos(np.radians(lat)))
    with closing(sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        rows = db.execute(
            """
            SELECT source, height, geom FROM bounds JOIN footprints USING(id)
            WHERE west <= ? AND east >= ? AND south <= ? AND north >= ?
        """,
            (lon + dx, lon - dx, lat + dy, lat - dy),
        ).fetchall()
    if not rows:
        return terrain, False
    footprints = shapely.from_wkb([row[2] for row in rows])
    scale = np.array([radius / dx, radius / dy])
    local = shapely.transform(footprints, lambda xy: (xy - [lon, lat]) * scale)
    heights = np.array([row[1] for row in rows])
    # Drop OSM duplicates wherever a usable ministry footprint covers the same building.
    official = np.array([row[0] == "molit" for row in rows])
    if official.any() and not official.all():
        osm = np.flatnonzero(~official)
        a, b = shapely.STRtree(local[official]).query(local[osm], predicate="intersects")
        other, authority = local[osm[a]], local[official][b]
        overlap = shapely.area(shapely.intersection(other, authority))
        keep = np.ones(len(local), dtype=bool)
        duplicate = overlap > 0.5 * np.minimum(shapely.area(other), shapely.area(authority))
        keep[osm[a[duplicate]]] = False
        local, heights = local[keep], heights[keep]
    origin = shapely.Point(0, 0)
    # Omit the enclosing footprint's own walls.
    keep = ~shapely.intersects(local, origin)
    inside = bool((~keep).any())
    local, heights = local[keep], heights[keep]
    az = np.radians(azimuths)
    ends = radius * np.column_stack((np.sin(az), np.cos(az)))
    rays = shapely.linestrings(np.stack((np.zeros_like(ends), ends), axis=1))
    ray, building = shapely.STRtree(local).query(rays, predicate="intersects")
    if not ray.size:
        return terrain, inside
    # Sample base elevations once per footprint, only for buildings reached by a ray.
    used, inverse = np.unique(building, return_inverse=True)
    xy = shapely.get_coordinates(shapely.point_on_surface(local[used])) / scale + [lon, lat]
    roof = ground(xy[:, 1], xy[:, 0]) + heights[used]
    hits = shapely.intersection(rays[ray], local[building])
    near = shapely.distance(origin, hits)
    # A roof below the eye subtends its highest angle at the farther roof edge.
    points, owner = shapely.get_coordinates(hits, return_index=True)
    far = near.copy()
    np.maximum.at(far, owner, np.hypot(points[:, 0], points[:, 1]))
    result = terrain.copy()
    for row, observer_m in zip(result, observers_m, strict=True):
        height = roof[inverse] - observer_m
        distance = np.where(height >= 0, near, far)
        drop = distance**2 * (1 - REFRACTION_K) / (2 * EARTH_RADIUS_M)
        angles = np.degrees(np.arctan2(height - drop, distance))
        np.fmax.at(row, ray, angles)
    return result, inside
