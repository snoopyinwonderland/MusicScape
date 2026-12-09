"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { PhraseStaff } from "@/components/PhraseStaff";
import { ScenePreview } from "@/components/ScenePreview";
import { WalkMap } from "@/components/WalkMap";
import { barEvents } from "@/lib/expedition";
import { saveMapStart } from "@/lib/mapStart";
import { play, stopPlayback } from "@/lib/player";
import { barKey, compassName, phraseName } from "@/lib/showcase";
import {
  collections, facesPhrase, joinedEvents, loadCollected, lookBar, lookPlace, parseWalk, poseAt, saveCollected,
  stopBetween, turnBetween, type Walk, type WalkSpot,
} from "@/lib/walk";
import "./walk.css";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
const SPEED = 16; // meters per second on screen (a stroll would take too long)
const TURN = 15; // degrees per turn button

type Phase = "start" | "walk" | "stop" | "end";

function walkId(): string {
  const id = new URLSearchParams(window.location.search).get("route") ?? "gwanghwamun";
  return /^[a-z0-9-]{1,64}$/.test(id) ? id : "gwanghwamun";
}

const norm = (deg: number) => ((deg % 360) + 360) % 360;

export default function WalkPage() {
  const [walk, setWalk] = useState<Walk | null>(null);
  const [error, setError] = useState("");
  const [phase, setPhase] = useState<Phase>("start");
  const [at, setAt] = useState(0);
  const [bearing, setBearing] = useState(0);
  const [stop, setStop] = useState<WalkSpot | null>(null);
  const [say, setSay] = useState("");
  const [playhead, setPlayhead] = useState<number | null>(null);
  const [collected, setCollected] = useState<string[]>([]);
  const [fast, setFast] = useState(false);
  const [boxPlaying, setBoxPlaying] = useState<string | null>(null);
  const atRef = useRef(0);
  const bearingRef = useRef(0);
  const visited = useRef(new Set<string>());
  const drag = useRef<{ x: number; bearing: number; width: number } | null>(null);

  useEffect(() => {
    const id = walkId();
    fetch(`${BASE}/walk/${id}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data) => {
        const parsed = parseWalk(data);
        if (!parsed) throw new Error("format");
        const start = poseAt(parsed.route, 0);
        bearingRef.current = start.bearing;
        setBearing(start.bearing);
        setWalk(parsed);
        setCollected(loadCollected(parsed.id));
        setSay("산에서는 능선이 노래했는데, 여기서는 지붕이 노래한대!");
      })
      .catch(() => setError("걷기 길을 불러오지 못했습니다."));
    return () => stopPlayback();
  }, []);

  const pose = useMemo(() => (walk ? poseAt(walk.route, at) : null), [walk, at]);

  const arrive = useCallback((spot: WalkSpot) => {
    setStop(spot);
    setPhase("stop");
    setSay("어? 무슨 소리지?");
  }, []);

  // Walking: advance along the street, the camera easing round the bends, until a stop or the end.
  useEffect(() => {
    if (phase !== "walk" || !walk) return;
    let last = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const from = atRef.current;
      const to = Math.min(walk.length_m, from + (fast ? SPEED * 3 : SPEED) * dt);
      const spot = stopBetween(walk.spots, from, to, visited.current);
      const next = spot ? spot.at : to;
      atRef.current = next;
      const target = poseAt(walk.route, next).bearing;
      bearingRef.current = norm(bearingRef.current + turnBetween(bearingRef.current, target) * Math.min(1, dt * 2.5));
      setAt(next);
      setBearing(bearingRef.current);
      if (spot) { arrive(spot); return; }
      if (next >= walk.length_m) {
        setPhase("end");
        setSay("도착! 지붕들이 부른 노래를 다 모았을까?");
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase, walk, fast, arrive]);

  // At a stop: ears up, then turn to where the sound comes from.
  useEffect(() => {
    if (phase !== "stop" || !stop) return;
    const target = stop.bar.places[0].heading;
    const from = bearingRef.current;
    const turn = turnBetween(from, target);
    let frame = 0;
    let begun = 0;
    const timer = window.setTimeout(() => {
      const tick = (now: number) => {
        begun ||= now;
        const t = Math.min(1, (now - begun) / 1400);
        const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
        bearingRef.current = norm(from + turn * eased);
        setBearing(bearingRef.current);
        if (t < 1) frame = requestAnimationFrame(tick);
        else setSay("저쪽 지붕선이 노래해!");
      };
      frame = requestAnimationFrame(tick);
    }, 700);
    return () => { window.clearTimeout(timer); cancelAnimationFrame(frame); };
  }, [phase, stop]);

  const key = useMemo(() => (stop ? barKey(stop.bar) : null), [stop]);
  const facing = !!stop && facesPhrase(stop, bearing);
  const shownBar = useMemo(() => {
    if (!walk || !stop || !key) return null;
    return facing ? stop.bar : lookBar(stop, bearing, walk.fov, walk.look_step, key);
  }, [walk, stop, key, facing, bearing]);
  const shownPlace = useMemo(() => {
    if (!walk || !stop) return null;
    return facing ? stop.bar.places[0] : lookPlace(stop, bearing, walk.fov, walk.look_step);
  }, [walk, stop, facing, bearing]);

  if (error) return <main className="walk-page"><p className="error">{error}</p><Link href="/">← 처음으로</Link></main>;
  if (!walk || !pose) return <main className="walk-page"><p className="muted">거리로 나가는 중…</p></main>;

  const found = new Set(collected);
  const heard = !!stop && found.has(stop.id);
  const song = stop ? walk.songs.find((s) => s.id === stop.song) : undefined;
  const box = collections(walk, collected);

  function silence() {
    stopPlayback();
    setPlayhead(null);
    setBoxPlaying(null);
  }

  function collect(spot: WalkSpot) {
    setCollected((ids) => {
      if (ids.includes(spot.id) || !walk) return ids;
      const next = [...ids, spot.id];
      saveCollected(walk.id, next);
      return next;
    });
  }

  /** Play what this direction sings: the stop's phrase when facing it, else the skyline's own line. */
  function listen(at = bearing) {
    if (!walk || !stop || !key) return;
    if (playhead !== null && at === bearing) { silence(); return; }
    const onPhrase = facesPhrase(stop, at);
    const bar = onPhrase ? stop.bar : lookBar(stop, at, walk.fov, walk.look_step, key);
    setBoxPlaying(null);
    play(barEvents(bar), {
      bpm: walk.bpm, instrument: "music_box",
      onProgress: (p) => setPlayhead(p),
      onEnd: () => {
        setPlayhead(null);
        if (onPhrase) { collect(stop); setSay("뮤직박스에 담았어!"); }
      },
    });
  }

  function face(next: number, sound = true) {
    if (!stop) return;
    let heading = norm(next);
    if (facesPhrase(stop, heading)) heading = stop.bar.places[0].heading;
    bearingRef.current = heading;
    setBearing(heading);
    setSay(facesPhrase(stop, heading) ? "여기! 이 방향이야." : "");
    if (sound) listen(heading);
  }

  function walkOn() {
    silence();
    if (stop) visited.current.add(stop.id);
    setStop(null);
    setSay("");
    setPhase("walk");
  }

  function restart() {
    silence();
    visited.current.clear();
    atRef.current = 0;
    setAt(0);
    setStop(null);
    setSay("");
    setPhase("walk");
  }

  function playBox(songId: string) {
    if (boxPlaying === songId) { silence(); return; }
    const group = box.find((c) => c.song.id === songId);
    if (!group || !walk) return;
    setPlayhead(null);
    setBoxPlaying(songId);
    play(joinedEvents(group.bars), { bpm: walk.bpm, instrument: "music_box", onEnd: () => setBoxPlaying(null) });
  }

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, bearing, width: e.currentTarget.clientWidth || 1 };
    if (playhead !== null) silence();
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || !walk) return;
    // Dragging the view right turns the body left, as when panning a panorama.
    const heading = norm(d.bearing - ((e.clientX - d.x) / d.width) * walk.fov);
    bearingRef.current = heading;
    setBearing(heading);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (d && Math.abs(e.clientX - d.x) > 4) face(bearingRef.current);
  };

  const stopPlace = stop?.bar.places[0];
  const progress = Math.round((at / walk.length_m) * 100);

  return <main className="walk-page">
    <header className="walk-head">
      <Link href="/" className="back" aria-label="처음으로">←</Link>
      <div>
        <h1>도시 걷기 · {walk.name}</h1>
        <p>2장 도시: 산에서 내려온 다람쥐가 광화문 거리를 걸어요. 지붕선이 노래하는 곳에서 멈춰 귀를 기울여요.</p>
      </div>
    </header>

    <div className="walk-map-wrap">
      <WalkMap walk={walk} lat={pose.lat} lon={pose.lon} bearing={bearing}
        mode={phase === "walk" ? "walk" : phase === "stop" ? "listen" : "idle"} say={say} found={found} />
      <div className="walk-progress" aria-label={`길의 ${progress}%`}><span style={{ width: `${progress}%` }} /></div>
    </div>

    <div className="walk-controls">
      {phase === "start" && <button className="button primary" onClick={() => setPhase("walk")}>▶ 걷기 시작</button>}
      {phase === "walk" && <>
        <button className="button" onClick={() => setPhase("start")}>■ 잠깐 서기</button>
        <label className="walk-fast"><input type="checkbox" checked={fast} onChange={(e) => setFast(e.target.checked)} /> 빨리 걷기</label>
      </>}
      {phase === "end" && <button className="button primary" onClick={restart}>↻ 처음부터 다시 걷기</button>}
      <span className="muted walk-count">소리 나는 곳 {walk.spots.length}곳 · 뮤직박스 {collected.length}/{walk.spots.length}</span>
    </div>

    {phase === "stop" && stop && stopPlace && shownBar && shownPlace && <section className="walk-scene" aria-label="들리는 풍경">
      <p className="walk-where">
        <b>{stopPlace.label}</b>에서 {compassName(bearing)}쪽({Math.round(bearing)}°)을 보면
        {facing ? <span className="walk-tag on">소리 나는 쪽</span> : <span className="walk-tag">이 방향의 윤곽 선율</span>}
      </p>
      <div className="walk-view" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        onPointerCancel={() => { drag.current = null; }}>
        <ScenePreview bar={shownBar} place={shownPlace} finders={[]} finderArt={null} playhead={playhead}
          caption={facing ? "" : "끌어서 몸 돌리기"} tape="ridge" buildings />
      </div>
      <PhraseStaff bar={shownBar} playhead={playhead} />
      <div className="walk-answer" aria-live="polite">
        {facing && heard && song
          ? <><span className="hero-song">♪ {song.ko}</span>
              <span className="muted"> · {song.composer} · {phraseName(stop.bar.index)} · 모양 닮음 {Math.round(stopPlace.score * 100)}점</span></>
          : <span className="muted">{facing
              ? (playhead === null ? "지붕선을 따라 연주해 볼까요? 다 들으면 곡 이름이 보여요." : "지붕선을 따라 연주하는 중…")
              : "다른 방향은 그 방향 윤곽이 그대로 선율이 돼요. 소리 나는 쪽으로 돌아가 보세요."}</span>}
      </div>
      <div className="walk-actions">
        <button className="button" onClick={() => face(bearing - TURN)} aria-label="왼쪽으로 돌기">↶</button>
        <button className="button primary" onClick={() => listen()}>{playhead === null ? "▶ 들어 보기" : "■ 멈춤"}</button>
        <button className="button" onClick={() => face(bearing + TURN)} aria-label="오른쪽으로 돌기">↷</button>
        {!facing && <button className="button" onClick={() => face(stopPlace.heading)}>소리 나는 쪽 보기</button>}
        <button className="button walk-on" onClick={walkOn}>계속 걷기 →</button>
      </div>
      <p className="walk-links">
        <Link href="/">여기서 직접 찍어 보기 →</Link>
        <Link href="/map" onClick={() => saveMapStart({ lat: stopPlace.lat, lon: stopPlace.lon, heading: bearing })}>
          지도 탐색에서 이 자리 계산하기 ↗</Link>
      </p>
      <p className="walk-note muted">
        지도 데이터(지형과 건물 높이)로 계산한 윤곽이에요. 가로수·간판·가로등은 없어서 실제로 보이는 모습과 다를 수 있어요.
        현장에서 찍어 보면 실제 윤곽으로 다시 들을 수 있어요. 광장은 사람이 많으니 주변을 살피며 찍어 주세요.
      </p>
    </section>}

    {phase === "end" && <section className="walk-scene">
      <p>서울광장에 도착했어요. 지붕선 {walk.spots.length}곳 중 {collected.length}곳의 소절을 모았어요.</p>
    </section>}

    <section className="walk-box" aria-label="뮤직박스">
      <h2>뮤직박스</h2>
      {box.length === 0
        ? <p className="muted">아직 비어 있어요. 소리 나는 곳에서 끝까지 들으면 그 소절이 담겨요.</p>
        : <ul>
            {box.map((c) => <li key={c.song.id}>
              <span><b>♪ {c.song.ko}</b> <span className="muted">{c.song.composer} · 소절 {c.bars.length}/{c.total}
                ({c.bars.map((b) => phraseName(b.index)).join(", ")})</span></span>
              <button className="button" onClick={() => playBox(c.song.id)}>
                {boxPlaying === c.song.id ? "■ 멈춤" : c.bars.length > 1 ? "▶ 이어 듣기" : "▶ 듣기"}</button>
            </li>)}
          </ul>}
      <p className="muted walk-note">같은 곡의 소절을 여러 개 모으면 곡 순서대로 이어서 들을 수 있어요.
        모은 소절은 이 브라우저에만 저장돼요.</p>
    </section>
  </main>;
}
