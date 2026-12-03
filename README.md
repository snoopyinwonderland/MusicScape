# Soundscape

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
