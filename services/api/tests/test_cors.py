from fastapi.testclient import TestClient

from app.main import create_app

PAGES = "https://snoopyinwonderland.github.io"


def _preflight(client: TestClient, origin: str):
    return client.options(
        "/api/v1/analyze",
        headers={"Origin": origin, "Access-Control-Request-Method": "POST"},
    )


def test_phone_page_on_github_pages_may_call_the_api() -> None:
    client = TestClient(create_app())
    allowed = _preflight(client, PAGES)
    assert allowed.status_code == 200
    assert allowed.headers["access-control-allow-origin"] == PAGES
    health = client.get("/api/v1/health", headers={"Origin": PAGES})
    assert health.headers["access-control-allow-origin"] == PAGES


def test_other_sites_are_not_allowed() -> None:
    client = TestClient(create_app())
    refused = _preflight(client, "https://example.com")
    assert "access-control-allow-origin" not in refused.headers
