# 작업 C: M2 — 땅에 선 사람의 눈높이로 지평선 계산

먼저 `AGENTS.md`, `docs/ARCHITECTURE.md`(데이터 준비·한계), [작업 A](M2-A.md)를 읽을 것.
브랜치: `codex/m2-a-viewpoint`가 main에 합쳐졌으면 main에서, 아니면 그 브랜치에서 새 브랜치를 만든다.
서버 쪽 작업이라 [작업 B](M2-B.md)(지도 화면)와 겹치는 파일이 거의 없다. 순서는 상관없다.

## 원칙
MusicScape는 **그 자리에 선 사람의 눈에 실제로 보이는 윤곽**으로 멜로디를 찾는다.
가까운 마천루나 가로수가 먼 산을 가리는 것은 의도한 결과다. 가까운 장애물을 걸러내지 않는다.
이 작업은 그 반대 방향의 오차, 곧 **사람을 장애물 꼭대기에 세우는 문제**를 고친다.

## 문제
- Copernicus GLO-30은 수관과 지붕을 포함한 표면고도(DSM)다.
  지금은 관측 높이를 "그 지점의 DSM + 1.6m"로 잡는다(`dem.py::horizon_profile`).
- 숲이나 건물 옆에서는 사람을 나무·지붕 위에 세우게 된다. 그 사람을 가려야 할 가로수나 건물이 눈 아래로 내려가 버린다.
  남산 서울타워 부근 검증(`docs/validation/m2-a.md`)에서 지면 DSM은 261m다. 30–90m 앞의 DSM은 267–270m다.
  둘 중 무엇이 땅이고 무엇이 수관인지 지금 구조로는 구분할 수 없다.
- 건물도 같은 문제가 있다. 옥상 높이를 "외곽선 안 DSM + 건물 높이"로 잡는다(`buildings.py`).
  DSM에 지붕이 이미 들어 있으면 높이가 두 번 더해진다(ARCHITECTURE 한계 항목에도 적혀 있다).

## 1. 지면고도(DTM)와 표면고도(DSM)를 나눈다
- 새 설정: `MUSICSCAPE_GROUND_DEM_DIR`. 맨땅 높이(DTM) GeoTIFF를 둔다. 데이터는 git에 넣지 않는다.
  - 기존 `MUSICSCAPE_PREFERRED_DEM_DIR`은 장애물(표면) 쪽이다. DTM을 거기에 넣으면 나무·건물이 지워진다. 문서에 이 차이를 분명히 적는다.
- 후보 데이터. 라이선스와 출처 표기 조건을 확인해 ARCHITECTURE에 기록한다.
  - 국토지리정보원 수치표고모델: 지면 모델이다. 이용 조건은 기존 문서의 주의대로 해상도·배포본마다 확인한다.
  - 전 지구 30m DTM 공개본: 예) OpenLandMap GEDTM30. 라이선스를 확인할 것.
  - 비상업 조건(CC BY-NC 등)의 데이터는 기본값으로 쓰지 않는다.
- `scripts/fetch_dem.py`에 DTM 내려받기 옵션을 추가하거나, 수동 배치 방법을 문서화한다.
- `TileSampler`를 재사용해 지면 샘플러를 하나 더 만든다. 공급자 생성자에 넣고, 설정 해시(lru_cache 키)에 포함한다.

## 2. 관측 높이 = 지면 + 눈높이
- `horizon_profile`에서 관측 높이를 `ground(lat, lon) + eye_height_m`으로 바꾼다.
- 지면을 얻는 순서는 다음과 같다. 어느 것을 썼는지 `ground_source`로 돌려준다.
  1. DTM이 있으면 DTM 값.
  2. 없으면 관측점 반경 약 60m(설정값) 안의 DSM 최솟값으로 추정한다. 도로·광장 같은 맨땅이 가까이 있으면 거의 맞는다.
     이 경우 경고 `ground_estimated`.
  3. 그것도 없으면 지금처럼 그 지점 DSM. 경고 `ground_from_surface`.
- 장애물은 계속 DSM(+건물)으로 계산한다. 나무와 건물은 그대로 시야를 가려야 한다.
- 관측점이 건물 외곽선 안이면(실내) 경고 `observer_in_building`을 낸다. 지금처럼 그 건물 벽은 제외한다.
  옥상·전망대 관측은 이번 범위가 아니다. `eye_height_m`으로 높이를 올리는 것은 이미 된다.

## 3. 건물 높이 이중 계산 제거
- 옥상 높이 = **지면(DTM 또는 위 추정) + 건물 높이**로 바꾼다.
- DSM 광선과 건물 광선의 고도각은 지금처럼 max를 취한다. 지붕이 DSM에 이미 있으면 같은 값 근처에서 겹칠 뿐, 더해지지 않는다.

## 4. API·스키마
- `ViewpointResponse`와 `ScanResponse`에 `ground_source: "dtm" | "surface_min" | "surface"`를 추가한다.
  `schemas.py`와 `apps/web/src/lib/types.ts`를 같은 변경에서 맞춘다.
- 새 경고 코드는 웹의 경고 문구 표(`AnalysisSummary.tsx`의 `WARNING_TEXT`)에 한국어로 추가한다.
  - 예) `ground_estimated`: "지면 높이 자료가 없어 주변 최저 표면으로 눈높이를 추정했습니다."
- 사진 분석(`/analyze`, `reference_provider=dem`)도 같은 공급자를 쓰므로 자동으로 바뀐다. 기존 테스트가 깨지지 않는지 확인한다.
- `/viewpoint/scan` 캐시 키에 지면 설정이 반영되는지 확인한다.

## 5. 테스트 (합성 데이터)
- 평지 DTM과, 관측점 둘레 30–60m에 높이 15m 수관 고리가 있는 DSM.
  - 지금 방식(DSM 기준 눈높이)에서는 수관이 낮게 보인다.
  - DTM 기준에서는 수관이 큰 고도각으로 시야를 가린다. 이 둘을 모두 검증한다.
- DTM 없음 + 관측점 셀만 수관인 DSM: 주변 최솟값 추정이 땅 높이로 돌아오고 `ground_estimated`가 나온다.
- 지붕이 이미 들어간 DSM과 같은 건물의 외곽선: 고도각이 "지면 + 건물 높이" 기준이고, 높이가 두 번 더해지지 않는다.
- `/viewpoint` 응답에 `ground_source`가 들어 있다.

## 6. 실데이터 확인 (수동, PR 설명에 첨부)
- 남산 서울타워 부근 북쪽, 도심 대로변 한 곳(예: 테헤란로 보도), 제주 1100고지를 그림으로 남긴다.
- 각 지점에서 바꾸기 전과 후의 지평선을 겹쳐 그린다. `docs/validation/`의 기존 그림 형식을 따른다.
- DTM이 없으면 주변 최솟값 추정 결과로 한다. 어느 방식인지 그림에 적는다.

## 완료 기준
- `services/api`: `uv run pytest`, `uv run ruff check .`, `uv run mypy app` 통과.
- `apps/web`: `npm run typecheck && npm test && npm run build` 통과.
- ARCHITECTURE 갱신: 지면/표면 데이터의 역할, 지면 추정 순서, 남은 한계(30m 격자에서 개별 가로수는 거의 안 보임 등).
- ROADMAP M2의 해당 항목 체크.

## 규칙
- 가까운 장애물을 거리 기준으로 걸러내지 않는다(원칙 참고).
- DEM·DTM·건물 데이터는 커밋하지 않는다. 요청 처리 중 외부 API를 부르지 않는다.
- 로그에 원본 좌표를 남기지 않는다.
