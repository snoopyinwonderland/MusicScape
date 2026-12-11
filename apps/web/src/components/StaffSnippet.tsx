"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { alongPoints } from "@/lib/compare";
import type { Key } from "@/lib/melody";
import { excerptToMei } from "@/lib/mei";
import { axisX, ridgeUnderStaff, silhouettePath, terrainLine, type Point, type TimeAxis } from "@/lib/terrainOverlay";
import type { Excerpt } from "@/lib/types";
import { getToolkit } from "@/lib/verovio";

interface Props {
  excerpt: Excerpt;
  keyGuess: Key;
  /** Excerpt note index sounding now, highlighted. */
  activeNote: number | null;
  /** The skyline this passage was matched with (0..1, left→right), drawn faintly behind. */
  terrain?: (number | null)[] | null;
  /** Fade the terrain in (while this passage plays). */
  showTerrain?: boolean;
  /**
   * Fractional index of the matched note being played (note order, see lib/compare.ts). A line
   * moves across the staff by it, in step with the playhead over the skyline panel.
   */
  playIndex?: number | null;
  /** Colour key under the staff (off when every note is matched). */
  legend?: boolean;
  /** Accessible name (default: the matched passage's measures and notes). */
  label?: string;
  /** Excerpt note indices shown but not played: ringed with a dotted line. */
  skipped?: number[];
  /** Bar number printed above the start of the staff, as on a score's first system. */
  number?: number | null;
  /**
   * The scene's skyline across the phrase in time (0..1 left→right, as a walk scene's tape lays
   * it), drawn faintly under every note and always shown. Each onset sits on its notehead.
   * Takes the place of `terrain`.
   */
  ridge?: (number | null)[] | null;
  /** The scene's playhead (0..1 of the phrase's time): a line at that place under the staff. */
  playAt?: number | null;
}

const SVG_NS = "http://www.w3.org/2000/svg";

interface Overlay {
  width: number;
  height: number;
  line: Point[];
  /** x of the matched noteheads, in order. */
  heads: number[];
  /** With `ridge`: phrase time → x. */
  axis?: TimeAxis;
}

// Printed-score look: black on white; matched notes violet, context grey, sounding note red.
const COLORS = { matched: "#6d28d9", context: "#a1a1aa", active: "#e11d48" };

/** The measures around a match, real rhythm, matched notes coloured. Engraved by Verovio. */
export function StaffSnippet({ excerpt, keyGuess, activeNote, terrain, showTerrain = false, playIndex = null, legend = true, label, skipped, number = null, ridge = null, playAt = null }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [svg, setSvg] = useState("");
  const [error, setError] = useState("");
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const { mei, noteIds } = useMemo(() => excerptToMei(excerpt, keyGuess), [excerpt, keyGuess]);

  useEffect(() => {
    let cancelled = false;
    getToolkit()
      .then((tk) => {
        if (cancelled) return;
        tk.setOptions({
          // One system at natural spacing; the page shrinks to fit, wide excerpts scroll.
          breaks: "none",
          pageWidth: 60000,
          adjustPageWidth: true,
          adjustPageHeight: true,
          scale: 58,
          pageMarginTop: 30,
          pageMarginBottom: 10,
          pageMarginLeft: 30,
          pageMarginRight: 30,
          header: "none",
          footer: "none",
        });
        if (!tk.loadData(mei)) throw new Error(tk.getLog() || "MEI could not be loaded");
        setSvg(tk.renderToSVG(1));
        setError("");
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        console.error("staff rendering failed", e);
        setSvg("");
        setError("악보를 그리지 못했습니다.");
      });
    return () => {
      cancelled = true;
    };
  }, [mei]);

  useEffect(() => {
    const root = host.current;
    if (!root || !svg) return;
    for (const [id, index] of noteIds) {
      const el = root.querySelector<SVGGElement>(`[id="${id}"]`);
      if (!el) continue;
      const color =
        index === activeNote ? COLORS.active : excerpt.notes[index]?.matched ? COLORS.matched : COLORS.context;
      // The note group holds head, stem, accidental, dots; colour them all (not the ring).
      for (const part of [el, ...el.querySelectorAll<SVGElement>("*")]) {
        if (part.classList.contains("skip-ring")) continue;
        part.style.fill = color;
        part.style.stroke = color;
      }
    }
  }, [svg, noteIds, activeNote, excerpt]);

  // A dotted ring round each note that sits out, sized to its head in the engraving's own units.
  useEffect(() => {
    const root = host.current;
    if (!root || !svg) return;
    root.querySelectorAll(".skip-ring").forEach((ring) => ring.remove());
    const rest = new Set(skipped ?? []);
    if (!rest.size) return;
    const ringed = new Set<number>();
    for (const [id, index] of noteIds) {
      if (!rest.has(index) || ringed.has(index)) continue;
      const el = root.querySelector<SVGGElement>(`[id="${id}"]`);
      const head = el?.querySelector<SVGGraphicsElement>(".notehead");
      if (!el || !head) continue;
      const box = head.getBBox();
      if (!box.width) continue;
      const ring = document.createElementNS(SVG_NS, "ellipse");
      ring.setAttribute("class", "skip-ring");
      ring.setAttribute("cx", String(box.x + box.width / 2));
      ring.setAttribute("cy", String(box.y + box.height / 2));
      ring.setAttribute("rx", String(box.width * 1.05));
      ring.setAttribute("ry", String(box.height * 1.25));
      ring.setAttribute("fill", "none");
      ring.setAttribute("stroke", "#52525b");
      ring.setAttribute("stroke-width", String(box.height * 0.12));
      ring.setAttribute("stroke-dasharray", `${box.height * 0.25} ${box.height * 0.2}`);
      // Inside the head's own group, so the box and the ring share one coordinate system.
      (head.tagName === "g" ? head : head.parentNode)?.appendChild(ring);
      ringed.add(index);
    }
  }, [svg, noteIds, skipped]);

  // Measure the engraved noteheads of the matched notes and lay the skyline along them.
  useLayoutEffect(() => {
    const root = host.current;
    if (!root || !svg || !(terrain || ridge)) {
      setOverlay(null);
      return;
    }
    const origin = root.getBoundingClientRect();
    const firstPiece = new Map<number, string>();
    for (const [id, index] of noteIds) if (!firstPiece.has(index)) firstPiece.set(index, id);
    const heads: Point[] = [];
    const timed: { onset: number; duration: number }[] = [];
    excerpt.notes.forEach((note, index) => {
      const id = firstPiece.get(index);
      if (!id || (!ridge && !note.matched)) return;
      const el = root.querySelector<SVGGElement>(`[id="${id}"]`);
      const head = el?.querySelector<SVGGraphicsElement>(".notehead") ?? el;
      if (!head) return;
      const r = head.getBoundingClientRect();
      heads.push({ x: r.left + r.width / 2 - origin.left, y: r.top + r.height / 2 - origin.top });
      timed.push(note);
    });
    const size = { width: root.offsetWidth, height: root.offsetHeight };
    if (ridge) {
      const laid = ridgeUnderStaff(ridge, timed.map((n) => n.onset), timed.map((n) => n.duration), heads);
      setOverlay(laid ? { ...size, line: laid.line, heads: heads.map((p) => p.x), axis: laid.axis } : null);
      return;
    }
    const line = terrainLine(terrain!, heads);
    setOverlay(line.length ? { ...size, line, heads: heads.map((p) => p.x) } : null);
  }, [svg, noteIds, excerpt, terrain, ridge]);

  const matched = excerpt.notes.filter((n) => n.matched).length;
  const shown = showTerrain || !!ridge;
  const headX = overlay?.axis
    ? (playAt !== null ? axisX(overlay.axis, playAt) : null)
    : overlay && showTerrain && playIndex !== null ? alongPoints(overlay.heads, playIndex) : null;
  // Keep the moving line in view when the staff is wider than the card.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = scroller.current;
    if (!box || headX === null || box.scrollWidth <= box.clientWidth) return;
    const margin = box.clientWidth * 0.25;
    if (headX < box.scrollLeft + margin || headX > box.scrollLeft + box.clientWidth - margin) {
      box.scrollLeft = Math.max(0, headX - box.clientWidth / 2);
    }
  }, [headX]);
  // Without a skyline line to follow, keep the sounding note in view.
  useEffect(() => {
    const box = scroller.current;
    const root = host.current;
    if (!box || !root || headX !== null || activeNote === null || box.scrollWidth <= box.clientWidth) return;
    const el = root.querySelector<SVGGraphicsElement>(`[id="n${activeNote}p0"]`);
    if (!el) return;
    const x = el.getBoundingClientRect().left - box.getBoundingClientRect().left + box.scrollLeft;
    const margin = box.clientWidth * 0.25;
    if (x < box.scrollLeft + margin || x > box.scrollLeft + box.clientWidth - margin) {
      box.scrollLeft = Math.max(0, x - box.clientWidth / 2);
    }
  }, [activeNote, headX]);
  return (
    <div className="staff">
      <div className="staff-scroll" ref={scroller}>
        {error ? (
          <p className="staff-error">{error}</p>
        ) : (
          <div className="staff-canvas">
            {number !== null && <span className="staff-number" aria-hidden="true">{number}</span>}
            {overlay && (
              <svg
                className={`staff-terrain${shown ? " visible" : ""}${ridge ? " scene" : ""}`}
                aria-hidden="true"
                width={overlay.width}
                height={overlay.height}
                viewBox={`0 0 ${overlay.width} ${overlay.height}`}
              >
                <path d={silhouettePath(overlay.line, overlay.height)} className="fill" />
                <path d={`M${overlay.line.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" L")}`} className="ridge" />
                {headX !== null && <line className="head" x1={headX} x2={headX} y1={0} y2={overlay.height} />}
              </svg>
            )}
            <div
              ref={host}
              className="staff-engraving"
              role="img"
              aria-label={label ?? `일치 구간 악보: ${excerpt.measures.length}마디, 일치한 음 ${matched}개`}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          </div>
        )}
      </div>
      {legend && <p className="staff-legend">
        <span className="dot matched" /> 일치한 음 <span className="dot context" /> 앞뒤 음
        <span className="dot active" /> 지금 나는 음
        {overlay && showTerrain && <><span className="swatch terrain" /> 맞춰 본 윤곽</>}
      </p>}
    </div>
  );
}
