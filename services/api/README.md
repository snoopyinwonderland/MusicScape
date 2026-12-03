# musicscape-api

FastAPI service: photo → static skyline contour → GPS reference alignment → melody matching.

```powershell
uv sync
uv run uvicorn app.main:app --reload --port 8000
uv run pytest
```

OpenAPI docs: http://localhost:8000/docs

See [../../docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) for the pipeline.
