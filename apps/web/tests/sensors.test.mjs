import assert from "node:assert/strict";
import { test } from "node:test";
import { frameRoll, watchOrientation } from "../src/lib/sensors.ts";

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
