"""Expected skyline at a GPS position/heading, built from terrain (DEM) and buildings."""

from app.pipeline.reference.base import (
    NoReferenceProvider,
    ReferenceProvider,
    get_reference_provider,
)

__all__ = ["NoReferenceProvider", "ReferenceProvider", "get_reference_provider"]
