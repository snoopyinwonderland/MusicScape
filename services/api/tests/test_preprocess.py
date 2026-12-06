import base64
import io

import numpy as np
import pytest
from PIL import Image

from app.pipeline.preprocess import load_image, preview_data_url


def encode(image, fmt):
    stream = io.BytesIO()
    image.save(stream, format=fmt)
    return stream.getvalue()


@pytest.mark.parametrize("angle", [-14, 14])
def test_level_frame_flattens_roll_and_crops_corners(angle):
    h, w = 120, 200
    ridge = h / 2 + (np.arange(w) - w / 2) * np.tan(np.radians(angle))
    pixels = np.where(np.arange(h)[:, None] < ridge, 220, 60).astype("uint8")
    prepared = load_image(encode(Image.fromarray(pixels), "PNG"), 500, 65, angle)
    frame = prepared.rgb[:, :, 0]
    assert frame.min() > 0 and frame.shape[1] < w
    assert np.ptp((frame < 140).argmax(axis=0)) <= 2
    assert prepared.hfov_deg < 65
    preview = preview_data_url(prepared.rgb).split(",")[1]
    with Image.open(io.BytesIO(base64.b64decode(preview))) as image:
        assert image.size == frame.shape[::-1]


@pytest.mark.parametrize(("size", "expected"), [((400, 300), 66.0), ((300, 400), 51.9)])
def test_default_field_of_view_follows_the_long_side(size, expected):
    # A portrait frame (e.g. from the in-page camera, no EXIF) sees less across than landscape.
    frame = load_image(encode(Image.new("RGB", size, "white"), "PNG"), 500, None)
    assert frame.hfov_deg == pytest.approx(expected, abs=0.1)


def test_field_of_view_hint_is_taken_as_given():
    frame = load_image(encode(Image.new("RGB", (300, 400), "white"), "PNG"), 500, 40)
    assert frame.hfov_deg == 40


def test_heic_decode_and_quarter_turn():
    img = Image.new("RGB", (64, 40), "white")
    frame = load_image(encode(img, "HEIF"), 500, 65, 90)
    assert frame.rgb.shape == (64, 40, 3)
    assert frame.rgb.min() > 245
