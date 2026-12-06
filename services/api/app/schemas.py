"""API contracts. Mirror any change in apps/web/src/lib/types.ts (or regenerate from OpenAPI)."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

GroundSource = Literal["dtm", "surface_min", "surface"]
FovSource = Literal["user", "exif", "default"]


class CaptureSettings(BaseModel):
    eye_height_m: float = Field(default=1.6, gt=0, le=1000)
    visibility_km: float | None = Field(default=None, ge=0.5, le=200)

    def distance_limit(self, configured_m: float) -> float:
        return min(configured_m, self.visibility_km * 1000) if self.visibility_km else configured_m


class EyeHeight(BaseModel):
    value_m: float
    source: Literal["default", "user", "photo"]
    fit_by_height: dict[float, float] = Field(default_factory=dict)


class Conditions(BaseModel):
    eye_height: EyeHeight
    visibility_km: float | None
    max_distance_m: float
    ground_source: GroundSource | None
    hfov_deg: float
    hfov_source: FovSource
    gps_accuracy_m: float | None = None
    heading_accuracy_deg: float | None = None
    altitude_m: float | None = None
    captured_at: datetime | None = None


class CaptureMeta(CaptureSettings):
    """Sensor data sent alongside the photo by the client."""

    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    altitude_m: float | None = Field(default=None, allow_inf_nan=False)
    accuracy_m: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    heading_accuracy_deg: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    # Compass heading of the camera's optical axis. 0 = north, clockwise, degrees.
    heading_deg: float | None = Field(default=None, ge=0, lt=360)
    # Camera tilt. pitch > 0 = looking up.
    pitch_deg: float | None = None
    roll_deg: float | None = Field(default=None, allow_inf_nan=False)
    # Horizontal field of view. Falls back to EXIF focal length, then a default.
    hfov_deg: float | None = Field(default=None, gt=0, lt=180)
    captured_at: datetime | None = None
    excluded_ranges: list[tuple[float, float]] = Field(default_factory=list, max_length=20)
    # Opt-in: treat narrow upward spikes (utility poles, lamp posts) as unreliable. Off by default,
    # because a spike can also be a real, slender part of the view.
    remove_thin_spikes: bool = False

    @field_validator("excluded_ranges")
    @classmethod
    def validate_ranges(cls, ranges: list[tuple[float, float]]) -> list[tuple[float, float]]:
        merged: list[tuple[float, float]] = []
        for start, end in sorted(ranges):
            if not 0 <= start < end <= 1:
                raise ValueError("Expected 0 <= start < end <= 1")
            if merged and start <= merged[-1][1]:
                merged[-1] = (merged[-1][0], max(merged[-1][1], end))
            else:
                merged.append((start, end))
        return merged

    # User-drawn skyline in the analyzed frame: points (x 0..1 left→right, h 0..1 bottom→top),
    # joined as a polyline. Wherever it spans, it replaces the auto-detected skyline.
    manual_polyline: list[tuple[float, float]] = Field(default_factory=list, max_length=256)

    @field_validator("manual_polyline")
    @classmethod
    def validate_polyline(cls, points: list[tuple[float, float]]) -> list[tuple[float, float]]:
        if not points:
            return []
        if len(points) < 2:
            raise ValueError("A polyline needs at least 2 points")
        if not all(0 <= x <= 1 and 0 <= h <= 1 for x, h in points):
            raise ValueError("Polyline points must lie within [0, 1]")
        ordered = sorted(points)
        if any(b[0] <= a[0] for a, b in zip(ordered, ordered[1:], strict=False)):
            raise ValueError("Polyline x values must be distinct")
        return ordered


class Contour(BaseModel):
    """A skyline as a 1-D profile sampled left→right across the frame.

    `samples[i]` is the height of the skyline in column bin i, normalized to 0 (bottom of frame)
    .. 1 (top of frame). `None` means the column is unreliable (excluded by the user,
    no sky detected, outside a drawn polyline, etc.).
    """

    samples: list[float | None]
    azimuth_start_deg: float | None = None
    azimuth_end_deg: float | None = None


class ExcerptMeasure(BaseModel):
    start: float  # quarter notes from the excerpt start
    length: float  # quarter notes (time signature = length / 4, e.g. 3.0 → 3/4)
    pickup: bool = False  # anacrusis: only its notes are written, no filling rests


class ExcerptNote(BaseModel):
    pitch: int  # MIDI
    onset: float  # quarter notes from the excerpt start
    duration: float  # quarter notes
    measure: int  # index into Excerpt.measures
    matched: bool  # part of the matched window


class Excerpt(BaseModel):
    measures: list[ExcerptMeasure]
    notes: list[ExcerptNote]


class MusicMatch(BaseModel):
    track_id: str
    title: str
    artist: str
    # 0..1, shown in the UI as a percentage.
    similarity: float = Field(ge=0, le=1)
    # Where in the melody the best-matching window starts / ends (note indices).
    melody_start: int
    melody_end: int
    # MIDI pitches of that window, in the melody's original key (no rhythm yet: one per note).
    melody_pitches: list[int] = []
    # The whole measures around the window, with rhythm (staff + rhythmic playback).
    excerpt: Excerpt | None = None
    license: str
    preview_url: str | None = None


class AnalyzeResponse(BaseModel):
    conditions: Conditions
    request_id: str
    preview_data_url: str  # JPEG of the exact frame used for all normalized coordinates
    # Auto-detected skyline after manual exclusions.
    photo_contour: Contour
    # The user's polyline rasterized to bins; None when nothing was drawn.
    manual_contour: Contour | None = None
    reference_contour: Contour | None = None
    fused_contour: Contour
    # 0..1 — how well the photo skyline agrees with the GPS reference horizon. None if no reference.
    location_fit: float | None = Field(default=None, ge=0, le=1)
    # 0..1 — fraction of usable bins after manual exclusions and the drawn polyline.
    static_coverage: float = Field(ge=0, le=1)
    matches: list[MusicMatch]
    warnings: list[str] = []
    timings_ms: dict[str, float] = {}


class MelodySourceInfo(BaseModel):
    name: str  # "sample" | "shape_index"
    track_count: int
    license_scope: str  # e.g. "open" (public domain + CC0) or "all"
    # Set when the configured source is missing and the sample catalog is used instead.
    fallback_reason: str | None = None


class ViewLocation(CaptureSettings):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    hfov_deg: float = Field(default=60, gt=0, lt=180)


class ViewpointRequest(ViewLocation):
    heading_deg: float = Field(ge=0, lt=360)


class ScanRequest(ViewLocation):
    step_deg: float = Field(default=10, ge=0.5, le=360)


class ViewpointResponse(BaseModel):
    conditions: Conditions
    ground_source: GroundSource
    horizon: Contour
    horizon_deg: list[float | None]
    matches: list[MusicMatch]
    warnings: list[str]


class ScanDirection(BaseModel):
    heading_deg: float
    best: MusicMatch
    turns: int


class ScanResponse(BaseModel):
    conditions: Conditions
    ground_source: GroundSource
    warnings: list[str]
    panorama_deg: list[float | None]
    directions: list[ScanDirection]
    best_heading_deg: float | None
