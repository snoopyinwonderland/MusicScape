"use client";

import { forwardRef, useEffect, useState } from "react";

import { ExpeditionMap } from "@/components/ExpeditionMap";
import { rich, useLang } from "@/components/Lang";
import { ScenePreview } from "@/components/ScenePreview";
import { PhraseStaff } from "@/components/PhraseStaff";
import { barEvents } from "@/lib/expedition";
import { composerName, placeName, songTitle } from "@/lib/i18n/names";
import { play, stopPlayback } from "@/lib/player";
import {
  compassName, parseSongFinds, songShelf, songUrl, type Showcase, type SongFinds,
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
  const { lang, t } = useLang();
  const [query, setQuery] = useState("");
  const [finds, setFinds] = useState<SongFinds | null>(null);
  const [error, setError] = useState(false);
  const [active, setActive] = useState(0);
  const [playhead, setPlayhead] = useState<number | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    stopPlayback();
    setPlayhead(null);
    setActive(0);
    setFinds(null);
    setError(false);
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
      .catch(() => { if (current) setError(true); });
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
    const text = t("finder.shareText", { song: songTitle(finds, lang), area: placeName(showcase.area, lang) });
    try {
      if (navigator.share) await navigator.share({ title: "MusicScape", text, url });
      else { await navigator.clipboard.writeText(`${text} ${url}`); setNotice(t("finder.copied")); }
    } catch {
      // share sheet closed
    }
  }

  return <section className="song-finder" ref={ref} aria-label={t("finder.title")}>
    <h2>{t("finder.title")}</h2>
    <p className="muted">{t("finder.intro", { area: placeName(showcase.area, lang) })}</p>
    <input className="song-search" type="search" value={query} placeholder={t("finder.placeholder")}
      onChange={(e) => setQuery(e.target.value)} aria-label={t("finder.searchAria")} />
    <div className="song-chips" role="listbox" aria-label={t("finder.listAria")}>
      {matches.map((s) => <button key={s.id} role="option" aria-selected={selected === s.id}
        className={`song-chip${selected === s.id ? " on" : ""}`} onClick={() => onSelect(selected === s.id ? null : s.id)}>
        {songTitle(s, lang)}<small>{composerName(s.composer, lang)}</small>
      </button>)}
      {matches.length === 0 && <span className="muted">{t("finder.none", { n: showcase.songs.length })}</span>}
    </div>
    <p className="song-shelf-more muted">
      {total > matches.length
        ? (query.trim() ? t("finder.moreFound", { total, shown: matches.length }) : t("finder.moreAll", { total }))
        : null}
      {" "}<button className="link-button" onClick={surprise}>{t("finder.any")}</button>
    </p>

    {error && <p className="error">{t("finder.loadFailed")}</p>}
    {selected && !finds && !error && <p className="muted">{t("finder.searching")}</p>}
    {finds && bar && place && <div className="song-result">
      <h3>{t("finder.places", { song: songTitle(finds, lang), n: finds.bars.length })}</h3>
      <div className="find-tabs" role="tablist">
        {finds.bars.map((b, i) => <button key={b.places[0].id} role="tab" aria-selected={i === active}
          className={i === active ? "on" : ""} onClick={() => choose(i)}>
          {placeName(b.places[0].label ?? "", lang)}
        </button>)}
      </div>
      <p className="find-where">
        {rich(t("finder.where"), {
          place: <b>{placeName(place.label ?? "", lang)}</b>,
          look: <b>{t("finder.look", { dir: compassName(place.heading, lang), deg: Math.round(place.heading) })}</b>,
        })}{" "}<span className="muted">{t("common.likeness", { n: Math.round(place.score * 100) })}</span>
      </p>
      <ScenePreview bar={bar} place={place} finders={[]} finderArt={null} playhead={playhead} caption="" tape="ridge" />
      <PhraseStaff bar={bar} playhead={playhead} />
      <div className="hero-actions">
        <button className="button primary" onClick={listen}>{t(playhead === null ? "common.listenRidge" : "common.stop")}</button>
        <button className="button" onClick={share}>{t("finder.share")}</button>
      </div>
      {notice && <p className="muted" role="status">{notice}</p>}
      <div className="exp-map-wrap song-map">
        <ExpeditionMap event={finds} collected={new Set()} highlight={null} selected={place.id}
          onSelect={(_, id) => choose(Math.max(0, finds.bars.findIndex((b) => b.places[0].id === id)))} />
      </div>
      <small className="muted">{t("finder.note")}</small>
    </div>}
  </section>;
});
