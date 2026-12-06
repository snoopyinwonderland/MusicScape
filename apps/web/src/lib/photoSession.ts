// Keeps the photo page's work (photo, result, edits) while the user visits /map and comes back.
// Module memory only: client-side navigation keeps the app loaded, so going back (or following the
// "사진 분석" link) finds it again. Nothing is written to storage; a reload starts fresh.

import type { Choices } from "./conditions";
import type { PhotoTags } from "./exif";
import type { Orientation } from "./sensors";
import type { AnalyzeResponse, CaptureMeta, ExcludedRange, PolylinePoint } from "./types";

export interface PhotoSession {
  file: File;
  result: AnalyzeResponse | null;
  capture: CaptureMeta | null;
  shutter: (Orientation & { captured_at: string }) | null;
  ranges: ExcludedRange[];
  points: PolylinePoint[];
  mode: "exclude" | "draw";
  manual: { lat: string; lon: string; heading: string };
  turn: number;
  tags: PhotoTags | null;
  /** Edits the shown result was analyzed with (see the page's editKey). */
  applied: string;
  noSpikes: boolean;
  choices: Choices;
}

let saved: PhotoSession | null = null;

export function savePhotoSession(session: PhotoSession) {
  saved = session;
}

export function restorePhotoSession(): PhotoSession | null {
  return saved;
}

export function clearPhotoSession() {
  saved = null;
}
