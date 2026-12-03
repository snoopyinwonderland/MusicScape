import type { Contour } from "@/lib/types";

interface Props {
  imageUrl: string;
  photo?: Contour | null;
  reference?: Contour | null;
  fused?: Contour | null;
}

/** Photo with skyline contours drawn on top in normalized (0..1) coordinates. */
export function ContourOverlay({ imageUrl, photo, reference, fused }: Props) {
  return (
    <figure className="overlay">
      {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
      <img src={imageUrl} alt="촬영한 풍경" />
      <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
        {fused && <ContourPath contour={fused} className="line fused" />}
        {reference && <ContourPath contour={reference} className="line reference" />}
        {photo && <ContourPath contour={photo} className="line photo" />}
      </svg>
      <figcaption>
        <span className="legend photo">사진 윤곽</span>
        <span className="legend reference">GPS 기준 지평선</span>
        <span className="legend fused">보정된 윤곽</span>
      </figcaption>
    </figure>
  );
}

function ContourPath({ contour, className }: { contour: Contour; className: string }) {
  return (
    <g className={className}>
      {segments(contour.samples).map((points, i) => (
        <polyline key={i} points={points} vectorEffect="non-scaling-stroke" fill="none" />
      ))}
    </g>
  );
}

/** Split at nulls so occluded columns render as gaps. */
function segments(samples: (number | null)[]): string[] {
  const n = samples.length;
  const out: string[] = [];
  let current: string[] = [];
  samples.forEach((h, i) => {
    if (h === null) {
      if (current.length > 1) out.push(current.join(" "));
      current = [];
      return;
    }
    current.push(`${((i + 0.5) / n).toFixed(4)},${(1 - h).toFixed(4)}`);
  });
  if (current.length > 1) out.push(current.join(" "));
  return out;
}
