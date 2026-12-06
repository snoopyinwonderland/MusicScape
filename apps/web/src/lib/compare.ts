// Geometry for laying a matched passage next to the skyline it was matched with.
// The matcher compares note order, not time: the first matched note sits at the skyline's left
// edge and the last at its right edge, whatever the rhythm (the staff overlay uses the same rule).
// The playhead follows that axis, so the skyline panel and the staff can share one moving line.

import type { NoteEvent } from "./melody";

/**
 * Span the notes are laid over: the first to the last sample centre. The server matches the
 * whole (gap-filled) skyline width, and the staff overlay uses the same span.
 */
export function sampleSpan(count: number): [number, number] {
  return count > 0 ? [0.5 / count, 1 - 0.5 / count] : [0, 1];
}

/** x of each note (0..1 of the width): first at the span's left edge, last at its right edge. */
export function notePositions(count: number, [left, right]: [number, number]): number[] {
  if (count <= 1) return count ? [(left + right) / 2] : [];
  return Array.from({ length: count }, (_, k) => left + (k * (right - left)) / (count - 1));
}

/**
 * Fractional note index (0 .. count-1) for a playback `position` that is a fraction of the total
 * beats, as the player reports it. Between two onsets it moves evenly from one note to the next,
 * so it reaches each note as that note starts; during the last note it rests on it.
 */
export function noteOrderIndex(events: NoteEvent[], position: number | null): number | null {
  if (position === null || events.length === 0) return null;
  const total = events.reduce((end, e) => Math.max(end, e.start + e.duration), 0);
  const t = Math.max(0, Math.min(1, position)) * total;
  let k = 0;
  for (let i = 0; i < events.length; i++) if (events[i].start <= t + 1e-9) k = i;
  if (k === events.length - 1) return k;
  const start = events[k].start;
  const next = events[k + 1].start;
  return k + (next > start ? Math.max(0, Math.min(1, (t - start) / (next - start))) : 0);
}

/** Position along a row of points (e.g. engraved noteheads) at a fractional index. */
export function alongPoints(xs: number[], index: number): number | null {
  if (xs.length === 0) return null;
  const i = Math.max(0, Math.min(xs.length - 1, index));
  const k = Math.min(Math.floor(i), xs.length - 1);
  if (k === xs.length - 1) return xs[k];
  return xs[k] + (i - k) * (xs[k + 1] - xs[k]);
}

/**
 * Vertical window of the photo to show behind the skyline: the skyline's height range with a
 * margin, at least `minSpan` of the frame. Returned as [low, high] in contour units (0 bottom).
 */
export function photoWindow(samples: (number | null)[], margin = 0.12, minSpan = 0.3): [number, number] {
  const valid = samples.filter((v): v is number => v !== null);
  if (valid.length === 0) return [0, 1];
  let low = Math.min(...valid) - margin;
  let high = Math.max(...valid) + margin;
  if (high - low < minSpan) {
    const mid = (high + low) / 2;
    low = mid - minSpan / 2;
    high = mid + minSpan / 2;
  }
  if (low < 0) { high = Math.min(1, high - low); low = 0; }
  if (high > 1) { low = Math.max(0, low - (high - 1)); high = 1; }
  return [low, high];
}
