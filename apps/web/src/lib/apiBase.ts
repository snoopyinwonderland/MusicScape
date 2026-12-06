// Where the analysis API lives. In development the Next server proxies `/api` to it, so the base
// is empty. On GitHub Pages there is no server: the link opened on the phone carries
// `?api=https://….trycloudflare.com` (printed by scripts/phone.ps1); it is remembered on the
// device so a later visit without the parameter still works.

const STORAGE_KEY = "musicscape.api";

let cached: string | null = null;

/** `https://host[:port][/path]` without a trailing slash, or null if not an http(s) URL. */
export function normalizeApiBase(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/** Read `?api=` once, remember it, and drop it from the address bar. */
function readBase(): string {
  if (typeof window === "undefined") return "";
  const params = new URLSearchParams(window.location.search);
  const given = params.get("api");
  if (given !== null) {
    const base = normalizeApiBase(given);
    try {
      if (base) localStorage.setItem(STORAGE_KEY, base);
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Private mode: keep it for this visit only.
    }
    params.delete("api");
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
    return base ?? "";
  }
  try {
    return localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function apiBase(): string {
  if (cached === null) cached = readBase();
  return cached;
}

/** A static build (GitHub Pages) has no `/api` proxy, so it needs an address to work. */
export const needsApiAddress = () =>
  process.env.NEXT_PUBLIC_BASE_PATH !== undefined && apiBase() === "";

export const apiUrl = (path: string) => `${apiBase()}${path}`;
