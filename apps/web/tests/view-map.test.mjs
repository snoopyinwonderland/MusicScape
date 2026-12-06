import test from "node:test";
import assert from "node:assert/strict";
import { compassLabel, facesPhoto, normalizeHeading, ridgeLine, ridgePath, stretch, windowFromPanorama } from "../src/lib/viewMap.ts";
import { parseMapStart, photoMapStart } from "../src/lib/mapStart.ts";

test("'지도 결과와 비교' hands over the photo's whole view and asks /map to compute it", () => {
  const conditions = { hfov_deg: 51.9, eye_height: { value_m: 12, source: "photo", fit_by_height: {} }, visibility_km: 20 };
  const start = photoMapStart({ lat: 37.5, lon: 127, heading_deg: 120.4 }, conditions, [0.2, null, 0.5], true);
  assert.equal(start.autoCompare, true);
  assert.deepEqual(start.photo, { heading: 120.4, hfov: 51.9, samples: [0.2, null, 0.5], eyeHeightM: 12, eyeHeightChosen: true, visibilityKm: 20 });
  assert.equal(parseMapStart(JSON.parse(JSON.stringify(start))).autoCompare, true);
  // Without a heading there is no view to compute: only the place goes over.
  const placeOnly = photoMapStart({ lat: 37.5, lon: 127, heading_deg: null }, conditions, [0.2, 0.5], true);
  assert.equal(placeOnly.photo, null);
  assert.equal(placeOnly.autoCompare, false);
  assert.equal(parseMapStart({ lat: 37.5, lon: 127, autoCompare: true }).autoCompare, false);
});
import { choicesFor, requestSettings } from "../src/lib/conditions.ts";

test("a narrower photo field of view takes a narrower slice of the panorama", () => {
  // A step up east of 110°: a 60° window centred on 90° reaches ~120° and sees it; a 40° one (to ~110°) is flat.
  const step = Array.from({ length: 720 }, (_, i) => (i / 2 > 110 ? 1 : 0));
  assert.equal(windowFromPanorama(step, 90, 128, 60).at(-1), 1);
  assert.equal(windowFromPanorama(step, 90, 128, 40).at(-1), 0.5);
});

test("photo contour is stretched and drawn as broken lines", () => {
  assert.deepEqual(stretch([0.2, null, 0.6]), [0, null, 1]);
  assert.deepEqual(stretch([null]), [null]);
  assert.equal(ridgeLine([0.5, 0.5, null, 1]).match(/M/g).length, 2);
  assert.ok(facesPhoto(123, 123.4));
  assert.ok(facesPhoto(0, 359.6));
  assert.ok(!facesPhoto(130, 123.4));
});

test("the photo hand-off keeps only sane values", () => {
  const photo = { heading: 120.4, hfov: 51.9, eyeHeightM: 12, eyeHeightChosen: true, visibilityKm: 20, samples: [0.1, null, 0.4] };
  assert.deepEqual(parseMapStart({ lat: 37.5, lon: 127, heading: 120.4, photo }).photo, photo);
  assert.equal(parseMapStart({ lat: 37.5, lon: 127, heading: null, photo: { ...photo, samples: [2, 0] } }).photo, null);
  assert.equal(parseMapStart({ lat: 37.5, lon: 127, photo: { ...photo, hfov: 200 } }).photo, null);
  assert.equal(parseMapStart({ lat: "x", lon: 127 }), null);
});

test("map controls reproduce the photo's conditions", () => {
  assert.deepEqual(requestSettings(choicesFor(12, true, 20)), { eye_height_m: 12, visibility_km: 20 });
  assert.deepEqual(requestSettings(choicesFor(1.6, false, null)), {});
  assert.deepEqual(requestSettings(choicesFor(7.3, false, 13)), { visibility_km: 13 });
});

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
