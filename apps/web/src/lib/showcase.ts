// Main-page showcase (docs/GAME_DESIGN.md §13), built by services/api/scripts/build_showcase.py.
// Static files, no API: landscapes that sing (index.json) and where each song is hidden (songs/<id>.json).
import type { Bar, ExpeditionEvent } from "./expedition";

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

export function parseShowcase(value: unknown): Showcase | null {
  const s = value as Showcase;
  if (!s || s.version !== 1 || !Array.isArray(s.scenes) || !Array.isArray(s.songs)) return null;
  return s;
}

export function parseSongFinds(value: unknown): SongFinds | null {
  const s = value as SongFinds;
  if (!s || s.version !== 1 || !Array.isArray(s.bars) || typeof s.ko !== "string") return null;
  return s;
}

const COMPASS = ["북", "북동", "동", "남동", "남", "남서", "서", "북서"];

export function compassName(bearing: number): string {
  return COMPASS[Math.floor((((bearing % 360) + 360) % 360 + 22.5) / 45) % 8];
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
export function searchSongs(songs: ShowcaseSong[], query: string): ShowcaseSong[] {
  const q = query.replace(/\s+/g, "").toLowerCase();
  if (!q) return songs;
  return songs.filter((s) => [s.ko, s.title, s.composer].some((t) => t.replace(/\s+/g, "").toLowerCase().includes(q)));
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

/** "환희의 송가의 2번째 소절" style ordinal for a phrase number (0-based). */
export function phraseName(index: number): string {
  return index === 0 ? "첫 소절" : `${index + 1}번째 소절`;
}
