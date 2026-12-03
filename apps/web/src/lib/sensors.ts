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

/** Clockwise horizon slope in the displayed camera frame, from the vertical in device axes. */
export function frameRoll(beta: number | null, gamma: number | null, screenAngle: number) {
  if (beta === null || gamma === null) return null;
  const radians = Math.PI / 180;
  const upX = -Math.cos(beta * radians) * Math.sin(gamma * radians);
  const upY = Math.sin(beta * radians);
  if (Math.hypot(upX, upY) < 1e-6) return null;
  const angle = Math.atan2(upX, upY) / radians - screenAngle;
  return ((angle + 540) % 360) - 180;
}

/** Read one sample, preferring absolute heading when available. */
export function readOrientation(timeoutMs = 1500): Promise<Orientation> {
  return new Promise((resolve) => {
    const empty: Orientation = { heading_deg: null, pitch_deg: null, roll_deg: null };
    if (typeof window === "undefined" || !("DeviceOrientationEvent" in window)) {
      resolve(empty);
      return;
    }
    let latest = empty;
    const timer = setTimeout(() => {
      window.removeEventListener("deviceorientationabsolute", onEvent as EventListener);
      window.removeEventListener("deviceorientation", onEvent as EventListener);
      resolve(latest);
    }, timeoutMs);

    function onEvent(e: DeviceOrientationEvent & { webkitCompassHeading?: number }) {
      let heading: number | null = null;
      if (typeof e.webkitCompassHeading === "number") {
        heading = e.webkitCompassHeading; // iOS: already clockwise from north
      } else if (e.absolute && e.alpha !== null) {
        heading = (360 - e.alpha) % 360; // Android absolute: alpha is counter-clockwise
      }
      latest = {
        heading_deg: heading,
        pitch_deg: e.beta !== null ? e.beta - 90 : null,
        roll_deg: frameRoll(e.beta, e.gamma, window.screen.orientation?.angle ?? window.orientation ?? 0),
      };
      if (heading === null) return;
      clearTimeout(timer);
      window.removeEventListener("deviceorientationabsolute", onEvent as EventListener);
      window.removeEventListener("deviceorientation", onEvent as EventListener);
      resolve(latest);
    }

    window.addEventListener("deviceorientationabsolute", onEvent as EventListener);
    window.addEventListener("deviceorientation", onEvent as EventListener);
  });
}
