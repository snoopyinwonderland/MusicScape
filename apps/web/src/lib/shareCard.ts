// "A phrase I found in the city": a card for social media with the stop's view, its phrase on the
// staff and the song, plus a link that starts the walk at that stop facing the sound.
import type { Lighting } from "./daylight.ts";
import type { Bar, Place } from "./expedition.ts";
import type { Lang } from "./i18n.ts";
import { drawScene, type Rect } from "./inkScene.ts";

export type CardFormat = "square" | "story" | "wide";
export const CARD_FORMATS: CardFormat[] = ["square", "story", "wide"];

/**
 * Pixel sizes the platforms expect: square for feeds (Instagram, KakaoTalk, LINE), 9:16 for
 * stories (Instagram, Facebook), 1.91:1 for link-style posts (X, Facebook, Threads, blogs).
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
    const pad = 72, inner = w - 2 * pad;
    return {
      w, h, text: 40,
      brand: { x: pad, y: 250, w: inner, h: 44 },
      headline: { x: pad, y: 316, w: inner, h: 150 },
      scene: { x: pad, y: 490, w: inner, h: 640 },
      staff: { x: pad, y: 1150, w: inner, h: 210 },
      info: { x: pad, y: 1384, w: inner, h: 196 },
      foot: { x: pad, y: 1596, w: inner, h: 74 },
    };
  }
  if (format === "wide") {
    const pad = 40, left = 640, col = pad + left + 32, inner = w - col - pad;
    return {
      w, h, text: 24,
      scene: { x: pad, y: pad, w: left, h: h - 2 * pad },
      brand: { x: col, y: pad, w: inner, h: 28 },
      headline: { x: col, y: 80, w: inner, h: 96 },
      staff: { x: col, y: 190, w: inner, h: 150 },
      info: { x: col, y: 358, w: inner, h: 120 },
      foot: { x: col, y: h - pad - 60, w: inner, h: 60 },
    };
  }
  const pad = 54, inner = w - 2 * pad;
  return {
    w, h, text: 30,
    brand: { x: pad, y: 50, w: inner, h: 36 },
    headline: { x: pad, y: 98, w: inner, h: 70 },
    scene: { x: pad, y: 182, w: inner, h: 470 },
    staff: { x: pad, y: 668, w: inner, h: 160 },
    info: { x: pad, y: 846, w: inner, h: 112 },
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

export type Site = "x" | "threads" | "facebook" | "line" | "weibo";

/** The site's own "post this" page with the text and link filled in (they cannot take a picture). */
export function postUrl(site: Site, text: string, link: string): string {
  const q = (params: Record<string, string>) => new URLSearchParams(params).toString();
  switch (site) {
    case "x": return `https://x.com/intent/post?${q({ text, url: link })}`;
    case "threads": return `https://www.threads.net/intent/post?${q({ text: `${text} ${link}` })}`;
    case "facebook": return `https://www.facebook.com/sharer/sharer.php?${q({ u: link })}`;
    case "line": return `https://social-plugins.line.me/lineit/share?${q({ url: link, text })}`;
    case "weibo": return `https://service.weibo.com/share/share.php?${q({ url: link, title: text })}`;
  }
}

/** Sites offered in each language, most used first. */
export function sitesFor(lang: Lang): Site[] {
  return lang === "zh-Hans" ? ["weibo", "x", "threads", "facebook"] : ["x", "threads", "facebook", "line"];
}

export const SITE_NAMES: Record<Site, string> = { x: "X", threads: "Threads", facebook: "Facebook", line: "LINE", weibo: "微博" };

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
}

export interface CardArt {
  bar: Bar;
  place: Place;
  light?: Lighting;
  staff: HTMLImageElement | null;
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
  if (room > 0) lines(ctx, text.detail, { ...L.info, y: under + s * 0.25 }, detailSize, 400, MUTED, Math.min(2, room));

  // Foot: a rule, how to use the link, the site.
  ctx.fillStyle = "rgba(31,36,48,0.15)";
  ctx.fillRect(L.foot.x, L.foot.y, L.foot.w, 2);
  const afterHow = lines(ctx, `▶ ${text.foot}`, { ...L.foot, y: L.foot.y + s * 0.5 }, s * 0.75, 600, ACCENT, 1);
  lines(ctx, text.site, { ...L.foot, y: afterHow + s * 0.05 }, s * 0.65, 400, MUTED, 1);
  ctx.restore();
}
