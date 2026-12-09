"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as MapLibre, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Friend, Gait, Walk } from "@/lib/walk";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
/** Seconds per stride (left and right paw) for each gait. */
const CYCLE: Record<Gait, number> = { idle: 0.4, walk: 0.38, run: 0.26, back: 0.55, "turn-left": 0.45, "turn-right": 0.45 };

/**
 * The walker seen from behind (the camera follows it), in the trail friends' colors. Parts are
 * separate so the stylesheet can step the paws, swing the arms, sway the tail and bob the body.
 * When it stops it turns round to face the player (the illustration). Both friends share the
 * parts and their class names; the field mouse's colors are in walk.css (`.friend-mouse`).
 */
const SQUIRREL = `<svg class="walker-puppet" viewBox="0 0 100 120" aria-hidden="true">
  <g class="pp-all">
    <ellipse class="pp-foot pp-foot-l" cx="33" cy="113" rx="10" ry="5.5"/>
    <ellipse class="pp-foot pp-foot-r" cx="67" cy="113" rx="10" ry="5.5"/>
    <ellipse class="pp-arm pp-arm-l" cx="20" cy="86" rx="7" ry="10"/>
    <ellipse class="pp-arm pp-arm-r" cx="80" cy="86" rx="7" ry="10"/>
    <path class="pp-body" d="M50 60 C70 60 84 76 84 94 C84 108 70 115 50 115 C30 115 16 108 16 94 C16 76 30 60 50 60 Z"/>
    <!-- Set wide and tipped outwards, as in the illustration. -->
    <path class="pp-ear" d="M26 47 Q18 27 26 16 Q37 20 42 35 Z"/>
    <path class="pp-ear" d="M74 47 Q82 27 74 16 Q63 20 58 35 Z"/>
    <path class="pp-ear-tuft" d="M25 18 Q24 12 29 14 M75 18 Q76 12 71 14"/>
    <!-- Like the illustration: a narrow crown widening into full cheeks, straight into the body. -->
    <path class="pp-head" d="M50 29 C62 29 70 37 72 47 C76 53 79 60 77 66 C73 72 62 75 50 75 C38 75 27 72 23 66 C21 60 24 53 28 47 C30 37 38 29 50 29 Z"/>
    <path class="pp-scarf" d="M25 68 Q50 81 75 68 L76 75 Q50 89 24 75 Z"/>
    <path class="pp-scarf pp-scarf-end" d="M33 76 L26 89 L36 87 Z"/>
    <g class="pp-tail">
      <path class="pp-tail-fur" d="M46 114 C64 117 82 110 88 94 C94 78 88 66 88 54 C88 42 94 34 98 32 C90 20 70 24 66 40 C63 52 68 64 64 76 C60 90 54 104 46 114 Z"/>
      <path class="pp-tail-light" d="M54 108 C66 108 78 102 82 90 C86 78 81 66 81 55 C81 45 85 37 90 33 C80 32 72 38 71 48 C70 60 74 70 70 82 C67 94 62 102 54 108 Z"/>
    </g>
  </g>
</svg>`;
/** The field mouse: rounder all over, big round ears set wide, a short thin tail, olive scarf. */
const MOUSE = `<svg class="walker-puppet" viewBox="0 0 100 120" aria-hidden="true">
  <g class="pp-all">
    <ellipse class="pp-foot pp-foot-l" cx="32" cy="113" rx="10" ry="5.5"/>
    <ellipse class="pp-foot pp-foot-r" cx="68" cy="113" rx="10" ry="5.5"/>
    <ellipse class="pp-arm pp-arm-l" cx="18" cy="86" rx="7" ry="10"/>
    <ellipse class="pp-arm pp-arm-r" cx="82" cy="86" rx="7" ry="10"/>
    <path class="pp-body" d="M50 58 C72 58 86 76 86 94 C86 109 71 115 50 115 C29 115 14 109 14 94 C14 76 28 58 50 58 Z"/>
    <circle class="pp-ear" cx="25" cy="33" r="14"/>
    <circle class="pp-ear" cx="75" cy="33" r="14"/>
    <!-- From behind, the pink inside shows only at the rim. -->
    <path class="pp-ear-inner" d="M13 28 Q15 20 23 19 Q16 24 16 33 Z M87 28 Q85 20 77 19 Q84 24 84 33 Z"/>
    <path class="pp-head" d="M50 31 C65 31 75 39 77 50 C79 58 79 64 76 68 C71 74 61 76 50 76 C39 76 29 74 24 68 C21 64 21 58 23 50 C25 39 35 31 50 31 Z"/>
    <path class="pp-scarf" d="M23 68 Q50 82 77 68 L78 75 Q50 90 22 75 Z"/>
    <path class="pp-scarf pp-scarf-end" d="M32 77 L25 90 L35 88 Z"/>
    <g class="pp-tail">
      <path class="pp-tail-fur" d="M50 110 C58 117 70 120 79 114 C82 112 81 109 78 110 C70 114 60 113 53 106 Z"/>
    </g>
  </g>
</svg>`;
const PUPPETS: Record<Friend, string> = { squirrel: SQUIRREL, mouse: MOUSE };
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
  /** How the walker moves (the puppet's pace and pose). */
  gait: Gait;
  /** Standing within earshot of a stop: ears up. */
  listening: boolean;
  /** Speech bubble over the walker, or "" for none. */
  say: string;
  /** Stops whose phrase is in the music box. */
  found: Set<string>;
  /** Who walks: the squirrel or the field mouse. */
  friend: Friend;
}

/** The street seen from just behind the walker: tilted map, 3D buildings, the route and its stops. */
export function WalkMap({ walk, lat, lon, bearing, gait, listening, say, found, friend }: Props) {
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
      element.innerHTML = `<div class="walker-say" hidden></div><div class="walker-shadow"></div>`
        + `<span class="walker-dust walker-dust-l"></span><span class="walker-dust walker-dust-r"></span>${PUPPETS.squirrel}`
        + `<div class="walker-art" style="background-image:url('${BASE}/expeditions/trail-friends.webp')"></div>`;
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
    for (const g of Object.keys(CYCLE)) el.classList.toggle(`gait-${g}`, g === gait);
    el.classList.toggle("moving", gait !== "idle");
    el.classList.toggle("listening", listening && gait === "idle");
    el.style.setProperty("--cycle", `${CYCLE[gait]}s`);
    const bubble = el.querySelector<HTMLDivElement>(".walker-say");
    if (bubble) { bubble.textContent = say; bubble.hidden = !say; }
  }, [gait, listening, say, ready]);

  useEffect(() => {
    stops.current.forEach((el, id) => el.classList.toggle("found", found.has(id)));
  }, [found, ready]);

  // Swap the puppet in place (the map stays): its own shapes, the friend's colors and face.
  useEffect(() => {
    const el = walker.current?.element;
    const puppet = el?.querySelector(".walker-puppet");
    if (!el || !puppet) return;
    puppet.outerHTML = PUPPETS[friend];
    el.classList.toggle("friend-mouse", friend === "mouse");
  }, [friend, ready]);

  return <>
    <div className="walk-map" ref={host} role="img" aria-label={`${walk.name} 거리 지도`} />
    {error && <div className="tile-error" role="alert">{error}</div>}
    <small className="map-attribution"><a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://openmaptiles.org/">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a></small>
  </>;
}
