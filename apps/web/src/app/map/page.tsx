"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { ConditionControls, ConditionsLine, useCaptureConditions } from "@/components/CaptureConditions";
import { warningText } from "@/components/AnalysisSummary";
import { DirectionDial } from "@/components/DirectionDial";
import { FIRST_POINT, ListeningMap, type MapPoint } from "@/components/ListeningMap";
import { MatchList, matchKey } from "@/components/MatchList";
import { SoundPanel } from "@/components/SoundPanel";
import { getView, scanViews } from "@/lib/api";
import type { Conditions, MusicMatch, ScanDirection, ScanResponse } from "@/lib/types";
import { useContourPlayback } from "@/lib/useContourPlayback";
import { choicesFor } from "@/lib/conditions";
import { takeMapStart, type MapStart, type PhotoView } from "@/lib/mapStart";
import { getPosition, readOrientation, requestOrientationPermission } from "@/lib/sensors";
import { compassLabel, facesPhoto, HFOV, normalizeHeading, ridgeLine, ridgePath, stretch, windowFromPanorama } from "@/lib/viewMap";
import "./map.css";

interface Result {
  conditions: Conditions;
  samples: (number | null)[];
  matches: MusicMatch[];
  warnings: string[];
}

function fromScan(scan: ScanResponse, direction: ScanDirection, hfov: number): Result {
  return { conditions: scan.conditions, samples: windowFromPanorama(scan.panorama_deg, direction.heading_deg, 128, hfov),
    matches: [direction.best], warnings: scan.warnings };
}

export default function MapPage() {
  const conditions = useCaptureConditions();
  const [point, setPoint] = useState(FIRST_POINT);
  const [heading, setHeading] = useState(85);
  const [result, setResult] = useState<Result | null>(null);
  const [scan, setScan] = useState<ScanResponse | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [focus, setFocus] = useState<MapPoint | null>(null);
  const [located, setLocated] = useState<{ accuracy: number | null; compass: boolean } | null>(null);
  const [locating, setLocating] = useState(false);
  const [photo, setPhoto] = useState<PhotoView | null>(null);
  const [autoCompare, setAutoCompare] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const start = useRef<MapStart | null | undefined>(undefined);
  const audio = useContourPlayback(result?.samples);
  const hfov = photo?.hfov ?? HFOV;
  useEffect(() => () => pending.current?.abort(), []);
  // Arriving from a photo result: start where (and as) the photo was taken. Kept in a ref because the
  // hand-off is read once and dev mode runs effects twice; the conditions hook reloads its own on each run.
  useEffect(() => {
    if (start.current === undefined) start.current = takeMapStart();
    const s = start.current;
    if (!s) return;
    const p = { lat: s.lat, lon: s.lon };
    setPoint(p); setFocus(p);
    if (s.heading !== null) setHeading(normalizeHeading(Math.round(s.heading)));
    if (s.photo) {
      setPhoto(s.photo);
      conditions.preset(choicesFor(s.photo.eyeHeightM, s.photo.eyeHeightChosen, s.photo.visibilityKm));
      if (s.autoCompare) setAutoCompare(true);
    }
  }, []);
  // "지도 결과와 비교": once the photo's point, view and conditions have landed in state, compute it.
  useEffect(() => {
    if (!autoCompare || !photo || !conditions.settings) return;
    setAutoCompare(false);
    facePhoto();
  });

  /** Ask for the device's position (and compass) and put the point and heading there. */
  async function locate() {
    // iOS only shows the compass prompt from a tap, so ask before anything awaits.
    // Whatever it answers, try the compass anyway: without it the reading just times out empty.
    await requestOrientationPermission().catch(() => false);
    setLocating(true); setError("");
    try {
      const [pos, ori] = await Promise.all([getPosition(), readOrientation()]);
      const p = { lat: pos.lat, lon: pos.lon };
      selectPoint(p); setFocus(p);
      const compass = ori.heading_deg !== null;
      if (ori.heading_deg !== null) setHeading(normalizeHeading(Math.round(ori.heading_deg)));
      setLocated({ accuracy: pos.accuracy_m, compass });
    } catch (e) {
      setError(e instanceof Error ? e.message : "위치를 가져오지 못했습니다.");
    } finally { setLocating(false); }
  }

  function clearView() {
    pending.current?.abort();
    setBusy(""); setError(""); setResult(null);
  }
  function selectPoint(p: MapPoint) {
    clearView(); setScan(null); setPoint(p);
  }
  function turn(v: number) {
    if (heading === v) return;
    clearView(); setHeading(v);
  }
  function showDirection(s: ScanResponse, d: ScanDirection) {
    setHeading(d.heading_deg); setResult(fromScan(s, d, hfov));
  }
  /** Turn to the photo's heading and compute that view. */
  function facePhoto() {
    if (!photo) return;
    const h = normalizeHeading(Math.round(photo.heading));
    setHeading(h);
    void listen("view", h);
  }
  function dropPhoto() {
    clearView(); setScan(null); setPhoto(null);
  }
  async function listen(mode: "view" | "scan", towards = heading) {
    if (!conditions.settings) return;
    clearView();
    const request = new AbortController();
    pending.current = request;
    setBusy(mode);
    try {
      if (mode === "view") {
        const v = await getView({ ...point, ...conditions.settings, hfov_deg: hfov, heading_deg: towards }, request.signal);
        if (request.signal.aborted) return;
        setResult({ conditions: v.conditions, samples: v.horizon.samples, matches: v.matches, warnings: v.warnings });
        conditions.record(point, v.conditions);
      } else {
        const s = await scanViews({ ...point, ...conditions.settings, hfov_deg: hfov }, request.signal);
        if (request.signal.aborted) return;
        setScan(s);
        conditions.record(point, s.conditions);
        const best = s.directions.find(d => d.heading_deg === s.best_heading_deg);
        if (best) showDirection(s, best);
        else setResult({ conditions: s.conditions, samples: windowFromPanorama(s.panorama_deg, heading, 128, hfov), matches: [], warnings: s.warnings });
      }
    } catch (e) {
      if (!request.signal.aborted) setError(e instanceof Error ? e.message : "지형을 불러오지 못했습니다.");
    } finally { if (!request.signal.aborted) setBusy(""); }
  }
  const available = result?.samples.some(v => v !== null);
  const label = `${compassLabel(heading)} ${heading}°`;
  const photoHere = photo !== null && facesPhoto(heading, photo.heading);
  const photoLine = useMemo(() => photo ? ridgeLine(stretch(photo.samples)) : "", [photo]);
  return <main className="map-page">
    <header className="map-header"><Link href="/" className="wordmark">MusicScape</Link>
      <nav aria-label="탐색 방식"><Link href="/">{photo ? "← 사진 결과로" : "사진 분석"}</Link><Link href="/map" aria-current="page">지도 탐색</Link></nav>
    </header>
    <div className="map-workspace">
      <section className="map-pane" aria-label="관측 지도">
        <ListeningMap point={point} heading={heading} fov={hfov} directions={scan?.directions ?? []} onSelect={selectPoint} focus={focus}/>
        <div className="map-caption"><span className="locator-symbol" aria-hidden="true">⌖</span>
          <span>{Math.abs(point.lat).toFixed(4)}° {point.lat >= 0 ? "N" : "S"} · {Math.abs(point.lon).toFixed(4)}° {point.lon >= 0 ? "E" : "W"}</span>
        </div>
      </section>
      <section className="map-sheet" aria-label="숨은 멜로디 탐색">
        <h1>숨은 멜로디 찾기</h1>
        <p className="map-guide">지도를 눌러 지점을 고르고, 다이얼을 돌려 보세요.</p>
        {photo && <div className="photo-view" role="status">
          <p><strong>사진과 같은 시야로 계산합니다</strong> 화각 {Number(photo.hfov.toFixed(1))}° · 사진 방향{" "}
            {compassLabel(photo.heading)} {Math.round(photo.heading)}° · 촬영 조건도 사진 분석 때와 같게 맞췄습니다.</p>
          <div>
            <button type="button" className="button small primary" disabled={!!busy || !conditions.settings} onClick={facePhoto}>
              사진 방향으로 비교
            </button>
            <button type="button" className="button small" disabled={!!busy} onClick={dropPhoto}>사진 기준 해제</button>
          </div>
        </div>}
        <div className="locate-row">
          <button type="button" className="button" disabled={locating || !!busy} onClick={locate}>
            {locating ? "위치 찾는 중…" : "⌖ 내 위치와 방향"}
          </button>
          <small>{located
            ? `GPS ±${located.accuracy !== null ? Math.round(located.accuracy) : "?"}m · ${located.compass ? "휴대폰이 향한 방향으로 맞췄습니다" : "방향 센서가 없어 방향은 그대로입니다"}`
            : "브라우저가 위치(와 방향) 권한을 물으면 허용해 주세요. 위치는 이 화면과 PC의 분석 서버에서만 씁니다."}</small>
        </div>
        <div className="direction-row"><DirectionDial heading={heading} onChange={turn}/>
          <div><span>바라보는 방향</span><strong>{compassLabel(heading)} <b>{heading}°</b></strong></div>
          <small>화각 {Number(hfov.toFixed(1))}°{photo ? " (사진)" : ""}</small></div>
        <ConditionControls state={{ ...conditions, change: next => {
          conditions.change(next); clearView(); setScan(null);
        } }} disabled={!!busy}/>
        <div className="map-actions">
          <button className="button" disabled={!!busy || !conditions.settings} onClick={() => listen("view")}>{busy === "view" ? "능선 계산 중…" : "이 방향 듣기"}</button>
          <button className="button primary" disabled={!!busy || !conditions.settings} onClick={() => listen("scan")}>{busy === "scan" ? "방향 탐색 중…" : "숨은 멜로디 찾기"}</button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {scan && scan.directions.length > 0 && <div className="scan-headings" aria-label="방향별 일치율">
          {scan.directions.map(d => <button type="button" key={d.heading_deg} aria-pressed={d.heading_deg === heading}
            onClick={() => { clearView(); showDirection(scan, d); }}>{d.heading_deg}° · {Math.round(d.best.similarity*100)}%</button>)}
        </div>}
        {result && <>
          <figure className="ridge"><figcaption><strong>추정 경관</strong><span>{label}</span></figcaption>
            {available ? <svg role="img" aria-label={`${label} 방향의 추정 능선`} viewBox="0 0 640 120" preserveAspectRatio="none">
              <path d={ridgePath(result.samples)} fill="#347f72"/>
              {photoHere && <path className="photo-line" d={photoLine}/>}
              {audio.playhead !== null && <line x1={640*audio.playhead} x2={640*audio.playhead} y1="0" y2="120" stroke="white" strokeWidth="2"/>}
            </svg> : <p>이 지점에 표시할 지평선이 없습니다.</p>}
            {photo && available && (photoHere
              ? <p className="ridge-key"><i className="map-swatch"/>지도로 계산한 능선 <i className="photo-swatch"/>사진에서 찾은 윤곽
                <small>둘 다 위아래 범위를 맞춰 모양만 비교합니다. 어긋난 곳은 가까운 건물·나무이거나 지도에 없는 지형일 수 있습니다.</small></p>
              : <p className="ridge-key"><small>사진 윤곽은 사진 방향({Math.round(photo.heading)}°)에서만 겹쳐 보입니다.</small></p>)}
          </figure>
          <ConditionsLine value={result.conditions}/>
          {result.warnings.length > 0 && <ul className="map-warnings">{result.warnings.map(w =>
            <li key={w}>{w.startsWith("query_too_simple") ? "이 방향의 굴곡이 적습니다. 다른 방향도 살펴보세요." : warningText(w)}</li>)}</ul>}
          {available && <SoundPanel settings={audio.sound} onChange={audio.setSound} playing={audio.playing === "skyline"}
            onToggle={audio.toggleSkyline} disabled={!available} suggestedKey={result.matches[0] ? matchKey(result.matches[0]) : null}/>}
          <h2>어울리는 음악</h2>
          <MatchList matches={result.matches} playingId={audio.playing} playhead={audio.playhead} onTogglePlay={audio.toggleMatch}
            contour={result.samples}/>
        </>}
        <footer className="geo-credit">지형 · Copernicus WorldDEM-30　건물 · 국토교통부 / © OpenStreetMap contributors
          <details><summary>지형 데이터 이용 조건</summary>Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.
          The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.</details>
        </footer>
      </section>
    </div>
  </main>;
}
