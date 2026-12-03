from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from pydantic import ValidationError

from app.config import Settings, get_settings
from app.music.catalog import MelodyCatalog, get_catalog
from app.pipeline.orchestrator import run_analysis
from app.schemas import AnalyzeResponse, CaptureMeta, TrackSummary

router = APIRouter()

MAX_UPLOAD_BYTES = 15 * 1024 * 1024


@router.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/tracks", response_model=list[TrackSummary])
def list_tracks(catalog: Annotated[MelodyCatalog, Depends(get_catalog)]) -> list[TrackSummary]:
    return [
        TrackSummary(
            track_id=t.track_id,
            title=t.title,
            artist=t.artist,
            license=t.license,
            note_count=len(t.pitches),
        )
        for t in catalog.tracks
    ]


@router.post("/analyze", response_model=AnalyzeResponse)
async def analyze(
    response: Response,
    image: Annotated[UploadFile, File(description="Landscape photo (JPEG/PNG/HEIC)")],
    meta: Annotated[str, Form(description="CaptureMeta as a JSON string")],
    settings: Annotated[Settings, Depends(get_settings)],
    catalog: Annotated[MelodyCatalog, Depends(get_catalog)],
) -> AnalyzeResponse:
    try:
        capture = CaptureMeta.model_validate_json(meta)
    except ValidationError as exc:
        errors = exc.errors(include_context=False, include_input=False)
        raise HTTPException(status_code=422, detail=errors) from exc

    data = await image.read()
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Image too large")
    if not data:
        raise HTTPException(status_code=400, detail="Empty image")

    # TODO(codex): run in a threadpool / worker queue once real models make this slow.
    response.headers["Cache-Control"] = "no-store"
    return run_analysis(data, capture, settings, catalog)
