"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { Key } from "@/lib/melody";
import { excerptToMei } from "@/lib/mei";
import { silhouettePath, terrainLine, type Point } from "@/lib/terrainOverlay";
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
}

interface Overlay {
  width: number;
  height: number;
  line: Point[];
}

// Printed-score look: black on white; matched notes violet, context grey, sounding note red.
const COLORS = { matched: "#6d28d9", context: "#a1a1aa", active: "#e11d48" };

/** The measures around a match, real rhythm, matched notes coloured. Engraved by Verovio. */
export function StaffSnippet({ excerpt, keyGuess, activeNote, terrain, showTerrain = false }: Props) {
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
      // The note group holds head, stem, accidental, dots; colour them all.
      for (const part of [el, ...el.querySelectorAll<SVGElement>("*")]) {
        part.style.fill = color;
        part.style.stroke = color;
      }
    }
  }, [svg, noteIds, activeNote, excerpt]);

  // Measure the engraved noteheads of the matched notes and lay the skyline along them.
  useLayoutEffect(() => {
    const root = host.current;
    if (!root || !svg || !terrain) {
      setOverlay(null);
      return;
    }
    const origin = root.getBoundingClientRect();
    const firstPiece = new Map<number, string>();
    for (const [id, index] of noteIds) if (!firstPiece.has(index)) firstPiece.set(index, id);
    const heads: Point[] = [];
    excerpt.notes.forEach((note, index) => {
      const id = firstPiece.get(index);
      if (!note.matched || !id) return;
      const el = root.querySelector<SVGGElement>(`[id="${id}"]`);
      const head = el?.querySelector<SVGGraphicsElement>(".notehead") ?? el;
      if (!head) return;
      const r = head.getBoundingClientRect();
      heads.push({ x: r.left + r.width / 2 - origin.left, y: r.top + r.height / 2 - origin.top });
    });
    const line = terrainLine(terrain, heads);
    setOverlay(line.length ? { width: root.offsetWidth, height: root.offsetHeight, line } : null);
  }, [svg, noteIds, excerpt, terrain]);

  const matched = excerpt.notes.filter((n) => n.matched).length;
  return (
    <div className="staff">
      <div className="staff-scroll">
        {error ? (
          <p className="staff-error">{error}</p>
        ) : (
          <div className="staff-canvas">
            {overlay && (
              <svg
                className={`staff-terrain${showTerrain ? " visible" : ""}`}
                aria-hidden="true"
                width={overlay.width}
                height={overlay.height}
                viewBox={`0 0 ${overlay.width} ${overlay.height}`}
              >
                <path d={silhouettePath(overlay.line, overlay.height)} className="fill" />
                <path d={`M${overlay.line.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" L")}`} className="ridge" />
              </svg>
            )}
            <div
              ref={host}
              className="staff-engraving"
              role="img"
              aria-label={`일치 구간 악보: ${excerpt.measures.length}마디, 일치한 음 ${matched}개`}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          </div>
        )}
      </div>
      <p className="staff-legend">
        <span className="dot matched" /> 일치한 음 <span className="dot context" /> 앞뒤 음
        <span className="dot active" /> 지금 나는 음
        {overlay && showTerrain && <><span className="swatch terrain" /> 맞춰 본 윤곽</>}
      </p>
    </div>
  );
}
