"use client";

import { useEffect, useRef } from "react";
import { useLang } from "@/components/Lang";
import type { Lighting } from "@/lib/daylight";
import type { Bar, Find, Place } from "@/lib/expedition";
import { drawScene } from "@/lib/inkScene";

interface Props {
  finderArt: HTMLImageElement | null;
  bar: Bar;
  place: Place | null;
  finders: Find[];
  playhead: number | null;
  /** The song's pitch range, so the strip matches the ending's. */
  range?: [number, number];
  /** Bottom-right caption (default "N마디" in the page's language). */
  caption?: string;
  /** Where the music-box tape goes (see drawScene). */
  tape?: "sky" | "ridge";
  /** Street scene: roofs drawn as solid ink in front of the land. */
  buildings?: boolean;
  /** The hour's light (sky, sun, mist, lit windows); the plain paper scene without it. */
  light?: Lighting;
}

/** One bar's ink-wash scene: the place's ridge with the bar punched on a music-box strip above it. */
export function ScenePreview({ bar, place, finders, playhead, finderArt, range, caption, tape, buildings, light }: Props) {
  const { lang, t } = useLang();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const draw = () => {
      const ratio = window.devicePixelRatio || 1;
      const { width, height } = el.getBoundingClientRect();
      el.width = Math.round(width * ratio);
      el.height = Math.round(height * ratio);
      const ctx = el.getContext("2d");
      if (!ctx) return;
      ctx.scale(ratio, ratio);
      drawScene(ctx, { x: 0, y: 0, w: width, h: height }, { bar, place, finders, playhead, finderArt, range, caption, tape, buildings, lang, light });
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    return () => observer.disconnect();
  }, [bar, place, finders, playhead, finderArt, range, caption, tape, buildings, lang, light]);
  // An expedition's bars are the song's numbered fragments; a phrase placed in its score (walks,
  // the showcase) is named by its first bar's number there, if it has one.
  const label = !bar.staff ? t("scene.aria", { n: bar.index + 1 })
    : bar.staff.number ? t("scene.ariaFrom", { n: bar.staff.number }) : t("scene.ariaPlain");
  return <canvas className="scene-preview" ref={canvas} aria-label={label} role="img" />;
}
