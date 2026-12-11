"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "@/components/Lang";
import { songTitle } from "@/lib/i18n/names";
import { barAt, finderCell, finders, playedBar, scenePlace, songTimeline, type ExpeditionEvent, type Progress } from "@/lib/expedition";
import { drawScene, noteSlots, PAPER, pitchRange, stripBox, type Rect } from "@/lib/inkScene";
import { play, stopPlayback } from "@/lib/player";
import type { Instrument } from "@/lib/samples";

interface Props {
  event: ExpeditionEvent;
  progress: Progress;
  finderArt: HTMLImageElement | null;
  instrument: Instrument;
  onClose: () => void;
}

const SCENE = 0.86; // scene width as a share of the screen: neighbours peek in at the edges
const OUTRO_MS = 2600;
const LINE_MS = 2200;
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** The finished song: every bar's scene in a row, the camera following the playhead, then the
 *  whole panorama with the melody drawn across it and everyone who found a bar. */
export function ExpeditionEnding({ event, progress, instrument, onClose, finderArt }: Props) {
  const { lang, t } = useLang();
  const title = songTitle(event, lang);
  const canvas = useRef<HTMLCanvasElement>(null);
  const timeline = useMemo(() => songTimeline(event), [event]);
  const beat = useRef(0);
  const outroAt = useRef<number | null>(null);
  const [credits, setCredits] = useState(false);
  const [run, setRun] = useState({ from: 0, key: 0 });

  const people = useMemo(() => {
    const seen = new Map<string, { name: string; bar: number; encore: boolean; mine: boolean }>();
    for (const f of progress.finds) if (!seen.has(f.name)) seen.set(f.name, { name: f.name, bar: f.bar, encore: f.encore, mine: f.mine });
    return [...seen.values()];
  }, [progress]);

  const start = useCallback((from: number) => {
    setCredits(false);
    outroAt.current = null;
    setRun((r) => ({ from, key: r.key + 1 }));
  }, []);

  // Audio: from the chosen bar to the end.
  useEffect(() => {
    const offset = timeline.starts[run.from] ?? 0;
    const events = timeline.events.filter((e) => e.start >= offset - 1e-6).map((e) => ({ ...e, start: e.start - offset }));
    const length = timeline.total - offset;
    beat.current = offset;
    let cancelled = false;
    const playback = play(events, {
      bpm: event.bpm, instrument,
      onProgress: (p) => { beat.current = offset + p * length; },
      // Only a natural end starts the outro; being stopped (replay, close) does not.
      onEnd: () => { if (!cancelled && outroAt.current === null) outroAt.current = performance.now(); },
    });
    return () => { cancelled = true; playback.stop(); };
  }, [run, timeline, event.bpm, instrument]);

  useEffect(() => () => stopPlayback(), []);

  // Drawing loop.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let frame = 0;
    // Each scene's strip shows everything it plays, the notes after its phrase included.
    const scenes = event.bars.map((bar) => ({ bar: playedBar(bar), place: scenePlace(bar, progress), finders: finders(progress, bar.index) }));
    const range = pitchRange(event.bars); // one set of rows, so the strip runs on unbroken from scene to scene
    const tick = () => {
      const ratio = window.devicePixelRatio || 1;
      const { width: W, height: H } = el.getBoundingClientRect();
      if (el.width !== Math.round(W * ratio)) { el.width = Math.round(W * ratio); el.height = Math.round(H * ratio); }
      const ctx = el.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.fillStyle = PAPER;
      ctx.fillRect(0, 0, W, H);
      const sceneW = W * SCENE;
      const sceneH = Math.min(H * 0.78, sceneW * 0.72);
      const total = scenes.length * sceneW;
      const { bar: current, within } = barAt(timeline.starts, timeline.total, beat.current);
      const playX = current * sceneW + sceneW * (0.06 + 0.88 * within);
      const follow = Math.max(0, Math.min(total - W, playX - W / 2));
      const outro = outroAt.current === null ? 0 : Math.min(1, (performance.now() - outroAt.current) / OUTRO_MS);
      const fit = Math.min(1, W / total);
      const scale = 1 + (fit - 1) * ease(outro);
      const cam = follow * (1 - ease(outro));
      // Centred while playing; the finished panorama rises above the credits.
      const top = (H - sceneH * scale) / 2 + (H * 0.13 - (H - sceneH * scale) / 2) * ease(outro);
      const rects: Rect[] = scenes.map((_, i) => ({ x: (i * sceneW - cam) * scale, y: top, w: sceneW * scale, h: sceneH * scale }));
      scenes.forEach((s, i) => {
        const r = rects[i];
        if (r.x > W || r.x + r.w < 0) return;
        drawScene(ctx, r, { ...s, finderArt, range, playhead: outro === 0 && i === current ? within : null, detail: Math.max(0.6, scale), lang });
      });
      // Mist where two places meet, below the strip so the paper roll stays unbroken.
      rects.slice(1).forEach((r) => {
        const w = r.w * 0.08;
        const below = stripBox(r);
        const mist = ctx.createLinearGradient(r.x - w, 0, r.x + w, 0);
        mist.addColorStop(0, "rgba(239,233,220,0)");
        mist.addColorStop(0.5, "rgba(239,233,220,0.95)");
        mist.addColorStop(1, "rgba(239,233,220,0)");
        ctx.fillStyle = mist;
        ctx.fillRect(r.x - w, below.y + below.h + 1, 2 * w, r.y + r.h - below.y - below.h - 1);
      });
      if (outro >= 1) {
        // The whole roll lights up hole by hole, start to finish.
        const t = Math.min(1, (performance.now() - (outroAt.current ?? 0) - OUTRO_MS) / LINE_MS);
        const slots = scenes.flatMap((s, i) => noteSlots(s.bar, rects[i], range, null));
        ctx.fillStyle = "#b8372b";
        slots.slice(0, Math.floor(slots.length * t)).forEach((s) => {
          ctx.beginPath();
          ctx.roundRect(s.x, s.y, s.w, s.h, s.h / 2);
          ctx.fill();
        });
        if (t >= 1 && !credits) setCredits(true);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [event, progress, timeline, credits, run, finderArt, lang]);

  return <div className="ending" role="dialog" aria-label={t("ending.aria", { title })}>
    <canvas ref={canvas} className="ending-canvas" />
    <div className="ending-top">
      <span>{t("ending.top", { title })}<small className="turn-hint">{t("ending.turn")}</small></span>
      <button onClick={onClose}>{t("common.close")}</button>
    </div>
    {credits && <div className="ending-credits">
      <h2>{t("ending.people")}</h2>
      <p>{t("ending.peopleHelp")}</p>
      <ul>
        {people.map((p) => <li key={p.name}>
          <button className={p.mine ? "mine" : ""} onClick={() => start(event.bars.findIndex((b) => b.index === p.bar))}>
            {finderArt && <span className="finder-portrait" aria-hidden="true" style={{
              backgroundImage: `url(${finderArt.src})`, backgroundPositionX: finderCell(p.name) ? "100%" : "0%",
            }} />}
            {p.name}{p.mine ? ` ${t("common.me")}` : ""} · {t("common.bar", { n: p.bar + 1 })}{p.encore ? ` · ${t("ending.encore")}` : ""}
          </button>
        </li>)}
      </ul>
      <button className="primary" onClick={() => start(0)}>{t("ending.again")}</button>
    </div>}
  </div>;
}
