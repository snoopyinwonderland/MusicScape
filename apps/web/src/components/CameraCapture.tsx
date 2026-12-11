"use client";

import { useEffect, useRef, useState } from "react";

import { useLang } from "@/components/Lang";
import { tNow, type T } from "@/lib/i18n";
import { getPosition, watchOrientation, watchPosition, type Fix, type Orientation } from "@/lib/sensors";
import type { CaptureMeta } from "@/lib/types";

/** A fix older than this is refreshed at the shutter instead of being used. */
const FIX_MAX_AGE_MS = 30_000;
/** Within this tilt the level line turns green. */
const LEVEL_DEG = 1.5;

export interface Shot {
  file: File;
  shutter: Orientation & { captured_at: string };
  /** Sensors at the shutter; null when no position could be had (the page asks again). */
  meta: CaptureMeta | null;
  locationError: string | null;
}

interface Props {
  onShot: (shot: Shot) => void;
  onClose: () => void;
}

/**
 * Full-screen rear-camera viewfinder. GPS and the compass run while it is open, so the
 * position, heading and tilt sent with the photo are the ones at the moment of the shutter.
 * The frame is sent without EXIF; the server assumes a main-camera field of view.
 */
export function CameraCapture({ onShot, onClose }: Props) {
  const { t } = useLang();
  const video = useRef<HTMLVideoElement>(null);
  const fix = useRef<Fix | null>(null);
  const orientation = useRef<Orientation>({ heading_accuracy_deg: null, heading_deg: null, pitch_deg: null, roll_deg: null });
  const [ready, setReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [gps, setGps] = useState<{ accuracy: number | null; error: string | null }>({ accuracy: null, error: null });
  const [live, setLive] = useState<Orientation>(orientation.current);
  const [taking, setTaking] = useState(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error(tNow("camera.unsupported"));
        const opened = await navigator.mediaDevices.getUserMedia({
          audio: false,
          // 4:3 keeps the whole sensor width, which is what the default field of view assumes.
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } },
        });
        if (cancelled) {
          opened.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = opened;
        const el = video.current;
        if (el) {
          el.srcObject = opened;
          await el.play().catch(() => undefined);
        }
      } catch (e) {
        if (!cancelled) setCameraError(cameraMessage(e, tNow));
      }
    })();
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    const stopGps = watchPosition(
      (next) => {
        fix.current = next;
        setGps({ accuracy: next.accuracy_m, error: null });
      },
      (message) => setGps((g) => ({ ...g, error: message })),
    );
    let frame = 0;
    const stopOrientation = watchOrientation((sample) => {
      orientation.current = sample;
      // Repaint the level at most once per frame.
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        setLive(orientation.current);
      });
    });
    return () => {
      stopGps();
      stopOrientation();
      cancelAnimationFrame(frame);
    };
  }, []);

  async function shoot() {
    const el = video.current;
    if (!el || !el.videoWidth || taking) return;
    setTaking(true);
    // Freeze everything that describes this instant before any await.
    const at = Date.now();
    const shutter = { ...orientation.current, captured_at: new Date(at).toISOString() };
    let position = fix.current && at - fix.current.at < FIX_MAX_AGE_MS ? fix.current : null;
    const canvas = document.createElement("canvas");
    canvas.width = el.videoWidth;
    canvas.height = el.videoHeight;
    canvas.getContext("2d")?.drawImage(el, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
    if (!blob) {
      setTaking(false);
      setCameraError(t("camera.encodeFailed"));
      return;
    }
    const file = new File([blob], `musicscape-${at}.jpg`, { type: "image/jpeg" });

    let locationError: string | null = null;
    if (!position) {
      try {
        position = { ...(await getPosition()), at: Date.now() };
      } catch (e) {
        locationError = e instanceof Error ? e.message : String(e);
      }
    }
    const meta: CaptureMeta | null = position
      ? {
          lat: position.lat,
          lon: position.lon,
          altitude_m: position.altitude_m,
          accuracy_m: position.accuracy_m,
          ...shutter,
        }
      : null;
    onShot({ file, meta, shutter, locationError });
  }

  const roll = live.roll_deg;
  const level = roll !== null && Math.abs(roll) <= LEVEL_DEG;

  return (
    <div className="camera" role="dialog" aria-label={t("camera.aria")}>
      <video ref={video} className="camera-view" playsInline muted autoPlay
        onLoadedMetadata={() => setReady(true)} />
      {ready && roll !== null && (
        <div className={`camera-level${level ? " level" : ""}`} aria-hidden="true">
          <span style={{ transform: `rotate(${roll}deg)` }} />
        </div>
      )}
      <div className="camera-status" aria-live="polite">
        <span className={gps.accuracy !== null ? "ok" : ""}>
          {gps.accuracy !== null ? `GPS ±${Math.round(gps.accuracy)}m` : t(gps.error ? "camera.gpsNone" : "camera.gpsSearching")}
        </span>
        <span className={live.heading_deg !== null ? "ok" : ""}>
          {live.heading_deg !== null ? t("camera.heading", { deg: Math.round(live.heading_deg) }) : t("common.noHeading")}
        </span>
        <span className={level ? "ok" : ""}>
          {roll !== null ? t("camera.tilt", { deg: `${roll > 0 ? "+" : ""}${roll.toFixed(1)}` }) : t("camera.noTilt")}
        </span>
      </div>
      {cameraError && <p className="camera-error">{cameraError}</p>}
      <p className="camera-hint">{t("camera.hint")}</p>
      <div className="camera-controls">
        <button type="button" className="button" onClick={onClose}>{t("common.close")}</button>
        <button type="button" className="shutter" aria-label={t("camera.shutter")} disabled={!ready || taking} onClick={shoot} />
        <span className="camera-spacer" />
      </div>
    </div>
  );
}

function cameraMessage(e: unknown, t: T): string {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError") return t("camera.denied");
  if (name === "NotFoundError" || name === "OverconstrainedError") return t("camera.none");
  if (typeof window !== "undefined" && !window.isSecureContext) return t("camera.https");
  return e instanceof Error ? e.message : String(e);
}
