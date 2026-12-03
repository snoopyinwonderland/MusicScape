// Bundled piano samples: public/samples/piano/<midi>.mp3, every three semitones from A0 to C8.
export const SAMPLE_LOW = 21;
export const SAMPLE_HIGH = 108;
export const SAMPLE_STEP = 3;

/** The bundled sample closest to `midi` (at most one semitone away inside A0–C8). */
export function nearestSample(midi: number): number {
  const step = Math.round((midi - SAMPLE_LOW) / SAMPLE_STEP);
  return Math.max(SAMPLE_LOW, Math.min(SAMPLE_HIGH, SAMPLE_LOW + step * SAMPLE_STEP));
}

export const sampleUrl = (sample: number) => `/samples/piano/${sample}.mp3`;
