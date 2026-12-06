"""Single camera views and coarse-to-fine melody searches over a local 360° horizon."""

from functools import lru_cache

import numpy as np

from app.config import Settings
from app.music.query import eligible_query, match_query, match_response, score_warnings
from app.music.source import LoadedSource, MelodySource
from app.pipeline.alignment import interpolate_nans
from app.pipeline.conditions import capture_conditions
from app.pipeline.reference.base import HorizonProfile, ReferenceProvider
from app.pipeline.reference.horizon import column_azimuths
from app.pipeline.skyline import coverage, to_optional_list
from app.schemas import (
    CaptureMeta,
    Contour,
    ScanDirection,
    ScanRequest,
    ScanResponse,
    ViewpointRequest,
    ViewpointResponse,
)

PANORAMA_STEP = 0.5
RERANK_HEADINGS = 6


def viewpoint(
    request: ViewpointRequest,
    settings: Settings,
    provider: ReferenceProvider,
    melodies: LoadedSource,
) -> ViewpointResponse:
    az = column_azimuths(request.heading_deg, request.hfov_deg, settings.contour_samples)
    position = CaptureMeta(lat=request.lat, lon=request.lon, visibility_km=request.visibility_km)
    profile = provider.horizon_profile(position, az, request.eye_height_m)
    angles = profile.angles
    warnings = list(profile.warnings)
    matches = []
    if angles is None:
        warnings.append("reference_unavailable: 기준 지평선 데이터가 없습니다.")
        angles = np.full(az.size, np.nan)
    else:
        valid = eligible_query(
            interpolate_nans(angles),
            coverage(angles),
            settings.min_query_span,
            settings.min_query_turns,
            warnings,
        )
        if valid:
            matches = match_query(valid[0], melodies, settings.top_k, warnings)
    # Only the display contour is scaled. The melody query uses measured elevation angles.
    display = angles.copy()
    finite = np.isfinite(angles)
    if finite.any():
        values = angles[finite]
        span = np.ptp(values)
        display[finite] = (values - values.min()) / span if span > 0 else 0.5
    return ViewpointResponse(
        conditions=capture_conditions(
            request, settings.horizon_max_distance_m, request.hfov_deg,
            "user" if "hfov_deg" in request.model_fields_set else "default",
            profile.ground_source if profile.angles is not None else None,
        ),
        ground_source=profile.ground_source,
        horizon=Contour(
            samples=to_optional_list(display), azimuth_start_deg=az[0], azimuth_end_deg=az[-1]
        ),
        horizon_deg=to_optional_list(angles),
        matches=matches,
        warnings=warnings,
    )


def distinct_neighbors(directions: list[ScanDirection], step: float) -> list[ScanDirection]:
    groups: list[list[ScanDirection]] = []
    for item in sorted(directions, key=lambda d: d.heading_deg):
        prev = groups[-1][-1] if groups else None
        if (
            prev
            and prev.best.track_id == item.best.track_id
            and item.heading_deg - prev.heading_deg <= step + 1e-8
        ):
            groups[-1].append(item)
        else:
            groups.append([item])
    if len(groups) > 1:
        first, last = groups[0][0], groups[-1][-1]
        if (
            first.best.track_id == last.best.track_id
            and 360 + first.heading_deg - last.heading_deg <= step + 1e-8
        ):
            groups[0].extend(groups.pop())
    best = [max(g, key=lambda d: d.best.similarity) for g in groups]
    return sorted(best, key=lambda d: -d.best.similarity)


def scan(
    request: ScanRequest, settings: Settings, provider: ReferenceProvider, melodies: LoadedSource
) -> ScanResponse:
    profile, directions = _scan(
        round(request.lat, 5),
        round(request.lon, 5),
        request.hfov_deg,
        request.step_deg,
        request.eye_height_m,
        request.visibility_km,
        settings.contour_samples,
        settings.min_query_span,
        settings.min_query_turns,
        provider,
        melodies.source,
    )

    warnings = list(profile.warnings)
    if profile.angles is None:
        warnings.append("reference_unavailable")
    if directions:
        warnings.extend(score_warnings(melodies.source))
    return ScanResponse(
        conditions=capture_conditions(
            request, settings.horizon_max_distance_m, request.hfov_deg,
            "user" if "hfov_deg" in request.model_fields_set else "default",
            profile.ground_source if profile.angles is not None else None,
        ),
        ground_source=profile.ground_source, warnings=warnings,
        panorama_deg=to_optional_list(profile.angles) if profile.angles is not None
        else [None] * len(np.arange(0, 360, PANORAMA_STEP)),
        directions=directions, best_heading_deg=directions[0].heading_deg if directions else None,
    )


@lru_cache(maxsize=64)
def _scan(
    lat: float,
    lon: float,
    fov: float,
    step: float,
    eye_height_m: float,
    visibility_km: float | None,
    bins: int,
    min_span: float,
    min_turns: int,
    provider: ReferenceProvider,
    source: MelodySource,
) -> tuple[HorizonProfile, list[ScanDirection]]:
    bearings = np.arange(0, 360, PANORAMA_STEP)
    position = CaptureMeta(lat=lat, lon=lon, visibility_km=visibility_km)
    profile = provider.horizon_profile(position, bearings, eye_height_m)
    panorama = profile.angles
    if panorama is None:
        return profile, []
    queries, headings, turns = [], [], []
    for heading in np.arange(0, 360, step):
        az = column_azimuths(heading, fov, bins)
        window = np.interp(az, bearings, panorama, period=360)
        valid = eligible_query(interpolate_nans(window), coverage(window), min_span, min_turns, [])
        if valid:
            queries.append(valid[0])
            headings.append(heading)
            turns.append(valid[1])
    directions = []
    if queries:
        ranks = source.coarse_scores(np.stack(queries))
        for i in np.argsort(-ranks, kind="stable")[:RERANK_HEADINGS]:
            if np.isfinite(ranks[i]) and (matches := source.match(queries[i], 1)):
                directions.append(
                    ScanDirection(
                        heading_deg=headings[i], turns=turns[i], best=match_response(matches[0])
                    )
                )
    return profile, distinct_neighbors(directions, step)
