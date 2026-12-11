"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as MapLibre, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useLang } from "@/components/Lang";
import type { ExpeditionEvent } from "@/lib/expedition";
import type { Key } from "@/lib/i18n";

interface Props {
  event: ExpeditionEvent;
  /** Place ids already collected by anyone (shown dimmed with a check). */
  collected: Set<string>;
  /** Bars whose icons pulse (asked by a friend). */
  highlight: number | null;
  selected: string | null;
  onSelect: (bar: number, place: string) => void;
}

export function ExpeditionMap({ event, collected, highlight, selected, onSelect }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const markers = useRef(new Map<string, { marker: Marker; element: HTMLButtonElement; bar: number }>());
  const select = useRef(onSelect);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<Key | "">("");
  const { t } = useLang();
  useEffect(() => { select.current = onSelect; }, [onSelect]);

  useEffect(() => {
    let disposed = false;
    const placed = markers.current;
    import("maplibre-gl").then(({ Map, Marker, NavigationControl, LngLatBounds }) => {
      if (disposed || !host.current) return;
      const places = event.bars.flatMap((b) => b.places);
      const bounds = new LngLatBounds();
      places.forEach((p) => bounds.extend([p.lon, p.lat]));
      const created = new Map({
        container: host.current, style: "https://tiles.openfreemap.org/styles/liberty",
        bounds: places.length ? bounds : undefined, fitBoundsOptions: { padding: 48 },
        center: places.length ? undefined : [126.98, 37.57], zoom: places.length ? undefined : 10,
        maxPitch: 0, dragRotate: false, pitchWithRotate: false, touchPitch: false,
        attributionControl: false, renderWorldCopies: false,
      });
      map.current = created;
      created.touchZoomRotate.disableRotation();
      created.keyboard.disableRotation();
      created.addControl(new NavigationControl({ showCompass: false }), "top-right");
      created.on("error", () => {
        if (!created.isStyleLoaded() && !disposed) setError("common.mapTilesFailed");
      });
      for (const bar of event.bars) {
        for (const place of bar.places) {
          const element = document.createElement("button");
          element.type = "button";
          element.className = "melody-icon";
          element.textContent = String(bar.index + 1);
          element.addEventListener("click", (e) => { e.stopPropagation(); select.current(bar.index, place.id); });
          const marker = new Marker({ element }).setLngLat([place.lon, place.lat]).addTo(created);
          placed.set(place.id, { marker, element, bar: bar.index });
        }
      }
      setReady(true);
    }).catch(() => { if (!disposed) setError("common.mapNoWebgl"); });
    return () => {
      disposed = true;
      placed.forEach(({ marker }) => marker.remove());
      placed.clear();
      map.current?.remove();
      map.current = null;
    };
  }, [event]);

  useEffect(() => {
    markers.current.forEach(({ element, bar }, id) => {
      element.classList.toggle("collected", collected.has(id));
      element.classList.toggle("selected", selected === id);
      element.classList.toggle("asked", highlight === bar);
    });
  }, [collected, selected, highlight, ready]);

  // Named in the page's language, again whenever it changes.
  useEffect(() => {
    markers.current.forEach(({ element, bar }) => element.setAttribute("aria-label", t("emap.marker", { n: bar + 1 })));
  }, [t, ready]);

  useEffect(() => {
    if (highlight === null || !ready) return;
    const place = event.bars[highlight]?.places[0];
    if (place) map.current?.easeTo({ center: [place.lon, place.lat], zoom: 13, duration: 700 });
  }, [highlight, ready, event]);

  return <>
    <div className="expedition-map" ref={host} aria-label={t("emap.aria")} />
    {error && <div className="tile-error" role="alert">{t(error)}</div>}
    <small className="map-attribution"><a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://openmaptiles.org/">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a></small>
  </>;
}
