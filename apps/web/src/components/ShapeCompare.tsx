"use client";

import { useId } from "react";

import { useLang } from "@/components/Lang";
import { alongPoints, notePositions, noteOrderIndex, photoWindow, sampleSpan } from "@/lib/compare";
import { excerptEvents, fitToContour, pitchesToEvents } from "@/lib/melody";
import type { MusicMatch } from "@/lib/types";

export type CompareMode = "overlay" | "stacked";

/** A small copy of the analyzed frame; `aspect` is height / width. */
export interface ComparePhoto { url: string; aspect: number }

interface Props {
  /** The matched skyline, 0 (bottom)..1 (top) of the analyzed frame, left→right. */
  contour: (number | null)[];
  match: MusicMatch;
  /** Playback position as the player reports it (fraction of the passage's beats). */
  playhead: number | null;
  mode: CompareMode;
  /** The photo, laid faintly behind the skyline in its own place (photo results only). */
  photo?: ComparePhoto | null;
}

const W = 640;
const MELODY_BAND = 96;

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
 * The skyline and the playing passage on the matcher's axis (note order: first note at the
 * skyline's left end, last at its right end), laid over each other or one above the other, with
 * one playhead through both. The staff below moves its own line by the same note index.
 */
export function ShapeCompare({ contour, match, playhead, mode, photo }: Props) {
  const { t } = useLang();
  const clipId = `band-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const events = match.excerpt ? excerptEvents(match.excerpt) : pitchesToEvents(match.melody_pitches);
  if (events.length === 0 || contour.every((v) => v === null)) return null;
  const n = events.length;
  const xs = notePositions(n, sampleSpan(contour.length)).map((x) => W * x);
  const pitches = events.map((e) => e.midi);
  const index = noteOrderIndex(events, playhead);
  const headX = index === null ? null : alongPoints(xs, index);
  const active = index === null ? -1 : Math.round(index);

  // Skyline band. With a photo it is a window of the frame at the frame's own proportions, so
  // the ridge sits on the real skyline; without one, a fixed band.
  let topH: number;
  let ridgeY: (h: number) => number;
  let image: { y: number; height: number } | null = null;
  if (photo) {
    const frame = W * photo.aspect;
    const [low, high] = photoWindow(contour);
    topH = (high - low) * frame;
    ridgeY = (h) => (high - h) * frame;
    image = { y: -(1 - high) * frame, height: frame };
  } else {
    topH = 120;
    ridgeY = (h) => 108 - 92 * h;
  }
  const stacked = mode === "stacked";
  const H = stacked ? topH + 8 + MELODY_BAND : topH;
  const land = silhouette(contour, ridgeY, topH);

  let melodyY: (k: number) => number;
  if (stacked) {
    const low = Math.min(...pitches), high = Math.max(...pitches);
    const base = topH + 8;
    melodyY = (k) => base + 86 - 74 * (high > low ? (pitches[k] - low) / (high - low) : 0.5);
  } else {
    // z-scored onto the skyline's heights, as on the staff overlay.
    const fitted = fitToContour(pitches, contour);
    melodyY = (k) => ridgeY(fitted[k] ?? 0.5);
  }
  const tune = xs.map((x, k) => `${k ? "L" : "M"}${x.toFixed(1)},${melodyY(k).toFixed(1)}`).join(" ");

  return (
    <figure className="shape-compare">
      <svg viewBox={`0 0 ${W} ${H.toFixed(1)}`} preserveAspectRatio="none" role="img"
        style={{ aspectRatio: `${W} / ${H.toFixed(1)}` }}
        aria-label={t(stacked ? "shape.stackedAria" : "shape.overlayAria")}>
        <defs>
          <clipPath id={clipId}><rect x="0" y="0" width={W} height={topH} /></clipPath>
        </defs>
        {image && (
          <image className="photo" href={photo!.url} x="0" y={image.y} width={W} height={image.height}
            preserveAspectRatio="none" clipPath={`url(#${clipId})`} />
        )}
        {stacked && <rect className="band" x="0" y={topH + 8} width={W} height={MELODY_BAND} />}
        <path className={`land${image ? " over-photo" : ""}`} d={land.fill} />
        <path className="ridge" d={land.ridge} />
        <path className="tune" d={tune} />
        {xs.map((x, k) => (
          <circle key={k} className={`note${k === active ? " active" : ""}`} cx={x} cy={melodyY(k)} r={k === active ? 7 : 4} />
        ))}
        {headX !== null && <line className="head" x1={headX} x2={headX} y1="0" y2={H} />}
      </svg>
      <figcaption>
        <span className="key land">{t("shape.land")}</span>
        <span className="key tune">{t("shape.tune")}{stacked ? "" : t("shape.tuneFitted")}</span>
        <span className="muted">{t("shape.order")}</span>
      </figcaption>
    </figure>
  );
}
