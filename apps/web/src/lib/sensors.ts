// Browser sensor helpers. Geolocation and DeviceOrientation need a secure context
// (HTTPS or localhost). On iOS, orientation also needs a user-gesture permission prompt.

export interface Position {
  lat: number;
  lon: number;
  altitude_m: number | null;
  accuracy_m: number | null;
}

export interface Orientation {
  heading_deg: number | null;
  pitch_deg: number | null;
  roll_deg: number | null;
}

export function getPosition(timeoutMs = 10_000): Promise<Position> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new Error("Geolocation is not supported"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) =>
        resolve({
          lat: p.coords.latitude,
          lon: p.coords.longitude,
          altitude_m: p.coords.altitude,
          accuracy_m: p.coords.accuracy,
        }),
      (err) => reject(new Error(err.message)),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    );
  });
}

type IOSOrientationEvent = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<"granted" | "denied">;
};

/** Must be called from a click/tap handler on iOS. */
export async function requestOrientationPermission(): Promise<boolean> {
  const ctor = globalThis.DeviceOrientationEvent as IOSOrientationEvent | undefined;
  if (!ctor) return false;
  if (typeof ctor.requestPermission === "function") {
    return (await ctor.requestPermission()) === "granted";
  }
  return true;
}

/**
 * Read one orientation sample.
 * TODO(codex): average several samples; convert device beta/gamma to *camera* pitch/roll
 * (the back camera looks along -Z, so pitch ≈ beta - 90 in portrait); handle screen rotation.
 */
export function readOrientation(timeoutMs = 1500): Promise<Orientation> {
  return new Promise((resolve) => {
    const empty: Orientation = { heading_deg: null, pitch_deg: null, roll_deg: null };
    if (typeof window === "undefined" || !("DeviceOrientationEvent" in window)) {
      resolve(empty);
      return;
    }
    const timer = setTimeout(() => {
      window.removeEventListener("deviceorientationabsolute", onEvent as EventListener);
      window.removeEventListener("deviceorientation", onEvent as EventListener);
      resolve(empty);
    }, timeoutMs);

    function onEvent(e: DeviceOrientationEvent & { webkitCompassHeading?: number }) {
      let heading: number | null = null;
      if (typeof e.webkitCompassHeading === "number") {
        heading = e.webkitCompassHeading; // iOS: already clockwise from north
      } else if (e.absolute && e.alpha !== null) {
        heading = (360 - e.alpha) % 360; // Android absolute: alpha is counter-clockwise
      }
      if (heading === null) return;
      clearTimeout(timer);
      window.removeEventListener("deviceorientationabsolute", onEvent as EventListener);
      window.removeEventListener("deviceorientation", onEvent as EventListener);
      resolve({
        heading_deg: heading,
        pitch_deg: e.beta !== null ? e.beta - 90 : null,
        roll_deg: e.gamma,
      });
    }

    window.addEventListener("deviceorientationabsolute", onEvent as EventListener);
    window.addEventListener("deviceorientation", onEvent as EventListener);
  });
}
