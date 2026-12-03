import assert from "node:assert/strict";
import { test } from "node:test";
import { SCALES, contourToMelody, estimateKey, keyLabel, midiToHz, pitchesToEvents } from "../src/lib/melody.ts";

const inScale = (midi, key) => SCALES[key.mode].includes((((midi - key.tonic) % 12) + 12) % 12);

test("a rising contour becomes an ascending melody in the chosen key", () => {
  const key = { tonic: 7, mode: "major" }; // G major
  const samples = Array.from({ length: 128 }, (_, i) => i / 127);
  const events = contourToMelody(samples, key, { notes: 16 });
  assert.ok(events.length > 8);
  assert.ok(events.every((e) => inScale(e.midi, key)));
  for (let i = 1; i < events.length; i++) assert.ok(events[i].midi > events[i - 1].midi);
  assert.equal(events[0].midi, 67); // lowest point = tonic G4
});

test("plateaus are held, gaps are bridged, timing is contiguous", () => {
  const samples = [0, 0, 0, 0, null, null, 1, 1, 1, 1];
  const events = contourToMelody(samples, { tonic: 0, mode: "minor-penta" }, { notes: 10, beat: 1 });
  assert.equal(events[0].midi, 60);
  assert.ok(events[0].duration >= 4);
  let t = 0;
  for (const e of events) {
    assert.equal(e.start, t);
    t += e.duration;
  }
  assert.equal(t, 10);
});

test("an empty or flat contour", () => {
  assert.deepEqual(contourToMelody([null, null], { tonic: 0, mode: "major" }), []);
  const flat = contourToMelody([0.5, 0.5, 0.5], { tonic: 2, mode: "major" }, { notes: 4 });
  assert.equal(flat.length, 1);
  assert.equal(flat[0].midi, 62);
});

test("matched pitches play one note each", () => {
  const events = pitchesToEvents([60, 62, 64], 0.5);
  assert.deepEqual(events.map((e) => [e.midi, e.start, e.duration]), [[60, 0, 0.5], [62, 0.5, 0.5], [64, 1, 0.5]]);
  assert.equal(Math.round(midiToHz(69)), 440);
});

test("key estimation", () => {
  const cMajor = [60, 62, 64, 65, 67, 69, 71, 72, 67, 64, 60, 67, 64, 60];
  assert.deepEqual(estimateKey(cMajor), { tonic: 0, mode: "major" });
  const aMinor = [69, 71, 72, 74, 76, 77, 80, 81, 76, 72, 69, 64, 69, 72, 76, 69];
  assert.deepEqual(estimateKey(aMinor), { tonic: 9, mode: "minor" });
  assert.equal(keyLabel({ tonic: 9, mode: "minor" }), "A 단조");
});

test("a melody drawn over the skyline keeps its shape within the skyline's range", async () => {
  const { fitToContour } = await import("../src/lib/melody.ts");
  const fitted = fitToContour([60, 64, 67, 64], [0.4, null, 0.6, 0.5]);
  assert.equal(fitted.length, 4);
  assert.ok(fitted[0] < fitted[1] && fitted[1] < fitted[2] && fitted[3] === fitted[1]);
  assert.ok(fitted.every((v) => v >= 0 && v <= 1));
  assert.deepEqual(fitToContour([], [0.5]), []);
});
