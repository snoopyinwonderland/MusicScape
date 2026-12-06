import assert from "node:assert/strict";
import { test } from "node:test";
import { choicesKey, consentKey, defaults, historyKey, readChoices, recordConditions, requestSettings } from "../src/lib/conditions.ts";

test("ground and blank visibility use API defaults; floors and direct entries respect API bounds", () => {
  assert.deepEqual(requestSettings(defaults), {});
  const floor = { ...defaults, eye: "floor", height: "10", visibility: "8" };
  assert.deepEqual(requestSettings(floor), { eye_height_m: 31.6, visibility_km: 8 });
  for (const height of ["", "0", "1.2", "333", "NaN"]) {
    assert.equal(requestSettings({ ...floor, height }), null);
  }
  const direct = { ...defaults, eye: "custom", height: "1000", visibility: "custom", distance: "0.5" };
  assert.deepEqual(requestSettings(direct), { eye_height_m: 1000, visibility_km: 0.5 });
  assert.equal(requestSettings({ ...direct, height: "1000.1" }), null);
  assert.equal(requestSettings({ ...direct, distance: "201" }), null);
});

test("only opted-in results are kept, with rounded coordinates and a 20-entry limit", () => {
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const point = { lat: 37.12349, lon: -126.98789, raw: "unused shutter metadata" };
  recordConditions(storage, point, {});
  assert.equal(store.size, 0);
  storage.setItem(choicesKey, JSON.stringify({ ...defaults, visibility: "8" }));
  assert.deepEqual(readChoices(storage), defaults);
  storage.setItem(consentKey, "1");
  assert.equal(readChoices(storage).visibility, "8");
  for (let i = 0; i < 24; i++) recordConditions(storage, point, { max_distance_m: 500 + i });
  const history = JSON.parse(storage.getItem(historyKey));
  assert.equal(history.length, 20);
  assert.deepEqual(history[0], { lat: 37.123, lon: -126.988, conditions: { max_distance_m: 523 } });
  assert.equal(history.at(-1).conditions.max_distance_m, 504);
});
