# Soundscape — Architecture

사진 속 **정적인 윤곽**(산 능선, 마천루 스카이라인)을 추출하고, 촬영 위치(GPS·방위각)에서
지형/건물 데이터로 계산한 **기준 지평선**과 맞춰 보정한 뒤, 그 윤곽을 멜로디 곡선으로 보고
음악 카탈로그에서 **가장 닮은 멜로디와 일치율**을 찾는다.

## 시스템 구성

```mermaid
flowchart LR
  subgraph Web["apps/web (Next.js)"]
    C[카메라/파일 입력] --> S[센서: GPS · 나침반 · 기울기]
    S --> U[POST /api/v1/analyze]
    R[결과: 윤곽 오버레이 · 일치율 · 곡 목록]
  end
  U -->|rewrite proxy| A
  subgraph API["services/api (FastAPI)"]
    A[routes.analyze] --> O[pipeline.orchestrator]
    O --> P1[preprocess] --> P2[segmentation] --> P3[skyline]
    O --> P4[reference: DEM + buildings] --> P5[alignment + fuse]
    P3 --> P5 --> P6[features] --> M[music.matcher]
    K[(melody catalog)] --> M
  end
  M --> R
```

## 파이프라인 (services/api/app/pipeline)

| 단계 | 모듈 | 입력 → 출력 | 현재 상태 |
|---|---|---|---|
| 1. 전처리 | `preprocess.py` | JPEG bytes → RGB 배열, 수평 화각(hfov) | EXIF 회전·리사이즈·35mm 환산 초점거리 → hfov. **TODO**: roll 보정, HEIC, EXIF GPS |
| 2. 분할 | `segmentation.py` | RGB → `sky_mask`, `dynamic_mask` | `HeuristicSegmenter`(열 단위 엣지 스캔) 동작. **TODO**: `SegformerSegmenter` — 사람·차량·새 등 이동 물체 마스크 |
| 3. 스카이라인 | `skyline.py` | 마스크 → 길이 N(기본 128) 프로파일, 0..1, 가려진 열 NaN | 동작. 이동 물체에 닿은 열은 NaN |
| 4. 기준 지평선 | `reference/` | (lat, lon, heading, hfov) → 열별 고도각(°) | `horizon.compute_horizon`(레이마칭·지구곡률·굴절) 동작. **TODO**: DEM 타일 샘플러, OSM 건물 |
| 5. 정렬·융합 | `alignment.py` | 사진 프로파일 + 기준(°) → 정렬된 기준, `location_fit`, 융합 프로파일 | 수평 이동 탐색 + 선형 적합(`photo ≈ a·ref + b`). NaN 구간을 기준으로 채움 |
| 6. 특징 | `features.py` | 융합 프로파일 → 길이 64 z-정규화 곡선 | 동작 |
| 7. 매칭 | `music/matcher.py` | 쿼리 곡선 × 카탈로그 → Top-K `similarity` | 멀티 윈도우 + 밴드 DTW 동작. **TODO**: 보정(TAU), 대규모 인덱스 |

### 좌표·단위 규약
- **Contour** = 왼→오른쪽 N개 bin, 값은 프레임 높이 정규화(0=하단, 1=상단). `null` = 신뢰 불가.
- **기준 지평선**은 내부적으로 고도각(°). 응답의 `reference_contour`는 정렬 후 사진 좌표계로 변환된 값.
- **heading**: 0=북, 시계방향. **pitch** > 0 = 위를 봄.

### 점수 정의
- `similarity` (곡별, 0..1): `exp(-DTW거리 / TAU)`. DTW 거리는 z-정규화된 곡선 간 평균 |Δ|.
  조옮김(키)·진폭에 불변, 템포 차이는 윈도우 길이(4–16박)와 DTW 밴드로 흡수.
- `location_fit` (0..1): 정렬된 사진 윤곽과 기준 지평선의 피어슨 상관. 기준 없으면 `null`.
- `static_coverage` (0..1): 이동 물체 등으로 버려지지 않은 열 비율.

### 왜 "형태 정렬"인가
폰 나침반은 5–20° 틀리고 pitch/FOV도 부정확하다. 각도를 그대로 투영하는 대신 수평 이동(±15% 프레임)과
선형 스케일/오프셋을 탐색해 맞춘다. 정밀 투영(FOV·pitch 기반)은 이후 개선 과제.

## 이동 물체 제외 전략
1. **분할**: 이동 가능한 클래스(person, car, bus, bird, …)를 `dynamic_mask`로.
2. **열 제거**: 스카이라인 지점 ±6px 안에 dynamic 픽셀이 있으면 그 열은 NaN.
3. **기준으로 채움**: GPS 기준 지평선이 있으면 NaN 구간을 정렬된 기준값으로 채움, 없으면 선형 보간.
4. (로드맵) **다중 프레임**: 2–3장 연속 촬영 후 열별 중앙값.

## 음악 데이터
- 카탈로그 = 단선율(멜로디) MIDI 음높이 + 박 길이. 샘플: `services/api/data/melodies/sample_catalog.json`
  (퍼블릭 도메인 작품의 간략한 직접 채보, 개발용).
- **저작권**: 저작권이 있는 곡의 멜로디·음원은 라이선스 확보 없이 카탈로그에 넣지 않는다.
  미리듣기는 라이선스된 API(예: 스트리밍 서비스의 공식 API)로만 연결.

## 웹 (apps/web)
- Next.js App Router, 클라이언트 페이지 하나(`src/app/page.tsx`).
- `/api/*`는 `next.config.ts`의 rewrite로 FastAPI에 프록시 → 브라우저는 같은 오리진.
- 센서: `src/lib/sensors.ts`. 위치·방향 센서는 **HTTPS 필요** → 폰 테스트는 `npm run dev:https`.
  iOS는 `DeviceOrientationEvent.requestPermission()`을 탭 핸들러 안에서 호출해야 함.
- 타입: `src/lib/types.ts`는 `app/schemas.py`를 손으로 미러링(로드맵: OpenAPI 생성).
