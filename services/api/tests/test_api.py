import io
import json

from fastapi.testclient import TestClient
from PIL import Image

from app.config import Settings, get_settings
from app.main import create_app
from tests.test_skyline import _synthetic_mountain

app = create_app()
app.dependency_overrides[get_settings] = lambda: Settings(segmenter="heuristic")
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
