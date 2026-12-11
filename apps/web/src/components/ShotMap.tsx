"use client";

import Link from "next/link";
import { useMemo } from "react";

import { useLang } from "@/components/Lang";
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
  const { t } = useLang();
  const withView = meta.heading_deg != null;
  return (
    <div className="compare-map">
      <Link href="/map" className="button primary" onClick={() => saveMapStart(photoMapStart(meta, conditions, samples, true))}>
        {t(withView ? "shot.compare" : "shot.explore")}
      </Link>
      <small>
        {t(withView ? "shot.compareHelp" : "shot.exploreHelp")}
      </small>
    </div>
  );
}

/** Where the photo was taken and which way the camera faced, with the analyzed field of view. */
export function ShotMap({ meta, conditions, samples }: Props) {
  const { lang, t } = useLang();
  const point = useMemo(() => ({ lat: meta.lat, lon: meta.lon }), [meta.lat, meta.lon]);
  const heading = meta.heading_deg ?? null;
  const hfov = conditions.hfov_deg;
  return (
    <section className="shot" aria-label={t("shot.aria")}>
      <h2>{t("shot.title")}</h2>
      <div className="shot-map">
        <ListeningMap point={point} focus={point} heading={heading} fov={hfov} zoom={14} label={t("shot.mapLabel")} />
      </div>
      <p className="shot-caption">
        <span>{formatPoint(meta.lat, meta.lon)}</span>
        {meta.accuracy_m != null && <span>GPS ±{Math.round(meta.accuracy_m)}m</span>}
        <span>{heading !== null ? `${compassLabel(heading, lang)} ${Math.round(heading)}°` : t("common.noHeading")}</span>
        <span>{t("common.fov", { deg: Number(hfov.toFixed(1)) })}</span>
      </p>
      {heading === null && <p className="muted shot-note">{t("shot.noHeadingNote")}</p>}
      <Link href="/map" className="map-link" onClick={() => saveMapStart(photoMapStart(meta, conditions, samples, true))}>
        {t(heading === null ? "shot.explore" : "shot.sameView")}
      </Link>
    </section>
  );
}
