import type { AnalyzeResponse } from "@/lib/types";

const WARNING_TEXT: Record<string, string> = {
  heuristic_segmenter: "하늘 검출 정확도가 낮을 수 있음",
  model_unavailable: "하늘 분할 모델을 불러오지 못해 기본 분할기를 사용했습니다.",
  manual_too_short: "직접 그린 윤곽이 너무 짧아 반영되지 않았습니다. 가로로 더 길게 그려 주세요.",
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
      <Stat label="정적 윤곽 비율" value={result.static_coverage} hint="제외 구간을 뺀 뒤 남은 사진 윤곽" />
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
