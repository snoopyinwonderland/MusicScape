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
| 1. 전처리 | `preprocess.py` | JPEG·PNG·HEIC, roll → RGB 배열, 수평 화각 | EXIF 방향 적용, 리사이즈, roll 수평 보정, 빈 모서리 크롭. 크롭 폭에 맞춰 화각 갱신 |
| 2. 분할 | `segmentation.py` | RGB → 하늘 마스크 | ADE20K 모델로 하늘을 분류. 모델 로드 실패 시 열별 엣지 검출 방식으로 폴백 |
| 3. 스카이라인 | `mask_cleanup.py`, `skyline.py` | 하늘 마스크, 제외 구간, 직접 그린 꺾은선 → 128칸 윤곽 | 얇은 구조 제거, 상단 연결 성분 선택, 작은 구멍 채우기. 열 높이의 중앙값을 구한 뒤 제외 bin을 NaN으로 처리하고, 꺾은선이 지나는 bin은 그 값으로 덮어씀 |
| 4. 기준 지평선 | `reference/` | (lat, lon, heading, hfov) → 열별 고도각(°) | `horizon.compute_horizon`(레이마칭·지구곡률·굴절) 동작. **TODO**: DEM 타일 샘플러, OSM 건물 |
| 5. 정렬·융합 | `alignment.py` | 사진 프로파일 + 기준(°) → 정렬된 기준, `location_fit`, 융합 프로파일 | 수평 이동 탐색 + 선형 적합(`photo ≈ a·ref + b`). NaN 구간을 기준으로 채움 |
| 6. 특징 | `features.py` | 융합 프로파일 → 길이 64 z-정규화 곡선 | 동작 |
| 7. 매칭 | `music/matcher.py` | 쿼리 곡선 × 카탈로그 → Top-K `similarity` | 멀티 윈도우 + 밴드 DTW 동작. **TODO**: 보정(TAU), 대규모 인덱스 |

### 좌표·단위 규약
- **Contour** = 왼→오른쪽 N개 bin, 값은 프레임 높이 정규화(0=하단, 1=상단). `null` = 신뢰 불가.
- **분석 프레임**은 EXIF 방향을 적용한 뒤 수평을 맞추고 중앙을 크롭한 이미지다.
  `roll_deg` 양수는 화면에서 오른쪽으로 내려가는 지평선 기울기를 뜻한다.
  API는 분석에 사용한 RGB 배열을 EXIF 없는 JPEG로 인코딩해 `preview_data_url`에 반환한다.
  웹의 첫 분석 결과, 윤곽 오버레이, 드래그 좌표는 모두 이 프레임을 사용한다.
- **기준 지평선**은 내부적으로 고도각(°). 응답의 `reference_contour`는 정렬 후 사진 좌표계로 변환된 값.
- **heading**: 0=북, 시계방향. **pitch** > 0 = 위를 봄.

### 점수 정의
- `similarity` (곡별, 0..1): `exp(-DTW거리 / TAU)`. DTW 거리는 z-정규화된 곡선 간 평균 |Δ|.
  조옮김(키)·진폭에 불변, 템포 차이는 윈도우 길이(4–16박)와 DTW 밴드로 흡수.
- `location_fit` (0..1): 정렬된 사진 윤곽과 기준 지평선의 피어슨 상관. 기준 없으면 `null`.
- `static_coverage` (0..1): 수동 제외와 직접 그린 꺾은선까지 적용한 윤곽에서 유효한 bin 수를 전체 bin 수로 나눈 값.

### 왜 "형태 정렬"인가
폰 나침반은 5–20° 틀리고 pitch/FOV도 부정확하다. 각도를 그대로 투영하는 대신 수평 이동(±15% 프레임)과
선형 스케일/오프셋을 탐색해 맞춘다. 정밀 투영(FOV·pitch 기반)은 이후 개선 과제.

## 하늘 분할

기본 설정은 `SOUNDSCAPE_SEGMENTER=semantic`, `SOUNDSCAPE_DEVICE=cpu`다.
`SOUNDSCAPE_SEGMENTATION_MODEL` 기본값은 ADE20K용 `openmmlab/upernet-convnext-tiny`다.
배포 모델 카드에 명시된 라이선스는 MIT다. [모델 카드](https://huggingface.co/openmmlab/upernet-convnext-tiny)

`uv sync --extra ml`로 설치한다. 첫 호출에서 프로세서와 모델을 로드하며 모델 ID·장치별로 캐시한다.
프로세서의 입력 해상도에서 추론하고 클래스 점수를 분석 프레임 크기로 이중선형 보간한 뒤
픽셀별 argmax를 취한다. 하늘 ID는 모델의 `config.id2label`에서 찾는다.
로드에 실패하면 `model_unavailable` 경고와 함께 heuristic 결과를 반환한다.
해당 실패도 캐시하므로 모델 설치 또는 복구 뒤에는 API를 재시작한다.

기본 3px 정사각 커널로 하늘 마스크에 closing을 적용해 얇은 선을 지운다.
`SOUNDSCAPE_SKYLINE_MIN_WIDTH_PX`는 분석 해상도 기준이며 1이면 가는 첨탑도 보존한다.
상단과 4방향으로 연결된 하늘을 남긴 뒤, 하늘에 둘러싸인 작은 구멍을 채운다.

## 이동 물체 제외 전략

1. 첫 분석 결과에서 사용자가 사람·차량·새 등이 능선을 가린 가로 구간을 드래그한다.
   빨간 띠를 탭하면 선택이 해제된다. 분할기는 하늘만 판별하며 호환 필드 `dynamic_mask`는 항상 False다.
2. **다시 분석**은 같은 원본 파일과 최초 센서값·촬영 시각을 쓰고 `excluded_ranges`만 갱신한다.
   구간은 분석 프레임 너비로 정규화한 `[start, end]` 쌍이며 최대 20개, `0 ≤ start < end ≤ 1`이다.
3. API가 겹치는 구간을 병합한다. 한 bin에서 제외 구간이 차지하는 총길이가 폭의 50% 이상이면
   그 bin을 NaN으로 바꾸고, 남은 bin으로 coverage와 기준 지평선 정렬을 계산한다.
4. 사진 윤곽은 빈 구간에서 끊긴다. 보정 윤곽은 정렬된 기준값으로 빈 구간을 먼저 채우고,
   남은 곳은 이웃 값으로 보간한다. 유효한 점이 전혀 없으면 음악 매칭을 건너뛴다.

## 윤곽 직접 그리기 (꺾은선)

자동 감지가 기본이고, 사용자가 꺾은선으로 윤곽을 그리거나 고칠 수도 있다.

1. 첫 분석 뒤 "윤곽 직접 그리기" 모드에서 사진을 탭하면 점이 추가되고 x 순서대로 이어진다.
   점은 끌어서 옮기고, 탭하면 지운다. "현재 윤곽에서 시작"은 `fused_contour`를
   RDP로 단순화해(최대 24점) 편집용 점으로 바꾼다.
2. 웹은 `manual_polyline`(`[[x, h], ...]`, 분석 프레임 기준, x는 왼→오른쪽, h는 아래→위, 0..1)을 보낸다.
   API는 2–256점, 범위 0..1, x 중복 금지를 검증하고 x 순으로 정렬한다(웹은 이웃과 0.002 이상 간격 유지).
3. 우선순위: 자동 윤곽 → 제외 구간(NaN) → **꺾은선이 x 범위 안의 bin 중심을 덮어씀**.
   즉 제외한 구간 위에 그리면 그린 값이 쓰인다. 꺾은선 범위 밖은 자동 윤곽 그대로다.
   정렬·coverage·융합·매칭은 모두 이 결합 윤곽을 쓴다.
4. 응답의 `photo_contour`는 자동 윤곽(제외 반영), `manual_contour`는 꺾은선을 bin으로 변환한 값
   (범위 밖 `null`, 안 그렸으면 필드 자체가 `null`)이다. bin 중심을 하나도 덮지 못하면
   `manual_too_short` 경고를 낸다.
5. 꺾은선과 자동 윤곽이 만나는 경계에서는 높이가 불연속일 수 있다. 매칭은 z-정규화 곡선을 쓰므로
   큰 문제는 아니지만, 필요하면 경계 스무딩을 후속 과제로 둔다.

### 실사진 평가

`services/api`에서 `uv run python scripts/label_skyline.py 사진경로`를 실행한다.
능선을 왼쪽부터 클릭하고 Enter를 누르면 같은 이름의 JSON에 128개 높이가 저장된다.
사진 출처와 라이선스는 [fixture 목록](../services/api/tests/fixtures/photos/README.md)에 기록한다.

`uv run --extra ml python scripts/eval_skyline.py`로 두 분할기를 같은 프레임에서 비교한다.
MAE는 예측과 라벨이 모두 있는 bin의 평균 절대 높이 오차(사진 높이 비율)이며,
평가 coverage는 라벨이 있는 bin 중 예측이 나온 비율이다. 모델 폴백이 발생하면 평가를 중단한다.
기본 단위 테스트는 오프라인으로 실행한다. 실제 체크포인트 검사는 환경 변수
`SOUNDSCAPE_RUN_MODEL_TESTS=1`을 설정하고 `uv run --extra ml pytest -m model`로 실행한다.

## 음악 데이터

멜로디 출처는 `MelodySource`(`app/music/source.py`) 뒤에 숨긴다. `SOUNDSCAPE_MELODY_SOURCE`:

- `shape_index`(기본): MusicSearch 데이터로 만든 **윤곽 색인**(`data/shape-index/`, git 제외).
  색인이 없으면 샘플로 폴백하고 `melody_index_unavailable` 경고를 낸다.
- `sample`: 손 채보 퍼블릭 도메인 7곡(`data/melodies/sample_catalog.json`). 테스트와 개발용.
- `GET /api/v1/melody-source`가 현재 출처, 곡 수, 라이선스 범위, 폴백 사유를 돌려준다.

### 윤곽 색인 (MusicSearch → Soundscape)
MusicSearch(`K:\MusicSearch`)의 기존 색인은 음정 3-gram으로 **같은 음정**을 찾는 구조라,
연속 곡선인 능선과는 맞지 않는다. 같은 데이터에서 **모양 비교용 색인**을 따로 만든다.
Music Composition 데이터는 반주 마디·화성 통계라 선율 목록으로 쓰지 않는다.

```powershell
cd services/api
uv run python scripts/build_shape_index.py --musicsearch K:/MusicSearch            # 공개 저작물
uv run python scripts/build_shape_index.py --musicsearch K:/MusicSearch --licenses all  # 내부 연구용
```

- 입력(읽기 전용): `search-index-v2/search.sqlite`. 제목·작곡가·주선율 점수·라이선스와
  stream별 음표 JSON(MIDI 음높이 `p`, 시작 `o`·길이 `d`(4분음표 단위), 마디 `m`, 마디 안 박 `b`,
  못갖춘마디는 `mn == "0"`)을 쓴다. `youtube-matches.json`(대표 영상)이 있으면 미리듣기 링크로 쓴다.
- 선택: 기본 `open` = 라이선스 `publicdomain`·`cc-zero` 또는 접근 정책 `public-domain`,
  그리고 `license_conflict` 없음. 작품마다 주선율 점수가 가장 높은 stream 하나(점수 ≥ 0.6).
  2026-12-03 v2 빌드: 31,529곡, 구간 1,118,742개, 약 175MB, 117초.
- 색인 v2 파일: 음표 열마다 하나씩 `pitches/onsets/durations/measures/beats/pickups.npy`를 두고,
  `offsets.npy`로 곡을 나눈다. v1 색인은 버전이 달라 거부되므로 다시 빌드해야 한다.
- 모양 비교 축: 음표 순서(리듬 무시). 능선의 가로축을 시간 대신 "음표 순서"로 본다.
  리듬은 결과 표시(오선)와 재생에만 쓴다.
- 발췌(`MusicMatch.excerpt`): 일치 구간이 걸친 **마디 전체**를 마디(시작·길이·못갖춘마디)와
  음표(시작·길이·마디·일치 여부) 목록으로 돌려준다. 96음을 넘으면 구간 ±4음으로 줄인다.
- 구간: 16·24·32음, 절반씩 겹침. 같은 모양 구간은 하나만, 굴곡 2번 미만이나 표준편차 1반음 미만은 제외.
- 검색: 32점 z-정규화 벡터의 상관(내적)으로 후보 4,000구간 → 작품·제목당 1개, 200개 →
  64점 밴드 DTW로 최종 순위. 일치율은 샘플 매칭과 같은 `exp(-DTW / TAU)`. 질의당 약 0.15초.
- 결과의 `melody_start`/`melody_end`는 그 곡 주선율의 음표 번호(0부터)다.

### 길이 제한 (너무 짧은 윤곽 거르기)
짧거나 굴곡이 거의 없는 윤곽은 거의 모든 곡과 비슷하게 나온다. 양쪽에 하한을 둔다.

| 대상 | 조건 | 설정 / 상수 | 어기면 |
|---|---|---|---|
| 사진 윤곽 | 유효 윤곽(자동+직접 그림)이 화면 폭의 40% 이상 | `SOUNDSCAPE_MIN_QUERY_SPAN=0.4` | 매칭 안 함, `query_too_short` |
| 사진 윤곽 | 의미 있는 굴곡 2번 이상 | `SOUNDSCAPE_MIN_QUERY_TURNS=2` | 매칭 안 함, `query_too_simple` |
| 멜로디 구간 | 16음 이상 | `shape_index.MIN_WINDOW_NOTES` | 색인 안 함 |
| 멜로디 구간 | 굴곡 2번 이상, 각 굴곡 2반음 이상 | 빌드 `--min-turns` | 색인 안 함 |

"굴곡"은 `features.count_turns`의 지그재그 기준이다. 전체 높이 범위의 15% 이상 되돌아올 때만
방향 전환으로 센다. 봉우리 하나(오르고 내림)는 1번, 봉우리 둘은 3번이다.
알려진 경향: 현재는 16음 구간이 상위에 많이 오른다. 길이별 가중이나 정규화는 후속 조정 과제다.

- **저작권**: `--licenses all` 색인은 저작권 곡(research-preview 등)을 포함하므로 내부 연구용으로만 쓴다.
  공개 서비스에는 `open` 색인만 쓴다.

## 소리 (apps/web/src/lib/melody.ts, player.ts)

악보를 그리지 않고 Web Audio로 바로 재생한다. 악기는 **피아노(기본), 뮤직박스, 첼로** 중에서 고른다.
고른 악기는 스카이라인과 매칭 구간 재생 모두에 쓰인다.

| 악기 | 샘플 (`apps/web/public/samples/<악기>/<midi>.mp3`) | 편한 음역(옥타브 이동 기준) | 음 끝 처리 |
|---|---|---|---|
| 피아노 | A0–C8, 30개, 656KB (MusicSearch에서 복사) | G3–E6 | 0.18초 줄어듦 |
| 뮤직박스 | C4–A7, 16개, 239KB (gleitz/midi-js-soundfonts에서 내려받음) | C5–E7 | 샘플이 자연히 끝날 때까지 울림(최대 1.2초 더) |
| 첼로 | C2–A5, 16개, 400KB (MusicSearch에서 복사) | G2–D5 | 0.12초 줄어듦 |

- 모두 FluidR3_GM(Frank Wen), **CC BY 3.0**이다. 출처는 `public/samples/README.md`와 화면 문구에 남긴다(라이선스 조건).
- 3반음 간격이라, 각 음은 가장 가까운 샘플(최대 1반음 차이)을 재생 속도로 조옮김해 낸다.
  필요한 샘플만 첫 재생 때 받아 캐시한다.
- 악기 음역에 맞추려고 선율 전체를 **옥타브 단위로만** 옮긴다(조성은 그대로).
  예: 스카이라인 선율(C4 부근)은 첼로에서 한 옥타브 아래로, 뮤직박스에서 한 옥타브 위로 간다.
- 샘플을 못 받으면 삼각파 합성음으로 대신하고 콘솔에 경고를 남긴다.

- **내 스카이라인 듣기**: 윤곽에는 조성이 없으므로 사용자가 **으뜸음(12개)과 음계**를 고른다.
  음계는 장조, 단조, 장조 5음, 단조 5음이다. 기본값은 C장조, 24음, 100 BPM.
  - 보정된 윤곽을 N음(16/24/32)으로 다시 샘플링한다. 가장 낮은 곳은 으뜸음(C4–B4 사이)에,
    가장 높은 곳은 1.5옥타브 위 음계음에 대응시킨다.
  - 이웃한 같은 음은 하나로 묶어 길게 낸다(능선의 평평한 부분 = 긴 음). 빈 구간은 선형 보간한다.
- **이 구간 듣기**: 발췌에서 일치한 음들을 **원래 조성과 원곡 리듬 그대로**(4분음표 = 1박, 쉼표 포함) 재생한다.
  - 재생하는 동안 그 선율을 스카이라인의 높이 범위에 맞춰(z-점수) 사진 위에 보라색 점선으로 그린다.
- **일치 구간 악보**: 결과마다 발췌 마디를 오선에 그린다. 렌더러는 **Verovio 6.3.0**(LGPL-3.0-or-later)이다.
  MusicSearch와 같은 버전이고, 불러오는 방식도 같다(`lib/verovio.ts`, WASM 약 7MB, 첫 악보 때 한 번만 로드).
  - 변환: 발췌 → MEI(`lib/mei.ts`). 쓴 음표마다 `xml:id`(`n<음 번호>p<조각 번호>`)를 붙이고 발췌 음과의 대응표를 만든다.
    붙임줄로 나뉜 음은 조각이 여러 개다.
  - 색: 그 id로 SVG 요소를 찾아 칠한다. 흰 바탕·검은 오선에 일치한 음은 보라, 앞뒤 음은 회색, 재생 중인 음은 빨강.
  - 표시: 한 줄로(줄바꿈 없음) 자연 간격으로 그리고, 악보가 카드보다 넓으면 옆으로 스크롤한다(scale 58).
  - 변환 규칙:
    - 박자표는 가장 흔한 마디 길이로, 조표는 추정 조성으로 정한다(MEI 5라서 `<keySig>` 요소로 넣음).
    - 마디 안 빈 곳은 쉼표로 채운다(못갖춘마디 제외).
    - 마디를 넘는 음과 한 음표로 못 쓰는 길이는 붙임줄로 나눈다.
    - 셋잇단음은 `<tuplet num="3" numbase="2">`로 쓴다.
    - 8분음표 이하는 박 단위로 `<beam>`으로 묶는다.
    - 임시표는 마디 단위로 관리하고, 필요하면 제자리표를 붙인다. 붙임줄로 이어진 음에는 임시표를 다시 붙이지 않는다.
    - 낮은 선율(중앙값 < A3)은 낮은음자리표로 쓴다.
  - `tests/mei.test.mjs`는 Node에서 실제 Verovio로 MEI를 읽어, 모든 id와 조표가 그려지는지까지 확인한다.
- **조성 추정**: Krumhansl–Schmuckler 방식으로 매칭 구간의 장·단조를 추정해 결과마다 "(추정)"으로 표시한다.
  "1위 곡 조성으로" 버튼은 그 추정값을 스카이라인 조성 선택에 넣는다. 16음 안팎이라 틀릴 수 있다.
- 한 번에 하나만 재생한다. 새로 재생하거나 새 분석 결과가 오면 이전 재생을 멈춘다.
  진행선은 재생 시간에 비례해 사진 위를 가로지른다.

## 웹 (apps/web)
- Next.js App Router, 클라이언트 페이지 하나(`src/app/page.tsx`).
- `/api/*`는 `next.config.ts`의 rewrite로 FastAPI에 프록시 → 브라우저는 같은 오리진.
- 센서: `src/lib/sensors.ts`. 위치·방향 센서는 **HTTPS 필요** → 폰 테스트는 `npm run dev:https`.
  iOS는 `DeviceOrientationEvent.requestPermission()`을 탭 핸들러 안에서 호출해야 함.
- 타입: `src/lib/types.ts`는 `app/schemas.py`를 손으로 미러링(로드맵: OpenAPI 생성).
