// Minimal staff layout for a pitch list (no rhythm): spelling, clef choice, vertical positions,
// ledger lines. Pure — testable in Node.

export type Clef = "treble" | "bass";
export type Accidental = "sharp" | "flat" | null;

export interface StaffNote {
  midi: number;
  /** Diatonic step: octave * 7 + letter (C=0 … B=6). Middle C (C4) = 28. */
  step: number;
  accidental: Accidental;
  /** Steps above the bottom staff line (0 = bottom line, 8 = top line, odd = space). */
  position: number;
  /** Positions of the ledger lines this note needs (even numbers outside 0..8). */
  ledgers: number[];
}

// Letter index per pitch class, spelled with sharps or with flats.
const SHARP_LETTERS = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
const FLAT_LETTERS = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6];
const NATURAL = new Set([0, 2, 4, 5, 7, 9, 11]);
/** Bottom line: E4 (step 30) for treble, G2 (step 18) for bass. */
const BOTTOM_STEP: Record<Clef, number> = { treble: 30, bass: 18 };

/** Keys written with flats: F, B♭, E♭, A♭, D♭, G♭ major and their relative minors. */
export function prefersFlats(tonic: number, mode: "major" | "minor"): boolean {
  const relativeMajor = mode === "minor" ? (tonic + 3) % 12 : tonic;
  return [5, 10, 3, 8, 1, 6].includes(relativeMajor);
}

export function spell(midi: number, flats: boolean): { step: number; accidental: Accidental } {
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  const letter = (flats ? FLAT_LETTERS : SHARP_LETTERS)[pc];
  const accidental: Accidental = NATURAL.has(pc) ? null : flats ? "flat" : "sharp";
  return { step: octave * 7 + letter, accidental };
}

export function chooseClef(pitches: number[]): Clef {
  if (pitches.length === 0) return "treble";
  const sorted = [...pitches].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] >= 57 ? "treble" : "bass";
}

export function layoutStaff(pitches: number[], clef: Clef, flats: boolean): StaffNote[] {
  return pitches.map((midi) => {
    const { step, accidental } = spell(midi, flats);
    const position = step - BOTTOM_STEP[clef];
    const ledgers: number[] = [];
    for (let p = -2; p >= position; p -= 2) ledgers.push(p);
    for (let p = 10; p <= position; p += 2) ledgers.push(p);
    return { midi, step, accidental, position, ledgers };
  });
}
