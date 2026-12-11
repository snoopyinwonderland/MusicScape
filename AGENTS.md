# AGENTS.md — MusicScape

Instructions for coding agents (Codex etc.) working in this repo.

## What this is
A web app: the user photographs a landscape; we extract the **static skyline** (mountain ridges,
building tops, with user-selected occlusions excluded), align it with the **expected horizon at the GPS
position/heading** (DEM + buildings), treat the contour as a melody curve, and return the
**best-matching music with a match percentage**.

Read `docs/ARCHITECTURE.md` first, then pick work from `docs/ROADMAP.md`.
Detailed task briefs live in `docs/tasks/` (`M2-A.md` through `M2-D.md` implemented).
Game work (fan expedition, first-fragment performance) follows `docs/GAME_DESIGN.md` and `docs/tasks/G-*.md`.
Product principle: match the outline a person standing there actually sees. Nearby buildings or
street trees hiding distant ridges are intended; never filter near occluders out by distance.
Code locations needing work are marked `TODO(codex)`.

## Layout
```
apps/web/            Next.js 16 + React 19 + TypeScript (UI, camera, sensors)
  src/app/page.tsx   single-page flow: capture → analyze → results
  src/components/    ContourOverlay, MatchList, AnalysisSummary
  src/lib/           api.ts, sensors.ts, types.ts (mirror of API schemas)
services/api/        FastAPI + numpy, managed by uv (Python ≥ 3.12)
  app/schemas.py     API contracts (source of truth)
  app/pipeline/      preprocess → segmentation → skyline → reference → alignment → features
  app/music/         source (MelodySource), shape_index (MusicSearch-built), catalog + matcher (DTW)
  data/melodies/     sample melody catalog (public-domain, dev only)
  data/shape-index/  built by scripts/build_shape_index.py from K:\MusicSearch (git-ignored)
  tests/             pytest
docs/                ARCHITECTURE.md, ROADMAP.md
```

## Commands
Backend (from `services/api`):
```
uv sync                                   # add --extra ml / geo / music when needed
uv run uvicorn app.main:app --reload --port 8000
uv run pytest
uv run ruff check . && uv run mypy app
```
Web (from `apps/web`):
```
npm install
npm run dev            # http://localhost:3000, proxies /api → :8000
npm run dev:https      # needed for GPS/compass on a phone over LAN
npm run typecheck && npm run build
```
Phone testing (GitHub Pages + this PC's API through a Cloudflare quick tunnel): `.\scripts\phone.ps1`.
Pages build: `MUSICSCAPE_STATIC=1 MUSICSCAPE_BASE_PATH=/MusicScape next build` (static export, no `/api`
proxy; the API base comes from `?api=` and is kept in localStorage, see `src/lib/apiBase.ts`).

## Rules
- **Contracts**: `services/api/app/schemas.py` is the source of truth. Any change must be mirrored
  in `apps/web/src/lib/types.ts` in the same change.
- **Occlusions**: the segmenter classifies sky only. Users drag horizontal ranges on the leveled,
  cropped analysis preview. Apply exclusions to photo bins before coverage, alignment and fusion.
  Keep `dynamic_mask` all false for protocol compatibility.
- **Contour convention**: length `settings.contour_samples` (128), values 0 (bottom)..1 (top),
  left→right, `None`/NaN = unreliable. Reference horizons are degrees internally.
- Keep pipeline stages pure functions over numpy arrays; I/O only in providers (`reference/dem.py`,
  catalog loading). New implementations go behind the existing Protocols
  (`Segmenter`, `ReferenceProvider`) and are selected via settings (`app/config.py`, env prefix
  `MUSICSCAPE_`).
- Heavy deps (torch, rasterio, mido) stay in optional extras and are imported lazily.
- Every algorithm change comes with a test (synthetic fixtures are fine; see `tests/test_skyline.py`).
- Never commit DEM tiles, model weights, user photos, or copyrighted melodies/audio.
- Privacy: don't log raw coordinates or store uploaded photos unless a feature explicitly requires it.
- UI copy is Korean by default, with English and Simplified Chinese translations kept in step: every
  user-visible string goes through `apps/web/src/lib/i18n` (`ko.ts` holds the keys; `en.ts`/`zh.ts` must
  have every one, checked by `tests/i18n.test.mjs`). Data names (walks, cities, landmarks, composers)
  stay Korean in the data files and are translated on screen via `src/lib/i18n/names.ts`.
