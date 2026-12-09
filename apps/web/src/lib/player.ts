// Sampled playback with Web Audio. Samples: public/samples/<instrument>/<midi>.mp3, one every
// three semitones (FluidR3_GM, CC BY 3.0 — see public/samples/README.md). Each note plays the
// nearest sample at a shifted rate, after moving the melody by octaves into the instrument's
// range. If samples cannot load, a simple synth tone is used instead.
// Only one thing plays at a time; starting a new playback stops the previous one.
import { midiToHz, type NoteEvent } from "./melody";
import { INSTRUMENTS, nearestSample, octaveShiftFor, sampleUrl, type Instrument, type InstrumentBank } from "./samples";

export interface PlayOptions {
  bpm?: number;
  instrument?: Instrument;
  /** Called every animation frame with playback position 0..1 (time-proportional). */
  onProgress?: (position: number) => void;
  /** Called once when playback ends: `finished` is false when it was stopped or replaced. */
  onEnd?: (finished: boolean) => void;
}

export interface Playback {
  stop: () => void;
}

let context: AudioContext | null = null;
let current: Playback | null = null;
const buffers = new Map<string, Promise<AudioBuffer | null>>();

/** Must first be called from a user gesture (browsers block audio until then). */
function audioContext(): AudioContext {
  context ??= new AudioContext();
  if (context.state === "suspended") void context.resume();
  return context;
}

function loadSample(ac: AudioContext, instrument: Instrument, sample: number): Promise<AudioBuffer | null> {
  const key = `${instrument}/${sample}`;
  let pending = buffers.get(key);
  if (!pending) {
    pending = fetch(sampleUrl(instrument, sample))
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => ac.decodeAudioData(data))
      .catch((err) => {
        console.warn(`${key} sample unavailable, using synth`, err);
        buffers.delete(key); // retry next time
        return null;
      });
    buffers.set(key, pending);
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
  buffer: AudioBuffer | null, sample: number, bank: InstrumentBank,
): AudioScheduledSourceNode {
  const env = ac.createGain();
  env.connect(out);
  if (buffer) {
    const src = ac.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = 2 ** ((midi - sample) / 12);
    env.gain.setValueAtTime(1, start);
    const rate = src.playbackRate.value;
    const natural = start + buffer.duration / rate;
    // A music box tine rings on; piano and cello stop shortly after the written end.
    const off = bank.ring ? Math.min(natural, end + bank.release) : end;
    env.gain.setTargetAtTime(0, off, bank.release / 3);
    src.connect(env);
    src.start(start);
    src.stop(Math.min(natural, off + bank.release * 2));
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

export function play(
  input: NoteEvent[], { bpm = 100, instrument = "piano", onProgress, onEnd }: PlayOptions = {},
): Playback {
  stopPlayback();
  const bank = INSTRUMENTS[instrument];
  const shift = octaveShiftFor(input.map((e) => e.midi), instrument);
  const events = input.map((e) => ({ ...e, midi: e.midi + shift }));
  const ac = audioContext(); // created synchronously, inside the click
  const master = ac.createGain();
  master.gain.value = bank.gain;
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
    onEnd?.(natural);
  };
  const playback: Playback = { stop: () => finish(false) };
  current = playback;

  const samples = [...new Set(events.map((e) => nearestSample(e.midi, instrument)))];
  onProgress?.(0);
  void Promise.all(samples.map((s) => loadSample(ac, instrument, s))).then((loaded) => {
    if (stopped) return;
    const bySample = new Map(samples.map((s, i) => [s, loaded[i]]));
    const secondsPerBeat = 60 / bpm;
    const t0 = ac.currentTime + 0.05;
    const totalBeats = events.reduce((end, e) => Math.max(end, e.start + e.duration), 0);
    sources = events.map((e) => {
      const sample = nearestSample(e.midi, instrument);
      const start = t0 + e.start * secondsPerBeat;
      return scheduleNote(ac, master, e.midi, start, start + e.duration * secondsPerBeat,
        bySample.get(sample) ?? null, sample, bank);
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
