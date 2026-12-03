import assert from "node:assert/strict";
import { test } from "node:test";
import { excerptToAbc } from "../src/lib/abc.ts";

const C = { tonic: 0, mode: "major" };
const note = (pitch, onset, duration, measure, matched = true) => ({ pitch, onset, duration, measure, matched });
const bar = (start, length, pickup = false) => ({ start, length, pickup });

test("4/4 quarters, beams split on beats, header", () => {
  const ex = { measures: [bar(0, 4)], notes: [note(60, 0, 1, 0), note(62, 1, 0.5, 0), note(64, 1.5, 0.5, 0), note(65, 2, 2, 0)] };
  const { abc, written } = excerptToAbc(ex, C);
  assert.match(abc, /^X:1\nM:4\/4\nL:1\/32\nK:C\n/);
  assert.equal(abc.split("\n")[4], "C8 D4E4 F16 |]");
  assert.deepEqual(written, [0, 1, 2, 3]);
});

test("rests fill gaps and the end of the bar; pickup bars get none", () => {
  const ex = {
    measures: [bar(0, 3, true), bar(3, 3)],
    notes: [note(67, 0, 1, 0), note(72, 3, 1, 1)],
  };
  const body = excerptToAbc(ex, C).abc.split("\n")[4];
  assert.equal(body, "G8 | c8 z16 |]");
  assert.match(excerptToAbc(ex, C).abc, /M:3\/4/);
});

test("notes across a bar line are tied and map to one excerpt note", () => {
  const ex = { measures: [bar(0, 2), bar(2, 2)], notes: [note(60, 1, 2, 0), note(62, 3, 1, 1)] };
  const { abc, written } = excerptToAbc(ex, C);
  assert.equal(abc.split("\n")[4], "z8 C8- | C8 D8 |]");
  assert.deepEqual(written, [0, 0, 1]);
});

test("odd lengths are tied, dotted values stay single", () => {
  const ex = { measures: [bar(0, 4)], notes: [note(60, 0, 1.5, 0), note(62, 1.5, 1.25, 0), note(64, 2.75, 1.25, 0)] };
  const { abc, written } = excerptToAbc(ex, C);
  assert.equal(abc.split("\n")[4], "C12D8-D2E8-E2 |]");
  assert.deepEqual(written, [0, 1, 1, 2, 2]);
});

test("triplets", () => {
  const t = 1 / 3;
  const ex = { measures: [bar(0, 2)], notes: [note(60, 0, t, 0), note(62, t, t, 0), note(64, 2 * t, t, 0), note(65, 1, 1, 0)] };
  assert.equal(excerptToAbc(ex, C).abc.split("\n")[4], "(3C4D4E4 F8 |]");
});

test("key signature, bar-local accidentals and naturals", () => {
  const G = { tonic: 7, mode: "major" };
  const ex = {
    measures: [bar(0, 4), bar(4, 4)],
    // F#4 (in key), F4 (natural), F4 again (still natural in the bar), next bar F#4
    notes: [note(66, 0, 1, 0), note(65, 1, 1, 0), note(65, 2, 2, 0), note(66, 4, 4, 1)],
  };
  const { abc } = excerptToAbc(ex, G);
  assert.match(abc, /K:G\n/);
  assert.equal(abc.split("\n")[4], "F8 =F8 F16 | F32 |]");
  const Bb = excerptToAbc({ measures: [bar(0, 1)], notes: [note(70, 0, 1, 0)] }, { tonic: 5, mode: "major" });
  assert.match(Bb.abc, /K:F\n/);
  assert.equal(Bb.abc.split("\n")[4], "B8 |]"); // B♭ is in the F major signature
  const minor = excerptToAbc({ measures: [bar(0, 1)], notes: [note(69, 0, 1, 0)] }, { tonic: 9, mode: "minor" });
  assert.match(minor.abc, /K:Am\n/);
});

test("low melodies use the bass clef", () => {
  const ex = { measures: [bar(0, 2)], notes: [note(48, 0, 1, 0), note(43, 1, 1, 0)] };
  const { abc } = excerptToAbc(ex, C);
  assert.match(abc, /K:C clef=bass\n/);
  assert.equal(abc.split("\n")[4], "C,8 G,,8 |]");
});
