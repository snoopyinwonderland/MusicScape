import test from "node:test";
import assert from "node:assert/strict";
import {
  canStand, collections, distanceM, facesPhrase, FRIENDS, hint, knownCollected, parseFriend, isWall, joinedEvents, joinedSpans, landmarkNear, lookRidge, moreHidden, moveBy, nearestView,
  parseWalk, parseWalkIndex, poseAt, projectAlong, skylineBar, skylinePlace, spanPlayhead, spotInEarshot, stopBetween, turnBetween,
  forkBetween, forksOn, forkWays, lineLength, nearestLine, stickAt, stickAxis, walkLines,
  routeBetween, routeLength, runOn,
} from "../src/lib/walk.ts";
import { LINES, pickLine } from "../src/lib/walkLines.ts";
import { buildingBlocks, buildingTops } from "../src/lib/inkScene.ts";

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
  // Two open points on the line and one wall 12 m east of the first.
  views: [[37.570, 126.977, look], [37.57015, 126.977, look], [37.570, 126.97714, null]],
  landmarks: [{ name: "광장", lat: 37.5701, lon: 126.977 }],
  songs: [{ id: "ode", ko: "환희의 송가", title: "Ode to Joy", composer: "베토벤" },
    { id: "danny", ko: "대니 보이", title: "Londonderry Air", composer: "아일랜드 민요" }],
};

test("parseWalk rejects files without a route and fills missing lists", () => {
  assert.equal(parseWalk({ ...walk, route: [[37.57, 126.97]] }), null);
  const parsed = parseWalk(walk);
  assert.deepEqual({ ...parsed, spots: [] }, { ...walk, spots: [] });
  // Phrases are steadied: the middle note becomes an eighth, the rhythm stays.
  assert.deepEqual(parsed.spots[0].bar.notes, [[60, 0, 0.5], [62, 0.5, 0.5], [64, 1, 1]]);
  assert.equal(walk.spots[0].bar.notes[0][2], 1, "the file's bar is left alone");
  const old = parseWalk({ ...walk, views: undefined, landmarks: undefined });
  assert.deepEqual([old.views, old.landmarks], [[], []]);
});

test("moveBy walks the given meters towards the heading", () => {
  const start = { lat: 37.57, lon: 126.977 };
  const north = moveBy(start.lat, start.lon, 0, 10);
  assert.ok(Math.abs(distanceM(start, north) - 10) < 0.01 && north.lat > start.lat);
  const back = moveBy(start.lat, start.lon, 90, -10);
  assert.ok(back.lon < start.lon && Math.abs(back.lat - start.lat) < 1e-12);
});

test("the walker stands only near an open grid point", () => {
  assert.ok(canStand(walk, 37.57005, 126.977));
  assert.ok(!canStand(walk, 37.570, 126.97712), "inside the building");
  assert.ok(!canStand(walk, 37.5705, 126.977), "off the grid");
  assert.equal(nearestView(walk, 37.57013, 126.977).index, 1);
});

test("a stop is heard within earshot, a landmark named when close", () => {
  // Stop places sit at 37.57, 126.977 in this fixture.
  assert.equal(spotInEarshot(walk, 37.57010, 126.977)?.id, "a");
  assert.equal(spotInEarshot(walk, 37.5705, 126.977), null);
  assert.equal(landmarkNear(walk, 37.5701, 126.9771), "광장");
  assert.equal(landmarkNear(walk, 37.575, 126.977), null);
});

test("projectAlong finds how far along the street a point is", () => {
  const p = projectAlong(walk.route, 37.571, 126.9771);
  assert.ok(Math.abs(p.at - 111) < 0.5);
  assert.ok(Math.abs(p.off - 8.8) < 0.5);
});

test("hints say which way to turn", () => {
  assert.equal(hint(90, 95), "여기! 이 방향이야.");
  assert.match(hint(90, 110), /오른쪽/);
  assert.match(hint(90, 10), /왼쪽에서/);
  assert.match(hint(0, 200), /뒤쪽/);
});

test("a view filled by a near wall has nothing to sing", () => {
  assert.ok(isWall([40, 41, null, 39]));
  assert.ok(!isWall([5, 40, 12]));
});

test("pickLine never repeats the last line", () => {
  for (const kind of Object.keys(LINES)) {
    const pool = LINES[kind];
    if (pool.length < 2) continue;
    assert.notEqual(pickLine(kind, pool[0], () => 0), pool[0]);
  }
  assert.equal(pickLine("end", LINES.end[0]), LINES.end[0], "a single line may repeat");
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

// A walk with a branch: north 222 m along the main street, and a branch leaving it 111 m along,
// eastwards (about 176 m).
const branched = {
  ...walk, route: walk.route,
  lines: [{ name: "큰길", route: walk.route }, { name: "옆길", route: [[37.571, 126.977], [37.571, 126.979]], from: { line: 0, at: 111 } }],
  spots: [spot("a", 50, "ode", 3), { ...spot("b", 50, "danny", 1), line: 1 }],
};

test("parseWalk keeps branches that start on an earlier line, and drops broken ones", () => {
  const parsed = parseWalk(branched);
  assert.deepEqual(walkLines(parsed).map((l) => l.name), ["큰길", "옆길"]);
  assert.equal(parsed.spots.length, 2);
  const broken = parseWalk({ ...branched, lines: [branched.lines[0], { ...branched.lines[1], from: { line: 1, at: 0 } }] });
  assert.equal(broken.lines, undefined);
  assert.deepEqual(walkLines(broken), [{ name: "시험 길", route: walk.route }], "the main street only");
  assert.deepEqual(broken.spots.map((s) => s.id), ["a"], "a stop on a dropped branch goes too");
});

test("a run to a tapped stop follows the streets through the junction", () => {
  // Main street; branch 1 leaves it at 111 m; branch 2 leaves branch 1 at 40 m.
  const lines = [
    { name: "main", route: walk.route },
    { name: "b1", route: [[37.571, 126.977], [37.571, 126.979]], from: { line: 0, at: 111 } },
    { name: "b2", route: [[37.571, 126.9775], [37.572, 126.9775]], from: { line: 1, at: 40 } },
  ];
  assert.deepEqual(routeBetween(lines, { line: 0, at: 20 }, { line: 0, at: 80 }), [{ line: 0, from: 20, to: 80 }]);
  assert.deepEqual(routeBetween(lines, { line: 0, at: 80 }, { line: 0, at: 20 }), [{ line: 0, from: 80, to: 20 }], "back along it");
  assert.deepEqual(routeBetween(lines, { line: 0, at: 300 }, { line: 1, at: 50 }),
    [{ line: 0, from: 300, to: 111 }, { line: 1, from: 0, to: 50 }], "back to the junction, into the branch");
  assert.deepEqual(routeBetween(lines, { line: 2, at: 30 }, { line: 0, at: 0 }),
    [{ line: 2, from: 30, to: 0 }, { line: 1, from: 40, to: 0 }, { line: 0, from: 111, to: 0 }], "up two branches");
  assert.deepEqual(routeBetween(lines, { line: 0, at: 10 }, { line: 2, at: 25 }),
    [{ line: 0, from: 10, to: 111 }, { line: 1, from: 0, to: 40 }, { line: 2, from: 0, to: 25 }], "down two branches");
  assert.deepEqual(routeBetween(lines, { line: 1, at: 90 }, { line: 2, at: 5 }),
    [{ line: 1, from: 90, to: 40 }, { line: 2, from: 0, to: 5 }], "a sibling's branch: no detour to the main street");
  assert.deepEqual(routeBetween(lines, { line: 1, at: 50 }, { line: 1, at: 50 }), [], "already there");
  assert.equal(routeLength(routeBetween(lines, { line: 0, at: 300 }, { line: 1, at: 50 })), 239);
});

test("running on along a route crosses from leg to leg and stops at its end", () => {
  const legs = [{ line: 0, from: 300, to: 111 }, { line: 1, from: 0, to: 50 }];
  assert.deepEqual(runOn(legs, 0).at, 300);
  const back = runOn(legs, 89);
  assert.deepEqual([back.line, back.at, back.backwards, back.legs.length], [0, 211, true, 2]);
  const turned = runOn(legs, 199);
  assert.deepEqual([turned.line, turned.at, turned.backwards, turned.legs], [1, 10, false, [{ line: 1, from: 10, to: 50 }]]);
  assert.deepEqual(runOn(legs, 1000), { legs: [], line: 1, at: 50, backwards: false }, "arrived");
});

test("stops and forks belong to their own line", () => {
  const lines = walkLines(branched);
  assert.equal(stopBetween(branched.spots, 40, 60, new Set())?.id, "a");
  assert.equal(stopBetween(branched.spots, 40, 60, new Set(), 1)?.id, "b");
  assert.deepEqual(forksOn(lines, 0), [{ line: 0, at: 111, branch: 1 }]);
  assert.deepEqual(forksOn(lines, 1), []);
  assert.deepEqual(forkBetween(lines, 0, 100, 120, new Set()), { line: 0, at: 111, branch: 1 });
  assert.equal(forkBetween(lines, 0, 100, 120, new Set([1])), null, "already passed");
  assert.equal(forkBetween(lines, 0, 111, 120, new Set()), null, "standing on it");
  assert.ok(Math.abs(lineLength(lines[1]) - 176) < 2);
});

test("at a fork, keep north along the street or turn right into the branch", () => {
  const lines = walkLines(branched);
  const ways = forkWays(lines, { line: 0, at: 111, branch: 1 }, 0);
  assert.deepEqual(ways.map((w) => [w.line, w.at, w.label]), [[0, 111, "↑ 큰길"], [1, 0, "→ 옆길"]]);
  // A branch at the very end of the street leaves only the branch.
  assert.deepEqual(forkWays(lines, { line: 0, at: lineLength(lines[0]), branch: 1 }, 0).map((w) => w.line), [1]);
});

test("nearestLine finds the street the walker is on, keeping the preferred one at a junction", () => {
  const lines = walkLines(branched);
  const onBranch = nearestLine(lines, 37.5711, 126.978);
  assert.equal(onBranch.line, 1);
  assert.ok(Math.abs(onBranch.at - 88) < 2);
  assert.equal(nearestLine(lines, 37.571, 126.977).line, 0);
  assert.equal(nearestLine(lines, 37.571, 126.977, 1).line, 1);
});

test("the stick is still near its centre, gentle for a small push and full at the rim", () => {
  assert.equal(stickAxis(0.1), 0);
  assert.equal(stickAxis(1), 1);
  assert.equal(stickAxis(-1.5), -1);
  assert.ok(stickAxis(0.4) > 0 && stickAxis(0.4) < 0.4 - 0.12);
  assert.deepEqual(stickAt(30, 0, 60), { x: 0.5, y: 0 });
  const rim = stickAt(300, 400, 50);
  assert.ok(Math.abs(Math.hypot(rim.x, rim.y) - 1) < 1e-9 && Math.abs(rim.x - 0.6) < 1e-9);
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
  const other = skylineBar(s.look, 2, 180, 60, { tonic: 0, mode: "major" });
  assert.ok(other.notes.length > 1);
  const pitches = other.notes.map(([m]) => m);
  assert.ok(pitches.every((m, i) => i === 0 || m >= pitches[i - 1]), "a rising skyline rises");
  const p = skylinePlace(s.look, 2, 180, 60, { lat: 37.57, lon: 126.977 });
  assert.equal(p.heading, 180);
  assert.equal(p.ridge.length, 128);
  // Without the land, the skyline is its own layer: nothing counts as a building.
  assert.deepEqual(p.layers, [p.ridge]);
  assert.ok(buildingTops(p.ridge, p.layers).every((v) => v === null));
  // With the land 5° lower everywhere, every column is a building standing on it.
  const land = s.look.map((v) => v - 5);
  const city = skylinePlace(s.look, 2, 180, 60, { lat: 37.57, lon: 126.977 }, land);
  assert.ok(buildingTops(city.ridge, city.layers).every((v) => v !== null));
});

test("collections group a song's phrases in song order and joinedEvents plays them in a row", () => {
  const box = collections(walk, ["a", "b", "c", "a", "gone"]);
  assert.deepEqual(box.map((c) => [c.song.id, c.bars.map((b) => b.index), c.total]), [["ode", [0, 3], 2], ["danny", [1], 1]]);
  const events = joinedEvents(box[0].bars, 1);
  assert.deepEqual(events.map((e) => e.start), [0, 1, 2, 5, 6, 7]);
  assert.ok(events.every((e) => e.x > 0 && e.x < 1));
});

test("moreHidden marks a song hidden in several places, and says nothing for one", () => {
  assert.equal(moreHidden(1, 1), "");
  assert.equal(moreHidden(1, 3), "●○○ 같은 곡이 2곳 더 숨어 있어요");
  assert.equal(moreHidden(2, 2), "●● 다 모았어요");
});

test("joinedSpans tells which phrase the joined playhead is in, and spanPlayhead its own position", () => {
  const box = collections(walk, ["a", "c"]);
  const spans = joinedSpans(box[0].bars, 1);
  assert.deepEqual(spans, [[0, 4 / 9], [5 / 9, 1]]);
  assert.equal(spanPlayhead(spans[0], 2 / 9), 0.5);
  assert.equal(spanPlayhead(spans[1], 2 / 9), null);
  assert.equal(spanPlayhead(spans[0], 4.5 / 9), null); // the breath between phrases
  assert.ok(Math.abs(spanPlayhead(spans[1], 7 / 9) - 0.5) < 1e-9);
  assert.equal(spanPlayhead(spans[0], null), null);
});

test("buildingTops keeps only roofs that stand above the land", () => {
  assert.deepEqual(buildingTops([5, 10, null, 3], [[4, 4, 4, 2.5], [5, 6, 1, null]]), [null, 10, null, null]);
  assert.deepEqual(buildingTops([5, 6], []), [5, 6]);
});

test("the walk list keeps only well-formed entries", () => {
  const walks = parseWalkIndex({ version: 1, walks: [
    { id: "gwanghwamun", city: "서울", name: "광화문", length_m: 1119, stops: 7 },
    { id: "../evil", city: "x", name: "x" },
    { id: "tokyo", city: "도쿄" },
  ] });
  assert.deepEqual(walks.map((w) => w.id), ["gwanghwamun"]);
  assert.deepEqual(parseWalkIndex({ version: 2, walks: [] }), []);
  assert.deepEqual(parseWalkIndex(null), []);
});

test("buildings become blocks: flat roofs, walls between columns, a gap ends a block", () => {
  const rect = { x: 0, y: 0, w: 40, h: 100 };
  const y = (a) => 100 - a; // one pixel per degree
  // Columns 10 px apart: two roofs within a pixel share one block; a jump, a gap, a lone column.
  const blocks = buildingBlocks([30, 30.5, 50, null, 20], rect, y, 1);
  assert.deepEqual(blocks, [
    { x0: 0, x1: 15, top: 69.5 }, // clipped at the left edge, the higher roof wins
    { x0: 15, x1: 25, top: 50 },
    { x0: 35, x1: 40, top: 80 },
  ]);
  assert.deepEqual(buildingBlocks([null, null], rect, y), []);
});

test("parseFriend keeps a stored friend and falls back to the country mouse", () => {
  assert.equal(parseFriend("mouse"), "mouse");
  assert.equal(parseFriend("squirrel"), "squirrel");
  for (const bad of [null, undefined, "", "cat", 3]) assert.equal(parseFriend(bad), "mouse");
  assert.deepEqual(Object.keys(FRIENDS), ["squirrel", "mouse"]);
  assert.equal(FRIENDS.mouse, "시골 쥐", "the country mouse of the fable, come down from the hills");
});

test("knownCollected forgets ids a rebuilt walk no longer has", () => {
  // "a" twice, "old-3" from a walk built before ids named their phrase.
  assert.deepEqual(knownCollected(walk, ["a", "old-3", "c", "a"]), ["a", "c"]);
  assert.deepEqual(knownCollected(walk, []), []);
});
