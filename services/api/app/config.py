from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

SERVICE_ROOT = Path(__file__).resolve().parent.parent


DEFAULT_SEGMENTATION_MODEL = "openmmlab/upernet-convnext-tiny"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="SOUNDSCAPE_", env_file=".env", extra="ignore")

    cors_origins: list[str] = ["http://localhost:3000"]

    # Number of columns the skyline is resampled to. Every contour in the system has this length.
    contour_samples: int = 128
    max_image_side: int = 1600
    skyline_min_width_px: int = Field(default=3, ge=1, le=63)

    segmenter: Literal["heuristic", "semantic"] = "semantic"
    segmentation_model: str = DEFAULT_SEGMENTATION_MODEL
    device: str = "cpu"
    reference_provider: Literal["none", "dem"] = "none"
    dem_dir: Path = SERVICE_ROOT / "data" / "dem"

    melody_catalog_path: Path = SERVICE_ROOT / "data" / "melodies" / "sample_catalog.json"
    top_k: int = 5


@lru_cache
def get_settings() -> Settings:
    return Settings()
