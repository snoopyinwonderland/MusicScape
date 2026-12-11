"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { ExpeditionEnding } from "@/components/ExpeditionEnding";
import { ExpeditionMap } from "@/components/ExpeditionMap";
import { rich, useLang } from "@/components/Lang";
import { ScenePreview } from "@/components/ScenePreview";
import {
  askedBar, askUrl, barEvents, clearProgress, collect, demoFill, EMPTY, finders, isComplete,
  loadProgress, openBars, parseEvent, requiredBars, saveProgress,
  type ExpeditionEvent, type Progress,
} from "@/lib/expedition";
import { songTitle } from "@/lib/i18n/names";
import { pitchRange } from "@/lib/inkScene";
import { play, stopPlayback } from "@/lib/player";
import type { Instrument } from "@/lib/samples";
import "./expedition.css";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
const NAME_KEY = "musicscape.expedition.name";
// The music box leads: slow and soft, so a fragment can play wherever the player looks.
const MEMBERS = ["music_box", "cello"] as const satisfies Instrument[];

function eventId(): string {
  const id = new URLSearchParams(window.location.search).get("event") ?? "ode-to-joy";
  return /^[a-z0-9-]{1,64}$/.test(id) ? id : "ode-to-joy";
}

export default function ExpeditionPage() {
  const { lang, t } = useLang();
  const [event, setEvent] = useState<ExpeditionEvent | null>(null);
  const [error, setError] = useState(false);
  const [progress, setProgress] = useState<Progress>(EMPTY);
  const [selected, setSelected] = useState<{ bar: number; place: string } | null>(null);
  const [asked, setAsked] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [instrument, setInstrument] = useState<Instrument>("music_box");
  const [playhead, setPlayhead] = useState<number | null>(null);
  const [finderArt, setFinderArt] = useState<HTMLImageElement | null>(null);
  const [ending, setEnding] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const id = eventId();
    fetch(`${BASE}/expeditions/${id}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data) => {
        const parsed = parseEvent(data);
        if (!parsed) throw new Error("format");
        setEvent(parsed);
        setProgress(loadProgress(parsed.id));
        setAsked(askedBar(window.location.search, parsed));
      })
      .catch(() => setError(true));
    setName(localStorage.getItem(NAME_KEY) ?? "");
    return () => stopPlayback();
  }, []);

  const update = useCallback((next: Progress) => {
    if (!event) return;
    setProgress(next);
    saveProgress(event.id, next);
  }, [event]);

  const open = useMemo(() => (event ? openBars(event, progress) : new Set<number>()), [event, progress]);
  const collected = useMemo(() => new Set(progress.finds.map((f) => f.place)), [progress]);
  const range = useMemo(() => (event ? pitchRange(event.bars) : undefined), [event]);
  const required = event ? requiredBars(event) : [];
  const complete = event ? isComplete(event, progress) : false;
  const bar = event && selected ? event.bars.find((b) => b.index === selected.bar) ?? null : null;
  const place = bar?.places.find((p) => p.id === selected?.place) ?? null;
  const mineHere = !!place && progress.finds.some((f) => f.place === place.id && f.mine);

  const select = useCallback((barIndex: number, placeId: string) => {
    stopPlayback();
    setPlayhead(null);
    setSelected({ bar: barIndex, place: placeId });
  }, []);

  function listen() {
    if (!bar || !event) return;
    play(barEvents(bar), {
      bpm: event.bpm, instrument,
      onProgress: (p) => setPlayhead(p),
      onEnd: () => setPlayhead(null),
    });
  }

  function take() {
    if (!event || !bar || !place) return;
    const who = name.trim();
    if (!who) { setNotice(t("exp.needName")); return; }
    localStorage.setItem(NAME_KEY, who);
    const wasComplete = isComplete(event, progress);
    const next = collect(event, progress, bar.index, place.id, who, true);
    update(next);
    setNotice(!wasComplete && isComplete(event, next)
      ? t("exp.lastOpened")
      : t(wasComplete ? "exp.encoreJoined" : "exp.opened", { n: bar.index + 1 }));
  }

  async function ask(barIndex: number) {
    const url = askUrl(window.location.href, barIndex);
    const text = t("exp.askText", { n: barIndex + 1 });
    try {
      if (navigator.share) await navigator.share({ title: t("exp.shareTitle"), text, url });
      else { await navigator.clipboard.writeText(`${text} ${url}`); setNotice(t("exp.askCopied")); }
    } catch {
      // share sheet closed
    }
  }

  if (error) return <main className="expedition-page"><p className="error">{t("exp.loadFailed")}</p><Link href="/">{t("common.back")}</Link></main>;
  if (!event) return <main className="expedition-page"><p>{t("exp.loading")}</p></main>;
  const title = songTitle(event, lang);

  return <main className="expedition-page">
    <header className="exp-head">
      <Link href="/" className="back" aria-label={t("common.home")}>←</Link>
      <div>
        <h1>{t("exp.title", { title })}</h1>
        <p>{t("exp.intro")}</p>
      </div>
      <img className="trail-friends" src={`${BASE}/expeditions/trail-friends.webp`}
        width={112} height={56} alt={t("exp.friendsAlt")}
        onLoad={(e) => setFinderArt(e.currentTarget)} />
    </header>

    <section className="score-strip" aria-label={t("exp.scoreAria")}>
      {event.bars.map((b) => {
        const people = finders(progress, b.index).length;
        const state = !b.required ? "bridge" : open.has(b.index) ? "open" : "closed";
        return <button key={b.index} className={`bar-cell ${state}${asked === b.index ? " asked" : ""}`}
          disabled={!b.required} title={t(b.required ? "common.bar" : "exp.barBridgeTitle", { n: b.index + 1 })}
          onClick={() => b.places[0] && select(b.index, b.places[0].id)}>
          <b>{b.index + 1}</b>
          <small>{state === "bridge" ? t("exp.bridge") : state === "open" ? t("exp.people", { n: people }) : "?"}</small>
        </button>;
      })}
      <span className="score-count">{t("exp.count", { open: open.size, total: required.length })}</span>
    </section>

    {asked !== null && !open.has(asked) && <p className="asked-note">{rich(t("exp.asked"), { bar: <b>{t("common.bar", { n: asked + 1 })}</b> })}</p>}

    <div className="exp-map-wrap">
      <ExpeditionMap event={event} collected={collected} highlight={asked} selected={selected?.place ?? null} onSelect={select} />
    </div>

    {complete && <div className="premiere">
      <span>{progress.finds.some((f) => f.encore) ? t("exp.encoreOn") : ""}{t("exp.complete")}</span>
      <button className="primary" onClick={() => setEnding(true)}>{t("exp.watch")}</button>
    </div>}

    {bar && place && <section className="place-sheet" aria-label={t("exp.fragment", { n: bar.index + 1 })}>
      <div className="sheet-head">
        <b>{t("exp.fragment", { n: bar.index + 1 })}</b>
        <span>{t("exp.placeMeta", { score: Math.round(place.score * 100), deg: Math.round(place.heading) })}</span>
        <button className="close" aria-label={t("common.close")} onClick={() => { stopPlayback(); setSelected(null); }}>×</button>
      </div>
      <ScenePreview finderArt={finderArt} bar={bar} place={place} finders={finders(progress, bar.index).filter((f) => f.place === place.id)} playhead={playhead} range={range} />
      <div className="members" role="radiogroup" aria-label={t("exp.membersAria")}>
        {MEMBERS.map((m) => <label key={m}>
          <input type="radio" name="member" checked={instrument === m} onChange={() => setInstrument(m)} /> {t(`exp.member.${m}`)}
        </label>)}
      </div>
      <div className="sheet-actions">
        <button onClick={playhead === null ? listen : () => { stopPlayback(); setPlayhead(null); }}>
          {t(playhead === null ? "exp.listen" : "common.stop")}
        </button>
        {mineHere ? <span className="done">{t("exp.mine")}</span> : <>
          <input className="name" value={name} maxLength={16} placeholder={t("exp.nick")}
            onChange={(e) => setName(e.target.value)} aria-label={t("exp.nick")} />
          <button className="primary" onClick={take}>{t(complete ? "exp.encore" : "exp.collect")}</button>
        </>}
      </div>
      {open.size > 0 && !complete && <div className="ask-row">
        <span>{t("exp.askRow")}</span>
        {required.filter((b) => !open.has(b.index)).slice(0, 6).map((b) =>
          <button key={b.index} onClick={() => ask(b.index)}>{t("exp.askBar", { n: b.index + 1 })}</button>)}
      </div>}
    </section>}

    {notice && <p className="exp-notice" role="status" onClick={() => setNotice("")}>{notice}</p>}

    <footer className="exp-foot">
      <span>{t("exp.foot")}</span>
      {!complete && <button onClick={() => update(demoFill(event, progress))}>{t("exp.demo")}</button>}
      <button onClick={() => { clearProgress(event.id); setProgress(EMPTY); setEnding(false); }}>{t("exp.reset")}</button>
    </footer>

    {ending && <ExpeditionEnding finderArt={finderArt} event={event} progress={progress} instrument={instrument} onClose={() => { stopPlayback(); setEnding(false); }} />}
  </main>;
}
