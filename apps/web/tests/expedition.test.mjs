import test from "node:test";
import assert from "node:assert/strict";
import {
  askedBar, askUrl, barAt, collect, demoFill, EMPTY, isComplete, openBars, parseEvent, scenePlace, songTimeline,
} from "../src/lib/expedition.ts";
import { angleMapper, sampleAt, staffPosition } from "../src/lib/inkScene.ts";

const place = (id) => ({ id, lat: 37.5, lon: 127, heading: 90, score: 0.9, ridge: [1, 2, 1], layers: [[0, 1, 0]] });
const event = parseEvent({
  version: 1, id: "t", title: "T", artist: "", license: "PD", bpm: 100, fov: 60, floor: 0.85,
  bars: [
    { index: 0, start: 0, length: 2, notes: [[60, 0, 1], [62, 1, 1]], required: true, places: [place("1-1"), place("1-2")] },
    { index: 1, start: 16, length: 2, notes: [[64, 0, 2]], required: false, places: [] },
    { index: 2, start: 32, length: 2, notes: [[65, 0, 0.5], [67, 0.5, 0.5]], required: true, places: [place("3-1")] },
  ],
});

test("bars open by collecting; bridges are never required", () => {
  let p = collect(event, EMPTY, 0, "1-2", "나", true, 1000);
  assert.deepEqual([...openBars(event, p)], [0]);
  assert.equal(isComplete(event, p), false);
  assert.equal(collect(event, p, 1, "x", "나", true), p); // bridge: nothing to collect
  assert.equal(collect(event, p, 0, "1-2", "나", true), p); // same person, same place
  p = collect(event, p, 2, "3-1", "도담", false, 2000);
  assert.equal(isComplete(event, p), true);
  assert.equal(p.premiere, 2000);
  assert.equal(scenePlace(event.bars[0], p).id, "1-2"); // the scene shows where it was found
});

test("late finders join the encore instead of missing the ending", () => {
  const done = demoFill(event, EMPTY);
  assert.equal(isComplete(event, done), true);
  const late = collect(event, done, 0, "1-2", "늦은 팬", true, 5000);
  assert.equal(late.finds.at(-1).encore, true);
  assert.equal(late.premiere, done.premiere);
});

test("the song timeline runs through every bar, bridges included", () => {
  const { events, starts, total } = songTimeline(event);
  assert.deepEqual(starts, [0, 2, 4]);
  assert.equal(total, 5);
  assert.equal(events.length, 5);
  assert.deepEqual(barAt(starts, total, 3), { bar: 1, within: 0.5 });
  assert.deepEqual(barAt(starts, total, 4.5), { bar: 2, within: 0.5 });
});

test("an ask link carries only the bar", () => {
  const url = askUrl("https://example.test/MusicScape/expedition/?event=t&ask=9#x", 2);
  assert.equal(url, "https://example.test/MusicScape/expedition/?ask=3");
  assert.equal(askedBar("?ask=3", event), 2);
  assert.equal(askedBar("?ask=2", event), null); // a bridge cannot be asked for
});

test("ink scene geometry: ridge fills the middle, notes sit on a staff", () => {
  const y = angleMapper([0, 2, 1], { x: 0, y: 0, w: 100, h: 100 });
  assert.equal(y(2), 30);
  assert.equal(y(0), 65);
  assert.equal(y(-50), 100); // far below the ridge: clamped to the bottom
  assert.equal(sampleAt([0, null, 4], 0.5), 2);
  assert.equal(staffPosition(60, 60), 4);
  assert.equal(staffPosition(72, 60), 11);
  assert.equal(staffPosition(30, 60), -3);
});
