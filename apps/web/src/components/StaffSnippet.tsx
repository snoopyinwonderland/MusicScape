"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import type { Key } from "@/lib/melody";
import { excerptToMei } from "@/lib/mei";
import type { Excerpt } from "@/lib/types";
import { getToolkit } from "@/lib/verovio";

interface Props {
  excerpt: Excerpt;
  keyGuess: Key;
  /** Excerpt note index sounding now, highlighted. */
  activeNote: number | null;
}

// Printed-score look: black on white; matched notes violet, context grey, sounding note red.
const COLORS = { matched: "#6d28d9", context: "#a1a1aa", active: "#e11d48" };

/** The measures around a match, real rhythm, matched notes coloured. Engraved by Verovio. */
export function StaffSnippet({ excerpt, keyGuess, activeNote }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [svg, setSvg] = useState("");
  const [error, setError] = useState("");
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

  const matched = excerpt.notes.filter((n) => n.matched).length;
  return (
    <div className="staff">
      <div className="staff-scroll">
        {error ? (
          <p className="staff-error">{error}</p>
        ) : (
          <div
            ref={host}
            role="img"
            aria-label={`일치 구간 악보: ${excerpt.measures.length}마디, 일치한 음 ${matched}개`}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        )}
      </div>
      <p className="staff-legend">
        <span className="dot matched" /> 일치한 음 <span className="dot context" /> 앞뒤 음
        <span className="dot active" /> 지금 나는 음
      </p>
    </div>
  );
}
