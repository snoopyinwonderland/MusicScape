import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { nearestSample } from "../src/lib/samples.ts";

test("every note maps to a bundled sample at most one semitone away", () => {
  for (let midi = 21; midi <= 108; midi++) {
    const sample = nearestSample(midi);
    assert.ok(Math.abs(sample - midi) <= 1, `${midi} -> ${sample}`);
    assert.ok(existsSync(new URL(`../public/samples/piano/${sample}.mp3`, import.meta.url)));
  }
  assert.equal(nearestSample(10), 21);
  assert.equal(nearestSample(120), 108);
});
