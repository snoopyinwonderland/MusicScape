"use client";

import { noteOrderPosition, noteSlots, validSpan } from "@/lib/compare";
import { excerptEvents, fitToContour, pitchesToEvents } from "@/lib/melody";
import type { MusicMatch } from "@/lib/types";

export type CompareMode = "overlay" | "stacked";

interface Props {
  /** The matched skyline, 0 (bottom)..1 (top), left→right. */
  contour: (number | null)[];
  match: MusicMatch;
  /** Playback position as the player reports it (fraction of the passage's beats). */
  playhead: number | null;
  mode: CompareMode;
}

const W = 640;

/** Filled silhouette of the skyline with its ridge line, split at missing samples. */
function silhouette(samples: (number | null)[], y: (h: number) => number, bottom: number) {
  const step = W / samples.length;
  const fills: string[] = [];
  const ridges: string[] = [];
  let run: string[] = [];
  let runStart = 0;
  const flush = (end: number) => {
    if (run.length) {
      fills.push(`M${(runStart * step).toFixed(1)},${bottom} L${run.join(" L")} L${(end * step).toFixed(1)},${bottom}Z`);
      ridges.push(`M${run.join(" L")}`);
    }
    run = [];
  };
  samples.forEach((h, i) => {
    if (h === null) { flush(i); return; }
    if (!run.length) runStart = i;
    run.push(`${((i + 0.5) * step).toFixed(1)},${y(h).toFixed(1)}`);
  });
  flush(samples.length);
  return { fill: fills.join(" "), ridge: ridges.join(" ") };
}

/**
 * The skyline and the playing passage side by side on the matcher's axis (note order), either
 * laid over each other or one above the other, with one playhead running through both.
 */
export function ShapeCompare({ contour, match, playhead, mode }: Props) {
  const events = match.excerpt ? excerptEvents(match.excerpt) : pitchesToEvents(match.melody_pitches);
  if (events.length === 0 || contour.every((v) => v === null)) return null;
  const span = validSpan(contour) ?? [0, 1];
  const slots = noteSlots(events.length, span);
  const pitches = events.map((e) => e.midi);
  const order = noteOrderPosition(events, playhead);
  const x = order === null ? null : W * (span[0] + order * (span[1] - span[0]));
  const active = order === null ? -1 : Math.min(events.length - 1, Math.floor(order * events.length));

  const stacked = mode === "stacked";
  const H = stacked ? 196 : 120;
  // Skyline band; in "overlay" the melody shares it, z-scored onto the skyline (as on the staff).
  const ridgeY = (h: number) => (stacked ? 88 - 74 * h : 108 - 92 * h);
  const ridgeBottom = stacked ? 96 : H;
  const land = silhouette(contour, ridgeY, ridgeBottom);
  let melodyY: (k: number) => number;
  if (stacked) {
    const low = Math.min(...pitches), high = Math.max(...pitches);
    melodyY = (k) => 186 - 74 * (high > low ? (pitches[k] - low) / (high - low) : 0.5);
  } else {
    const fitted = fitToContour(pitches, contour);
    melodyY = (k) => ridgeY(fitted[k] ?? 0.5);
  }
  const steps = slots.map(([a, b], k) => `${k ? "L" : "M"}${(W * a).toFixed(1)},${melodyY(k).toFixed(1)} L${(W * b).toFixed(1)},${melodyY(k).toFixed(1)}`).join(" ");

  return (
    <figure className="shape-compare">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" style={{ aspectRatio: `${W} / ${H}` }}
        aria-label={stacked ? "위는 윤곽, 아래는 재생 중인 선율" : "윤곽 위에 겹친 재생 중인 선율"}>
        {stacked && <rect className="band" x="0" y="100" width={W} height="96" />}
        <path className="land" d={land.fill} />
        <path className="ridge" d={land.ridge} />
        <path className="tune" d={steps} />
        {active >= 0 && (
          <path className="tune active" d={`M${(W * slots[active][0]).toFixed(1)},${melodyY(active).toFixed(1)} L${(W * slots[active][1]).toFixed(1)},${melodyY(active).toFixed(1)}`} />
        )}
        {x !== null && <line className="head" x1={x} x2={x} y1="0" y2={H} />}
      </svg>
      <figcaption>
        <span className="key land">맞춰 본 윤곽</span>
        <span className="key tune">재생 중인 선율{stacked ? "" : " (윤곽 높이에 맞춤)"}</span>
        <span className="muted">가로는 음 순서(첫 음 = 윤곽 왼쪽 끝)</span>
      </figcaption>
    </figure>
  );
}
