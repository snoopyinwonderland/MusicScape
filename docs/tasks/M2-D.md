# 작업 D: M2 — 촬영 조건(눈높이·시정) 반영과 기록

먼저 `AGENTS.md`, `docs/ARCHITECTURE.md`("좌표에서 계산하는 기준 지평선", "점수 정의")를 읽을 것.
브랜치: `codex/m2-b-map`이 main에 합쳐졌으면 main에서, 아니면 그 브랜치에서 새 브랜치를 만든다.

## 원칙
MusicScape는 **그날 그 자리에 선 사람의 눈에 보인 윤곽**으로 멜로디를 찾는다.
그래서 눈높이와 날씨는 오차가 아니라 조건이다. 같은 지점이라도 전망대 위에서, 또는 뿌연 날에
보이는 윤곽이 다르면 숨은 멜로디도 달라지는 것이 맞다. 이 작업은 그 조건을 계산에 넣고, 무엇을 썼는지 돌려준다.

## 1. 눈높이: 해발 고도가 아니라 "땅에서 몇 m 위"
- GPS 고도는 쓰지 않는다. 폰 GPS의 높이 오차는 트인 곳에서 5–15m, 도심에서 수십 m다.
  브라우저는 기압계를 읽을 수 없다. 땅 높이는 이미 지형 자료(DTM 또는 추정)에서 구하므로,
  필요한 것은 땅 위 높이뿐이다.
- 계약: `CaptureMeta`, `ViewpointRequest`, `ScanRequest`에 `eye_height_m: float = 1.6`(0 초과, 1000 이하).
  - `ScanRequest`는 지금 눈높이가 없다. 추가하고 스캔 캐시 키에 넣는다.
  - `schemas.py`와 `apps/web/src/lib/types.ts`를 같은 변경에서 맞춘다.
- 웹 입력(사진 분석 화면과 `/map` 모두): "서 있는 곳" 선택.
  - 땅 위(기본, 1.6m) / 건물 ○층(층 × 3m + 1.6m) / 직접 입력(m).
  - 한국어 문구. 고른 값은 브라우저에만 기억한다(localStorage).

## 2. 사진으로 눈높이 추정 (사진 분석, `reference_provider=dem`일 때만)
- 후보 눈높이 [1.6, 5, 10, 20, 40, 80, 150]m와 사용자가 준 값마다 기준 지평선을 계산해 정렬한다.
  가장 높은 `location_fit`을 주는 높이를 찾는다. 방위 128개짜리 계산이라 후보 8개도 1초 안이어야 한다(측정해서 적을 것).
- 사용자가 직접 고른 값보다 추정값이 `location_fit`을 0.1 이상 올릴 때만 추정값을 쓴다. 쓴 값과 근거를 응답에 남긴다.
- 응답 `AnalyzeResponse.conditions.eye_height`: `{value_m, source: "default" | "user" | "photo", fit_by_height: {높이: fit}}`.
- 테스트: 합성 지형에서 30m 높이로 만든 지평선을 "사진"으로 넣었을 때 20–40m가 골라진다.
  가까운 합성 건물 하나가 높이에 따라 가렸다 안 가렸다 하는 경우도 넣는다.

## 3. 시정: 그날 보인 거리까지만 계산
- 계약: 위 세 요청에 `visibility_km: float | None = None`(0.5–200).
  값이 있으면 지평선 최대 거리 = min(설정값, 시정)으로 계산한다. 캐시 키에 넣는다.
- 웹 입력: "오늘 얼마나 멀리 보이나요" 선택. 맑음 50km / 보통 20km / 뿌옇다 8km / 직접 입력. 기본은 비워 둔다(설정값 50km).
- 기상청·에어코리아 같은 외부 관측값을 자동으로 가져오는 것은 **이번 범위가 아니다.**
  API 키·이용 조건·요청 시점의 외부 호출 문제가 있으니, 필요하면 별도 작업으로 사용자에게 묻는다.
- 테스트: 30km 밖에만 높은 산이 있는 합성 지형에서 시정 20km면 그 산이 사라진다.

## 4. 조건 기록 (응답으로 돌려주기, 저장은 선택)
- `AnalyzeResponse`, `ViewpointResponse`, `ScanResponse`에 `conditions` 객체를 넣는다. 실제로 계산에 쓴 값이다.
  - `eye_height`(위 2번), `visibility_km`(쓴 값 또는 null), `max_distance_m`, `ground_source`
  - `hfov_deg`와 출처(`"exif" | "user" | "default"`)
  - 위치 정확도 `gps_accuracy_m`(웹 `coords.accuracy`, 있으면)
  - 나침반 정확도 `heading_accuracy_deg`(iOS `webkitCompassAccuracy`, 있으면)
  - `captured_at`
- 웹: 결과 아래에 "이 결과의 조건"을 한 줄로 보여 준다(예: "땅 위 1.6m · 시정 20km · 화각 66°(사진 정보)").
- 저장:
  - 서버에는 저장하지 않는다(AGENTS 개인정보 규칙).
  - "이 조건 기억하기"를 사용자가 켰을 때만 브라우저 localStorage에 남긴다. 좌표는 소수 셋째 자리(약 100m)로 반올림한다.
  - 최근 20개까지만 둔다. 지우기 버튼을 둔다.
- 서버 로그에 좌표를 남기지 않는다(기존 규칙 그대로).

## 5. 웹 센서에서 함께 읽을 것
- `sensors.ts`: `coords.accuracy`는 이미 읽는다. iOS `webkitCompassAccuracy`를 추가로 읽는다.
- 사진 EXIF의 `FocalLengthIn35mmFilm`으로 화각을 계산한다(서버 `preprocess.py`에 이미 있다면 출처만 표시).
- `coords.altitude`는 기록만 하고 계산에는 쓰지 않는다.

## 완료 기준
- `services/api`: `uv run pytest`, `uv run ruff check .`, `uv run mypy app` 통과.
- `apps/web`: `npm run typecheck && npm test && npm run build` 통과.
- ARCHITECTURE에 눈높이·시정·조건 기록 절을 추가하고, ROADMAP M2에 항목을 추가해 체크한다.
- `docs/validation/m2-d.md`: 같은 지점(예: 남산)에서 눈높이 1.6m / 전망대 높이, 시정 50km / 10km의 지평선 그림 4장과 1위 곡 비교.

## 규칙
- 요청 처리 중 외부 API를 부르지 않는다.
- 사용자가 고른 조건을 말없이 바꾸지 않는다. 추정값을 쓰면 `source`로 알린다.
- 좌표 원본을 저장하거나 로그에 남기지 않는다.
