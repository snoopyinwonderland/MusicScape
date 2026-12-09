"use client";

import { forwardRef, useEffect, useState } from "react";

import { ExpeditionMap } from "@/components/ExpeditionMap";
import { ScenePreview } from "@/components/ScenePreview";
import { PhraseStaff } from "@/components/PhraseStaff";
import { barEvents } from "@/lib/expedition";
import { play, stopPlayback } from "@/lib/player";
import {
  compassName, parseSongFinds, phraseName, songShelf, songUrl, type Showcase, type SongFinds,
} from "@/lib/showcase";
import "@/app/expedition/expedition.css";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

interface Props {
  showcase: Showcase;
  selected: string | null;
  onSelect: (id: string | null) => void;
}

/** "Where is my song hidden?": pick a song, see the real places whose ridge plays it. */
export const SongFinder = forwardRef<HTMLElement, Props>(function SongFinder({ showcase, selected, onSelect }, ref) {
  const [query, setQuery] = useState("");
  const [finds, setFinds] = useState<SongFinds | null>(null);
  const [error, setError] = useState("");
  const [active, setActive] = useState(0);
  const [playhead, setPlayhead] = useState<number | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    stopPlayback();
    setPlayhead(null);
    setActive(0);
    setFinds(null);
    setError("");
    setNotice("");
    if (!selected) return;
    let current = true;
    fetch(`${BASE}/showcase/songs/${selected}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data) => {
        const parsed = parseSongFinds(data);
        if (!parsed) throw new Error("format");
        if (current) setFinds(parsed);
      })
      .catch(() => { if (current) setError("이 노래의 자리를 불러오지 못했습니다."); });
    return () => { current = false; };
  }, [selected]);

  const { shown: matches, total } = songShelf(showcase.songs, query);

  function surprise() {
    const pool = showcase.songs.filter((s) => s.id !== selected);
    if (pool.length) onSelect(pool[Math.floor(Math.random() * pool.length)].id);
  }
  const bar = finds?.bars[active] ?? null;
  const place = bar?.places[0] ?? null;

  function listen() {
    if (!bar || !finds) return;
    if (playhead !== null) { stopPlayback(); setPlayhead(null); return; }
    play(barEvents(bar), {
      bpm: finds.bpm, instrument: "music_box",
      onProgress: (p) => setPlayhead(p), onEnd: () => setPlayhead(null),
    });
  }

  function choose(index: number) {
    stopPlayback();
    setPlayhead(null);
    setActive(index);
  }

  async function share() {
    if (!finds) return;
    const url = songUrl(window.location.href, finds.id);
    const text = `노래 '${finds.ko}', ${showcase.area}의 산등성이에 숨어 있대. 들어 봐.`;
    try {
      if (navigator.share) await navigator.share({ title: "MusicScape", text, url });
      else { await navigator.clipboard.writeText(`${text} ${url}`); setNotice("링크를 복사했습니다."); }
    } catch {
      // share sheet closed
    }
  }

  return <section className="song-finder" ref={ref} aria-label="이 노래는 어디에 숨어 있을까">
    <h2>이 노래는 어디에 숨어 있을까?</h2>
    <p className="muted">노래를 고르면, {showcase.area}에서 그 노래와 같은 모양으로 솟은 능선과 지붕선을 찾아 드립니다.</p>
    <input className="song-search" type="search" value={query} placeholder="곡 이름이나 작곡가 (예: 달빛, 모차르트)"
      onChange={(e) => setQuery(e.target.value)} aria-label="곡 검색" />
    <div className="song-chips" role="listbox" aria-label="곡 목록">
      {matches.map((s) => <button key={s.id} role="option" aria-selected={selected === s.id}
        className={`song-chip${selected === s.id ? " on" : ""}`} onClick={() => onSelect(selected === s.id ? null : s.id)}>
        {s.ko}<small>{s.composer}</small>
      </button>)}
      {matches.length === 0 && <span className="muted">아직 준비된 곡이 아닙니다. 지금은 저작권이 끝난 명곡 {showcase.songs.length}곡으로 시험 중이에요.</span>}
    </div>
    <p className="song-shelf-more muted">
      {total > matches.length
        ? (query.trim() ? `찾은 ${total}곡 중 ${matches.length}곡을 보여 드려요. 더 자세히 적어 보세요.`
          : `모두 ${total}곡이 숨어 있어요. 곡 이름이나 작곡가로 찾아보세요.`)
        : null}
      {" "}<button className="link-button" onClick={surprise}>아무 곡이나 →</button>
    </p>

    {error && <p className="error">{error}</p>}
    {selected && !finds && !error && <p className="muted">찾는 중…</p>}
    {finds && bar && place && <div className="song-result">
      <h3>‘{finds.ko}’ 숨은 곳 {finds.bars.length}군데</h3>
      <div className="find-tabs" role="tablist">
        {finds.bars.map((b, i) => <button key={b.places[0].id} role="tab" aria-selected={i === active}
          className={i === active ? "on" : ""} onClick={() => choose(i)}>
          {phraseName(b.index)}<small>{b.places[0].label}</small>
        </button>)}
      </div>
      <p className="find-where">
        <b>{place.label}</b>에서 <b>{compassName(place.heading)}쪽({Math.round(place.heading)}°)</b>을 바라보면
        {" "}{phraseName(bar.index)}이 들립니다. <span className="muted">모양 닮음 {Math.round(place.score * 100)}점</span>
      </p>
      <ScenePreview bar={bar} place={place} finders={[]} finderArt={null} playhead={playhead} caption="" tape="ridge" />
      <PhraseStaff bar={bar} playhead={playhead} />
      <div className="hero-actions">
        <button className="button primary" onClick={listen}>{playhead === null ? "▶ 능선 듣기" : "■ 멈춤"}</button>
        <button className="button" onClick={share}>친구에게 보내기</button>
      </div>
      {notice && <p className="muted" role="status">{notice}</p>}
      <div className="exp-map-wrap song-map">
        <ExpeditionMap event={finds} collected={new Set()} highlight={null} selected={place.id}
          onSelect={(_, id) => choose(Math.max(0, finds.bars.findIndex((b) => b.places[0].id === id)))} />
      </div>
      <small className="muted">지형(DEM)과 건물 높이로 계산한 능선입니다. 표시된 자리는 지도 위 계산 지점이라 실제로 들어갈 수 없는 곳일 수도 있어요.</small>
    </div>}
  </section>;
});
