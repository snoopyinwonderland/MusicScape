"""Sky / moving-object segmentation.

The skyline is the lower boundary of the sky. Moving things (people, cars, birds, cranes swinging,
etc.) must not shape it, so segmenters also return a `dynamic_mask`; skyline columns that touch it
are dropped and later filled from the GPS reference horizon.
"""

from dataclasses import dataclass
from typing import Protocol

import numpy as np


@dataclass
class SegmentationResult:
    sky_mask: np.ndarray  # H x W bool, True = sky
    dynamic_mask: np.ndarray  # H x W bool, True = moving / transient object


class Segmenter(Protocol):
    def segment(self, rgb: np.ndarray) -> SegmentationResult: ...


class HeuristicSegmenter:
    """Dependency-free baseline: scan each column from the top until a strong edge.

    Good enough for clear skies over mountains/towers; fails on overcast/white skies, wires,
    and has no notion of moving objects. Replace with `SegformerSegmenter` for real use.
    """

    def __init__(self, edge_threshold: float = 0.08, smooth_px: int = 1) -> None:
        self.edge_threshold = edge_threshold
        self.smooth_px = smooth_px

    def segment(self, rgb: np.ndarray) -> SegmentationResult:
        gray = rgb.astype(np.float32).mean(axis=2) / 255.0
        gray = _box_blur_vertical(gray, self.smooth_px)
        # Vertical gradient magnitude; sky→ground transitions are strong here.
        grad = np.abs(np.diff(gray, axis=0, prepend=gray[:1]))

        h, w = gray.shape
        strong = grad > self.edge_threshold
        # Ignore the very top rows (vignetting / lens flare).
        strong[: max(1, h // 100)] = False
        first_edge = np.where(strong.any(axis=0), strong.argmax(axis=0), h)

        rows = np.arange(h)[:, None]
        sky = rows < first_edge[None, :]
        return SegmentationResult(sky_mask=sky, dynamic_mask=np.zeros((h, w), dtype=bool))


class SegformerSegmenter:
    """Semantic segmentation (e.g. SegFormer / Mask2Former trained on ADE20K or Cityscapes).

    TODO(codex):
      - Load model lazily (`transformers` extra: `uv sync --extra ml`), cache on first use.
      - sky_mask = class "sky".
      - dynamic_mask = union of person, rider, car, truck, bus, train, motorcycle, bicycle,
        boat, airplane, bird, animal, flag, crane(?) — see DYNAMIC_CLASSES and tune.
      - Clouds belong to sky; trees are static but noisy → consider a separate "soft" mask.
    """

    DYNAMIC_CLASSES = (
        "person", "rider", "car", "truck", "bus", "train", "motorcycle", "bicycle",
        "boat", "airplane", "bird", "animal", "flag", "balloon",
    )

    def segment(self, rgb: np.ndarray) -> SegmentationResult:
        raise NotImplementedError("SegformerSegmenter is not implemented yet")


def get_segmenter(name: str) -> Segmenter:
    if name == "heuristic":
        return HeuristicSegmenter()
    if name == "segformer":
        return SegformerSegmenter()
    raise ValueError(f"Unknown segmenter: {name}")


def _box_blur_vertical(img: np.ndarray, radius: int) -> np.ndarray:
    if radius <= 0:
        return img
    k = 2 * radius + 1
    padded = np.pad(img, ((radius, radius), (0, 0)), mode="edge")
    csum = np.cumsum(padded, axis=0, dtype=np.float64)
    csum = np.vstack([np.zeros((1, img.shape[1])), csum])
    return ((csum[k:] - csum[:-k]) / k).astype(np.float32)
