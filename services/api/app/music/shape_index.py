"""Melody shape index built from MusicSearch data (see scripts/build_shape_index.py).

Every indexed melody is cut into overlapping windows of at least MIN_WINDOW_NOTES notes.
Each window is resampled to VECTOR_DIM points and z-normalized, so a skyline can be
compared by shape regardless of key or pitch range. Search is two-stage:

1. correlation (dot product of z-normalized vectors) over all windows → candidates,
2. banded DTW on the best window per work → distance, shown as a percentage against chance
   (`app/music/calibration.py`, `calibration.json`; raw exp(-d / TAU) when uncalibrated).

Files in the index directory:
  manifest.json   build parameters and counts
  <column>.npy    one per NOTE_COLUMNS, every indexed stream's notes concatenated:
                  pitches (uint8 MIDI), onsets / durations (float32 quarters),
                  measures (int32), beats (float32, 1-based quarters), pickups (bool)
  offsets.npy     int64 (S + 1,), stream s = notes[offsets[s]:offsets[s + 1]]
  windows.npy     int32 (N, 3): stream, start note, length
  vectors.npy     float16 (N, VECTOR_DIM)
  streams.jsonl   one JSON object per stream: id, work_id, title, artist, license, ...
  calibration.json  random-skyline distance percentiles (scripts/calibrate_shape_index.py)
"""

import json
from pathlib import Path

import numpy as np

from app.music.calibration import Calibration
from app.music.excerpt import StreamNotes, build_excerpt
from app.music.matcher import DTW_BAND, TAU, dtw_batch
from app.music.source import MelodyMatch, SourceInfo
from app.pipeline.features import QUERY_LENGTH, count_turns, resample, znorm

INDEX_VERSION = 2
NOTE_COLUMNS = ("pitches", "onsets", "durations", "measures", "beats", "pickups")
VECTOR_DIM = 32
MIN_WINDOW_NOTES = 16
# Candidates kept after the correlation stage, and works re-ranked with DTW.
CANDIDATE_WINDOWS = 4000
RERANK_WORKS = 200
CHUNK_ROWS = 1_000_000


class ShapeIndexUnavailableError(Exception):
    pass


class ShapeIndex:
    def __init__(
        self,
        manifest: dict[str, object],
        notes: dict[str, np.ndarray],
        offsets: np.ndarray,
        windows: np.ndarray,
        vectors: np.ndarray,
        streams: list[dict[str, object]],
        calibration: Calibration | None = None,
    ) -> None:
        self.calibration = calibration
        self.manifest = manifest
        self.notes = notes
        self.pitches = notes["pitches"]
        self.offsets = offsets
        self.windows = windows
        self.vectors = vectors
        self.streams = streams

    @classmethod
    def load(cls, directory: Path) -> "ShapeIndex":
        manifest_path = directory / "manifest.json"
        if not manifest_path.exists():
            raise ShapeIndexUnavailableError(
                "shape index has not been built (scripts/build_shape_index.py)"
            )
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        if manifest.get("version") != INDEX_VERSION:
            raise ShapeIndexUnavailableError(
                f"shape index version {manifest.get('version')} != {INDEX_VERSION}; rebuild it"
            )
        streams = [
            json.loads(line)
            for line in (directory / "streams.jsonl").read_text(encoding="utf-8").splitlines()
            if line
        ]
        windows = np.load(directory / "windows.npy")
        return cls(
            manifest=manifest,
            notes={name: np.load(directory / f"{name}.npy") for name in NOTE_COLUMNS},
            offsets=np.load(directory / "offsets.npy"),
            windows=windows,
            # Memory-mapped: the OS page cache keeps it warm without a private copy.
            vectors=np.load(directory / "vectors.npy", mmap_mode="r"),
            streams=streams,
            calibration=Calibration.load(directory, len(windows)),
        )

    def info(self) -> SourceInfo:
        return SourceInfo("shape_index", len(self.streams), str(self.manifest.get("licenses")))

    def window_pitches(self, row: int) -> np.ndarray:
        stream, start, length = (int(v) for v in self.windows[row])
        base = int(self.offsets[stream]) + start
        return self.pitches[base : base + length].astype(np.float64)

    def stream_notes(self, stream: int) -> StreamNotes:
        lo, hi = int(self.offsets[stream]), int(self.offsets[stream + 1])
        return StreamNotes(**{name: self.notes[name][lo:hi] for name in NOTE_COLUMNS})

    def coarse_scores(self, queries: np.ndarray) -> np.ndarray:
        """Best stage-one correlation per heading, sweeping the mapped index once."""
        q = np.stack([znorm(resample(query, VECTOR_DIM)) for query in queries]).astype(np.float32)
        best = np.full(len(q), -np.inf)
        for start in range(0, len(self.vectors), 16_384):
            block = self.vectors[start:start + 16_384].astype(np.float32)
            scores = block @ q.T
            best = np.maximum(best, scores.max(axis=0))
        return best / VECTOR_DIM

    def match(self, query: np.ndarray, top_k: int) -> list[MelodyMatch]:
        turns = count_turns(np.asarray(query, dtype=np.float64))
        results = []
        for row, dist in self.rank(query, top_k):
            stream, start, length = (int(v) for v in self.windows[row])
            meta = self.streams[stream]
            results.append(
                MelodyMatch(
                    track_id=str(meta["id"]),
                    title=str(meta["title"]),
                    artist=str(meta["artist"]),
                    similarity=self.similarity(dist, turns),
                    melody_start=start,
                    melody_end=start + length - 1,
                    license=str(meta["license"]),
                    preview_url=meta.get("preview_url"),  # type: ignore[arg-type]
                    pitches=[int(p) for p in self.window_pitches(row)],
                    excerpt=build_excerpt(self.stream_notes(stream), start, start + length - 1),
                )
            )
        return results

    @property
    def calibrated(self) -> bool:
        return self.calibration is not None

    def similarity(self, distance: float, turns: int) -> float:
        """Calibrated: share of random skylines (same bend count) that match worse than this.

        Without a calibration file this falls back to the raw shape score exp(-d / TAU),
        which sits around 0.8 for almost any smooth curve.
        """
        if self.calibration is None:
            return float(np.exp(-distance / TAU))
        return self.calibration.similarity(distance, turns)

    def rank(self, query: np.ndarray, top_k: int) -> list[tuple[int, float]]:
        """(window row, DTW distance) of the best window per title, best first."""
        n = self.windows.shape[0]
        if n == 0:
            return []
        q = znorm(resample(np.asarray(query, dtype=np.float64), VECTOR_DIM)).astype(np.float32)

        scores = np.empty(n, dtype=np.float32)
        for a in range(0, n, CHUNK_ROWS):
            b = min(n, a + CHUNK_ROWS)
            scores[a:b] = np.asarray(self.vectors[a:b], dtype=np.float32) @ q
        keep = min(n, CANDIDATE_WINDOWS)
        candidates = np.argpartition(-scores, keep - 1)[:keep]
        candidates = candidates[np.argsort(-scores[candidates])]

        # Best window per work, and one entry per title (many arrangements of one piece).
        picked: list[int] = []
        seen: set[str] = set()
        for row in candidates:
            meta = self.streams[int(self.windows[row, 0])]
            key = str(meta.get("title_key") or meta["work_id"])
            if key in seen:
                continue
            seen.add(key)
            picked.append(int(row))
            if len(picked) >= RERANK_WORKS:
                break

        q64 = znorm(resample(np.asarray(query, dtype=np.float64), QUERY_LENGTH))
        batch = znorm(
            np.stack([resample(self.window_pitches(r), QUERY_LENGTH) for r in picked]), axis=1
        )
        dists = dtw_batch(q64, batch, DTW_BAND)
        order = np.argsort(dists)[:top_k]
        return [(picked[int(i)], float(dists[i])) for i in order]


def window_vectors(
    pitches: np.ndarray, lengths: tuple[int, ...], min_turns: int, min_swing: float = 2.0
) -> tuple[np.ndarray, np.ndarray]:
    """Cut one melody into windows; drop near-flat / featureless and duplicate windows.

    Returns (windows (K, 2) = start, length; vectors (K, VECTOR_DIM) float16).
    Shared by the build script and the tests so both index the same way.
    """
    from app.pipeline.features import count_turns

    starts: list[tuple[int, int]] = []
    vecs: list[np.ndarray] = []
    seen: set[bytes] = set()
    p = pitches.astype(np.float64)
    for length in lengths:
        if length < MIN_WINDOW_NOTES or length > p.size:
            continue
        for start in range(0, p.size - length + 1, max(1, length // 2)):
            w = p[start : start + length]
            if w.std() < 1.0 or count_turns(w, min_swing=min_swing) < min_turns:
                continue
            v = znorm(resample(w, VECTOR_DIM))
            key = np.round(v * 4).astype(np.int8).tobytes()
            if key in seen:
                continue
            seen.add(key)
            starts.append((start, length))
            vecs.append(v)
    if not vecs:
        return np.zeros((0, 2), dtype=np.int32), np.zeros((0, VECTOR_DIM), dtype=np.float16)
    return np.asarray(starts, dtype=np.int32), np.asarray(vecs, dtype=np.float16)
