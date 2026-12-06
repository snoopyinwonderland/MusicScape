// Bundled instrument samples: public/samples/<instrument>/<midi>.mp3, one every three semitones.
// FluidR3_GM (Frank Wen), CC BY 3.0 — see public/samples/README.md.

export type Instrument = "piano" | "music_box" | "cello";

export interface InstrumentBank {
  label: string;
  /** Lowest / highest sample on disk (MIDI). */
  low: number;
  high: number;
  /** Comfortable playing range; melodies are moved by octaves to sit inside it. */
  comfortLow: number;
  comfortHigh: number;
  /** Seconds a note keeps sounding after its written end (music box rings, cello stops). */
  release: number;
  /** Let the sample ring to its natural end instead of cutting at note-off. */
  ring: boolean;
  gain: number;
}

export const SAMPLE_STEP = 3;

export const INSTRUMENTS: Record<Instrument, InstrumentBank> = {
  piano: { label: "피아노", low: 21, high: 108, comfortLow: 55, comfortHigh: 88, release: 0.18, ring: false, gain: 0.8 },
  music_box: { label: "뮤직박스", low: 60, high: 105, comfortLow: 72, comfortHigh: 100, release: 1.2, ring: true, gain: 0.7 },
  cello: { label: "첼로", low: 36, high: 81, comfortLow: 43, comfortHigh: 74, release: 0.12, ring: false, gain: 0.9 },
};

/** The bank's sample closest to `midi` (at most one semitone away inside its range). */
export function nearestSample(midi: number, instrument: Instrument = "piano"): number {
  const { low, high } = INSTRUMENTS[instrument];
  const step = Math.round((midi - low) / SAMPLE_STEP);
  return Math.max(low, Math.min(high, low + step * SAMPLE_STEP));
}

export const sampleUrl = (instrument: Instrument, sample: number) =>
  `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/samples/${instrument}/${sample}.mp3`;

/**
 * Shift a melody by whole octaves so it sits in the instrument's comfortable range
 * (pitch classes, and so the key, are unchanged). Picks the shift that keeps the most notes
 * inside, preferring the one closest to the original.
 */
export function octaveShiftFor(pitches: number[], instrument: Instrument): number {
  if (pitches.length === 0) return 0;
  const { comfortLow, comfortHigh } = INSTRUMENTS[instrument];
  let best = 0;
  let bestInside = -1;
  for (const shift of [0, -12, 12, -24, 24, -36, 36]) {
    const inside = pitches.filter((p) => p + shift >= comfortLow && p + shift <= comfortHigh).length;
    if (inside > bestInside) {
      bestInside = inside;
      best = shift;
    }
  }
  return best;
}
