import type { CaptureSettings, Conditions } from "./types";

export interface Choices {
  eye: "ground" | "floor" | "custom";
  height: string;
  visibility: "" | "50" | "20" | "8" | "custom";
  distance: string;
}

export const defaults: Choices = { eye: "ground", height: "", visibility: "", distance: "" };

export function requestSettings(c: Choices): CaptureSettings | null {
  const settings: CaptureSettings = {};
  if (c.eye !== "ground") {
    const n = Number(c.height);
    if (!Number.isFinite(n) || n <= 0 || (c.eye === "floor" && !Number.isInteger(n))) return null;
    settings.eye_height_m = c.eye === "floor" ? n * 3 + 1.6 : n;
    if (settings.eye_height_m > 1000) return null;
  }
  if (c.visibility) {
    const km = Number(c.visibility === "custom" ? c.distance : c.visibility);
    if (!Number.isFinite(km) || km < 0.5 || km > 200) return null;
    settings.visibility_km = km;
  }
  return settings;
}

/** Controls that reproduce a photo's conditions; a default eye height stays "땅 위". */
export function choicesFor(eyeHeightM: number, chosen: boolean, visibilityKm: number | null): Choices {
  const ground = !chosen || Math.abs(eyeHeightM - 1.6) < 1e-6;
  const preset = ["50", "20", "8"].find((v) => Number(v) === visibilityKm) as Choices["visibility"] | undefined;
  return {
    eye: ground ? "ground" : "custom",
    height: ground ? "" : String(Number(eyeHeightM.toFixed(1))),
    visibility: visibilityKm === null ? "" : preset ?? "custom",
    distance: visibilityKm === null || preset ? "" : String(visibilityKm),
  };
}

export const consentKey = "musicscape.rememberConditions";
export const choicesKey = "musicscape.conditionChoices";
export const historyKey = "musicscape.conditionHistory";

export function readChoices(storage: Storage): Choices {
  if (storage.getItem(consentKey) !== "1") return defaults;
  const c = JSON.parse(storage.getItem(choicesKey) ?? "null");
  if (!c || !["ground", "floor", "custom"].includes(c.eye)
    || !["", "50", "20", "8", "custom"].includes(c.visibility)
    || typeof c.height !== "string" || typeof c.distance !== "string" || !requestSettings(c)) return defaults;
  return c;
}

export function recordConditions(storage: Storage, point: { lat: number; lon: number }, conditions: Conditions) {
  if (storage.getItem(consentKey) !== "1") return;
  let history: unknown;
  try { history = JSON.parse(storage.getItem(historyKey) ?? "[]"); } catch { history = []; }
  const record = { lat: Number(point.lat.toFixed(3)), lon: Number(point.lon.toFixed(3)), conditions };
  storage.setItem(historyKey, JSON.stringify([record, ...(Array.isArray(history) ? history.slice(0, 19) : [])]));
}
