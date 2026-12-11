import test from "node:test";
import assert from "node:assert/strict";
import { axisX, ridgeUnderStaff, sceneUnderStaff, silhouettePath, terrainLine, timeAxis } from "../src/lib/terrainOverlay.ts";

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

test("phrase time lands on the notehead of the note that starts then, not where even spacing would", () => {
  // Half note, two eighths, quarter (4 beats); the engraving does not space them by length.
  const onsets = [0, 2, 2.5, 3];
  const durations = [2, 0.5, 0.5, 1];
  const heads = [40, 90, 120, 150];
  const axis = timeAxis(onsets, durations, heads);
  onsets.forEach((o, k) => assert.ok(Math.abs(axisX(axis, o / 4) - heads[k]) < 1e-9, `note ${k}`));
  // Halfway through the half note is halfway to the next head; the last note runs on at the
  // phrase's mean px per beat (110 px over 3 beats), so the end is past the last head.
  assert.ok(Math.abs(axisX(axis, 0.25) - 65) < 1e-9);
  assert.ok(Math.abs(axisX(axis, 1) - (150 + 110 / 3)) < 1e-9);
  assert.equal(axisX(axis, 2), axisX(axis, 1), "clamped");
  assert.equal(timeAxis([], [], []), null);
  assert.equal(timeAxis([0, 1], [1, 1], [10]), null, "a head per note");
});

test("the scene's skyline under the staff passes each note at the skyline's height at its middle", () => {
  // The scene's skyline across 4 beats: up, then down. Notes centred at beats 0.5, 1.5, 2.5, 3.5.
  const ridge = Array.from({ length: 129 }, (_, i) => 10 - Math.abs(i / 128 - 0.5) * 8);
  const onsets = [0, 1, 2, 3];
  const durations = [1, 1, 1, 1];
  const at = (u) => 10 - Math.abs(u - 0.5) * 8;
  const centres = [0.125, 0.375, 0.625, 0.875].map(at);
  // Heads whose heights already follow the skyline at the note middles (higher = smaller y).
  const heads = centres.map((v, k) => ({ x: 30 + k * 50, y: 100 - v * 5 }));
  const laid = ridgeUnderStaff(ridge, onsets, durations, heads, 4);
  assert.ok(laid);
  heads.forEach((head, k) => {
    const middle = laid.line.find((p) => Math.abs(p.x - (head.x + 25)) < 1e-6);
    assert.ok(middle && Math.abs(middle.y - head.y) < 0.2, `note ${k}`);
  });
  assert.ok(laid.line[0].x === 30 && laid.line.at(-1).x === 230);
  assert.equal(ridgeUnderStaff([null, null], onsets, durations, heads), null);
});

test("under the staff, roofs above the land become blocks on the time axis and the land stays a line", () => {
  // 9 columns: land rising 1..5°, then three columns of one 12° roof, then land again.
  const ridge = [1, 2, 3, 12, 12, 12.4, 4, 3, 2];
  const terrain = [1, 2, 3, 4, 4.5, 4.5, 4, 3, 2];
  const onsets = [0, 1, 2, 3];
  const durations = [1, 1, 1, 1];
  const heads = [{ x: 20, y: 60 }, { x: 70, y: 40 }, { x: 110, y: 45 }, { x: 160, y: 70 }];
  const scene = sceneUnderStaff(ridge, [terrain], onsets, durations, heads);
  assert.ok(scene);
  assert.equal(scene.blocks.length, 1, "neighbouring roofs within a few px share one roof");
  const [block] = scene.blocks;
  assert.ok(Math.abs(block.x0 - axisX(scene.axis, 2.5 / 8)) < 1e-9, "the wall falls between columns, in time");
  assert.ok(Math.abs(block.x1 - axisX(scene.axis, 5.5 / 8)) < 1e-9);
  assert.equal(scene.land.length, 2, "land on both sides of the building");
  for (const run of scene.land) for (const p of run) assert.ok(p.x < block.x0 || p.x > block.x1);
  assert.ok(block.top < Math.min(...scene.land.flat().map((p) => p.y)), "the roof stands above the land");
  // Without terrain layers every column is a building, as in the scene.
  assert.equal(sceneUnderStaff(ridge, [], onsets, durations, heads).land.length, 0);
  assert.equal(sceneUnderStaff([null, null], [terrain], onsets, durations, heads), null);
});

test("the silhouette closes at the bottom", () => {
  const d = silhouettePath([{ x: 0, y: 5 }, { x: 10, y: 2 }], 40);
  assert.equal(d, "M0.0,40 L0.0,5.0 L10.0,2.0 L10.0,40 Z");
  assert.equal(silhouettePath([], 40), "");
});
