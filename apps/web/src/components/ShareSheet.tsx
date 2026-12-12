"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { useLang } from "@/components/Lang";
import type { Key } from "@/lib/i18n";
import { lighting, sunPosition } from "@/lib/daylight";
import { composerName, placeName, songTitle } from "@/lib/i18n/names";
import { mapImage } from "@/lib/mapImage";
import {
  CARD_FORMATS, CARD_SIZES, cardLayout, drawCard, formatCoords, osmLink, postUrl, SITE_NAMES, sitesFor, spotLink,
  type CardFormat,
} from "@/lib/shareCard";
import { staffImage } from "@/lib/staffImage";
import { compassLabel } from "@/lib/viewMap";
import { skylinePlace, walkLines, type Walk, type WalkSpot } from "@/lib/walk";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

interface Props {
  walk: Walk;
  spot: WalkSpot;
  onClose: () => void;
}

/** "A phrase I found in the city": pick a card shape, then share it, save it, or copy its link. */
export function ShareSheet({ walk, spot, onClose }: Props) {
  const { lang, t } = useLang();
  const [format, setFormat] = useState<CardFormat>("square");
  // The card drawn last and the shape it was drawn for. Sharing and saving wait for the card of the
  // shape now picked: while a new shape draws, the last card is neither shown nor sent.
  const [card, setCard] = useState<{ format: CardFormat; blob: Blob; url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState("");
  const ready = card?.format === format ? card : null;
  const preview = ready?.url ?? null;
  const dialog = useRef<HTMLDivElement>(null);
  const [staff, setStaff] = useState<HTMLImageElement | null | undefined>(undefined);
  // The street map for each card shape (its box differs), drawn when the shape is first picked.
  const [maps, setMaps] = useState<Partial<Record<CardFormat, HTMLCanvasElement | null>>>({});

  const stop = spot.bar.places[0];
  const coords = formatCoords(stop.lat, stop.lon);
  const song = walk.songs.find((s) => s.id === spot.song);
  const where = `${walk.city ? `${placeName(walk.city, lang)} ` : ""}${placeName(walk.name, lang)}`;
  const link = useMemo(() => spotLink(window.location.origin, BASE, walk.id, spot.id), [walk.id, spot.id]);
  const songName = song ? songTitle(song, lang) : "";
  const likeness = Math.round(stop.score * 100);
  const shareText = t("share.text", { where, song: songName, n: likeness });

  // The stop's own view, lit by the sun standing over the city as the card is made.
  const place = useMemo(() => ({
    ...skylinePlace(spot.look, walk.look_step, stop.heading, walk.fov, { lat: stop.lat, lon: stop.lon, label: stop.label }, spot.land),
    ridge: stop.ridge,
  }), [spot, walk, stop]);
  const light = useMemo(() => lighting(sunPosition(new Date(), walk.route[0][0], walk.route[0][1]), stop.heading, walk.fov), [walk, stop]);

  useEffect(() => {
    let live = true;
    staffImage(spot.bar).then((img) => { if (live) setStaff(img); }).catch(() => { if (live) setStaff(null); });
    return () => { live = false; };
  }, [spot]);

  const map = maps[format];
  useEffect(() => {
    if (map !== undefined) return;
    let live = true;
    const box = cardLayout(format).map;
    mapImage({ lat: stop.lat, lon: stop.lon, w: box.w, h: box.h, lines: walkLines(walk).map((l) => l.route) })
      .catch(() => null)
      .then((img) => { if (live) setMaps((m) => ({ ...m, [format]: img })); });
    return () => { live = false; };
  }, [format, map, stop, walk]);

  useEffect(() => {
    if (staff === undefined || map === undefined) return;
    const { w, h } = CARD_SIZES[format];
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) { setFailed(true); return; }
    const detail = [
      song ? composerName(song.composer, lang) : "",
      t("common.likeness", { n: likeness }),
      stop.label ? placeName(stop.label, lang) : "",
      `${compassLabel(stop.heading, lang)} ${Math.round(stop.heading)}°`,
    ].filter(Boolean).join(" · ");
    drawCard(ctx, format, {
      brand: t("walk.title", { where }), headline: t("share.headline"), song: songName, detail,
      foot: t("share.cardFoot"), site: `${window.location.host}${BASE}`, coords,
    }, { bar: spot.bar, place, light, staff, map, heading: stop.heading, fov: walk.fov, lang });
    // A card drawn for an earlier shape may finish after this one: it is dropped. Each card's URL
    // is let go once a newer card replaces it or the sheet closes.
    let live = true;
    canvas.toBlob((b) => {
      if (!live) return;
      if (!b) { setFailed(true); return; }
      const url = URL.createObjectURL(b);
      setCard((old) => { if (old) URL.revokeObjectURL(old.url); return { format, blob: b, url }; });
      setFailed(false);
    }, "image/png");
    return () => { live = false; };
  }, [format, staff, map, spot, place, light, lang, song, songName, likeness, stop, where, coords, walk.fov, t]);
  const lastUrl = useRef<string | null>(null);
  useEffect(() => { lastUrl.current = card?.url ?? null; }, [card]);
  useEffect(() => () => { if (lastUrl.current) URL.revokeObjectURL(lastUrl.current); }, []);

  // Focus once on opening (not on every render of the page behind), Escape closes.
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("keydown", key); before?.focus?.(); };
  }, []);

  const fileName = `musicscape-${spot.id}-${format}.png`;
  const file = () => (ready ? new File([ready.blob], fileName, { type: "image/png" }) : null);
  const noticeTimer = useRef(0);
  const flash = (text: string, ms = 2600) => {
    setNotice(text);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(""), ms);
  };

  async function share() {
    const f = file();
    // No share sheet: the text and link go to the clipboard, or, refused, are shown to copy by hand.
    if (!(f && navigator.canShare?.({ files: [f] })) && !navigator.share) {
      try { await navigator.clipboard.writeText(`${shareText} ${link}`); flash(t("share.copied")); }
      catch { flash(t("share.copyByHand", { link }), 12000); }
      return;
    }
    try {
      // With the picture where the phone can send one; the link rides in the text either way.
      if (f && navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], title: t("share.headline"), text: `${shareText} ${link}` });
      else await navigator.share({ title: t("share.headline"), text: shareText, url: link });
    } catch {
      // share sheet closed
    }
  }

  function download(): boolean {
    if (!preview) return false;
    const a = document.createElement("a");
    a.href = preview;
    a.download = fileName;
    a.click();
    return true;
  }

  function save() {
    if (download()) flash(t("share.saved"));
  }

  async function copy() {
    try { await navigator.clipboard.writeText(link); flash(t("share.copied")); } catch { flash(t("share.copyByHand", { link }), 12000); }
  }

  // Instagram takes only the picture: the link is copied for a story's link sticker. A phone hands
  // the card to the app through its share sheet; a computer saves it and opens Instagram. The copy
  // starts first (the share sheet must open within the tap) and the notice says whether it worked;
  // if not, it shows the link to copy by hand, long enough to read.
  async function toInstagram() {
    const f = file();
    if (!f) return;
    const copying = navigator.clipboard
      ? navigator.clipboard.writeText(link).then(() => true, () => false)
      : Promise.resolve(false);
    const tell = async (copiedKey: Key, failedKey: Key) => {
      if (await copying) flash(t(copiedKey));
      else flash(t(failedKey, { link }), 12000);
    };
    if (navigator.canShare?.({ files: [f] })) {
      try { await navigator.share({ files: [f] }); await tell("share.instaShared", "share.instaSharedLink"); } catch { /* closed */ }
      return;
    }
    download();
    window.open("https://www.instagram.com/", "_blank", "noopener,noreferrer");
    await tell("share.instaSaved", "share.instaSavedLink");
  }

  return <div className="share-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="share-sheet" role="dialog" aria-modal="true" aria-label={t("share.title")} tabIndex={-1} ref={dialog}>
      <header>
        <h2>{t("share.title")}</h2>
        <button className="share-close" onClick={onClose} aria-label={t("common.close")}>✕</button>
      </header>
      <div className="share-formats" role="radiogroup" aria-label={t("share.formatsAria")}>
        {CARD_FORMATS.map((f) => <button key={f} role="radio" aria-checked={format === f} className={format === f ? "on" : ""}
          onClick={() => setFormat(f)}>
          <span className={`share-shape ${f}`} aria-hidden="true" />{t(`share.format.${f}`)}</button>)}
      </div>
      <div className={`share-preview ${format}`}>
        {failed ? <p className="error">{t("share.failed")}</p>
          : preview ? <img src={preview} alt={t("share.previewAlt", { song: songName })} />
          : <p className="muted">{t("share.drawing")}</p>}
      </div>
      <div className="share-actions">
        <button className="button primary" onClick={share} disabled={!preview}>{t("share.send")}</button>
        <button className="button" onClick={save} disabled={!preview}>{t("share.save")}</button>
        <button className="button" onClick={copy}>{t("share.copy")}</button>
      </div>
      <p className="share-where">
        <span aria-hidden="true">📍</span> {stop.label ? `${placeName(stop.label, lang)} · ` : ""}{coords} · <a href={osmLink(stop.lat, stop.lon)}
          target="_blank" rel="noopener noreferrer">{t("share.onMap")}</a>
      </p>
      <div className="share-sites">
        {sitesFor(lang).map((site) => site === "instagram"
          ? <button key={site} className="button" onClick={toInstagram} disabled={!preview}>{t("share.to", { site: SITE_NAMES[site] })}</button>
          : <a key={site} className="button" href={postUrl(site, shareText, link)} target="_blank" rel="noopener noreferrer">
            {t("share.to", { site: SITE_NAMES[site] })}</a>)}
      </div>
      <p className="muted share-note">{t("share.note")}</p>
      <p className="share-notice" aria-live="polite">{notice}</p>
    </div>
  </div>;
}
