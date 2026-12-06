import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_POINTS, MIN_GAP, dragBy, fromContour, insertPoint, movePoint, nearestPoint, removePoint, replaceSpan,
} from "../src/lib/polyline.ts";

test("a finger grabs the nearest point within reach, not one farther away", () => {
  const pts = [[0.1, 0.5], [0.2, 0.5], [0.8, 0.2]];
  // 400 × 300 frame: point 1 is at (80, 150).
  assert.equal(nearestPoint(pts, 70, 160, 400, 300, 28), 1);
  assert.equal(nearestPoint(pts, 60, 150, 400, 300, 28), 0); // 20px from 0, 20px from 1: first wins ties
  assert.equal(nearestPoint(pts, 200, 20, 400, 300, 28), null);
  assert.equal(nearestPoint([], 0, 0, 400, 300, 28), null);
});

test("a dragged point follows the pointer's motion, not its position", () => {
  const moved = dragBy([0.5, 0.5], [0.52, 0.3], [0.6, 0.35]);
  assert.ok(Math.abs(moved[0] - 0.58) < 1e-9 && Math.abs(moved[1] - 0.55) < 1e-9);
});

test("tracing over a section replaces only the points inside it", () => {
  const pts = [[0.1, 0.5], [0.3, 0.5], [0.5, 0.5], [0.7, 0.5], [0.9, 0.5]];
  // Traced right-to-left with a wobble, from x 0.62 to 0.25, at a higher height.
  const trace = [[0.62, 0.8], [0.5, 0.82], [0.51, 0.8], [0.4, 0.8], [0.25, 0.8]];
  const next = replaceSpan(pts, trace);
  assert.deepEqual(next[0], [0.1, 0.5]);
  assert.deepEqual(next.slice(-2), [[0.7, 0.5], [0.9, 0.5]]);
  assert.ok(!next.some(([x, h]) => x > 0.2 && x < 0.65 && h === 0.5), "old points inside the span are gone");
  for (let i = 1; i < next.length; i++) assert.ok(next[i][0] - next[i - 1][0] >= MIN_GAP - 1e-12, "x strictly increasing");
  assert.equal(replaceSpan(pts, [[0.5, 0.9]]), pts); // a single sample is not a trace
  assert.equal(replaceSpan(pts, [[0.5, 0.9], [0.5005, 0.8]]), pts); // too short
  const first = replaceSpan([], [[0.2, 0.3], [0.4, 0.6], [0.6, 0.3]]);
  assert.equal(first.length, 3); // drawing from nothing works too
});

test("insert keeps x order and ignores near-duplicates", () => {
  let pts = insertPoint([], [0.5, 0.5]);
  pts = insertPoint(pts, [0.1, 0.2]);
  pts = insertPoint(pts, [0.9, 0.7]);
  assert.deepEqual(pts.map(([x]) => x), [0.1, 0.5, 0.9]);
  assert.equal(insertPoint(pts, [0.5005, 0.1]), pts);
  assert.equal(insertPoint(Array.from({ length: MAX_POINTS }, (_, i) => [i / 1000, 0]), [0.9, 0]), null);
});

test("move clamps between neighbours and to the frame", () => {
  const pts = [[0.1, 0.2], [0.5, 0.5], [0.9, 0.7]];
  const moved = movePoint(pts, 1, [0.95, 1.4]);
  assert.ok(moved[1][0] < 0.9 && moved[1][0] > 0.89);
  assert.equal(moved[1][1], 1);
  assert.deepEqual(removePoint(pts, 1), [[0.1, 0.2], [0.9, 0.7]]);
});

test("seeding from a contour simplifies a straight run to its ends", () => {
  const samples = Array.from({ length: 128 }, (_, i) => 0.2 + (0.4 * i) / 127);
  samples[5] = null;
  const pts = fromContour({ samples });
  assert.equal(pts.length, 2);
  assert.ok(pts[0][0] < pts[1][0]);
});

test("seeding keeps peaks and respects the point budget", () => {
  const samples = Array.from({ length: 128 }, (_, i) => 0.5 + 0.3 * Math.sin(i / 3));
  const pts = fromContour({ samples }, 24);
  assert.ok(pts.length <= 24 && pts.length > 4);
});
