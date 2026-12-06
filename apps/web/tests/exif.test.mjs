import test from "node:test";
import assert from "node:assert/strict";
import { exifDate, photoMeta, readPhotoTags } from "../src/lib/exif.ts";

// ---- tiny EXIF writers -----------------------------------------------------------------------

const SIZE = { 1: 1, 2: 1, 4: 4, 5: 8 };

function entryBytes(e) {
  if (e.type === 2) return [...Buffer.from(e.value + "\0", "latin1")];
  if (e.type === 1) return e.value;
  return null; // LONG / RATIONAL are written by the caller (needs byte order)
}

/** TIFF with IFD0 → Exif IFD and GPS IFD. Entries: {tag, type, value}. */
function tiff(little, exif, gps) {
  const ifds = [[], exif, gps];
  // IFD0 holds the two pointers; their values are filled in once offsets are known.
  ifds[0] = [{ tag: 0x8769, type: 4, value: [0] }, { tag: 0x8825, type: 4, value: [0] }];
  const count = (e) => (e.type === 5 ? e.value.length : e.type === 4 ? e.value.length : entryBytes(e).length);
  const dataSize = (list) => list.reduce((s, e) => {
    const n = SIZE[e.type] * count(e);
    return s + (n > 4 ? n + (n % 2) : 0);
  }, 0);
  const offsets = [];
  let at = 8;
  for (const list of ifds) { offsets.push(at); at += 2 + list.length * 12 + 4 + dataSize(list); }
  ifds[0][0].value = [offsets[1]];
  ifds[0][1].value = [offsets[2]];

  const buf = Buffer.alloc(at);
  buf.write(little ? "II" : "MM", 0, "latin1");
  const u16 = (v, o) => (little ? buf.writeUInt16LE(v, o) : buf.writeUInt16BE(v, o));
  const u32 = (v, o) => (little ? buf.writeUInt32LE(v, o) : buf.writeUInt32BE(v, o));
  u16(42, 2);
  u32(8, 4);
  ifds.forEach((list, k) => {
    const start = offsets[k];
    let data = start + 2 + list.length * 12 + 4;
    u16(list.length, start);
    list.forEach((e, i) => {
      const p = start + 2 + i * 12;
      u16(e.tag, p); u16(e.type, p + 2); u32(count(e), p + 4);
      const size = SIZE[e.type] * count(e);
      const target = size > 4 ? data : p + 8;
      if (size > 4) { u32(data, p + 8); data += size + (size % 2); }
      if (e.type === 4) e.value.forEach((v, j) => u32(v, target + j * 4));
      else if (e.type === 5) e.value.forEach(([n, d], j) => { u32(n, target + j * 8); u32(d, target + j * 8 + 4); });
      else entryBytes(e).forEach((b, j) => buf.writeUInt8(b, target + j));
    });
    u32(0, start + 2 + list.length * 12);
  });
  return buf;
}

const SEOUL_EXIF = [
  { tag: 0x9003, type: 2, value: "2024:05:01 17:03:22" },
  { tag: 0x9011, type: 2, value: "+09:00" },
];
const SEOUL_GPS = [
  { tag: 1, type: 2, value: "N" },
  { tag: 2, type: 5, value: [[37, 1], [33, 1], [436, 100]] }, // 37°33'4.36" = 37.551211
  { tag: 3, type: 2, value: "E" },
  { tag: 4, type: 5, value: [[126, 1], [59, 1], [1752, 100]] }, // 126°59'17.52" = 126.988200
  { tag: 5, type: 1, value: [0] },
  { tag: 6, type: 5, value: [[2435, 10]] },
  { tag: 0x10, type: 2, value: "T" },
  { tag: 0x11, type: 5, value: [[24125, 200]] }, // 120.625°
  { tag: 0x1f, type: 5, value: [[47, 10]] },
];

function jpeg(tiffBytes) {
  const app1 = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiffBytes]);
  const len = Buffer.alloc(2); len.writeUInt16BE(app1.length + 2);
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]); // a JFIF-ish segment first
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, Buffer.from([0xff, 0xe1]), len, app1, Buffer.from([0xff, 0xda, 0, 2, 0xff, 0xd9])]);
}

function box(type, ...parts) {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8); head.writeUInt32BE(body.length + 8); head.write(type, 4, "latin1");
  return Buffer.concat([head, body]);
}
const full = (version) => Buffer.from([version, 0, 0, 0]);
const u16 = (v) => { const b = Buffer.alloc(2); b.writeUInt16BE(v); return b; };
const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32BE(v); return b; };

/** Minimal HEIF: ftyp, meta (iinf with an Exif item 2, iloc pointing into mdat), mdat. */
function heic(tiffBytes) {
  const item = Buffer.concat([u32(6), Buffer.from("Exif\0\0", "latin1"), tiffBytes]);
  const ftyp = box("ftyp", Buffer.from("heic", "latin1"), u32(0), Buffer.from("mif1heic", "latin1"));
  const infe = (id, type) => box("infe", full(2), u16(id), u16(0), Buffer.from(type, "latin1"), Buffer.from("\0"));
  const iinf = box("iinf", full(0), u16(2), infe(1, "hvc1"), infe(2, "Exif"));
  const ilocFor = (offset) => box("iloc", full(1), u16(0x4400), u16(2),
    u16(1), u16(0), u16(0), u16(1), u32(0), u32(10), // item 1: some image data, irrelevant
    u16(2), u16(0), u16(0), u16(1), u32(offset), u32(item.length));
  const metaFor = (offset) => box("meta", full(0), box("hdlr", full(0), u32(0), Buffer.from("pict", "latin1"), Buffer.alloc(13)), iinf, ilocFor(offset));
  const before = ftyp.length + metaFor(0).length + 8; // mdat header
  return Buffer.concat([ftyp, metaFor(before), box("mdat", item)]);
}

const arrayBuffer = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

function assertSeoul(tags) {
  close(tags.lat, 37 + 33 / 60 + 4.36 / 3600);
  close(tags.lon, 126 + 59 / 60 + 17.52 / 3600);
  close(tags.altitude_m, 243.5);
  close(tags.accuracy_m, 4.7);
  close(tags.heading_deg, 120.625);
  assert.equal(tags.heading_ref, "T");
  assert.equal(tags.captured_at, "2024-05-01T17:03:22+09:00");
}

// ---- tests -----------------------------------------------------------------------------------

test("JPEG: location, direction and time from either byte order", () => {
  assertSeoul(readPhotoTags(arrayBuffer(jpeg(tiff(true, SEOUL_EXIF, SEOUL_GPS)))));
  assertSeoul(readPhotoTags(arrayBuffer(jpeg(tiff(false, SEOUL_EXIF, SEOUL_GPS)))));
});

test("HEIC: the Exif item is found through iinf and iloc", () => {
  assertSeoul(readPhotoTags(arrayBuffer(heic(tiff(false, SEOUL_EXIF, SEOUL_GPS)))));
});

test("south/west, magnetic north and a photo without a direction", () => {
  const gps = SEOUL_GPS.map((e) => (e.tag === 1 ? { ...e, value: "S" } : e.tag === 3 ? { ...e, value: "W" }
    : e.tag === 0x10 ? { ...e, value: "M" } : e));
  const tags = readPhotoTags(arrayBuffer(jpeg(tiff(true, SEOUL_EXIF, gps))));
  assert.ok(tags.lat < 0 && tags.lon < 0);
  assert.equal(tags.heading_ref, "M");
  const noDirection = readPhotoTags(arrayBuffer(jpeg(tiff(true, [], SEOUL_GPS.filter((e) => e.tag < 0x10)))));
  assert.equal(noDirection.heading_deg, null);
  assert.equal(noDirection.captured_at, null);
  close(noDirection.lat, 37.551211, 1e-5);
});

test("stripped or foreign files give nothing, without throwing", () => {
  const none = readPhotoTags(arrayBuffer(jpeg(tiff(true, SEOUL_EXIF, []))));
  assert.equal(none.lat, null);
  assert.equal(none.captured_at, "2024-05-01T17:03:22+09:00");
  // A GPS block a stripper zeroed out is not a place.
  const zeroed = SEOUL_GPS.map((e) => (e.tag === 2 || e.tag === 4 ? { ...e, value: [[0, 1], [0, 1], [0, 1]] } : e));
  assert.equal(readPhotoTags(arrayBuffer(jpeg(tiff(true, [], zeroed)))).lat, null);
  assert.equal(readPhotoTags(new ArrayBuffer(0)).lat, null);
  assert.equal(readPhotoTags(arrayBuffer(Buffer.from("not an image at all"))).lat, null);
  const truncated = jpeg(tiff(true, SEOUL_EXIF, SEOUL_GPS)).subarray(0, 60);
  assert.equal(readPhotoTags(arrayBuffer(Buffer.from(truncated))).lat, null);
});

test("the photo's own place and direction become capture metadata; a typed heading wins", () => {
  const tags = readPhotoTags(arrayBuffer(jpeg(tiff(true, SEOUL_EXIF, SEOUL_GPS))));
  const meta = photoMeta(tags, null);
  close(meta.lat, 37.551211, 1e-5);
  close(meta.heading_deg, 120.625);
  assert.equal(meta.roll_deg, null);
  assert.equal(meta.accuracy_m, 4.7);
  assert.equal(meta.captured_at, "2024-05-01T17:03:22+09:00");
  assert.equal(photoMeta(tags, 95).heading_deg, 95);
  assert.equal(photoMeta({ ...tags, lat: null }, null), null);
  assert.equal(photoMeta(null, 95), null);
});

test("EXIF dates become ISO text", () => {
  assert.equal(exifDate("2024:05:01 17:03:22", null), "2024-05-01T17:03:22");
  assert.equal(exifDate("0000:00:00 00:00:00", null), null);
  assert.equal(exifDate("2024:05:01 17:03:22", "junk"), "2024-05-01T17:03:22");
});
