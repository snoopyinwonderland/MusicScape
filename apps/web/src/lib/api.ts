import type { AnalyzeResponse, CaptureMeta } from "./types";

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
