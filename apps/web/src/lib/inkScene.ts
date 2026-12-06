// Ink-wash scene of one expedition bar: terrain layers far → near on paper, the ridge, a staff that
// follows the ridge with the bar's notes on it, a playhead, and the finders standing in front.
import type { Bar, Find, Place } from "./expedition";
import { barBeats, nameHue } from "./expedition.ts";

export interface Rect { x: number; y: number; w: number; h: number }

export const PAPER = "#efe9dc";
const INK = [34, 38, 44];
const SEAL = "#b8372b";
const MARGIN = 0.06;

/** Elevation angle → y. The ridge spans 30–65 % of the height; lower terrain sinks below. */
export function angleMapper(ridge: (number | null)[], rect: Rect): (angle: number) => number {
  const values = ridge.filter((v): v is number => v !== null && Number.isFinite(v));
  const top = values.length ? Math.max(...values) : 1;
  const bottom = values.length ? Math.min(...values) : 0;
  const span = Math.max(top - bottom, 0.4);
  return (a) => Math.min(rect.y + rect.h, rect.y + rect.h * 0.3 + ((top - a) / span) * rect.h * 0.35);
}

/** Linear interpolation over evenly spaced samples, nulls bridged. */
export function sampleAt(values: (number | null)[], t: number): number | null {
  const known = values.flatMap((v, i) => (v === null || !Number.isFinite(v) ? [] : [[i, v] as const]));
  if (known.length === 0) return null;
  const x = Math.min(1, Math.max(0, t)) * (values.length - 1);
  if (x <= known[0][0]) return known[0][1];
  for (let k = 1; k < known.length; k++) {
    const [i1, v1] = known[k];
    if (x <= i1) {
      const [i0, v0] = known[k - 1];
      return v0 + ((x - i0) / (i1 - i0 || 1)) * (v1 - v0);
    }
  }
  return known[known.length - 1][1];
}

/** Moving average for a calm staff over a rough ridge. */
export function smoothed(values: (number | null)[], radius = 6): (number | null)[] {
  return values.map((v, i) => {
    if (v === null) return null;
    const around = values.slice(Math.max(0, i - radius), i + radius + 1).filter((x): x is number => x !== null);
    return around.reduce((s, x) => s + x, 0) / around.length;
  });
}

/** Staff position in half-gaps above the bottom line (0 = bottom line, 4 = middle, 8 = top). */
export function staffPosition(midi: number, centre: number): number {
  return Math.max(-3, Math.min(11, 4 + Math.round(((midi - centre) * 7) / 12)));
}

export interface NotePoint { x: number; y: number; position: number; active: boolean }

export function notePoints(bar: Bar, ridge: (number | null)[], rect: Rect, playhead: number | null): NotePoint[] {
  const beats = barBeats(bar) || 1;
  const map = angleMapper(ridge, rect);
  const calm = smoothed(ridge);
  const pitches = bar.notes.map(([m]) => m).sort((a, b) => a - b);
  const centre = pitches[Math.floor(pitches.length / 2)] ?? 60;
  const gap = rect.h * 0.022;
  return bar.notes.map(([midi, onset, duration]) => {
    const t = (onset + duration / 2) / beats;
    const x = rect.x + rect.w * (MARGIN + (1 - 2 * MARGIN) * t);
    const ground = map(sampleAt(calm, t) ?? 0);
    const position = staffPosition(midi, centre);
    const active = playhead !== null && playhead >= onset / beats && playhead < (onset + duration) / beats;
    return { x, y: ground - gap * 1.6 - (position * gap) / 2, position, active };
  });
}

function ink(alpha: number) {
  return `rgba(${INK[0]},${INK[1]},${INK[2]},${alpha})`;
}

function trace(ctx: CanvasRenderingContext2D, values: (number | null)[], rect: Rect, y: (a: number) => number, lift = 0) {
  let open = false;
  values.forEach((v, i) => {
    const x = rect.x + (rect.w * i) / (values.length - 1);
    if (v === null || !Number.isFinite(v)) { open = false; return; }
    if (open) ctx.lineTo(x, y(v) - lift); else ctx.moveTo(x, y(v) - lift);
    open = true;
  });
}

function fillLayer(ctx: CanvasRenderingContext2D, values: (number | null)[], rect: Rect, y: (a: number) => number, alpha: number) {
  const floor = rect.y + rect.h;
  const filled = values.map((v) => (v === null || !Number.isFinite(v) ? null : v));
  if (filled.every((v) => v === null)) return;
  const tops = filled.map((v) => (v === null ? floor : y(v)));
  const top = Math.min(...tops);
  const wash = ctx.createLinearGradient(0, top, 0, floor);
  wash.addColorStop(0, ink(alpha));
  wash.addColorStop(0.55, ink(alpha * 0.45));
  wash.addColorStop(1, ink(alpha * 0.1));
  ctx.beginPath();
  ctx.moveTo(rect.x, floor);
  tops.forEach((t, i) => ctx.lineTo(rect.x + (rect.w * i) / (tops.length - 1), t));
  ctx.lineTo(rect.x + rect.w, floor);
  ctx.closePath();
  ctx.fillStyle = wash;
  ctx.fill();
}

export type Pose = "look" | "camera";

export function drawAvatar(ctx: CanvasRenderingContext2D, cx: number, ground: number, size: number,
  name: string, pose: Pose, mine: boolean) {
  const hue = nameHue(name);
  ctx.save();
  ctx.fillStyle = `hsl(${hue} 45% 42%)`;
  ctx.strokeStyle = ink(0.85);
  ctx.lineWidth = Math.max(1, size * 0.06);
  // body
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.32, ground);
  ctx.quadraticCurveTo(cx - size * 0.3, ground - size * 0.75, cx, ground - size * 0.78);
  ctx.quadraticCurveTo(cx + size * 0.3, ground - size * 0.75, cx + size * 0.32, ground);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // head, looking right (towards the ridge)
  ctx.fillStyle = "#f6efe2";
  ctx.beginPath();
  ctx.arc(cx + size * 0.04, ground - size * 0.98, size * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = ink(0.9);
  ctx.beginPath();
  ctx.arc(cx + size * 0.14, ground - size * 1.0, size * 0.035, 0, Math.PI * 2);
  ctx.fill();
  if (pose === "camera") {
    ctx.fillStyle = ink(0.85);
    ctx.fillRect(cx + size * 0.2, ground - size * 1.08, size * 0.26, size * 0.18);
    ctx.fillStyle = "#f6efe2";
    ctx.beginPath();
    ctx.arc(cx + size * 0.33, ground - size * 0.99, size * 0.05, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(cx + size * 0.1, ground - size * 0.6);
    ctx.lineTo(cx + size * 0.48, ground - size * 0.82);
    ctx.stroke();
  }
  ctx.fillStyle = mine ? SEAL : ink(0.85);
  ctx.font = `${Math.round(size * 0.3)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.fillText(mine ? `${name} (나)` : name, cx, ground + size * 0.36);
  ctx.restore();
}

export interface SceneOptions {
  bar: Bar;
  place: Place | null;
  finders: Find[];
  /** 0..1 through the bar, or null when not playing. */
  playhead: number | null;
  /** Scale of avatars and text (1 = full scene). */
  detail?: number;
}

export function drawScene(ctx: CanvasRenderingContext2D, rect: Rect, { bar, place, finders, playhead, detail = 1 }: SceneOptions) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();
  const sky = ctx.createLinearGradient(0, rect.y, 0, rect.y + rect.h);
  sky.addColorStop(0, "#f4f0e6");
  sky.addColorStop(1, PAPER);
  ctx.fillStyle = sky;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

  const ridge = place?.ridge ?? Array.from({ length: 64 }, () => 0);
  const y = angleMapper(ridge, rect);
  if (place) {
    // The whole skyline (buildings included) as the faintest wash, then terrain far → near over it.
    fillLayer(ctx, ridge, rect, y, 0.13);
    const far = [...place.layers].reverse();
    far.forEach((layer, k) => fillLayer(ctx, layer, rect, y, 0.16 + (0.5 * (k + 1)) / far.length));
    ctx.beginPath();
    trace(ctx, ridge, rect, y);
    ctx.strokeStyle = ink(0.9);
    ctx.lineWidth = Math.max(1.2, rect.h * 0.005);
    ctx.stroke();
  } else {
    // Bridge bar: mist between scenes.
    const mist = ctx.createLinearGradient(0, rect.y + rect.h * 0.4, 0, rect.y + rect.h);
    mist.addColorStop(0, ink(0));
    mist.addColorStop(1, ink(0.12));
    ctx.fillStyle = mist;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  }

  // Staff following the (smoothed) ridge, with the bar's notes.
  const gap = rect.h * 0.022;
  const calm = smoothed(ridge);
  ctx.strokeStyle = ink(0.28);
  ctx.lineWidth = 1;
  for (let k = 0; k < 5; k++) {
    ctx.beginPath();
    trace(ctx, calm, rect, y, gap * 1.6 + k * gap);
    ctx.stroke();
  }
  for (const n of notePoints(bar, ridge, rect, playhead)) {
    ctx.fillStyle = n.active ? SEAL : ink(0.92);
    ctx.beginPath();
    ctx.ellipse(n.x, n.y, gap * 0.62, gap * 0.44, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = Math.max(1, gap * 0.12);
    ctx.beginPath();
    const up = n.position < 4;
    ctx.moveTo(n.x + (up ? gap * 0.58 : -gap * 0.58), n.y);
    ctx.lineTo(n.x + (up ? gap * 0.58 : -gap * 0.58), n.y + (up ? -3.2 : 3.2) * gap);
    ctx.stroke();
  }

  if (playhead !== null) {
    const x = rect.x + rect.w * (MARGIN + (1 - 2 * MARGIN) * playhead);
    ctx.strokeStyle = SEAL;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, rect.y + rect.h * 0.12);
    ctx.lineTo(x, rect.y + rect.h * 0.9);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Finders stand in the foreground on the left, looking towards the ridge.
  const size = rect.h * 0.13 * detail;
  const shown = finders.slice(0, 4);
  shown.forEach((f, k) => {
    drawAvatar(ctx, rect.x + rect.w * 0.07 + k * size * 1.05, rect.y + rect.h * 0.9, size, f.name,
      k % 2 ? "camera" : "look", f.mine);
  });
  if (finders.length > shown.length) {
    ctx.fillStyle = ink(0.7);
    ctx.font = `${Math.round(size * 0.32)}px system-ui, sans-serif`;
    ctx.fillText(`+${finders.length - shown.length}`, rect.x + rect.w * 0.07 + shown.length * size * 1.05, rect.y + rect.h * 0.88);
  }
  ctx.fillStyle = ink(0.55);
  ctx.font = `${Math.round(rect.h * 0.035)}px system-ui, sans-serif`;
  ctx.textAlign = "right";
  ctx.fillText(`${bar.index + 1}마디${bar.required ? "" : " · 이음"}`, rect.x + rect.w - rect.w * 0.03, rect.y + rect.h * 0.08);
  ctx.restore();
}
