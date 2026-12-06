"""Decode, orient, and downscale the uploaded photo."""

import base64
import io
import math
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageOps
from pillow_heif import register_heif_opener

register_heif_opener()

DEFAULT_HFOV_DEG = 66.0  # typical phone main camera (~26 mm equiv.)


@dataclass
class PreparedImage:
    rgb: np.ndarray  # H x W x 3, uint8
    hfov_deg: float
    exif_focal_35mm: float | None


def load_image(
    data: bytes, max_side: int, hfov_hint: float | None, roll_deg: float | None = None
) -> PreparedImage:
    with Image.open(io.BytesIO(data)) as original:
        focal_35 = _exif_focal_35mm(original)
        img = ImageOps.exif_transpose(original).convert("RGB")
    img.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    if hfov_hint:
        hfov = hfov_hint
    else:
        # Both the default and the 35 mm-equivalent focal length describe the sensor's long side.
        # A portrait frame's width is its short side (camera page frames carry no EXIF either).
        long_side = _hfov_from_focal_35(focal_35) if focal_35 else DEFAULT_HFOV_DEG
        hfov = _span_fov(long_side, img.width / max(img.width, img.height))
    if roll_deg:
        original_width = img.width
        img = _level_frame(img, roll_deg)
        hfov = _span_fov(hfov, img.width / original_width)
    return PreparedImage(np.asarray(img), hfov, focal_35)


def _span_fov(fov_deg: float, fraction: float) -> float:
    """Field of view of a centered span `fraction` as wide as one that sees `fov_deg`."""
    return math.degrees(2 * math.atan(math.tan(math.radians(fov_deg) / 2) * fraction))


def _level_frame(img: Image.Image, roll_deg: float) -> Image.Image:
    """Undo a clockwise slope in the displayed photo, retaining a centered valid crop."""
    angle = math.remainder(roll_deg, 360)
    quarter_turns = round(angle / 90)
    if quarter_turns:
        img = img.rotate(90 * quarter_turns, expand=True)
    residual = math.radians(angle - 90 * quarter_turns)
    if not residual:
        return img
    w, h = img.size
    c, s = math.cos(residual), math.sin(residual)
    # Project the four crop corners back into the source; both spans must fit.
    scale = min(w / (w * c + h * abs(s)), h / (w * abs(s) + h * c))
    cw, ch = max(1, int(w * scale)), max(1, int(h * scale))
    inverse = (c, -s, (w - cw * c + ch * s) / 2, s, c, (h - cw * s - ch * c) / 2)
    return img.transform((cw, ch), Image.Transform.AFFINE, inverse, Image.Resampling.BICUBIC)


def preview_data_url(rgb: np.ndarray) -> str:
    """Encode only the prepared pixels for the response, without source metadata."""
    buf = io.BytesIO()
    Image.fromarray(rgb).save(buf, format="JPEG", quality=85)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def _exif_focal_35mm(img: Image.Image) -> float | None:
    try:
        exif = img.getexif().get_ifd(0x8769)  # Exif IFD
        value = exif.get(0xA405)  # FocalLengthIn35mmFilm
        return float(value) if value else None
    except Exception:
        return None


def _hfov_from_focal_35(focal_35: float) -> float:
    # 36 mm sensor width in 35 mm-equivalent terms. Assumes landscape orientation.
    return float(np.degrees(2 * np.arctan(36.0 / (2 * focal_35))))
