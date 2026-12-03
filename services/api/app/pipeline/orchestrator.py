"""End-to-end analysis: photo bytes + sensors → contours, location fit, music matches."""

import time
import uuid
from collections.abc import Iterator
from contextlib import contextmanager

import numpy as np

from app.config import Settings
from app.music.catalog import MelodyCatalog
from app.music.matcher import match
from app.pipeline.alignment import align, fuse
from app.pipeline.features import contour_to_query
from app.pipeline.preprocess import load_image, preview_data_url
from app.pipeline.reference import get_reference_provider
from app.pipeline.reference.horizon import column_azimuths
from app.pipeline.segmentation import get_segmenter
from app.pipeline.skyline import (
    coverage,
    exclude_bins,
    extract_skyline,
    overlay_manual,
    rasterize_polyline,
    to_optional_list,
)
from app.schemas import AnalyzeResponse, CaptureMeta, Contour, MusicMatch

LOW_COVERAGE = 0.4
# Heading search window for alignment, as a fraction of the frame width.
MAX_SHIFT_FRACTION = 0.15


def run_analysis(
    data: bytes, meta: CaptureMeta, settings: Settings, catalog: MelodyCatalog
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
        photo = extract_skyline(seg, n, settings.skyline_min_width_px)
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
    reference_deg: np.ndarray | None = None
    with timed("reference"):
        if meta.heading_deg is None:
            warnings.append("no_heading: GPS reference horizon skipped")
        else:
            azimuths = column_azimuths(meta.heading_deg, prepared.hfov_deg, n)
            try:
                reference_deg = get_reference_provider(settings).horizon_profile(meta, azimuths)
            except NotImplementedError:
                warnings.append("reference_unavailable: provider not implemented")

    aligned_ref: np.ndarray | None = None
    location_fit: float | None = None
    with timed("alignment"):
        if reference_deg is not None:
            result = align(skyline, reference_deg, max_shift_bins=int(n * MAX_SHIFT_FRACTION))
            if result is None:
                warnings.append("alignment_failed: photo and reference do not overlap")
            else:
                aligned_ref = result.reference_in_photo_space
                location_fit = result.fit

    fused = fuse(skyline, aligned_ref)

    matches: list[MusicMatch] = []
    with timed("matching"):
        if np.isnan(fused).all():
            warnings.append("no_contour: nothing to match")
        else:
            for s in match(contour_to_query(fused), catalog, settings.top_k):
                matches.append(
                    MusicMatch(
                        track_id=s.track.track_id,
                        title=s.track.title,
                        artist=s.track.artist,
                        similarity=round(s.similarity, 4),
                        melody_start=s.melody_start,
                        melody_end=s.melody_end,
                        license=s.track.license,
                        preview_url=s.track.preview_url,
                    )
                )

    az_start = float(azimuths[0]) if azimuths is not None else None
    az_end = float(azimuths[-1]) if azimuths is not None else None
    return AnalyzeResponse(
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
