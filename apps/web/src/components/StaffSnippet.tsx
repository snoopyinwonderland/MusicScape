"use client";

import { useEffect, useMemo, useRef } from "react";

import { excerptToAbc } from "@/lib/abc";
import type { Key } from "@/lib/melody";
import type { Excerpt } from "@/lib/types";

interface Props {
  excerpt: Excerpt;
  keyGuess: Key;
  /** Excerpt note index sounding now, highlighted. */
  activeNote: number | null;
}

// Printed-score look: black on white; matched notes violet, context grey, sounding note red.
const COLORS = { matched: "#6d28d9", context: "#a1a1aa", active: "#e11d48", ink: "#111111" };
/** Horizontal room per written note / bar line, in abcjs units before scaling. */
const PX_PER_NOTE = 30;
const PX_PER_BAR = 24;
const MIN_STAFF_WIDTH = 420;
const SCALE = 1.3;

/**
 * abcjs's own `scale` uses a CSS transform and clips its host (`overflow: hidden`), so the
 * scroll container never learns the real width. Scale the SVG's size instead and let it overflow.
 */
function enlarge(host: HTMLElement, scale: number) {
  const svg = host.querySelector("svg");
  if (!svg) return;
  const w = Number(svg.getAttribute("width"));
  const h = Number(svg.getAttribute("height"));
  if (!w || !h) return;
  if (!svg.getAttribute("viewBox")) svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  svg.setAttribute("width", String(Math.round(w * scale)));
  svg.setAttribute("height", String(Math.round(h * scale)));
  svg.style.transform = "";
  host.style.overflow = "visible";
  host.style.height = "auto";
  host.style.width = "max-content";
}

/** The measures around a match, real rhythm, matched notes coloured. Rendered by abcjs. */
export function StaffSnippet({ excerpt, keyGuess, activeNote }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const heads = useRef<Element[]>([]);
  const { abc, written } = useMemo(() => excerptToAbc(excerpt, keyGuess), [excerpt, keyGuess]);

  const paint = (active: number | null) => {
    heads.current.forEach((el, i) => {
      const index = written[i];
      if (index === undefined) return;
      const color =
        index === active ? COLORS.active : excerpt.notes[index]?.matched ? COLORS.matched : COLORS.context;
      for (const part of [el, ...el.querySelectorAll("*")] as (HTMLElement | SVGElement)[]) {
        part.style.fill = color;
        part.style.stroke = color;
      }
    });
  };

  useEffect(() => {
    let cancelled = false;
    void import("abcjs").then((mod) => {
      // CommonJS package: the bundler may or may not wrap it in `default`.
      const abcjs = mod.default ?? (mod as unknown as typeof mod.default);
      if (cancelled || !host.current) return;
      // Fixed size (not responsive): wide excerpts get wider than the card and scroll sideways
      // instead of being squeezed until the notes are unreadable.
      const staffwidth = Math.max(
        MIN_STAFF_WIDTH,
        written.length * PX_PER_NOTE + excerpt.measures.length * PX_PER_BAR,
      );
      abcjs.renderAbc(host.current, abc, {
        add_classes: true,
        foregroundColor: COLORS.ink,
        staffwidth,
        paddingtop: 4,
        paddingbottom: 4,
        paddingleft: 6,
        paddingright: 6,
      });
      enlarge(host.current, SCALE);
      heads.current = [...host.current.querySelectorAll(".abcjs-note")];
      if (heads.current.length !== written.length) {
        console.warn(`staff: ${heads.current.length} note heads for ${written.length} written notes`);
      }
      paint(activeNote);
    });
    return () => {
      cancelled = true;
    };
    // paint/activeNote are applied by the effect below on later changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abc]);

  useEffect(() => {
    paint(activeNote);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeNote]);

  const matched = excerpt.notes.filter((n) => n.matched).length;
  return (
    <div className="staff">
      <div className="staff-scroll">
        <div ref={host} role="img" aria-label={`일치 구간 악보: ${excerpt.measures.length}마디, 일치한 음 ${matched}개`} />
      </div>
      <p className="staff-legend">
        <span className="dot matched" /> 일치한 음 <span className="dot context" /> 앞뒤 음
        <span className="dot active" /> 지금 나는 음
      </p>
    </div>
  );
}
