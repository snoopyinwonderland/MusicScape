import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { INSTRUMENTS, nearestSample, octaveShiftFor } from "../src/lib/samples.ts";

for (const [instrument, bank] of Object.entries(INSTRUMENTS)) {
  test(`${instrument}: every note in range maps to a bundled sample ≤ 1 semitone away`, () => {
    for (let midi = bank.low; midi <= bank.high; midi++) {
      const sample = nearestSample(midi, instrument);
      assert.ok(Math.abs(sample - midi) <= 1, `${midi} -> ${sample}`);
      const file = new URL(`../public/samples/${instrument}/${sample}.mp3`, import.meta.url);
      assert.ok(existsSync(file), `missing ${instrument}/${sample}.mp3`);
    }
    assert.equal(nearestSample(0, instrument), bank.low);
    assert.equal(nearestSample(127, instrument), bank.high);
  });
}

test("melodies move by octaves into each instrument's range", () => {
  const skyline = [60, 64, 67, 72, 76, 79, 84]; // C4–C6, as the skyline mapping produces
  assert.equal(octaveShiftFor(skyline, "piano"), 0);
  assert.equal(octaveShiftFor(skyline, "cello"), -12);
  assert.equal(octaveShiftFor(skyline, "music_box"), 12);
  assert.equal(octaveShiftFor([], "cello"), 0);
});
