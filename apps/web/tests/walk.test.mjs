import test from "node:test";
import assert from "node:assert/strict";
import {
  collections, facesPhrase, joinedEvents, lookBar, lookPlace, lookRidge, parseWalk, poseAt, stopBetween, turnBetween,
} from "../src/lib/walk.ts";
import { buildingTops } from "../src/lib/inkScene.ts";

const place = (heading) => ({ id: "p", lat: 37.57, lon: 126.977, heading, score: 0.8, ridge: [1, 2, 3], layers: [[1, 1, 1]], label: "광장" });
const bar = (index, notes) => ({ index, start: index * 10, length: notes.length, notes, required: true, places: [place(90)] });
// A skyline that rises evenly with the bearing: 0° at north, 359° just west of north.
const look = Array.from({ length: 180 }, (_, i) => i * 2);
const spot = (id, at, song, index, heading = 90) => ({
  id, at, song, look, bar: { ...bar(index, [[60, 0, 1], [62, 1, 1], [64, 2, 2]]), places: [place(heading)] },
});
const walk = {
  version: 1, id: "test", name: "시험 길", bpm: 80, fov: 60, eye_height: 1.6, floor: 0.8, look_step: 2, length_m: 300,
  route: [[37.570, 126.977], [37.572, 126.977]],
  spots: [spot("a", 50, "ode", 3), spot("b", 120, "danny", 1), spot("c", 200, "ode", 0)],
  songs: [{ id: "ode", ko: "환희의 송가", title: "Ode to Joy", composer: "베토벤" },
    { id: "danny", ko: "대니 보이", title: "Londonderry Air", composer: "아일랜드 민요" }],
};

test("parseWalk rejects files without a route", () => {
  assert.equal(parseWalk({ ...walk, route: [[37.57, 126.97]] }), null);
  assert.equal(parseWalk(walk), walk);
});

test("poseAt follows the street and faces along it", () => {
  const start = poseAt(walk.route, 0);
  assert.deepEqual([start.lat, start.lon], walk.route[0]);
  assert.ok(start.bearing < 1e-6 || start.bearing > 359.99, "north");
  const half = poseAt(walk.route, 111);
  assert.ok(Math.abs(half.lat - 37.571) < 1e-6);
  const past = poseAt(walk.route, 10_000);
  assert.deepEqual([past.lat, past.lon], walk.route[1]);
  const east = poseAt([[37.57, 126.977], [37.57, 126.978]], 10);
  assert.ok(Math.abs(east.bearing - 90) < 1e-6);
});

test("turnBetween takes the short way round", () => {
  assert.equal(turnBetween(350, 10), 20);
  assert.equal(turnBetween(10, 350), -20);
  assert.equal(turnBetween(0, 180), 180);
});

test("stopBetween finds the next unvisited stop in the step just walked", () => {
  assert.equal(stopBetween(walk.spots, 40, 60, new Set())?.id, "a");
  assert.equal(stopBetween(walk.spots, 50, 60, new Set()), null, "already standing on it");
  assert.equal(stopBetween(walk.spots, 40, 130, new Set(["a"]))?.id, "b");
});

test("lookRidge cuts the view around the heading, across north", () => {
  const ridge = lookRidge(look, 2, 90, 8, 60);
  assert.equal(ridge.length, 8);
  assert.ok(ridge[0] < 90 && ridge[7] > 90 && ridge.every((v, i) => i === 0 || v > ridge[i - 1]));
  const north = lookRidge(look, 2, 0, 8, 60);
  assert.ok(north[0] > 300 && north[7] < 60, "left of north wraps to the west");
});

test("facing the stop's heading hears its phrase; other headings play their own skyline", () => {
  const s = walk.spots[0];
  assert.ok(facesPhrase(s, 95));
  assert.ok(!facesPhrase(s, 110));
  const other = lookBar(s, 180, 60, 2, { tonic: 0, mode: "major" });
  assert.ok(other.notes.length > 1);
  const pitches = other.notes.map(([m]) => m);
  assert.ok(pitches.every((m, i) => i === 0 || m >= pitches[i - 1]), "a rising skyline rises");
  const p = lookPlace(s, 180, 60, 2);
  assert.equal(p.heading, 180);
  assert.equal(p.ridge.length, 128);
  assert.deepEqual(p.layers, []);
});

test("collections group a song's phrases in song order and joinedEvents plays them in a row", () => {
  const box = collections(walk, ["a", "b", "c", "a", "gone"]);
  assert.deepEqual(box.map((c) => [c.song.id, c.bars.map((b) => b.index), c.total]), [["ode", [0, 3], 2], ["danny", [1], 1]]);
  const events = joinedEvents(box[0].bars, 1);
  assert.deepEqual(events.map((e) => e.start), [0, 1, 2, 5, 6, 7]);
  assert.ok(events.every((e) => e.x > 0 && e.x < 1));
});

test("buildingTops keeps only roofs that stand above the land", () => {
  assert.deepEqual(buildingTops([5, 10, null, 3], [[4, 4, 4, 2.5], [5, 6, 1, null]]), [null, 10, null, null]);
  assert.deepEqual(buildingTops([5, 6], []), [5, 6]);
});
