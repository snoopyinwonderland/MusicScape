"""Vectorized bilinear reads from local rasters, in priority order."""

from collections import OrderedDict
from dataclasses import dataclass
from pathlib import Path
from threading import Lock
from typing import TYPE_CHECKING

import numpy as np

if TYPE_CHECKING:
    from pyproj import Transformer
    from rasterio.io import DatasetReader


@dataclass
class Tile:
    path: Path
    bounds: tuple[float, float, float, float]
    project: "Transformer | None"


class TileSampler:
    def __init__(self, directories: list[Path]) -> None:
        import rasterio
        from pyproj import Transformer
        from rasterio.warp import transform_bounds

        self.tiles: list[Tile] = []
        self.datasets: OrderedDict[Path, DatasetReader] = OrderedDict()
        self.lock = Lock()
        for directory in directories:
            for path in sorted(directory.glob("*.tif*")):
                if path.suffix.lower() not in {".tif", ".tiff"}:
                    continue
                with rasterio.open(path) as ds:
                    bounds = transform_bounds(ds.crs, "EPSG:4326", *ds.bounds)
                    project = (
                        None
                        if ds.crs.to_epsg() == 4326
                        else Transformer.from_crs("EPSG:4326", ds.crs, always_xy=True)
                    )
                    self.tiles.append(Tile(path, bounds, project))

    def __call__(self, lat: np.ndarray, lon: np.ndarray) -> np.ndarray:
        import rasterio

        result = np.full(lat.shape, np.nan)
        if not result.size:
            return result
        left, right = np.min(lon), np.max(lon)
        bottom, top = np.min(lat), np.max(lat)
        for tile in self.tiles:
            west, south, east, north = tile.bounds
            if west > right or east < left or south > top or north < bottom:
                continue
            mask = (
                np.isnan(result) & (lon >= west) & (lon <= east) & (lat >= south) & (lat <= north)
            )
            if not mask.any():
                continue
            x, y = lon[mask], lat[mask]
            if tile.project:
                x, y = tile.project.transform(x, y)
            # A GDAL handle cannot be concurrently read or evicted during a read.
            with self.lock:
                ds = self.datasets.get(tile.path)
                if ds is None:
                    ds = rasterio.open(tile.path)
                    self.datasets[tile.path] = ds
                    if len(self.datasets) > 8:
                        self.datasets.popitem(last=False)[1].close()
                self.datasets.move_to_end(tile.path)
                result[mask] = _interpolate(ds, x, y)
        return result


def _interpolate(ds: "DatasetReader", x: np.ndarray, y: np.ndarray) -> np.ndarray:
    from rasterio.windows import Window

    inverse = ~ds.transform
    col = inverse.a * x + inverse.b * y + inverse.c
    row = inverse.d * x + inverse.e * y + inverse.f
    inside = (col >= 0) & (col < ds.width) & (row >= 0) & (row < ds.height)
    out = np.full(x.shape, np.nan)
    if not inside.any():
        return out
    # The transform is pixel-corner based; measured heights live at pixel centers.
    c = np.clip(col[inside] - 0.5, 0, ds.width - 1)
    r = np.clip(row[inside] - 0.5, 0, ds.height - 1)
    c0, r0 = c.astype(int), r.astype(int)
    c1, r1 = np.minimum(c0 + 1, ds.width - 1), np.minimum(r0 + 1, ds.height - 1)
    left, top = c0.min(), r0.min()
    window = Window(left, top, c1.max() - left + 1, r1.max() - top + 1)
    block = ds.read(1, window=window, masked=True, out_dtype="float32").filled(np.nan)
    dc, dr = c - c0, r - r0
    total = np.zeros(c.size)
    for rows, wy in ((r0, 1 - dr), (r1, dr)):
        for cols, wx in ((c0, 1 - dc), (c1, dc)):
            weight = wx * wy
            total += np.where(weight > 0, weight * block[rows - top, cols - left], 0)
    out[inside] = total
    return out
