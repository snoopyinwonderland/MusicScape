// Hearing a stop vs standing at it, the run that ends on it, and the music box across rebuilds.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  approach, AT_SPOT_M, bestSpot, HEAR_M, lookHere, moveBy, nearestView, parseWalk, runSeconds, spotHere,
  spotInEarshot, withCollected,
} from "../src/lib/walk.ts";

const WALKS = JSON.parse(readFileSync(new URL("../public/walk/index.json", import.meta.url), "utf8"));
const ids = (Array.isArray(WALKS) ? WALKS : WALKS.walks ?? []).map((w) => w.id);
const load = (id) => parseWalk(JSON.parse(readFileSync(new URL(`../public/walk/${id}.json`, import.meta.url), "utf8")));

test("every published walk is checked", () => {
  assert.ok(ids.length >= 6, `walks: ${ids.join(", ")}`);
});

test("standing at a stop, the skyline drawn is the stop's own", () => {
  // Also by a junction, where another grid point can be nearer than the stop's (6 m in Shanghai).
  for (const id of ids) {
    const walk = load(id);
    for (const s of walk.spots) {
      const p = s.bar.places[0];
      assert.ok(nearestView(walk, p.lat, p.lon).distance < 1, `${s.id}: no grid point on the stop`);
      for (const bearing of [0, 90, 180, 270]) {
        const edge = moveBy(p.lat, p.lon, bearing, AT_SPOT_M - 0.1);
        if (spotHere(walk, edge.lat, edge.lon)?.id !== s.id) continue; // another stop is nearer
        assert.equal(lookHere(walk, edge.lat, edge.lon).look, s.look, `${s.id}: ${bearing}°`);
      }
    }
  }
});

test("away from stops the nearest grid point's skyline is drawn", () => {
  const walk = load("gwanghwamun");
  const [lat, lon, look] = walk.views.find(([la, lo, lk]) => lk && !spotInEarshot(walk, la, lo));
  assert.equal(lookHere(walk, lat, lon).look, look);
});

test("across the street a stop is heard but not stood at", () => {
  const walk = load("gwanghwamun");
  const s = walk.spots[0];
  const p = s.bar.places[0];
  const across = moveBy(p.lat, p.lon, p.heading + 90, 12);
  assert.equal(spotInEarshot(walk, across.lat, across.lon)?.id, s.id);
  assert.equal(spotHere(walk, across.lat, across.lon), null);
  assert.equal(spotHere(walk, p.lat, p.lon)?.id, s.id);
  assert.ok(AT_SPOT_M < HEAR_M);
});

test("the walker is told which way to walk to a stop", () => {
  const here = { lat: 37.57, lon: 126.977 };
  const north = moveBy(here.lat, here.lon, 0, 12);
  assert.match(approach(0, here, north, "en"), /ahead/);
  assert.match(approach(180, here, north, "en"), /back/);
  assert.match(approach(270, here, north, "en"), /to the right/);
  assert.match(approach(90, here, north, "en"), /to the left/);
  assert.match(approach(0, here, north, "ko"), /앞쪽/);
});

test("a run takes the streets' way and at least the walk straight over", () => {
  // 48 m/s along, 9 m/s across, a far run sped up to about 10 s.
  assert.equal(runSeconds(480, 0, 48, 9, 10), 10);
  assert.equal(runSeconds(4800, 0, 48, 9, 10), 10);
  assert.equal(runSeconds(0, 12, 48, 9, 10), 12 / 9);
  assert.equal(runSeconds(0, 0.5, 48, 9, 10), 0.4);
  assert.ok(runSeconds(24, 12, 48, 9, 10) >= 12 / 9);
});

test("collecting keeps the stored ids this build of the walk does not show", () => {
  assert.deepEqual(withCollected(["old-stop", "a"], "b"), ["old-stop", "a", "b"]);
  assert.deepEqual(withCollected(["a", "a"], "a"), ["a"]);
});

test("a collected song's card is its best-fitting phrase", () => {
  const spots = [
    { id: "s1", song: "x", at: 0, bar: { index: 0, places: [{ score: 0.9 }] } },
    { id: "s2", song: "x", at: 9, bar: { index: 3, places: [{ score: 0.95 }] } },
    { id: "s3", song: "y", at: 5, bar: { index: 3, places: [{ score: 0.99 }] } },
  ];
  const walk = { spots };
  const c = { song: { id: "x" }, bars: [spots[0].bar, spots[1].bar], total: 2 };
  assert.equal(bestSpot(walk, c).id, "s2");
  assert.equal(bestSpot(walk, { ...c, bars: [spots[0].bar] }).id, "s1");
});
