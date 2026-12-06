"use client";

import Link from "next/link";
import { useMemo } from "react";

import { ListeningMap } from "@/components/ListeningMap";
import { photoMapStart, saveMapStart } from "@/lib/mapStart";
import type { CaptureMeta, Conditions } from "@/lib/types";
import { compassLabel } from "@/lib/viewMap";

export function formatPoint(lat: number, lon: number) {
  return `${Math.abs(lat).toFixed(5)}°${lat >= 0 ? "N" : "S"} · ${Math.abs(lon).toFixed(5)}°${lon >= 0 ? "E" : "W"}`;
}

interface Props {
  meta: CaptureMeta;
  conditions: Conditions;
  /** The photo's own skyline (or the drawn one), handed to /map for the overlay. */
  samples: (number | null)[];
}

/**
 * "지도 결과와 비교": opens /map with the photo's place, heading, field of view and conditions and
 * computes that view at once, with the photo skyline laid over it. Without a heading, /map opens
 * at the place only.
 */
export function CompareWithMap({ meta, conditions, samples }: Props) {
  const withView = meta.heading_deg != null;
  return (
    <div className="compare-map">
      <Link href="/map" className="button primary" onClick={() => saveMapStart(photoMapStart(meta, conditions, samples, true))}>
        {withView ? "지도 결과와 비교 ↗" : "이 지점에서 지도 탐색 ↗"}
      </Link>
      <small>
        {withView
          ? "사진의 좌표·방향·화각 그대로 지도에서 능선과 음악을 계산하고, 사진 윤곽을 겹쳐 보여 줍니다. 돌아오면 이 결과가 그대로 남아 있습니다."
          : "사진에 방향 정보가 없어 지점만 지도로 넘깁니다. 방향은 지도에서 다이얼로 고르세요."}
      </small>
    </div>
  );
}

/** Where the photo was taken and which way the camera faced, with the analyzed field of view. */
export function ShotMap({ meta, conditions, samples }: Props) {
  const point = useMemo(() => ({ lat: meta.lat, lon: meta.lon }), [meta.lat, meta.lon]);
  const heading = meta.heading_deg ?? null;
  const hfov = conditions.hfov_deg;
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
      <Link href="/map" className="map-link" onClick={() => saveMapStart(photoMapStart(meta, conditions, samples, true))}>
        {heading === null ? "이 지점에서 지도 탐색 ↗" : "같은 시야를 지도로 비교 ↗"}
      </Link>
    </section>
  );
}
