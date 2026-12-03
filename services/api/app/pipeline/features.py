"""Shared contour → matchable sequence transforms (used for both skylines and melodies)."""

import numpy as np

QUERY_LENGTH = 64


def resample(seq: np.ndarray, length: int) -> np.ndarray:
    if seq.size == length:
        return seq.astype(np.float64)
    src = np.linspace(0, 1, seq.size)
    dst = np.linspace(0, 1, length)
    return np.interp(dst, src, seq)


def znorm(seq: np.ndarray, axis: int = -1) -> np.ndarray:
    """Pitch-shift / amplitude invariance: zero mean, unit variance (flat → all zeros)."""
    mean = seq.mean(axis=axis, keepdims=True)
    std = seq.std(axis=axis, keepdims=True)
    return np.where(std > 1e-9, (seq - mean) / np.where(std > 1e-9, std, 1), 0.0)


def smooth(seq: np.ndarray, radius: int = 1) -> np.ndarray:
    if radius <= 0 or seq.size < 2 * radius + 1:
        return seq
    kernel = np.ones(2 * radius + 1) / (2 * radius + 1)
    padded = np.pad(seq, radius, mode="edge")
    return np.convolve(padded, kernel, mode="valid")


def count_turns(seq: np.ndarray, min_swing_fraction: float = 0.15, min_swing: float = 0.0) -> int:
    """Number of significant direction changes (zigzag filter).

    A move only counts once it reverses by at least `max(range × min_swing_fraction, min_swing)`,
    so jitter is ignored. One hump (up then down) = 1 turn; a W shape = 3.
    """
    seq = np.asarray(seq, dtype=np.float64)
    if seq.size < 3:
        return 0
    threshold = max(float(seq.max() - seq.min()) * min_swing_fraction, min_swing)
    if threshold <= 0:
        return 0
    low = high = extreme = float(seq[0])
    direction = 0
    turns = 0
    for v in seq[1:]:
        if direction == 0:
            low, high = min(low, v), max(high, v)
            if v - low >= threshold:
                direction, extreme = 1, v
            elif high - v >= threshold:
                direction, extreme = -1, v
        elif direction == 1:
            if v > extreme:
                extreme = v
            elif extreme - v >= threshold:
                direction, extreme, turns = -1, v, turns + 1
        else:
            if v < extreme:
                extreme = v
            elif v - extreme >= threshold:
                direction, extreme, turns = 1, v, turns + 1
    return turns


def contour_to_query(fused: np.ndarray) -> np.ndarray:
    """Skyline (left→right) becomes a melody-like curve (time→pitch)."""
    # TODO(codex): optional quantization to a scale and peak emphasis (summits as accents).
    return znorm(resample(smooth(fused, 1), QUERY_LENGTH))
