import io
import json

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.config import Settings, get_settings
from app.main import create_app
from tests.test_skyline import _synthetic_mountain

app = create_app()
app.dependency_overrides[get_settings] = lambda: Settings(
    segmenter="heuristic", melody_source="sample"
)
client = TestClient(app)


def _jpeg() -> bytes:
    img, _ = _synthetic_mountain()
    buf = io.BytesIO()
    Image.fromarray(img).save(buf, format="JPEG", quality=95)
    return buf.getvalue()


def test_health() -> None:
    assert client.get("/api/v1/health").json() == {"status": "ok"}


def test_analyze_end_to_end() -> None:
    meta = {"lat": 37.5665, "lon": 126.978, "heading_deg": 10.0}
    res = client.post(
        "/api/v1/analyze",
        files={"image": ("photo.jpg", _jpeg(), "image/jpeg")},
        data={"meta": json.dumps(meta)},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert len(body["photo_contour"]["samples"]) == 128
    assert body["static_coverage"] > 0.9
    assert body["matches"], body["warnings"]
    assert all(0 <= m["similarity"] <= 1 for m in body["matches"])


def test_analyze_rejects_bad_meta() -> None:
    res = client.post(
        "/api/v1/analyze",
        files={"image": ("photo.jpg", _jpeg(), "image/jpeg")},
        data={"meta": json.dumps({"lat": 999, "lon": 0})},
    )
    assert res.status_code == 422


@pytest.mark.parametrize(
    "ranges",
    [
        [[-0.1, 0.3]],
        [[0.3, 1.2]],
        [[0.4, 0.4]],
        [[0.6, 0.2]],
        [[0.1]],
        [[0.1, 0.3]] * 21,
    ],
)
def test_invalid_excluded_ranges_return_422(ranges):
    response = client.post(
        "/api/v1/analyze",
        files={"image": ("photo.jpg", _jpeg())},
        data={"meta": json.dumps({"lat": 0, "lon": 0, "excluded_ranges": ranges})},
    )
    assert response.status_code == 422


def test_reanalysis_excludes_merged_ranges_and_fills_gaps():
    photo = _jpeg()
    meta = {"lat": 0, "lon": 0}

    def analyze(ranges):
        response = client.post(
            "/api/v1/analyze",
            files={"image": ("photo.jpg", photo)},
            data={"meta": json.dumps({**meta, "excluded_ranges": ranges})},
        )
        assert response.status_code == 200
        return response.json()

    initial = analyze([])
    result = analyze([[0.25, 0.4], [0.35, 0.5]])
    assert result["photo_contour"]["samples"][32:64] == [None] * 32
    assert all(v is not None for v in result["fused_contour"]["samples"])
    assert result["static_coverage"] == initial["static_coverage"] - 0.25


@pytest.mark.parametrize(
    "polyline",
    [
        [[0.5, 0.5]],  # a single point is not a line
        [[0.1, 0.5], [1.2, 0.5]],  # x out of range
        [[0.1, -0.1], [0.5, 0.5]],  # h out of range
        [[0.3, 0.5], [0.3, 0.7]],  # duplicate x
        [[0.0, 0.5], [1.0, 0.5]] + [[i / 1000, 0.5] for i in range(1, 256)],  # > 256 points
    ],
)
def test_invalid_manual_polyline_returns_422(polyline):
    response = client.post(
        "/api/v1/analyze",
        files={"image": ("photo.jpg", _jpeg())},
        data={"meta": json.dumps({"lat": 0, "lon": 0, "manual_polyline": polyline})},
    )
    assert response.status_code == 422


def test_manual_polyline_replaces_auto_skyline_where_drawn():
    # Drawn right-to-left on purpose: the API sorts points by x.
    meta = {
        "lat": 0,
        "lon": 0,
        "excluded_ranges": [[0.0, 0.5]],
        "manual_polyline": [[0.5, 0.9], [0.0, 0.1]],
    }
    response = client.post(
        "/api/v1/analyze",
        files={"image": ("photo.jpg", _jpeg())},
        data={"meta": json.dumps(meta)},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    manual = body["manual_contour"]["samples"]
    assert all(v is not None for v in manual[:64]) and manual[64:] == [None] * 64
    assert manual[0] < manual[63]
    # The excluded left half is restored by the drawing, so coverage stays complete.
    assert body["photo_contour"]["samples"][:64] == [None] * 64
    assert body["fused_contour"]["samples"][:64] == manual[:64]
    assert body["static_coverage"] > 0.9


def test_no_manual_polyline_means_no_manual_contour():
    response = client.post(
        "/api/v1/analyze",
        files={"image": ("photo.jpg", _jpeg())},
        data={"meta": json.dumps({"lat": 0, "lon": 0})},
    )
    assert response.json()["manual_contour"] is None


def _analyze(meta: dict) -> dict:
    response = client.post(
        "/api/v1/analyze",
        files={"image": ("photo.jpg", _jpeg())},
        data={"meta": json.dumps({"lat": 0, "lon": 0, **meta})},
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_short_contour_is_not_matched():
    # Excluding 70% of the width leaves less than the 40% minimum span.
    body = _analyze({"excluded_ranges": [[0.0, 0.7]]})
    assert body["matches"] == []
    assert any(w.startswith("query_too_short") for w in body["warnings"])


def test_featureless_contour_is_not_matched():
    # A drawn straight line over the whole frame has no turns.
    body = _analyze({"manual_polyline": [[0.0, 0.3], [1.0, 0.6]]})
    assert body["matches"] == []
    assert any(w.startswith("query_too_simple") for w in body["warnings"])


def test_melody_source_endpoint_reports_sample():
    body = client.get("/api/v1/melody-source").json()
    assert body["name"] == "sample" and body["track_count"] == 7


def test_matches_carry_the_matched_pitches():
    body = _analyze({})
    assert body["matches"]
    for m in body["matches"]:
        assert len(m["melody_pitches"]) == m["melody_end"] - m["melody_start"] + 1
        assert all(0 <= p <= 127 for p in m["melody_pitches"])
