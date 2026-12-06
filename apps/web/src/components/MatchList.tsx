import { useState } from "react";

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
  const [compare, setCompare] = useState<CompareMode>("overlay");
  if (matches.length === 0) {
    return <p className="muted">일치하는 곡을 찾지 못했습니다.</p>;
  }
  return (
    <>
    <p className="muted pct-note">
      일치율은 무작위로 만든 능선 중 이 곡보다 덜 맞는 능선의 비율입니다. 50%가 우연히 맞는 수준이고, 곡의 선율을 그대로 그리면 100%에 가깝습니다.
    </p>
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
                음표 {m.melody_start + 1}–{m.melody_end + 1} 구간
                {key && ` · ${keyLabel(key)}(추정)`} · {m.license}
                {m.preview_url && (
                  <> · <a href={m.preview_url} target="_blank" rel="noreferrer">원곡 영상</a></>
                )}
              </div>
              {m.melody_pitches.length > 0 && (
                <button type="button" className="button small" onClick={() => onTogglePlay(m)}
                  aria-label={`${m.title} 일치 구간 ${playing ? "정지" : "듣기"}`}>
                  {playing ? "■ 정지" : "▶ 이 구간 듣기"}
                </button>
              )}
            </div>
            {playing && contour && (
              <div className="compare">
                <div className="segmented small" role="group" aria-label="윤곽과 선율 보기 방식">
                  <button type="button" aria-pressed={compare === "overlay"} onClick={() => setCompare("overlay")}>겹쳐 보기</button>
                  <button type="button" aria-pressed={compare === "stacked"} onClick={() => setCompare("stacked")}>위아래로</button>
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
