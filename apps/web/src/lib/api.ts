import { apiUrl } from "./apiBase";
import { tNow } from "./i18n";
import type { AnalyzeResponse, CaptureMeta, ScanRequest, ScanResponse, ViewpointRequest, ViewpointResponse } from "./types";

/** `fetch` against the API; an unreachable server (PC off, tunnel down) gets a readable error. */
async function call(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(apiUrl(path), init);
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new Error(tNow("api.unreachable"));
  }
}

export async function analyze(image: Blob, meta: CaptureMeta): Promise<AnalyzeResponse> {
  const form = new FormData();
  form.append("image", image, "photo.jpg");
  form.append("meta", JSON.stringify(meta));

  const res = await call("/api/v1/analyze", { method: "POST", body: form });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Analyze failed (${res.status}) ${detail}`);
  }
  return (await res.json()) as AnalyzeResponse;
}

async function postView<T>(path: string, input: ViewpointRequest | ScanRequest, signal: AbortSignal): Promise<T> {
  const res = await call(`/api/v1/viewpoint${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), signal,
  });
  if (!res.ok) throw new Error(tNow("api.terrainHttp", { status: res.status }));
  return res.json();
}

export const getView = (input: ViewpointRequest, signal: AbortSignal) =>
  postView<ViewpointResponse>("", input, signal);
export const scanViews = (input: ScanRequest, signal: AbortSignal) =>
  postView<ScanResponse>("/scan", input, signal);
