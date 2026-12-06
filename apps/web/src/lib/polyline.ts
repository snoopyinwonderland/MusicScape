// Pure helpers for the user-drawn skyline polyline. Points are [x, h] with x strictly
// increasing (the API rejects duplicate x), x/h in 0..1, h measured from the bottom.
import type { Contour, PolylinePoint } from "./types";

export const MAX_POINTS = 256;
/** Smallest x gap between neighbours, so x stays strictly increasing. */
export const MIN_GAP = 0.002;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Insert a point in x order. Returns null when full, the same array when too close to a neighbour. */
export function insertPoint(points: PolylinePoint[], [x, h]: PolylinePoint): PolylinePoint[] | null {
  if (points.length >= MAX_POINTS) return null;
  if (points.some(([px]) => Math.abs(px - x) < MIN_GAP)) return points;
  const next: PolylinePoint = [clamp(x, 0, 1), clamp(h, 0, 1)];
  const index = points.findIndex(([px]) => px > x);
  return index === -1 ? [...points, next] : [...points.slice(0, index), next, ...points.slice(index)];
}

/** Move point i, keeping it between its neighbours so the order never changes. */
export function movePoint(points: PolylinePoint[], i: number, [x, h]: PolylinePoint): PolylinePoint[] {
  const lo = i > 0 ? points[i - 1][0] + MIN_GAP : 0;
  const hi = i < points.length - 1 ? points[i + 1][0] - MIN_GAP : 1;
  return points.map((p, j) => (j === i ? [clamp(x, lo, hi), clamp(h, 0, 1)] : p));
}

/**
 * Index of the point nearest to a pointer at (px, py) pixels in a width × height frame, if it is
 * within `radius` pixels. Lets a finger grab a point without landing exactly on its dot.
 */
export function nearestPoint(
  points: PolylinePoint[], px: number, py: number, width: number, height: number, radius: number,
): number | null {
  let best: number | null = null;
  let bestDistance = radius;
  points.forEach(([x, h], i) => {
    const d = Math.hypot(x * width - px, (1 - h) * height - py);
    if (best === null ? d <= bestDistance : d < bestDistance) { best = i; bestDistance = d; }
  });
  return best;
}

/** Where a point dragged from `start` ends up when the pointer moved from `from` to `to`. */
export function dragBy(start: PolylinePoint, from: PolylinePoint, to: PolylinePoint): PolylinePoint {
  return [start[0] + to[0] - from[0], start[1] + to[1] - from[1]];
}

/**
 * Redraw a section: the traced path (any direction, any wobble) replaces every point within its
 * x span; points outside it stay. The trace is ordered by x, thinned to MIN_GAP and simplified.
 */
export function replaceSpan(points: PolylinePoint[], trace: PolylinePoint[], tolerance = 0.004): PolylinePoint[] {
  const sorted = trace
    .map(([x, h]): PolylinePoint => [clamp(x, 0, 1), clamp(h, 0, 1)])
    .sort((a, b) => a[0] - b[0]);
  if (sorted.length < 2) return points;
  const lo = sorted[0][0], hi = sorted[sorted.length - 1][0];
  if (hi - lo < MIN_GAP) return points;
  const kept = points.filter(([x]) => x < lo - MIN_GAP || x > hi + MIN_GAP);
  const room = MAX_POINTS - kept.length;
  if (room < 2) return points;
  const thinned: PolylinePoint[] = [];
  for (const p of sorted) {
    const last = thinned.at(-1);
    if (!last || p[0] - last[0] >= MIN_GAP) thinned.push(p);
  }
  let t = tolerance;
  let line = simplify(thinned, t);
  while (line.length > room) { t *= 1.5; line = simplify(thinned, t); }
  return [...kept, ...line].sort((a, b) => a[0] - b[0]);
}

export function removePoint(points: PolylinePoint[], i: number): PolylinePoint[] {
  return points.filter((_, j) => j !== i);
}

/** Starting points from a contour (bin centres), simplified so they are few enough to edit. */
export function fromContour(contour: Contour, maxPoints = 24): PolylinePoint[] {
  const n = contour.samples.length;
  const raw: PolylinePoint[] = [];
  contour.samples.forEach((h, i) => {
    if (h !== null) raw.push([(i + 0.5) / n, h]);
  });
  if (raw.length <= 2) return raw;
  let tolerance = 0.005;
  let simplified = simplify(raw, tolerance);
  while (simplified.length > maxPoints) {
    tolerance *= 1.5;
    simplified = simplify(raw, tolerance);
  }
  return simplified;
}

/** Ramer–Douglas–Peucker. */
export function simplify(points: PolylinePoint[], tolerance: number): PolylinePoint[] {
  if (points.length <= 2) return points;
  const [ax, ay] = points[0];
  const [bx, by] = points[points.length - 1];
  const len = Math.hypot(bx - ax, by - ay) || 1;
  let worst = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i];
    const d = Math.abs((by - ay) * px - (bx - ax) * py + bx * ay - by * ax) / len;
    if (d > worst) {
      worst = d;
      index = i;
    }
  }
  if (worst <= tolerance) return [points[0], points[points.length - 1]];
  return [
    ...simplify(points.slice(0, index + 1), tolerance).slice(0, -1),
    ...simplify(points.slice(index), tolerance),
  ];
}
