"use client";

import Link from "next/link";
import { useMemo } from "react";

import { ListeningMap } from "@/components/ListeningMap";
import { saveMapStart } from "@/lib/mapStart";
import type { CaptureMeta } from "@/lib/types";
import { compassLabel } from "@/lib/viewMap";

export function formatPoint(lat: number, lon: number) {
  return `${Math.abs(lat).toFixed(5)}°${lat >= 0 ? "N" : "S"} · ${Math.abs(lon).toFixed(5)}°${lon >= 0 ? "E" : "W"}`;
}

/** Where the photo was taken and which way the camera faced, with the analyzed field of view. */
export function ShotMap({ meta, hfov }: { meta: CaptureMeta; hfov: number }) {
  const point = useMemo(() => ({ lat: meta.lat, lon: meta.lon }), [meta.lat, meta.lon]);
  const heading = meta.heading_deg ?? null;
  return (
    <section className="shot" aria-label="촬영 위치와 방향">
      <h2>촬영 위치</h2>
      <div className="shot-map">
        <ListeningMap point={point} focus={point} heading={heading} fov={hfov} zoom={14} label="촬영 위치와 방향 지도" />
      </div>
      <p className="shot-caption">
        <span>{formatPoint(meta.lat, meta.lon)}</span>
        {meta.accuracy_m != null && <span>GPS ±{Math.round(meta.accuracy_m)}m</span>}
        <span>{heading !== null ? `${compassLabel(heading)} ${Math.round(heading)}°` : "방위 없음"}</span>
        <span>화각 {Number(hfov.toFixed(1))}°</span>
      </p>
      {heading === null && <p className="muted shot-note">방위 센서 값이 없어 촬영 방향은 그리지 않았습니다.</p>}
      <Link href="/map" className="map-link" onClick={() => saveMapStart({ ...point, heading })}>
        이 지점에서 지도 탐색 ↗
      </Link>
    </section>
  );
}
