// Excerpt (notes with rhythm) → MEI for Verovio. Every written note gets an xml:id that maps back
// to its excerpt note (a note split by ties or bar lines writes several), so the staff can colour
// matched notes and the sounding note by id. Pure — testable in Node (imports use .ts).
import type { Key } from "./melody.ts";
import type { Excerpt } from "./types.ts";
import { chooseClef, prefersFlats, spell } from "./staff.ts";

/** Lengths are counted in 32nd notes: a quarter is 8. */
const UNITS_PER_QUARTER = 8;
/** Writable values in 32nds → MEI dur + dots. */
const VALUES: [number, string, number][] = [
  [32, "1", 0], [24, "2", 1], [16, "2", 0], [12, "4", 1], [8, "4", 0],
  [6, "8", 1], [4, "8", 0], [3, "16", 1], [2, "16", 0], [1, "32", 0],
];
const EPS = 1e-3;

// Key signature of each major key (by tonic pitch class) as fifths (+ sharps, − flats).
const MAJOR_FIFTHS: Record<number, number> = {
  0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 5: -1, 10: -2, 3: -3, 8: -4, 1: -5,
};
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B (letter index, C = 0)
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3]; // B E A D G C F
const PNAMES = "cdefgab";

type Accid = "s" | "f" | "n";
type Tonality = { tonic: number; mode: "major" | "minor" };

export interface MeiResult {
  mei: string;
  /** xml:id of every written note → index of its excerpt note. */
  noteIds: Map<string, number>;
}

/** Pentatonic choices notate like their parent major / minor key. */
const tonality = (key: Key): Tonality => ({
  tonic: key.tonic,
  mode: key.mode.startsWith("minor") ? "minor" : "major",
});

export function keyFifths(key: Tonality): number {
  const relativeMajor = key.mode === "minor" ? (key.tonic + 3) % 12 : key.tonic;
  if (relativeMajor === 6) return prefersFlats(key.tonic, key.mode) ? -6 : 6;
  return MAJOR_FIFTHS[relativeMajor] ?? 0;
}

function signatureMap(fifths: number): Map<number, Accid> {
  const order = fifths >= 0 ? SHARP_ORDER : FLAT_ORDER;
  return new Map(order.slice(0, Math.abs(fifths)).map((l) => [l, fifths >= 0 ? "s" : "f"]));
}

/** Most common full-bar length → meter, e.g. 3 → 3/4, 3.5 → 7/8. */
export function meter(excerpt: Excerpt): [number, number] | null {
  const counts = new Map<number, number>();
  for (const m of excerpt.measures) if (!m.pickup) counts.set(m.length, (counts.get(m.length) ?? 0) + 1);
  const common = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!common) return null;
  if (Math.abs(common - Math.round(common)) < EPS) return [Math.round(common), 4];
  if (Math.abs(common * 2 - Math.round(common * 2)) < EPS) return [Math.round(common * 2), 8];
  return null;
}

/** Split a length in 32nds into writable values, longest first. */
function split(units: number): number[] {
  const out: number[] = [];
  let left = units;
  for (const [u] of VALUES) {
    while (left >= u) {
      out.push(u);
      left -= u;
    }
  }
  return out;
}

const isTriplet = (quarters: number) => {
  const u = quarters * UNITS_PER_QUARTER;
  const t = quarters * 12;
  return Math.abs(u - Math.round(u)) > 0.05 && Math.abs(t - Math.round(t)) < 0.05;
};

interface Piece {
  kind: "note" | "rest";
  start: number; // quarters from the bar start
  quarters: number;
  note?: number; // excerpt note index
  tieIn?: boolean; // continues a note tied from the previous bar
  tieOut?: boolean; // continues into the next bar
}

/** Per bar: rests fill gaps (not in pickups), notes crossing a bar line are tied over. */
function layout(excerpt: Excerpt): Piece[][] {
  const bars: Piece[][] = excerpt.measures.map(() => []);
  const carry: (Piece | null)[] = excerpt.measures.map(() => null);
  excerpt.measures.forEach((measure, mi) => {
    const pieces = bars[mi];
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
        length -= cursor - rel; // overlaps the previous note: start where it ended
        rel = cursor;
      }
      if (length <= EPS) continue;
      if (rel > cursor + EPS) pieces.push({ kind: "rest", start: cursor, quarters: rel - cursor });
      const room = measure.pickup ? length : measure.length - rel;
      if (length > room + EPS && mi + 1 < excerpt.measures.length) {
        pieces.push({ kind: "note", start: rel, quarters: room, note: n.i, tieOut: true });
        carry[mi + 1] = { kind: "note", start: 0, quarters: length - room, note: n.i, tieIn: true };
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
  return bars;
}

/** One written element (after splitting into writable values). */
interface Token {
  xml: string;
  units: number; // written value in 32nds
  isNote: boolean;
  beat: number; // beat group index within the bar (beams never cross beats)
  tuplet: number | null; // tuplet group index within the bar
}

/** Group tokens into <tuplet> and <beam> elements (beams: ≥ 2 notes shorter than a quarter). */
function assemble(tokens: Token[]): string {
  let out = "";
  let i = 0;
  const beamRun = (run: Token[]) => {
    let s = "";
    let j = 0;
    while (j < run.length) {
      const t = run[j];
      if (t.isNote && t.units < 8) {
        let k = j;
        while (k < run.length && run[k].isNote && run[k].units < 8 && run[k].beat === t.beat) k++;
        s += k - j >= 2 ? `<beam>${run.slice(j, k).map((x) => x.xml).join("")}</beam>` : t.xml;
        j = k > j ? k : j + 1;
      } else {
        s += t.xml;
        j++;
      }
    }
    return s;
  };
  while (i < tokens.length) {
    const t = tokens[i];
    let j = i + 1;
    while (j < tokens.length && tokens[j].tuplet === t.tuplet) j++;
    const run = tokens.slice(i, j);
    out += t.tuplet === null
      ? beamRun(run)
      : `<tuplet num="3" numbase="2">${beamRun(run)}</tuplet>`;
    i = j;
  }
  return out;
}

export interface MeiOptions {
  /** Time signature to write (null: none); guessed from the full bars when absent. */
  time?: [number, number] | null;
  /** Quarters missing from the front of a short first bar (a phrase from mid-bar), so its
   * beams group by the song's beats. */
  lead?: number;
  /** The first bar's number in the song's score: Verovio prints it at the start of the staff
   * (not "1", as engravers leave it off). None: bars are numbered from 1, so nothing shows. */
  firstNumber?: string | null;
}

const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** Each bar's `n`: the score's numbers on from the first, or 1, 2, … (which Verovio leaves unprinted). */
function barNumbers(count: number, first: string | null | undefined): string[] {
  const start = first && /^\d+$/.test(first) ? Number(first) : null;
  return Array.from({ length: count }, (_, i) =>
    start !== null ? String(start + i) : i === 0 && first ? first : String(i + 1));
}

export function excerptToMei(excerpt: Excerpt, chosen: Key, options: MeiOptions = {}): MeiResult {
  const key = tonality(chosen);
  const flats = prefersFlats(key.tonic, key.mode);
  const fifths = keyFifths(key);
  const signature = signatureMap(fifths);
  const clef = chooseClef(excerpt.notes.map((n) => n.pitch));
  const time = options.time !== undefined ? options.time : meter(excerpt);
  const lead = options.lead ?? 0;
  const beatLength = time && time[1] === 8 && time[0] % 3 === 0 ? 1.5 : 1;
  const noteIds = new Map<string, number>();
  const pieceCount = new Map<number, number>();

  const laid = layout(excerpt);
  const numbers = barNumbers(laid.length, options.firstNumber);
  const bars = laid.map((pieces, bi) => {
    const accidentals = new Map<number, Accid>(); // by diatonic step, this bar only
    const tokens: Token[] = [];
    let tupletGroup = 0;
    let tupletLeft = 0;
    pieces.forEach((piece, k) => {
      let quarters = piece.quarters;
      let tuplet: number | null = null;
      if (isTriplet(quarters)) {
        if (tupletLeft === 0) {
          tupletGroup++;
          let run = 0;
          while (k + run < pieces.length && isTriplet(pieces[k + run].quarters)) run++;
          tupletLeft = Math.min(3, run);
        }
        tupletLeft--;
        tuplet = tupletGroup;
        quarters *= 1.5; // three in the time of two: write the undivided value
      }
      const beat = Math.floor((piece.start + (bi === 0 ? lead : 0)) / beatLength + EPS);
      const parts = split(Math.max(1, Math.round(quarters * UNITS_PER_QUARTER)));
      if (piece.kind === "rest") {
        for (const u of parts) {
          const [, dur, dots] = VALUES.find(([v]) => v === u)!;
          tokens.push({ xml: `<rest dur="${dur}"${dots ? ` dots="${dots}"` : ""}/>`, units: u, isNote: false, beat, tuplet });
        }
        return;
      }
      const index = piece.note!;
      const { step, accidental } = spell(excerpt.notes[index].pitch, flats);
      const want: Accid = accidental === "sharp" ? "s" : accidental === "flat" ? "f" : "n";
      const letter = ((step % 7) + 7) % 7;
      const current = accidentals.get(step) ?? signature.get(letter) ?? "n";
      // A note tied over the bar line keeps its accidental without repeating it.
      const shown = !piece.tieIn && current !== want ? want : null;
      accidentals.set(step, want);
      parts.forEach((u, j) => {
        const n = pieceCount.get(index) ?? 0;
        pieceCount.set(index, n + 1);
        const id = `n${index}p${n}`;
        noteIds.set(id, index);
        const first = j === 0;
        const last = j === parts.length - 1;
        const tiedIn = !first || piece.tieIn;
        const tiedOut = !last || piece.tieOut;
        const tie = tiedIn && tiedOut ? "m" : tiedIn ? "t" : tiedOut ? "i" : "";
        const [, dur, dots] = VALUES.find(([v]) => v === u)!;
        const attrs = [
          `xml:id="${id}"`,
          `pname="${PNAMES[letter]}"`,
          `oct="${Math.floor(step / 7)}"`,
          first && shown ? `accid="${shown}"` : "",
          `accid.ges="${want}"`,
          `dur="${dur}"`,
          dots ? `dots="${dots}"` : "",
          tie ? `tie="${tie}"` : "",
        ].filter(Boolean);
        tokens.push({ xml: `<note ${attrs.join(" ")}/>`, units: u, isNote: true, beat, tuplet });
      });
    });
    return `<measure n="${escapeAttr(numbers[bi])}"><staff n="1"><layer n="1">${assemble(tokens)}</layer></staff></measure>`;
  });

  const meterAttrs = time ? ` meter.count="${time[0]}" meter.unit="${time[1]}"` : "";
  const keySig = fifths === 0 ? "0" : `${Math.abs(fifths)}${fifths > 0 ? "s" : "f"}`;
  const clefAttrs = clef === "bass" ? `clef.shape="F" clef.line="4"` : `clef.shape="G" clef.line="2"`;
  const mei =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<mei xmlns="http://www.music-encoding.org/ns/mei" meiversion="5.1">` +
    `<meiHead><fileDesc><titleStmt><title/></titleStmt><pubStmt/></fileDesc></meiHead>` +
    `<music><body><mdiv><score>` +
    // MEI 5 takes the key signature as a <keySig> element (the key.sig attribute is ignored).
    `<scoreDef${meterAttrs}><staffGrp><staffDef n="1" lines="5" ${clefAttrs}>` +
    `<keySig sig="${keySig}"/></staffDef></staffGrp></scoreDef>` +
    `<section>${bars.join("")}</section></score></mdiv></body></music></mei>`;
  return { mei, noteIds };
}
