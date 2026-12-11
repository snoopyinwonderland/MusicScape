import { translate, type Lang } from "./i18n.ts";

export const HFOV = 60;
export const normalizeHeading = (deg: number) => ((deg % 360) + 360) % 360;

const COMPASS = ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const;

/** Short compass point for a heading ("북동", "NE", "东北"). */
export function compassLabel(deg: number, lang: Lang = "ko") {
  return translate(lang, `compass.${COMPASS[Math.round(normalizeHeading(deg) / 45) % 8]}`);
}

/** Match the server's pinhole projection and interpolate across true north. */
export function windowFromPanorama(angles: (number | null)[], heading: number, bins = 128, hfov = HFOV) {
  const window = Array.from({ length: bins }, (_, i) => {
    const x = 2 * (i + 0.5) / bins - 1;
    const offset = Math.atan(x * Math.tan(hfov * Math.PI / 360)) * 180 / Math.PI;
    const index = normalizeHeading(heading + offset) * angles.length / 360;
    const k = Math.floor(index), t = index - k;
    const a = angles[k], b = angles[(k + 1) % angles.length];
    return a == null || (t > 0 && b == null) ? null : a + ((b ?? a) - a) * t;
  });
  const valid = window.filter((v): v is number => v !== null);
  const min = Math.min(...valid), max = Math.max(...valid);
  return window.map(v => v === null ? null : max === min ? 0.5 : (v - min) / (max - min));
}

/** Stretch the valid values to 0..1 so two skylines on different scales can be compared by shape. */
export function stretch(samples: (number | null)[]) {
  const valid = samples.filter((v): v is number => v !== null);
  if (valid.length === 0) return samples.map(() => null);
  const min = Math.min(...valid), max = Math.max(...valid);
  return samples.map(v => v === null ? null : max === min ? 0.5 : (v - min) / (max - min));
}

/** Open line (no fill) in the ridge figure's coordinates, broken where samples are missing. */
export function ridgeLine(samples: (number | null)[]) {
  const step = 640 / samples.length;
  const runs: string[] = [];
  let run: string[] = [];
  samples.forEach((h, i) => {
    if (h === null) { if (run.length) runs.push(run.join(" ")); run = []; return; }
    run.push(`${run.length ? "L" : "M"}${((i + 0.5) * step).toFixed(2)},${(106 - 84 * h).toFixed(2)}`);
  });
  if (run.length) runs.push(run.join(" "));
  return runs.join(" ");
}

/** Whether the dial points where the photo was taken (within half a degree). */
export function facesPhoto(heading: number, photoHeading: number) {
  const d = Math.abs(normalizeHeading(heading) - normalizeHeading(photoHeading));
  return Math.min(d, 360 - d) <= 0.5;
}

export function ridgePath(samples: (number | null)[]) {
  const paths: string[] = [];
  let start = 0;
  for (let i = 0; i <= samples.length; i++) {
    if (i < samples.length && samples[i] !== null) continue;
    if (start < i) {
      const step = 640 / samples.length;
      const points = samples.slice(start, i).map((h, n) =>
        `L${((start + n + 0.5) * step).toFixed(2)},${(106 - 84 * h!).toFixed(2)}`);
      paths.push(`M${start * step},120 ${points.join(" ")} L${i * step},120 Z`);
    }
    start = i + 1;
  }
  return paths.join(" ");
}
