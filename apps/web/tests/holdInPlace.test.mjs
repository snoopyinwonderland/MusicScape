import assert from "node:assert/strict";
import { test } from "node:test";
import { holdInPlace } from "../src/lib/holdInPlace.ts";

/** A page whose content above the button grows; scrolling moves the button back up. */
function page() {
  const s = { time: 0, above: 0, scroll: 0, frames: [], user: null, scrolled: [] };
  const el = { getBoundingClientRect: () => ({ top: 400 + s.above - s.scroll }) };
  const env = {
    now: () => s.time,
    frame: (step) => s.frames.push(step),
    cancelFrame: () => { s.frames.length = 0; },
    scrollBy: (dy) => { s.scroll += dy; s.scrolled.push(dy); },
    onUser: (stop) => { s.user = stop; return () => { s.user = null; }; },
  };
  const tick = (ms = 16) => { s.time += ms; const steps = s.frames.splice(0); steps.forEach((f) => f()); };
  return { s, el, env, tick };
}

test("the pressed button stays put while the staff above it changes height", () => {
  const { s, el, env, tick } = page();
  holdInPlace(el, 1500, env);
  s.above = 250; // the staff appears above the list
  tick();
  assert.equal(el.getBoundingClientRect().top, 400);
  s.above = 180; // Verovio draws it shorter a moment later
  tick();
  assert.equal(el.getBoundingClientRect().top, 400);
  assert.deepEqual(s.scrolled, [250, -70]);
});

test("the hold ends after its time, and at once when the user scrolls", () => {
  const { s, el, env, tick } = page();
  holdInPlace(el, 100, env);
  tick(200);
  s.above = 50;
  tick();
  assert.deepEqual(s.scrolled, []);
  assert.equal(s.user, null);

  const b = page();
  holdInPlace(b.el, 1500, b.env);
  b.s.user(); // a finger on the screen
  b.s.above = 90;
  b.tick();
  assert.deepEqual(b.s.scrolled, []);
});
