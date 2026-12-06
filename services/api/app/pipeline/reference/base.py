from collections.abc import Hashable
from dataclasses import dataclass
from typing import Protocol

import numpy as np

from app.config import Settings
from app.schemas import CaptureMeta, GroundSource


@dataclass(frozen=True)
class HorizonProfile:
    angles: np.ndarray | None = None
    ground_source: GroundSource = "surface"
    warnings: tuple[str, ...] = ()


class ReferenceProvider(Hashable, Protocol):
    def horizon_profiles(
        self, meta: CaptureMeta, azimuths_deg: np.ndarray, heights: list[float]
    ) -> list[HorizonProfile]: ...

    def horizon_profile(
        self, meta: CaptureMeta, azimuths_deg: np.ndarray, eye_height_m: float | None = None
    ) -> HorizonProfile:
        """Elevation angle (degrees above the horizontal) of the skyline at each azimuth.

        Return an empty profile when no reference is available.
        """
        ...


class NoReferenceProvider:
    """Photo-only configuration."""

    def horizon_profiles(
        self, meta: CaptureMeta, azimuths_deg: np.ndarray, heights: list[float]
    ) -> list[HorizonProfile]:
        return [HorizonProfile() for _ in heights]

    def horizon_profile(
        self, meta: CaptureMeta, azimuths_deg: np.ndarray, eye_height_m: float | None = None
    ) -> HorizonProfile:
        return HorizonProfile()


def get_reference_provider(settings: Settings) -> ReferenceProvider:
    if settings.reference_provider == "none":
        return NoReferenceProvider()
    if settings.reference_provider == "dem":
        from app.pipeline.reference.dem import get_dem_provider

        return get_dem_provider(settings)
    raise ValueError(f"Unknown reference provider: {settings.reference_provider}")
