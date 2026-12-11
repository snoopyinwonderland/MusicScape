import { useState } from "react";

import { useLang } from "@/components/Lang";
import { ShapeCompare, type CompareMode, type ComparePhoto } from "@/components/ShapeCompare";
import { StaffSnippet } from "@/components/StaffSnippet";
import { noteOrderIndex } from "@/lib/compare";
import { activeExcerptNote, estimateKey, excerptEvents, keyLabel } from "@/lib/melody";
import type { MusicMatch } from "@/lib/types";

interface Props {
  matches: MusicMatch[];
  /** track_id currently playing, if any. */
  playingId: string | null;
  /** Playback position 0..1 of the playing match. */
  playhead: number | null;
  onTogglePlay: (match: MusicMatch) => void;
  /** The skyline that was matched (0..1, left→right), shown behind the staff while playing. */
  contour?: (number | null)[];
  /** A small copy of the analyzed photo, laid faintly behind the skyline while playing. */
  photo?: ComparePhoto | null;
}

/** Key of a match, guessed from all excerpt notes when available (more notes, better guess). */
export function matchKey(m: MusicMatch) {
  const pitches = m.excerpt?.notes.map((n) => n.pitch) ?? m.melody_pitches;
  return estimateKey(pitches);
}

export function MatchList({ matches, playingId, playhead, onTogglePlay, contour, photo }: Props) {
  const { lang, t } = useLang();
  const [compare, setCompare] = useState<CompareMode>("overlay");
  if (matches.length === 0) {
    return <p className="muted">{t("match.none")}</p>;
  }
  return (
    <>
    <p className="muted pct-note">{t("match.pctNote")}</p>
    <ol className="matches">
      {matches.map((m) => {
        const pct = Math.round(m.similarity * 100);
        const playing = playingId === m.track_id;
        const key = matchKey(m);
        return (
          <li key={m.track_id} className={playing ? "playing" : undefined}>
            <div className="match-head">
              <span className="title">{m.title}</span>
              <span className="pct">{pct}%</span>
            </div>
            <div className="artist">{m.artist}</div>
            <div className="bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <span style={{ width: `${pct}%` }} />
            </div>
            <div className="match-foot">
              <div className="meta">
                {t("match.range", { from: m.melody_start + 1, to: m.melody_end + 1 })}
                {key && ` · ${t("match.keyGuess", { key: keyLabel(key, lang) })}`} · {m.license}
                {m.preview_url && (
                  <> · <a href={m.preview_url} target="_blank" rel="noreferrer">{t("match.video")}</a></>
                )}
              </div>
              {m.melody_pitches.length > 0 && (
                <button type="button" className="button small" onClick={() => onTogglePlay(m)}
                  aria-label={t(playing ? "match.stopAria" : "match.playAria", { title: m.title })}>
                  {t(playing ? "common.stopShort" : "match.play")}
                </button>
              )}
            </div>
            {playing && contour && (
              <div className="compare">
                <div className="segmented small" role="group" aria-label={t("match.compareAria")}>
                  <button type="button" aria-pressed={compare === "overlay"} onClick={() => setCompare("overlay")}>{t("match.overlay")}</button>
                  <button type="button" aria-pressed={compare === "stacked"} onClick={() => setCompare("stacked")}>{t("match.stacked")}</button>
                </div>
                <ShapeCompare contour={contour} match={m} playhead={playhead} mode={compare} photo={photo} />
              </div>
            )}
            {m.excerpt && key && (
              <StaffSnippet
                excerpt={m.excerpt}
                keyGuess={key}
                activeNote={playing ? activeExcerptNote(m.excerpt, playhead) : null}
                terrain={contour}
                showTerrain={playing}
                playIndex={playing ? noteOrderIndex(excerptEvents(m.excerpt), playhead) : null}
              />
            )}
          </li>
        );
      })}
    </ol>
    </>
  );
}
