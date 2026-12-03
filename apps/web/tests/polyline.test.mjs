import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_POINTS, fromContour, insertPoint, movePoint, removePoint } from "../src/lib/polyline.ts";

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
