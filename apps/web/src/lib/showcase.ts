// Main-page showcase (docs/GAME_DESIGN.md §13), built by services/api/scripts/build_showcase.py.
// Static files, no API: landscapes that sing (index.json) and where each song is hidden (songs/<id>.json).
import type { Bar, BarStaff, ExpeditionEvent } from "./expedition";
import type { MeiOptions } from "./mei.ts";
import { translate, type Lang } from "./i18n.ts";
import { songAliases } from "./i18n/names.ts";
import { estimateKey, type Key } from "./melody.ts";
import type { Excerpt } from "./types.ts";

export interface ShowcaseScene {
  id: string;
  viewpoint: string;
  /** Song id (see `songs`). */
  song: string;
  /** One phrase, with the viewpoint as its only place. */
  bar: Bar;
}

export interface ShowcaseSong {
  id: string;
  ko: string;
  title: string;
  composer: string;
  finds: number;
  best: number | null;
}

export interface Showcase {
  version: 1;
  area: string;
  bpm: number;
  fov: number;
  scenes: ShowcaseScene[];
  songs: ShowcaseSong[];
}

/** One song's hiding places: an event file with one bar per find (bar.index = phrase number). */
export interface SongFinds extends ExpeditionEvent {
  ko: string;
  composer: string;
}

/**
 * Every phrase moves at the same pace: its middle note length becomes this many beats (an eighth).
 * The file's lengths are the score's, so at one tempo a phrase of sixteenths or thirty-seconds
 * raced past at a note every 0.1-0.2 s while a phrase of quarters crawled.
 */
export const STEADY_BEAT = 0.5;

type Note = [number, number, number];
const scaled = (notes: Note[], k: number): Note[] => notes.map(([p, o, d]) => [p, o * k, d * k]);

/**
 * The phrase stretched or squeezed so its median note lasts `STEADY_BEAT` (rhythm kept). Only the
 * playing clock changes: `pace` keeps the factor so the staff still writes the score's lengths.
 */
export function steadyBar<B extends Bar>(bar: B): B {
  const lengths = bar.notes.map(([, , d]) => d).filter((d) => d > 0).sort((a, b) => a - b);
  if (lengths.length === 0) return bar;
  const mid = lengths.length / 2;
  const median = lengths.length % 2 ? lengths[Math.floor(mid)] : (lengths[mid - 1] + lengths[mid]) / 2;
  const k = STEADY_BEAT / median;
  if (Math.abs(k - 1) < 1e-6) return bar;
  return {
    ...bar, notes: scaled(bar.notes, k), ...(bar.tail ? { tail: scaled(bar.tail, k) } : {}),
    pace: (bar.pace ?? 1) * k,
  };
}

/** A note's length as the score writes it (undoing `steadyBar`), to a millionth of a beat. */
const writtenLength = (bar: Bar, duration: number) => Math.round((duration / (bar.pace ?? 1)) * 1e6) / 1e6;

export function parseShowcase(value: unknown): Showcase | null {
  const s = value as Showcase;
  if (!s || s.version !== 1 || !Array.isArray(s.scenes) || !Array.isArray(s.songs)) return null;
  return { ...s, scenes: s.scenes.map((scene) => ({ ...scene, bar: steadyBar(scene.bar) })) };
}

export function parseSongFinds(value: unknown): SongFinds | null {
  const s = value as SongFinds;
  if (!s || s.version !== 1 || !Array.isArray(s.bars) || typeof s.ko !== "string") return null;
  return { ...s, bars: s.bars.map(steadyBar) };
}

const COMPASS = ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const;

/** The compass point a bearing faces, as a word for "looking ..." ("북동", "northeast", "东北"). */
export function compassName(bearing: number, lang: Lang = "ko"): string {
  return translate(lang, `dir.${COMPASS[Math.floor((((bearing % 360) + 360) % 360 + 22.5) / 45) % 8]}`);
}

/** Scenes grouped by viewpoint, in first-appearance order. */
export function viewpoints(scenes: ShowcaseScene[]): string[] {
  return [...new Set(scenes.map((s) => s.viewpoint))];
}

/** Turn around at the same viewpoint: the next scene there (wrapping), or the same scene. */
export function turnAround(scenes: ShowcaseScene[], at: number): number {
  const here = scenes[at]?.viewpoint;
  const same = scenes.map((s, i) => (s.viewpoint === here ? i : -1)).filter((i) => i >= 0);
  if (same.length < 2) return at;
  return same[(same.indexOf(at) + 1) % same.length];
}

/** Walk to the next viewpoint: its first scene (wrapping). */
export function nextViewpoint(scenes: ShowcaseScene[], at: number): number {
  const names = viewpoints(scenes);
  if (names.length === 0) return at;
  const next = names[(names.indexOf(scenes[at]?.viewpoint) + 1) % names.length];
  return scenes.findIndex((s) => s.viewpoint === next);
}

/** Songs whose Korean or original title or composer contains the query (spaces ignored). */
export const SHELF = 30;

/** The chips to show: with a thousand songs, at most `limit` of the matches; `total` counts all. */
export function songShelf(songs: ShowcaseSong[], query: string, limit = SHELF): { shown: ShowcaseSong[]; total: number } {
  const all = searchSongs(songs, query);
  return { shown: all.slice(0, limit), total: all.length };
}

export function searchSongs(songs: ShowcaseSong[], query: string): ShowcaseSong[] {
  const q = query.replace(/\s+/g, "").toLowerCase();
  if (!q) return songs;
  // Also by the composer's and the title's names in the other languages ("Mozart", "莫扎特").
  return songs.filter((s) => [s.ko, s.title, s.composer, ...songAliases(s)]
    .some((t) => t.replace(/\s+/g, "").toLowerCase().includes(q)));
}

/** A link that opens the main page on one song's places. Nothing else is in it. */
export function songUrl(base: string, id: string): string {
  const url = new URL(base);
  url.search = "";
  url.hash = "";
  url.searchParams.set("song", id);
  return url.toString();
}

export function songFromUrl(search: string, songs: ShowcaseSong[]): string | null {
  const id = new URLSearchParams(search).get("song");
  return songs.some((s) => s.id === id) ? id : null;
}

/**
 * A phrase as a score excerpt for the staff under its scene. Only the phrase's own notes are
 * written. With `bar.staff` they sit in the song's measures: the first bar starts at the first
 * note, short like a pickup, the last stops at the last note, and rests the played phrase closes up
 * are written out. Without it (older files) the meter is unknown: one open measure, every note shown.
 */
export function barExcerpt(bar: Bar): Excerpt {
  const staff = usableStaff(bar);
  if (staff) {
    const eps = 1e-3;
    const starts: number[] = [];
    let t = -staff.at;
    for (const length of staff.measures) { starts.push(t); t += length; }
    // Written times only: the score's onsets with its lengths (never the played, paced ones).
    const end = bar.notes.reduce((e, [, , duration], i) => Math.max(e, staff.onsets[i] + writtenLength(bar, duration)), 0);
    const last = starts.length - 1;
    return {
      measures: starts.map((start, i) => {
        const from = Math.max(start, 0);
        const to = i === last ? Math.min(start + staff.measures[i], end) : start + staff.measures[i];
        return { start: from, length: Math.max(0, to - from), pickup: false };
      }),
      notes: bar.notes.map(([pitch, , duration], i) => {
        const onset = staff.onsets[i];
        let measure = 0;
        while (measure < last && starts[measure + 1] <= onset + eps) measure++;
        return { pitch, onset, duration: writtenLength(bar, duration), measure, matched: true };
      }),
    };
  }
  const notes = bar.notes.map(([pitch, onset, duration]) => (
    { pitch, onset: writtenLength(bar, onset), duration: writtenLength(bar, duration), measure: 0, matched: true }));
  const end = notes.reduce((e, n) => Math.max(e, n.onset + n.duration), 0);
  return { measures: [{ start: 0, length: end, pickup: true }], notes };
}

/** The bar's place in the song's measures, if it has one that fits its notes. */
function usableStaff(bar: Bar): BarStaff | null {
  const s = bar.staff;
  return s && s.measures.length && s.onsets.length === bar.notes.length ? s : null;
}

/** How to write the bar's excerpt: its time signature, and how far into its first bar it starts. */
export function barMeiOptions(bar: Bar): MeiOptions {
  const staff = usableStaff(bar);
  return staff ? { time: staff.meter, lead: staff.at, firstNumber: staff.number ?? null } : { time: null };
}

/** Key to write the phrase in (C major when it cannot be guessed). */
export function barKey(bar: Bar): Key {
  return estimateKey(bar.notes.map(([midi]) => midi)) ?? { tonic: 0, mode: "major" };
}

/** Index of the note sounding at `playhead` (0..1 of the phrase, as the scene's playhead), or null. */
export function barNoteAt(bar: Bar, playhead: number | null): number | null {
  if (playhead === null) return null;
  const end = bar.notes.reduce((e, [, onset, duration]) => Math.max(e, onset + duration), 0) || 1;
  const i = bar.notes.findIndex(([, onset, duration]) => playhead >= onset / end && playhead < (onset + duration) / end);
  // A stray note sits out: nothing sounds while the playhead crosses it.
  return i < 0 || bar.skip?.includes(i) ? null : i;
}
