import assert from "node:assert/strict";
import { test } from "node:test";
import { frameRoll } from "../src/lib/sensors.ts";

test("roll uses the displayed axes in portrait and landscape", () => {
  assert.equal(frameRoll(90, 40, 0), 0);
  assert.equal(frameRoll(0, -90, 90), 0);
  assert.equal(frameRoll(0, 90, 270), 0);
  assert.ok(Math.abs(frameRoll(15, -90, 90) + 15) < 1e-8);
  assert.equal(frameRoll(0, 0, 0), null);
  assert.equal(frameRoll(null, 15, 0), null);
});
