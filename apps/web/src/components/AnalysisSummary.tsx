import type { AnalyzeResponse } from "@/lib/types";

const WARNING_TEXT: Record<string, string> = {
  ground_estimated: "지면 높이 자료가 없어 주변 표면의 기울기와 가장 낮은 곳으로 눈높이를 추정했습니다.",
  score_uncalibrated: "음악 색인의 일치율 보정 파일이 없어, 일치율이 대부분 80% 안팎으로 높게 나옵니다.",
  ground_from_surface: "주변 지면 자료가 없어 이 지점의 표면 높이를 사용했습니다.",
  observer_in_building: "선택한 지점이 건물 안에 있어 해당 건물의 벽을 제외했습니다.",
  heuristic_segmenter: "하늘 검출 정확도가 낮을 수 있음",
  model_unavailable: "하늘 분할 모델을 불러오지 못해 기본 분할기를 사용했습니다.",
  manual_too_short: "직접 그린 윤곽이 너무 짧아 반영되지 않았습니다. 가로로 더 길게 그려 주세요.",
  low_coverage: "사용 가능한 스카이라인이 적습니다. 하늘이 더 보이게 찍어 보세요.",
  no_heading: "나침반 방향이 없어 GPS 기준 지평선 비교를 건너뛰었습니다.",
  reference_unavailable: "이 위치에서 사용할 수 있는 지형 데이터가 없습니다.",
  alignment_failed: "사진 윤곽과 기준 지평선을 맞추지 못했습니다.",
  no_contour: "윤곽을 찾지 못했습니다.",
  query_too_short:
    "윤곽이 너무 짧아 음악을 찾지 않았습니다. 짧은 윤곽은 거의 모든 곡과 비슷해 보이기 때문입니다. 능선이 더 넓게 보이게 찍거나 제외 구간을 줄이거나, 꺾은선을 더 길게 그려 주세요.",
  query_too_simple:
    "윤곽의 굴곡이 적어 음악을 찾지 않았습니다. 봉우리가 두 개 이상 보이도록 찍거나 꺾은선을 그려 주세요.",
  melody_index_unavailable: "음악 색인이 없어 샘플 7곡에서만 찾았습니다.",
};

/** Known codes get fixed copy; otherwise show the API's own text after "code: ". */
export function warningText(w: string) {
  const i = w.indexOf(":");
  const code = i === -1 ? w : w.slice(0, i);
  const detail = i === -1 ? "" : w.slice(i + 1).trim();
  const base = WARNING_TEXT[code];
  if (code === "thin_spikes_removed") {
    return `전봇대처럼 가늘게 솟은 곳 ${detail}군데를 윤곽에서 뺐습니다. 그 자리는 GPS 기준 지평선이나 양옆 윤곽으로 채웠습니다.`;
  }
  if (!base) return detail || w;
  // Keep the API's numbers (e.g. "윤곽이 화면 폭의 30%뿐입니다") next to the explanation.
  return code.startsWith("query_too_") && detail ? `${detail} ${base}` : base;
}

export function AnalysisSummary({ result }: { result: AnalyzeResponse }) {
  return (
    <section className="summary">
      <Stat label="위치 일치율" value={result.location_fit} hint="사진 윤곽 ↔ GPS 기준 지평선" />
      <Stat label="정적 윤곽 비율" value={result.static_coverage} hint="제외 구간을 뺀 뒤 남은 사진 윤곽" />
      {result.warnings.length > 0 && (
        <ul className="warnings">
          {result.warnings.map((w) => <li key={w}>{warningText(w)}</li>)}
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
