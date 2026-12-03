import { MODE_LABELS, TONIC_NAMES, keyLabel, type Key, type Mode } from "@/lib/melody";
import { INSTRUMENTS, type Instrument } from "@/lib/samples";

export interface SoundSettings {
  instrument: Instrument;
  key: Key;
  notes: number;
  bpm: number;
}

interface Props {
  settings: SoundSettings;
  onChange: (settings: SoundSettings) => void;
  playing: boolean;
  onToggle: () => void;
  disabled: boolean;
  /** Estimated key of the top match, offered as a one-click choice. */
  suggestedKey: Key | null;
}

const NOTE_COUNTS = [16, 24, 32];

/**
 * A skyline has no key, so the user picks one (tonic + mode) before listening.
 * Matched melodies keep their original key; "1위 곡 조성으로" copies its estimated key here.
 */
export function SoundPanel({ settings, onChange, playing, onToggle, disabled, suggestedKey }: Props) {
  const { instrument, key, notes, bpm } = settings;
  const sameAsSuggested =
    suggestedKey && suggestedKey.tonic === key.tonic && suggestedKey.mode === key.mode;

  return (
    <section className="sound" aria-label="스카이라인 듣기">
      <div className="sound-head">
        <h2>내 스카이라인 듣기</h2>
        <button type="button" className="button primary" disabled={disabled} onClick={onToggle}>
          {playing ? "■ 정지" : "▶ 재생"}
        </button>
      </div>
      <p className="muted">
        윤곽에는 조성이 없어서 어떤 조로 들을지 정해야 합니다. 가장 낮은 곳이 으뜸음, 가장 높은 곳이
        한 옥타브 반 위가 됩니다. 악기는 아래 곡 구간 듣기에도 적용되며, 악기 음역에 맞춰 옥타브만 옮깁니다.
      </p>
      <div className="segmented instrument" role="radiogroup" aria-label="악기">
        {(Object.keys(INSTRUMENTS) as Instrument[]).map((id) => (
          <button key={id} type="button" role="radio" aria-checked={instrument === id}
            aria-pressed={instrument === id}
            onClick={() => onChange({ ...settings, instrument: id })}>
            {INSTRUMENTS[id].label}
          </button>
        ))}
      </div>
      <div className="sound-grid">
        <label>
          으뜸음
          <select
            value={key.tonic}
            onChange={(e) => onChange({ ...settings, key: { ...key, tonic: Number(e.target.value) } })}
          >
            {TONIC_NAMES.map((name, pc) => (
              <option key={name} value={pc}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          음계
          <select
            value={key.mode}
            onChange={(e) => onChange({ ...settings, key: { ...key, mode: e.target.value as Mode } })}
          >
            {(Object.keys(MODE_LABELS) as Mode[]).map((m) => (
              <option key={m} value={m}>{MODE_LABELS[m]}</option>
            ))}
          </select>
        </label>
        <label>
          음 개수
          <select value={notes} onChange={(e) => onChange({ ...settings, notes: Number(e.target.value) })}>
            {NOTE_COUNTS.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          빠르기 {bpm} BPM
          <input
            type="range" min={60} max={160} step={5} value={bpm}
            onChange={(e) => onChange({ ...settings, bpm: Number(e.target.value) })}
          />
        </label>
      </div>
      {suggestedKey && (
        <button
          type="button" className="button small" disabled={!!sameAsSuggested}
          onClick={() => onChange({ ...settings, key: suggestedKey })}
        >
          1위 곡 조성으로 ({keyLabel(suggestedKey)}, 추정)
        </button>
      )}
      <p className="credit">
        악기 음원: FluidR3_GM (Frank Wen),{" "}
        <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">CC BY 3.0</a>
      </p>
    </section>
  );
}
