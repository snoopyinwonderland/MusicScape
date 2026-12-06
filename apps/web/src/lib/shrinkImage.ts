// A small, low-quality copy of an image for faint backgrounds (the analysis preview behind the
// skyline comparison). Browser only.

export interface SmallImage {
  url: string;
  /** height / width */
  aspect: number;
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
