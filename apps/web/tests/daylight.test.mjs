import test from "node:test";
import assert from "node:assert/strict";
import { lighting, sunPosition } from "../src/lib/daylight.ts";
import { blockWindows } from "../src/lib/inkScene.ts";

const SEOUL = [37.5759, 126.9768];

test("the winter-solstice noon sun over Seoul stands low in the south", () => {
  // Solar noon in Seoul is about 12:30 KST (03:30 UTC); 90 − 37.6 − 23.4 ≈ 29°.
  const sun = sunPosition(new Date("2026-12-21T03:30:00Z"), ...SEOUL);
  assert.ok(Math.abs(sun.altitude - 29) < 1.5, `altitude ${sun.altitude}`);
  assert.ok(Math.abs(sun.azimuth - 180) < 8, `azimuth ${sun.azimuth}`);
});

test("the sun rises in the south-east in winter and is down at midnight", () => {
  // Sunrise in Seoul on 21 Dec is about 07:44 KST (22:44 UTC the day before), azimuth about 120°.
  const rise = sunPosition(new Date("2026-12-20T22:44:00Z"), ...SEOUL);
  assert.ok(Math.abs(rise.altitude) < 1.5, `altitude ${rise.altitude}`);
  assert.ok(Math.abs(rise.azimuth - 120) < 5, `azimuth ${rise.azimuth}`);
  assert.ok(sunPosition(new Date("2026-12-21T15:00:00Z"), ...SEOUL).altitude < -60);
});

test("the sky deepens and more windows light as the sun goes down", () => {
  const day = lighting({ altitude: 40, azimuth: 180 }, 0, 60);
  const dusk = lighting({ altitude: -3, azimuth: 240 }, 0, 60);
  const night = lighting({ altitude: -30, azimuth: 0 }, 0, 60);
  assert.deepEqual(day.sky, ["rgb(244,240,230)", "rgb(239,233,220)"]); // the old paper
  assert.equal(day.night, 0);
  assert.ok(dusk.night > 0 && dusk.night < 1);
  assert.equal(night.night, 1);
  assert.deepEqual([day.lit, dusk.lit, night.lit], [1, 2, 3]);
  assert.ok(dusk.warm > day.warm);
});

test("the sun shows only when it is up and in front, where its bearing falls", () => {
  const ahead = lighting({ altitude: 5, azimuth: 250 }, 250, 60);
  assert.ok(Math.abs(ahead.sunAt - 0.5) < 1e-9);
  // 15° right of the heading in a 60° view: tan 15 / (2 tan 30) right of centre.
  const right = lighting({ altitude: 5, azimuth: 265 }, 250, 60);
  assert.ok(Math.abs(right.sunAt - (0.5 + Math.tan(Math.PI / 12) / (2 * Math.tan(Math.PI / 6)))) < 1e-9);
  assert.equal(lighting({ altitude: 5, azimuth: 70 }, 250, 60).sunAt, null); // behind
  assert.equal(lighting({ altitude: -8, azimuth: 250 }, 250, 60).sunAt, null); // set
});

test("a low sun ahead rims the roofs; the sun behind lights the faces", () => {
  const backlit = lighting({ altitude: 6, azimuth: 250 }, 250, 60);
  assert.ok(backlit.rim > 0.5 && backlit.front === 0);
  const frontlit = lighting({ altitude: 35, azimuth: 180 }, 0, 60);
  assert.ok(frontlit.front > 0.9 && frontlit.rim === 0);
  // Sun to the right (east while facing north) lights the right-hand walls.
  assert.ok(lighting({ altitude: 30, azimuth: 90 }, 0, 60).side > 0.9);
  assert.ok(lighting({ altitude: 30, azimuth: 270 }, 0, 60).side < -0.9);
  assert.equal(lighting({ altitude: -20, azimuth: 90 }, 0, 60).side, 0);
});

test("after dark the same windows stay put and more of them glow", () => {
  const block = { x0: 0, x1: 120, top: 10 };
  const day = blockWindows(block, 2, 4, 200);
  const night = blockWindows(block, 2, 4, 200, lighting({ altitude: -30, azimuth: 0 }, 0, 60).lit);
  assert.deepEqual(night.map(({ x, y }) => [x, y]), day.map(({ x, y }) => [x, y]));
  const share = (panes) => panes.filter((p) => p.lit).length / panes.length;
  assert.ok(Math.abs(share(day) - 0.25) < 0.08, `day ${share(day)}`); // one in four of the panes drawn
  assert.ok(Math.abs(share(night) - 0.75) < 0.08, `night ${share(night)}`);
  // Lit by day stays lit at night.
  day.forEach((p, i) => { if (p.lit) assert.ok(night[i].lit); });
});
