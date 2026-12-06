// A small, low-quality copy of an image for faint backgrounds (the analysis preview behind the
// skyline comparison). Browser only.

export interface SmallImage {
  url: string;
  /** height / width */
  aspect: number;
}

/** A copy turned clockwise by quarter turns, for previewing a manual rotation before analysis. */
export function rotateImage(src: string, quarterTurns: number, maxSide = 1600): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const turn = ((quarterTurns % 4) + 4) % 4;
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
      const canvas = document.createElement("canvas");
      canvas.width = turn % 2 ? h : w;
      canvas.height = turn % 2 ? w : h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("canvas unavailable"));
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((turn * Math.PI) / 2);
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => reject(new Error("image could not be decoded"));
    img.src = src;
  });
}

export function shrinkImage(src: string, maxWidth = 480, quality = 0.55): Promise<SmallImage> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxWidth / img.naturalWidth);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("canvas unavailable"));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve({ url: canvas.toDataURL("image/jpeg", quality), aspect: img.naturalHeight / img.naturalWidth });
    };
    img.onerror = () => reject(new Error("image could not be decoded"));
    img.src = src;
  });
}
