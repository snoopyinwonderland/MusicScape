"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { ConditionControls, ConditionsLine, useCaptureConditions } from "@/components/CaptureConditions";
import { AnalysisSummary } from "@/components/AnalysisSummary";
import { ContourOverlay, type EditMode } from "@/components/ContourOverlay";
import { MatchList, matchKey } from "@/components/MatchList";
import { ShowcaseSection } from "@/components/ShowcaseSection";
import { SoundPanel } from "@/components/SoundPanel";
import { CameraCapture, type Shot } from "@/components/CameraCapture";
import { CompareWithMap, formatPoint, ShotMap } from "@/components/ShotMap";
import { rich, useLang } from "@/components/Lang";
import { rotateImage, shrinkImage, type SmallImage } from "@/lib/shrinkImage";
import { analyze } from "@/lib/api";
import { photoMeta, readPhotoTags, type PhotoTags } from "@/lib/exif";
import { restorePhotoSession, savePhotoSession } from "@/lib/photoSession";
import { compassLabel } from "@/lib/viewMap";
import { needsApiAddress } from "@/lib/apiBase";
import { useContourPlayback } from "@/lib/useContourPlayback";
import { fromContour } from "@/lib/polyline";
import { albumOrientation, getPosition, readOrientation, requestOrientationPermission, rollWithTurn } from "@/lib/sensors";
import type { AnalyzeResponse, CaptureMeta, ExcludedRange, PolylinePoint } from "@/lib/types";

type Status = "idle" | "locating" | "analyzing" | "done" | "error";

export default function Home() {
  const { lang, t } = useLang();
  const conditions = useCaptureConditions();
  // Back from /map: pick up where the user left off. (On a fresh load there is nothing to restore,
  // so the server-rendered and first client render agree.)
  const [restored] = useState(restorePhotoSession);
  const [file, setFile] = useState<File | null>(restored?.file ?? null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(restored?.result ? "done" : "idle");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(restored?.result ?? null);
  const [shutter, setShutter] = useState<Shot["shutter"] | null>(restored?.shutter ?? null);
  const [capture, setCapture] = useState<CaptureMeta | null>(restored?.capture ?? null);
  const [ranges, setRanges] = useState<ExcludedRange[]>(restored?.ranges ?? []);
  const [points, setPoints] = useState<PolylinePoint[]>(restored?.points ?? []);
  const [mode, setMode] = useState<EditMode>(restored?.mode ?? "exclude");
  const [manual, setManual] = useState(restored?.manual ?? { lat: "", lon: "", heading: "" });
  const [manualOpen, setManualOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [canUseCamera, setCanUseCamera] = useState(false);
  const [missingApi, setMissingApi] = useState(false);
  /** Clockwise quarter turns the user asked for (photos without orientation info). */
  const [turn, setTurn] = useState(restored?.turn ?? 0);
  const [turnedUrl, setTurnedUrl] = useState<string | null>(null);
  /** What the album photo itself says about where and which way it was taken. */
  const [tags, setTags] = useState<PhotoTags | null>(restored?.tags ?? null);
  const [applied, setApplied] = useState(restored?.applied ?? "");
  /** Opt-in: drop thin spikes (utility poles) from the photo skyline. Kept across photos. */
  const [noSpikes, setNoSpikes] = useState(restored?.noSpikes ?? false);
  const tagsPromise = useRef<Promise<PhotoTags | null>>(Promise.resolve(restored?.tags ?? null));

  // The conditions hook loads its own saved choices on mount; a restored session's choices go on top.
  useEffect(() => {
    if (restored) conditions.preset(restored.choices);
    // Once, after the hook's own load (it runs first, being called first).
  }, [restored]);

  useEffect(() => {
    if (!file) return;
    savePhotoSession({
      file, result, capture, shutter, ranges, points, mode, manual, turn, tags, applied, noSpikes,
      choices: conditions.choices,
    });
  }, [file, result, capture, shutter, ranges, points, mode, manual, turn, tags, applied, noSpikes, conditions.choices]);
  const { sound, setSound, playing, playhead, melodyOverlay, toggleSkyline, toggleMatch } =
    useContourPlayback(result?.fused_contour.samples);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    setTurnedUrl(null);
    if (!imageUrl || turn % 4 === 0) return;
    let current = true;
    rotateImage(imageUrl, turn).then((url) => { if (current) setTurnedUrl(url); }).catch(() => undefined);
    return () => { current = false; };
  }, [imageUrl, turn]);

  useEffect(() => {
    setCanUseCamera(!!navigator.mediaDevices?.getUserMedia && window.isSecureContext);
    setMissingApi(needsApiAddress());
  }, []);

  const topKey = result?.matches[0] ? matchKey(result.matches[0]) : null;

  // A small copy of the analyzed frame for the faint background of the skyline-vs-tune panel.
  const [smallPhoto, setSmallPhoto] = useState<SmallImage | null>(null);
  const previewUrl = result?.preview_data_url;
  useEffect(() => {
    setSmallPhoto(null);
    if (!previewUrl) return;
    let current = true;
    shrinkImage(previewUrl).then((img) => { if (current) setSmallPhoto(img); }).catch(() => undefined);
    return () => { current = false; };
  }, [previewUrl]);

  /** `fromAlbum`: read the photo's own location and direction (camera frames carry none). */
  function startOver(next: File, fromAlbum = false) {
    setTags(null);
    const reading = fromAlbum ? next.arrayBuffer().then(readPhotoTags).catch(() => null) : Promise.resolve(null);
    tagsPromise.current = reading;
    // Only the latest photo's tags may land (an earlier, slower read is dropped).
    void reading.then((t) => { if (tagsPromise.current === reading) setTags(t); });
    setFile(next);
    setResult(null);
    setCapture(null);
    setShutter(null);
    setRanges([]);
    setPoints([]);
    setMode("exclude");
    setError(null);
    setStatus("idle");
    setTurn(0);
  }

  /** Turn the photo a quarter clockwise. Edits belong to the old frame, so the result goes too. */
  function rotate() {
    setTurn((t) => (t + 1) % 4);
    setResult(null);
    setRanges([]);
    setPoints([]);
    setMode("exclude");
    setStatus("idle");
  }

  async function openCamera() {
    // iOS asks for compass access only from a tap, so ask before the viewfinder opens.
    await requestOrientationPermission().catch(() => false);
    setCameraOpen(true);
  }

  function onShot(shot: Shot) {
    setCameraOpen(false);
    startOver(shot.file);
    if (shot.meta) {
      // Kept even if this attempt fails, so a retry sends the shutter-time sensors again.
      setCapture(shot.meta);
      void runAnalysis(shot.file, shot.meta, [], []);
    } else {
      setShutter(shot.shutter);
      setError(t("home.noFix", { reason: shot.locationError ?? t("common.unknown") }));
      setManualOpen(true);
    }
  }

  async function runAnalysis(photo: File, known: CaptureMeta | null, excluded: ExcludedRange[], drawn: PolylinePoint[]) {
    if (!conditions.settings) return;
    setError(null);
    try {
      let meta = known;
      if (!meta) {
        setStatus("locating");
        // The compass is only needed when neither the user nor the photo says which way it faced.
        const photoSays = tags?.lat != null && tags.heading_deg !== null;
        if (!shutter && !photoSays && !manual.heading) await requestOrientationPermission().catch(() => false);
        meta = await buildMeta(manual, shutter, await tagsPromise.current);
      }
      setStatus("analyzing");
      const response = await analyze(photo, {
        ...meta,
        roll_deg: rollWithTurn(meta.roll_deg, turn),
        ...conditions.settings,
        excluded_ranges: excluded,
        remove_thin_spikes: noSpikes,
        // A single point is not a line yet; send nothing rather than get a 422.
        manual_polyline: drawn.length > 1 ? drawn : [],
      });
      setCapture(meta);
      setResult(response);
      setApplied(editKey(excluded, drawn, noSpikes));
      conditions.record(meta, response.conditions);
      setStatus("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus("error");
    }
  }

  const onAnalyze = () => file && runAnalysis(file, capture, ranges, points);
  const busy = status === "locating" || status === "analyzing";
  /** Edits made on the photo since the last analysis, which only a new analysis applies. */
  const edited = !!result && editKey(ranges, points, noSpikes) !== applied;

  return (
    <main>
      <header>
        <h1>MusicScape</h1>
        <p className="muted">{t("home.tagline")}</p>
      </header>

      <ShowcaseSection />

      <p className="expedition-banner">
        <Link href="/walk">{t("home.walkBanner")}</Link>
      </p>
      <p className="expedition-banner">
        <Link href="/expedition">{t("home.expeditionBanner")}</Link>
      </p>

      <h2>{t("home.photoTitle")}</h2>
      <Link href="/map" className="map-link">{t("home.mapLink")}</Link>
      <p className="muted">{t("home.photoIntro")}</p>

      {missingApi && (
        <p className="notice error">{rich(t("home.noApi"), { script: <code>scripts\phone.ps1</code> })}</p>
      )}

      <ConditionControls state={conditions} disabled={busy || cameraOpen}/>
      <section className="capture">
        {canUseCamera && (
          <button type="button" className="button primary" disabled={busy || !conditions.settings} onClick={openCamera}>
            {t("home.camera")}
          </button>
        )}
        <label className={`button${canUseCamera ? "" : " primary"}`} aria-disabled={busy}>
          {t("home.choosePhoto")}
          <input
            type="file"
            accept="image/*,.heic,.heif"
            hidden
            disabled={busy}
            onChange={(e) => {
              const next = e.target.files?.[0];
              e.target.value = "";
              if (next) startOver(next, true);
            }}
          />
        </label>
        {file && (
          <button className="button" disabled={busy || !conditions.settings} onClick={onAnalyze}>
            {t(status === "locating" ? "home.locating" : status === "analyzing" ? "home.analyzing" : result ? "home.reanalyze" : "home.analyze")}
          </button>
        )}
        {file && (
          <button type="button" className="button" disabled={busy} onClick={rotate}
            aria-label={t("home.rotateAria")} title={t("home.rotateTitle")}>
            ↻ 90°
          </button>
        )}
      </section>
      {file && tags && !capture && (
        <p className="muted capture-help photo-tags">
          {tags.lat !== null && tags.lon !== null ? (
            <>
              {t("home.photoPlace", { point: formatPoint(tags.lat, tags.lon) })}
              {tags.heading_deg !== null
                ? t("home.photoHeading", { dir: compassLabel(tags.heading_deg, lang), deg: Math.round(tags.heading_deg) })
                  + (tags.heading_ref === "M" ? t("home.magnetic") : "")
                : t("home.noPhotoHeading")}
            </>
          ) : (
            t("home.noPhotoPlace")
          )}
        </p>
      )}
      {file && turn > 0 && !result && (
        <p className="muted capture-help">{t("home.turned", { deg: turn * 90 })}</p>
      )}
      {!file && (
        <p className="muted capture-help">{t(canUseCamera ? "home.helpCamera" : "home.helpNoCamera")}</p>
      )}

      {cameraOpen && <CameraCapture onShot={onShot} onClose={() => setCameraOpen(false)} />}

      <details className="manual" open={manualOpen} onToggle={(e) => setManualOpen(e.currentTarget.open)}>
        <summary>{t("home.manual")}</summary>
        <div className="manual-grid">
          {(["lat", "lon", "heading"] as const).map((k) => (
            <label key={k}>
              {t(`home.${k}`)}
              <input
                disabled={busy || !!capture}
                inputMode="decimal"
                value={manual[k]}
                onChange={(e) => setManual({ ...manual, [k]: e.target.value })}
              />
            </label>
          ))}
        </div>
      </details>

      {error && <p className="error">{error}</p>}

      {result && (
        <div className="edit-tools" role="toolbar" aria-label={t("home.editTools")}>
          <div className="segmented">
            <button type="button" aria-pressed={mode === "exclude"} onClick={() => setMode("exclude")}>
              {t("home.exclude")}
            </button>
            <button type="button" aria-pressed={mode === "draw"} onClick={() => setMode("draw")}>
              {t("home.draw")}
            </button>
          </div>
          {mode === "draw" && (
            <>
              <button type="button" className="button small" disabled={busy}
                onClick={() => setPoints(fromContour(result.fused_contour))}>
                {t("home.fromContour")}
              </button>
              <button type="button" className="button small" disabled={busy || points.length === 0}
                onClick={() => setPoints([])}>
                {t("home.clearAll")}
              </button>
            </>
          )}
        </div>
      )}

      {imageUrl && (
        <ContourOverlay
          imageUrl={result?.preview_data_url ?? turnedUrl ?? imageUrl}
          mode={mode}
          ranges={ranges}
          onChange={setRanges}
          points={points}
          onPointsChange={setPoints}
          editable={!!result && !busy}
          photo={result?.photo_contour}
          reference={result?.reference_contour}
          fused={result?.fused_contour}
          playhead={playhead}
          melodyOverlay={melodyOverlay}
        />
      )}

      {result && (
        <div className="edit-apply">
          <label className="spike-option">
            <input type="checkbox" checked={noSpikes} disabled={busy} onChange={(e) => setNoSpikes(e.target.checked)} />
            {t("home.noSpikes")}
            <small>{t("home.noSpikesHelp")}</small>
          </label>
          <button type="button" className="button primary" disabled={busy || !edited} onClick={onAnalyze}>
            {t(status === "analyzing" ? "home.applying" : "home.apply")}
          </button>
          <small>{t(edited ? "home.editedPending" : "home.editHelp")}</small>
        </div>
      )}

      {result && (
        <>
          <AnalysisSummary result={result} />
          {capture && <CompareWithMap meta={capture} conditions={result.conditions}
            samples={(result.manual_contour ?? result.photo_contour).samples} />}
          <ConditionsLine value={result.conditions}/>
          {capture && <ShotMap meta={capture} conditions={result.conditions}
            samples={(result.manual_contour ?? result.photo_contour).samples} />}
          <SoundPanel
            settings={sound}
            onChange={setSound}
            playing={playing === "skyline"}
            onToggle={toggleSkyline}
            disabled={result.fused_contour.samples.every((v) => v === null)}
            suggestedKey={topKey}
          />
          <h2>{t("common.matchedMusic")}</h2>
          <MatchList matches={result.matches} playingId={playing} playhead={playhead} onTogglePlay={toggleMatch}
            contour={result.fused_contour.samples} photo={smallPhoto} />
        </>
      )}
    </main>
  );
}

/** What the server would get for these edits (a single point is not sent), to tell if they changed. */
function editKey(ranges: ExcludedRange[], points: PolylinePoint[], noSpikes: boolean) {
  return JSON.stringify([ranges, points.length > 1 ? points : [], noSpikes]);
}

/**
 * Where and which way, in order of trust: what the user typed, then the shutter-time sensors (camera),
 * then the photo's own EXIF location and direction (album), then the phone right now.
 */
async function buildMeta(
  manual: { lat: string; lon: string; heading: string }, shutter: Shot["shutter"] | null, tags: PhotoTags | null,
): Promise<CaptureMeta> {
  const captured_at = shutter?.captured_at ?? tags?.captured_at ?? new Date().toISOString();
  const manualHeading = manual.heading ? Number(manual.heading) : null;
  if (manual.lat && manual.lon) {
    const heading = manualHeading ?? shutter?.heading_deg ?? tags?.heading_deg ?? null;
    return {
      lat: Number(manual.lat),
      lon: Number(manual.lon),
      ...shutter,
      heading_deg: heading,
      heading_accuracy_deg: manualHeading === null && shutter?.heading_deg != null ? shutter.heading_accuracy_deg : null,
      captured_at,
    };
  }
  const fromPhoto = shutter ? null : photoMeta(tags, manualHeading);
  if (fromPhoto) return { ...fromPhoto, captured_at };
  const [pos, ori] = await Promise.all([getPosition(), shutter ?? readOrientation().then(albumOrientation)]);
  return manualHeading === null
    ? { ...pos, ...ori, captured_at }
    : { ...pos, ...ori, heading_deg: manualHeading, heading_accuracy_deg: null, captured_at };
}
