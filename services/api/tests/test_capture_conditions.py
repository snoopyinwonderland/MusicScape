import io
import json

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import ValidationError

from app.config import Settings, get_settings
from app.main import create_app
from app.pipeline.conditions import capture_conditions, choose_height
from app.pipeline.reference.base import HorizonProfile
from app.pipeline.reference.dem import get_dem_provider
from app.pipeline.reference.horizon import EARTH_RADIUS_M, column_azimuths
from app.schemas import CaptureMeta, EyeHeight, ScanRequest, ViewpointRequest


def test_distance_limit_removes_distant_ridge(tmp_path, monkeypatch):
    settings = Settings(dem_dir=tmp_path, buildings_db=tmp_path / "unused")
    provider = get_dem_provider(settings)

    def surface(lat, lon):
        distance = np.radians(lat) * EARTH_RADIUS_M
        return np.where((distance >= 30_000) & (distance < 32_000), 2000, 0)

    monkeypatch.setattr(provider, "_sampler", lambda: surface)
    north = np.array([0.0])
    point = CaptureMeta(lat=0, lon=0)
    far = provider.horizon_profile(point, north)
    near = provider.horizon_profile(point.model_copy(update={"visibility_km": 20}), north)
    assert far.angles[0] > 3 and near.angles[0] <= 0
    assert point.model_copy(update={"visibility_km": 200}).distance_limit(50_000) == 50_000


def test_building_occludes_by_height_and_visibility(tmp_path, monkeypatch):
    shapely = pytest.importorskip("shapely")
    from scripts.fetch_buildings import build, feature

    db = tmp_path / "test.sqlite"
    # 890 m north, with a distant low ridge behind its roof.
    build(db, [feature("osm", shapely.box(-0.0005, 0.008, 0.0005, 0.009), 90, None)])
    provider = get_dem_provider(Settings(dem_dir=tmp_path, buildings_db=db))
    monkeypatch.setattr(provider, "_sampler", lambda: lambda y, x: np.where(y > 0.04, 100, 0))
    point = CaptureMeta(lat=0, lon=0)
    north = np.array([0.0])
    street, tower = provider.horizon_profiles(point, north, [1.6, 80])
    assert street.angles[0] > 5
    # At 80 m the roof still just clears the ridge, then disappears below it at 90 m.
    assert 0.5 < tower.angles[0] < 1
    high = provider.horizon_profile(point, north, 90)
    assert 0 < high.angles[0] < 0.2
    fog = provider.horizon_profile(point.model_copy(update={"visibility_km": 0.5}), north)
    assert fog.angles[0] < 0


def test_portrait_photo_infers_eye_height_and_returns_sensor_snapshot(tmp_path, monkeypatch):
    settings = Settings(
        dem_dir=tmp_path,
        buildings_db=tmp_path / "unused",
        segmenter="heuristic",
        reference_provider="dem",
        melody_source="sample",
    )
    provider = get_dem_provider(settings)

    def landscape(lat, lon):
        north, east = np.radians(lat) * EARTH_RADIUS_M, np.radians(lon) * EARTH_RADIUS_M
        r = np.hypot(north, east)
        az = np.arctan2(east, north)
        ridge = (180 + 80 * np.cos(19 * az)) * np.exp(-(((r - 2000) / 160) ** 2))
        near = (32 + 8 * np.sin(12 * az)) * np.exp(-(((r - 90) / 20) ** 2))
        return ridge + near

    monkeypatch.setattr(provider, "_sampler", lambda: landscape)
    n = settings.contour_samples
    fov = np.degrees(2 * np.arctan(0.75 * np.tan(np.radians(33))))
    az = column_azimuths(0, fov, n)
    meta = CaptureMeta(
        lat=0,
        lon=0,
        heading_deg=0,
        altitude_m=8800,
        accuracy_m=4.5,
        heading_accuracy_deg=3,
        captured_at="2026-12-01T00:00:00Z",
        eye_height_m=2,
        visibility_km=8,
    )
    target = provider.horizon_profile(meta, az, 30).angles
    # A hand-traced skyline on a 3:4 portrait. Include every bin centre.
    heights = 0.2 + 0.6 * (target - target.min()) / np.ptp(target)
    request = meta.model_dump(mode="json", exclude_unset=True)
    request["manual_polyline"] = list(zip((np.arange(n) + 0.5) / n, heights, strict=True))
    photo = io.BytesIO()
    Image.new("RGB", (300, 400), "white").save(photo, format="JPEG")
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: settings
    response = (
        TestClient(app)
        .post(
            "/api/v1/analyze",
            files={"image": ("p.jpg", photo.getvalue())},
            data={"meta": json.dumps(request)},
        )
        .raise_for_status()
        .json()
    )
    c = response["conditions"]
    eye = c["eye_height"]
    assert eye["source"] == "photo" and 20 <= eye["value_m"] <= 40
    assert len(eye["fit_by_height"]) == 8
    assert response["location_fit"] >= eye["fit_by_height"]["2.0"] + 0.1
    assert c["hfov_source"] == "default" and c["hfov_deg"] == pytest.approx(51.9, abs=0.1)
    assert c["captured_at"] == request["captured_at"]
    assert (c["altitude_m"], c["gps_accuracy_m"], c["heading_accuracy_deg"]) == (8800, 4.5, 3)
    assert c["visibility_km"] == 8 and c["max_distance_m"] == 8000


def test_equally_good_or_unmeasurable_fit_retains_explicit_height():
    ridge = np.sin(np.arange(128) / 10)
    profiles = [HorizonProfile(ridge + 3), HorizonProfile(ridge)]
    eye = EyeHeight(value_m=12, source="user")
    for trace in [ridge, np.full(128, np.nan)]:
        selected, _, _ = choose_height(trace, eye, [12, 20], profiles, 3)
        assert selected.value_m == 12 and selected.source == "user"


@pytest.mark.parametrize("model", [CaptureMeta, ViewpointRequest, ScanRequest])
def test_request_limits_and_provenance(model):
    point = {"lat": 0, "lon": 0, "heading_deg": 0}
    for bad in [
        {"eye_height_m": 0},
        {"eye_height_m": 1001},
        {"visibility_km": 0.49},
        {"visibility_km": 201},
    ]:
        with pytest.raises(ValidationError):
            model(**point, **bad)
    for extra, source in [({}, "default"), ({"eye_height_m": 1.6}, "user")]:
        conditions = capture_conditions(model(**point, **extra), 50000, 60, "default")
        assert conditions.eye_height.source == source


@pytest.mark.parametrize(("hint", "source"), [(None, "exif"), (48, "user")])
def test_exif_or_hint_report_effective_portrait_fov(hint, source):
    exif = Image.Exif()
    exif[0x8769] = {0xA405: 35}
    photo = io.BytesIO()
    Image.new("RGB", (300, 400)).save(photo, format="JPEG", exif=exif)
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: Settings(
        segmenter="heuristic", reference_provider="none", melody_source="sample"
    )
    meta = {"lat": 0, "lon": 0, "hfov_deg": hint}
    result = TestClient(app).post(
        "/api/v1/analyze", files={"image": ("p.jpg", photo.getvalue())},
        data={"meta": json.dumps(meta)},
    ).raise_for_status().json()
    conditions = result["conditions"]
    assert conditions["ground_source"] is None and conditions["hfov_source"] == source
    expected = hint or np.degrees(2 * np.arctan(0.75 * 18 / 35))
    assert conditions["hfov_deg"] == pytest.approx(expected)


def test_positive_fit_gain_below_threshold_keeps_requested_height():
    x = np.linspace(-np.pi, np.pi, 128)
    trace = np.sin(x)
    profiles = [HorizonProfile(trace + 0.25 * np.cos(3 * x)), HorizonProfile(trace)]
    eye = EyeHeight(value_m=7, source="user")
    selected, _, _ = choose_height(trace, eye, [7, 10], profiles, 0)
    assert 0 < selected.fit_by_height[10] - selected.fit_by_height[7] < 0.1
    assert selected.value_m == 7 and selected.source == "user"
