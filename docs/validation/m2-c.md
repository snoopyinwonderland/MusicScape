# 지면 기준 눈높이로 계산한 지평선

같은 DSM·건물 색인·눈높이 1.6m·수평 화각 60°에서 M2-A와 M2-C의 고도각 128개를 비교했다. 세 지점 모두 별도 DTM 없이 반경 60m DSM 최솟값(`surface_min`)을 사용했다. 점선은 기존 계산, 실선은 지면 추정값을 관측점과 건물 바닥에 적용한 결과다.

| 지점 | 위도, 경도 · 바라본 방향 | 기존 고도각 범위 | 변경 후 |
|---|---|---:|---:|
| 남산 서울타워 부근 | 37.5512, 126.9882 · 북쪽 0° | 7.40–10.25° | 44.16–46.28° |
| 서울 테헤란로 | 37.5008, 127.0364 · 동북동 78° | 10.15–52.11° | 16.74–51.98° |
| 제주 1100고지 | 33.3575, 126.4625 · 한라산 방향 85° | 3.75–7.80° | 4.07–7.89° |

![남산 서울타워 부근](m2-c-namsan.png)

![테헤란로](m2-c-teheran.png)

![제주 1100고지](m2-c-jeju.png)

남산에서는 눈높이가 낮아지면서 가까운 표면이 큰 고도각을 차지한다. 급경사지의 주변 최저점은 관측점의 실제 지면보다 낮을 수 있다. 이 비교는 계산 방식에 따른 변화이며, 현장 측량으로 확인한 오차는 아니다.

건물 © OpenStreetMap contributors. [ODbL 및 출처](https://www.openstreetmap.org/copyright)

> produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved
>
> The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.
