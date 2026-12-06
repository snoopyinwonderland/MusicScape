// Reads where, which way and when a photo was taken from its EXIF block (JPEG or HEIC/HEIF).
// Pure functions over bytes; nothing is sent anywhere from here. Phone browsers often strip the
// GPS block (and the direction with it) from picked photos, so every field may be missing.

import type { CaptureMeta } from "./types";

export interface PhotoTags {
  lat: number | null;
  lon: number | null;
  altitude_m: number | null;
  /** GPSHPositioningError, metres. */
  accuracy_m: number | null;
  /** GPSImgDirection: which way the camera faced, clockwise from north. */
  heading_deg: number | null;
  /** "T" = true north, "M" = magnetic north (not corrected here, like the live compass). */
  heading_ref: "T" | "M" | null;
  /** DateTimeOriginal as ISO text, with its offset when the photo recorded one. */
  captured_at: string | null;
}

const EMPTY: PhotoTags = {
  lat: null, lon: null, altitude_m: null, accuracy_m: null, heading_deg: null, heading_ref: null, captured_at: null,
};

export function readPhotoTags(buffer: ArrayBuffer): PhotoTags {
  try {
    const view = new DataView(buffer);
    const tiff = isJpeg(view) ? jpegTiff(view) : isHeif(view) ? heifTiff(view) : null;
    return tiff === null ? EMPTY : parseTiff(view, tiff);
  } catch {
    return EMPTY; // A damaged or unusual file just has no tags.
  }
}

const fourCC = (v: DataView, at: number) =>
  String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));

const isJpeg = (v: DataView) => v.byteLength > 4 && v.getUint16(0) === 0xffd8;
const isHeif = (v: DataView) => v.byteLength > 12 && fourCC(v, 4) === "ftyp";

/** Offset of the TIFF header inside the JPEG's APP1 "Exif" segment. */
function jpegTiff(v: DataView): number | null {
  let at = 2;
  while (at + 4 <= v.byteLength) {
    if (v.getUint8(at) !== 0xff) return null;
    const marker = v.getUint8(at + 1);
    if (marker === 0xda || marker === 0xd9) return null; // image data starts: no EXIF before it
    const length = v.getUint16(at + 2);
    if (marker === 0xe1 && at + 10 <= v.byteLength && fourCC(v, at + 4) === "Exif" && v.getUint16(at + 8) === 0) {
      return at + 10;
    }
    at += 2 + length;
  }
  return null;
}

interface Box { type: string; start: number; body: number; end: number }

function* boxes(v: DataView, start: number, end: number): Generator<Box> {
  let at = start;
  while (at + 8 <= end) {
    let size = v.getUint32(at);
    const type = fourCC(v, at + 4);
    let body = at + 8;
    if (size === 1) {
      size = Number(v.getBigUint64(at + 8));
      body += 8;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < body - at || at + size > end) return;
    yield { type, start: at, body, end: at + size };
    at += size;
  }
}

function readUint(v: DataView, at: number, size: number): number {
  if (size === 0) return 0;
  if (size === 2) return v.getUint16(at);
  if (size === 4) return v.getUint32(at);
  if (size === 8) return Number(v.getBigUint64(at));
  throw new Error(`unsupported field size ${size}`);
}

/** Offset of the TIFF header inside a HEIF's "Exif" item (meta → iinf + iloc). */
function heifTiff(v: DataView): number | null {
  const meta = [...boxes(v, 0, v.byteLength)].find((b) => b.type === "meta");
  if (!meta) return null;
  const children = [...boxes(v, meta.body + 4, meta.end)]; // meta is a full box
  const iinf = children.find((b) => b.type === "iinf");
  const iloc = children.find((b) => b.type === "iloc");
  if (!iinf || !iloc) return null;

  let exifId: number | null = null;
  const iinfVersion = v.getUint8(iinf.body);
  const entries = iinf.body + 4 + (iinfVersion === 0 ? 2 : 4);
  for (const infe of boxes(v, entries, iinf.end)) {
    if (infe.type !== "infe") continue;
    const version = v.getUint8(infe.body);
    if (version < 2) continue;
    const id = version === 2 ? v.getUint16(infe.body + 4) : v.getUint32(infe.body + 4);
    const typeAt = infe.body + 4 + (version === 2 ? 2 : 4) + 2;
    if (fourCC(v, typeAt) === "Exif") { exifId = id; break; }
  }
  if (exifId === null) return null;

  const version = v.getUint8(iloc.body);
  let at = iloc.body + 4;
  const sizes = v.getUint16(at);
  at += 2;
  const offsetSize = sizes >> 12, lengthSize = (sizes >> 8) & 15, baseSize = (sizes >> 4) & 15;
  const indexSize = version === 1 || version === 2 ? sizes & 15 : 0;
  const count = version < 2 ? v.getUint16(at) : v.getUint32(at);
  at += version < 2 ? 2 : 4;
  for (let i = 0; i < count; i++) {
    const id = version < 2 ? v.getUint16(at) : v.getUint32(at);
    at += version < 2 ? 2 : 4;
    let method = 0;
    if (version === 1 || version === 2) { method = v.getUint16(at) & 15; at += 2; }
    at += 2; // data_reference_index
    const base = readUint(v, at, baseSize);
    at += baseSize;
    const extents = v.getUint16(at);
    at += 2;
    let first: number | null = null;
    for (let e = 0; e < extents; e++) {
      at += indexSize;
      const offset = readUint(v, at, offsetSize);
      at += offsetSize + lengthSize;
      if (e === 0) first = offset;
    }
    if (id !== exifId) continue;
    if (method !== 0 || first === null) return null; // only plain file offsets
    const item = base + first;
    // The Exif item starts with the distance from just after this field to the TIFF header.
    return item + 4 + v.getUint32(item);
  }
  return null;
}

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

interface Entry { type: number; count: number; at: number }

function readIfd(v: DataView, tiff: number, offset: number, little: boolean): Map<number, Entry> {
  const tags = new Map<number, Entry>();
  const start = tiff + offset;
  const n = v.getUint16(start, little);
  for (let i = 0; i < n; i++) {
    const e = start + 2 + i * 12;
    const type = v.getUint16(e + 2, little);
    const count = v.getUint32(e + 4, little);
    const size = (TYPE_SIZE[type] ?? 1) * count;
    const at = size <= 4 ? e + 8 : tiff + v.getUint32(e + 8, little);
    if (at + size > v.byteLength) continue;
    tags.set(v.getUint16(e, little), { type, count, at });
  }
  return tags;
}

function parseTiff(v: DataView, tiff: number): PhotoTags {
  const order = v.getUint16(tiff);
  if (order !== 0x4949 && order !== 0x4d4d) return EMPTY;
  const little = order === 0x4949;
  if (v.getUint16(tiff + 2, little) !== 42) return EMPTY;
  const ifd0 = readIfd(v, tiff, v.getUint32(tiff + 4, little), little);

  const ascii = (e?: Entry) => {
    if (!e || e.type !== 2) return null;
    let s = "";
    for (let i = 0; i < e.count; i++) {
      const c = v.getUint8(e.at + i);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s.trim() || null;
  };
  const rationals = (e?: Entry) => {
    if (!e || (e.type !== 5 && e.type !== 10)) return null;
    const out: number[] = [];
    for (let i = 0; i < e.count; i++) {
      const signed = e.type === 10;
      const num = signed ? v.getInt32(e.at + i * 8, little) : v.getUint32(e.at + i * 8, little);
      const den = signed ? v.getInt32(e.at + i * 8 + 4, little) : v.getUint32(e.at + i * 8 + 4, little);
      if (den === 0) return null;
      out.push(num / den);
    }
    return out;
  };
  const pointer = (e?: Entry) => (e && (e.type === 4 || e.type === 13) ? v.getUint32(e.at, little) : null);

  const result: PhotoTags = { ...EMPTY };

  const exifAt = pointer(ifd0.get(0x8769));
  if (exifAt !== null) {
    const exif = readIfd(v, tiff, exifAt, little);
    result.captured_at = exifDate(ascii(exif.get(0x9003)), ascii(exif.get(0x9011)));
  }

  const gpsAt = pointer(ifd0.get(0x8825));
  if (gpsAt !== null) {
    const gps = readIfd(v, tiff, gpsAt, little);
    const dms = (e?: Entry) => {
      const r = rationals(e);
      return r && r.length >= 3 ? r[0] + r[1] / 60 + r[2] / 3600 : r && r.length === 1 ? r[0] : null;
    };
    const lat = dms(gps.get(2)), lon = dms(gps.get(4));
    const latRef = ascii(gps.get(1)), lonRef = ascii(gps.get(3));
    if (lat !== null && lon !== null && lat <= 90 && lon <= 180 && !(lat === 0 && lon === 0)) {
      result.lat = latRef === "S" ? -lat : lat;
      result.lon = lonRef === "W" ? -lon : lon;
      const alt = rationals(gps.get(6))?.[0];
      const below = gps.get(5) && v.getUint8(gps.get(5)!.at) === 1;
      if (alt !== undefined && Number.isFinite(alt)) result.altitude_m = below ? -alt : alt;
      const error = rationals(gps.get(0x1f))?.[0];
      if (error !== undefined && error >= 0) result.accuracy_m = error;
      const direction = rationals(gps.get(0x11))?.[0];
      if (direction !== undefined && direction >= 0 && direction <= 360) {
        result.heading_deg = direction % 360;
        const ref = ascii(gps.get(0x10));
        result.heading_ref = ref === "M" ? "M" : ref === "T" ? "T" : null;
      }
    }
  }
  return result;
}

/**
 * Capture metadata from the photo itself, when it says where it was taken. A heading typed by the
 * user wins over the photo's. Tilt is unknown (EXIF has none), so the frame is taken as level.
 */
export function photoMeta(tags: PhotoTags | null, manualHeading: number | null): CaptureMeta | null {
  if (!tags || tags.lat === null || tags.lon === null) return null;
  return {
    lat: tags.lat,
    lon: tags.lon,
    altitude_m: tags.altitude_m,
    accuracy_m: tags.accuracy_m,
    heading_deg: manualHeading ?? tags.heading_deg,
    heading_accuracy_deg: null,
    pitch_deg: null,
    roll_deg: null,
    captured_at: tags.captured_at,
  };
}

/** "2024:05:01 17:03:22" (+ "+09:00") → "2024-05-01T17:03:22+09:00". */
export function exifDate(value: string | null, offset: string | null): string | null {
  const m = value?.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m || m[1] === "0000") return null;
  const zone = offset && /^[+-]\d{2}:\d{2}$/.test(offset) ? offset : "";
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${zone}`;
}
