# 작업 A: M2 — 지도 좌표에서 보이는 경관(추정 지평선) 계산

먼저 `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`(M2)를 읽을 것.
브랜치: `feature/manual-polyline`이 main에 합쳐졌으면 main에서, 아니면 그 브랜치에서 새 브랜치를 만든다.

## 목표
위도·경도·방위각·화각이 주어지면, 그 자리에서 보이는 능선·스카이라인을
DEM(지형)과 건물 높이로 계산한다. 결과는 사진 윤곽과 같은 128칸 Contour로 만든다.
(1) 사진 분석의 GPS 기준 지평선(`location_fit`)과
(2) 사진 없이 지도에서 찾는 "숨은 멜로디"([작업 B](M2-B.md))에 함께 쓴다.

## 1. DEM 샘플러 (`services/api/app/pipeline/reference/dem.py`)
- 기본 데이터: Copernicus GLO-30. 라이선스와 출처 표기 조건을 확인해 `docs/ARCHITECTURE.md`에 기록한다.
  국토지리정보원 수치표고모델(5m 등)을 쓸 수 있으면 우선하는 옵션을 둔다. 공개 범위와 이용 조건을 확인할 것.
- `services/api/scripts/fetch_dem.py`: 범위(bbox)를 받아 타일을 `data/dem/`에 받는다.
  기본 범위는 대한민국이다. 데이터는 git에 넣지 않는다(.gitignore에 이미 있음).
- `_sampler()` 구현:
  - 타일 bbox 색인, 쌍선형 보간, 데이터 없는 곳과 범위 밖은 NaN.
  - 열린 데이터셋은 캐시한다. 한 번 호출에 (방위 수 × 거리 샘플 수) 점을 한꺼번에 처리하도록 벡터화한다.
  - `uv sync --extra geo`(rasterio). 무거운 import는 처음 쓸 때만 한다.
- `compute_horizon`은 지금도 동작한다. 가까운 곳은 촘촘하고 먼 곳은 성기게 재는 적응 간격으로 바꾸고,
  최대 거리는 설정값으로 뺀다(기본 50km).

## 2. 건물 (`reference/buildings.py`)
- 출처 우선순위: 국토교통부 건물통합정보(층수 → 높이 = 층수 × 3.2m, 높이 값이 있으면 그 값) → OSM `height`/`building:levels`.
  각 출처의 라이선스를 확인하고 기록한다.
- `scripts/fetch_buildings.py`로 받아 로컬에 저장한다(GeoParquet 또는 SQLite+공간색인). 요청할 때 외부 API를 부르지 않는다.
- 관측점 반경 3km(설정값) 안의 건물 외곽선과 각 방위 광선의 교차로 고도각을 구해,
  지형 지평선과 max를 취한다.
- 관측 높이 = 그 지점의 DEM 높이 + 눈높이 1.6m. 건물 옥상 관측 옵션은 이번 범위에서 제외한다.

## 3. 사진 분석에 연결
- `MUSICSCAPE_REFERENCE_PROVIDER=dem`이면 기존 `align`/`fuse` 경로로 `location_fit`과 `reference_contour`가 채워진다.
- 데이터가 없는 지역은 기존처럼 `reference_unavailable` 경고를 낸다.

## 4. 새 API
- `POST /api/v1/viewpoint`
  - 입력: `{lat, lon, heading_deg, hfov_deg=60, eye_height_m=1.6}`
  - 출력: `{horizon: Contour, horizon_deg: number[], matches: MusicMatch[], warnings}`
  - 지평선 고도각을 그대로 윤곽 높이로 쓴다. 이후는 기존 매칭 경로를 그대로 쓴다:
    길이·굴곡 제한, `MelodySource.match`, 발췌 악보까지 사진 분석과 같은 응답 형식.
- `POST /api/v1/viewpoint/scan` — "숨은 멜로디"
  - 입력: `{lat, lon, hfov_deg=60, step_deg=10}`
  - 처리: 360°를 0.5° 간격으로 한 번 계산한 뒤, 화각 폭의 창을 `step_deg`씩 돌린다.
    방향마다 1단계(상관 후보)만 돌리고, 상위 방향 몇 개만 DTW로 다시 순위를 매긴다.
  - 같은 곡이 이웃 방향에서 반복되면 가장 좋은 방향 하나만 남긴다.
  - 출력: `{panorama_deg: number[], directions: [{heading_deg, best: MusicMatch, turns}], best_heading_deg}`
  - 응답 시간 목표: 로컬 CPU에서 3초 이내. 지점 좌표를 반올림해 결과를 캐시한다.
- 스키마는 `schemas.py`에 두고 `apps/web/src/lib/types.ts`에 같은 변경을 반영한다.

## 5. 테스트
- 합성 DEM(가우시안 언덕)으로 방위·고도각·지구 곡률을 검증한다. 일부는 이미 `tests/test_horizon.py`에 있다.
- 합성 건물 하나로 그 방위에서만 지평선이 올라가는지 검증한다.
- `/viewpoint`와 `/viewpoint/scan`의 API 테스트: 실제 데이터 없이 합성 sampler를 주입해서 한다.
- 실데이터 검증(수동, PR 설명에 첨부): 알려진 전망점 2곳 이상(예: 남산 서울타워 전망대에서 북쪽,
  한라산 방향)의 추정 지평선을 그림으로 저장해 첨부한다.

## 완료 기준
- `services/api`: `uv run pytest`, `uv run ruff check .`, `uv run mypy app` 통과.
- `apps/web`: `npm run typecheck && npm test && npm run build` 통과.
- 사진 분석에서 DEM이 있는 지역이면 `location_fit`이 숫자로 나온다.
- `/viewpoint/scan`이 산지 좌표에서 방향별 결과를 3초 안에 돌려준다.
- 문서: ARCHITECTURE(데이터 출처·라이선스·한계: 나무와 작은 구조물 미반영 등), ROADMAP M2 체크.

## 규칙
- DEM, 건물 데이터, 내려받은 원본은 커밋하지 않는다. 받는 스크립트와 출처 기록만 남긴다.
- 요청 처리 중에 외부 API를 부르지 않는다. 모든 데이터는 로컬에 둔다.
- 로그에 원본 좌표를 남기지 않는다. 남겨야 하면 소수 둘째 자리로 반올림한다.
