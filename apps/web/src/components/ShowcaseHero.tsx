"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ScenePreview } from "@/components/ScenePreview";
import { PhraseStaff } from "@/components/PhraseStaff";
import { barEvents } from "@/lib/expedition";
import { play, stopPlayback } from "@/lib/player";
import { compassName, nextViewpoint, phraseName, turnAround, type Showcase } from "@/lib/showcase";

interface Props {
  showcase: Showcase;
  /** Open "where else is this song hidden?" for a song id. */
  onFindSong: (id: string) => void;
}

/** Opening screen: a real ridge seen from a landmark, played on the music box; the song is named after. */
export function ShowcaseHero({ showcase, onFindSong }: Props) {
  const { scenes, songs } = showcase;
  const [at, setAt] = useState(0);
  const [playhead, setPlayhead] = useState<number | null>(null);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());

  // A different landscape on each visit (after the first render, so server and client agree).
  useEffect(() => {
    const starts = scenes.map((s, i) => (i === 0 || s.viewpoint !== scenes[i - 1].viewpoint ? i : -1)).filter((i) => i >= 0);
    setAt(starts[Math.floor(Math.random() * Math.min(starts.length, 6))] ?? 0);
    return () => stopPlayback();
  }, [scenes]);

  const scene = scenes[at];
  if (!scene) return null;
  const place = scene.bar.places[0];
  const song = songs.find((s) => s.id === scene.song);
  const shown = revealed.has(scene.id);
  const canTurn = turnAround(scenes, at) !== at;

  function reveal() {
    setRevealed((r) => new Set(r).add(scene.id));
  }

  function listen() {
    if (playhead !== null) { stopPlayback(); setPlayhead(null); return; }
    play(barEvents(scene.bar), {
      bpm: showcase.bpm, instrument: "music_box",
      onProgress: (p) => setPlayhead(p),
      onEnd: () => { setPlayhead(null); reveal(); },
    });
  }

  function go(next: number) {
    stopPlayback();
    setPlayhead(null);
    setAt(next);
  }

  return <section className="hero" aria-label="노래하는 풍경">
    <p className="hero-where">
      <b>{scene.viewpoint}</b>에서 {compassName(place.heading)}쪽을 바라보면
    </p>
    <div className="hero-scene">
      <ScenePreview bar={scene.bar} place={place} finders={[]} finderArt={null} playhead={playhead} caption="" tape="ridge" />
      {playhead === null && !shown && <button className="hero-play" onClick={listen} aria-label="능선의 노래 듣기">▶</button>}
    </div>
    <PhraseStaff bar={scene.bar} playhead={playhead} />
    <div className="hero-answer" aria-live="polite">
      {shown && song
        ? <>
            <span className="hero-song">♪ {song.ko}</span>
            <span className="muted"> · {song.composer} · {phraseName(scene.bar.index)} · 모양 닮음 {Math.round(place.score * 100)}점</span>
          </>
        : <span className="muted">{playhead === null ? "이 능선이 부르는 노래는 무엇일까요?" : "능선을 따라 연주하는 중…"}</span>}
    </div>
    <div className="hero-actions">
      <button className="button primary" onClick={listen}>{playhead === null ? (shown ? "▶ 다시 듣기" : "▶ 능선 듣기") : "■ 멈춤"}</button>
      {canTurn && <button className="button" onClick={() => go(turnAround(scenes, at))}>↻ 다른 방향 보기</button>}
      <button className="button" onClick={() => go(nextViewpoint(scenes, at))}>다른 산으로 →</button>
      <Link className="button" href="/walk">2장 도시로 · 광화문 걷기 →</Link>
      {!shown && playhead === null && <button className="link-button" onClick={reveal}>정답 먼저 보기</button>}
      {shown && song && <button className="link-button" onClick={() => onFindSong(song.id)}>이 노래가 숨은 다른 곳 →</button>}
    </div>
  </section>;
}
