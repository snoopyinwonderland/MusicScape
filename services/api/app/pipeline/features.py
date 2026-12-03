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


def contour_to_query(fused: np.ndarray) -> np.ndarray:
    """Skyline (left→right) becomes a melody-like curve (time→pitch)."""
    # TODO(codex): optional quantization to a scale and peak emphasis (summits as accents).
    return znorm(resample(smooth(fused, 1), QUERY_LENGTH))
