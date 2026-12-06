import test from "node:test";
import assert from "node:assert/strict";
import { silhouettePath, terrainLine } from "../src/lib/terrainOverlay.ts";

// Noteheads: x by rhythm (uneven), y down = lower pitch.
const pitches = [60, 64, 62, 67, 65, 72, 69, 60];
const notes = pitches.map((p, i) => ({ x: 20 + i * 30 + (i % 2) * 12, y: 200 - 4 * p }));

test("a skyline with the melody's shape runs through every notehead", () => {
  // Any key, any height range: only the shape matters, as in matching.
  const skyline = pitches.map((p) => 0.1 + (p - 50) / 40);
  const line = terrainLine(skyline, notes, 4);
  assert.equal(line.length, (notes.length - 1) * 4 + 1);
  notes.forEach((note, i) => {
    assert.ok(Math.abs(line[i * 4].x - note.x) < 1e-9);
    assert.ok(Math.abs(line[i * 4].y - note.y) < 1e-9, `note ${i}`);
  });
});

test("higher terrain is drawn higher on the staff, missing samples are bridged", () => {
  const line = terrainLine([0, null, 1], [{ x: 0, y: 50 }, { x: 100, y: 10 }], 2);
  assert.ok(line[0].y > line.at(-1).y);
  assert.equal(line.length, 3);
  assert.deepEqual(terrainLine([null, null], notes), []);
  assert.deepEqual(terrainLine([0, 1], [{ x: 0, y: 0 }]), []);
});

test("the silhouette closes at the bottom", () => {
  const d = silhouettePath([{ x: 0, y: 5 }, { x: 10, y: 2 }], 40);
  assert.equal(d, "M0.0,40 L0.0,5.0 L10.0,2.0 L10.0,40 Z");
  assert.equal(silhouettePath([], 40), "");
});
