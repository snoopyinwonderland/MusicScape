import assert from "node:assert/strict";
import { test } from "node:test";
import { albumOrientation, frameRoll, rollWithTurn, watchOrientation } from "../src/lib/sensors.ts";

test("an album photo takes the phone's heading but not its tilt", () => {
  // Phone lying almost flat, tipped sideways: a roll near -90° would turn the photo.
  const live = { heading_deg: 120, heading_accuracy_deg: 10, pitch_deg: -85, roll_deg: frameRoll(5, 20, 0) };
  assert.ok(Math.abs(live.roll_deg) > 45);
  assert.deepEqual(albumOrientation(live), { heading_deg: 120, heading_accuracy_deg: 10, pitch_deg: null, roll_deg: null });
});

test("a manual clockwise turn becomes a negative roll on top of the sensor's", () => {
  assert.equal(rollWithTurn(null, 0), null);
  assert.equal(rollWithTurn(3, 0), 3);
  assert.equal(rollWithTurn(null, 1), -90);
  assert.equal(Math.abs(rollWithTurn(null, 2)), 180);
  assert.equal(rollWithTurn(null, 3), 90);
  assert.equal(rollWithTurn(2, 1), -88);
  assert.equal(rollWithTurn(null, 4), null);
});

test("roll uses the displayed axes in portrait and landscape", () => {
  assert.equal(frameRoll(90, 40, 0), 0);
  assert.equal(frameRoll(0, -90, 90), 0);
  assert.equal(frameRoll(0, 90, 270), 0);
  assert.ok(Math.abs(frameRoll(15, -90, 90) + 15) < 1e-8);
  assert.equal(frameRoll(0, 0, 0), null);
  assert.equal(frameRoll(null, 15, 0), null);
});

test("iOS compass accuracy belongs to its heading and invalid accuracy stays unknown", () => {
  const win = new EventTarget();
  win.DeviceOrientationEvent = Event;
  win.screen = { orientation: { angle: 0 } };
  globalThis.window = win;
  const samples = [];
  const stop = watchOrientation(o => samples.push(o));
  try {
    for (const accuracy of [4.5, -1, undefined]) {
      win.dispatchEvent(Object.assign(new Event("deviceorientation"), {
        webkitCompassHeading: 18, webkitCompassAccuracy: accuracy, beta: 90, gamma: 0,
      }));
    }
    assert.deepEqual(samples.map(s => [s.heading_deg, s.heading_accuracy_deg]), [
      [18, 4.5], [18, null], [18, null],
    ]);
  } finally {
    stop();
    delete globalThis.window;
  }
});
