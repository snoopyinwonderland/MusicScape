import { useRef, useState, type PointerEvent } from "react";
import type { Contour, ExcludedRange } from "@/lib/types";

interface Props {
  imageUrl: string;
  photo?: Contour | null;
  reference?: Contour | null;
  fused?: Contour | null;
  editable: boolean;
  ranges: ExcludedRange[];
  onChange: (ranges: ExcludedRange[]) => void;
}

function addRange(ranges: ExcludedRange[], next: ExcludedRange): ExcludedRange[] {
  const merged: ExcludedRange[] = [];
  for (const [start, end] of [...ranges, next].sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

function position(event: PointerEvent<HTMLDivElement>) {
  const bounds = event.currentTarget.getBoundingClientRect();
  return Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
}

export function ContourOverlay({ imageUrl, photo, reference, fused, editable, ranges, onChange }: Props) {
  const active = useRef<{ id: number; start: number; clientX: number } | null>(null);
  const [draft, setDraft] = useState<ExcludedRange | null>(null);
  const [message, setMessage] = useState("");

  function cancel() {
    active.current = null;
    setDraft(null);
  }

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (!editable || active.current || event.button !== 0 || !event.isPrimary) return;
    setMessage("");
    active.current = { id: event.pointerId, start: position(event), clientX: event.clientX };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function selection(event: PointerEvent<HTMLDivElement>, start: number): ExcludedRange {
    const end = position(event);
    return [Math.min(start, end), Math.max(start, end)];
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const drag = active.current;
    if (!drag || event.pointerId !== drag.id) return;
    cancel();
    if (!editable) return;
    if (Math.abs(event.clientX - drag.clientX) < 3) {
      onChange(ranges.filter(([a, b]) => drag.start < a || drag.start > b));
      return;
    }
    const range = selection(event, drag.start);
    if (range[0] === range[1]) return;
    const merged = addRange(ranges, range);
    if (merged.length <= 20) onChange(merged);
    else setMessage("제외 구간은 최대 20개까지 지정할 수 있습니다.");
  }

  return (
    <figure className="overlay">
      {photo && (
        <p className="exclusion-help">사람·차·새처럼 움직이는 것이 능선을 가렸다면 그 부분을 드래그해서 빼 주세요. 빨간 띠를 탭하면 지워집니다.</p>
      )}
      <div className={editable ? "frame editable" : "frame"}
        onPointerDown={begin}
        onPointerMove={(event) => {
          const drag = active.current;
          if (drag && drag.id === event.pointerId) setDraft(selection(event, drag.start));
        }}
        onPointerUp={finish}
        onLostPointerCapture={cancel}
        onPointerCancel={cancel}
      >
        <img src={imageUrl} alt="촬영한 풍경" draggable={false} />
        <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
          {fused && <ContourPath contour={fused} className="line fused" />}
          {reference && <ContourPath contour={reference} className="line reference" />}
          {photo && <ContourPath contour={photo} className="line photo" />}
        </svg>
        {ranges.map(([start, end], i) => (
          <button type="button" className="excluded" key={start} disabled={!editable}
            aria-label={`제외 구간 ${i + 1} 삭제`}
            style={{ left: `${100 * start}%`, width: `${100 * (end - start)}%` }}
            onClick={(event) => {
              if (event.detail === 0) onChange(ranges.filter((_, index) => index !== i));
            }} />
        ))}
        {draft && <span className="excluded draft" style={{
          left: `${100 * draft[0]}%`, width: `${100 * (draft[1] - draft[0])}%`,
        }} />}
      </div>
      {message && <p role="status">{message}</p>}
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
