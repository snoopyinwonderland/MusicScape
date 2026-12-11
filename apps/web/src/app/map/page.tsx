"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { ConditionControls, ConditionsLine, useCaptureConditions } from "@/components/CaptureConditions";
import { warningText } from "@/components/AnalysisSummary";
import { DirectionDial } from "@/components/DirectionDial";
import { useLang } from "@/components/Lang";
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
  const { lang, t } = useLang();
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
  // "Compare with the map": once the photo's point, view and conditions have landed in state, compute it.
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
      setError(e instanceof Error ? e.message : t("map.locateFailed"));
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
      if (!request.signal.aborted) setError(e instanceof Error ? e.message : t("map.terrainFailed"));
    } finally { if (!request.signal.aborted) setBusy(""); }
  }
  const available = result?.samples.some(v => v !== null);
  const label = `${compassLabel(heading, lang)} ${heading}°`;
  const photoHere = photo !== null && facesPhoto(heading, photo.heading);
  const photoLine = useMemo(() => photo ? ridgeLine(stretch(photo.samples)) : "", [photo]);
  return <main className="map-page">
    <header className="map-header"><Link href="/" className="wordmark">MusicScape</Link>
      <nav aria-label={t("map.navAria")}><Link href="/">{t(photo ? "map.backToPhoto" : "map.photo")}</Link><Link href="/map" aria-current="page">{t("map.map")}</Link></nav>
    </header>
    <div className="map-workspace">
      <section className="map-pane" aria-label={t("map.paneAria")}>
        <ListeningMap point={point} heading={heading} fov={hfov} directions={scan?.directions ?? []} onSelect={selectPoint} focus={focus}/>
        <div className="map-caption"><span className="locator-symbol" aria-hidden="true">⌖</span>
          <span>{Math.abs(point.lat).toFixed(4)}° {point.lat >= 0 ? "N" : "S"} · {Math.abs(point.lon).toFixed(4)}° {point.lon >= 0 ? "E" : "W"}</span>
        </div>
      </section>
      <section className="map-sheet" aria-label={t("map.sheetAria")}>
        <h1>{t("map.title")}</h1>
        <p className="map-guide">{t("map.guide")}</p>
        {photo && <div className="photo-view" role="status">
          <p><strong>{t("map.photoView")}</strong> {t("map.photoViewDetail", {
            fov: Number(photo.hfov.toFixed(1)), dir: compassLabel(photo.heading, lang), deg: Math.round(photo.heading) })}</p>
          <div>
            <button type="button" className="button small primary" disabled={!!busy || !conditions.settings} onClick={facePhoto}>
              {t("map.facePhoto")}
            </button>
            <button type="button" className="button small" disabled={!!busy} onClick={dropPhoto}>{t("map.dropPhoto")}</button>
          </div>
        </div>}
        <div className="locate-row">
          <button type="button" className="button" disabled={locating || !!busy} onClick={locate}>
            {t(locating ? "map.locating" : "map.locate")}
          </button>
          <small>{located
            ? t("map.located", { acc: located.accuracy !== null ? Math.round(located.accuracy) : "?",
              compass: t(located.compass ? "map.compassSet" : "map.compassNone") })
            : t("map.locateHelp")}</small>
        </div>
        <div className="direction-row"><DirectionDial heading={heading} onChange={turn}/>
          <div><span>{t("map.facing")}</span><strong>{compassLabel(heading, lang)} <b>{heading}°</b></strong></div>
          <small>{t("common.fov", { deg: Number(hfov.toFixed(1)) })}{photo ? t("map.fovPhoto") : ""}</small></div>
        <ConditionControls state={{ ...conditions, change: next => {
          conditions.change(next); clearView(); setScan(null);
        } }} disabled={!!busy}/>
        <div className="map-actions">
          <button className="button" disabled={!!busy || !conditions.settings} onClick={() => listen("view")}>{t(busy === "view" ? "map.computing" : "map.listen")}</button>
          <button className="button primary" disabled={!!busy || !conditions.settings} onClick={() => listen("scan")}>{t(busy === "scan" ? "map.scanning" : "map.title")}</button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {scan && scan.directions.length > 0 && <div className="scan-headings" aria-label={t("map.headingsAria")}>
          {scan.directions.map(d => <button type="button" key={d.heading_deg} aria-pressed={d.heading_deg === heading}
            onClick={() => { clearView(); showDirection(scan, d); }}>{d.heading_deg}° · {Math.round(d.best.similarity*100)}%</button>)}
        </div>}
        {result && <>
          <figure className="ridge"><figcaption><strong>{t("map.estimated")}</strong><span>{label}</span></figcaption>
            {available ? <svg role="img" aria-label={t("map.ridgeAria", { label })} viewBox="0 0 640 120" preserveAspectRatio="none">
              <path d={ridgePath(result.samples)} fill="#347f72"/>
              {photoHere && <path className="photo-line" d={photoLine}/>}
              {audio.playhead !== null && <line x1={640*audio.playhead} x2={640*audio.playhead} y1="0" y2="120" stroke="white" strokeWidth="2"/>}
            </svg> : <p>{t("map.noHorizon")}</p>}
            {photo && available && (photoHere
              ? <p className="ridge-key"><i className="map-swatch"/>{t("map.keyMap")} <i className="photo-swatch"/>{t("map.keyPhoto")}
                <small>{t("map.keyNote")}</small></p>
              : <p className="ridge-key"><small>{t("map.photoOnlyAt", { deg: Math.round(photo.heading) })}</small></p>)}
          </figure>
          <ConditionsLine value={result.conditions}/>
          {result.warnings.length > 0 && <ul className="map-warnings">{result.warnings.map(w =>
            <li key={w}>{w.startsWith("query_too_simple") ? t("warn.mapTooSimple") : warningText(w, t)}</li>)}</ul>}
          {available && <SoundPanel settings={audio.sound} onChange={audio.setSound} playing={audio.playing === "skyline"}
            onToggle={audio.toggleSkyline} disabled={!available} suggestedKey={result.matches[0] ? matchKey(result.matches[0]) : null}/>}
          <h2>{t("common.matchedMusic")}</h2>
          <MatchList matches={result.matches} playingId={audio.playing} playhead={audio.playhead} onTogglePlay={audio.toggleMatch}
            contour={result.samples}/>
        </>}
        <footer className="geo-credit">{t("map.credit")}
          <details><summary>{t("map.terms")}</summary>Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.
          The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.</details>
        </footer>
      </section>
    </div>
  </main>;
}
