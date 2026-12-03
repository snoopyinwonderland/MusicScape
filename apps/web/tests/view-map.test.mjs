import test from "node:test";
import assert from "node:assert/strict";
import { compassLabel, normalizeHeading, ridgePath, windowFromPanorama } from "../src/lib/viewMap.ts";

test("the camera window crosses north from west to east", () => {
  const panorama = Array.from({ length: 720 }, (_, i) => Math.sin(i * Math.PI / 360));
  const window = windowFromPanorama(panorama, 0);
  assert.equal(window.length, 128);
  assert.equal(window[0], 0);
  assert.equal(window.at(-1), 1);
  assert.equal(compassLabel(-45), "북서");
  assert.equal(normalizeHeading(360), 0);
});
test("missing terrain stays missing in the silhouette", () => {
  assert.deepEqual(windowFromPanorama(Array(720).fill(null), 90, 3), [null, null, null]);
  assert.deepEqual(windowFromPanorama(Array(720).fill(3), 90, 3), [.5, .5, .5]);
  assert.equal(ridgePath([null, .5, .7, null, .3]).split("Z").length - 1, 2);
});
