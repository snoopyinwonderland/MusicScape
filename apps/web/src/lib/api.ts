import type { AnalyzeResponse, CaptureMeta, ScanRequest, ScanResponse, ViewpointRequest, ViewpointResponse } from "./types";

export async function analyze(image: Blob, meta: CaptureMeta): Promise<AnalyzeResponse> {
  const form = new FormData();
  form.append("image", image, "photo.jpg");
  form.append("meta", JSON.stringify(meta));

  const res = await fetch("/api/v1/analyze", { method: "POST", body: form });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Analyze failed (${res.status}) ${detail}`);
  }
  return (await res.json()) as AnalyzeResponse;
}

async function postView<T>(path: string, input: ViewpointRequest | ScanRequest, signal: AbortSignal): Promise<T> {
  const res = await fetch(`/api/v1/viewpoint${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), signal,
  });
  if (!res.ok) throw new Error(`지형을 조회하지 못했습니다 (HTTP ${res.status}).`);
  return res.json();
}

export const getView = (input: ViewpointRequest, signal: AbortSignal) =>
  postView<ViewpointResponse>("", input, signal);
export const scanViews = (input: ScanRequest, signal: AbortSignal) =>
  postView<ScanResponse>("/scan", input, signal);
