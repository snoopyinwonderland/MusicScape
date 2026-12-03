"use client";

import { useEffect, useState } from "react";

import { AnalysisSummary } from "@/components/AnalysisSummary";
import { ContourOverlay, type EditMode } from "@/components/ContourOverlay";
import { MatchList, matchKey } from "@/components/MatchList";
import { SoundPanel, type SoundSettings } from "@/components/SoundPanel";
import { analyze } from "@/lib/api";
import { contourToMelody, excerptEvents, fitToContour, pitchesToEvents, type NoteEvent } from "@/lib/melody";
import { play, stopPlayback } from "@/lib/player";
import { fromContour } from "@/lib/polyline";
import { getPosition, readOrientation, requestOrientationPermission } from "@/lib/sensors";
import type { AnalyzeResponse, CaptureMeta, ExcludedRange, MusicMatch, PolylinePoint } from "@/lib/types";

const DEFAULT_SOUND: SoundSettings = {
  instrument: "piano",
  key: { tonic: 0, mode: "major" },
  notes: 24,
  bpm: 100,
};

type Status = "idle" | "locating" | "analyzing" | "done" | "error";

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [capture, setCapture] = useState<CaptureMeta | null>(null);
  const [ranges, setRanges] = useState<ExcludedRange[]>([]);
  const [points, setPoints] = useState<PolylinePoint[]>([]);
  const [mode, setMode] = useState<EditMode>("exclude");
  const [manual, setManual] = useState({ lat: "", lon: "", heading: "" });
  const [sound, setSound] = useState<SoundSettings>(DEFAULT_SOUND);
  /** "skyline", a match's track_id, or null. */
  const [playing, setPlaying] = useState<string | null>(null);
  const [playhead, setPlayhead] = useState<number | null>(null);
  const [melodyOverlay, setMelodyOverlay] = useState<(number | null)[] | null>(null);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // A new result (or leaving the page) silences whatever was playing.
  useEffect(() => () => stopPlayback(), [result]);

  function startPlayback(id: string, events: NoteEvent[], overlay: (number | null)[] | null) {
    play(events, {
      bpm: sound.bpm,
      instrument: sound.instrument,
      onProgress: setPlayhead,
      onEnd: () => {
        setPlaying(null);
        setPlayhead(null);
        setMelodyOverlay(null);
      },
    });
    // After play(): stopping the previous playback fires its onEnd, which clears these.
    setPlaying(id);
    setMelodyOverlay(overlay);
  }

  function toggleSkyline() {
    if (!result) return;
    if (playing === "skyline") return stopPlayback();
    const events = contourToMelody(result.fused_contour.samples, sound.key, { notes: sound.notes });
    startPlayback("skyline", events, null);
  }

  function toggleMatch(match: MusicMatch) {
    if (!result) return;
    if (playing === match.track_id) return stopPlayback();
    const overlay = fitToContour(match.melody_pitches, result.fused_contour.samples);
    const events = match.excerpt
      ? excerptEvents(match.excerpt) // original rhythm
      : pitchesToEvents(match.melody_pitches);
    startPlayback(match.track_id, events, overlay);
  }

  const topKey = result?.matches[0] ? matchKey(result.matches[0]) : null;

  async function onAnalyze() {
    if (!file) return;
    setError(null);
    try {
      let meta = capture;
      if (!meta) {
        setStatus("locating");
        await requestOrientationPermission().catch(() => false);
        meta = await buildMeta(manual);
      }
      setStatus("analyzing");
      const response = await analyze(file, {
        ...meta,
        excluded_ranges: ranges,
        // A single point is not a line yet; send nothing rather than get a 422.
        manual_polyline: points.length > 1 ? points : [],
      });
      setCapture(meta);
      setResult(response);
      setStatus("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus("error");
    }
  }

  const busy = status === "locating" || status === "analyzing";

  return (
    <main>
      <header>
        <h1>Soundscape</h1>
        <p className="muted">
          산 능선과 빌딩 스카이라인을 찍으면, 그 윤곽과 닮은 멜로디를 찾아 일치율을 보여줍니다.
        </p>
      </header>

      <section className="capture">
        <label className="button primary">
          사진 찍기 / 선택
          <input
            type="file"
            accept="image/*,.heic,.heif"
            capture="environment"
            hidden
            disabled={busy}
            onChange={(e) => {
              const next = e.target.files?.[0];
              if (!next) return;
              setFile(next);
              setResult(null);
              setCapture(null);
              setRanges([]);
              setPoints([]);
              setMode("exclude");
              setError(null);
              setStatus("idle");
            }}
          />
        </label>
        <button className="button" disabled={!file || busy} onClick={onAnalyze}>
          {status === "locating" ? "위치 확인 중…" : status === "analyzing" ? "분석 중…" : result ? "다시 분석" : "분석"}
        </button>
      </section>

      <details className="manual">
        <summary>위치 직접 입력 (데스크톱 테스트용)</summary>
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
          imageUrl={result?.preview_data_url ?? imageUrl}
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
        <>
          <AnalysisSummary result={result} />
          <SoundPanel
            settings={sound}
            onChange={setSound}
            playing={playing === "skyline"}
            onToggle={toggleSkyline}
            disabled={result.fused_contour.samples.every((v) => v === null)}
            suggestedKey={topKey}
          />
          <h2>어울리는 음악</h2>
          <MatchList matches={result.matches} playingId={playing} playhead={playhead} onTogglePlay={toggleMatch} />
        </>
      )}
    </main>
  );
}

async function buildMeta(manual: { lat: string; lon: string; heading: string }): Promise<CaptureMeta> {
  const captured_at = new Date().toISOString();
  if (manual.lat && manual.lon) {
    return {
      lat: Number(manual.lat),
      lon: Number(manual.lon),
      heading_deg: manual.heading ? Number(manual.heading) : null,
      captured_at,
    };
  }
  const [pos, ori] = await Promise.all([getPosition(), readOrientation()]);
  return { ...pos, ...ori, captured_at };
}
