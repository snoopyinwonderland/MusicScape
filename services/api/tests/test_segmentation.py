import os
import sys
from unittest.mock import MagicMock, Mock

import numpy as np
import pytest

from app.pipeline import segmentation as module
from app.pipeline.segmentation import SemanticSegmenter


def test_label_mapping_and_empty_reserved_mask(monkeypatch):
    torch, transformers = MagicMock(), MagicMock()
    monkeypatch.setitem(sys.modules, "torch", torch)
    monkeypatch.setitem(sys.modules, "transformers", transformers)
    model = transformers.AutoModelForSemanticSegmentation.from_pretrained().to().eval()
    model.config.id2label = {0: "road", 1: "wall", 7: " Sky "}
    model.return_value.logits.shape = (1, 8, 1, 1)
    predicted = Mock()
    predicted.cpu().numpy.return_value = np.array([[7, 1], [0, 7]])
    resize = torch.nn.functional.interpolate
    resize.return_value[0].max.return_value = (Mock(), predicted)
    seg = SemanticSegmenter("fake-ade20k-map").segment(np.zeros((2, 2, 3), dtype=np.uint8))
    assert not seg.model_unavailable
    assert resize.call_args.kwargs["size"] == (2, 2)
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
@pytest.mark.skipif(os.getenv("MUSICSCAPE_RUN_MODEL_TESTS") != "1", reason="opt-in model test")
def test_real_model_output():
    rgb = np.zeros((63, 95, 3), dtype=np.uint8)
    seg = SemanticSegmenter().segment(rgb)
    assert not seg.model_unavailable
    assert seg.sky_mask.shape == rgb.shape[:2]
    assert seg.sky_mask.dtype == np.bool_
