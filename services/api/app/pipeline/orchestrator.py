"""End-to-end analysis: photo bytes + sensors → contours, location fit, music matches."""

import time
import uuid
from collections.abc import Iterator
from contextlib import contextmanager

import numpy as np

from app.config import Settings
from app.music.query import eligible_query, match_query
from app.music.source import LoadedSource
from app.pipeline.alignment import fuse
from app.pipeline.conditions import PHOTO_HEIGHTS, capture_conditions, choose_height
from app.pipeline.preprocess import load_image, preview_data_url
from app.pipeline.reference import get_reference_provider
from app.pipeline.reference.horizon import column_azimuths
from app.pipeline.segmentation import get_segmenter
from app.pipeline.skyline import (
    bin_columns,
    column_heights,
    coverage,
    exclude_bins,
    overlay_manual,
    rasterize_polyline,
    remove_thin_spikes,
    to_optional_list,
)
from app.schemas import AnalyzeResponse, CaptureMeta, Contour, MusicMatch

LOW_COVERAGE = 0.4
# Heading search window for alignment, as a fraction of the frame width.
MAX_SHIFT_FRACTION = 0.15


def run_analysis(
    data: bytes, meta: CaptureMeta, settings: Settings, melodies: LoadedSource
) -> AnalyzeResponse:
    timings: dict[str, float] = {}
    warnings: list[str] = []
    n = settings.contour_samples

    @contextmanager
    def timed(name: str) -> Iterator[None]:
        t0 = time.perf_counter()
        yield
        timings[name] = round((time.perf_counter() - t0) * 1000, 1)

    with timed("preprocess"):
        prepared = load_image(data, settings.max_image_side, meta.hfov_deg, meta.roll_deg)

    with timed("segmentation"):
        seg = get_segmenter(
            settings.segmenter, settings.segmentation_model, settings.device
        ).segment(prepared.rgb)
    if seg.model_unavailable:
        warnings.append("model_unavailable: 하늘 분할 모델을 불러오지 못했습니다.")
    if settings.segmenter == "heuristic" or seg.model_unavailable:
        warnings.append("heuristic_segmenter: 하늘 검출 정확도가 낮을 수 있음")

    with timed("skyline"):
        columns = column_heights(seg, settings.skyline_min_width_px)
        if meta.remove_thin_spikes:
            width_px = max(2, round(columns.size * settings.spike_max_width_fraction))
            columns, spikes = remove_thin_spikes(columns, width_px, settings.spike_min_rise)
            if spikes:
                warnings.append(f"thin_spikes_removed: {spikes}")
        photo = bin_columns(columns, n)
        photo = exclude_bins(photo, meta.excluded_ranges)
        manual: np.ndarray | None = None
        skyline = photo
        if meta.manual_polyline:
            manual = rasterize_polyline(meta.manual_polyline, n)
            if np.isnan(manual).all():
                warnings.append("manual_too_short: 그린 윤곽이 너무 짧아 반영되지 않았습니다.")
            skyline = overlay_manual(photo, manual)
    static_cov = coverage(skyline)
    if static_cov < LOW_COVERAGE:
        warnings.append("low_coverage: little usable skyline in the photo")

    azimuths: np.ndarray | None = None
    conditions = capture_conditions(
        meta, settings.horizon_max_distance_m, prepared.hfov_deg,
        "user" if meta.hfov_deg is not None else "exif" if prepared.exif_focal_35mm else "default",
    )
    heights = list(dict.fromkeys([meta.eye_height_m, *PHOTO_HEIGHTS]))
    profiles = []
    with timed("reference"):
        if meta.heading_deg is None:
            warnings.append("no_heading: GPS reference horizon skipped")
        else:
            azimuths = column_azimuths(meta.heading_deg, prepared.hfov_deg, n)
            if settings.reference_provider == "dem":
                provider = get_reference_provider(settings)
                profiles = provider.horizon_profiles(meta, azimuths, heights)

    aligned_ref: np.ndarray | None = None
    location_fit: float | None = None
    with timed("alignment"):
        if profiles:
            conditions.eye_height, profile, result = choose_height(
                skyline, conditions.eye_height, heights, profiles, int(n * MAX_SHIFT_FRACTION)
            )
            warnings.extend(profile.warnings)
            if profile.angles is None:
                warnings.append("reference_unavailable: 기준 지평선 데이터가 없습니다.")
            else:
                conditions.ground_source = profile.ground_source
                if result is None:
                    warnings.append("alignment_failed: photo and reference do not overlap")
                else:
                    aligned_ref = result.reference_in_photo_space
                    location_fit = result.fit

    fused = fuse(skyline, aligned_ref)

    matches: list[MusicMatch] = []
    with timed("matching"):
        eligible = eligible_query(fused, static_cov, settings.min_query_span,
                                  settings.min_query_turns, warnings)
        if eligible:
            matches = match_query(eligible[0], melodies, settings.top_k, warnings)

    az_start = float(azimuths[0]) if azimuths is not None else None
    az_end = float(azimuths[-1]) if azimuths is not None else None
    return AnalyzeResponse(
        conditions=conditions,
        request_id=uuid.uuid4().hex,
        preview_data_url=preview_data_url(prepared.rgb),
        photo_contour=Contour(samples=to_optional_list(photo), azimuth_start_deg=az_start,
                              azimuth_end_deg=az_end),
        manual_contour=(
            Contour(samples=to_optional_list(manual), azimuth_start_deg=az_start,
                    azimuth_end_deg=az_end)
            if manual is not None else None
        ),
        reference_contour=(
            Contour(samples=to_optional_list(aligned_ref), azimuth_start_deg=az_start,
                    azimuth_end_deg=az_end)
            if aligned_ref is not None else None
        ),
        fused_contour=Contour(samples=to_optional_list(fused), azimuth_start_deg=az_start,
                              azimuth_end_deg=az_end),
        location_fit=round(location_fit, 4) if location_fit is not None else None,
        static_coverage=round(static_cov, 4),
        matches=matches,
        warnings=warnings,
        timings_ms=timings,
    )
