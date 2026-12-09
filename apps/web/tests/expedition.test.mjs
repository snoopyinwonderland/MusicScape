import test from "node:test";
import assert from "node:assert/strict";
import {
  askedBar, askUrl, barAt, collect, demoFill, EMPTY, isComplete, openBars, parseEvent, playedBar, scenePlace, songTimeline,
} from "../src/lib/expedition.ts";
import { angleMapper, noteSlots, pitchRange, stripBox } from "../src/lib/inkScene.ts";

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

test("notes after a phrase play on in the ending but stay out of the collected phrase", () => {
  const withTail = parseEvent({ ...event, bars: [
    { ...event.bars[0], tail: [[64, 2, 1], [65, 3, 1]] }, event.bars[1], { ...event.bars[2], tail: [[60, 1, 2]] },
  ] });
  const { events, starts, total } = songTimeline(withTail);
  assert.deepEqual(starts, [0, 4, 6]);
  assert.equal(total, 9);
  assert.deepEqual(events.map((e) => e.midi), [60, 62, 64, 65, 64, 65, 67, 60]);
  assert.deepEqual(playedBar(withTail.bars[0]).notes.length, 4);
  assert.deepEqual(withTail.bars[0].notes.length, 2); // the phrase found on the map is unchanged
  assert.equal(playedBar(event.bars[1]), event.bars[1]);
});

test("an ask link carries only the bar", () => {
  const url = askUrl("https://example.test/MusicScape/expedition/?event=t&ask=9#x", 2);
  assert.equal(url, "https://example.test/MusicScape/expedition/?ask=3");
  assert.equal(askedBar("?ask=3", event), 2);
  assert.equal(askedBar("?ask=2", event), null); // a bridge cannot be asked for
});

test("ink scene geometry: ridge fills the middle, the strip floats above it", () => {
  const rect = { x: 0, y: 0, w: 100, h: 100 };
  const y = angleMapper([0, 2, 1], rect);
  assert.equal(y(2), 30);
  assert.equal(y(0), 65);
  assert.equal(y(-50), 100); // far below the ridge: clamped to the bottom
  const strip = stripBox(rect);
  assert.ok(strip.y + strip.h < y(2), "the strip stays in the sky above the highest ridge");
  assert.equal(strip.w, rect.w); // edge to edge, so neighbouring scenes join into one roll
});

test("music-box holes: higher pitch sits higher, longer notes are longer holes", () => {
  assert.deepEqual(pitchRange(event.bars), [60, 67]);
  assert.deepEqual(pitchRange([event.bars[1]]), [61, 68]); // one pitch widened to a fifth around it
  const rect = { x: 0, y: 0, w: 1000, h: 400 };
  const [low, high] = noteSlots(event.bars[0], rect, [60, 67], 0.75);
  assert.ok(high.y < low.y);
  assert.ok(high.x > low.x);
  assert.equal(high.active, true); // playhead three quarters through: the second note
  assert.equal(low.active, false);
  const [half] = noteSlots(event.bars[2], rect, [60, 67], null);
  const [whole] = noteSlots(event.bars[1], rect, [60, 67], null);
  // Each bar fills its scene: a note lasting the whole bar is twice a note lasting half of one.
  assert.ok(Math.abs(whole.w / half.w - 2) < 0.05, `ratio ${whole.w / half.w}`);
});
