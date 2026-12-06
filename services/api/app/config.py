from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

SERVICE_ROOT = Path(__file__).resolve().parent.parent


DEFAULT_SEGMENTATION_MODEL = "openmmlab/upernet-convnext-tiny"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="MUSICSCAPE_", env_file=".env", extra="ignore")

    # The dev server, and the phone page on GitHub Pages (scripts/phone.ps1 tunnels to this API).
    cors_origins: list[str] = ["http://localhost:3000", "https://snoopyinwonderland.github.io"]

    # Number of columns the skyline is resampled to. Every contour in the system has this length.
    contour_samples: int = 128
    max_image_side: int = 1600
    skyline_min_width_px: int = Field(default=3, ge=1, le=63)
    # Opt-in thin spike removal (CaptureMeta.remove_thin_spikes): peaks narrower than this fraction
    # of the frame width that rise at least `spike_min_rise` of its height become unreliable.
    spike_max_width_fraction: float = Field(default=0.025, gt=0, le=0.2)
    spike_min_rise: float = Field(default=0.02, gt=0, le=1)

    segmenter: Literal["heuristic", "semantic"] = "semantic"
    segmentation_model: str = DEFAULT_SEGMENTATION_MODEL
    device: str = "cpu"
    reference_provider: Literal["none", "dem"] = "none"
    dem_dir: Path = SERVICE_ROOT / "data" / "dem"

    ground_dem_dir: Path | None = None
    ground_radius_m: float = Field(default=60, gt=0, le=500)
    preferred_dem_dir: Path | None = None
    horizon_max_distance_m: float = Field(default=50_000, gt=0, le=200_000)
    buildings_db: Path = SERVICE_ROOT / "data/buildings/footprints.sqlite"
    building_radius_m: float = Field(default=3_000, gt=0, le=20_000)

    # "shape_index" = melodies built from MusicSearch (scripts/build_shape_index.py);
    # falls back to the bundled sample catalog with a warning when the index is missing.
    melody_source: Literal["sample", "shape_index"] = "shape_index"
    shape_index_dir: Path = SERVICE_ROOT / "data" / "shape-index"
    melody_catalog_path: Path = SERVICE_ROOT / "data" / "melodies" / "sample_catalog.json"
    top_k: int = 5

    # Length limits: short or nearly featureless contours match almost every melody.
    # Valid skyline (detected or drawn) must cover this fraction of the frame width...
    min_query_span: float = Field(default=0.4, ge=0, le=1)
    # ...and have at least this many significant direction changes (see features.count_turns).
    min_query_turns: int = Field(default=2, ge=0)


@lru_cache
def get_settings() -> Settings:
    return Settings()
