"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { ScanDirection } from "@/lib/types";
import { HFOV } from "@/lib/viewMap";

export interface MapPoint { lat: number; lon: number }
export const FIRST_POINT: MapPoint = { lat: 33.3575, lon: 126.4625 };

interface Props {
  point: MapPoint;
  heading: number;
  directions: ScanDirection[];
  onSelect: (point: MapPoint) => void;
}

export function ListeningMap({ point, heading, directions, onSelect }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const marker = useRef<Marker | null>(null);
  const select = useRef(onSelect);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => { select.current = onSelect; }, [onSelect]);
  useEffect(() => {
    let disposed = false;
    let remove: (() => void) | undefined;
    setError("");
    import("maplibre-gl").then(({ Map, Marker, NavigationControl }) => {
      if (disposed || !host.current) return;
      const map = new Map({
        container: host.current, style: "https://tiles.openfreemap.org/styles/liberty",
        center: [FIRST_POINT.lon, FIRST_POINT.lat], zoom: 12.8, maxPitch: 0,
        dragRotate: false, pitchWithRotate: false, touchPitch: false,
        attributionControl: false, renderWorldCopies: false,
      });
      remove = () => map.remove();
      map.touchZoomRotate.disableRotation();
      map.keyboard.disableRotation();
      map.addControl(new NavigationControl({ showCompass: false }), "top-right");
      map.on("click", ({ lngLat }) => select.current({ lat: lngLat.lat, lon: lngLat.lng }));
      map.on("error", () => {
        if (!map.isStyleLoaded() && !disposed) setError("지도 타일을 불러오지 못했습니다.");
      });
      map.on("idle", () => { if (map.isStyleLoaded()) setError(""); });
      const element = document.createElement("div");
      element.className = "listening-marker";
      marker.current = new Marker({ element }).setLngLat([FIRST_POINT.lon, FIRST_POINT.lat]).addTo(map);
      setAnchor(element);
    }).catch(() => { if (!disposed) setError("지도를 열 수 없습니다. 브라우저의 WebGL 지원을 확인해 주세요."); });
    return () => { disposed = true; marker.current = null; remove?.(); };
  }, [retry]);
  useEffect(() => { marker.current?.setLngLat([point.lon, point.lat]); }, [point, anchor]);
  const tipX = 77 * Math.sin(HFOV * Math.PI / 360);
  const tipY = -77 * Math.cos(HFOV * Math.PI / 360);
  return <>
    <div className="listening-map" ref={host} aria-label="관측 지점 선택 지도" />
    {anchor && createPortal(<svg aria-hidden="true" viewBox="-90 -90 180 180" width="180" height="180">
      <g transform={`rotate(${heading})`}>
        <path d={`M0,0 L${-tipX},${tipY} A77,77 0 0,1 ${tipX},${tipY} Z`} fill="#00716e" fillOpacity=".24" stroke="#00615e" strokeWidth="2"/>
        <path d="M0 0 V-77" stroke="#166d67" strokeDasharray="4 4"/>
      </g>
      {directions.map(d => <path key={d.heading_deg} transform={`rotate(${d.heading_deg})`}
        d="M0 -14 V-57 M-5 -50 L0 -58 L5 -50" fill="none" stroke="#681f67"
        opacity={.18 + .82 * d.best.similarity ** 3} strokeWidth="4" strokeLinecap="round"/>)}
      <circle r="8" fill="#124e4c" stroke="white" strokeWidth="3"/>
    </svg>, anchor)}
    {error && <div className="tile-error" role="alert">{error} <button onClick={() => setRetry(n => n+1)}>다시 시도</button></div>}
    <small className="map-attribution"><a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://openmaptiles.org/">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a></small>
  </>;
}
