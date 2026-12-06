# Roadmap (Codex 작업 목록)

각 항목은 독립 PR 단위. 완료 기준을 테스트로 남길 것. 코드 안의 `TODO(codex)` 주석이 해당 위치.

## M1 — 실사진의 정적 스카이라인과 수동 제외

- [x] ADE20K 하늘 분할, 모델·장치 설정, 최초 로드 캐시와 heuristic 폴백 경고.
- [x] 상단 연결 성분 선택, 하늘 내부의 작은 구멍 채우기, 설정 가능한 폭의 얇은 구조 제거.
- [x] 수동 제외 구간 검증·병합, 50% bin 기준, 제외 후 정적 윤곽 비율과 보정.
- [x] 웹에서 마우스·터치 드래그와 탭 삭제, 같은 사진·센서값으로 다시 분석.
- [x] roll 수평 보정과 크롭, HEIC 디코딩, API와 웹에서 같은 분석 프레임 사용.
- [x] 라이선스가 확인된 실사진과 수동 라벨, 클릭 라벨 도구와 MAE·coverage 비교.
  현재 평가 사진 1장에서 semantic MAE 0.00606, heuristic MAE 0.08559, 양쪽 coverage 100%.

## M2 — GPS 기준 지평선과 지도에서 찾는 숨은 멜로디
상세 지시문: [tasks/M2-A.md](tasks/M2-A.md)(데이터·API), [tasks/M2-B.md](tasks/M2-B.md)(지도 화면, A 다음),
[tasks/M2-C.md](tasks/M2-C.md)(땅 기준 눈높이, B와 순서 무관), [tasks/M2-D.md](tasks/M2-D.md)(눈높이·시정 조건).

원칙: 그 자리에 선 사람 눈에 보이는 윤곽 그대로. 가까운 건물·가로수가 먼 산을 가리는 것은 의도한 결과다.

- [ ] 센서 위치를 사용할 수 없을 때 사진의 EXIF GPS를 읽는 폴백.
- [x] DEM 타일 샘플러 (`reference/dem.py::_sampler`): Copernicus GLO-30 GeoTIFF, 쌍선형 보간, 캐시.
  타일 다운로드 스크립트 `scripts/fetch_dem.py`. 데이터는 git에 넣지 않음.
- [x] 건물 높이 (`reference/buildings.py`): 국토교통부 건물통합정보 → OSM 순서, 로컬에 저장해 사용.
- [x] `POST /api/v1/viewpoint`(한 방향), `POST /api/v1/viewpoint/scan`(360° 숨은 멜로디).
- [x] 관측 높이를 지면(DTM) + 눈높이로, 건물 옥상도 지면 + 건물 높이로(DSM 이중 계산 제거).
- [x] DTM이 없을 때의 지면 추정을 2차 곡면 기반으로(정상·능선에서 관측자가 구덩이에 빠지던 문제).
- [ ] 실제 DTM(국토지리정보원 등) 확보: 숲 한가운데·넓은 지붕 아래의 추정 한계를 없앰.
- [ ] 촬영 조건: 땅 위 높이(선택·사진 추정), 시정으로 최대 거리 제한, 조건을 응답에 기록([M2-D](tasks/M2-D.md)).
- [x] `/map` 화면: 지점·방향 선택, 추정 능선, 방향별 결과, 기존 재생·악보 재사용.
- [ ] `alignment.py`: 비현실적 스케일·큰 이동 패널티, FOV/pitch 기반 정밀 투영 옵션.
- [ ] 완료 기준: 알려진 지점(예: 남산·북한산 전망대) 사진에서 `location_fit > 0.8`.

## M3 — 음악 매칭 품질
- [ ] `music/ingest.py`: MIDI/MusicXML → 멜로디 추출 CLI.
- [x] MusicSearch 데이터로 윤곽 색인(`scripts/build_shape_index.py`, 공개 저작물 31,529곡) + 상관 후보 → DTW 재순위.
- [x] 길이 제한: 질의 폭 40%·굴곡 2번, 멜로디 구간 16음·굴곡 2번.
- [ ] 구간 길이별 점수 정규화(지금은 16음 구간이 상위에 몰림), 리듬(음 길이) 반영 여부 평가.
- [x] 일치율 보정: 굴곡 수가 같은 무작위 능선 대비 비율(`calibration.json`, `scripts/calibrate_shape_index.py`).
- [ ] 사람이 고른 (윤곽, 곡) 쌍으로 보정된 일치율이 체감과 맞는지 확인.
- [ ] 좌우 반전·역행(retrograde) 옵션, 봉우리 강조 가중치.

## M4 — 웹 경험
- [x] getUserMedia 라이브 카메라 + 셔터 순간 센서 샘플링, 수평 표시, 모바일 화면.
- [x] 휴대폰 테스트 배포: GitHub Pages 정적 웹 + PC API를 Cloudflare 임시 터널로(`scripts/phone.ps1`).
- [ ] 실제 휴대폰(iOS·Android)에서 카메라 화각·방위·기울기 부호 확인, 실사진으로 위치 일치율 점검.
- [ ] 클라이언트 리사이즈/HEIC→JPEG 변환 후 업로드.
- [x] "내 스카이라인 듣기": 사용자가 고른 조성으로 융합 윤곽을 Web Audio 합성 재생, 진행선 표시.
- [x] 매칭 구간 듣기: 원래 조성 그대로 재생, 곡 선율을 사진 위에 겹쳐 그림. 조성은 추정해 표시.
- [x] 매칭 구간을 원곡 리듬으로 재생하고, 그 마디들을 오선(Verovio, MEI)에 그려 일치한 음을 색칠. 색인 v2에 음 길이·마디·박 포함.
- [x] 재생 중 오선 뒤에 매칭한 윤곽을 흐리게 깔아 모양 비교(음표 순서 가로축, z-점수 세로).
- [ ] 마디를 넘는 붙임줄의 임시표 반복, 5잇단음 등 드문 리듬은 근사 표기 — 실사용에서 어색한 예가 나오면 보완.
- [ ] 라이선스된 미리듣기 연동, 결과 공유 링크.
- [ ] `types.ts`를 OpenAPI에서 생성(`openapi-typescript`), ESLint/Prettier 추가.

## M5 — 운영
- [ ] Dockerfile(api, web) + `docker-compose.yml`, CI(GitHub Actions: ruff, mypy, pytest, tsc, build).
- [ ] 분석을 워커 큐로(모델 추론이 느려지면), 업로드 이미지 보관 정책(기본: 저장 안 함).
- [ ] 위치정보 개인정보 처리: 로그에 좌표 원본 남기지 않기.
