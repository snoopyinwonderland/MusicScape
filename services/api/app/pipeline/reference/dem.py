"""Terrain and optional building reference derived exclusively from local datasets."""

from functools import cached_property, lru_cache
from pathlib import Path
from typing import cast

import numpy as np

from app.config import Settings
from app.pipeline.reference.base import HorizonProfile
from app.pipeline.reference.buildings import add_building_profiles
from app.pipeline.reference.ground import ground_heights
from app.pipeline.reference.horizon import (
    ElevationSampler,
    compute_horizon_bands,
    compute_horizons,
)
from app.pipeline.reference.tiles import TileSampler
from app.schemas import CaptureMeta, GroundSource


class DemReferenceProvider:
    def __init__(
        self,
        dem_dir: Path,
        preferred: Path | None = None,
        max_distance_m: float = 50_000,
        buildings_db: Path | None = None,
        radius_m: float = 3_000,
        ground_dir: Path | None = None,
        ground_radius_m: float = 60,
    ) -> None:
        self.dem_dir = dem_dir
        self.ground_dir = ground_dir
        self.ground_radius_m = ground_radius_m
        self.preferred = preferred
        self.max_distance_m = max_distance_m
        self.buildings_db = buildings_db
        self.radius_m = radius_m

    @cached_property
    def tiles(self) -> TileSampler:
        directories = [self.preferred, self.dem_dir] if self.preferred else [self.dem_dir]
        return TileSampler(directories)

    @cached_property
    def ground_tiles(self) -> TileSampler | None:
        return TileSampler([self.ground_dir]) if self.ground_dir else None

    def _sampler(self) -> ElevationSampler:
        return self.tiles

    def horizon_profile(
        self, meta: CaptureMeta, azimuths_deg: np.ndarray, eye_height_m: float | None = None
    ) -> HorizonProfile:
        height = meta.eye_height_m if eye_height_m is None else eye_height_m
        return self.horizon_profiles(meta, azimuths_deg, [height])[0]

    def horizon_profiles(
        self, meta: CaptureMeta, azimuths_deg: np.ndarray, heights: list[float]
    ) -> list[HorizonProfile]:
        try:
            sample = self._sampler()
        except ImportError:
            return [HorizonProfile() for _ in heights]
        ground, sources = ground_heights(
            np.array([meta.lat]),
            np.array([meta.lon]),
            sample,
            self.ground_tiles,
            self.ground_radius_m,
        )
        source = cast(GroundSource, str(sources[0]))
        if not np.isfinite(ground[0]):
            return [HorizonProfile() for _ in heights]
        warnings = []
        if source == "surface_min":
            warnings.append("ground_estimated")
        elif source == "surface":
            warnings.append("ground_from_surface")
        observers = [float(ground[0] + height) for height in heights]
        limit = meta.distance_limit(self.max_distance_m)
        terrain = compute_horizons(
            sample, meta.lat, meta.lon, observers, azimuths_deg, max_distance_m=limit
        )
        if self.buildings_db is not None:

            def roof_ground(lat: np.ndarray, lon: np.ndarray) -> np.ndarray:
                return ground_heights(lat, lon, sample, self.ground_tiles, self.ground_radius_m)[0]

            terrain, inside = add_building_profiles(
                terrain,
                meta.lat,
                meta.lon,
                azimuths_deg,
                observers,
                roof_ground,
                self.buildings_db,
                min(self.radius_m, limit),
            )
            if inside:
                warnings.append("observer_in_building")
        return [
            HorizonProfile(row if np.isfinite(row).any() else None, source, tuple(warnings))
            for row in terrain
        ]

    def horizon_bands(
        self, meta: CaptureMeta, azimuths_deg: np.ndarray, edges_m: list[float]
    ) -> np.ndarray | None:
        """Terrain-only ridges per distance band (see `compute_horizon_bands`), for drawing."""
        try:
            sample = self._sampler()
        except ImportError:
            return None
        ground, _ = ground_heights(
            np.array([meta.lat]), np.array([meta.lon]), sample, self.ground_tiles,
            self.ground_radius_m,
        )
        if not np.isfinite(ground[0]):
            return None
        edges = [e for e in edges_m if e <= meta.distance_limit(self.max_distance_m)]
        observer = float(ground[0] + meta.eye_height_m)
        return compute_horizon_bands(sample, meta.lat, meta.lon, observer, azimuths_deg, edges)


_provider = lru_cache(maxsize=4)(DemReferenceProvider)


def get_dem_provider(settings: Settings) -> DemReferenceProvider:
    return _provider(
        settings.dem_dir,
        settings.preferred_dem_dir,
        settings.horizon_max_distance_m,
        settings.buildings_db,
        settings.building_radius_m,
        settings.ground_dem_dir,
        settings.ground_radius_m,
    )
