"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { ConditionControls, ConditionsLine, useCaptureConditions } from "@/components/CaptureConditions";
import { warningText } from "@/components/AnalysisSummary";
import { DirectionDial } from "@/components/DirectionDial";
import { FIRST_POINT, ListeningMap, type MapPoint } from "@/components/ListeningMap";
import { MatchList, matchKey } from "@/components/MatchList";
import { SoundPanel } from "@/components/SoundPanel";
import { getView, scanViews } from "@/lib/api";
import type { Conditions, MusicMatch, ScanDirection, ScanResponse } from "@/lib/types";
import { useContourPlayback } from "@/lib/useContourPlayback";
import { compassLabel, HFOV, ridgePath, windowFromPanorama } from "@/lib/viewMap";
import "./map.css";

interface Result {
  conditions: Conditions;
  samples: (number | null)[];
  matches: MusicMatch[];
  warnings: string[];
}

function fromScan(scan: ScanResponse, direction: ScanDirection): Result {
  return { conditions: scan.conditions, samples: windowFromPanorama(scan.panorama_deg, direction.heading_deg),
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
  const pending = useRef<AbortController | null>(null);
  const audio = useContourPlayback(result?.samples);
  useEffect(() => () => pending.current?.abort(), []);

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
    setHeading(d.heading_deg); setResult(fromScan(s, d));
  }
  async function listen(mode: "view" | "scan") {
    if (!conditions.settings) return;
    clearView();
    const request = new AbortController();
    pending.current = request;
    setBusy(mode);
    try {
      if (mode === "view") {
        const v = await getView({ ...point, ...conditions.settings, heading_deg: heading }, request.signal);
        if (request.signal.aborted) return;
        setResult({ conditions: v.conditions, samples: v.horizon.samples, matches: v.matches, warnings: v.warnings });
        conditions.record(point, v.conditions);
      } else {
        const s = await scanViews({ ...point, ...conditions.settings }, request.signal);
        if (request.signal.aborted) return;
        setScan(s);
        conditions.record(point, s.conditions);
        const best = s.directions.find(d => d.heading_deg === s.best_heading_deg);
        if (best) showDirection(s, best);
        else setResult({ conditions: s.conditions, samples: windowFromPanorama(s.panorama_deg, heading), matches: [], warnings: s.warnings });
      }
    } catch (e) {
      if (!request.signal.aborted) setError(e instanceof Error ? e.message : "지형을 불러오지 못했습니다.");
    } finally { if (!request.signal.aborted) setBusy(""); }
  }
  const available = result?.samples.some(v => v !== null);
  const label = `${compassLabel(heading)} ${heading}°`;
  return <main className="map-page">
    <header className="map-header"><Link href="/" className="wordmark">MusicScape</Link>
      <nav aria-label="탐색 방식"><Link href="/">사진 분석</Link><Link href="/map" aria-current="page">지도 탐색</Link></nav>
    </header>
    <div className="map-workspace">
      <section className="map-pane" aria-label="관측 지도">
        <ListeningMap point={point} heading={heading} directions={scan?.directions ?? []} onSelect={selectPoint}/>
        <div className="map-caption"><span className="locator-symbol" aria-hidden="true">⌖</span>
          <span>{Math.abs(point.lat).toFixed(4)}° {point.lat >= 0 ? "N" : "S"} · {Math.abs(point.lon).toFixed(4)}° {point.lon >= 0 ? "E" : "W"}</span>
        </div>
      </section>
      <section className="map-sheet" aria-label="숨은 멜로디 탐색">
        <h1>숨은 멜로디 찾기</h1>
        <p className="map-guide">지도를 눌러 지점을 고르고, 다이얼을 돌려 보세요.</p>
        <div className="direction-row"><DirectionDial heading={heading} onChange={turn}/>
          <div><span>바라보는 방향</span><strong>{compassLabel(heading)} <b>{heading}°</b></strong></div>
          <small>화각 {HFOV}°</small></div>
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
              {audio.playhead !== null && <line x1={640*audio.playhead} x2={640*audio.playhead} y1="0" y2="120" stroke="white" strokeWidth="2"/>}
            </svg> : <p>이 지점에 표시할 지평선이 없습니다.</p>}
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
