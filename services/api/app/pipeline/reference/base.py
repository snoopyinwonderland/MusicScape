from typing import Protocol

import numpy as np

from app.config import Settings
from app.schemas import CaptureMeta


class ReferenceProvider(Protocol):
    def horizon_profile(
        self, meta: CaptureMeta, azimuths_deg: np.ndarray
    ) -> np.ndarray | None:
        """Elevation angle (degrees above the horizontal) of the skyline at each azimuth.

        Return None when no reference can be produced (no heading, no DEM coverage, ...).
        """
        ...


class NoReferenceProvider:
    """Used until DEM data is wired up. The pipeline then relies on the photo alone."""

    def horizon_profile(self, meta: CaptureMeta, azimuths_deg: np.ndarray) -> np.ndarray | None:
        return None


def get_reference_provider(settings: Settings) -> ReferenceProvider:
    if settings.reference_provider == "none":
        return NoReferenceProvider()
    if settings.reference_provider == "dem":
        from app.pipeline.reference.dem import DemReferenceProvider

        return DemReferenceProvider(settings.dem_dir)
    raise ValueError(f"Unknown reference provider: {settings.reference_provider}")
