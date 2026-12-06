import json
from unittest.mock import Mock

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.main import create_app
from app.pipeline.reference.dem import get_dem_provider
from app.pipeline.reference.horizon import EARTH_RADIUS_M, REFRACTION_K, compute_horizon
from app.pipeline.viewpoint import distinct_neighbors
from app.schemas import ScanDirection
from tests.test_api import _jpeg


def hills(lat, lon):
    north, east = (lat - 37) * 111_000, (lon - 127) * 88_800
    bearing = np.arctan2(east, north)
    return (300 + 100 * np.cos(15 * bearing)) * np.exp(
        -(((np.hypot(north, east) - 2100) / 350) ** 2)
    )


@pytest.fixture
def client(tmp_path, monkeypatch):
    s = Settings(
        dem_dir=tmp_path,
        buildings_db=tmp_path / "empty",
        melody_source="sample",
        reference_provider="dem",
        segmenter="heuristic",
    )
    sampler = Mock(side_effect=hills)
    ref = get_dem_provider(s)
    monkeypatch.setattr(ref, "_sampler", lambda: sampler)
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: s
    return TestClient(app), sampler


def test_view_and_photo_use_same_reference(client):
    api, sampler = client
    point = {"lat": 37, "lon": 127, "heading_deg": 0}
    view = api.post("/api/v1/viewpoint", json=point).raise_for_status().json()
    assert view["ground_source"] == "surface_min" and "ground_estimated" in view["warnings"]
    assert len(view["horizon_deg"]) == len(view["horizon"]["samples"]) == 128
    assert view["horizon"]["azimuth_start_deg"] > 300
    assert min(view["horizon"]["samples"]) == 0 and max(view["horizon"]["samples"]) == 1
    assert view["matches"][0]["excerpt"]["notes"]
    high = api.post("/api/v1/viewpoint", json={**point, "eye_height_m": 10}).json()
    assert np.all(np.array(high["horizon_deg"]) < view["horizon_deg"])
    photo = (
        api.post(
            "/api/v1/analyze",
            files={"image": ("photo.jpg", _jpeg())},
            data={"meta": json.dumps(point)},
        )
        .raise_for_status()
        .json()
    )
    assert isinstance(photo["location_fit"], float) and photo["reference_contour"]
    assert sampler.called


def test_scan_samples_once_caches_rounded_key_and_wraps_neighbors(client):
    api, sampler = client
    args = {"lat": 37, "lon": 127, "step_deg": 10}
    result = api.post("/api/v1/viewpoint/scan", json=args).raise_for_status().json()
    assert result["ground_source"] == "surface_min" and "ground_estimated" in result["warnings"]
    assert len(result["panorama_deg"]) == 720
    assert result["best_heading_deg"] == result["directions"][0]["heading_deg"]
    assert 0 < len(result["directions"]) <= 6
    assert result["directions"][0]["turns"] >= 2
    assert sampler.call_count == 2  # observer + all 720 bearings in one batch
    cached = api.post("/api/v1/viewpoint/scan", json={**args, "lat": 37.000001}).json()
    assert cached == result and sampler.call_count == 2
    assert result["conditions"]["eye_height"]["source"] == "default"
    for change in [{"eye_height_m": 30}, {"visibility_km": 0.5}]:
        count = sampler.call_count
        changed = api.post("/api/v1/viewpoint/scan", json={**args, **change}).json()
        assert sampler.call_count == count + 2 and changed["panorama_deg"] != result["panorama_deg"]
    explicit = api.post("/api/v1/viewpoint/scan", json={**args, "eye_height_m": 1.6,
                                                       "hfov_deg": 60}).json()
    c = explicit["conditions"]
    assert c["eye_height"]["source"] == c["hfov_source"] == "user"
    best = ScanDirection.model_validate(result["directions"][0])
    groups = [best.model_copy(update={"heading_deg": h}) for h in (0, 10, 90, 350)]
    assert len(distinct_neighbors(groups, 10)) == 2


def test_missing_reference_and_invalid_params(client):
    api, sampler = client
    sampler.side_effect = lambda lat, lon: np.full(lat.shape, np.nan)
    meta = {"lat": 37, "lon": 127, "heading_deg": 1}
    view = api.post("/api/v1/viewpoint", json=meta).json()
    assert view["matches"] == [] and view["horizon_deg"] == [None] * 128
    assert view["warnings"][0].startswith("reference_unavailable")
    scan = api.post("/api/v1/viewpoint/scan", json=meta).json()
    assert scan["best_heading_deg"] is None and scan["directions"] == []
    photo = api.post(
        "/api/v1/analyze", files={"image": ("photo.jpg", _jpeg())}, data={"meta": json.dumps(meta)}
    ).json()
    assert any(w.startswith("reference_unavailable") for w in photo["warnings"])
    assert api.post("/api/v1/viewpoint/scan", json={**meta, "step_deg": 0}).status_code == 422
    assert api.post("/api/v1/viewpoint", json={**meta, "hfov_deg": 180}).status_code == 422


def test_curvature_and_adaptive_distance_limit():
    distances = []

    def at_end(lat, lon):
        d = np.radians(lat) * EARTH_RADIUS_M
        distances.extend(d[0])
        return np.where(d > 49_999, 0, np.nan)

    result = compute_horizon(at_end, 0, 0, 1.6, np.array([0]))
    drop = 50_000**2 * (1 - REFRACTION_K) / (2 * EARTH_RADIUS_M)
    assert result[0] == pytest.approx(np.degrees(np.arctan2(-1.6 - drop, 50_000)))
    assert distances[-1] == pytest.approx(50_000)
    assert distances[1] - distances[0] < distances[-2] - distances[-3]
