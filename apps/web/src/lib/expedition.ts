// Fan expedition prototype (docs/GAME_DESIGN.md §8). An event file (scripts/build_expedition_event.py)
// hides the required bars of one song at map places; fans collect them and the finished song plays
// as an ink-wash panorama with every finder. Progress lives in this browser only (prototype).
import type { NoteEvent } from "./melody";

export interface Place {
  id: string;
  lat: number;
  lon: number;
  heading: number;
  score: number;
  /** Elevation angles (deg) across the view, left → right. */
  ridge: (number | null)[];
  /** Terrain-only ridges per distance band, near → far, same azimuths. */
  layers: (number | null)[][];
  /** Showcase only: a public landmark's name, or "near <landmark>". */
  label?: string;
}

export interface Bar {
  index: number;
  start: number;
  length: number;
  /** [midi, onset, duration] in quarter notes from the bar start. */
  notes: [number, number, number][];
  /**
   * Notes after the phrase and before the next bar's (same clock as `notes`), so the bars played
   * in a row are the whole song. Played and drawn in the ending; not part of the collected phrase.
   */
  tail?: [number, number, number][];
  /**
   * Indices into `notes` that go against the place's ridge on both sides (stray notes). They stay
   * on the staff and the tape in a dotted ring but are not played: their time is a rest.
   */
  skip?: number[];
  /** A bridge bar (no place passed the floor) is played but not collected. */
  required: boolean;
  places: Place[];
  /** Where the phrase sits in the song's measures, for bar lines on the staff (older files: none). */
  staff?: BarStaff;
  /**
   * Played beats per written beat, set on the page when `notes` and `tail` are stretched to one
   * pace (`steadyBar`); absent = 1. The staff writes `duration / pace`: the score's lengths.
   */
  pace?: number;
}

/** `phrase_staff` in services/api/app/music/excerpt.py. All in quarters. */
export interface BarStaff {
  /** Time signature, e.g. [6, 8]; null for free bars. */
  meter: [number, number] | null;
  /** Where the first note falls in its measure. */
  at: number;
  /** Lengths of the measures from the first note's to the last note's. */
  measures: number[];
  /** Each note's time from the first, rests kept (the played `notes` close long rests up). */
  onsets: number[];
  /** The first bar's number as the score prints it; null for a pickup or when unknown. */
  number?: string | null;
}

export interface ExpeditionEvent {
  version: 1;
  id: string;
  title: string;
  artist: string;
  license: string;
  bpm: number;
  fov: number;
  floor: number;
  bars: Bar[];
}

export interface Find {
  bar: number;
  place: string;
  name: string;
  /** Joined after the first full performance. */
  encore: boolean;
  /** Collected by this browser's player (not a demo fan). */
  mine: boolean;
}

export interface Progress {
  finds: Find[];
  /** When the last required bar opened (the premiere). */
  premiere: number | null;
}

export const EMPTY: Progress = { finds: [], premiere: null };

export function parseEvent(value: unknown): ExpeditionEvent | null {
  const e = value as ExpeditionEvent;
  if (!e || e.version !== 1 || !Array.isArray(e.bars) || typeof e.title !== "string") return null;
  return e;
}

export function requiredBars(event: ExpeditionEvent): Bar[] {
  return event.bars.filter((b) => b.required);
}

export function openBars(event: ExpeditionEvent, progress: Progress): Set<number> {
  const required = new Set(requiredBars(event).map((b) => b.index));
  return new Set(progress.finds.map((f) => f.bar).filter((b) => required.has(b)));
}

export function isComplete(event: ExpeditionEvent, progress: Progress): boolean {
  return openBars(event, progress).size === requiredBars(event).length;
}

/** Collect a place's bar. The same bar may be found by many people; one entry per name and place. */
export function collect(event: ExpeditionEvent, progress: Progress, bar: number, place: string,
  name: string, mine: boolean, now = Date.now()): Progress {
  const target = event.bars.find((b) => b.index === bar);
  if (!target?.required || !target.places.some((p) => p.id === place)) return progress;
  if (progress.finds.some((f) => f.place === place && f.name === name)) return progress;
  const finds = [...progress.finds, { bar, place, name, mine, encore: progress.premiere !== null }];
  const next = { finds, premiere: progress.premiere };
  return progress.premiere === null && isComplete(event, next) ? { ...next, premiere: now } : next;
}

const DEMO_FANS = ["하늘", "도담", "윤슬", "새벽", "보라", "가온", "나래", "다솜", "라온", "미르", "벼리", "산들"];

/** Prototype only: other fans find every bar still closed (one each), so the ending can be seen. */
export function demoFill(event: ExpeditionEvent, progress: Progress): Progress {
  const open = openBars(event, progress);
  let next = progress;
  let k = 0;
  for (const bar of requiredBars(event)) {
    if (open.has(bar.index)) continue;
    next = collect(event, next, bar.index, bar.places[0].id, DEMO_FANS[k++ % DEMO_FANS.length], false);
  }
  return next;
}

export function finders(progress: Progress, bar: number): Find[] {
  return progress.finds.filter((f) => f.bar === bar);
}

/** The place a bar's scene shows: the first one found, else its best icon. */
export function scenePlace(bar: Bar, progress: Progress): Place | null {
  const found = finders(progress, bar.index)[0];
  return bar.places.find((p) => p.id === found?.place) ?? bar.places[0] ?? null;
}

export function barBeats(bar: Bar): number {
  return bar.notes.reduce((end, [, onset, duration]) => Math.max(end, onset + duration), 0);
}

export function barEvents(bar: Bar, offset = 0): NoteEvent[] {
  const beats = barBeats(bar) || 1;
  const skip = new Set(bar.skip ?? []);
  return bar.notes.flatMap(([midi, onset, duration], k) => skip.has(k) ? [] : [{
    midi, start: offset + onset, duration, x: (onset + duration / 2) / beats,
  }]);
}

/** A bar as the ending plays it: its phrase followed by its tail. */
export function playedBar(bar: Bar): Bar {
  return bar.tail?.length ? { ...bar, notes: [...bar.notes, ...bar.tail] } : bar;
}

/** Every bar in order (bridges and tails included), with each bar's start beat. */
export function songTimeline(event: ExpeditionEvent): { events: NoteEvent[]; starts: number[]; total: number } {
  const starts: number[] = [];
  const events: NoteEvent[] = [];
  let at = 0;
  for (const bar of event.bars.map(playedBar)) {
    starts.push(at);
    events.push(...barEvents(bar, at));
    at += barBeats(bar);
  }
  return { events, starts, total: at };
}

/** Which bar (index into event.bars) and how far into it (0..1) a beat falls. */
export function barAt(starts: number[], total: number, beat: number): { bar: number; within: number } {
  if (starts.length === 0) return { bar: 0, within: 0 };
  let bar = 0;
  while (bar + 1 < starts.length && beat >= starts[bar + 1]) bar++;
  const end = bar + 1 < starts.length ? starts[bar + 1] : total;
  const length = end - starts[bar];
  return { bar, within: length > 0 ? Math.min(1, Math.max(0, (beat - starts[bar]) / length)) : 0 };
}

/** "Take this bar for me" link: the event page with the bar to open. Nothing else is in it. */
export function askUrl(base: string, bar: number): string {
  const url = new URL(base);
  url.search = "";
  url.hash = "";
  url.searchParams.set("ask", String(bar + 1));
  return url.toString();
}

export function askedBar(search: string, event: ExpeditionEvent): number | null {
  const n = Number(new URLSearchParams(search).get("ask"));
  const bar = event.bars.find((b) => b.index === n - 1);
  return bar?.required ? bar.index : null;
}

const KEY = (id: string) => `musicscape.expedition.${id}`;

export function loadProgress(id: string): Progress {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY(id)) ?? "null");
    if (raw && Array.isArray(raw.finds)) return { finds: raw.finds, premiere: raw.premiere ?? null };
  } catch {
    // ignore broken storage
  }
  return EMPTY;
}

export function saveProgress(id: string, progress: Progress) {
  try {
    localStorage.setItem(KEY(id), JSON.stringify(progress));
  } catch {
    // storage full or blocked: progress stays for this visit only
  }
}

export function clearProgress(id: string) {
  try {
    localStorage.removeItem(KEY(id));
  } catch {
    // ignore
  }
}

/** Stable sprite cell for each finder's name across scenes and credits. */
export function finderCell(name: string): 0 | 1 {
  return nameHue(name) % 2 === 0 ? 0 : 1;
}

/** Stable colour per name for avatars. */
export function nameHue(name: string): number {
  let h = 0;
  for (const c of name) h = (h * 31 + c.codePointAt(0)!) % 360;
  return h;
}
