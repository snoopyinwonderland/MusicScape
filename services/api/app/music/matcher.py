"""Match a skyline query curve against melody curves.

For each track, slide windows of several lengths over the melody, resample each window to the
query length, z-normalize (key-invariant), and compute banded DTW (tempo-tolerant) against the
query. The best window per track gives its distance; similarity = exp(-distance / TAU).
"""

from dataclasses import dataclass

import numpy as np

from app.music.catalog import SAMPLES_PER_BEAT, MelodyCatalog, Track
from app.pipeline.features import QUERY_LENGTH, resample, znorm

WINDOW_BEATS = (4, 6, 8, 12, 16)
STRIDE_SAMPLES = SAMPLES_PER_BEAT // 2
DTW_BAND = QUERY_LENGTH // 8
# Calibration: mean |Δ| of z-normalized curves. 0 → 100 %, ~0.35 → 50 %.
# TODO(codex): calibrate TAU on a labeled set so percentages mean something to users.
TAU = 0.5


@dataclass
class TrackScore:
    track: Track
    similarity: float
    distance: float
    melody_start: int  # note index
    melody_end: int  # note index (inclusive)


def match(query: np.ndarray, catalog: MelodyCatalog, top_k: int) -> list[TrackScore]:
    q = znorm(resample(query, QUERY_LENGTH))
    scores = [s for t in catalog.tracks if (s := _score_track(q, t)) is not None]
    scores.sort(key=lambda s: s.similarity, reverse=True)
    return scores[:top_k]


def track_windows(track: Track) -> tuple[list[np.ndarray], list[tuple[int, int]]]:
    curve = track.curve
    windows: list[np.ndarray] = []
    spans: list[tuple[int, int]] = []
    for beats in WINDOW_BEATS:
        length = beats * SAMPLES_PER_BEAT
        if length > curve.size:
            length = curve.size
        for start in range(0, curve.size - length + 1, STRIDE_SAMPLES):
            windows.append(resample(curve[start : start + length], QUERY_LENGTH))
            spans.append((start, start + length - 1))
        if length == curve.size:
            break
    return windows, spans


def _score_track(q: np.ndarray, track: Track) -> TrackScore | None:
    windows, spans = track_windows(track)
    if not windows:
        return None

    batch = znorm(np.stack(windows), axis=1)
    dists = dtw_batch(q, batch, DTW_BAND)
    best = int(np.argmin(dists))
    start, end = spans[best]
    dist = float(dists[best])
    return TrackScore(
        track=track,
        similarity=float(np.exp(-dist / TAU)),
        distance=dist,
        melody_start=int(track.note_index[start]),
        melody_end=int(track.note_index[end]),
    )


def dtw_batch(q: np.ndarray, candidates: np.ndarray, band: int) -> np.ndarray:
    """Sakoe–Chiba banded DTW of `q` (M,) against each row of `candidates` (W, M).

    Returns the accumulated |Δ| cost divided by M. Vectorized over W.
    TODO(codex): numba / C implementation or an LB_Keogh prefilter for large catalogs.
    """
    w, m = candidates.shape
    acc = np.full((w, m + 1, m + 1), np.inf)
    acc[:, 0, 0] = 0.0
    for i in range(1, m + 1):
        lo, hi = max(1, i - band), min(m, i + band)
        for j in range(lo, hi + 1):
            cost = np.abs(q[i - 1] - candidates[:, j - 1])
            prev = np.minimum(np.minimum(acc[:, i - 1, j], acc[:, i, j - 1]), acc[:, i - 1, j - 1])
            acc[:, i, j] = cost + prev
    return acc[:, m, m] / m
