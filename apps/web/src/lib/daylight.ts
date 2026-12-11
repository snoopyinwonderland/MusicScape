// The sun where the walk is, right now, and how the street scene is lit by it (GAME_DESIGN §14.9):
// a paper sky that warms at sunset and deepens at night, the sun itself when it is in view, the
// side of the buildings it falls on, and more windows lit after dark.

export interface Sun {
  /** Degrees above the horizon (negative below). */
  altitude: number;
  /** Degrees clockwise from north. */
  azimuth: number;
}

const RAD = Math.PI / 180;

/** Where the sun stands from (lat, lon) at `date`, to well under a degree (low-precision almanac). */
export function sunPosition(date: Date, lat: number, lon: number): Sun {
  const d = date.getTime() / 86_400_000 - 10_957.5; // days since 2000-01-01 12:00 UTC
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const l = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
  const dec = Math.asin(Math.sin(e) * Math.sin(l));
  const sidereal = (280.46061837 + 360.98564736629 * d + lon) * RAD;
  const h = sidereal - ra;
  const phi = lat * RAD;
  const altitude = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(h));
  const azimuth = Math.atan2(-Math.sin(h) * Math.cos(dec),
    Math.sin(dec) * Math.cos(phi) - Math.cos(dec) * Math.sin(phi) * Math.cos(h));
  return { altitude: altitude / RAD, azimuth: (((azimuth / RAD) % 360) + 360) % 360 };
}

type Rgb = [number, number, number];

/** Sky colors (top, bottom) by the sun's altitude; between two keys they blend. */
const SKIES: { altitude: number; top: Rgb; bottom: Rgb; warm: number; lit: number }[] = [
  { altitude: -10, top: [62, 68, 88], bottom: [111, 115, 134], warm: 0, lit: 3 }, // night
  { altitude: -3, top: [169, 173, 192], bottom: [230, 195, 168], warm: 0.05, lit: 2 }, // dusk
  { altitude: 4, top: [242, 230, 207], bottom: [243, 214, 176], warm: 0.12, lit: 1 }, // low sun
  { altitude: 15, top: [244, 240, 230], bottom: [239, 233, 220], warm: 0, lit: 1 }, // day (the old paper)
];

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const rgb = (c: number[]) => `rgb(${c.map((v) => Math.round(v)).join(",")})`;

export interface Lighting {
  /** Sky gradient, top and bottom, as CSS colors. */
  sky: [string, string];
  /** The bottom sky color as numbers, for the mist at the mountains' feet. */
  mist: Rgb;
  /** 0 by day … 1 at night: how dark the paper is (lines and windows adapt). */
  night: number;
  /** Windows lit per five (1 by day, 3 at night). */
  lit: number;
  /** Warm sunset tint over the buildings, 0..~0.12. */
  warm: number;
  /** Sun across the view (0 = left edge, 1 = right edge), or null when it is not in front or is down. */
  sunAt: number | null;
  /** The sun's altitude (deg), to place it against the skyline's own angles. */
  altitude: number;
  /** Sun behind the walker lights the faces (0..1); sun ahead leaves a bright rim on the roofs (0..1). */
  front: number;
  rim: number;
  /** Which wall edge the sun falls on: -1 left, 1 right, scaled by how much (0 = head-on or none). */
  side: number;
}

/** How the scene facing `heading` (with a `fov`° view) is lit by `sun`. */
export function lighting(sun: Sun, heading: number, fov: number): Lighting {
  const alt = sun.altitude;
  let k = SKIES.findIndex((s) => s.altitude > alt);
  if (k === -1) k = SKIES.length;
  const lo = SKIES[Math.max(0, k - 1)];
  const hi = SKIES[Math.min(SKIES.length - 1, k)];
  const t = hi === lo ? 0 : (alt - lo.altitude) / (hi.altitude - lo.altitude);
  const top = lo.top.map((v, i) => mix(v, hi.top[i], t)) as Rgb;
  const bottom = lo.bottom.map((v, i) => mix(v, hi.bottom[i], t)) as Rgb;
  const rel = ((((sun.azimuth - heading) % 360) + 540) % 360) - 180; // −180..180, + = to the right
  const half = fov / 2;
  const daylight = Math.min(1, Math.max(0, alt / 20));
  const low = Math.min(1, Math.max(0, (alt + 2) / 6)) * Math.min(1, Math.max(0, (25 - alt) / 15));
  const ahead = Math.cos(rel * RAD);
  const inView = alt > -1.5 && Math.abs(rel) < half + 3;
  return {
    sky: [rgb(top), rgb(bottom)],
    mist: bottom,
    night: Math.min(1, Math.max(0, (2 - alt) / 12)),
    lit: Math.round(mix(lo.lit, hi.lit, t)),
    warm: mix(lo.warm, hi.warm, t),
    sunAt: inView ? 0.5 + Math.tan(rel * RAD) / (2 * Math.tan(half * RAD)) : null,
    altitude: alt,
    front: Math.max(0, -ahead) * daylight,
    rim: Math.max(0, ahead) * low,
    side: Math.sin(rel * RAD) * Math.max(daylight, low),
  };
}
