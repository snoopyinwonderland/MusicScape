// A phrase engraved by Verovio as an image, for drawing on a canvas (the share card).
import type { Bar } from "@/lib/expedition";
import { excerptToMei } from "@/lib/mei";
import { barExcerpt, barKey, barMeiOptions } from "@/lib/showcase";
import { getToolkit } from "@/lib/verovio";

// As the page's staff: matched notes violet, notes that sit out grey.
const MATCHED = "#6d28d9";
const REST = "#a1a1aa";

export async function staffImage(bar: Bar): Promise<HTMLImageElement> {
  const excerpt = barExcerpt(bar);
  const { mei, noteIds } = excerptToMei(excerpt, barKey(bar), barMeiOptions(bar));
  const tk = await getToolkit();
  tk.setOptions({
    breaks: "none", pageWidth: 60000, adjustPageWidth: true, adjustPageHeight: true, scale: 80,
    pageMarginTop: 10, pageMarginBottom: 10, pageMarginLeft: 10, pageMarginRight: 10, header: "none", footer: "none",
  });
  if (!tk.loadData(mei)) throw new Error(tk.getLog() || "MEI could not be loaded");
  const doc = new DOMParser().parseFromString(tk.renderToSVG(1), "image/svg+xml");
  const skipped = new Set(bar.skip ?? []);
  for (const [id, index] of noteIds) {
    const el = doc.querySelector(`[id="${id}"]`);
    if (!el) continue;
    const color = excerpt.notes[index]?.matched && !skipped.has(index) ? MATCHED : REST;
    for (const part of [el, ...el.querySelectorAll("*")]) part.setAttribute("style", `fill:${color};stroke:${color}`);
  }
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(doc)], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}
