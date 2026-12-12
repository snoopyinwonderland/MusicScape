// "A phrase I found in the city": a card for social media with the stop's view, its phrase on the
// staff and the song, plus a link that starts the walk at that stop facing the sound.
import type { Lighting } from "./daylight.ts";
import type { Bar, Place } from "./expedition.ts";
import type { Lang } from "./i18n.ts";
import { drawScene, type Rect } from "./inkScene.ts";

export type CardFormat = "square" | "story" | "wide";
export const CARD_FORMATS: CardFormat[] = ["square", "story", "wide"];

/**
 * Pixel sizes the platforms expect: square for feeds (Instagram, KakaoTalk), 9:16 for stories
 * (Instagram, Facebook), 1.91:1 for link-style posts (X, Facebook, Threads, blogs).
 */
export const CARD_SIZES: Record<CardFormat, { w: number; h: number }> = {
  square: { w: 1080, h: 1080 },
  story: { w: 1080, h: 1920 },
  wide: { w: 1200, h: 630 },
};

export interface CardLayout {
  w: number;
  h: number;
  /** "MusicScape · 도시 걷기 · 서울", top left. */
  brand: Rect;
  /** "내가 발견한 도시의 한 소절", up to two lines. */
  headline: Rect;
  scene: Rect;
  staff: Rect;
  /** Song title, then composer · likeness · place. */
  info: Rect;
  /** Street map of the stop, north up, with the way it looks and its coordinates. */
  map: Rect;
  /** How to start from the link, and the site. */
  foot: Rect;
  /** Base text size (px): the rest is scaled from it. */
  text: number;
}

/**
 * Where everything goes on each card. The story keeps its top and bottom ~250 px clear, where
 * Instagram and Facebook lay their own name bar and reply box over a story.
 */
export function cardLayout(format: CardFormat): CardLayout {
  const { w, h } = CARD_SIZES[format];
  if (format === "story") {
    const pad = 72, inner = w - 2 * pad, mapW = 400, infoW = inner - mapW - 24;
    return {
      w, h, text: 40,
      brand: { x: pad, y: 250, w: inner, h: 44 },
      headline: { x: pad, y: 316, w: inner, h: 150 },
      scene: { x: pad, y: 490, w: inner, h: 560 },
      staff: { x: pad, y: 1068, w: inner, h: 196 },
      info: { x: pad, y: 1284, w: infoW, h: 296 },
      map: { x: pad + infoW + 24, y: 1284, w: mapW, h: 296 },
      foot: { x: pad, y: 1596, w: inner, h: 74 },
    };
  }
  if (format === "wide") {
    const pad = 40, left = 640, col = pad + left + 32, inner = w - col - pad;
    return {
      w, h, text: 24,
      scene: { x: pad, y: pad, w: left, h: 380 },
      map: { x: pad, y: pad + 380 + 16, w: left, h: h - 2 * pad - 380 - 16 },
      brand: { x: col, y: pad, w: inner, h: 28 },
      headline: { x: col, y: 80, w: inner, h: 96 },
      staff: { x: col, y: 190, w: inner, h: 150 },
      info: { x: col, y: 358, w: inner, h: 120 },
      foot: { x: col, y: h - pad - 60, w: inner, h: 60 },
    };
  }
  const pad = 54, inner = w - 2 * pad, mapW = 360, infoW = inner - mapW - 24;
  return {
    w, h, text: 30,
    brand: { x: pad, y: 50, w: inner, h: 36 },
    headline: { x: pad, y: 98, w: inner, h: 70 },
    scene: { x: pad, y: 182, w: inner, h: 410 },
    staff: { x: pad, y: 606, w: inner, h: 150 },
    info: { x: pad, y: 772, w: infoW, h: 186 },
    map: { x: pad + infoW + 24, y: 772, w: mapW, h: 186 },
    foot: { x: pad, y: 972, w: inner, h: 58 },
  };
}

/** Link that opens the walk at the stop: only the walk and the stop, nothing about the sharer. */
export function spotLink(origin: string, base: string, walkId: string, spotId: string): string {
  const url = new URL(`${base}/walk/`, origin);
  url.searchParams.set("route", walkId);
  url.searchParams.set("spot", spotId);
  return url.toString();
}

/** The `?spot=` a shared link opened the walk at, if it is a plain stop id. */
export function sharedSpotId(search: string): string | null {
  const id = new URLSearchParams(search).get("spot");
  return id && /^[a-z0-9-]{1,160}$/.test(id) ? id : null;
}

/**
 * Instagram takes no text or link from a web page, only a picture: the card goes to it through
 * the phone's share sheet (or is saved on a computer), with the link copied for a link sticker.
 * The rest have a "post this" page that takes the text and the link.
 */
export type Site = "instagram" | PostSite;
export type PostSite = "x" | "threads" | "facebook" | "weibo";

/** The site's own "post this" page with the text and link filled in (they cannot take a picture). */
export function postUrl(site: PostSite, text: string, link: string): string {
  const q = (params: Record<string, string>) => new URLSearchParams(params).toString();
  switch (site) {
    case "x": return `https://x.com/intent/post?${q({ text, url: link })}`;
    case "threads": return `https://www.threads.net/intent/post?${q({ text: `${text} ${link}` })}`;
    case "facebook": return `https://www.facebook.com/sharer/sharer.php?${q({ u: link })}`;
    case "weibo": return `https://service.weibo.com/share/share.php?${q({ url: link, title: text })}`;
  }
}

/** Sites offered in each language, most used first. */
export function sitesFor(lang: Lang): Site[] {
  return lang === "zh-Hans" ? ["weibo", "instagram", "x", "threads", "facebook"] : ["instagram", "x", "threads", "facebook"];
}

export const SITE_NAMES: Record<Site, string> = { instagram: "Instagram", x: "X", threads: "Threads", facebook: "Facebook", weibo: "微博" };

/** "37.57594°N 126.97693°E": five places, about a metre, the way maps and phones read them. */
export function formatCoords(lat: number, lon: number): string {
  const part = (v: number, pos: string, neg: string) => `${Math.abs(v).toFixed(5)}°${v < 0 ? neg : pos}`;
  return `${part(lat, "N", "S")} ${part(lon, "E", "W")}`;
}

/** The stop on OpenStreetMap, pinned. */
export function osmLink(lat: number, lon: number): string {
  const la = lat.toFixed(5), lo = lon.toFixed(5);
  return `https://www.openstreetmap.org/?mlat=${la}&mlon=${lo}#map=18/${la}/${lo}`;
}

/**
 * Lines of `text` no wider than `width` (by `measure`), at most `max`, the last cut with "…".
 * Breaks at spaces where there are any, else between characters (Chinese).
 */
export function wrapText(text: string, width: number, measure: (s: string) => number, max = 2): string[] {
  const lines: string[] = [];
  let rest = text.trim();
  while (rest && lines.length < max) {
    if (measure(rest) <= width) { lines.push(rest); rest = ""; break; }
    let cut = 1;
    while (cut < rest.length && measure(rest.slice(0, cut + 1)) <= width) cut++;
    const space = rest.lastIndexOf(" ", cut);
    if (space > 0 && rest[cut] !== " ") cut = space;
    lines.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest && lines.length) {
    let last = lines[lines.length - 1];
    while (last && measure(`${last}…`) > width) last = last.slice(0, -1);
    lines[lines.length - 1] = `${last.trimEnd()}…`;
  }
  return lines;
}

// --- Drawing (browser only) ---

export interface CardText {
  brand: string;
  headline: string;
  song: string;
  /** Composer · likeness · place. */
  detail: string;
  foot: string;
  site: string;
  /** `formatCoords` of the stop. */
  coords: string;
}

export interface CardArt {
  bar: Bar;
  place: Place;
  light?: Lighting;
  staff: HTMLImageElement | null;
  /** The street map centred on the stop, `cardLayout(format).map` sized; null draws plain paper. */
  map: CanvasImageSource & { width: number; height: number } | null;
  /** Which way the stop looks, and how wide (deg). */
  heading: number;
  fov: number;
  lang: Lang;
}

const PAPER = "#f6f1e7";
const INK = "#1f2430";
const MUTED = "#6b6459";
const ACCENT = "#6d28d9";
const FONT = 'system-ui, -apple-system, "Segoe UI", "Noto Sans KR", "PingFang SC", "Microsoft YaHei", sans-serif';

function rounded(ctx: CanvasRenderingContext2D, r: Rect, radius: number) {
  ctx.beginPath();
  ctx.roundRect(r.x, r.y, r.w, r.h, radius);
}

function font(ctx: CanvasRenderingContext2D, size: number, weight = 400) {
  ctx.font = `${weight} ${Math.round(size)}px ${FONT}`;
}

/** Text lines from the top of `r`, `size` px, `gap` line height. Returns the y under the last. */
function lines(ctx: CanvasRenderingContext2D, text: string, r: Rect, size: number, weight: number, color: string, max: number, gap = 1.25): number {
  font(ctx, size, weight);
  ctx.fillStyle = color;
  ctx.textBaseline = "top";
  const rows = wrapText(text, r.w, (s) => ctx.measureText(s).width, max);
  rows.forEach((row, i) => ctx.fillText(row, r.x, r.y + i * size * gap));
  return r.y + rows.length * size * gap;
}

/**
 * Where the phrase was found: the street map north up, the stop pinned at its middle with the
 * way it looks fanned out, the map's credit, and the coordinates along the bottom.
 */
function drawMap(ctx: CanvasRenderingContext2D, r: Rect, s: number, coords: string, art: CardArt) {
  const radius = s * 0.6;
  ctx.save();
  rounded(ctx, r, radius);
  ctx.clip();
  ctx.fillStyle = "#e8e2d4";
  ctx.fillRect(r.x, r.y, r.w, r.h);
  if (art.map && art.map.width) {
    // Cover the box, keeping the stop (the image's middle) in the middle.
    const k = Math.max(r.w / art.map.width, r.h / art.map.height);
    const iw = art.map.width * k, ih = art.map.height * k;
    ctx.drawImage(art.map, r.x + (r.w - iw) / 2, r.y + (r.h - ih) / 2, iw, ih);
  } else {
    // No tiles: a faint grid, so the pin still reads as a place.
    ctx.strokeStyle = "rgba(31,36,48,0.08)";
    ctx.lineWidth = 2;
    for (let x = r.x + s; x < r.x + r.w; x += s * 1.6) { ctx.beginPath(); ctx.moveTo(x, r.y); ctx.lineTo(x, r.y + r.h); ctx.stroke(); }
    for (let y = r.y + s; y < r.y + r.h; y += s * 1.6) { ctx.beginPath(); ctx.moveTo(r.x, y); ctx.lineTo(r.x + r.w, y); ctx.stroke(); }
  }
  const strip = s * 1.15;
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  // The view, as a fan from the stop: heading from north, clockwise; canvas angles start east.
  const reach = Math.min(r.w, r.h - strip) * 0.55;
  const mid = ((art.heading - 90) * Math.PI) / 180, half = ((art.fov / 2) * Math.PI) / 180;
  const fan = ctx.createRadialGradient(cx, cy, 0, cx, cy, reach);
  fan.addColorStop(0, "rgba(109,40,217,0.42)");
  fan.addColorStop(1, "rgba(109,40,217,0)");
  ctx.fillStyle = fan;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, reach, mid - half, mid + half);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, s * 0.34, 0, Math.PI * 2);
  ctx.fillStyle = ACCENT;
  ctx.fill();
  ctx.lineWidth = s * 0.12;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();

  // The map's credit, small, top right.
  font(ctx, s * 0.42, 400);
  const credit = "© OpenStreetMap · OpenFreeMap";
  const cw = ctx.measureText(credit).width + s * 0.4;
  ctx.fillStyle = "rgba(255,255,255,0.8)";
  ctx.fillRect(r.x + r.w - cw, r.y, cw, s * 0.62);
  ctx.fillStyle = MUTED;
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  ctx.fillText(credit, r.x + r.w - s * 0.2, r.y + s * 0.31, cw);

  // The coordinates, along the bottom.
  ctx.fillStyle = "rgba(246,241,231,0.93)";
  ctx.fillRect(r.x, r.y + r.h - strip, r.w, strip);
  font(ctx, s * 0.62, 650);
  ctx.fillStyle = INK;
  ctx.textAlign = "center";
  ctx.fillText(coords, cx, r.y + r.h - strip / 2, r.w - s * 0.6);
  ctx.restore();
  rounded(ctx, r, radius);
  ctx.strokeStyle = "rgba(31,36,48,0.18)";
  ctx.lineWidth = 2;
  ctx.stroke();
}

/** The whole card on `ctx` (sized `cardLayout(format)`). */
export function drawCard(ctx: CanvasRenderingContext2D, format: CardFormat, text: CardText, art: CardArt) {
  const L = cardLayout(format);
  const s = L.text;
  ctx.save();
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, L.w, L.h);
  // A soft paper grain at the edges.
  const edge = ctx.createRadialGradient(L.w / 2, L.h / 2, Math.min(L.w, L.h) * 0.3, L.w / 2, L.h / 2, Math.max(L.w, L.h) * 0.75);
  edge.addColorStop(0, "rgba(120,100,70,0)");
  edge.addColorStop(1, "rgba(120,100,70,0.12)");
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, L.w, L.h);

  // Brand: the name in ink, where in muted text.
  font(ctx, s * 0.8, 700);
  ctx.fillStyle = ACCENT;
  ctx.textBaseline = "top";
  ctx.fillText("MusicScape", L.brand.x, L.brand.y);
  const name = ctx.measureText("MusicScape ").width;
  lines(ctx, `· ${text.brand}`, { ...L.brand, x: L.brand.x + name, w: L.brand.w - name }, s * 0.8, 400, MUTED, 1);

  lines(ctx, text.headline, L.headline, format === "wide" ? s * 1.4 : s * 1.75, 800, INK, 2, 1.18);

  // The view, rounded, with the phrase punched over its roofline.
  ctx.save();
  rounded(ctx, L.scene, s * 0.8);
  ctx.clip();
  drawScene(ctx, L.scene, { bar: art.bar, place: art.place, finders: [], finderArt: null, playhead: null, caption: "", tape: "ridge", buildings: true, lang: art.lang, light: art.light });
  ctx.restore();
  rounded(ctx, L.scene, s * 0.8);
  ctx.strokeStyle = "rgba(31,36,48,0.18)";
  ctx.lineWidth = 2;
  ctx.stroke();

  // The phrase engraved, on white like a printed score.
  rounded(ctx, L.staff, s * 0.6);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "rgba(31,36,48,0.12)";
  ctx.stroke();
  if (art.staff && art.staff.naturalWidth) {
    const pad = s * 0.5;
    const box = { w: L.staff.w - 2 * pad, h: L.staff.h - 2 * pad };
    const k = Math.min(box.w / art.staff.naturalWidth, box.h / art.staff.naturalHeight);
    const iw = art.staff.naturalWidth * k, ih = art.staff.naturalHeight * k;
    ctx.drawImage(art.staff, L.staff.x + (L.staff.w - iw) / 2, L.staff.y + (L.staff.h - ih) / 2, iw, ih);
  }

  // The title on one line if shrinking it a little will do, else on two; the detail gets what is left.
  const title = `♪ ${text.song}`;
  let size = s * 1.3;
  font(ctx, size, 700);
  while (size > s && ctx.measureText(title).width > L.info.w) { size -= 1; font(ctx, size, 700); }
  const under = lines(ctx, title, L.info, size, 700, INK, 2, 1.15);
  const detailSize = s * 0.85;
  const room = Math.floor((L.info.y + L.info.h - under - s * 0.25) / (detailSize * 1.25));
  if (room > 0) lines(ctx, text.detail, { ...L.info, y: under + s * 0.25 }, detailSize, 400, MUTED, Math.min(3, room));

  drawMap(ctx, L.map, s, text.coords, art);

  // Foot: a rule, how to use the link, the site.
  ctx.fillStyle = "rgba(31,36,48,0.15)";
  ctx.fillRect(L.foot.x, L.foot.y, L.foot.w, 2);
  const afterHow = lines(ctx, `▶ ${text.foot}`, { ...L.foot, y: L.foot.y + s * 0.5 }, s * 0.75, 600, ACCENT, 1);
  lines(ctx, text.site, { ...L.foot, y: afterHow + s * 0.05 }, s * 0.65, 400, MUTED, 1);
  ctx.restore();
}
