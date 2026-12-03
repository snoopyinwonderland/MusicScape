from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from pydantic import ValidationError

from app.config import Settings, get_settings
from app.music.source import get_melody_source
from app.pipeline.orchestrator import run_analysis
from app.pipeline.reference.dem import get_dem_provider
from app.pipeline.viewpoint import scan, viewpoint
from app.schemas import (
    AnalyzeResponse,
    CaptureMeta,
    MelodySourceInfo,
    ScanRequest,
    ScanResponse,
    ViewpointRequest,
    ViewpointResponse,
)

router = APIRouter()

MAX_UPLOAD_BYTES = 15 * 1024 * 1024


@router.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/melody-source", response_model=MelodySourceInfo)
def melody_source(settings: Annotated[Settings, Depends(get_settings)]) -> MelodySourceInfo:
    loaded = get_melody_source(settings)
    info = loaded.source.info()
    return MelodySourceInfo(
        name=info.name,
        track_count=info.track_count,
        license_scope=info.license_scope,
        fallback_reason=loaded.fallback_reason,
    )


@router.post("/analyze", response_model=AnalyzeResponse)
async def analyze(
    response: Response,
    image: Annotated[UploadFile, File(description="Landscape photo (JPEG/PNG/HEIC)")],
    meta: Annotated[str, Form(description="CaptureMeta as a JSON string")],
    settings: Annotated[Settings, Depends(get_settings)],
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
    return run_analysis(data, capture, settings, get_melody_source(settings))


@router.post("/viewpoint")
def analyze_viewpoint(request: ViewpointRequest,
                      settings: Annotated[Settings, Depends(get_settings)]) -> ViewpointResponse:
    return viewpoint(request, settings, get_dem_provider(settings), get_melody_source(settings))


@router.post("/viewpoint/scan")
def scan_viewpoint(request: ScanRequest,
                   settings: Annotated[Settings, Depends(get_settings)]) -> ScanResponse:
    return scan(request, settings, get_dem_provider(settings), get_melody_source(settings))
