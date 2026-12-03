import type { MusicMatch } from "@/lib/types";

export function MatchList({ matches }: { matches: MusicMatch[] }) {
  if (matches.length === 0) {
    return <p className="muted">일치하는 곡을 찾지 못했습니다.</p>;
  }
  return (
    <ol className="matches">
      {matches.map((m) => {
        const pct = Math.round(m.similarity * 100);
        return (
          <li key={m.track_id}>
            <div className="match-head">
              <span className="title">{m.title}</span>
              <span className="pct">{pct}%</span>
            </div>
            <div className="artist">{m.artist}</div>
            <div className="bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <span style={{ width: `${pct}%` }} />
            </div>
            <div className="meta">
              음표 {m.melody_start + 1}–{m.melody_end + 1} 구간 · {m.license}
            </div>
            {/* TODO(codex): preview playback (preview_url) and a "play my skyline" synth button. */}
          </li>
        );
      })}
    </ol>
  );
}
