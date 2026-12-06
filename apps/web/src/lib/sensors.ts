// Browser sensor helpers. Geolocation and DeviceOrientation need a secure context
// (HTTPS or localhost). On iOS, orientation also needs a user-gesture permission prompt.

export interface Position {
  lat: number;
  lon: number;
  altitude_m: number | null;
  accuracy_m: number | null;
}

export interface Orientation {
  heading_accuracy_deg: number | null;
  heading_deg: number | null;
  pitch_deg: number | null;
  roll_deg: number | null;
}

/**
 * What a live reading may say about an album photo: where the phone points now (the documented
 * stand-in for the shot's heading), but not its tilt. The phone's tilt while browsing (flat on a
 * table, held sideways) has nothing to do with how the photo was framed, and a roll near ±90°
 * would make the server turn the photo a quarter.
 */
export function albumOrientation(o: Orientation): Orientation {
  return { heading_deg: o.heading_deg, heading_accuracy_deg: o.heading_accuracy_deg, pitch_deg: null, roll_deg: null };
}

/**
 * Roll to send with a frame the user turned by `quarterTurns` clockwise. The server levels the
 * frame by turning it counter-clockwise by roll, so a clockwise turn is a negative roll.
 */
export function rollWithTurn(roll: number | null | undefined, quarterTurns: number): number | null {
  const turn = ((quarterTurns % 4) + 4) % 4;
  if (!turn) return roll ?? null;
  const total = (roll ?? 0) - 90 * turn;
  return ((total + 540) % 360) - 180;
}

/** Korean text for a geolocation failure (the browser's own message is English and vague). */
export function positionMessage(err: { code: number; message?: string }): string {
  if (err.code === 1) return "위치 권한이 거부되었습니다. 브라우저(또는 휴대폰) 설정에서 이 사이트의 위치 접근을 허용해 주세요.";
  if (err.code === 2) return "현재 위치를 찾지 못했습니다. GPS가 켜져 있는지 확인해 주세요.";
  if (err.code === 3) return "위치를 찾는 데 시간이 너무 오래 걸렸습니다. 하늘이 트인 곳에서 다시 시도해 주세요.";
  return err.message || "위치를 가져오지 못했습니다.";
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
      (err) => reject(new Error(positionMessage(err))),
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

const NO_ORIENTATION: Orientation = { heading_accuracy_deg: null, heading_deg: null, pitch_deg: null, roll_deg: null };

function orientationFromEvent(e: DeviceOrientationEvent & { webkitCompassHeading?: number; webkitCompassAccuracy?: number }): Orientation {
  let heading: number | null = null;
  if (typeof e.webkitCompassHeading === "number" && e.webkitCompassHeading >= 0 && e.webkitCompassHeading < 360) {
    heading = e.webkitCompassHeading; // iOS: already clockwise from north
  } else if (e.absolute && e.alpha !== null) {
    heading = (360 - e.alpha) % 360; // Android absolute: alpha is counter-clockwise
  }
  return {
    heading_deg: heading,
    heading_accuracy_deg: typeof e.webkitCompassAccuracy === "number" && e.webkitCompassAccuracy >= 0
      && Number.isFinite(e.webkitCompassAccuracy) && heading !== null ? e.webkitCompassAccuracy : null,
    pitch_deg: e.beta !== null ? e.beta - 90 : null,
    roll_deg: frameRoll(e.beta, e.gamma, window.screen.orientation?.angle ?? window.orientation ?? 0),
  };
}

/**
 * Follow the device orientation until the returned function is called. Samples without a
 * heading are passed on only until one with a heading has been seen (Android fires both the
 * relative and the absolute event; the relative one has no compass).
 */
export function watchOrientation(onSample: (o: Orientation) => void): () => void {
  if (typeof window === "undefined" || !("DeviceOrientationEvent" in window)) return () => {};
  let sawHeading = false;
  const onEvent = (e: Event) => {
    const sample = orientationFromEvent(e as DeviceOrientationEvent);
    if (sample.heading_deg !== null) sawHeading = true;
    else if (sawHeading) return;
    onSample(sample);
  };
  window.addEventListener("deviceorientationabsolute", onEvent);
  window.addEventListener("deviceorientation", onEvent);
  return () => {
    window.removeEventListener("deviceorientationabsolute", onEvent);
    window.removeEventListener("deviceorientation", onEvent);
  };
}

export interface Fix extends Position {
  /** `Date.now()` when the browser reported it. */
  at: number;
}

/** Keep a GPS fix warm (e.g. while the camera is open) until the returned function is called. */
export function watchPosition(onFix: (fix: Fix) => void, onError: (message: string) => void): () => void {
  if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
    onError("이 브라우저는 위치를 제공하지 않습니다.");
    return () => {};
  }
  const id = navigator.geolocation.watchPosition(
    (p) =>
      onFix({
        lat: p.coords.latitude,
        lon: p.coords.longitude,
        altitude_m: p.coords.altitude,
        accuracy_m: p.coords.accuracy,
        at: Date.now(),
      }),
    (err) => onError(positionMessage(err)),
    { enableHighAccuracy: true, maximumAge: 0 },
  );
  return () => navigator.geolocation.clearWatch(id);
}

/** Read one sample, preferring absolute heading when available. */
export function readOrientation(timeoutMs = 1500): Promise<Orientation> {
  return new Promise((resolve) => {
    let latest = NO_ORIENTATION;
    const stop = watchOrientation((sample) => {
      latest = sample;
      if (sample.heading_deg === null) return;
      clearTimeout(timer);
      stop();
      resolve(sample);
    });
    const timer = setTimeout(() => {
      stop();
      resolve(latest);
    }, timeoutMs);
  });
}
