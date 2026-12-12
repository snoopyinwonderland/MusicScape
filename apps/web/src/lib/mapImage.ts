// A north-up street map around a point, drawn once off screen and copied to a 2D canvas for a
// share card. Browser only: MapLibre is loaded when the first map is asked for.

const STYLE = "https://tiles.openfreemap.org/styles/liberty";

export interface MapShot {
  lat: number;
  lon: number;
  /** Size on the card (px). Drawn at half that in CSS pixels, twice as sharp, so labels read. */
  w: number;
  h: number;
  zoom?: number;
  /** Lines to draw over the streets ([lat, lon] points), like the walk's route. */
  lines?: [number, number][][];
  /** Give up after this long (ms): the card is drawn without the map. */
  timeout?: number;
}

/** The map as a canvas the card can draw, or null when tiles or WebGL are not to be had. */
export async function mapImage({ lat, lon, w, h, zoom = 15.8, lines = [], timeout = 9000 }: MapShot): Promise<HTMLCanvasElement | null> {
  const { Map } = await import("maplibre-gl");
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  Object.assign(host.style, { position: "fixed", left: "-10000px", top: "0", width: `${w / 2}px`, height: `${h / 2}px`, pointerEvents: "none" });
  document.body.appendChild(host);
  let map: InstanceType<typeof Map> | null = null;
  try {
    map = new Map({
      container: host, style: STYLE, center: [lon, lat], zoom, bearing: 0, pitch: 0, pixelRatio: 2,
      interactive: false, attributionControl: false, renderWorldCopies: false, fadeDuration: 0,
      canvasContextAttributes: { preserveDrawingBuffer: true },
    });
    const m = map;
    const ok = await new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(() => resolve(false), timeout);
      m.on("error", () => { if (!m.isStyleLoaded()) { window.clearTimeout(timer); resolve(false); } });
      m.on("load", () => {
        if (lines.length) {
          m.addSource("card-route", { type: "geojson", data: { type: "Feature", properties: {}, geometry: {
            type: "MultiLineString", coordinates: lines.map((l) => l.map(([a, b]) => [b, a])) } } });
          m.addLayer({ id: "card-route", type: "line", source: "card-route", layout: { "line-cap": "round", "line-join": "round" },
            paint: { "line-color": "#b8372b", "line-width": 4, "line-opacity": 0.5 } });
        }
        m.once("idle", () => { window.clearTimeout(timer); resolve(true); });
      });
    });
    if (!ok) return null;
    const out = document.createElement("canvas");
    out.width = w;
    out.height = h;
    out.getContext("2d")?.drawImage(m.getCanvas(), 0, 0, w, h);
    return out;
  } catch {
    return null;
  } finally {
    map?.remove();
    host.remove();
  }
}
