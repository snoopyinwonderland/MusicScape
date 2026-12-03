// Piano playback with Web Audio. Samples: public/samples/piano/<midi>.mp3, one every three
// semitones (FluidR3_GM, CC BY 3.0 — see public/samples/README.md). Each note plays the nearest
// sample at a shifted rate. If samples cannot load, a simple synth tone is used instead.
// Only one thing plays at a time; starting a new playback stops the previous one.
import { midiToHz, type NoteEvent } from "./melody";
import { nearestSample, sampleUrl } from "./samples";

export interface PlayOptions {
  bpm?: number;
  /** Called every animation frame with playback position 0..1 (time-proportional). */
  onProgress?: (position: number) => void;
  onEnd?: () => void;
}

export interface Playback {
  stop: () => void;
}

/** Release after note-off, like lifting a key without pedal. */
const RELEASE_S = 0.18;

let context: AudioContext | null = null;
let current: Playback | null = null;
const buffers = new Map<number, Promise<AudioBuffer | null>>();

/** Must first be called from a user gesture (browsers block audio until then). */
function audioContext(): AudioContext {
  context ??= new AudioContext();
  if (context.state === "suspended") void context.resume();
  return context;
}

function loadSample(ac: AudioContext, sample: number): Promise<AudioBuffer | null> {
  let pending = buffers.get(sample);
  if (!pending) {
    pending = fetch(sampleUrl(sample))
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => ac.decodeAudioData(data))
      .catch((err) => {
        console.warn(`piano sample ${sample} unavailable, using synth`, err);
        buffers.delete(sample); // retry next time
        return null;
      });
    buffers.set(sample, pending);
  }
  return pending;
}

export function stopPlayback() {
  current?.stop();
  current = null;
}

/** Schedule one note; returns the source node so it can be stopped early. */
function scheduleNote(
  ac: AudioContext, out: AudioNode, midi: number, start: number, end: number,
  buffer: AudioBuffer | null, sample: number,
): AudioScheduledSourceNode {
  const env = ac.createGain();
  env.connect(out);
  if (buffer) {
    const src = ac.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = 2 ** ((midi - sample) / 12);
    env.gain.setValueAtTime(1, start);
    env.gain.setTargetAtTime(0, end, RELEASE_S / 3);
    src.connect(env);
    src.start(start);
    src.stop(end + RELEASE_S * 2);
    return src;
  }
  const osc = ac.createOscillator();
  osc.type = "triangle";
  osc.frequency.value = midiToHz(midi);
  env.gain.setValueAtTime(0, start);
  env.gain.linearRampToValueAtTime(0.6, start + 0.012);
  env.gain.setTargetAtTime(0.3, start + 0.012, 0.1);
  env.gain.setTargetAtTime(0, Math.max(start + 0.02, end - 0.04), 0.02);
  osc.connect(env);
  osc.start(start);
  osc.stop(end + 0.15);
  return osc;
}

export function play(events: NoteEvent[], { bpm = 100, onProgress, onEnd }: PlayOptions = {}): Playback {
  stopPlayback();
  const ac = audioContext(); // created synchronously, inside the click
  const master = ac.createGain();
  master.gain.value = 0.8;
  master.connect(ac.destination);

  let stopped = false;
  let frame = 0;
  let sources: AudioScheduledSourceNode[] = [];

  const finish = (natural: boolean) => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    if (!natural) {
      master.gain.setTargetAtTime(0, ac.currentTime, 0.015); // fade, no click
      sources.forEach((s) => {
        try {
          s.stop(ac.currentTime + 0.08);
        } catch {
          // already stopped
        }
      });
    }
    setTimeout(() => master.disconnect(), 400);
    if (current === playback) current = null;
    onEnd?.();
  };
  const playback: Playback = { stop: () => finish(false) };
  current = playback;

  const samples = [...new Set(events.map((e) => nearestSample(e.midi)))];
  onProgress?.(0);
  void Promise.all(samples.map((s) => loadSample(ac, s))).then((loaded) => {
    if (stopped) return;
    const bySample = new Map(samples.map((s, i) => [s, loaded[i]]));
    const secondsPerBeat = 60 / bpm;
    const t0 = ac.currentTime + 0.05;
    const totalBeats = events.reduce((end, e) => Math.max(end, e.start + e.duration), 0);
    sources = events.map((e) => {
      const sample = nearestSample(e.midi);
      const start = t0 + e.start * secondsPerBeat;
      return scheduleNote(ac, master, e.midi, start, start + e.duration * secondsPerBeat,
        bySample.get(sample) ?? null, sample);
    });

    const tick = () => {
      const position = totalBeats ? (ac.currentTime - t0) / secondsPerBeat / totalBeats : 1;
      if (position >= 1) {
        onProgress?.(1);
        finish(true);
        return;
      }
      onProgress?.(Math.max(0, position));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  });

  return playback;
}
