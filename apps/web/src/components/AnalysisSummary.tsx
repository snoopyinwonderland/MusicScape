"use client";

import { useLang } from "@/components/Lang";
import { tNow, type Key, type T } from "@/lib/i18n";
import type { AnalyzeResponse } from "@/lib/types";

const KNOWN = new Set([
  "ground_estimated", "score_uncalibrated", "ground_from_surface", "observer_in_building", "heuristic_segmenter",
  "model_unavailable", "manual_too_short", "low_coverage", "no_heading", "reference_unavailable", "alignment_failed",
  "no_contour", "query_too_short", "query_too_simple", "melody_index_unavailable",
]);

/**
 * The API's numbers in "query_too_*" details (its text is Korean: "윤곽이 화면 폭의 30%뿐입니다 (최소 40%).")
 * said again in the page's language; null when they cannot be read.
 */
function queryDetail(code: string, detail: string, t: T): string | null {
  const [a, b] = [...detail.matchAll(/\d+/g)].map((m) => m[0]);
  if (a === undefined || b === undefined) return null;
  return code === "query_too_short" ? t("warn.tooShortDetail", { pct: a, min: b })
    : t("warn.tooSimpleDetail", { turns: a, min: b });
}

/** Known codes get fixed copy; otherwise show the API's own text after "code: ". */
export function warningText(w: string, t: T = tNow) {
  const i = w.indexOf(":");
  const code = i === -1 ? w : w.slice(0, i);
  const detail = i === -1 ? "" : w.slice(i + 1).trim();
  if (code === "thin_spikes_removed") return t("warn.thin_spikes_removed", { n: detail });
  if (!KNOWN.has(code)) return detail || w;
  const base = t(`warn.${code}` as Key);
  // Keep the API's numbers (e.g. "윤곽이 화면 폭의 30%뿐입니다") next to the explanation.
  if (code.startsWith("query_too_") && detail) return `${queryDetail(code, detail, t) ?? detail} ${base}`;
  return base;
}

export function AnalysisSummary({ result }: { result: AnalyzeResponse }) {
  const { t } = useLang();
  return (
    <section className="summary">
      <Stat label={t("summary.locationFit")} value={result.location_fit} hint={t("summary.locationFitHint")} />
      <Stat label={t("summary.coverage")} value={result.static_coverage} hint={t("summary.coverageHint")} />
      {result.warnings.length > 0 && (
        <ul className="warnings">
          {result.warnings.map((w) => <li key={w}>{warningText(w, t)}</li>)}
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
