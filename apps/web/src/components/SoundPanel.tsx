import { useLang } from "@/components/Lang";
import { MODE_LABELS, TONIC_NAMES, keyLabel, modeLabel, type Key, type Mode } from "@/lib/melody";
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
  const { lang, t } = useLang();
  const { instrument, key, notes, bpm } = settings;
  const sameAsSuggested =
    suggestedKey && suggestedKey.tonic === key.tonic && suggestedKey.mode === key.mode;

  return (
    <section className="sound" aria-label={t("sound.aria")}>
      <div className="sound-head">
        <h2>{t("sound.title")}</h2>
        <button type="button" className="button primary" disabled={disabled} onClick={onToggle}>
          {t(playing ? "common.stopShort" : "sound.play")}
        </button>
      </div>
      <p className="muted">{t("sound.help")}</p>
      <div className="segmented instrument" role="radiogroup" aria-label={t("sound.instrument")}>
        {(Object.keys(INSTRUMENTS) as Instrument[]).map((id) => (
          <button key={id} type="button" role="radio" aria-checked={instrument === id}
            aria-pressed={instrument === id}
            onClick={() => onChange({ ...settings, instrument: id })}>
            {t(`instrument.${id}`)}
          </button>
        ))}
      </div>
      <div className="sound-grid">
        <label>
          {t("sound.tonic")}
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
          {t("sound.scale")}
          <select
            value={key.mode}
            onChange={(e) => onChange({ ...settings, key: { ...key, mode: e.target.value as Mode } })}
          >
            {(Object.keys(MODE_LABELS) as Mode[]).map((m) => (
              <option key={m} value={m}>{modeLabel(m, lang)}</option>
            ))}
          </select>
        </label>
        <label>
          {t("sound.notes")}
          <select value={notes} onChange={(e) => onChange({ ...settings, notes: Number(e.target.value) })}>
            {NOTE_COUNTS.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          {t("sound.tempo", { bpm })}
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
          {t("sound.suggest", { key: keyLabel(suggestedKey, lang) })}
        </button>
      )}
      <p className="credit">
        {t("sound.credit")} FluidR3_GM (Frank Wen),{" "}
        <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">CC BY 3.0</a>
      </p>
    </section>
  );
}
