import type { AnalyzeResponse } from "@/lib/types";

const WARNING_TEXT: Record<string, string> = {
  heuristic_segmenter: "임시 분할기 사용 중 — 움직이는 물체가 아직 제외되지 않습니다.",
  low_coverage: "사용 가능한 스카이라인이 적습니다. 하늘이 더 보이게 찍어 보세요.",
  no_heading: "나침반 방향이 없어 GPS 기준 지평선 비교를 건너뛰었습니다.",
  reference_unavailable: "GPS 기준 지평선(DEM) 기능이 아직 준비되지 않았습니다.",
  alignment_failed: "사진 윤곽과 기준 지평선을 맞추지 못했습니다.",
  no_contour: "윤곽을 찾지 못했습니다.",
};

export function AnalysisSummary({ result }: { result: AnalyzeResponse }) {
  return (
    <section className="summary">
      <Stat label="위치 일치율" value={result.location_fit} hint="사진 윤곽 ↔ GPS 기준 지평선" />
      <Stat label="정적 윤곽 비율" value={result.static_coverage} hint="움직이는 물체 제외 후 남은 열" />
      {result.warnings.length > 0 && (
        <ul className="warnings">
          {result.warnings.map((w) => {
            const code = w.split(":")[0];
            return <li key={w}>{WARNING_TEXT[code] ?? w}</li>;
          })}
        </ul>
      )}
    </section>
  );
}

function Stat({ label, value, hint }: { label: string; value?: number | null; hint: string }) {
  return (
    <div className="stat">
      <div className="stat-value">{value == null ? "—" : `${Math.round(value * 100)}%`}</div>
      <div className="stat-label">{label}</div>
      <div className="stat-hint">{hint}</div>
    </div>
  );
}
