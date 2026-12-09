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
      setError(`위치를 얻지 못했습니다(${shot.locationError ?? "알 수 없음"}). 위치를 직접 입력하고 분석을 눌러 주세요.`);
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
        <p className="muted">산 능선과 지붕선을 따라가면 노래가 됩니다. 실제 지형이 부르는 노래를 들어 보세요.</p>
      </header>

      <ShowcaseSection />

      <p className="expedition-banner">
        <Link href="/walk">2장 도시로 · 다람쥐와 광화문 거리를 걸으며 지붕선의 노래 찾기 →</Link>
      </p>
      <p className="expedition-banner">
        <Link href="/expedition">팬 원정대 · 환희의 송가 마디를 함께 모으는 중 →</Link>
      </p>

      <h2>내 사진 속 능선은 무슨 노래?</h2>
      <Link href="/map" className="map-link">지도에서 숨은 멜로디 찾기 ↗</Link>
      <p className="muted">
        산 능선과 빌딩 스카이라인을 찍으면, 그 윤곽과 닮은 멜로디를 찾아 일치율을 보여줍니다.
      </p>

      {missingApi && (
        <p className="notice error">
          분석 서버 주소가 없습니다. PC에서 <code>scripts\phone.ps1</code>을 실행하고 표시되는 QR 코드나 링크로 다시
          열어 주세요.
        </p>
      )}

      <ConditionControls state={conditions} disabled={busy || cameraOpen}/>
      <section className="capture">
        {canUseCamera && (
          <button type="button" className="button primary" disabled={busy || !conditions.settings} onClick={openCamera}>
            카메라로 찍기
          </button>
        )}
        <label className={`button${canUseCamera ? "" : " primary"}`} aria-disabled={busy}>
          사진 선택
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
            {status === "locating" ? "위치 확인 중…" : status === "analyzing" ? "분석 중…" : result ? "다시 분석" : "분석"}
          </button>
        )}
        {file && (
          <button type="button" className="button" disabled={busy} onClick={rotate}
            aria-label="사진을 시계 방향으로 90° 돌리기" title="사진이 옆으로 누워 있으면 눌러 주세요">
            ↻ 90°
          </button>
        )}
      </section>
      {file && tags && !capture && (
        <p className="muted capture-help photo-tags">
          {tags.lat !== null && tags.lon !== null ? (
            <>
              사진에 담긴 위치를 씁니다: {formatPoint(tags.lat, tags.lon)}
              {tags.heading_deg !== null
                ? ` · 촬영 방향 ${compassLabel(tags.heading_deg)} ${Math.round(tags.heading_deg)}°${tags.heading_ref === "M" ? "(자북)" : ""}`
                : " · 촬영 방향 정보는 없습니다. 위치 직접 입력에 방위각을 넣으면 지형과 맞춰 봅니다."}
            </>
          ) : (
            "사진에 위치 정보가 없어(휴대폰 브라우저가 지웠을 수도 있습니다) 분석을 누른 곳의 위치와 휴대폰 방향을 씁니다."
          )}
        </p>
      )}
      {file && turn > 0 && !result && (
        <p className="muted capture-help">사진을 시계 방향으로 {turn * 90}° 돌려서 분석합니다.</p>
      )}
      {!file && (
        <p className="muted capture-help">
          {canUseCamera
            ? "카메라로 찍으면 셔터를 누른 순간의 위치·방위·기울기가 함께 기록됩니다. 앨범 사진은 사진에 담긴 위치·방향을 먼저 쓰고, 없으면 분석을 누른 곳의 위치를 씁니다."
            : "이 화면에서는 카메라를 열 수 없어 사진 선택만 쓸 수 있습니다(카메라는 HTTPS에서만 열립니다)."}
        </p>
      )}

      {cameraOpen && <CameraCapture onShot={onShot} onClose={() => setCameraOpen(false)} />}

      <details className="manual" open={manualOpen} onToggle={(e) => setManualOpen(e.currentTarget.open)}>
        <summary>위치 직접 입력</summary>
        <div className="manual-grid">
          {(["lat", "lon", "heading"] as const).map((k) => (
            <label key={k}>
              {k === "lat" ? "위도" : k === "lon" ? "경도" : "방위각(°)"}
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
        <div className="edit-tools" role="toolbar" aria-label="윤곽 편집">
          <div className="segmented">
            <button type="button" aria-pressed={mode === "exclude"} onClick={() => setMode("exclude")}>
              구간 제외
            </button>
            <button type="button" aria-pressed={mode === "draw"} onClick={() => setMode("draw")}>
              윤곽 직접 그리기
            </button>
          </div>
          {mode === "draw" && (
            <>
              <button type="button" className="button small" disabled={busy}
                onClick={() => setPoints(fromContour(result.fused_contour))}>
                현재 윤곽에서 시작
              </button>
              <button type="button" className="button small" disabled={busy || points.length === 0}
                onClick={() => setPoints([])}>
                모두 지우기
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
            전봇대처럼 가늘게 솟은 것 빼기
            <small>폭이 화면의 2.5%보다 좁게 툭 솟은 곳만 뺍니다. 가는 탑이나 첨탑도 빠질 수 있어 기본은 꺼져 있습니다.</small>
          </label>
          <button type="button" className="button primary" disabled={busy || !edited} onClick={onAnalyze}>
            {status === "analyzing" ? "반영 중…" : "수정 반영"}
          </button>
          <small>
            {edited
              ? "고친 윤곽·제외 구간은 아직 결과에 반영되지 않았습니다. '수정 반영'을 누르면 다시 분석해 음악을 새로 찾습니다."
              : "제외 구간을 긋거나 윤곽을 고친 뒤 '수정 반영'을 누르면 결과와 음악에 반영됩니다."}
          </small>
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
          <h2>어울리는 음악</h2>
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
