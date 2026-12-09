"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as MapLibre, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Walk } from "@/lib/walk";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
const ZOOM = 17.8;
// Steep enough that the street runs up to the horizon, where the view in front (drawn above the
// map) takes over.
const PITCH = 74;

interface Props {
  walk: Walk;
  /** Where the walker stands. */
  lat: number;
  lon: number;
  /** Camera direction: the walking direction, or where the walker looks at a stop. */
  bearing: number;
  /** "walk": bobbing; "listen": ears up at a stop. */
  mode: "idle" | "walk" | "listen";
  /** Speech bubble over the walker, or "" for none. */
  say: string;
  /** Stops whose phrase is in the music box. */
  found: Set<string>;
}

/** The street seen from just behind the walker: tilted map, 3D buildings, the route and its stops. */
export function WalkMap({ walk, lat, lon, bearing, mode, say, found }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const walker = useRef<{ marker: Marker; element: HTMLDivElement } | null>(null);
  const stops = useRef(new Map<string, HTMLDivElement>());
  const start = useRef({ lat, lon, bearing });
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let disposed = false;
    const placed = stops.current;
    const markers: Marker[] = [];
    import("maplibre-gl").then(({ Map, Marker }) => {
      if (disposed || !host.current) return;
      const created = new Map({
        container: host.current, style: "https://tiles.openfreemap.org/styles/liberty",
        center: [start.current.lon, start.current.lat], zoom: ZOOM, pitch: PITCH, bearing: start.current.bearing,
        maxPitch: 85, interactive: false, attributionControl: false, renderWorldCopies: false,
      });
      map.current = created;
      created.on("error", () => {
        if (!created.isStyleLoaded() && !disposed) setError("지도 타일을 불러오지 못했습니다.");
      });
      created.on("load", () => {
        if (disposed) return;
        // The same paper as the ink view above, so the map's horizon fades into it.
        created.setSky({ "sky-color": "#f4f0e6", "horizon-color": "#efe9dc", "sky-horizon-blend": 0.8,
          "fog-color": "#efe9dc", "fog-ground-blend": 0.6, "horizon-fog-blend": 0.8 });
        created.addSource("walk-route", {
          type: "geojson",
          data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: walk.route.map(([a, b]) => [b, a]) } },
        });
        created.addLayer({
          id: "walk-route", type: "line", source: "walk-route",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#b8372b", "line-width": 7, "line-opacity": 0.55 },
        });
        setReady(true);
      });
      for (const spot of walk.spots) {
        const element = document.createElement("div");
        element.className = "walk-stop";
        element.textContent = "♪";
        const place = spot.bar.places[0];
        markers.push(new Marker({ element }).setLngLat([place.lon, place.lat]).addTo(created));
        placed.set(spot.id, element);
      }
      const element = document.createElement("div");
      element.className = "walker";
      element.innerHTML = `<div class="walker-say" hidden></div><div class="walker-art" style="background-image:url('${BASE}/expeditions/trail-friends.webp')"></div>`;
      const marker = new Marker({ element, anchor: "bottom" }).setLngLat([start.current.lon, start.current.lat]).addTo(created);
      walker.current = { marker, element };
    }).catch(() => { if (!disposed) setError("지도를 열 수 없습니다. 브라우저의 WebGL 지원을 확인해 주세요."); });
    return () => {
      disposed = true;
      markers.forEach((m) => m.remove());
      walker.current?.marker.remove();
      walker.current = null;
      placed.clear();
      map.current?.remove();
      map.current = null;
    };
  }, [walk]);

  useEffect(() => {
    walker.current?.marker.setLngLat([lon, lat]);
    // Keep the walker in the lower part of the view so the street ahead fills the screen.
    const m = map.current;
    if (!m) return;
    m.jumpTo({ center: [lon, lat], bearing, padding: { top: m.getContainer().clientHeight * 0.45, bottom: 0, left: 0, right: 0 } });
  }, [lat, lon, bearing, ready]);

  useEffect(() => {
    const el = walker.current?.element;
    if (!el) return;
    el.classList.toggle("walking", mode === "walk");
    el.classList.toggle("listening", mode === "listen");
    const bubble = el.querySelector<HTMLDivElement>(".walker-say");
    if (bubble) { bubble.textContent = say; bubble.hidden = !say; }
  }, [mode, say, ready]);

  useEffect(() => {
    stops.current.forEach((el, id) => el.classList.toggle("found", found.has(id)));
  }, [found, ready]);

  return <>
    <div className="walk-map" ref={host} role="img" aria-label={`${walk.name} 거리 지도`} />
    {error && <div className="tile-error" role="alert">{error}</div>}
    <small className="map-attribution"><a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://openmaptiles.org/">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a></small>
  </>;
}
