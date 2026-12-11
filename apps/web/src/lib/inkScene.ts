// Ink-wash scene of one expedition bar: terrain layers far → near on paper, the ridge, the bar as a
// music-box paper strip in the sky (holes: pitch up, note value across), a playhead, and the finders.
import type { Lighting } from "./daylight.ts";
import type { Bar, Find, Place } from "./expedition";
import { barBeats, finderCell, nameHue } from "./expedition.ts";
import { translate, type Lang } from "./i18n.ts";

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

/** Lowest and highest pitch over the given bars, widened to at least a fifth so a flat bar stays calm. */
export function pitchRange(bars: Bar[]): [number, number] {
  const pitches = bars.flatMap((b) => b.notes.map(([m]) => m));
  if (pitches.length === 0) return [60, 67];
  let lo = Math.min(...pitches);
  let hi = Math.max(...pitches);
  const short = 7 - (hi - lo);
  if (short > 0) { lo -= Math.floor(short / 2); hi += Math.ceil(short / 2); }
  return [lo, hi];
}

/** The music-box paper strip floating in the sky, edge to edge so neighbouring scenes join into one roll. */
export function stripBox(rect: Rect): Rect {
  return { x: rect.x, y: rect.y + rect.h * 0.05, w: rect.w, h: rect.h * 0.22 };
}

/** A punched hole: x = onset, width = note value, height on the strip = pitch. */
/** A note on the tape. `skipped`: a stray note that goes against the ridge, shown unpunched, not played. */
export interface Slot { x: number; y: number; w: number; h: number; active: boolean; skipped: boolean }

/** Notes of a bar that sit out (go against the ridge on both sides). */
export function skippedNotes(bar: Bar): Set<number> {
  return new Set(bar.skip ?? []);
}

/** A stray note: an unpunched dotted outline where the hole would be. */
function drawSkipped(ctx: CanvasRenderingContext2D, s: Slot) {
  ctx.save();
  ctx.strokeStyle = ink(0.6);
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 2]);
  ctx.beginPath();
  ctx.roundRect(s.x - 1, s.y - 1, s.w + 2, s.h + 2, (s.h + 2) / 2);
  ctx.stroke();
  ctx.restore();
}

export function noteSlots(bar: Bar, rect: Rect, range: [number, number], playhead: number | null): Slot[] {
  const beats = barBeats(bar) || 1;
  const strip = stripBox(rect);
  const pad = strip.h * 0.2;
  const rows = Math.max(1, range[1] - range[0]);
  const h = Math.max(2.5, strip.h * 0.12);
  const span = rect.w * (1 - 2 * MARGIN);
  const gap = Math.min(span * 0.006, 3);
  const skip = skippedNotes(bar);
  return bar.notes.map(([midi, onset, duration], k) => {
    const level = Math.min(1, Math.max(0, (midi - range[0]) / rows));
    const skipped = skip.has(k);
    const active = !skipped && playhead !== null && playhead >= onset / beats && playhead < (onset + duration) / beats;
    return {
      x: rect.x + rect.w * MARGIN + (span * onset) / beats + gap / 2,
      y: strip.y + strip.h - pad - level * (strip.h - 2 * pad) - h / 2,
      w: Math.max(h, (span * duration) / beats - gap),
      h,
      active,
      skipped,
    };
  });
}

/** Ridge value (angle) at a fraction 0..1 across the view, skipping gaps. */
function ridgeAt(ridge: (number | null)[], at: number): number | null {
  const pos = Math.min(1, Math.max(0, at)) * (ridge.length - 1);
  const i = Math.floor(pos);
  const a = ridge[i];
  const b = ridge[Math.min(ridge.length - 1, i + 1)];
  if (a === null || !Number.isFinite(a)) return b ?? null;
  if (b === null || !Number.isFinite(b)) return a;
  return a + (b - a) * (pos - i);
}

/**
 * The punched notes laid over the ridge, to compare by eye: x = time across the whole view (as
 * scored), y = pitch scaled to the ridge's own rise and fall (same mean and spread over the notes'
 * centers, higher note higher). Holes sit on the line where the melody and the ridge agree.
 */
export function ridgeSlots(bar: Bar, rect: Rect, ridge: (number | null)[], y: (angle: number) => number,
  playhead: number | null): Slot[] {
  const beats = barBeats(bar) || 1;
  const centers = bar.notes.map(([, onset, duration]) => (onset + duration / 2) / beats);
  const heights = centers.map((c) => {
    const a = ridgeAt(ridge, c);
    return a === null ? null : y(a);
  });
  const known = heights.filter((v): v is number => v !== null);
  const mean = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / Math.max(1, xs.length);
  const spread = (xs: number[]) => Math.sqrt(mean(xs.map((v) => (v - mean(xs)) ** 2)));
  const pitches = bar.notes.map(([m]) => m);
  const yMean = known.length ? mean(known) : rect.y + rect.h * 0.5;
  const ySpread = known.length ? spread(known) : 0;
  const pMean = mean(pitches);
  const pSpread = spread(pitches);
  const h = Math.max(3, rect.h * 0.03);
  const gap = Math.min(rect.w * 0.004, 2);
  const skip = skippedNotes(bar);
  return bar.notes.map(([midi, onset, duration], k) => {
    const z = pSpread > 0 ? (midi - pMean) / pSpread : 0;
    const skipped = skip.has(k);
    const active = !skipped && playhead !== null && playhead >= onset / beats && playhead < (onset + duration) / beats;
    return {
      x: rect.x + (rect.w * onset) / beats + gap / 2,
      y: yMean - z * ySpread - h / 2,
      w: Math.max(h, (rect.w * duration) / beats - gap),
      h,
      active,
      skipped,
    };
  });
}

/** Holes over the ridge: a paper rim so they read on dark ink, joined by a faint thread in time order. */
function drawRidgeTape(ctx: CanvasRenderingContext2D, slots: Slot[]) {
  ctx.save();
  ctx.strokeStyle = "rgba(184,55,43,0.45)";
  ctx.lineWidth = 1.2;
  ctx.setLineDash([3, 3]);
  // The thread runs through the notes that play, past the ones that sit out.
  ctx.beginPath();
  slots.filter((s) => !s.skipped).forEach((s, k) => {
    const cx = s.x + s.w / 2;
    const cy = s.y + s.h / 2;
    if (k === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
  });
  ctx.stroke();
  ctx.setLineDash([]);
  for (const s of slots) {
    if (s.skipped) { drawSkipped(ctx, s); continue; }
    const rim = Math.max(1.5, s.h * 0.45);
    ctx.fillStyle = "rgba(248,243,231,0.92)";
    ctx.beginPath();
    ctx.roundRect(s.x - rim, s.y - rim, s.w + 2 * rim, s.h + 2 * rim, (s.h + 2 * rim) / 2);
    ctx.fill();
    ctx.fillStyle = s.active ? SEAL : ink(0.85);
    ctx.beginPath();
    ctx.roundRect(s.x, s.y, s.w, s.h, s.h / 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Paper, sprocket holes, faint guide rows, a bar line at each edge, and the punched notes. */
export function drawStrip(ctx: CanvasRenderingContext2D, rect: Rect, slots: Slot[]) {
  const s = stripBox(rect);
  ctx.save();
  ctx.fillStyle = "#f8f3e7";
  ctx.fillRect(s.x, s.y, s.w, s.h);
  ctx.strokeStyle = ink(0.22);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(s.x, s.y); ctx.lineTo(s.x + s.w, s.y);
  ctx.moveTo(s.x, s.y + s.h); ctx.lineTo(s.x + s.w, s.y + s.h);
  ctx.stroke();
  // Sprocket holes along both edges.
  const r = Math.max(0.8, s.h * 0.025);
  const step = Math.max(6, s.h * 0.22);
  ctx.fillStyle = ink(0.16);
  for (let x = s.x + step / 2; x < s.x + s.w; x += step) {
    ctx.beginPath();
    ctx.arc(x, s.y + s.h * 0.07, r, 0, Math.PI * 2);
    ctx.arc(x, s.y + s.h * 0.93, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = ink(0.07);
  for (let k = 0; k < 7; k++) {
    const y = s.y + s.h * 0.2 + (k * s.h * 0.6) / 6;
    ctx.beginPath(); ctx.moveTo(s.x, y); ctx.lineTo(s.x + s.w, y); ctx.stroke();
  }
  // Bar lines where this scene meets its neighbours.
  ctx.strokeStyle = ink(0.25);
  ctx.beginPath();
  ctx.moveTo(s.x + 0.5, s.y + s.h * 0.14); ctx.lineTo(s.x + 0.5, s.y + s.h * 0.86);
  ctx.moveTo(s.x + s.w - 0.5, s.y + s.h * 0.14); ctx.lineTo(s.x + s.w - 0.5, s.y + s.h * 0.86);
  ctx.stroke();
  for (const slot of slots) {
    if (slot.skipped) { drawSkipped(ctx, slot); continue; }
    ctx.fillStyle = slot.active ? SEAL : ink(0.85);
    ctx.beginPath();
    ctx.roundRect(slot.x, slot.y, slot.w, slot.h, slot.h / 2);
    ctx.fill();
  }
  ctx.restore();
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

function drawFinder(ctx: CanvasRenderingContext2D, art: HTMLImageElement | null,
  cx: number, ground: number, size: number, finder: Find, me: string) {
  ctx.save();
  if (art) {
    const cell = art.naturalWidth / 2;
    ctx.drawImage(art, finderCell(finder.name) * cell, 0, cell, art.naturalHeight,
      cx - size / 2, ground - size, size, size);
  }

  const fontSize = size * 0.21;
  ctx.font = `600 ${fontSize}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const label = finder.mine ? `${finder.name} ${me}` : finder.name;
  const width = Math.min(ctx.measureText(label).width + fontSize, size);
  ctx.fillStyle = "#fff8e9";
  ctx.beginPath();
  ctx.roundRect(cx - width / 2, ground, width, fontSize * 1.5, fontSize * 0.65);
  ctx.fill();
  ctx.fillStyle = finder.mine ? SEAL : `hsl(${nameHue(finder.name)} 25% 24%)`;
  ctx.fillText(label, cx, ground + fontSize * 0.75, width - fontSize * 0.45);
  ctx.restore();
}

export interface SceneOptions {
  bar: Bar;
  place: Place | null;
  finders: Find[];
  finderArt: HTMLImageElement | null;
  /** 0..1 through the bar, or null when not playing. */
  playhead: number | null;
  /** Scale of avatars and text (1 = full scene). */
  detail?: number;
  /** Pitch range of the strip; pass the whole song's so every scene uses the same rows. */
  range?: [number, number];
  /** Bottom-right caption; default "N마디" in `lang`, empty for none. */
  caption?: string;
  /** Language of the default caption and of the "(me)" by the player's own name. */
  lang?: Lang;
  /** "sky": the strip floats above (expedition); "ridge": the holes lie over the ridge to compare. */
  tape?: "sky" | "ridge";
  /** Street scenes: draw the roofs standing above the land as solid ink (see `buildingTops`). */
  buildings?: boolean;
  /** The hour's light (`lighting` in daylight.ts): sky color, the sun, mist and lit buildings. */
  light?: Lighting;
}

/**
 * The skyline where it is a building, not the land (more than `tolerance` degrees above every
 * terrain layer), else null. Without layers every column counts as a building.
 */
export function buildingTops(ridge: (number | null)[], layers: (number | null)[][], tolerance = 1): (number | null)[] {
  return ridge.map((v, i) => {
    if (v === null || !Number.isFinite(v)) return null;
    const land = layers.map((row) => row[i]).filter((a): a is number => a !== null && Number.isFinite(a));
    return land.length === 0 || v - Math.max(...land) > tolerance ? v : null;
  });
}

export interface Block { x0: number; x1: number; top: number }

/**
 * Building columns (`buildingTops`) as blocks with flat roofs: neighbours whose roofs sit within
 * `merge` pixels of each other share one roof at the higher of them. Each column covers half a
 * step either side, so a block's walls fall between columns.
 */
export function buildingBlocks(tops: (number | null)[], rect: Rect, y: (angle: number) => number,
  merge = Math.max(2, rect.h * 0.012)): Block[] {
  const n = tops.length;
  if (n < 2) return [];
  const dx = rect.w / (n - 1);
  const blocks: Block[] = [];
  let open = false;
  tops.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) { open = false; return; }
    const top = y(v);
    const x0 = Math.max(rect.x, rect.x + dx * (i - 0.5));
    const x1 = Math.min(rect.x + rect.w, rect.x + dx * (i + 0.5));
    const last = blocks[blocks.length - 1];
    if (open && last && Math.abs(last.top - top) <= merge) {
      last.x1 = x1;
      last.top = Math.min(last.top, top);
    } else {
      blocks.push({ x0, x1, top });
    }
    open = true;
  });
  return blocks;
}

export interface Pane { x: number; y: number; w: number; h: number; lit: boolean }

/**
 * Block `k`'s windows: a grid of `cell`-wide panes set in from the walls, from under the roof to
 * above `bottom` (the street). One in five is dark and `lit` in five lit (one by day, more after
 * dark), the same ones every time.
 */
export function blockWindows(b: Block, k: number, cell: number, bottom: number, lit = 1): Pane[] {
  const width = b.x1 - b.x0;
  const stepX = cell * 2.2;
  const stepY = cell * 2.6;
  const columns = Math.floor((width - cell) / stepX);
  if (columns < 1 || bottom - b.top <= stepY * 1.5) return [];
  const left = b.x0 + (width - (columns - 1) * stepX - cell) / 2;
  const out: Pane[] = [];
  for (let row = 0, wy = b.top + stepY * 0.6; wy + cell * 1.3 < bottom; row++, wy += stepY) {
    for (let col = 0; col < columns; col++) {
      const n = (k * 7 + row * 13 + col * 29) % 5;
      if (n !== 0) out.push({ x: left + col * stepX, y: wy, w: cell, h: cell * 1.3, lit: n <= lit });
    }
  }
  return out;
}

const BUILDING = [52, 60, 74] as const;

function steel(alpha: number) {
  return `rgba(${BUILDING[0]},${BUILDING[1]},${BUILDING[2]},${alpha})`;
}

/**
 * Buildings drawn unlike the hills: flat cool-grey faces with straight walls and roofs, and rows
 * of windows (some lit, the same ones every time) instead of the hills' soft warm wash. With
 * `light`: the sun behind the walker brightens the faces, sideways it catches one wall edge, at
 * sunset it warms them, and after dark more windows glow.
 */
function drawBuildings(ctx: CanvasRenderingContext2D, blocks: Block[], rect: Rect, light?: Lighting) {
  const floor = rect.y + rect.h;
  const cell = Math.max(1.6, rect.h * 0.016);
  const front = light?.front ?? 0;
  const night = light?.night ?? 0;
  const side = light?.side ?? 0;
  const lit = `rgba(${Math.round(250 + 5 * night)},${Math.round(226 - 12 * night)},${Math.round(160 - 30 * night)},${0.75 + 0.2 * night})`;
  const dark = `rgba(${Math.round(240 - 90 * night)},${Math.round(236 - 81 * night)},${Math.round(224 - 54 * night)},${0.32 - 0.1 * night})`;
  // After dark the faces sink below the night sky, so the roofs still read as a line.
  const shade = (alpha: number) => `rgba(${BUILDING.map((c) => Math.round(c * (1 - 0.5 * night))).join(",")},${alpha + 0.1 * night})`;
  ctx.save();
  blocks.forEach((b, k) => {
    const w = b.x1 - b.x0 + 1;
    const face = ctx.createLinearGradient(0, b.top, 0, floor);
    face.addColorStop(0, shade(0.88 - 0.22 * front));
    face.addColorStop(1, shade(0.62 - 0.18 * front));
    ctx.fillStyle = face;
    // Half a pixel over each wall so neighbouring faces leave no seam.
    ctx.fillRect(b.x0 - 0.5, b.top, w, floor - b.top);
    if (light && light.warm > 0.005) {
      ctx.fillStyle = `rgba(240,160,90,${light.warm})`;
      ctx.fillRect(b.x0 - 0.5, b.top, w, floor - b.top);
    }
    if (Math.abs(side) > 0.05) {
      const near = side > 0 ? b.x1 : b.x0;
      const sheen = ctx.createLinearGradient(near, 0, near - Math.sign(side) * w * 0.45, 0);
      sheen.addColorStop(0, `rgba(255,246,225,${0.22 * Math.abs(side)})`);
      sheen.addColorStop(1, "rgba(255,246,225,0)");
      ctx.fillStyle = sheen;
      ctx.fillRect(b.x0 - 0.5, b.top, w, floor - b.top);
    }
    for (const p of blockWindows(b, k, cell, floor - rect.h * 0.1, light?.lit ?? 1)) {
      ctx.fillStyle = p.lit ? lit : dark;
      ctx.fillRect(p.x, p.y, p.w, p.h);
    }
  });
  // Straight roofs and walls in a darker line.
  ctx.strokeStyle = "rgba(28,32,40,0.85)";
  ctx.lineWidth = Math.max(1, rect.h * 0.004);
  ctx.beginPath();
  blocks.forEach((b, k) => {
    const prev = blocks[k - 1];
    const next = blocks[k + 1];
    ctx.moveTo(b.x0, prev && Math.abs(prev.x1 - b.x0) < 0.5 ? Math.max(prev.top, b.top) : floor);
    ctx.lineTo(b.x0, b.top);
    ctx.lineTo(b.x1, b.top);
    ctx.lineTo(b.x1, next && Math.abs(next.x0 - b.x1) < 0.5 ? Math.max(next.top, b.top) : floor);
  });
  ctx.stroke();
  // A low sun ahead leaves a bright edge along the roofs.
  if (light && light.rim > 0.05) {
    ctx.strokeStyle = `rgba(255,226,170,${0.85 * light.rim})`;
    ctx.lineWidth = Math.max(1.2, rect.h * 0.005);
    ctx.beginPath();
    for (const b of blocks) { ctx.moveTo(b.x0, b.top - 1); ctx.lineTo(b.x1, b.top - 1); }
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * The sun where it stands in the view, a soft disk with a glow, redder the lower it is. Only the
 * sky above the skyline shows it: roofs and ridges in front hide it (the washes are see-through).
 */
function drawSun(ctx: CanvasRenderingContext2D, rect: Rect, light: Lighting, ridge: (number | null)[], y: (angle: number) => number) {
  if (light.sunAt === null) return;
  const r = rect.h * 0.05;
  const cx = rect.x + rect.w * light.sunAt;
  const cy = y(light.altitude);
  if (cy < rect.y - r) return;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(rect.x, rect.y);
  // Down the skyline (a wall, null, leaves no sky) and back along the top.
  ridge.forEach((v, i) => ctx.lineTo(rect.x + (rect.w * i) / (ridge.length - 1), v === null || !Number.isFinite(v) ? rect.y : y(v)));
  ctx.lineTo(rect.x + rect.w, rect.y);
  ctx.closePath();
  ctx.clip();
  const high = Math.min(1, Math.max(0, light.altitude / 20));
  const [cr, cg, cb] = [206 + 26 * high, 84 + 66 * high, 52 + 44 * high];
  const glow = ctx.createRadialGradient(cx, cy, r * 0.8, cx, cy, r * 3.2);
  glow.addColorStop(0, `rgba(${cr},${cg},${cb},${0.32 - 0.14 * high})`);
  glow.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(cx - r * 3.2, cy - r * 3.2, r * 6.4, r * 6.4);
  ctx.fillStyle = `rgba(${cr},${cg},${cb},${0.8 - 0.35 * high})`;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Mist gathering at the mountains' feet, in the sky's own bottom color: the far land fades
 * downwards as in an ink landscape, so the buildings drawn after it stand out in front.
 */
function drawMist(ctx: CanvasRenderingContext2D, rect: Rect, land: (number | null)[], y: (angle: number) => number, light: Lighting) {
  const tops = land.filter((v): v is number => v !== null && Number.isFinite(v)).map(y);
  if (tops.length === 0) return;
  const top = tops.reduce((s, v) => s + v, 0) / tops.length;
  const floor = rect.y + rect.h;
  if (floor - top < 4) return;
  const [r, g, b] = light.mist.map(Math.round);
  const mist = ctx.createLinearGradient(0, top, 0, floor);
  mist.addColorStop(0, `rgba(${r},${g},${b},0)`);
  mist.addColorStop(0.7, `rgba(${r},${g},${b},0.5)`);
  mist.addColorStop(1, `rgba(${r},${g},${b},0.62)`);
  ctx.fillStyle = mist;
  ctx.fillRect(rect.x, top, rect.w, floor - top);
}

export function drawScene(ctx: CanvasRenderingContext2D, rect: Rect,
  { bar, place, finders, finderArt, playhead, detail = 1, range = pitchRange([bar]), lang = "ko",
    caption = translate(lang, bar.required ? "common.bar" : "scene.bridge", { n: bar.index + 1 }),
    tape = "sky", buildings = false, light }: SceneOptions) {
  const me = translate(lang, "common.me");
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();
  const sky = ctx.createLinearGradient(0, rect.y, 0, rect.y + rect.h);
  sky.addColorStop(0, light?.sky[0] ?? "#f4f0e6");
  sky.addColorStop(1, light?.sky[1] ?? PAPER);
  ctx.fillStyle = sky;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

  const ridge = place?.ridge ?? Array.from({ length: 64 }, () => 0);
  const y = angleMapper(ridge, rect);
  if (place) {
    // The sun first, so the land and the roofs hide it where they stand in front of it.
    if (light) drawSun(ctx, rect, light, ridge, y);
    // The whole skyline (buildings included) as the faintest wash, then terrain far → near over it.
    fillLayer(ctx, ridge, rect, y, 0.13);
    const far = [...place.layers].reverse();
    far.forEach((layer, k) => fillLayer(ctx, layer, rect, y, 0.16 + (0.5 * (k + 1)) / far.length));
    // Buildings stand in front of everything, drawn as buildings (not one more ink hill); the
    // brush line then follows only the land between them.
    const tops = buildings ? buildingTops(ridge, place.layers) : null;
    if (light && place.layers.length) drawMist(ctx, rect, place.layers[0], y, light);
    if (tops) drawBuildings(ctx, buildingBlocks(tops, rect, y), rect, light);
    ctx.beginPath();
    trace(ctx, tops ? ridge.map((v, i) => (tops[i] === null ? v : null)) : ridge, rect, y);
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

  const onRidge = tape === "ridge" && !!place;
  if (onRidge) drawRidgeTape(ctx, ridgeSlots(bar, rect, ridge, y, playhead));
  // The bar as a music-box paper strip in the sky; its holes rise and fall like the ridge below.
  else drawStrip(ctx, rect, noteSlots(bar, rect, range, playhead));

  if (playhead !== null) {
    const x = onRidge ? rect.x + rect.w * playhead : rect.x + rect.w * (MARGIN + (1 - 2 * MARGIN) * playhead);
    ctx.strokeStyle = SEAL;
    ctx.globalAlpha = onRidge ? 0.35 : 0.75;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, onRidge ? rect.y + rect.h * 0.08 : stripBox(rect).y);
    ctx.lineTo(x, rect.y + rect.h * 0.9);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Finders stand in the foreground on the left, looking towards the ridge.
  const size = Math.min(rect.h * 0.24, rect.w * 0.18) * detail;
  const firstX = rect.x + rect.w * 0.025 + size / 2;
  const shown = finders.slice(0, 4);
  shown.forEach((f, k) => {
    drawFinder(ctx, finderArt, firstX + k * size * 1.07, rect.y + rect.h * 0.90, size, f, me);
  });
  if (finders.length > shown.length) {
    ctx.fillStyle = ink(0.7);
    ctx.font = `${Math.round(size * 0.32)}px system-ui, sans-serif`;
    ctx.fillText(`+${finders.length - shown.length}`, firstX + shown.length * size * 1.07, rect.y + rect.h * 0.88);
  }
  ctx.fillStyle = ink(0.55);
  ctx.font = `${Math.round(rect.h * 0.035)}px system-ui, sans-serif`;
  ctx.textAlign = "right";
  ctx.fillText(caption, rect.x + rect.w - rect.w * 0.03, rect.y + rect.h * 0.95);
  ctx.restore();
}
