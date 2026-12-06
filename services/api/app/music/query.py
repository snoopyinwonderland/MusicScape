"""Shared skyline eligibility and melody response including measure-level excerpts."""

from dataclasses import asdict

import numpy as np

from app.music.source import LoadedSource, MelodyMatch
from app.pipeline.features import contour_to_query, count_turns
from app.schemas import Excerpt, MusicMatch


def eligible_query(
    curve: np.ndarray, coverage: float, min_span: float, min_turns: int, warnings: list[str]
) -> tuple[np.ndarray, int] | None:
    if np.isnan(curve).all():
        warnings.append("no_contour: nothing to match")
        return None
    if coverage < min_span:
        warnings.append(
            f"query_too_short: 윤곽이 화면 폭의 {round(coverage * 100)}%뿐입니다 "
            f"(최소 {round(min_span * 100)}%)."
        )
        return None
    query = contour_to_query(curve)
    turns = count_turns(query)
    if turns < min_turns:
        warnings.append(f"query_too_simple: 윤곽의 굴곡이 {turns}번뿐입니다 (최소 {min_turns}번).")
        return None
    return query, turns


def match_response(m: MelodyMatch) -> MusicMatch:
    return MusicMatch(
        track_id=m.track_id,
        title=m.title,
        artist=m.artist,
        similarity=round(m.similarity, 4),
        melody_start=m.melody_start,
        melody_end=m.melody_end,
        melody_pitches=m.pitches or [],
        excerpt=Excerpt.model_validate(asdict(m.excerpt)) if m.excerpt else None,
        license=m.license,
        preview_url=m.preview_url,
    )


def match_query(
    query: np.ndarray, melodies: LoadedSource, top_k: int, warnings: list[str]
) -> list[MusicMatch]:
    if melodies.fallback_reason:
        warnings.append(f"melody_index_unavailable: {melodies.fallback_reason}")
    warnings.extend(score_warnings(melodies.source))
    return [match_response(m) for m in melodies.source.match(query, top_k)]


def score_warnings(source: object) -> list[str]:
    """The shape index without calibration.json shows raw scores (~80 % for anything)."""
    if getattr(source, "calibrated", True) is False:
        return ["score_uncalibrated: scripts/calibrate_shape_index.py를 실행하지 않았습니다."]
    return []
