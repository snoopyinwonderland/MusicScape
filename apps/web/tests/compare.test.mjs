import test from "node:test";
import assert from "node:assert/strict";
import { noteOrderPosition, noteSlots, validSpan } from "../src/lib/compare.ts";

test("valid span skips missing samples at both ends", () => {
  assert.deepEqual(validSpan([null, 0.2, 0.5, null, 0.4, null, null, null]), [1 / 8, 5 / 8]);
  assert.deepEqual(validSpan([0.1, 0.2]), [0, 1]);
  assert.equal(validSpan([null, null]), null);
});

test("notes share the span evenly, in order", () => {
  assert.deepEqual(noteSlots(4, [0.2, 0.6]).map(([a, b]) => [+a.toFixed(3), +b.toFixed(3)]),
    [[0.2, 0.3], [0.3, 0.4], [0.4, 0.5], [0.5, 0.6]]);
});

test("playhead follows note order, not time", () => {
  // A long first note (3 beats) then three short ones (1 beat each): 6 beats in all.
  const events = [
    { midi: 60, start: 0, duration: 3, x: 0 },
    { midi: 62, start: 3, duration: 1, x: 0 },
    { midi: 64, start: 4, duration: 1, x: 0 },
    { midi: 65, start: 5, duration: 1, x: 0 },
  ];
  assert.equal(noteOrderPosition(events, 0), 0);
  // Halfway through the first note (1.5 of 6 beats) is halfway through its slot.
  assert.equal(noteOrderPosition(events, 1.5 / 6), 0.125);
  // The second note starts at 3/6 of the time but at 1/4 of the note order.
  assert.equal(noteOrderPosition(events, 3 / 6), 0.25);
  assert.equal(noteOrderPosition(events, 1), 1);
  assert.equal(noteOrderPosition(events, null), null);
  assert.equal(noteOrderPosition([], 0.5), null);
});
