# MusicScape — Architecture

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
| 4. 기준 지평선 | `reference/` | 좌표·방위·수평 화각·눈높이·시정 → 열별 고도각(°) | 로컬 DEM을 쌍선형 보간하고 거리별 간격·지구곡률·굴절을 반영. 시정과 건물 검색 반경(기본 3km) 안의 건물 외곽선과 교차하는 방위에서는 지붕 고도각도 반영 |
| 5. 정렬·융합 | `alignment.py`, `conditions.py` | 사진 프로파일 + 기준(°) → 정렬된 기준, `location_fit`, 융합 프로파일 | 수평 이동 탐색 + 선형 적합(`photo ≈ a·ref + b`). NaN 구간을 기준으로 채움 |
| 6. 특징 | `features.py` | 융합 프로파일 → 길이 64 z-정규화 곡선 | 동작 |
| 7. 매칭 | `music/shape_index.py`, `music/calibration.py` | 쿼리 곡선 × 색인 → Top-K `similarity` | 상관 후보 + 밴드 DTW. 일치율은 무작위 능선 대비 보정 |

### 좌표·단위 규약
- **Contour** = 왼→오른쪽 N개 bin, 값은 프레임 높이 정규화(0=하단, 1=상단). `null` = 신뢰 불가.
- **분석 프레임**은 EXIF 방향을 적용한 뒤 수평을 맞추고 중앙을 크롭한 이미지다.
  `roll_deg` 양수는 화면에서 오른쪽으로 내려가는 지평선 기울기를 뜻한다.
  API는 분석에 사용한 RGB 배열을 EXIF 없는 JPEG로 인코딩해 `preview_data_url`에 반환한다.
  웹의 첫 분석 결과, 윤곽 오버레이, 드래그 좌표는 모두 이 프레임을 사용한다.
- **기준 지평선**은 내부적으로 고도각(°). 응답의 `reference_contour`는 정렬 후 사진 좌표계로 변환된 값.
- **heading**: 0=북, 시계방향. **pitch** > 0 = 위를 봄.

### 점수 정의
- `similarity` (곡별, 0..1, 화면의 "일치율"): **굴곡 수가 같은 무작위 능선 중, 이 곡보다 덜 맞는 능선의 비율.**
  DTW 거리는 z-정규화된 곡선 간 평균 |Δ|이고, 조옮김(키)·진폭에 불변이다.
  - 왜 보정하나: 구간이 110만 개라 아무 매끈한 곡선도 비슷한 구간을 찾는다. 예전 `exp(-DTW / TAU)`는
    무작위 능선에도 중앙값 84%(72–90%)를 주었고, 곡 선율을 그대로 그린 능선(96%)과 차이가 작았다.
  - 보정 후: 무작위 능선은 0–100%에 고르게 퍼지고(중앙값 약 50%), 곡 선율을 그대로 그리면 100%가 나온다.
  - 굴곡 구간 [2], [3–4], [5–7], [8+]마다 따로 잰다. 2굴곡 능선의 무작위 최근접 거리 중앙값은 0.084,
    8굴곡 이상은 0.26으로, 단순한 능선일수록 우연히 잘 맞기 때문이다.
  - 기준 분포는 `scripts/calibrate_shape_index.py`가 무작위 능선(능선·언덕·잡음 산책·도시 블록) 600개로 재서
    색인 폴더의 `calibration.json`에 둔다(구간 수가 다르면 무시). `build_shape_index.py`가 끝에 자동 실행한다.
    파일이 없으면 예전 점수를 쓰고 `score_uncalibrated` 경고를 낸다. 샘플 카탈로그(개발용)는 예전 점수 그대로다.
- `location_fit` (0..1): 정렬된 사진 윤곽과 기준 지평선의 피어슨 상관. 기준 없으면 `null`.
- `static_coverage` (0..1): 수동 제외와 직접 그린 꺾은선까지 적용한 윤곽에서 유효한 bin 수를 전체 bin 수로 나눈 값.

### 왜 "형태 정렬"인가
폰 나침반은 5–20° 틀리고 pitch/FOV도 부정확하다. 각도를 그대로 투영하는 대신 수평 이동(±15% 프레임)과
선형 스케일/오프셋을 탐색해 맞춘다. 정밀 투영(FOV·pitch 기반)은 이후 개선 과제.

## 좌표에서 계산하는 기준 지평선

사진 분석은 `MUSICSCAPE_REFERENCE_PROVIDER=dem`일 때 같은 관측점의 기준을 정렬·융합한다.
관측점에 표고가 없거나 모든 광선에 데이터가 없으면 `reference_unavailable`을 반환한다.
두 지도 API는 사진 설정과 독립적으로 로컬 데이터를 사용한다. 업로드나 지도 요청 중에는 외부 지리 서비스를 호출하지 않는다.

- `POST /api/v1/viewpoint`는 위도·경도·방위와 수평 화각(기본 60°)에서 128개 열의 고도각을 계산한다. `horizon_deg`는 도 단위이고 `horizon.samples`는 그 시야의 최저·최고각을 0–1로 바꾼 표시값이다. 평평한 시야는 0.5, 결측은 양쪽에서 `null`이다. 사진과 같은 굴곡·coverage 조건과 음악 검색을 적용한다.
- `POST /api/v1/viewpoint/scan`은 북쪽부터 시계방향으로 0.5°마다 지평선을 한 번 계산한다. 이 720개 값에서 화각별 창을 추출해 상관점수를 계산하고, 상위 6개 방향을 DTW로 재정렬한다. 이웃 방향(북쪽 경계 포함)에서 같은 곡이 나오면 가장 높은 점수의 방향을 남긴다. 유효한 곡이 없으면 방향 목록은 비고 `best_heading_deg`는 `null`이다.
- 관측 표고는 지면 + 눈높이(기본 1.6m)다. 각 관측점과 건물 바닥에서 DTM을 우선하고, 결측이면 DSM의 주변 원판(기본 반경 60m, 중심 포함 13개 보간점)으로 추정한다. 중심을 뺀 이웃 12점에 2차 곡면을 맞춰 중심까지 늘인 뒤, 그 곡면보다 가장 깊이 내려간 이웃(도로·빈터)만큼 낮춘다. 결과는 원판 최솟값과 중심 DSM 사이로 제한한다. 단순 최솟값은 정상·능선에서 비탈 아래를 땅으로 잡아 관측자를 구덩이에 세웠다(백운대 정상 360° 고도각 40–52°). 2차 곡면은 정상의 볼록함을 따라가므로 -1–0°가 된다. 이웃 표본이 전부 결측이면 중심 DSM으로 돌아간다. 장애물을 검사하는 광선은 그대로 DSM을 따른다. 광선은 2km까지 30m 간격, 이후에는 거리에 비례해 간격을 넓혀 기본 50km까지 진행한다. 지구 곡률과 표준 굴절 계수 0.13을 적용한다. 건물은 지역 평면에서 외곽선과 광선의 교차를 구하고 더 높은 고도각을 취한다. 관측점을 포함하는 건물 벽은 제외하고 `observer_in_building`을 알린다. 지도 응답 `ground_source`는 관측점에 적용한 `dtm`, `surface_min`, `surface` 중 하나다. 후자의 두 경우 `ground_estimated`, `ground_from_surface`를 각각 반환한다. 관측 고도 자체가 없으면 마지막 후보인 `surface`와 `reference_unavailable`을 반환한다.
- 타일 경계 상자로 읽을 범위를 좁히고 열린 파일을 최대 8개 캐시한다. 스캔 결과는 좌표를 소수 다섯째 자리로 반올림하고 눈높이·시정·화각·간격·설정·데이터 공급자별로 최근 64개를 프로세스 메모리에 둔다. 로컬 데이터를 교체한 후 서버를 재시작해 캐시를 갱신한다.

### 눈높이·시정과 조건 기록

사진과 지도에서 건물 층수를 고르면 땅 위 눈높이를 `층 × 3 + 1.6`m로 계산한다. 기본은 1.6m이며 직접 입력 범위는 0m 초과 1000m 이하다. 관측 표고는 위에서 구한 지면에 이 높이를 더한 값이다. GPS 고도는 센서 기록에만 포함한다. 시정을 지정하면 지형 광선의 최대 거리를 설정 상한과 시정 중 작은 값으로 줄인다. 건물 광선에도 이 상한을 적용한다. 가까운 나무와 건물이 먼 지형을 가릴 때에는 가까운 윤곽이 남는다.

사진에 방위가 있고 DEM을 사용할 때는 입력 높이와 1.6·5·10·20·40·80·150m에서 같은 방위 표본을 비교한다. 지형 표고와 건물 교차점은 한 번 읽고, 높이별로 고도각과 사진 윤곽의 정렬 적합도(`location_fit`)를 구한다. 입력 높이의 적합도를 측정할 수 있고 최고 후보가 이를 0.1 이상 올릴 때만 그 높이를 채택한다. 응답의 `conditions.eye_height`에는 채택한 높이, 출처(`default`, `user`, `photo`), 적합도를 구한 후보별 점수가 담긴다. 지도에서는 선택한 높이를 그대로 쓴다. 곡의 일치율은 위의 보정된 점수 정의를 따른다.

세 API 응답의 `conditions`는 선택한 시정, 거리 상한, 지면 출처, 수평 화각과 그 출처를 돌려준다. 사진 화각은 요청 힌트, EXIF 35mm 환산 초점거리, 기본 66° 순으로 결정한다. EXIF와 기본값은 긴 변 기준이므로 세로 3:4 기본 프레임의 수평 화각은 약 51.9°다. 수평 보정으로 잘라낸 뒤의 화각을 기록한다. 사진에서는 사용 가능한 GPS·나침반 정확도, GPS 고도와 촬영 시각도 반환한다. 지도에서 읽지 않은 센서값과 촬영 시각은 `null`이다.

웹에서는 카메라를 열기 전에 조건을 선택한다. 카메라는 셔터 시점, 앨범은 첫 분석 시점의 센서값을 사용한다. 결과에서 조건을 바꾸고 다시 분석하면 같은 사진과 센서 기록을 재사용한다. **이 조건 기억하기**를 켜면 브라우저가 선택값과 이후 계산 결과 최대 20개를 `musicscape.*` localStorage 키에 저장한다. 각 기록에는 소수 셋째 자리로 반올림한 좌표와 응답의 조건만 들어간다. **저장 기록 지우기**로 저장된 선택값과 이력을 지울 수 있다. 서버는 조건 이력을 보관하거나 좌표를 로그에 남기지 않는다.

같은 위치에서 네 가지 조건으로 계산한 지평선과 곡은 [남산 검증 결과](validation/m2-d.md)에서 비교할 수 있다.

### 데이터 준비

`services/api`에서 실행한다. API가 ML 분할도 사용한다면 설치 시 `--extra ml`을 함께 지정한다.

```powershell
uv sync --extra geo
uv run --extra geo python scripts/fetch_dem.py --bbox 126 37 128 39
uv run --extra geo python scripts/fetch_dem.py --bbox 126 33 127 34
uv run --extra geo python scripts/fetch_buildings.py --osm https://download.geofabrik.de/asia/south-korea-latest.osm.pbf
```

범위를 생략하면 DEM 다운로드가 대한민국 범위의 공개 타일을 선택한다. 육지 주변까지 포함할 때는 최대 광선 거리만큼 여유를 둔다. 수관·지붕을 포함하는 고해상도 **DSM**은 `MUSICSCAPE_PREFERRED_DEM_DIR`에 둔다. 맨땅 **DTM** GeoTIFF는 별도 폴더(예: `data/dem/ground/`)에 복사하고 `MUSICSCAPE_GROUND_DEM_DIR`를 그 경로로 설정한다. 표고 단위는 미터이며 DSM과 수직 기준을 맞춘다. DTM 폴더는 관측점·건물 바닥 전용이다. 추정 반경은 `MUSICSCAPE_GROUND_RADIUS_M`로 조절한다. 투영 좌표계를 파일에서 읽고 우선 타일의 결측은 GLO-30으로 보완한다.

건물 도구의 `--molit`에 국토교통부에서 받은 SHP/ZIP/GeoJSON 파일 또는 직접 다운로드 HTTPS 주소를 전달한다. `--height-field`와 `--levels-field`에는 배포본의 데이터 명세에서 확인한 필드명을 넣는다. `--osm`과 한 명령에 함께 주면 두 출처를 담은 SQLite R-tree 색인을 만든다. 두 옵션 모두 여러 번 쓸 수 있다. 높이(m)를 우선하고 없으면 지상층수 × 3.2m를 쓴다. 두 값이 모두 없는 건물은 제외한다. 같은 건물의 외곽선이 겹치면(겹친 면적이 작은 쪽의 절반 초과) 국토교통부 자료를 우선한다. 원본과 완성 DB는 로컬에서 관리한다.

해외 도시처럼 좁은 범위만 필요하면 `--overpass 서 남 동 북`(도, 여러 번 가능)으로 공개 Overpass API에서 그 상자 안의 높이·층수가 있는 OSM 건물만 받는다. 서버가 바쁘면(429·502·503·504) 기다렸다 다시 묻는다. `--keep`을 함께 주면 이미 있는 DB의 건물(예: 서울)을 새 스냅숏에 그대로 옮긴다. 이 옵션이 없으면 DB는 이번 입력만으로 새로 만들어진다. 도시 걷기의 런던·파리·상하이·뉴욕·도쿄는 각 길 양쪽 2.5km 상자로 받았다. OSM은 도시마다 높이 정보 채움 정도가 달라서, 높이가 없는 건물은 윤곽에서 빠진다.

### 출처, 이용 조건과 해석

- **Copernicus DEM GLO-30**은 약 30m 격자의 표면고도 모델(DSM)이다. 공개 GLO-30의 사용·가공·재배포 시 제품 라이선스의 출처·면책 표기를 따른다. 이 문서의 전망점 그림에도 아래 표기가 적용된다. [Copernicus 제품 설명](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM) · [라이선스](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf) · [공개 타일과 배포 범위](https://copernicus-dem-30m.s3.amazonaws.com/readme.html)
- **국토지리정보원 수치표고모델**은 공개 범위와 이용 조건이 해상도·배포본에 따라 다르다. 국토지리정보원 제공 규정 제55조와 개별 자료의 제공·공개 조건을 확인한 뒤 허가된 지면 모델 파일을 DTM 디렉터리에 둔다. 90m 공개 자료의 조건이 5m 자료에도 적용된다고 가정하지 않는다. [제공 규정](https://www.law.go.kr/LSW/admRulInfoP.do?admRulSeq=2100000272806&chrClsCd=010201) · [공공데이터포털 DEM](https://www.data.go.kr/data/15059920/fileData.do)
- **OpenLandMap GEDTM30**은 전 지구 약 30m DTM이다. 데이터는 CC BY 4.0으로 상업 이용·가공이 가능하다. 사용하는 버전의 저자, DOI, 라이선스와 변경(예: 관심 영역 잘라내기)을 표시한다. 필요한 영역을 미터 단위 GeoTIFF로 잘라 DTM 폴더에 배치한다. [원본 배포·인용 정보](https://zenodo.org/records/14900181) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **국토교통부 GIS건물통합정보** 공개 WFS는 공공누리 제1유형(출처표시)이다. 실제 쓰는 배포본의 제공기관·기준일·이용 조건을 보관한다. **OSM** 건물은 © OpenStreetMap contributors, ODbL 1.0이다. 공개 결과에 출처를 표기하고 파생 데이터베이스를 배포할 때에는 ODbL의 동일조건 의무를 확인한다. [국토교통부 WFS](https://www.data.go.kr/data/15123970/openapi.do) · [Geofabrik 대한민국 추출본](https://download.geofabrik.de/asia/south-korea.html) · [OSM 저작권과 라이선스](https://www.openstreetmap.org/copyright)
- 수목·전선·안테나 등은 개별 장애물로 모델링하지 않는다. 수관과 지붕은 DSM에 남아 먼 능선을 가릴 수 있다. 30m 격자에서 개별 가로수·가는 구조물은 거의 분리되지 않는다. DTM 없이 주변 표면으로 추정하면 뾰족한 바위 봉우리에서는 몇 m 낮게(2차 곡면이 끝을 못 따라감), 넓은 지붕이나 빈틈없는 숲 아래에서는 높게 추정할 수 있다. 30m DSM 자체도 뾰족한 정상을 깎는다(백운대 DSM 최고 801m, 실제 836m). 층고 추정, 건물 누락, 표고 해상도와 관측위치 오차도 영향을 준다. 바다와 타일 부재는 결측으로 취급하며, 광선 일부만 자료가 있어도 관측된 표본으로 최댓값을 구하므로 먼 능선이 빠질 수 있다.

> produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved
>
> The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.

[M2-A 검증 조건](validation/m2-a.md) · [M2-C 지면 기준 변경 전후 비교](validation/m2-c.md)

## 하늘 분할

기본 설정은 `MUSICSCAPE_SEGMENTER=semantic`, `MUSICSCAPE_DEVICE=cpu`다.
`MUSICSCAPE_SEGMENTATION_MODEL` 기본값은 ADE20K용 `openmmlab/upernet-convnext-tiny`다.
배포 모델 카드에 명시된 라이선스는 MIT다. [모델 카드](https://huggingface.co/openmmlab/upernet-convnext-tiny)

`uv sync --extra ml`로 설치한다. 첫 호출에서 프로세서와 모델을 로드하며 모델 ID·장치별로 캐시한다.
프로세서의 입력 해상도에서 추론하고 클래스 점수를 분석 프레임 크기로 이중선형 보간한 뒤
픽셀별 argmax를 취한다. 하늘 ID는 모델의 `config.id2label`에서 찾는다.
로드에 실패하면 `model_unavailable` 경고와 함께 heuristic 결과를 반환한다.
해당 실패도 캐시하므로 모델 설치 또는 복구 뒤에는 API를 재시작한다.

기본 3px 정사각 커널로 하늘 마스크에 closing을 적용해 얇은 선을 지운다.
`MUSICSCAPE_SKYLINE_MIN_WIDTH_PX`는 분석 해상도 기준이며 1이면 가는 첨탑도 보존한다.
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

1. 첫 분석 뒤 "윤곽 직접 그리기" 모드에서 빈 곳을 탭하면 점이 추가되고 x 순서대로 이어진다(왼쪽부터
   탭하면 차례로 그려진다). "현재 윤곽에서 시작"은 `fused_contour`를 RDP로 단순화해(최대 24점) 편집용 점으로
   바꾼다. 손가락에 맞춘 조작(`src/components/ContourOverlay.tsx`, `src/lib/polyline.ts`):
   - **따라 긋기**: 선택된 점이 없을 때 끌면 그은 길(방향·흔들림 무관)이 그 x 범위의 점을 대신한다
     (`replaceSpan`: x 정렬, 0.002 간격으로 솎고 RDP 단순화). 있는 윤곽의 틀린 부분만 고칠 때 쓴다.
   - **점 고르기·옮기기**: 점 근처(터치 28px, 마우스 12px, `nearestPoint`)를 탭하면 그 점이 선택된다. 선택된
     동안에는 화면 어디서 끌어도 손가락이 움직인 만큼 점이 따라온다(`dragBy`, 트랙패드 방식이라 손가락이
     점을 가리지 않는다). 점 위 ×로 지우고, 빈 곳을 탭하면 선택이 풀린다. 탭 판정은 터치 8px, 마우스 3px.
   - 편집 중에는 사진 `img`가 터치를 받지 않고(`pointer-events: none`, `-webkit-touch-callout: none`,
     `contextmenu` 차단) 길게 눌러도 사진이 들리거나 저장 메뉴가 뜨지 않는다.
   - 사진 아래 "수정 반영"은 제외 구간·꺾은선이 마지막 분석 때와 다르면 켜지고, 누르면 같은 사진·센서로 다시
     분석한다.
2. 웹은 `manual_polyline`(`[[x, h], ...]`, 분석 프레임 기준, x는 왼→오른쪽, h는 아래→위, 0..1)을 보낸다.
   API는 2–256점, 범위 0..1, x 중복 금지를 검증하고 x 순으로 정렬한다(웹은 이웃과 0.002 이상 간격 유지).
3. 우선순위: 자동 윤곽 → 제외 구간(NaN) → **꺾은선이 x 범위 안의 bin 중심을 덮어씀**.
   즉 제외한 구간 위에 그리면 그린 값이 쓰인다. 꺾은선 범위 밖은 자동 윤곽 그대로다.
   정렬·coverage·융합·매칭은 모두 이 결합 윤곽을 쓴다.
4. 응답의 `photo_contour`는 자동 윤곽(제외 반영), `manual_contour`는 꺾은선을 bin으로 변환한 값
   (범위 밖 `null`, 안 그렸으면 필드 자체가 `null`)이다. bin 중심을 하나도 덮지 못하면
   `manual_too_short` 경고를 낸다.
5. 가는 가시 빼기(선택, `CaptureMeta.remove_thin_spikes`, 기본 꺼짐): 전봇대·가로등처럼 폭이 좁게 솟은 곳은
   `mask_cleanup`의 3px 닫힘으로는 남는다. 켜면 bin으로 묶기 전 열 높이에 1-D 회색 열림(창 = 프레임 폭의
   `spike_max_width_fraction` 2.5%)을 적용해, 그보다 좁고 `spike_min_rise`(높이의 2%) 이상 솟은 열을 NaN으로 둔다
   (`skyline.remove_thin_spikes`). 그 자리는 융합에서 기준 지평선이나 보간으로 채워지고, 넓은 건물·능선은 그대로다.
   가는 탑·첨탑도 빠질 수 있어 자동이 아니라 옵션이다. 뺀 곳의 수는 `thin_spikes_removed: N` 경고로 알린다.
   웹은 사진 아래 "전봇대처럼 가늘게 솟은 것 빼기"로 켜고, 바꾸면 "수정 반영"이 켜진다.
6. 꺾은선과 자동 윤곽이 만나는 경계에서는 높이가 불연속일 수 있다. 매칭은 z-정규화 곡선을 쓰므로
   큰 문제는 아니지만, 필요하면 경계 스무딩을 후속 과제로 둔다.

### 실사진 평가

`services/api`에서 `uv run python scripts/label_skyline.py 사진경로`를 실행한다.
능선을 왼쪽부터 클릭하고 Enter를 누르면 같은 이름의 JSON에 128개 높이가 저장된다.
사진 출처와 라이선스는 [fixture 목록](../services/api/tests/fixtures/photos/README.md)에 기록한다.

`uv run --extra ml python scripts/eval_skyline.py`로 두 분할기를 같은 프레임에서 비교한다.
MAE는 예측과 라벨이 모두 있는 bin의 평균 절대 높이 오차(사진 높이 비율)이며,
평가 coverage는 라벨이 있는 bin 중 예측이 나온 비율이다. 모델 폴백이 발생하면 평가를 중단한다.
기본 단위 테스트는 오프라인으로 실행한다. 실제 체크포인트 검사는 환경 변수
`MUSICSCAPE_RUN_MODEL_TESTS=1`을 설정하고 `uv run --extra ml pytest -m model`로 실행한다.

## 음악 데이터

멜로디 출처는 `MelodySource`(`app/music/source.py`) 뒤에 숨긴다. `MUSICSCAPE_MELODY_SOURCE`:

- `shape_index`(기본): MusicSearch 데이터로 만든 **윤곽 색인**(`data/shape-index/`, git 제외).
  색인이 없으면 샘플로 폴백하고 `melody_index_unavailable` 경고를 낸다.
- `sample`: 손 채보 퍼블릭 도메인 7곡(`data/melodies/sample_catalog.json`). 테스트와 개발용.
- `GET /api/v1/melody-source`가 현재 출처, 곡 수, 라이선스 범위, 폴백 사유를 돌려준다.

### 윤곽 색인 (MusicSearch → MusicScape)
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
- 쇼케이스 곡 목록: `scripts/pick_showcase_songs.py`가 이 색인에서 곡을 골라 `scripts/showcase_songs.json`(커밋함)에 쓰고,
  `scripts/build_showcase.py`가 손으로 고른 곡(`SONGS`)과 합친다. 업로더가 적은 라이선스는 믿지 않고,
  제목에서 찾은 작곡가가 1929년까지 세상을 떠난 곡만 쓴다(1930년 전 출판, 미국·유럽·한국 모두 퍼블릭 도메인).
  작곡가를 모르거나 사망 연도가 넘는 곡은 뺀다. 편곡 수가 많은 제목부터, 첫 8걸음이 같은 곡은 하나만.
- 색인 v2 파일: 음표 열마다 하나씩 `pitches/onsets/durations/measures/beats/pickups.npy`를 두고,
  `offsets.npy`로 곡을 나눈다. v1 색인은 버전이 달라 거부되므로 다시 빌드해야 한다.
- 모양 비교 축: 음표 순서(리듬 무시). 능선의 가로축을 시간 대신 "음표 순서"로 본다.
  리듬은 결과 표시(오선)와 재생에만 쓴다.
- 발췌(`MusicMatch.excerpt`): 일치 구간이 걸친 **마디 전체**를 마디(시작·길이·못갖춘마디)와
  음표(시작·길이·마디·일치 여부) 목록으로 돌려준다. 96음을 넘으면 구간 ±4음으로 줄인다.
- 구간: 16·24·32음, 절반씩 겹침. 같은 모양 구간은 하나만, 굴곡 2번 미만이나 표준편차 1반음 미만은 제외.
- 검색: 32점 z-정규화 벡터의 상관(내적)으로 후보 4,000구간 → 작품·제목당 1개, 200개 →
  64점 밴드 DTW로 최종 순위. 일치율은 위 "점수 정의"의 보정값. 질의당 약 0.15초.
- 결과의 `melody_start`/`melody_end`는 그 곡 주선율의 음표 번호(0부터)다.

### 길이 제한 (너무 짧은 윤곽 거르기)
짧거나 굴곡이 거의 없는 윤곽은 거의 모든 곡과 비슷하게 나온다. 양쪽에 하한을 둔다.

| 대상 | 조건 | 설정 / 상수 | 어기면 |
|---|---|---|---|
| 사진 윤곽 | 유효 윤곽(자동+직접 그림)이 화면 폭의 40% 이상 | `MUSICSCAPE_MIN_QUERY_SPAN=0.4` | 매칭 안 함, `query_too_short` |
| 사진 윤곽 | 의미 있는 굴곡 2번 이상 | `MUSICSCAPE_MIN_QUERY_TURNS=2` | 매칭 안 함, `query_too_simple` |
| 멜로디 구간 | 16음 이상 | `shape_index.MIN_WINDOW_NOTES` | 색인 안 함 |
| 멜로디 구간 | 굴곡 2번 이상, 각 굴곡 2반음 이상 | 빌드 `--min-turns` | 색인 안 함 |

"굴곡"은 `features.count_turns`의 지그재그 기준이다. 전체 높이 범위의 15% 이상 되돌아올 때만
방향 전환으로 센다. 봉우리 하나(오르고 내림)는 1번, 봉우리 둘은 3번이다.
알려진 경향: 현재는 16음 구간이 상위에 많이 오른다. 일치율 보정은 질의의 굴곡 수로만 나누므로 이 경향은 그대로다. 길이별 가중이나 정규화는 후속 조정 과제다.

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
  - **윤곽 겹쳐 보기**: 그 구간을 재생하는 동안, 매칭한 윤곽(사진은 융합 윤곽, 지도는 계산한 능선)을
    오선 뒤에 흐리게 깐다(`lib/terrainOverlay.ts`). 배치는 매칭과 같은 규칙이다.
    - 가로축은 음표 순서다. 첫 일치 음이 윤곽 왼쪽 끝, 마지막 일치 음이 오른쪽 끝이고, 음표 사이에서 윤곽을 8점씩 이어 그린다.
    - 세로는 음 머리 높이의 평균·표준편차에 z-점수로 맞춘다. 키와 높이 폭을 무시하는 매칭과 같다.
    - 그래서 모양이 같으면 선이 음 머리를 지나간다. 지도에서 일치율 91%였던 곡은 16음 모두 ±5px(오선 한 칸 안팎) 안을 지났다.
- **조성 추정**: Krumhansl–Schmuckler 방식으로 매칭 구간의 장·단조를 추정해 결과마다 "(추정)"으로 표시한다.
  "1위 곡 조성으로" 버튼은 그 추정값을 스카이라인 조성 선택에 넣는다. 16음 안팎이라 틀릴 수 있다.
- 한 번에 하나만 재생한다. 새로 재생하거나 새 분석 결과가 오면 이전 재생을 멈춘다.
  진행선은 재생 시간에 비례해 사진 위를 가로지른다.

## 웹 (apps/web)
- Next.js App Router의 사진 화면(`/`)과 지도 화면(`/map`)을 링크로 오간다.
- 지도는 MapLibre GL JS와 OpenFreeMap Liberty 벡터 타일을 쓴다. 지점과 방향 다이얼로 60° 화각을 정하고, 한 방향 지평선이나 360° 스캔을 요청한다. 스캔은 최고점 방향으로 다이얼을 맞추고 지도에 방향별 일치율을 화살표 농도로 표시한다. 방향 버튼을 누르면 해당 파노라마 구간과 곡을 다시 볼 수 있다.
- 지도 타일은 브라우저에서 OpenFreeMap에 요청한다. 지형·음악 계산은 로컬 API가 담당한다. 사진·지도는 재생 상태 관리와 악기·조성 선택, 곡 목록, 발췌 악보 컴포넌트를 공유한다. [지도 서비스 출처·표기](https://openfreemap.org/quick_start/)
- 개발 서버에서는 `/api/*`를 `next.config.ts`의 rewrite로 FastAPI에 프록시 → 브라우저는 같은 오리진.
- 휴대폰 테스트 배포: `MUSICSCAPE_STATIC=1`(+ `MUSICSCAPE_BASE_PATH=/MusicScape`)이면 `output: "export"`로
  정적 파일을 만들어 GitHub Pages에 올린다(`.github/workflows/pages.yml`). 서버가 없으므로 프록시도 없고,
  API 주소는 링크의 `?api=`로 받아 `localStorage`에 저장한다(`src/lib/apiBase.ts`). 주소는 `scripts/phone.ps1`이
  Cloudflare 임시 터널(`*.trycloudflare.com`)을 열어 만든다. API의 `cors_origins` 기본값에 Pages 오리진이 있다.
  정적 파일 경로(악기 샘플)는 `NEXT_PUBLIC_BASE_PATH`를 앞에 붙인다.
- 카메라(`src/components/CameraCapture.tsx`): `getUserMedia` 후면 카메라 전체 화면. 열려 있는 동안 GPS(`watchPosition`)와
  방향 센서를 계속 받아 두고, 셔터 순간의 값(30초 넘은 위치는 새로 요청)을 사진과 함께 보낸 뒤 곧바로 분석한다.
  프레임은 EXIF 없는 JPEG이고, 화면에 기울기 값과 수평선(±1.5° 안이면 초록)을 그린다. 카메라가 없거나 HTTPS가
  아니면 "사진 선택"만 남는다.
- 앨범 사진의 위치·방향(`src/lib/exif.ts`): 고르는 순간 브라우저에서 EXIF(JPEG APP1, HEIC/HEIF는 `meta`→`iinf`/`iloc`의
  Exif 항목)를 읽어 GPS 위도·경도·고도·오차(`GPSHPositioningError`), 촬영 방향(`GPSImgDirection`, 자북 `M`은 보정하지
  않음), 촬영 시각(`DateTimeOriginal`+`OffsetTimeOriginal`)을 꺼낸다. 우선순위는 직접 입력 > 카메라 셔터 시점 센서 >
  사진 EXIF > 분석 시점 휴대폰 센서. 사진에 위치가 있으면 기기 GPS를 묻지 않고, 방향까지 있으면 나침반 권한도 묻지 않는다.
  휴대폰 브라우저는 고른 사진의 GPS 블록(방향 포함)을 자주 지우므로 없을 때의 안내를 함께 보여 준다. 기울기는 EXIF에
  없으므로 수평으로 본다. 직접 입력의 방위각은 이제 위치를 직접 넣지 않았을 때도 적용된다.
  (휴대폰 센서로 갈 때는 분석 시점의 위치와 방위만 쓴다. 그때 휴대폰의 기울기는 사진과 무관하고,
  옆으로 기운 값이 들어가면 서버가 사진을 90° 돌려 버리므로 보내지 않는다: `albumOrientation`). 회전 정보(EXIF
  Orientation)가 없어 옆으로 누운 사진은 "↻ 90°"로 시계 방향으로 돌린다. 미리보기는 캔버스로 돌리고, 서버에는 `roll_deg`에 −90°×횟수를 더해 보내
  `preprocess`의 수평 맞추기가 같은 방향으로 돌리게 한다(원본 EXIF 초점거리는 그대로 남는다).
- 촬영 위치(`src/components/ShotMap.tsx`): 결과 아래에 지도 화면과 같은 표식으로 촬영 지점, 방위, 분석에 쓴 화각을 그리고
  좌표·GPS 정확도·방위를 적는다. 방위가 없으면 지점만. "이 지점에서 지도 탐색"은 좌표를 URL이 아닌
  `sessionStorage`(`src/lib/mapStart.ts`)로 `/map`에 넘긴다. 방위가 있으면 "같은 시야를 지도로 비교"가 되어 사진의
  화각·눈높이·시정·윤곽(사진 윤곽, 직접 그렸으면 그 윤곽; 사진 자체는 넘기지 않음)도 함께 넘긴다. `/map`은 그 화각으로
  `/viewpoint`·`/scan`을 요청하고 조건 입력을 그 값으로 맞추되 저장하지는 않는다. 다이얼이 사진 방향(±0.5°)일 때 추정
  경관 위에 사진 윤곽을 분홍 선으로 겹친다. 둘 다 최솟값~최댓값으로 늘려 모양만 비교한다(사진 높이와 고도각의 축척이
  달라서). 결과 요약 바로 아래의 "지도 결과와 비교"(`CompareWithMap`)와 촬영 위치 카드의 링크는 `autoCompare`를
  함께 넘겨, `/map`이 사진 방향으로 곧바로 계산한다(사진의 지점·화각·조건이 state에 반영된 다음 렌더에서 실행).
  사진 페이지의 작업(사진 파일, 결과, 제외 구간·꺾은선, 회전, EXIF, 조건 선택)은 `src/lib/photoSession.ts`의 모듈
  메모리에 두어, 뒤로 가기나 `/map`의 "← 사진 결과로"로 돌아오면 그대로 복원한다. 저장소에는 쓰지 않으므로 새로고침하면
  사라진다. `/map`의 "내 위치와 방향"은 버튼을 누를 때 위치(와 iOS
  방향) 권한을 묻고, 기기 위치로 지점을, 나침반으로 방향을 맞춘다.
- 윤곽·선율 비교(`src/components/ShapeCompare.tsx`, `src/lib/compare.ts`): 곡 구간을 재생하는 동안 그 카드에
  맞춰 본 윤곽과 선율을 "겹쳐 보기"(선율을 윤곽 높이에 z-점수로 맞춤) 또는 "위아래로"(각자 범위)로 그리고 재생 막대
  하나가 둘을 함께 지난다. 가로축은 매칭과 같은 **음 순서**(첫 음 = 첫 샘플 중심, 끝 음 = 마지막 샘플 중심,
  `sampleSpan`)라서, 재생 막대는 시간이 아니라 음 순서로 움직인다(한 음이 울리는 동안 그 음의 칸을 지난다). 같은 음
  순서 인덱스(`noteOrderIndex`)로 오선(`StaffSnippet`의 `playIndex`)에도 세로선을 그어, 두 막대가 늘 같은 음에 선다.
  분석 프레임을 작게 줄인 사본(`src/lib/shrinkImage.ts`, 폭 480·JPEG 0.55, 브라우저 메모리에만)을 윤곽 뒤에 흐리게 깔고,
  세로 범위는 윤곽 높이 ±여백(`photoWindow`)으로 잘라 일부만 맞는 구간도 사진과 함께 보이게 한다.
- 화각: 힌트가 없으면 기본 66° 또는 EXIF 35mm 환산 초점거리를 **센서 긴 변**의 화각으로 보고, 세로 사진은 폭(짧은 변)의
  화각으로 환산한다(4:3 세로 ≈ 51.9°).
- 센서: `src/lib/sensors.ts`. 위치·방향 센서와 카메라는 **HTTPS 필요**(Pages·터널은 HTTPS, 같은 LAN은 `npm run dev:https`).
  iOS는 `DeviceOrientationEvent.requestPermission()`을 탭 핸들러 안에서 호출해야 함.
- 타입: `src/lib/types.ts`는 `app/schemas.py`를 손으로 미러링(로드맵: OpenAPI 생성).
