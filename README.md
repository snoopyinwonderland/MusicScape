# MusicScape

풍경 사진의 **정적 윤곽**(산 능선 · 마천루 스카이라인)을 GPS 위치의 기준 지평선과 맞춰 보정하고,
그 윤곽과 닮은 **멜로디를 일치율과 함께** 찾아주는 웹 애플리케이션.

- 구조와 알고리즘: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- 남은 작업: [docs/ROADMAP.md](docs/ROADMAP.md)
- 에이전트용 안내: [AGENTS.md](AGENTS.md)

## 빠른 실행

터미널 1 — API
```powershell
cd services/api; uv sync; uv run uvicorn app.main:app --reload --port 8000
```

터미널 2 — 웹
```powershell
cd apps/web; npm install; npm run dev
```

http://localhost:3000 에서 사진을 고르고 "분석". 데스크톱에서는 "위치 직접 입력"을 사용.

## 휴대폰으로 찍어서 테스트

화면은 GitHub Pages(https://snoopyinwonderland.github.io/MusicScape/)에서, 분석은 이 PC의 API에서 합니다.
PC와 API 주소 사이는 Cloudflare의 무료 임시 터널(계정 불필요)로 잇습니다.

처음 한 번:
1. 저장소를 공개(public)로 두고, Settings → Pages → Source를 **GitHub Actions**로 바꿉니다.
   `main`에 푸시하면 `.github/workflows/pages.yml`이 웹을 정적 파일로 빌드해 올립니다.
2. cloudflared 설치: `winget install --id Cloudflare.cloudflared`

테스트할 때마다:
```powershell
.\scripts\phone.ps1
```
API(지형 기준 지평선 켬)와 터널을 띄우고, 휴대폰용 링크를 출력·클립보드 복사하고 QR 코드를 보여 줍니다.
휴대폰으로 QR을 열면 API 주소가 그 기기에 저장되므로, 다음부터는 Pages 주소만 열어도 됩니다.
터널 주소는 스크립트를 다시 시작할 때마다 바뀌니 그때는 새 QR로 한 번 더 여세요.
창을 닫거나 Ctrl+C를 누르면 터널과 (스크립트가 띄운) API가 꺼집니다.

"카메라로 찍기"는 화면 안에서 후면 카메라를 열고, 셔터를 누른 순간의 GPS·방위·기울기를 함께 보냅니다
(수평선 표시가 초록이면 수평). 첫 분석은 PC에서 모델을 불러오느라 30초쯤 걸립니다.
