from unittest.mock import Mock

import numpy as np
import pytest

from app.config import Settings
from app.pipeline.reference.dem import DemReferenceProvider, get_dem_provider
from app.pipeline.reference.ground import ground_heights
from app.pipeline.reference.horizon import EARTH_RADIUS_M, compute_horizon
from app.schemas import CaptureMeta

ORIGIN = CaptureMeta(lat=0, lon=0, heading_deg=0)
NORTH = np.array([0.0])


def canopy(lat, lon):
    distance = np.radians(np.hypot(lat, lon)) * EARTH_RADIUS_M
    return np.where((distance < 5) | ((distance >= 25) & (distance <= 65)), 15.0, 0.0)


def test_ground_observer_keeps_near_canopy(tmp_path, monkeypatch):
    provider = DemReferenceProvider(tmp_path)
    monkeypatch.setattr(provider, "_sampler", lambda: canopy)
    provider.__dict__["ground_tiles"] = lambda lat, lon: np.zeros_like(lat)
    result = provider.horizon_profile(ORIGIN, NORTH)
    assert result.ground_source == "dtm" and result.warnings == ()
    assert result.angles[0] == pytest.approx(np.degrees(np.arctan2(15 - 1.6, 30)), abs=0.01)
    assert compute_horizon(canopy, 0, 0, 16.6, NORTH)[0] < 0


def test_partial_dtm_then_neighborhood_then_center():
    lat = np.array([0.0, 1.0, 2.0])
    lon = np.zeros(3)

    def dtm(y, x):
        return np.where(y == 0, 7.0, np.nan)

    def surface(y, x):
        near_road = y < 1.5
        center = (x == 0) & (y == np.round(y))
        return np.where(center, 15.0, np.where(near_road, 2.0, np.nan))

    heights, sources = ground_heights(lat, lon, surface, dtm, 60)
    np.testing.assert_array_equal(heights, [7, 2, 15])
    assert list(sources) == ["dtm", "surface_min", "surface"]
    assert get_dem_provider(Settings(ground_radius_m=60)) is not get_dem_provider(
        Settings(ground_radius_m=30)
    )
    assert get_dem_provider(Settings(ground_dem_dir="terrain")) is not get_dem_provider(Settings())


def test_roof_already_in_surface_and_observer_inside(tmp_path, monkeypatch):
    shapely = pytest.importorskip("shapely")
    from scripts.fetch_buildings import build, feature

    footprint = shapely.box(-0.00015, 0.0008, 0.00015, 0.0012)
    origin_box = shapely.box(-0.00002, -0.00002, 0.00002, 0.00002)
    db = tmp_path / "roofs.sqlite"
    build(db, [feature("osm", footprint, 20, None), feature("osm", origin_box, 100, None)])
    provider = DemReferenceProvider(tmp_path, buildings_db=db)

    def surface(y, x):
        return np.where((y >= 0.0008) & (y <= 0.0012) & (abs(x) <= 0.00015), 20.0, 0.0)

    monkeypatch.setattr(provider, "_sampler", lambda: surface)
    expected = np.degrees(np.arctan2(20 - 1.6, np.radians(0.0008) * EARTH_RADIUS_M))
    for ground, source in [
        (Mock(side_effect=lambda y, x: np.zeros_like(y)), "dtm"),
        (None, "surface_min"),
    ]:
        provider.__dict__["ground_tiles"] = ground
        result = provider.horizon_profile(ORIGIN, NORTH)
        assert result.angles[0] == pytest.approx(expected, abs=0.01)
        assert result.ground_source == source and "observer_in_building" in result.warnings
