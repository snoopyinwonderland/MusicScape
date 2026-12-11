"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { rich, useLang } from "@/components/Lang";
import { ScenePreview } from "@/components/ScenePreview";
import { PhraseStaff } from "@/components/PhraseStaff";
import { barEvents } from "@/lib/expedition";
import { play, stopPlayback } from "@/lib/player";
import { composerName, placeName, songTitle } from "@/lib/i18n/names";
import { compassName, nextViewpoint, turnAround, type Showcase } from "@/lib/showcase";

interface Props {
  showcase: Showcase;
  /** Open "where else is this song hidden?" for a song id. */
  onFindSong: (id: string) => void;
}

/** Opening screen: a real ridge seen from a landmark, played on the music box; the song is named after. */
export function ShowcaseHero({ showcase, onFindSong }: Props) {
  const { lang, t } = useLang();
  const { scenes, songs } = showcase;
  const [at, setAt] = useState(0);
  const [playhead, setPlayhead] = useState<number | null>(null);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());

  // A different landscape on each visit (after the first render, so server and client agree).
  useEffect(() => {
    const starts = scenes.map((s, i) => (i === 0 || s.viewpoint !== scenes[i - 1].viewpoint ? i : -1)).filter((i) => i >= 0);
    setAt(starts[Math.floor(Math.random() * starts.length)] ?? 0);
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

  return <section className="hero" aria-label={t("hero.aria")}>
    <p className="hero-where">
      {rich(t("hero.where", { dir: compassName(place.heading, lang) }), { place: <b>{placeName(scene.viewpoint, lang)}</b> })}
    </p>
    <div className="hero-scene">
      <ScenePreview bar={scene.bar} place={place} finders={[]} finderArt={null} playhead={playhead} caption="" tape="ridge" />
      {playhead === null && !shown && <button className="hero-play" onClick={listen} aria-label={t("hero.playAria")}>▶</button>}
    </div>
    <PhraseStaff bar={scene.bar} playhead={playhead} />
    <div className="hero-answer" aria-live="polite">
      {shown && song
        ? <>
            <span className="hero-song">♪ {songTitle(song, lang)}</span>
            <span className="muted"> · {composerName(song.composer, lang)} · {t("common.likeness", { n: Math.round(place.score * 100) })}</span>
          </>
        : <span className="muted">{t(playhead === null ? "hero.question" : "hero.playing")}</span>}
    </div>
    <div className="hero-actions">
      <button className="button primary" onClick={listen}>{t(playhead === null ? (shown ? "hero.listenAgain" : "common.listenRidge") : "common.stop")}</button>
      {canTurn && <button className="button" onClick={() => go(turnAround(scenes, at))}>{t("hero.turn")}</button>}
      <button className="button" onClick={() => go(nextViewpoint(scenes, at))}>{t("hero.nextMountain")}</button>
      <Link className="button" href="/walk">{t("hero.walk")}</Link>
      {!shown && playhead === null && <button className="link-button" onClick={reveal}>{t("hero.reveal")}</button>}
      {shown && song && <button className="link-button" onClick={() => onFindSong(song.id)}>{t("hero.elsewhere")}</button>}
    </div>
  </section>;
}
