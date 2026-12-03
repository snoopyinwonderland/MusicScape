"""Reference horizon from DEM tiles (+ buildings in cities).

Data sources (download into `settings.dem_dir`, never commit them):
  - Copernicus GLO-30 DEM (30 m, global, free) — terrain only.
  - Korea: NGII 5 m DEM / DSM where licensing allows.
  - Cities: a DSM (surface model, includes buildings) works far better than a DEM.
    Otherwise extrude OSM building footprints (`buildings.py`).
"""

from pathlib import Path

import numpy as np

from app.pipeline.reference.buildings import add_buildings
from app.pipeline.reference.horizon import EYE_HEIGHT_M, ElevationSampler, compute_horizon
from app.schemas import CaptureMeta


class DemReferenceProvider:
    def __init__(self, dem_dir: Path) -> None:
        self.dem_dir = dem_dir

    def horizon_profile(self, meta: CaptureMeta, azimuths_deg: np.ndarray) -> np.ndarray | None:
        if meta.heading_deg is None:
            return None

        sampler = self._sampler()
        ground = float(sampler(np.array([[meta.lat]]), np.array([[meta.lon]]))[0, 0])
        if np.isnan(ground):
            return None
        # GPS altitude is often off by 10–30 m; prefer DEM ground + eye height.
        observer = ground + EYE_HEIGHT_M

        terrain = compute_horizon(sampler, meta.lat, meta.lon, observer, azimuths_deg)
        return add_buildings(terrain, meta, azimuths_deg, observer)

    def _sampler(self) -> ElevationSampler:
        """Return an ElevationSampler backed by GeoTIFF tiles in `self.dem_dir`.

        TODO(codex):
          - Index tiles by bounding box (rasterio, `uv sync --extra geo`).
          - Bilinear sampling, NaN for nodata / outside coverage.
          - Cache open datasets; this is called once per request with ~A×D points.
        """
        raise NotImplementedError("DEM tile sampling is not implemented yet")
