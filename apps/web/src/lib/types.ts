// Mirrors services/api/app/schemas.py. Keep in sync (or generate with openapi-typescript
// from http://localhost:8000/openapi.json — see AGENTS.md).

export type ExcludedRange = [number, number];
/** [x 0..1 left→right, h 0..1 bottom→top] in the analyzed frame. */
export type PolylinePoint = [number, number];

export interface CaptureSettings {
  eye_height_m?: number;
  visibility_km?: number | null;
}

export interface Conditions {
  eye_height: { value_m: number; source: "default" | "user" | "photo"; fit_by_height: Record<string, number> };
  visibility_km: number | null;
  max_distance_m: number;
  ground_source: GroundSource | null;
  hfov_deg: number;
  hfov_source: "exif" | "user" | "default";
  gps_accuracy_m: number | null;
  heading_accuracy_deg: number | null;
  altitude_m: number | null;
  captured_at: string | null;
}

export interface CaptureMeta extends CaptureSettings {
  heading_accuracy_deg?: number | null;
  lat: number;
  lon: number;
  altitude_m?: number | null;
  accuracy_m?: number | null;
  /** Compass heading of the camera, 0 = north, clockwise. */
  heading_deg?: number | null;
  pitch_deg?: number | null;
  roll_deg?: number | null;
  hfov_deg?: number | null;
  captured_at?: string | null;
  /** Normalized horizontal intervals in the analyzed frame. */
  excluded_ranges?: ExcludedRange[];
  /** Opt-in: treat narrow upward spikes (utility poles, lamp posts) as unreliable. */
  remove_thin_spikes?: boolean;
  /** User-drawn skyline; replaces the auto-detected one wherever it spans. */
  manual_polyline?: PolylinePoint[];
}

export interface Contour {
  /** Heights 0 (bottom) .. 1 (top) per column bin; null = occluded/unreliable. */
  samples: (number | null)[];
  azimuth_start_deg?: number | null;
  azimuth_end_deg?: number | null;
}

export interface ExcerptMeasure {
  /** Quarter notes from the excerpt start. */
  start: number;
  /** Quarter notes (3 → 3/4). */
  length: number;
  /** Anacrusis: write only its notes, no filling rests. */
  pickup: boolean;
}

export interface ExcerptNote {
  pitch: number;
  /** Quarter notes from the excerpt start. */
  onset: number;
  duration: number;
  /** Index into Excerpt.measures. */
  measure: number;
  matched: boolean;
}

export interface Excerpt {
  measures: ExcerptMeasure[];
  notes: ExcerptNote[];
}

export interface MusicMatch {
  track_id: string;
  title: string;
  artist: string;
  /** 0..1 */
  similarity: number;
  melody_start: number;
  melody_end: number;
  /** MIDI pitches of the matched window in the melody's original key (one per note). */
  melody_pitches: number[];
  /** Whole measures around the window, with rhythm (staff + rhythmic playback). */
  excerpt?: Excerpt | null;
  license: string;
  preview_url?: string | null;
}

export interface AnalyzeResponse {
  conditions: Conditions;
  request_id: string;
  preview_data_url: string;
  photo_contour: Contour;
  manual_contour?: Contour | null;
  reference_contour?: Contour | null;
  fused_contour: Contour;
  location_fit?: number | null;
  static_coverage: number;
  matches: MusicMatch[];
  warnings: string[];
  timings_ms: Record<string, number>;
}

export interface ViewLocation extends CaptureSettings {
  lat: number;
  lon: number;
  hfov_deg?: number;
}

export interface ViewpointRequest extends ViewLocation {
  heading_deg: number;
}

export interface ScanRequest extends ViewLocation {
  step_deg?: number;
}

export type GroundSource = "dtm" | "surface_min" | "surface";

export interface ViewpointResponse {
  conditions: Conditions;
  ground_source: GroundSource;
  horizon: Contour;
  horizon_deg: (number | null)[];
  matches: MusicMatch[];
  warnings: string[];
}

export interface ScanDirection {
  heading_deg: number;
  best: MusicMatch;
  turns: number;
}

export interface ScanResponse {
  conditions: Conditions;
  ground_source: GroundSource;
  warnings: string[];
  panorama_deg: (number | null)[];
  directions: ScanDirection[];
  best_heading_deg: number | null;
}
