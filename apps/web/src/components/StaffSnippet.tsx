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

const COLORS = { matched: "#c9a7ff", context: "#6b7280", active: "#ffffff", ink: "#c9ced9" };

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
      abcjs.renderAbc(host.current, abc, {
        add_classes: true,
        responsive: "resize",
        foregroundColor: COLORS.ink,
        paddingtop: 0,
        paddingbottom: 0,
        paddingleft: 0,
        paddingright: 0,
      });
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
      <div ref={host} role="img" aria-label={`일치 구간 악보: ${excerpt.measures.length}마디, 일치한 음 ${matched}개`} />
      <p className="staff-legend">
        <span className="dot matched" /> 일치한 음 <span className="dot context" /> 앞뒤 음
      </p>
    </div>
  );
}
