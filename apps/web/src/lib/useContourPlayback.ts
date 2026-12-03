import { useEffect, useState } from "react";

import type { SoundSettings } from "@/components/SoundPanel";
import { contourToMelody, excerptEvents, fitToContour, pitchesToEvents, type NoteEvent } from "./melody";
import { play, stopPlayback } from "./player";
import type { MusicMatch } from "./types";

const DEFAULT_SOUND: SoundSettings = {
  instrument: "piano",
  key: { tonic: 0, mode: "major" },
  notes: 24,
  bpm: 100,
};

export function useContourPlayback(samples?: (number | null)[]) {
  const [sound, setSound] = useState<SoundSettings>(DEFAULT_SOUND);
  /** "skyline", a match's track_id, or null. */
  const [playing, setPlaying] = useState<string | null>(null);
  const [playhead, setPlayhead] = useState<number | null>(null);
  const [melodyOverlay, setMelodyOverlay] = useState<(number | null)[] | null>(null);

  // A new result (or leaving the page) silences whatever was playing.
  useEffect(() => () => stopPlayback(), [samples]);

  function startPlayback(id: string, events: NoteEvent[], overlay: (number | null)[] | null) {
    play(events, {
      bpm: sound.bpm,
      instrument: sound.instrument,
      onProgress: setPlayhead,
      onEnd: () => {
        setPlaying(null);
        setPlayhead(null);
        setMelodyOverlay(null);
      },
    });
    // After play(): stopping the previous playback fires its onEnd, which clears these.
    setPlaying(id);
    setMelodyOverlay(overlay);
  }

  function toggleSkyline() {
    if (!samples) return;
    if (playing === "skyline") return stopPlayback();
    const events = contourToMelody(samples, sound.key, { notes: sound.notes });
    startPlayback("skyline", events, null);
  }

  function toggleMatch(match: MusicMatch) {
    if (!samples) return;
    if (playing === match.track_id) return stopPlayback();
    const overlay = fitToContour(match.melody_pitches, samples);
    const events = match.excerpt
      ? excerptEvents(match.excerpt) // original rhythm
      : pitchesToEvents(match.melody_pitches);
    startPlayback(match.track_id, events, overlay);
  }

  return { sound, setSound, playing, playhead, melodyOverlay, toggleSkyline, toggleMatch };
}
