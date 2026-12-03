from collections.abc import Hashable
from typing import Protocol

import numpy as np

from app.config import Settings
from app.schemas import CaptureMeta


class ReferenceProvider(Hashable, Protocol):
    def horizon_profile(
        self, meta: CaptureMeta, azimuths_deg: np.ndarray, eye_height_m: float = 1.6
    ) -> np.ndarray | None:
        """Elevation angle (degrees above the horizontal) of the skyline at each azimuth.

        Return None when no reference can be produced (no heading, no DEM coverage, ...).
        """
        ...


class NoReferenceProvider:
    """Photo-only configuration."""

    def horizon_profile(
        self, meta: CaptureMeta, azimuths_deg: np.ndarray, eye_height_m: float = 1.6
    ) -> np.ndarray | None:
        return None


def get_reference_provider(settings: Settings) -> ReferenceProvider:
    if settings.reference_provider == "none":
        return NoReferenceProvider()
    if settings.reference_provider == "dem":
        from app.pipeline.reference.dem import get_dem_provider

        return get_dem_provider(settings)
    raise ValueError(f"Unknown reference provider: {settings.reference_provider}")
