// The skyline drawn behind the staff, laid out the way the matcher compares them: note order is
// the horizontal axis (the first matched note is the skyline's left edge, the last its right edge)
// and heights are z-scored onto the notes' vertical spread. If the shapes match, the line runs
// through the noteheads. Pure — testable in Node.
import { buildingTops, type Block } from "./inkScene.ts";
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

/**
 * Phrase time (0..1) → screen x on an engraved staff. An engraving does not space notes by their
 * length (a whole note is not four quarters wide), so a skyline laid evenly under it would drift
 * from the notes. Each onset is pinned to its notehead instead and time runs linearly between
 * them; the last note runs on at the phrase's mean px per beat. Same clock as the scene's playhead.
 */
export interface TimeAxis {
  t: number[];
  x: number[];
}

export function timeAxis(onsets: number[], durations: number[], heads: number[]): TimeAxis | null {
  const end = onsets.reduce((e, o, k) => Math.max(e, o + durations[k]), 0);
  if (onsets.length < 1 || onsets.length !== heads.length || end <= 0) return null;
  const t: number[] = [];
  const x: number[] = [];
  onsets.forEach((o, k) => {
    // Keep both increasing (a chord or a tie piece can share a place; the first one counts).
    if (t.length && (o / end <= t.at(-1)! || heads[k] <= x.at(-1)!)) return;
    t.push(o / end);
    x.push(heads[k]);
  });
  const last = onsets.length - 1;
  const span = onsets[last] - onsets[0];
  const perBeat = span > 0 && heads[last] > heads[0] ? (heads[last] - heads[0]) / span : 24;
  const [first, final] = [t[0], t.at(-1)!];
  if (first > 0) { t.unshift(0); x.unshift(x[0] - perBeat * first * end); }
  if (final < 1) { t.push(1); x.push(x.at(-1)! + perBeat * (1 - final) * end); }
  return { t, x };
}

/** x of phrase time `at` (0..1) on the axis. */
export function axisX(axis: TimeAxis, at: number): number {
  const { t, x } = axis;
  const u = Math.min(1, Math.max(0, at));
  let i = 0;
  while (i < t.length - 2 && u > t[i + 1]) i++;
  const f = t[i + 1] > t[i] ? (u - t[i]) / (t[i + 1] - t[i]) : 0;
  return x[i] + (x[i + 1] - x[i]) * f;
}

/**
 * The scene's skyline under a phrase's staff, in time: x along `timeAxis` (a note starts where the
 * scene's playhead meets its hole), heights scaled onto the noteheads' spread from the skyline
 * at each note's middle, as the scene's tape is. Higher terrain is higher on the staff.
 */
/** The time axis, the skyline at a phrase time, and angle → y on the staff (see ridgeUnderStaff). */
function fitStaff(ridge: (number | null)[], onsets: number[], durations: number[], heads: Point[]) {
  const filled = fillGaps(ridge);
  const axis = timeAxis(onsets, durations, heads.map((p) => p.x));
  if (!filled || !axis || heads.length < 2) return null;
  const end = onsets.reduce((e, o, k) => Math.max(e, o + durations[k]), 0);
  const at = (u: number) => {
    const pos = Math.min(1, Math.max(0, u)) * (filled.length - 1);
    const i = Math.floor(pos);
    return i + 1 < filled.length ? filled[i] + (filled[i + 1] - filled[i]) * (pos - i) : filled[i];
  };
  const s = stats(onsets.map((o, k) => at((o + durations[k] / 2) / end)));
  const y = stats(heads.map((p) => p.y));
  const toY = (v: number) => y.mean - (s.sd ? (v - s.mean) / s.sd : 0) * y.sd;
  return { axis, at, toY };
}

export function ridgeUnderStaff(
  ridge: (number | null)[], onsets: number[], durations: number[], heads: Point[], perGap = 6,
): { line: Point[]; axis: TimeAxis } | null {
  const fit = fitStaff(ridge, onsets, durations, heads);
  if (!fit) return null;
  const { axis, at, toY } = fit;
  const line: Point[] = [];
  for (let i = 0; i < axis.t.length - 1; i++) {
    for (let k = 0; k < perGap; k++) {
      const u = axis.t[i] + ((axis.t[i + 1] - axis.t[i]) * k) / perGap;
      line.push({ x: axisX(axis, u), y: toY(at(u)) });
    }
  }
  line.push({ x: axis.x.at(-1)!, y: toY(at(1)) });
  return { line, axis };
}

/** The scene under a staff, drawn the way the scene draws a street: buildings apart from the land. */
export interface StaffScene {
  axis: TimeAxis;
  /** The whole skyline, for the faint wash under everything. */
  line: Point[];
  /** Columns that are buildings, as flat-roofed blocks (walls between columns, roofs merged). */
  blocks: Block[];
  /** The land between them: runs of the skyline where it is not a building. */
  land: Point[][];
}

/**
 * `ridgeUnderStaff` split as the scene splits it (`buildingTops`: more than a degree above every
 * terrain layer is a building). Each column keeps its time: column i of n sits at phrase time
 * i/(n-1) on the time axis, its block reaching half a column either side. Neighbouring roofs
 * within `merge` px share one roof at the higher.
 */
export function sceneUnderStaff(
  ridge: (number | null)[], layers: (number | null)[][], onsets: number[], durations: number[], heads: Point[],
  merge = 2,
): StaffScene | null {
  const laid = ridgeUnderStaff(ridge, onsets, durations, heads);
  const fit = fitStaff(ridge, onsets, durations, heads);
  if (!laid || !fit) return null;
  const { axis, at, toY } = fit;
  const n = ridge.length;
  const xAt = (i: number) => axisX(axis, Math.min(1, Math.max(0, i / (n - 1))));
  const tops = buildingTops(ridge, layers);
  const blocks: Block[] = [];
  const land: Point[][] = [];
  let run: Point[] | null = null;
  let open = false;
  tops.forEach((v, i) => {
    if (v === null) {
      open = false;
      if (ridge[i] === null || !Number.isFinite(ridge[i])) { run = null; return; }
      if (!run) { run = []; land.push(run); }
      run.push({ x: xAt(i), y: toY(at(i / (n - 1))) });
      return;
    }
    run = null;
    const top = toY(v);
    const x0 = xAt(i - 0.5);
    const x1 = xAt(i + 0.5);
    const last = blocks.at(-1);
    if (open && last && Math.abs(last.top - top) <= merge) {
      last.x1 = x1;
      last.top = Math.min(last.top, top);
    } else {
      blocks.push({ x0, x1, top });
    }
    open = true;
  });
  return { axis, line: laid.line, blocks, land: land.filter((r) => r.length > 1) };
}

/** Filled silhouette under the line, closed at `bottom`. */
export function silhouettePath(points: Point[], bottom: number): string {
  if (points.length < 2) return "";
  const line = points.map((p) => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  return `M${points[0].x.toFixed(1)},${bottom} ${line} L${points.at(-1)!.x.toFixed(1)},${bottom} Z`;
}
