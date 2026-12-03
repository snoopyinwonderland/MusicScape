"""Classify sky pixels in the prepared RGB frame."""

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from functools import lru_cache
from threading import Lock
from typing import Protocol

import numpy as np

from app.config import DEFAULT_SEGMENTATION_MODEL


@dataclass
class SegmentationResult:
    sky_mask: np.ndarray  # H x W bool, True = sky
    dynamic_mask: np.ndarray  # Reserved for protocol compatibility; always false.
    model_unavailable: bool = False


class Segmenter(Protocol):
    def segment(self, rgb: np.ndarray) -> SegmentationResult: ...


class HeuristicSegmenter:
    """Dependency-free baseline: scan each column from the top until a strong edge.

    Good enough for clear skies over mountains/towers; fails on overcast/white skies, wires,
    especially with low-contrast boundaries.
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


def sky_label_id(labels: Mapping[int, str]) -> int:
    for class_id, label in labels.items():
        if label.strip().casefold() == "sky":
            return int(class_id)
    raise ValueError("Model has no sky label")


def _load_predictor(model_id: str, device: str) -> Callable[[np.ndarray], np.ndarray]:
    import torch
    from transformers import AutoImageProcessor, AutoModelForSemanticSegmentation

    processor = AutoImageProcessor.from_pretrained(model_id)
    model = AutoModelForSemanticSegmentation.from_pretrained(model_id).to(device).eval()
    sky_id = sky_label_id(model.config.id2label)

    def predict(rgb: np.ndarray) -> np.ndarray:
        inputs = processor(images=rgb, return_tensors="pt").to(device)
        with torch.inference_mode():
            logits = model(**inputs).logits
            # Streaming argmax avoids allocating C x H x W scores at camera resolution.
            best_score = best_label = None
            for start in range(0, logits.shape[1], 8):
                scores = torch.nn.functional.interpolate(
                    logits[:, start:start + 8], size=rgb.shape[:2],
                    mode="bilinear", align_corners=False,
                )
                score, label = scores[0].max(dim=0)
                if best_score is None:
                    best_score, best_label = score, label
                else:
                    assert best_label is not None
                    better = score > best_score
                    best_label = torch.where(better, label + start, best_label)
                    best_score = torch.maximum(score, best_score)
            assert best_label is not None
            return best_label.cpu().numpy() == sky_id
    return predict


@lru_cache(maxsize=4)
def _predictor(model_id: str, device: str) -> Callable[[np.ndarray], np.ndarray] | None:
    try:
        return _load_predictor(model_id, device)
    except Exception:
        # Includes absent extras, offline checkpoints and unavailable devices.
        return None


_load_lock = Lock()


class SemanticSegmenter:
    def __init__(self, model_id: str = DEFAULT_SEGMENTATION_MODEL, device: str = "cpu") -> None:
        self.model_id = model_id
        self.device = device

    def segment(self, rgb: np.ndarray) -> SegmentationResult:
        with _load_lock:
            predict = _predictor(self.model_id, self.device)
        if predict is None:
            result = HeuristicSegmenter().segment(rgb)
            result.model_unavailable = True
            return result
        sky = predict(rgb)
        return SegmentationResult(sky, np.zeros_like(sky))


def get_segmenter(
    name: str, model_id: str = DEFAULT_SEGMENTATION_MODEL, device: str = "cpu"
) -> Segmenter:
    if name == "heuristic":
        return HeuristicSegmenter()
    if name == "semantic":
        return SemanticSegmenter(model_id, device)
    raise ValueError(f"Unknown segmenter: {name}")


def _box_blur_vertical(img: np.ndarray, radius: int) -> np.ndarray:
    if radius <= 0:
        return img
    k = 2 * radius + 1
    padded = np.pad(img, ((radius, radius), (0, 0)), mode="edge")
    csum = np.cumsum(padded, axis=0, dtype=np.float64)
    csum = np.vstack([np.zeros((1, img.shape[1])), csum])
    return ((csum[k:] - csum[:-k]) / k).astype(np.float32)
