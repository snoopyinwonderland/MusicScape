// City walk (docs/GAME_DESIGN.md §14), built by services/api/scripts/build_walk.py.
// One static file per street: the line to walk and the stops where the skyline plays a phrase.
import { barEvents, type Bar, type Place } from "./expedition.ts";
import { contourToMelody, type Key, type NoteEvent } from "./melody.ts";

export interface WalkSpot {
  id: string;
  /** Meters from the start of the walk. */
  at: number;
  song: string;
  /** The phrase heard here; `places[0]` is the stop (heading = which way the character looks). */
  bar: Bar;
  /** The whole skyline around the stop (deg), every `look_step` degrees from north, for turning. */
  look: (number | null)[];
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
  name: string;
  bpm: number;
  fov: number;
  eye_height: number;
  floor: number;
  look_step: number;
  length_m: number;
  /** [lat, lon] vertices along the street. */
  route: [number, number][];
  spots: WalkSpot[];
  songs: WalkSong[];
}

export function parseWalk(value: unknown): Walk | null {
  const w = value as Walk;
  if (!w || w.version !== 1 || !Array.isArray(w.route) || w.route.length < 2 || !Array.isArray(w.spots)
    || !Array.isArray(w.songs)) return null;
  return w;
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

/** Signed smallest turn from `from` to `to`, degrees in (-180, 180]. */
export function turnBetween(from: number, to: number): number {
  const d = (((to - from) % 360) + 540) % 360 - 180;
  return d === -180 ? 180 : d;
}

/** The first stop strictly after `from` and at or before `to` meters that is not yet visited. */
export function stopBetween(spots: WalkSpot[], from: number, to: number, visited: Set<string>): WalkSpot | null {
  return spots.find((s) => s.at > from && s.at <= to && !visited.has(s.id)) ?? null;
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

/** A place for the scene drawing while turning: the skyline only, no distance layers. */
export function lookPlace(spot: WalkSpot, heading: number, fov: number, step: number): Place {
  const stop = spot.bar.places[0];
  return { ...stop, id: `${spot.id}@${Math.round(heading)}`, heading, score: 0, layers: [],
    ridge: lookRidge(spot.look, step, heading, 128, fov).map((v) => (v === null ? null : Math.round(v * 100) / 100)) };
}

/**
 * What another direction sounds like: its own skyline read as a melody (the expedition's tuning,
 * §8.6), in the key of the stop's phrase so turning back to it sounds like arriving.
 */
export function lookBar(spot: WalkSpot, heading: number, fov: number, step: number, key: Key, notes = 16): Bar {
  const melody = contourToMelody(lookRidge(spot.look, step, heading, 128, fov), key, { notes, octaves: 1.5, beat: 0.5 });
  return {
    index: spot.bar.index, start: 0, length: melody.length, required: false, places: [],
    notes: melody.map((e) => [e.midi, e.start, e.duration] as [number, number, number]),
  };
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
