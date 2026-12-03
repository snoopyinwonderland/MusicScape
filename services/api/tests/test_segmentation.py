import os
from unittest.mock import Mock

import numpy as np
import pytest

from app.pipeline import segmentation as module
from app.pipeline.segmentation import SemanticSegmenter


def test_label_mapping_and_empty_reserved_mask(monkeypatch):
    labels = {0: "road", 1: "wall", 7: " Sky "}
    classes = np.array([[7, 1], [0, 7]])
    def predict(rgb):
        return classes == module.sky_label_id(labels)

    monkeypatch.setattr(module, "_predictor", lambda *args: predict)
    seg = SemanticSegmenter().segment(np.zeros((2, 2, 3), dtype=np.uint8))
    np.testing.assert_array_equal(seg.sky_mask, [[True, False], [False, True]])
    assert not seg.dynamic_mask.any()


def test_failed_load_is_cached(monkeypatch):
    loader = Mock(side_effect=OSError("offline"))
    monkeypatch.setattr(module, "_load_predictor", loader)
    rgb = np.zeros((12, 16, 3), dtype=np.uint8)
    for _ in range(2):
        seg = SemanticSegmenter("missing-test-model").segment(rgb)
        assert seg.model_unavailable
        assert not seg.dynamic_mask.any()
    loader.assert_called_once()


@pytest.mark.model
@pytest.mark.skipif(os.getenv("SOUNDSCAPE_RUN_MODEL_TESTS") != "1", reason="opt-in model test")
def test_real_model_output():
    rgb = np.zeros((63, 95, 3), dtype=np.uint8)
    seg = SemanticSegmenter().segment(rgb)
    assert not seg.model_unavailable
    assert seg.sky_mask.shape == rgb.shape[:2]
    assert seg.sky_mask.dtype == np.bool_
