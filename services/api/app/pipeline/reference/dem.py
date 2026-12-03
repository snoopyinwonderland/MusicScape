"""Terrain and optional building reference derived exclusively from local datasets."""

from functools import cached_property, lru_cache
from pathlib import Path

import numpy as np

from app.config import Settings
from app.pipeline.reference.buildings import add_buildings
from app.pipeline.reference.horizon import EYE_HEIGHT_M, ElevationSampler, compute_horizon
from app.pipeline.reference.tiles import TileSampler
from app.schemas import CaptureMeta


class DemReferenceProvider:
    def __init__(
        self,
        dem_dir: Path,
        preferred: Path | None = None,
        max_distance_m: float = 50_000,
        buildings_db: Path | None = None,
        radius_m: float = 3_000,
    ) -> None:
        self.dem_dir = dem_dir
        self.preferred = preferred
        self.max_distance_m = max_distance_m
        self.buildings_db = buildings_db
        self.radius_m = radius_m

    @cached_property
    def tiles(self) -> TileSampler:
        directories = [self.preferred, self.dem_dir] if self.preferred else [self.dem_dir]
        return TileSampler(directories)

    def _sampler(self) -> ElevationSampler:
        return self.tiles

    def horizon_profile(
        self, meta: CaptureMeta, azimuths_deg: np.ndarray, eye_height_m: float = EYE_HEIGHT_M
    ) -> np.ndarray | None:
        try:
            sample = self._sampler()
        except ImportError:
            return None
        ground = sample(np.array([meta.lat]), np.array([meta.lon]))[0]
        if not np.isfinite(ground):
            return None
        observer = float(ground + eye_height_m)
        terrain = compute_horizon(
            sample, meta.lat, meta.lon, observer, azimuths_deg, max_distance_m=self.max_distance_m
        )
        if self.buildings_db is not None:
            terrain = add_buildings(
                terrain,
                meta.lat,
                meta.lon,
                azimuths_deg,
                observer,
                sample,
                self.buildings_db,
                self.radius_m,
            )
        return terrain if np.isfinite(terrain).any() else None


_provider = lru_cache(maxsize=4)(DemReferenceProvider)


def get_dem_provider(settings: Settings) -> DemReferenceProvider:
    return _provider(
        settings.dem_dir,
        settings.preferred_dem_dir,
        settings.horizon_max_distance_m,
        settings.buildings_db,
        settings.building_radius_m,
    )
