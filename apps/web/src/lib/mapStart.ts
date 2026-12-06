// Hands a point (and heading) from the photo page to /map without putting coordinates in the URL.
// When the photo had a heading, its field of view, conditions and contour come along, so /map can
// compute the same window and lay the photo's skyline over the map ridge.
const KEY = "musicscape.mapStart";

export interface PhotoView {
  /** Camera heading at the shutter, degrees. */
  heading: number;
  /** Horizontal field of view the photo was analyzed with. */
  hfov: number;
  eyeHeightM: number;
  /** Whether the eye height came from the user or the photo fit; a default is left to /map's controls. */
  eyeHeightChosen: boolean;
  visibilityKm: number | null;
  /** The photo's own skyline, 0 (bottom)..1 (top), left→right, null = unusable. */
  samples: (number | null)[];
}

export interface MapStart { lat: number; lon: number; heading: number | null; photo?: PhotoView | null }

export function saveMapStart(start: MapStart) {
  try { sessionStorage.setItem(KEY, JSON.stringify(start)); } catch { /* private mode: start from the default */ }
}

/** Read once: a later visit to /map starts from the default again. */
export function takeMapStart(): MapStart | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return parseMapStart(raw ? JSON.parse(raw) : null);
  } catch { return null; }
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function parseMapStart(v: unknown): MapStart | null {
  if (!v || typeof v !== "object") return null;
  const s = v as Record<string, unknown>;
  if (!finite(s.lat) || !finite(s.lon)) return null;
  return { lat: s.lat, lon: s.lon, heading: finite(s.heading) ? s.heading : null, photo: parsePhotoView(s.photo) };
}

function parsePhotoView(v: unknown): PhotoView | null {
  if (!v || typeof v !== "object") return null;
  const p = v as Record<string, unknown>;
  const samples = Array.isArray(p.samples) && p.samples.length > 1 && p.samples.length <= 1024
    && p.samples.every((x) => x === null || (finite(x) && x >= 0 && x <= 1)) ? p.samples as (number | null)[] : null;
  if (!finite(p.heading) || !finite(p.hfov) || p.hfov <= 0 || p.hfov >= 180
    || !finite(p.eyeHeightM) || p.eyeHeightM <= 0 || p.eyeHeightM > 1000 || !samples) return null;
  const km = finite(p.visibilityKm) && p.visibilityKm >= 0.5 && p.visibilityKm <= 200 ? p.visibilityKm : null;
  return { heading: p.heading, hfov: p.hfov, eyeHeightM: p.eyeHeightM, eyeHeightChosen: p.eyeHeightChosen === true,
    visibilityKm: km, samples };
}
