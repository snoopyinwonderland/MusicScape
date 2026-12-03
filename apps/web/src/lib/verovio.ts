// One Verovio toolkit for the whole page (same loading pattern as MusicSearch's verovioRuntime).
// Rendering is synchronous once loaded, so staves can share it one after another.
import type { VerovioToolkit } from "verovio/esm";

let toolkit: Promise<VerovioToolkit> | null = null;

export function getToolkit(): Promise<VerovioToolkit> {
  if (!toolkit) {
    const pending = Promise.all([import("verovio/wasm"), import("verovio/esm")]).then(
      async ([wasm, esm]) => new esm.VerovioToolkit(await wasm.default()),
    );
    toolkit = pending;
    // A failed load must not poison later attempts.
    pending.catch(() => {
      if (toolkit === pending) toolkit = null;
    });
  }
  return toolkit;
}
