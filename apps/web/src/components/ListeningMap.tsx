"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Map as MapLibre, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { ScanDirection } from "@/lib/types";
import { HFOV } from "@/lib/viewMap";
import { useLang } from "@/components/Lang";
import type { Key } from "@/lib/i18n";

export interface MapPoint { lat: number; lon: number }
export const FIRST_POINT: MapPoint = { lat: 33.3575, lon: 126.4625 };

interface Props {
  point: MapPoint;
  /** Direction of the view cone; null draws only the point (no compass reading). */
  heading: number | null;
  /** Width of the view cone in degrees. */
  fov?: number;
  directions?: ScanDirection[];
  /** Tapping the map picks a point; without it the map is for looking only. */
  onSelect?: (point: MapPoint) => void;
  /** The map moves here whenever a new object is passed (e.g. after "my location"). */
  focus?: MapPoint | null;
  zoom?: number;
  label?: string;
}

export function ListeningMap({
  point, heading, fov = HFOV, directions = [], onSelect, focus = null, zoom = 12.8, label,
}: Props) {
  const { t } = useLang();
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const marker = useRef<Marker | null>(null);
  const select = useRef(onSelect);
  const start = useRef(focus ?? FIRST_POINT);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [error, setError] = useState<Key | "">("");
  const [retry, setRetry] = useState(0);
  useEffect(() => { select.current = onSelect; }, [onSelect]);
  useEffect(() => {
    let disposed = false;
    let remove: (() => void) | undefined;
    setError("");
    import("maplibre-gl").then(({ Map, Marker, NavigationControl }) => {
      if (disposed || !host.current) return;
      const created = new Map({
        container: host.current, style: "https://tiles.openfreemap.org/styles/liberty",
        center: [start.current.lon, start.current.lat], zoom, maxPitch: 0,
        dragRotate: false, pitchWithRotate: false, touchPitch: false,
        attributionControl: false, renderWorldCopies: false,
      });
      map.current = created;
      remove = () => created.remove();
      created.touchZoomRotate.disableRotation();
      created.keyboard.disableRotation();
      created.addControl(new NavigationControl({ showCompass: false }), "top-right");
      created.on("click", ({ lngLat }) => select.current?.({ lat: lngLat.lat, lon: lngLat.lng }));
      created.on("error", () => {
        if (!created.isStyleLoaded() && !disposed) setError("common.mapTilesFailed");
      });
      created.on("idle", () => { if (created.isStyleLoaded()) setError(""); });
      const element = document.createElement("div");
      element.className = "listening-marker";
      marker.current = new Marker({ element }).setLngLat([start.current.lon, start.current.lat]).addTo(created);
      setAnchor(element);
    }).catch(() => { if (!disposed) setError("common.mapNoWebgl"); });
    return () => { disposed = true; marker.current = null; map.current = null; remove?.(); };
  }, [retry, zoom]);
  useEffect(() => { marker.current?.setLngLat([point.lon, point.lat]); }, [point, anchor]);
  useEffect(() => {
    if (!focus) return;
    start.current = focus;
    map.current?.easeTo({ center: [focus.lon, focus.lat], duration: 600 });
  }, [focus, anchor]);
  const tipX = 77 * Math.sin(fov * Math.PI / 360);
  const tipY = -77 * Math.cos(fov * Math.PI / 360);
  return <>
    <div className={`listening-map${onSelect ? "" : " view-only"}`} ref={host} aria-label={label ?? t("lmap.label")} />
    {anchor && createPortal(<svg aria-hidden="true" viewBox="-90 -90 180 180" width="180" height="180">
      {heading !== null && <g transform={`rotate(${heading})`}>
        <path d={`M0,0 L${-tipX},${tipY} A77,77 0 0,1 ${tipX},${tipY} Z`} fill="#00716e" fillOpacity=".24" stroke="#00615e" strokeWidth="2"/>
        <path d="M0 0 V-77" stroke="#166d67" strokeDasharray="4 4"/>
      </g>}
      {directions.map(d => <path key={d.heading_deg} transform={`rotate(${d.heading_deg})`}
        d="M0 -14 V-57 M-5 -50 L0 -58 L5 -50" fill="none" stroke="#681f67"
        opacity={.18 + .82 * d.best.similarity ** 3} strokeWidth="4" strokeLinecap="round"/>)}
      <circle r="8" fill="#124e4c" stroke="white" strokeWidth="3"/>
    </svg>, anchor)}
    {error && <div className="tile-error" role="alert">{t(error)} <button onClick={() => setRetry(n => n+1)}>{t("common.retry")}</button></div>}
    <small className="map-attribution"><a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://openmaptiles.org/">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a></small>
  </>;
}
