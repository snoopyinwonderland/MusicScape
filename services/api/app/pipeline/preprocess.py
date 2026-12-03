"""Decode, orient, and downscale the uploaded photo."""

import io
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageOps

DEFAULT_HFOV_DEG = 66.0  # typical phone main camera (~26 mm equiv.)


@dataclass
class PreparedImage:
    rgb: np.ndarray  # H x W x 3, uint8
    hfov_deg: float
    exif_focal_35mm: float | None


def load_image(data: bytes, max_side: int, hfov_hint: float | None) -> PreparedImage:
    original = Image.open(io.BytesIO(data))
    focal_35 = _exif_focal_35mm(original)
    img: Image.Image = ImageOps.exif_transpose(original).convert("RGB")

    img.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    rgb = np.asarray(img, dtype=np.uint8)

    hfov = hfov_hint or (_hfov_from_focal_35(focal_35) if focal_35 else DEFAULT_HFOV_DEG)
    # TODO(codex): level the horizon using roll_deg (rotate) before contour extraction.
    # TODO(codex): HEIC support (pillow-heif) and EXIF GPS fallback when the client sends none.
    return PreparedImage(rgb=rgb, hfov_deg=hfov, exif_focal_35mm=focal_35)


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
