// City walk (docs/GAME_DESIGN.md §14), built by services/api/scripts/build_walk.py.
// One static file per street: the line to walk and the stops where the skyline plays a phrase.
import { barEvents, type Bar, type Place } from "./expedition.ts";
import { translate, type Lang } from "./i18n.ts";
import { placeName } from "./i18n/names.ts";
import { contourToMelody, type Key, type NoteEvent } from "./melody.ts";
import { steadyBar } from "./showcase.ts";

export interface WalkSpot {
  id: string;
  /** Meters from the start of its line (`line`, the main street when absent). */
  at: number;
  /** Index into `walkLines(walk)`; older files and one-line walks have none (0). */
  line?: number;
  song: string;
  /** The phrase heard here; `places[0]` is the stop (heading = which way the character looks). */
  bar: Bar;
  /** The whole skyline around the stop (deg), every `look_step` degrees from north, for turning. */
  look: (number | null)[];
  /** The land alone around the stop, same steps (see `Walk.views`). */
  land?: (number | null)[];
}

export interface WalkSong {
  id: string;
  ko: string;
  title: string;
  composer: string;
}

export interface Walk {
  version: 1;
  id: string;
  /** City shown with the route name (older files have none). */
  city?: string;
  name: string;
  bpm: number;
  fov: number;
  eye_height: number;
  floor: number;
  look_step: number;
  length_m: number;
  /** [lat, lon] vertices along the street (the main one when the walk branches). */
  route: [number, number][];
  /** A walk with branches: every line, the main street first (`route` again). */
  lines?: WalkLine[];
  spots: WalkSpot[];
  /**
   * Where the player may stand: [lat, lon, all-around skyline, the land alone from 500 m out]
   * across the street's width. A null skyline is a wall (the point is inside a building). Where
   * the skyline rises above the land it is a building, drawn as one (older files have no land).
   */
  views: [number, number, (number | null)[] | null, ((number | null)[] | null)?][];
  landmarks: { name: string; lat: number; lon: number }[];
  songs: WalkSong[];
}

/** One street of a walk. A branch starts on an earlier line, `from.at` meters along it. */
export interface WalkLine {
  name: string;
  route: [number, number][];
  from?: { line: number; at: number };
}

/** One walk on offer (public/walk/index.json, written by build_walk.py). */
export interface WalkEntry {
  id: string;
  city: string;
  name: string;
  length_m: number;
  stops: number;
}

export function parseWalkIndex(value: unknown): WalkEntry[] {
  const v = value as { version?: number; walks?: unknown };
  if (!v || v.version !== 1 || !Array.isArray(v.walks)) return [];
  return v.walks.filter((w): w is WalkEntry => !!w && typeof w.id === "string" && /^[a-z0-9-]{1,64}$/.test(w.id)
    && typeof w.city === "string" && typeof w.name === "string");
}

export function parseWalk(value: unknown): Walk | null {
  const w = value as Walk;
  if (!w || w.version !== 1 || !Array.isArray(w.route) || w.route.length < 2 || !Array.isArray(w.spots)
    || !Array.isArray(w.songs)) return null;
  // Branches must each start on an earlier line; a file that breaks that walks its main street only.
  const lines = Array.isArray(w.lines) && w.lines.every((l, i) => !!l && Array.isArray(l.route) && l.route.length >= 2
    && (i === 0 ? !l.from : !!l.from && l.from.line >= 0 && l.from.line < i)) ? w.lines : undefined;
  const { lines: _given, ...rest } = w;
  return {
    ...rest, ...(lines ? { lines } : {}), spots: w.spots.map((s) => ({ ...s, bar: steadyBar(s.bar) }))
      .filter((s) => (s.line ?? 0) < (lines?.length ?? 1)),
    views: Array.isArray(w.views) ? w.views : [], landmarks: Array.isArray(w.landmarks) ? w.landmarks : [],
  };
}

/** The walk's streets, the main one first; a walk without branches has just its route. */
export function walkLines(walk: Walk): WalkLine[] {
  return walk.lines?.length ? walk.lines : [{ name: walk.name, route: walk.route }];
}

export function lineLength(line: WalkLine): number {
  return legLengths(line.route).reduce((sum, l) => sum + l, 0);
}

/** The line passing nearest to (lat, lon), and where on it; a tie (a junction) keeps `prefer`. */
export function nearestLine(lines: WalkLine[], lat: number, lon: number, prefer = 0): { line: number; at: number; off: number } {
  let best = { line: prefer, ...projectAlong(lines[prefer]?.route ?? lines[0].route, lat, lon) };
  lines.forEach((l, line) => {
    const p = projectAlong(l.route, lat, lon);
    if (p.off < best.off - 0.5) best = { line, ...p };
  });
  return best;
}

/** Where a branch leaves `line`: auto-walking past it asks which way. */
export interface Fork {
  /** The line being walked, and meters along it. */
  line: number;
  at: number;
  /** The branch starting there. */
  branch: number;
}

export function forksOn(lines: WalkLine[], line: number): Fork[] {
  return lines.flatMap((l, branch) => (l.from && l.from.line === line ? [{ line, at: l.from.at, branch }] : []));
}

/** The first fork after `from` and at or before `to` meters on `line` whose branch is not in `passed`. */
export function forkBetween(lines: WalkLine[], line: number, from: number, to: number, passed: Set<number>): Fork | null {
  return forksOn(lines, line).filter((f) => f.at > from && f.at <= to && !passed.has(f.branch))
    .sort((a, b) => a.at - b.at)[0] ?? null;
}

/** One way on at a fork: the line to take, from where, and a label with the turn it needs. */
export interface ForkWay { line: number; at: number; label: string }

export function forkWays(lines: WalkLine[], fork: Fork, heading: number, lang: Lang = "ko"): ForkWay[] {
  const ways: { line: number; at: number }[] = [];
  if (fork.at < lineLength(lines[fork.line]) - 1) ways.push({ line: fork.line, at: fork.at });
  ways.push({ line: fork.branch, at: 0 });
  return ways.map((w) => {
    const d = turnBetween(heading, poseAt(lines[w.line].route, w.at + 1).bearing);
    const arrow = Math.abs(d) <= 35 ? "↑" : Math.abs(d) >= 145 ? "↓" : d > 0 ? "→" : "←";
    return { ...w, label: `${arrow} ${placeName(lines[w.line].name, lang)}` };
  });
}

/** One stretch of a run along a single line, from `from` to `to` meters (either way). */
export interface Leg { line: number; from: number; to: number }

/**
 * The way along the streets from one place to another (each as line and meters along it): up
 * the branches to the line both hang from, along it, and down to the target. Lines form a tree
 * (a branch starts at its own 0 on an earlier line), so there is exactly one such way.
 */
export function routeBetween(lines: WalkLine[], from: { line: number; at: number }, to: { line: number; at: number }): Leg[] {
  // Each line's chain up to the main street: [line, where it was entered from below (its 0)].
  const chain = (line: number) => {
    const out = [line];
    for (let l = line; lines[l]?.from; l = lines[l].from!.line) out.push(lines[l].from!.line);
    return out;
  };
  const up = chain(from.line);
  const down = chain(to.line);
  const common = up.find((l) => down.includes(l)) ?? 0;
  const legs: Leg[] = [];
  // Climb: leave each branch at its start, arriving on its parent at the junction.
  let at = from.at;
  for (const l of up.slice(0, up.indexOf(common))) {
    legs.push({ line: l, from: at, to: 0 });
    at = lines[l].from!.at;
  }
  // Descend: the branches below `common` towards the target, top first.
  const below = down.slice(0, down.indexOf(common)).reverse();
  const entry = below.length ? lines[below[0]].from!.at : to.at;
  legs.push({ line: common, from: at, to: entry });
  below.forEach((l, k) => legs.push({ line: l, from: 0, to: k + 1 < below.length ? lines[below[k + 1]].from!.at : to.at }));
  return legs.filter((leg) => Math.abs(leg.to - leg.from) > 0.01);
}

/**
 * How long a run to a tapped stop takes: `length` m along the streets at `run` m/s (faster for a
 * far stop, so it takes at most about `longest` s), and at least the `away` m straight to the
 * stop at `walk` m/s, so a stop across the street is walked over to rather than jumped to.
 */
export function runSeconds(length: number, away: number, run: number, walk: number, longest: number): number {
  return Math.max(0.4, length / Math.max(run, length / longest), away / walk);
}

/** Meters of a run. */
export function routeLength(legs: Leg[]): number {
  return legs.reduce((sum, leg) => sum + Math.abs(leg.to - leg.from), 0);
}

/**
 * `meters` further along a run: the legs still ahead, where on the first of them the runner is,
 * and the line it is on (the last leg's when the run is over).
 */
export function runOn(legs: Leg[], meters: number): { legs: Leg[]; line: number; at: number; backwards: boolean } {
  let left = Math.max(0, meters);
  const rest = [...legs];
  while (rest.length) {
    const leg = rest[0];
    const length = Math.abs(leg.to - leg.from);
    if (left < length) {
      const dir = Math.sign(leg.to - leg.from);
      const at = leg.from + dir * left;
      return { legs: [{ ...leg, from: at }, ...rest.slice(1)], line: leg.line, at, backwards: dir < 0 };
    }
    left -= length;
    rest.shift();
    if (!rest.length) return { legs: [], line: leg.line, at: leg.to, backwards: leg.to < leg.from };
  }
  return { legs: [], line: 0, at: 0, backwards: false };
}

const M_PER_DEG = 111_000;

function legMeters(a: [number, number], b: [number, number]): [number, number] {
  const north = (b[0] - a[0]) * M_PER_DEG;
  const east = (b[1] - a[1]) * M_PER_DEG * Math.cos(((a[0] + b[0]) / 2) * Math.PI / 180);
  return [east, north];
}

/** Length of each leg in meters (same short-range math as the build script). */
export function legLengths(route: [number, number][]): number[] {
  return route.slice(1).map((b, i) => Math.hypot(...legMeters(route[i], b)));
}

export interface RoutePose {
  lat: number;
  lon: number;
  /** Walking direction, degrees clockwise from north. */
  bearing: number;
}

/** Where the walker is `at` meters along the route (clamped to its ends), and which way it faces. */
export function poseAt(route: [number, number][], at: number): RoutePose {
  const lengths = legLengths(route);
  let rest = Math.max(0, at);
  let k = 0;
  while (k < lengths.length - 1 && rest > lengths[k]) { rest -= lengths[k]; k += 1; }
  const a = route[k], b = route[k + 1];
  const t = lengths[k] > 0 ? Math.min(1, rest / lengths[k]) : 0;
  const [east, north] = legMeters(a, b);
  return {
    lat: a[0] + (b[0] - a[0]) * t,
    lon: a[1] + (b[1] - a[1]) * t,
    bearing: ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360,
  };
}

/** Meters along the route of the point on it nearest to (lat, lon), and how far off the route that is. */
export function projectAlong(route: [number, number][], lat: number, lon: number): { at: number; off: number } {
  let start = 0;
  let best = { at: 0, off: Infinity };
  route.slice(1).forEach((b, i) => {
    const a = route[i];
    const [ex, ny] = legMeters(a, b);
    const [px, py] = legMeters(a, [lat, lon]);
    const len2 = ex * ex + ny * ny;
    const t = len2 > 0 ? Math.min(1, Math.max(0, (px * ex + py * ny) / len2)) : 0;
    const off = Math.hypot(px - ex * t, py - ny * t);
    if (off < best.off) best = { at: start + t * Math.sqrt(len2), off };
    start += Math.sqrt(len2);
  });
  return best;
}

/** Signed smallest turn from `from` to `to`, degrees in (-180, 180]. */
export function turnBetween(from: number, to: number): number {
  const d = (((to - from) % 360) + 540) % 360 - 180;
  return d === -180 ? 180 : d;
}

/** The first stop on `line` strictly after `from` and at or before `to` meters that is not yet visited. */
export function stopBetween(spots: WalkSpot[], from: number, to: number, visited: Set<string>, line = 0): WalkSpot | null {
  return spots.find((s) => (s.line ?? 0) === line && s.at > from && s.at <= to && !visited.has(s.id)) ?? null;
}

/**
 * The skyline (deg) a person at the stop sees facing `heading`: the stored all-around skyline
 * cut to the view with the same pinhole projection as the server's columns.
 */
export function lookRidge(look: (number | null)[], step: number, heading: number, bins = 128, fov = 60): (number | null)[] {
  const n = look.length;
  return Array.from({ length: bins }, (_, i) => {
    const x = (2 * (i + 0.5)) / bins - 1;
    const offset = (Math.atan(x * Math.tan((fov * Math.PI) / 360)) * 180) / Math.PI;
    const index = ((((heading + offset) % 360) + 360) % 360) / step;
    const k = Math.floor(index) % n, t = index - Math.floor(index);
    const a = look[k], b = look[(k + 1) % n];
    if (a === null || b === null) return a ?? b ?? null;
    return a + (b - a) * t;
  });
}

/**
 * A place for the scene drawing anywhere on the street: the skyline in front, and the land alone
 * as its one layer so buildings (what rises above it) are drawn as buildings. Without land the
 * skyline is its own layer: all of it is drawn as land.
 */
export function skylinePlace(look: (number | null)[], step: number, heading: number, fov: number,
  at: { lat: number; lon: number; label?: string }, land?: (number | null)[] | null): Place {
  const round = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);
  const ridge = lookRidge(look, step, heading, 128, fov).map(round);
  const layers = [land ? lookRidge(land, step, heading, 128, fov).map(round) : ridge];
  return { id: `view@${Math.round(heading)}`, lat: at.lat, lon: at.lon, label: at.label, heading, score: 0, layers, ridge };
}

/**
 * What a direction sounds like: its own skyline read as a melody (the expedition's tuning, §8.6),
 * in `key` (a stop's phrase key nearby, so turning to it sounds like arriving).
 */
export function skylineBar(look: (number | null)[], step: number, heading: number, fov: number, key: Key, notes = 16): Bar {
  const melody = contourToMelody(lookRidge(look, step, heading, 128, fov), key, { notes, octaves: 1.5, beat: 0.5 });
  return {
    index: 0, start: 0, length: melody.length, required: false, places: [],
    notes: melody.map((e) => [e.midi, e.start, e.duration] as [number, number, number]),
  };
}

/** A bar with no notes: the scene draws the skyline without a tape. */
export const QUIET_BAR: Bar = { index: 0, start: 0, length: 0, notes: [], required: false, places: [] };

// --- Moving by hand. ---

export function distanceM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  return Math.hypot(...legMeters([a.lat, a.lon], [b.lat, b.lon]));
}

/** `meters` from (lat, lon) towards `bearing` (negative = backwards). */
export function moveBy(lat: number, lon: number, bearing: number, meters: number): { lat: number; lon: number } {
  const rad = (bearing * Math.PI) / 180;
  return {
    lat: lat + (Math.cos(rad) * meters) / M_PER_DEG,
    lon: lon + (Math.sin(rad) * meters) / (M_PER_DEG * Math.cos((lat * Math.PI) / 180)),
  };
}

/** The view grid point nearest to (lat, lon), with its distance; null without a grid. */
export interface NearView {
  index: number;
  distance: number;
  look: (number | null)[] | null;
  land: (number | null)[] | null;
}

export function nearestView(walk: Walk, lat: number, lon: number): NearView | null {
  let best: NearView | null = null;
  walk.views.forEach(([vlat, vlon, look, land], index) => {
    const distance = distanceM({ lat, lon }, { lat: vlat, lon: vlon });
    if (!best || distance < best.distance) best = { index, distance, look, land: land ?? null };
  });
  return best;
}

/**
 * One axis of the on-screen stick (-1..1 from its centre) as a walking or turning amount: still
 * near the centre, gentle for a small push (fine aiming at a sound), full at the rim.
 */
export function stickAxis(v: number, dead = 0.12): number {
  const a = Math.min(1, Math.abs(v));
  if (a <= dead) return 0;
  return Math.sign(v) * ((a - dead) / (1 - dead)) ** 1.5;
}

/** A finger at (dx, dy) px from the stick's centre, kept inside `radius`, as -1..1 per axis. */
export function stickAt(dx: number, dy: number, radius: number): { x: number; y: number } {
  const d = Math.hypot(dx, dy);
  const k = d > radius ? radius / d : 1;
  return { x: (dx * k) / radius, y: (dy * k) / radius };
}

/** How the walker moves this moment; the puppet's pace and pose follow it. */
export type Gait = "idle" | "walk" | "run" | "back" | "turn-left" | "turn-right";

/** Who walks: one of the two trail friends. */
export type Friend = "squirrel" | "mouse";
export const FRIENDS: Record<Friend, string> = { squirrel: "다람쥐", mouse: "시골 쥐" };

/** A friend's name in `lang` (the country mouse of the fable: "country mouse", "乡下老鼠"). */
export function friendName(friend: Friend, lang: Lang = "ko"): string {
  return translate(lang, `friend.${friend}`);
}
const FRIEND_KEY = "musicscape.walk.friend";

/** Who walks until the player picks: the country mouse, come down from the mountains (chapter 2). */
export const DEFAULT_FRIEND: Friend = "mouse";

/** A stored choice, the default friend when there is none or it is not one of the friends. */
export function parseFriend(value: unknown): Friend {
  return value === "mouse" || value === "squirrel" ? value : DEFAULT_FRIEND;
}

export function loadFriend(): Friend {
  try { return parseFriend(localStorage.getItem(FRIEND_KEY)); } catch { return DEFAULT_FRIEND; }
}

export function saveFriend(friend: Friend) {
  try { localStorage.setItem(FRIEND_KEY, friend); } catch { /* private mode: keep it for this visit */ }
}

/** Grid points are ~15 m apart along and 12 m across: farther than this from all of them is off the street. */
export const REACH_M = 10;

/** Whether the walker may stand here: near a grid point that is not inside a building. */
export function canStand(walk: Walk, lat: number, lon: number): boolean {
  const near = nearestView(walk, lat, lon);
  return !!near && near.distance <= REACH_M && near.look !== null;
}

/** Hearing distance of a stop: inside it, the walker hears something and can turn to find it. */
export const HEAR_M = 20;

/** The closest stop within hearing distance, or null. */
export function spotInEarshot(walk: Walk, lat: number, lon: number, radius = HEAR_M): WalkSpot | null {
  let best: WalkSpot | null = null;
  let bestD = Infinity;
  for (const spot of walk.spots) {
    const d = distanceM({ lat, lon }, spot.bar.places[0]);
    if (d <= radius && d < bestD) { best = spot; bestD = d; }
  }
  return best;
}

/**
 * Standing at a stop: closer than this to its point, the nearest grid point is the stop's own
 * (grid points are ≥ 12 m apart), so the skyline drawn is the one its phrase was scored on.
 * Within earshot but farther, the roofline in front is another one: a few meters across the
 * street it often fits the phrase not at all, so the phrase is heard and scored only here.
 */
export const AT_SPOT_M = 5;

/** The stop the walker stands at, or null. */
export function spotHere(walk: Walk, lat: number, lon: number): WalkSpot | null {
  return spotInEarshot(walk, lat, lon, AT_SPOT_M);
}

/**
 * The all-around skyline (and land) to draw here: at a stop its own, the one its phrase was
 * scored from (near a junction another grid point can be nearer than the stop's), else the
 * nearest grid point's, else a stop's within earshot.
 */
export function lookHere(walk: Walk, lat: number, lon: number): { look: (number | null)[] | null; land: (number | null)[] | null } {
  const stop = spotHere(walk, lat, lon);
  if (stop) return { look: stop.look, land: stop.land ?? null };
  const near = nearestView(walk, lat, lon);
  if (near?.look) return { look: near.look, land: near.land };
  const heard = spotInEarshot(walk, lat, lon);
  return { look: heard?.look ?? null, land: heard?.land ?? null };
}

/** Compass bearing (deg, clockwise from north) from a to b. */
export function bearingTo(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const [east, north] = legMeters([a.lat, a.lon], [b.lat, b.lon]);
  return ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360;
}

/** Within earshot but not at the stop: which way to walk to it, from the walker's point of view. */
export function approach(heading: number, from: { lat: number; lon: number }, to: { lat: number; lon: number }, lang: Lang = "ko"): string {
  const d = turnBetween(heading, bearingTo(from, to));
  const a = Math.abs(d);
  const way = a <= 45 ? "ahead" : a >= 135 ? "behind" : d > 0 ? "right" : "left";
  return translate(lang, "walk.closer", { way: translate(lang, `walk.way.${way}`) });
}

/** The landmark within `within` meters, nearest first, or null. */
export function landmarkNear(walk: Walk, lat: number, lon: number, within = 60): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const lm of walk.landmarks) {
    const d = distanceM({ lat, lon }, lm);
    if (d <= within && d < bestD) { best = lm.name; bestD = d; }
  }
  return best;
}

/** Where to turn to hear the stop, from the walker's point of view. */
export function hint(heading: number, target: number, lang: Lang = "ko"): string {
  const d = turnBetween(heading, target);
  const a = Math.abs(d);
  if (a <= FOUND_TOLERANCE) return translate(lang, "walk.hint.here");
  const side = translate(lang, d > 0 ? "walk.right" : "walk.left");
  if (a <= 30) return translate(lang, "walk.hint.little", { side });
  if (a <= 120) return translate(lang, "walk.hint.side", { side });
  return translate(lang, "walk.hint.behind", { side });
}

/** A near wall fills the whole view: no bends to sing. */
export function isWall(ridge: (number | null)[], minDeg = 25): boolean {
  const values = ridge.filter((v): v is number => v !== null);
  return values.length > 0 && Math.min(...values) >= minDeg;
}

/** Facing close enough to the stop's heading to hear its phrase (degrees either side). */
export const FOUND_TOLERANCE = 8;

export function facesPhrase(spot: WalkSpot, heading: number): boolean {
  return Math.abs(turnBetween(spot.bar.places[0].heading, heading)) <= FOUND_TOLERANCE;
}

// --- The music box: phrases collected on this browser. ---

const KEY = "musicscape.walk.";

export function loadCollected(walkId: string): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY + walkId) ?? "[]");
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
  } catch { return []; }
}

/**
 * Stored ids this walk still has, once each. A rebuilt walk may drop a stop, and walks built
 * before ids named their phrase ("gwanghwamun-1") meant another song: those are not shown, but
 * stay stored (see `withCollected`), so a later build that brings the stop back finds them.
 */
export function knownCollected(walk: Walk, ids: string[]): string[] {
  const here = new Set(walk.spots.map((s) => s.id));
  return [...new Set(ids)].filter((id) => here.has(id));
}

/** The stored ids with one more, keeping the ones this build of the walk does not show. */
export function withCollected(stored: string[], id: string): string[] {
  const ids = [...new Set(stored)];
  return ids.includes(id) ? ids : [...ids, id];
}

export function saveCollected(walkId: string, ids: string[]) {
  try { localStorage.setItem(KEY + walkId, JSON.stringify(ids)); } catch { /* private mode: keep it for this visit */ }
}

export interface Collection {
  song: WalkSong;
  /** Collected phrases of the song, in song order. */
  bars: Bar[];
  /** Phrases of the song hidden on this walk. */
  total: number;
}

/** Collected phrases grouped by song (first collected first), each song's phrases in song order. */
export function collections(walk: Walk, collected: string[]): Collection[] {
  const out: Collection[] = [];
  for (const id of collected) {
    const spot = walk.spots.find((s) => s.id === id);
    const song = spot && walk.songs.find((s) => s.id === spot.song);
    if (!spot || !song) continue;
    let group = out.find((c) => c.song.id === song.id);
    if (!group) {
      group = { song, bars: [], total: walk.spots.filter((s) => s.song === song.id).length };
      out.push(group);
    }
    if (!group.bars.some((b) => b.index === spot.bar.index)) group.bars.push(spot.bar);
  }
  for (const c of out) c.bars.sort((a, b) => a.index - b.index);
  return out;
}

/** The stop of a collected song's best-fitting phrase (ties: the earlier in the song): its share card. */
export function bestSpot(walk: Walk, c: Collection): WalkSpot | null {
  let best: WalkSpot | null = null;
  for (const bar of c.bars) {
    const spot = walk.spots.find((s) => s.song === c.song.id && s.bar.index === bar.index);
    if (spot && (!best || spot.bar.places[0].score > best.bar.places[0].score)) best = spot;
  }
  return best;
}

/** For a song hidden in several places on this walk: "●○ 같은 곡이 1곳 더 숨어 있어요"; "" when only one. */
export function moreHidden(found: number, total: number, lang: Lang = "ko"): string {
  if (total <= 1) return "";
  const dots = "●".repeat(Math.min(found, total)) + "○".repeat(Math.max(0, total - found));
  return found >= total ? translate(lang, "walk.allFound", { dots }) : translate(lang, "walk.more", { dots, n: total - found });
}

/** Phrases played one after another with a short breath between them. */
export function joinedEvents(bars: Bar[], breath = 1): NoteEvent[] {
  const events: NoteEvent[] = [];
  let offset = 0;
  for (const bar of bars) {
    const end = bar.notes.reduce((e, [, onset, duration]) => Math.max(e, onset + duration), 0);
    events.push(...barEvents(bar, offset));
    offset += end + breath;
  }
  const total = Math.max(offset - breath, 1);
  return events.map((e) => ({ ...e, x: (e.start + e.duration / 2) / total }));
}

/** Where each phrase of `joinedEvents(bars, breath)` sits, as [from, to] fractions of the whole. */
export function joinedSpans(bars: Bar[], breath = 1): [number, number][] {
  const ends = bars.map((bar) => bar.notes.reduce((e, [, onset, duration]) => Math.max(e, onset + duration), 0));
  const total = Math.max(ends.reduce((s, e) => s + e, 0) + breath * (bars.length - 1), 1);
  let at = 0;
  return ends.map((end) => {
    const span: [number, number] = [at / total, (at + end) / total];
    at += end + breath;
    return span;
  });
}

/** The joined playhead as one phrase's own 0..1 playhead, or null while another phrase (or a breath) plays. */
export function spanPlayhead(span: [number, number], playhead: number | null): number | null {
  if (playhead === null || playhead < span[0] || playhead >= span[1]) return null;
  return (playhead - span[0]) / (span[1] - span[0] || 1);
}
