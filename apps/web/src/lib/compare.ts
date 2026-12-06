// Geometry for laying a matched passage next to the skyline it was matched with.
// The matcher compares note order, not time: the first matched note sits at the skyline's left
// edge and the last at its right edge, whatever the rhythm. The playhead follows the same axis.

import type { NoteEvent } from "./melody";

/** Fraction of the width covered by the skyline's valid samples: [left, right] in 0..1. */
export function validSpan(samples: (number | null)[]): [number, number] | null {
  const first = samples.findIndex((v) => v !== null);
  if (first < 0) return null;
  let last = samples.length - 1;
  while (samples[last] === null) last--;
  return [first / samples.length, (last + 1) / samples.length];
}

/** Each note's horizontal slot within `span`, in note order. */
export function noteSlots(count: number, [left, right]: [number, number]): [number, number][] {
  const width = (right - left) / Math.max(count, 1);
  return Array.from({ length: count }, (_, k) => [left + k * width, left + (k + 1) * width]);
}

/**
 * Playhead on the note-order axis (0..1 within the span) for a playback `position` that is a
 * fraction of the total beats (as the player reports it). Inside a note it moves evenly from that
 * note's slot start to the next note's slot start, so it crosses every slot while the note sounds.
 */
export function noteOrderPosition(events: NoteEvent[], position: number | null): number | null {
  if (position === null || events.length === 0) return null;
  const total = events.reduce((end, e) => Math.max(end, e.start + e.duration), 0);
  const t = Math.max(0, Math.min(1, position)) * total;
  let k = 0;
  for (let i = 0; i < events.length; i++) if (events[i].start <= t + 1e-9) k = i;
  const start = events[k].start;
  const next = k + 1 < events.length ? events[k + 1].start : total;
  const frac = next > start ? Math.max(0, Math.min(1, (t - start) / (next - start))) : 1;
  return (k + frac) / events.length;
}
