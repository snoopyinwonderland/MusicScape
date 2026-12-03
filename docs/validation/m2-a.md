# M2-A 실데이터 검증

동일한 로컬 API에서 Copernicus GLO-30과 Geofabrik 대한민국 OSM 건물 225,988개(유효한 높이 또는 층수)를 사용했다. 음악은 공개 저작물 31,529곡의 윤곽 색인을 사용했다. 두 그림은 `POST /api/v1/viewpoint`가 반환한 128개 열의 고도각이다. 두 지점 모두 128개 열 전체에 값이 있었다.

| 관측 위치 | 위도, 경도 | 방위 · 수평 화각 | 고도각 범위 |
|---|---|---|---|
| 제주 1100고지 부근에서 한라산 방향 | 33.3575, 126.4625 | 85° · 60° | 3.75°–7.80° |
| 남산 서울타워 부근 지상에서 북쪽 | 37.5512, 126.9882 | 0° · 60° | 7.40°–10.25° |

![제주 1100고지에서 바라본 한라산 방향의 추정 지평선](m2-a-jeju.png)

![남산 서울타워 부근에서 바라본 북쪽 추정 지평선](m2-a-namsan.png)

두 지점의 눈높이는 DSM에서 1.6m, 지형 탐색 거리는 50km, 건물 반경은 3km다. 남산 북쪽 60° 시야는 굴곡 기준에 미달해 곡을 반환하지 않았다. 같은 위치에서 전 방향을 스캔하면 6개 방향에 곡이 나왔다. 타워 상층 전망대에서 보는 경관은 관측 높이가 달라진다.

### API 응답 시간

Windows 로컬 CPU에서 FastAPI TestClient로 요청 전체를 측정했다. 기본 화각 60°·방향 간격 10°에 내부 파노라마는 720개 방위다. 제주 첫 요청에 데이터 공급자와 음악 색인의 최초 로드가 포함되었다. 남산은 같은 프로세스에서 처음 요청한 새 지점이다. 반복은 같은 매개변수의 결과 캐시 적중이다.

| 위치 | 첫 요청 | 반복 요청 | 결과 방향 수 | 최고점 방향 |
|---|---:|---:|---:|---:|
| 제주 | 1.754초 | 0.003초 | 4 | 90° |
| 남산 | 2.280초 | 0.003초 | 6 | 210° |

사진 경로는 제주 지평선을 투영해 만든 합성 JPEG를 heuristic 분할로 `/api/v1/analyze`에 보내 검증했다. 실제 DEM을 사용해 `location_fit=0.9998`과 보정 기준 윤곽이 반환되었다. 독립적으로 촬영한 현장 사진에 대한 위치 일치율은 후속 검증 항목이다.

### 데이터 출처

© OpenStreetMap contributors. 건물 데이터는 [Geofabrik](https://download.geofabrik.de/asia/south-korea.html)의 대한민국 추출본을 사용했다. [ODbL 1.0 및 출처표시](https://www.openstreetmap.org/copyright)

> produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved
>
> The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.

재현에 필요한 타일 다운로드, 건물 색인 생성 명령과 표면고도 모델의 한계는 [아키텍처 문서](../ARCHITECTURE.md#데이터-준비)에 있다.
