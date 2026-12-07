"use client";

import { useEffect, useRef } from "react";
import type { Bar, Find, Place } from "@/lib/expedition";
import { drawScene } from "@/lib/inkScene";

interface Props {
  finderArt: HTMLImageElement | null;
  bar: Bar;
  place: Place | null;
  finders: Find[];
  playhead: number | null;
}

/** One bar's ink-wash scene: the place's ridge with the bar's notes on a staff along it. */
export function ScenePreview({ bar, place, finders, playhead, finderArt }: Props) {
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
      drawScene(ctx, { x: 0, y: 0, w: width, h: height }, { bar, place, finders, playhead, finderArt });
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    return () => observer.disconnect();
  }, [bar, place, finders, playhead, finderArt]);
  return <canvas className="scene-preview" ref={canvas}
    aria-label={`${bar.index + 1}마디 풍경과 선율`} role="img" />;
}
