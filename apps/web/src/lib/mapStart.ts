// Hands a point (and heading) from the photo page to /map without putting coordinates in the URL.
const KEY = "musicscape.mapStart";

export interface MapStart { lat: number; lon: number; heading: number | null }

export function saveMapStart(start: MapStart) {
  try { sessionStorage.setItem(KEY, JSON.stringify(start)); } catch { /* private mode: start from the default */ }
}

/** Read once: a later visit to /map starts from the default again. */
export function takeMapStart(): MapStart | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    const v = raw ? JSON.parse(raw) : null;
    if (v && Number.isFinite(v.lat) && Number.isFinite(v.lon)) {
      return { lat: v.lat, lon: v.lon, heading: Number.isFinite(v.heading) ? v.heading : null };
    }
  } catch { /* ignore */ }
  return null;
}
