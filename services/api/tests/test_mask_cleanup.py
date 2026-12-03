import numpy as np

from app.pipeline.mask_cleanup import clean_sky


def test_top_connected_sky_and_enclosed_holes():
    sky = np.zeros((100, 80), dtype=bool)
    sky[:50] = True
    sky[10:13, 25:28] = False
    sky[20:30, 35:45] = False
    sky[70:90, 10:40] = True
    cleaned = clean_sky(sky, 1)
    assert cleaned[11, 26]
    assert not cleaned[25, 40]
    assert not cleaned[80, 20]
    assert not sky[11, 26]


def test_close_thin_wire_and_antenna_preserving_wider_spire():
    sky = np.zeros((90, 120), dtype=bool)
    sky[:55] = True
    sky[12] = False
    sky[25:55, 20:22] = False
    sky[25:55, 60:63] = False
    cleaned = clean_sky(sky, 3)
    assert cleaned[12].all()
    assert cleaned[25:55, 20:22].all()
    assert not cleaned[25:55, 60:63].any()
    assert clean_sky(sky, 4)[25:55, 60:63].all()
