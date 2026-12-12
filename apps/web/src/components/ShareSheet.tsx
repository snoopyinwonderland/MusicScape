"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { useLang } from "@/components/Lang";
import { lighting, sunPosition } from "@/lib/daylight";
import { composerName, placeName, songTitle } from "@/lib/i18n/names";
import {
  CARD_FORMATS, CARD_SIZES, drawCard, postUrl, SITE_NAMES, sitesFor, spotLink, type CardFormat,
} from "@/lib/shareCard";
import { staffImage } from "@/lib/staffImage";
import { compassLabel } from "@/lib/viewMap";
import { skylinePlace, type Walk, type WalkSpot } from "@/lib/walk";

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
  const [preview, setPreview] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState("");
  const blob = useRef<Blob | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const [staff, setStaff] = useState<HTMLImageElement | null | undefined>(undefined);

  const stop = spot.bar.places[0];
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

  useEffect(() => {
    if (staff === undefined) return;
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
      foot: t("share.cardFoot"), site: `${window.location.host}${BASE}`,
    }, { bar: spot.bar, place, light, staff, lang });
    // A card drawn for an earlier shape may finish after this one: it is dropped.
    let live = true;
    let url: string | null = null;
    canvas.toBlob((b) => {
      if (!live) return;
      if (!b) { setFailed(true); return; }
      blob.current = b;
      url = URL.createObjectURL(b);
      setPreview(url);
      setFailed(false);
    }, "image/png");
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [format, staff, spot, place, light, lang, song, songName, likeness, stop, where, t]);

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
  const file = () => (blob.current ? new File([blob.current], fileName, { type: "image/png" }) : null);
  const flash = (text: string) => { setNotice(text); window.setTimeout(() => setNotice(""), 2600); };

  async function share() {
    const f = file();
    try {
      // With the picture where the phone can send one; the link rides in the text either way.
      if (f && navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], title: t("share.headline"), text: `${shareText} ${link}` });
      else if (navigator.share) await navigator.share({ title: t("share.headline"), text: shareText, url: link });
      else { await navigator.clipboard.writeText(`${shareText} ${link}`); flash(t("share.copied")); }
    } catch {
      // share sheet closed
    }
  }

  function save() {
    if (!preview) return;
    const a = document.createElement("a");
    a.href = preview;
    a.download = fileName;
    a.click();
    flash(t("share.saved"));
  }

  async function copy() {
    try { await navigator.clipboard.writeText(link); flash(t("share.copied")); } catch { flash(link); }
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
      <div className="share-sites">
        {sitesFor(lang).map((site) => <a key={site} className="button" href={postUrl(site, shareText, link)} target="_blank" rel="noopener noreferrer">
          {t("share.to", { site: SITE_NAMES[site] })}</a>)}
      </div>
      <p className="muted share-note">{t("share.note")}</p>
      <p className="share-notice" aria-live="polite">{notice}</p>
    </div>
  </div>;
}
