"""Melody catalog: each track is a monophonic pitch sequence (MIDI note numbers) + durations.

Only store melodies you have the right to use (public-domain compositions with your own
transcription, licensed data, or user uploads). See docs/ARCHITECTURE.md → "Music data".
"""

import json
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

import numpy as np

from app.config import get_settings

SAMPLES_PER_BEAT = 4


@dataclass
class Track:
    track_id: str
    title: str
    artist: str
    license: str
    pitches: list[int]
    durations: list[float]  # beats
    preview_url: str | None = None
    # Derived: time-sampled pitch curve and, for each sample, the note index it belongs to.
    curve: np.ndarray = field(init=False, repr=False)
    note_index: np.ndarray = field(init=False, repr=False)

    def __post_init__(self) -> None:
        if len(self.durations) != len(self.pitches):
            raise ValueError(f"{self.track_id}: pitches/durations length mismatch")
        reps = [max(1, round(d * SAMPLES_PER_BEAT)) for d in self.durations]
        self.curve = np.repeat(np.asarray(self.pitches, dtype=np.float64), reps)
        self.note_index = np.repeat(np.arange(len(self.pitches)), reps)


@dataclass
class MelodyCatalog:
    tracks: list[Track]

    @classmethod
    def from_json(cls, path: Path) -> "MelodyCatalog":
        raw = json.loads(path.read_text(encoding="utf-8"))
        tracks = []
        for t in raw["tracks"]:
            pitches = t["pitches"]
            tracks.append(
                Track(
                    track_id=t["track_id"],
                    title=t["title"],
                    artist=t["artist"],
                    license=t["license"],
                    pitches=pitches,
                    durations=t.get("durations") or [1.0] * len(pitches),
                    preview_url=t.get("preview_url"),
                )
            )
        return cls(tracks=tracks)


@lru_cache
def _load(path: Path) -> MelodyCatalog:
    return MelodyCatalog.from_json(path)


def get_catalog() -> MelodyCatalog:
    # TODO(codex): move to a DB (SQLite/Postgres) + precomputed index once the catalog grows.
    return _load(get_settings().melody_catalog_path)
