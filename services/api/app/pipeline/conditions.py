"""Record the effective frame and choose a photo-supported observer height."""

import numpy as np

from app.pipeline.alignment import AlignmentResult, align
from app.pipeline.reference.base import HorizonProfile
from app.schemas import CaptureMeta, CaptureSettings, Conditions, EyeHeight, FovSource, GroundSource

PHOTO_HEIGHTS = (1.6, 5, 10, 20, 40, 80, 150)
MIN_FIT_GAIN = 0.1


def capture_conditions(
    request: CaptureSettings,
    max_distance_m: float,
    hfov_deg: float,
    hfov_source: FovSource,
    ground_source: GroundSource | None = None,
) -> Conditions:
    photo = request if isinstance(request, CaptureMeta) else None
    return Conditions(
        eye_height=EyeHeight(
            value_m=request.eye_height_m,
            source="user" if "eye_height_m" in request.model_fields_set else "default",
        ),
        visibility_km=request.visibility_km,
        max_distance_m=request.distance_limit(max_distance_m),
        ground_source=ground_source,
        hfov_deg=hfov_deg,
        hfov_source=hfov_source,
        gps_accuracy_m=photo.accuracy_m if photo else None,
        heading_accuracy_deg=photo.heading_accuracy_deg if photo else None,
        altitude_m=photo.altitude_m if photo else None,
        captured_at=photo.captured_at if photo else None,
    )


def choose_height(
    skyline: np.ndarray,
    eye: EyeHeight,
    heights: list[float],
    profiles: list[HorizonProfile],
    max_shift_bins: int,
) -> tuple[EyeHeight, HorizonProfile, AlignmentResult | None]:
    """Compare candidates to the submitted height (first), retaining it on ties or missing fit."""
    results = [
        align(skyline, p.angles, max_shift_bins) if p.angles is not None else None for p in profiles
    ]
    fits = {h: r.fit for h, r in zip(heights, results, strict=True) if r is not None}
    selected = 0
    baseline = results[0]
    if fits and baseline is not None:
        best = max(fits, key=lambda h: fits[h])
        if fits[best] >= baseline.fit + MIN_FIT_GAIN:
            selected = heights.index(best)
    return (
        EyeHeight(
            value_m=heights[selected],
            source="photo" if selected else eye.source,
            fit_by_height=fits,
        ),
        profiles[selected],
        results[selected],
    )
