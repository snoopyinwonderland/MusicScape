"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { ExpeditionEnding } from "@/components/ExpeditionEnding";
import { ExpeditionMap } from "@/components/ExpeditionMap";
import { ScenePreview } from "@/components/ScenePreview";
import {
  askedBar, askUrl, barEvents, clearProgress, collect, demoFill, EMPTY, finders, isComplete,
  loadProgress, openBars, parseEvent, requiredBars, saveProgress,
  type ExpeditionEvent, type Progress,
} from "@/lib/expedition";
import { pitchRange } from "@/lib/inkScene";
import { play, stopPlayback } from "@/lib/player";
import type { Instrument } from "@/lib/samples";
import "./expedition.css";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
const NAME_KEY = "musicscape.expedition.name";
// The music box leads: slow and soft, so a fragment can play wherever the player looks.
const MEMBERS: { id: Instrument; label: string }[] = [
  { id: "music_box", label: "또각 · 뮤직박스" },
  { id: "cello", label: "동글 · 첼로" },
];

function eventId(): string {
  const id = new URLSearchParams(window.location.search).get("event") ?? "ode-to-joy";
  return /^[a-z0-9-]{1,64}$/.test(id) ? id : "ode-to-joy";
}

export default function ExpeditionPage() {
  const [event, setEvent] = useState<ExpeditionEvent | null>(null);
  const [error, setError] = useState("");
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
      .catch(() => setError("원정대 정보를 불러오지 못했습니다."));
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
    if (!who) { setNotice("수집하려면 먼저 별명을 적어 주세요."); return; }
    localStorage.setItem(NAME_KEY, who);
    const wasComplete = isComplete(event, progress);
    const next = collect(event, progress, bar.index, place.id, who, true);
    update(next);
    setNotice(!wasComplete && isComplete(event, next)
      ? "마지막 마디가 열렸습니다! 초연을 볼 수 있어요."
      : wasComplete ? `${bar.index + 1}마디에 앙코르로 합류했습니다.` : `${bar.index + 1}마디를 열었습니다.`);
  }

  async function ask(barIndex: number) {
    const url = askUrl(window.location.href, barIndex);
    const text = `내가 찾은 마디도 있어. ${barIndex + 1}마디를 맡아 줄래?`;
    try {
      if (navigator.share) await navigator.share({ title: "MusicScape 원정대", text, url });
      else { await navigator.clipboard.writeText(`${text} ${url}`); setNotice("부탁 링크를 복사했습니다."); }
    } catch {
      // share sheet closed
    }
  }

  if (error) return <main className="expedition-page"><p className="error">{error}</p><Link href="/">← 처음으로</Link></main>;
  if (!event) return <main className="expedition-page"><p>원정대 정보를 불러오는 중…</p></main>;

  return <main className="expedition-page">
    <header className="exp-head">
      <Link href="/" className="back">←</Link>
      <div>
        <h1>팬 원정대 · {event.title}</h1>
        <p>지도에 숨은 선율 조각을 모으면 곡이 완성됩니다. 모두 모이면 찾은 사람 모두가 나오는 공연이 열려요.</p>
      </div>
      <img className="trail-friends" src={`${BASE}/expeditions/trail-friends.webp`}
        width={112} height={56} alt="목도리를 두른 시골 쥐와 카메라를 든 다람쥐 원정대원"
        onLoad={(e) => setFinderArt(e.currentTarget)} />
    </header>

    <section className="score-strip" aria-label="공동 악보">
      {event.bars.map((b) => {
        const people = finders(progress, b.index).length;
        const state = !b.required ? "bridge" : open.has(b.index) ? "open" : "closed";
        return <button key={b.index} className={`bar-cell ${state}${asked === b.index ? " asked" : ""}`}
          disabled={!b.required} title={b.required ? `${b.index + 1}마디` : `${b.index + 1}마디 · 이음 마디`}
          onClick={() => b.places[0] && select(b.index, b.places[0].id)}>
          <b>{b.index + 1}</b>
          <small>{state === "bridge" ? "이음" : state === "open" ? `${people}명` : "?"}</small>
        </button>;
      })}
      <span className="score-count">{open.size}/{required.length} 마디</span>
    </section>

    {asked !== null && !open.has(asked) && <p className="asked-note">친구가 <b>{asked + 1}마디</b>를 부탁했어요. 반짝이는 아이콘을 찾아보세요.</p>}

    <div className="exp-map-wrap">
      <ExpeditionMap event={event} collected={collected} highlight={asked} selected={selected?.place ?? null} onSelect={select} />
    </div>

    {complete && <div className="premiere">
      <span>{progress.finds.some((f) => f.encore) ? "앙코르 합류 중 · " : ""}곡이 완성됐습니다</span>
      <button className="primary" onClick={() => setEnding(true)}>공연 보기</button>
    </div>}

    {bar && place && <section className="place-sheet" aria-label={`${bar.index + 1}마디 조각`}>
      <div className="sheet-head">
        <b>{bar.index + 1}마디 조각</b>
        <span>닮음 {Math.round(place.score * 100)}점 · {Math.round(place.heading)}° 방향</span>
        <button className="close" aria-label="닫기" onClick={() => { stopPlayback(); setSelected(null); }}>×</button>
      </div>
      <ScenePreview finderArt={finderArt} bar={bar} place={place} finders={finders(progress, bar.index).filter((f) => f.place === place.id)} playhead={playhead} range={range} />
      <div className="members" role="radiogroup" aria-label="연주할 단원">
        {MEMBERS.map((m) => <label key={m.id}>
          <input type="radio" name="member" checked={instrument === m.id} onChange={() => setInstrument(m.id)} /> {m.label}
        </label>)}
      </div>
      <div className="sheet-actions">
        <button onClick={playhead === null ? listen : () => { stopPlayback(); setPlayhead(null); }}>
          {playhead === null ? "▶ 능선과 선율 듣기" : "■ 멈춤"}
        </button>
        {mineHere ? <span className="done">내가 수집한 조각</span> : <>
          <input className="name" value={name} maxLength={16} placeholder="별명"
            onChange={(e) => setName(e.target.value)} aria-label="별명" />
          <button className="primary" onClick={take}>{complete ? "앙코르 합류" : "조각 수집"}</button>
        </>}
      </div>
      {open.size > 0 && !complete && <div className="ask-row">
        <span>못 찾은 마디를 친구에게 맡겨 보세요:</span>
        {required.filter((b) => !open.has(b.index)).slice(0, 6).map((b) =>
          <button key={b.index} onClick={() => ask(b.index)}>{b.index + 1}마디 부탁</button>)}
      </div>}
    </section>}

    {notice && <p className="exp-notice" role="status" onClick={() => setNotice("")}>{notice}</p>}

    <footer className="exp-foot">
      <span>시제품: 진행 상황은 이 브라우저에만 저장됩니다. 위치는 묻지 않습니다.</span>
      {!complete && <button onClick={() => update(demoFill(event, progress))}>데모: 다른 팬들이 나머지 찾기</button>}
      <button onClick={() => { clearProgress(event.id); setProgress(EMPTY); setEnding(false); }}>진행 초기화</button>
    </footer>

    {ending && <ExpeditionEnding finderArt={finderArt} event={event} progress={progress} instrument={instrument} onClose={() => { stopPlayback(); setEnding(false); }} />}
  </main>;
}
