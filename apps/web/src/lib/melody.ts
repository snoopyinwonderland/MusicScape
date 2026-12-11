// Turning contours into playable notes. A skyline has no key of its own, so the user picks a
// tonic and mode; matched melodies are played in their original key. Pure — testable in Node.
import { translate, type Lang } from "./i18n.ts";
import type { Excerpt } from "./types.ts";

export type Mode = "major" | "minor" | "major-penta" | "minor-penta";

export interface Key {
  /** Pitch class of the tonic, 0 = C … 11 = B. */
  tonic: number;
  mode: Mode;
}

export interface NoteEvent {
  midi: number;
  /** Start and length in beats. */
  start: number;
  duration: number;
  /** Horizontal position (0..1) of the note's start, for the playhead. */
  x: number;
}

export const SCALES: Record<Mode, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  "major-penta": [0, 2, 4, 7, 9],
  "minor-penta": [0, 3, 5, 7, 10],
};

export const MODE_LABELS: Record<Mode, string> = {
  major: "장조",
  minor: "단조",
  "major-penta": "장조 5음 음계",
  "minor-penta": "단조 5음 음계",
};

export const TONIC_NAMES = ["C", "C♯/D♭", "D", "E♭", "E", "F", "F♯/G♭", "G", "A♭", "A", "B♭", "B"];

export function modeLabel(mode: Mode, lang: Lang = "ko"): string {
  return translate(lang, `mode.${mode}`);
}

export function keyLabel(key: Key, lang: Lang = "ko"): string {
  return translate(lang, "key.label", { tonic: TONIC_NAMES[key.tonic], mode: modeLabel(key.mode, lang) });
}

/** Fill nulls by linear interpolation (edges take the nearest value). */
export function fillGaps(samples: (number | null)[]): number[] | null {
  const known = samples.flatMap((v, i) => (v === null ? [] : [[i, v] as const]));
  if (known.length === 0) return null;
  return samples.map((v, i) => {
    if (v !== null) return v;
    const after = known.findIndex(([j]) => j > i);
    if (after === -1) return known[known.length - 1][1];
    if (after === 0) return known[0][1];
    const [i0, v0] = known[after - 1];
    const [i1, v1] = known[after];
    return v0 + ((v1 - v0) * (i - i0)) / (i1 - i0);
  });
}

function resample(values: number[], n: number): number[] {
  if (values.length === 1) return Array(n).fill(values[0]);
  return Array.from({ length: n }, (_, k) => {
    const pos = (k * (values.length - 1)) / Math.max(1, n - 1);
    const i = Math.floor(pos);
    const t = pos - i;
    return i + 1 < values.length ? values[i] * (1 - t) + values[i + 1] * t : values[i];
  });
}

export interface ContourMelodyOptions {
  /** Notes before merging repeats. */
  notes?: number;
  /** Pitch range in octaves the contour's height range is spread over. */
  octaves?: number;
  /** Beats per note slot. */
  beat?: number;
}

/**
 * Skyline (heights left→right) → melody in `key`.
 * Height range is mapped onto scale degrees from the tonic upward, so the lowest point is the
 * tonic and the highest is `octaves` above. Adjacent equal notes merge into one longer note,
 * so plateaus are held.
 */
export function contourToMelody(
  samples: (number | null)[],
  key: Key,
  { notes = 24, octaves = 1.5, beat = 0.5 }: ContourMelodyOptions = {},
): NoteEvent[] {
  const filled = fillGaps(samples);
  if (!filled) return [];
  const values = resample(filled, notes);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const scale = SCALES[key.mode];
  const degrees = Math.round(scale.length * octaves);
  // Tonic between C4 and B4 (MIDI 60–71) keeps every key in a comfortable register.
  const base = 60 + key.tonic;

  const events: NoteEvent[] = [];
  values.forEach((v, i) => {
    const degree = hi > lo ? Math.round(((v - lo) / (hi - lo)) * degrees) : 0;
    const midi =
      base + 12 * Math.floor(degree / scale.length) + scale[degree % scale.length];
    const last = events.at(-1);
    if (last && last.midi === midi) last.duration += beat;
    else events.push({ midi, start: i * beat, duration: beat, x: i / notes });
  });
  return events;
}

/** The matched notes of an excerpt with their real rhythm (quarter = beat), from 0. */
export function excerptEvents(excerpt: Excerpt): NoteEvent[] {
  const matched = excerpt.notes.filter((n) => n.matched);
  if (matched.length === 0) return [];
  const t0 = matched[0].onset;
  const end = Math.max(...matched.map((n) => n.onset + n.duration)) - t0;
  return matched.map((n) => ({
    midi: n.pitch,
    start: n.onset - t0,
    duration: n.duration,
    x: end ? (n.onset - t0) / end : 0,
  }));
}

/**
 * Excerpt note sounding at playback `position` (0..1 of the matched span), or null.
 * Mirrors excerptEvents' timing.
 */
export function activeExcerptNote(excerpt: Excerpt, position: number | null): number | null {
  if (position === null) return null;
  const matched = excerpt.notes.map((n, i) => ({ ...n, i })).filter((n) => n.matched);
  if (matched.length === 0) return null;
  const t0 = matched[0].onset;
  const end = Math.max(...matched.map((n) => n.onset + n.duration));
  const t = t0 + position * (end - t0);
  let current: number | null = null;
  for (const n of matched) if (n.onset <= t + 1e-6) current = n.i;
  return current;
}

/** Equal lengths, for a match without rhythm data. */
export function pitchesToEvents(pitches: number[], beat = 0.5): NoteEvent[] {
  return pitches.map((midi, i) => ({ midi, start: i * beat, duration: beat, x: i / pitches.length }));
}

/**
 * Draw a melody on the photo: pitches spread across the full width, scaled so their mean and
 * spread match the skyline's (z-score mapping), clamped to the frame.
 */
export function fitToContour(pitches: number[], samples: (number | null)[]): (number | null)[] {
  const heights = samples.filter((v): v is number => v !== null);
  if (pitches.length === 0 || heights.length === 0) return [];
  const stats = (xs: number[]) => {
    const mean = xs.reduce((s, v) => s + v, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((s, v) => s + (v - mean) ** 2, 0) / xs.length);
    return { mean, sd };
  };
  const p = stats(pitches);
  const h = stats(heights);
  return pitches.map((v) => {
    const z = p.sd ? (v - p.mean) / p.sd : 0;
    return Math.max(0, Math.min(1, h.mean + z * h.sd));
  });
}

export function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

// Krumhansl–Kessler key profiles.
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlation(a: number[], b: number[]): number {
  const ma = a.reduce((s, v) => s + v, 0) / a.length;
  const mb = b.reduce((s, v) => s + v, 0) / b.length;
  let num = 0;
  let da = 0;
  let db = 0;
  a.forEach((v, i) => {
    num += (v - ma) * (b[i] - mb);
    da += (v - ma) ** 2;
    db += (b[i] - mb) ** 2;
  });
  return da && db ? num / Math.sqrt(da * db) : 0;
}

/** Best-guess major/minor key of a short melody (Krumhansl–Schmuckler). Rough for < 16 notes. */
export function estimateKey(pitches: number[]): Key | null {
  if (pitches.length === 0) return null;
  const histogram = Array(12).fill(0);
  pitches.forEach((p) => (histogram[((p % 12) + 12) % 12] += 1));
  let best: Key | null = null;
  let bestScore = -Infinity;
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const [mode, profile] of [["major", MAJOR_PROFILE], ["minor", MINOR_PROFILE]] as const) {
      const rotated = histogram.map((_, pc) => histogram[(pc + tonic) % 12]);
      const score = correlation(rotated, profile);
      if (score > bestScore) {
        bestScore = score;
        best = { tonic, mode };
      }
    }
  }
  return best;
}
