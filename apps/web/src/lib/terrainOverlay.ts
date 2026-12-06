// The skyline drawn behind the staff, laid out the way the matcher compares them: note order is
// the horizontal axis (the first matched note is the skyline's left edge, the last its right edge)
// and heights are z-scored onto the notes' vertical spread. If the shapes match, the line runs
// through the noteheads. Pure — testable in Node.
import { fillGaps } from "./melody.ts";

export interface Point {
  x: number;
  y: number;
}

function stats(xs: number[]) {
  const mean = xs.reduce((s, v) => s + v, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((s, v) => s + (v - mean) ** 2, 0) / xs.length);
  return { mean, sd };
}

/**
 * Points of the skyline along the matched notes' centres (screen coordinates, y down).
 * `perGap` samples between neighbouring notes keep the terrain's own bends visible.
 */
export function terrainLine(samples: (number | null)[], notes: Point[], perGap = 8): Point[] {
  const filled = fillGaps(samples);
  if (!filled || notes.length < 2) return [];
  const n = notes.length;
  const at = (t: number) => {
    const pos = t * (filled.length - 1);
    const i = Math.floor(pos);
    const f = pos - i;
    return i + 1 < filled.length ? filled[i] * (1 - f) + filled[i + 1] * f : filled[i];
  };
  // Scale from the skyline at the notes' positions, so an identical shape lands on every head.
  const s = stats(notes.map((_, i) => at(i / (n - 1))));
  const y = stats(notes.map((p) => p.y));
  // Higher terrain is higher on the staff, which is a smaller y.
  const toY = (v: number) => y.mean - (s.sd ? (v - s.mean) / s.sd : 0) * y.sd;
  const points: Point[] = [];
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < perGap; k++) {
      const f = k / perGap;
      points.push({
        x: notes[i].x + (notes[i + 1].x - notes[i].x) * f,
        y: toY(at((i + f) / (n - 1))),
      });
    }
  }
  points.push({ x: notes[n - 1].x, y: toY(at(1)) });
  return points;
}

/** Filled silhouette under the line, closed at `bottom`. */
export function silhouettePath(points: Point[], bottom: number): string {
  if (points.length < 2) return "";
  const line = points.map((p) => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  return `M${points[0].x.toFixed(1)},${bottom} ${line} L${points.at(-1)!.x.toFixed(1)},${bottom} Z`;
}
