# Roadmap (Codex 작업 목록)

각 항목은 독립 PR 단위. 완료 기준을 테스트로 남길 것. 코드 안의 `TODO(codex)` 주석이 해당 위치.

## M1 — 실제 사진에서 쓸 만한 윤곽
- [ ] **SegformerSegmenter** (`pipeline/segmentation.py`): ADE20K 계열 모델로 sky / dynamic 마스크.
  `uv sync --extra ml`. 모델은 지연 로드·캐시. 설정 `SOUNDSCAPE_SEGMENTER=segformer`.
  완료 기준: 사람/차가 능선을 가린 샘플 사진에서 해당 열이 NaN, 나머지 오차 < 2% 높이.
- [ ] 흐린 하늘·전선·나뭇가지에 강한 스카이라인 후처리(형태학 연산, 얇은 구조 제거).
- [ ] roll 보정(수평 맞추기), HEIC 입력, EXIF GPS 폴백 (`preprocess.py`).
- [ ] 테스트용 실사진 fixture 세트(`services/api/tests/fixtures/`, 라이선스 확인된 사진만).

## M2 — GPS 기준 지평선
- [ ] DEM 타일 샘플러 (`reference/dem.py::_sampler`): Copernicus GLO-30 GeoTIFF, 쌍선형 보간, 캐시.
  타일 다운로드 스크립트 `scripts/fetch_dem.py`. 데이터는 git에 넣지 않음.
- [ ] OSM 건물 압출 (`reference/buildings.py`): Overpass 결과 캐시, height/levels 사용.
- [ ] `alignment.py`: 비현실적 스케일·큰 이동 패널티, FOV/pitch 기반 정밀 투영 옵션.
- [ ] 완료 기준: 알려진 지점(예: 남산·북한산 전망대) 사진에서 `location_fit > 0.8`.

## M3 — 음악 매칭 품질
- [ ] `music/ingest.py`: MIDI/MusicXML → 멜로디 추출 CLI.
- [ ] 카탈로그를 SQLite로 이전 + 사전 계산 윈도우 인덱스, LB_Keogh 프리필터, numba DTW.
- [ ] TAU 보정: 사람이 라벨링한 (윤곽, 곡) 쌍으로 `similarity`가 직관적 퍼센트가 되도록.
- [ ] 좌우 반전·역행(retrograde) 옵션, 봉우리 강조 가중치.

## M4 — 웹 경험
- [ ] getUserMedia 라이브 카메라 + 셔터 순간 센서 샘플링(현재는 분석 시점에 샘플링).
- [ ] 클라이언트 리사이즈/HEIC→JPEG 변환 후 업로드.
- [ ] "내 스카이라인 듣기": 융합 윤곽을 Web Audio로 합성 재생, 매칭 구간 하이라이트.
- [ ] 라이선스된 미리듣기 연동, 결과 공유 링크.
- [ ] `types.ts`를 OpenAPI에서 생성(`openapi-typescript`), ESLint/Prettier 추가.

## M5 — 운영
- [ ] Dockerfile(api, web) + `docker-compose.yml`, CI(GitHub Actions: ruff, mypy, pytest, tsc, build).
- [ ] 분석을 워커 큐로(모델 추론이 느려지면), 업로드 이미지 보관 정책(기본: 저장 안 함).
- [ ] 위치정보 개인정보 처리: 로그에 좌표 원본 남기지 않기.
