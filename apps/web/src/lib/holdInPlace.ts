// Keep a pressed button where the finger left it while content above it changes height.
// The music box's ▶ swaps the staff shown above the list (a different song, a different number of
// staves, drawn a moment later by Verovio); without this the list slid down under the finger and
// the next tap landed on another row. Browsers' own scroll anchoring does not cover every phone.

export interface HoldEnv {
  now(): number;
  frame(step: () => void): number;
  cancelFrame(id: number): void;
  scrollBy(dy: number): void;
  /** Calls `stop` when the user scrolls or touches; returns the unsubscribe. */
  onUser(stop: () => void): () => void;
}

interface Placed { getBoundingClientRect(): { top: number } }

const browser: () => HoldEnv = () => ({
  now: () => performance.now(),
  frame: (step) => requestAnimationFrame(step),
  cancelFrame: (id) => cancelAnimationFrame(id),
  scrollBy: (dy) => window.scrollBy(0, dy),
  onUser: (stop) => {
    const events = ["wheel", "touchstart", "keydown"] as const;
    events.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    return () => events.forEach((e) => window.removeEventListener(e, stop));
  },
});

/**
 * Hold `el` at its current place on screen for `ms`: every frame, scroll by however far it moved.
 * Stops early when the user scrolls or touches (never fights them). Returns a stop function.
 */
export function holdInPlace(el: Placed, ms = 1500, env: HoldEnv = browser()): () => void {
  const top = el.getBoundingClientRect().top;
  const until = env.now() + ms;
  let id = 0;
  let done = false;
  let off = () => {};
  const stop = () => {
    if (done) return;
    done = true;
    env.cancelFrame(id);
    off();
  };
  const step = () => {
    if (done) return;
    const moved = el.getBoundingClientRect().top - top;
    if (Math.abs(moved) >= 1) env.scrollBy(moved);
    if (env.now() >= until) stop();
    else id = env.frame(step);
  };
  off = env.onUser(stop);
  id = env.frame(step);
  return stop;
}
