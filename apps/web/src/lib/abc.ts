// Excerpt (notes with rhythm) → ABC notation for abcjs, plus a map from each written note head to
// the excerpt note it belongs to (notes split by ties or bar lines write several heads).
// Pure — testable in Node. Imports use .ts so Node's type stripping can resolve them.
import type { Key } from "./melody.ts";
import type { Excerpt } from "./types.ts";
import { chooseClef, prefersFlats, spell, type Accidental } from "./staff.ts";

/** ABC unit length is a 32nd note: a quarter is 8 units. */
const UNITS_PER_QUARTER = 8;
/** Note values writable as one head, in 32nds: whole, dotted half, half, …, 32nd. */
const ATOMS = [32, 24, 16, 12, 8, 6, 4, 3, 2, 1];
const EPS = 1e-3;

const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
// Key signature of each major key (by tonic pitch class), as [count, sharps?].
const MAJOR_SIGNATURES: Record<number, [number, boolean]> = {
  0: [0, true], 7: [1, true], 2: [2, true], 9: [3, true], 4: [4, true], 11: [5, true],
  5: [1, false], 10: [2, false], 3: [3, false], 8: [4, false], 1: [5, false],
};
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B (letter indices, C = 0)
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3]; // B E A D G C F

export interface AbcResult {
  abc: string;
  /** written[i] = excerpt note index of the i-th note head abcjs draws (rests excluded). */
  written: number[];
}

type Written = "sharp" | "flat" | "natural";
type Tonality = { tonic: number; mode: "major" | "minor" };

/** Pentatonic choices notate like their parent major / minor key. */
const tonality = (key: Key): Tonality => ({
  tonic: key.tonic,
  mode: key.mode.startsWith("minor") ? "minor" : "major",
});

function keySignature(key: Tonality): Map<number, Written> {
  const relativeMajor = key.mode === "minor" ? (key.tonic + 3) % 12 : key.tonic;
  const flats = prefersFlats(key.tonic, key.mode);
  const [count, sharps] =
    relativeMajor === 6 ? [6, !flats] : (MAJOR_SIGNATURES[relativeMajor] ?? [0, true]);
  const order = sharps ? SHARP_ORDER : FLAT_ORDER;
  return new Map(order.slice(0, count).map((letter) => [letter, sharps ? "sharp" : "flat"]));
}

function keyName(key: Tonality): string {
  const names = prefersFlats(key.tonic, key.mode) ? FLAT_NAMES : SHARP_NAMES;
  return names[key.tonic] + (key.mode === "minor" ? "m" : "");
}

function timeSignature(excerpt: Excerpt): string {
  const lengths = excerpt.measures.filter((m) => !m.pickup).map((m) => m.length);
  const counts = new Map<number, number>();
  lengths.forEach((l) => counts.set(l, (counts.get(l) ?? 0) + 1));
  const common = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!common) return "none";
  if (Math.abs(common - Math.round(common)) < EPS) return `${Math.round(common)}/4`;
  if (Math.abs(common * 2 - Math.round(common * 2)) < EPS) return `${Math.round(common * 2)}/8`;
  return "none";
}

function noteName(step: number): string {
  const letter = "CDEFGAB"[((step % 7) + 7) % 7];
  const octave = Math.floor(step / 7);
  return octave >= 5
    ? letter.toLowerCase() + "'".repeat(octave - 5)
    : letter + ",".repeat(Math.max(0, 4 - octave));
}

/** Split a length in 32nds into writable values, longest first. */
function atoms(units: number): number[] {
  const out: number[] = [];
  let left = units;
  for (const a of ATOMS) {
    while (left >= a) {
      out.push(a);
      left -= a;
    }
  }
  return out;
}

const isTripletLength = (quarters: number) => {
  const u = quarters * UNITS_PER_QUARTER;
  const t = quarters * 12;
  return Math.abs(u - Math.round(u)) > 0.05 && Math.abs(t - Math.round(t)) < 0.05;
};

interface Piece {
  kind: "note" | "rest";
  start: number; // quarters from the measure start
  quarters: number;
  note?: number; // excerpt note index
  tieOut?: boolean;
}

export function excerptToAbc(excerpt: Excerpt, chosen: Key): AbcResult {
  const key = tonality(chosen);
  const flats = prefersFlats(key.tonic, key.mode);
  const signature = keySignature(key);
  const clef = chooseClef(excerpt.notes.map((n) => n.pitch));
  const meter = timeSignature(excerpt);
  const beat = /^\d+\/8$/.test(meter) && Number(meter.split("/")[0]) % 3 === 0 ? 1.5 : 1;

  // 1. Lay pieces out per measure: rests fill gaps, notes crossing a bar line are tied over.
  const perMeasure: Piece[][] = excerpt.measures.map(() => []);
  const carry: (Piece | null)[] = excerpt.measures.map(() => null);
  excerpt.measures.forEach((measure, mi) => {
    const pieces = perMeasure[mi];
    let cursor = 0;
    const carried = carry[mi];
    if (carried) {
      pieces.push(carried);
      cursor = carried.quarters;
    }
    const notes = excerpt.notes
      .map((n, i) => ({ ...n, i }))
      .filter((n) => n.measure === mi)
      .sort((a, b) => a.onset - b.onset);
    if (measure.pickup && notes.length && !carried) cursor = notes[0].onset - measure.start;
    for (const n of notes) {
      let rel = n.onset - measure.start;
      let length = n.duration;
      if (rel < cursor - EPS) {
        length -= cursor - rel; // overlap with the previous note: start where it ended
        rel = cursor;
      }
      if (length <= EPS) continue;
      if (rel > cursor + EPS) pieces.push({ kind: "rest", start: cursor, quarters: rel - cursor });
      const room = measure.pickup ? length : measure.length - rel;
      if (length > room + EPS && mi + 1 < excerpt.measures.length) {
        pieces.push({ kind: "note", start: rel, quarters: room, note: n.i, tieOut: true });
        carry[mi + 1] = { kind: "note", start: 0, quarters: length - room, note: n.i };
        cursor = rel + room;
      } else {
        pieces.push({ kind: "note", start: rel, quarters: length, note: n.i });
        cursor = rel + length;
      }
    }
    if (!measure.pickup && measure.length - cursor > EPS) {
      pieces.push({ kind: "rest", start: cursor, quarters: measure.length - cursor });
    }
  });

  // 2. Write ABC, tracking accidentals per bar and grouping beams by beat.
  const written: number[] = [];
  const bars = perMeasure.map((pieces) => {
    const accidentals = new Map<number, Written>(); // by diatonic step, this bar only
    let out = "";
    let tupletLeft = 0;
    pieces.forEach((piece, k) => {
      const onBeat = Math.abs(piece.start / beat - Math.round(piece.start / beat)) < EPS;
      if (onBeat && out && tupletLeft === 0) out += " ";
      let quarters = piece.quarters;
      if (isTripletLength(quarters)) {
        if (tupletLeft === 0) {
          let run = 0;
          while (k + run < pieces.length && isTripletLength(pieces[k + run].quarters)) run++;
          tupletLeft = Math.min(3, run);
          out += tupletLeft === 3 ? "(3" : `(3:2:${tupletLeft}`;
        }
        tupletLeft--;
        quarters *= 1.5; // three in the time of two: write the undivided value
      }
      const units = Math.max(1, Math.round(quarters * UNITS_PER_QUARTER));
      const parts = atoms(units);
      if (piece.kind === "rest") {
        out += parts.map((u) => `z${u === 1 ? "" : u}`).join("");
        return;
      }
      const note = excerpt.notes[piece.note!];
      const { step, accidental } = spell(note.pitch, flats);
      const want: Written = (accidental as Accidental) ?? "natural";
      const current = accidentals.get(step) ?? signature.get(((step % 7) + 7) % 7) ?? "natural";
      let prefix = "";
      if (current !== want) {
        prefix = want === "sharp" ? "^" : want === "flat" ? "_" : "=";
        accidentals.set(step, want);
      }
      const name = noteName(step);
      parts.forEach((u, j) => {
        out += (j === 0 ? prefix : "") + name + (u === 1 ? "" : String(u));
        written.push(piece.note!);
        if (j < parts.length - 1 || piece.tieOut) out += "-";
      });
    });
    return out;
  });

  const header = [
    "X:1",
    `M:${meter}`,
    "L:1/32",
    `K:${keyName(key)}${clef === "bass" ? " clef=bass" : ""}`,
  ];
  return { abc: `${header.join("\n")}\n${bars.join(" | ")} |]`, written };
}
