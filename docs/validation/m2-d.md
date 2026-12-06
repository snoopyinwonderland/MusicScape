# 남산에서 눈높이와 시정을 바꾼 결과

남산 서울타워 부근의 같은 공개 검증 지점(37.5512°N, 126.9882°E)에서 동쪽 90°를 바라보는 수평 화각 60°를 128칸으로 계산했다. 네 조건 모두 음악 검색에 필요한 굴곡이 있는 방향을 골랐다. 140m는 전망대 상황을 비교하기 위해 가정한 지면 위 높이다. 그림 네 장의 방위각과 고도각 축은 같다.

| 지면 위 눈높이 | 시정 | 지평선 고도각 범위 | 1위 곡 | 보정 일치율 |
|---:|---:|---:|---|---:|
| 1.6m | 50km | −0.03° ~ 1.39° | Ludovico Bellanda Veronese · *O folgoranti lumi* | 38.49% |
| 1.6m | 10km | −1.51° ~ 1.39° | Carl Maria von Weber · *Symphony No. 2 J. 51* | 36.63% |
| 140m | 50km | −0.21° ~ 0.64° | Carlo Gesualdo · *Tribularer si nescirem* | 3.54% |
| 140m | 10km | −2.30° ~ −0.51° | James Oswald · *The Cyprus Grove* | 33.40% |

![지면 위 1.6m, 시정 50km](m2-d-1.6m-50km.png)
![지면 위 1.6m, 시정 10km](m2-d-1.6m-10km.png)
![지면 위 140m, 시정 50km](m2-d-140m-50km.png)
![지면 위 140m, 시정 10km](m2-d-140m-10km.png)

거리 상한을 50km에서 10km로 줄여도 1.6m에서 본 가장 높은 윤곽은 1.39°로 남았다. 140m에서는 같은 거리 변경으로 화면 안의 지평선 전체가 수평선 아래로 내려갔다.

## 자료와 재현 조건

로컬 Copernicus GLO-30 DSM과 OSM 건물 색인을 사용했다. 별도 DTM이 없어 반경 60m의 이웃 12점에 2차 곡면을 맞춰 지면을 구했다(`surface_min`). 건물 검색 반경은 3km다. `POST /api/v1/viewpoint`에 위 좌표와 방향, 표의 눈높이와 시정을 보내면 같은 자료로 비교할 수 있다. 곡 검색은 공개 범위의 31,529개 선율 스트림과 해당 색인의 `calibration.json`을 사용했다. 표는 이 자료에서 계산한 예측이며, 현장에서 촬영한 사진과 대조하는 검증은 별도다.

## 사진 눈높이 후보 8개 계산 시간

같은 지점·방향에서 거리 상한 50km, 방위 128개, 눈높이 30·1.6·5·10·20·40·80·150m를 사용했다. 새 Python 프로세스에서 지형·건물 프로파일 생성부터 후보 8개 정렬과 선택까지 측정했다. 비교할 사진 윤곽으로는 30m 기준 지평선을 사용했다. 사진 디코딩·분할과 음악 검색 시간은 측정 구간 밖이다.

| 첫 호출 | 이후 5회 범위 | 이후 5회 중앙값 |
|---:|---:|---:|
| 578ms | 106–110ms | 109ms |

건물 © OpenStreetMap contributors. [OSM 이용 조건](https://www.openstreetmap.org/copyright)

> produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved
>
> The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.
