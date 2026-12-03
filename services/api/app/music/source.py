"""Where candidate melodies come from: the bundled sample catalog or a built shape index."""

from collections.abc import Hashable
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Protocol

import numpy as np

from app.config import Settings
from app.music.catalog import MelodyCatalog
from app.music.excerpt import ExcerptData, build_excerpt, straight_stream
from app.music.matcher import match, track_windows
from app.pipeline.features import znorm


@dataclass
class MelodyMatch:
    track_id: str
    title: str
    artist: str
    similarity: float  # 0..1
    melody_start: int  # note index
    melody_end: int  # note index (inclusive)
    license: str
    preview_url: str | None = None
    # MIDI pitches of the matched window (melody_start..melody_end).
    pitches: list[int] | None = None
    # The measures around the window with rhythm, for the staff and rhythmic playback.
    excerpt: ExcerptData | None = None


@dataclass
class SourceInfo:
    name: str
    track_count: int
    license_scope: str


class MelodySource(Hashable, Protocol):
    def info(self) -> SourceInfo: ...

    def coarse_scores(self, queries: np.ndarray) -> np.ndarray: ...

    def match(self, query: np.ndarray, top_k: int) -> list[MelodyMatch]:
        """`query` is the skyline curve (any length, left→right). Best first."""
        ...


class SampleCatalogSource:
    """The hand-transcribed public-domain sample catalog (dev / tests)."""

    def __init__(self, catalog: MelodyCatalog) -> None:
        self.catalog = catalog

    def info(self) -> SourceInfo:
        return SourceInfo("sample", len(self.catalog.tracks), "public-domain")

    def coarse_scores(self, queries: np.ndarray) -> np.ndarray:
        windows = [w for track in self.catalog.tracks for w in track_windows(track)[0]]
        if not windows:
            return np.full(len(queries), -np.inf)
        return (queries @ znorm(np.stack(windows), axis=1).T).max(axis=1) / queries.shape[1]

    def match(self, query: np.ndarray, top_k: int) -> list[MelodyMatch]:
        return [
            MelodyMatch(
                track_id=s.track.track_id,
                title=s.track.title,
                artist=s.track.artist,
                similarity=s.similarity,
                melody_start=s.melody_start,
                melody_end=s.melody_end,
                license=s.track.license,
                preview_url=s.track.preview_url,
                pitches=s.track.pitches[s.melody_start : s.melody_end + 1],
                excerpt=build_excerpt(
                    straight_stream(s.track.pitches, s.track.durations),
                    s.melody_start,
                    s.melody_end,
                ),
            )
            for s in match(query, self.catalog, top_k)
        ]


@dataclass
class LoadedSource:
    source: MelodySource
    # Set when the configured source could not be used and we fell back to the sample.
    fallback_reason: str | None = None


def get_melody_source(settings: Settings) -> LoadedSource:
    return _load_source(
        settings.melody_source, settings.shape_index_dir, settings.melody_catalog_path
    )


@lru_cache(maxsize=4)
def _load_source(kind: str, index_dir: Path, catalog_path: Path) -> LoadedSource:
    sample = SampleCatalogSource(MelodyCatalog.from_json(catalog_path))
    if kind == "sample":
        return LoadedSource(sample)
    from app.music.shape_index import ShapeIndex, ShapeIndexUnavailableError

    try:
        return LoadedSource(ShapeIndex.load(index_dir))
    except ShapeIndexUnavailableError as exc:
        return LoadedSource(sample, fallback_reason=str(exc))
