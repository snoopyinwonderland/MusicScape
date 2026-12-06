import test from "node:test";
import assert from "node:assert/strict";
import { alongPoints, noteOrderIndex, notePositions, photoWindow, sampleSpan } from "../src/lib/compare.ts";

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test("notes span the first to the last sample centre, as the matcher and staff do", () => {
  assert.deepEqual(sampleSpan(8), [1 / 16, 15 / 16]);
});

test("first note at the left edge, last at the right edge", () => {
  const xs = notePositions(5, [0.2, 0.6]);
  [0.2, 0.3, 0.4, 0.5, 0.6].forEach((v, i) => close(xs[i], v));
  assert.deepEqual(notePositions(1, [0.2, 0.6]), [0.4]);
});

test("playhead follows note order, not time", () => {
  // A long first note (3 beats) then three short ones (1 beat each): 6 beats in all.
  const events = [
    { midi: 60, start: 0, duration: 3, x: 0 },
    { midi: 62, start: 3, duration: 1, x: 0 },
    { midi: 64, start: 4, duration: 1, x: 0 },
    { midi: 65, start: 5, duration: 1, x: 0 },
  ];
  assert.equal(noteOrderIndex(events, 0), 0);
  assert.equal(noteOrderIndex(events, 1.5 / 6), 0.5); // halfway to the second note
  assert.equal(noteOrderIndex(events, 3 / 6), 1); // second note starts: index 1, not time 0.5
  assert.equal(noteOrderIndex(events, 5.5 / 6), 3); // rests on the last note
  assert.equal(noteOrderIndex(events, null), null);
  assert.equal(noteOrderIndex([], 0.5), null);
});

test("the same index lands on the same note in the staff", () => {
  const heads = [40, 90, 110, 200];
  assert.equal(alongPoints(heads, 0), 40);
  assert.equal(alongPoints(heads, 0.5), 65);
  assert.equal(alongPoints(heads, 3), 200);
  assert.equal(alongPoints(heads, 7), 200);
  assert.equal(alongPoints([], 1), null);
});

test("photo window keeps the skyline with a margin inside the frame", () => {
  assert.deepEqual(photoWindow([0.4, 0.5, null, 0.6]).map((v) => +v.toFixed(3)), [0.28, 0.72]);
  // Too flat: widened to the minimum span around its middle.
  assert.deepEqual(photoWindow([0.5, 0.5], 0, 0.3).map((v) => +v.toFixed(3)), [0.35, 0.65]);
  // Near the top: widened to 0.3, then shifted down to stay inside the frame.
  assert.deepEqual(photoWindow([0.9, 0.95], 0.12).map((v) => +v.toFixed(3)), [0.7, 1]);
  assert.deepEqual(photoWindow([null]), [0, 1]);
});
