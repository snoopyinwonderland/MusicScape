import { useRef, useState, type PointerEvent } from "react";

import { MAX_POINTS, insertPoint, movePoint, removePoint } from "@/lib/polyline";
import type { Contour, ExcludedRange, PolylinePoint } from "@/lib/types";

export type EditMode = "exclude" | "draw";

interface Props {
  imageUrl: string;
  photo?: Contour | null;
  reference?: Contour | null;
  fused?: Contour | null;
  editable: boolean;
  mode: EditMode;
  ranges: ExcludedRange[];
  onChange: (ranges: ExcludedRange[]) => void;
  points: PolylinePoint[];
  onPointsChange: (points: PolylinePoint[]) => void;
  /** Playback position 0..1 across the frame, or null when nothing plays. */
  playhead?: number | null;
  /** A matched melody's shape fitted to the skyline's height range, drawn while it plays. */
  melodyOverlay?: (number | null)[] | null;
}

/** Below this many pixels of travel a gesture counts as a tap. */
const TAP_PX = 3;

type Gesture =
  | { kind: "range"; id: number; start: number; clientX: number; clientY: number }
  | { kind: "point"; id: number; index: number; clientX: number; clientY: number; moved: boolean }
  | { kind: "add"; id: number; clientX: number; clientY: number };

function addRange(ranges: ExcludedRange[], next: ExcludedRange): ExcludedRange[] {
  const merged: ExcludedRange[] = [];
  for (const [start, end] of [...ranges, next].sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

/** Pointer position in contract coordinates: x 0..1 from the left, h 0..1 from the bottom. */
function position(event: PointerEvent<HTMLDivElement>): PolylinePoint {
  const bounds = event.currentTarget.getBoundingClientRect();
  const x = (event.clientX - bounds.left) / bounds.width;
  const y = (event.clientY - bounds.top) / bounds.height;
  return [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, 1 - y))];
}

function travelled(event: PointerEvent<HTMLDivElement>, g: Gesture) {
  return Math.hypot(event.clientX - g.clientX, event.clientY - g.clientY);
}

export function ContourOverlay({
  imageUrl, photo, reference, fused, editable, mode, ranges, onChange, points, onPointsChange,
  playhead = null, melodyOverlay = null,
}: Props) {
  const active = useRef<Gesture | null>(null);
  const [draft, setDraft] = useState<ExcludedRange | null>(null);
  const [message, setMessage] = useState("");

  function cancel() {
    active.current = null;
    setDraft(null);
  }

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (!editable || active.current || event.button !== 0 || !event.isPrimary) return;
    setMessage("");
    const { pointerId: id, clientX, clientY } = event;
    if (mode === "exclude") {
      active.current = { kind: "range", id, start: position(event)[0], clientX, clientY };
    } else {
      const handle = (event.target as HTMLElement).dataset.index;
      active.current = handle === undefined
        ? { kind: "add", id, clientX, clientY }
        : { kind: "point", id, index: Number(handle), clientX, clientY, moved: false };
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function selection(event: PointerEvent<HTMLDivElement>, start: number): ExcludedRange {
    const end = position(event)[0];
    return [Math.min(start, end), Math.max(start, end)];
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const g = active.current;
    if (!g || g.id !== event.pointerId) return;
    if (g.kind === "range") setDraft(selection(event, g.start));
    if (g.kind === "point" && (g.moved || travelled(event, g) >= TAP_PX)) {
      g.moved = true;
      onPointsChange(movePoint(points, g.index, position(event)));
    }
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const g = active.current;
    if (!g || event.pointerId !== g.id) return;
    cancel();
    if (!editable) return;
    const tap = travelled(event, g) < TAP_PX;

    if (g.kind === "range") {
      if (tap) {
        onChange(ranges.filter(([a, b]) => g.start < a || g.start > b));
        return;
      }
      const range = selection(event, g.start);
      if (range[0] === range[1]) return;
      const merged = addRange(ranges, range);
      if (merged.length <= 20) onChange(merged);
      else setMessage("제외 구간은 최대 20개까지 지정할 수 있습니다.");
    } else if (g.kind === "point") {
      if (!g.moved) onPointsChange(removePoint(points, g.index));
    } else if (tap) {
      const next = insertPoint(points, position(event));
      if (next === null) setMessage(`점은 최대 ${MAX_POINTS}개까지 찍을 수 있습니다.`);
      else onPointsChange(next);
    }
  }

  const drawing = mode === "draw";
  const frameClass = ["frame", editable && "editable", drawing && "draw"].filter(Boolean).join(" ");

  return (
    <figure className="overlay">
      {photo && (
        <p className="exclusion-help">
          {drawing
            ? "사진 위를 탭해 점을 찍으면 꺾은선으로 이어집니다. 점은 끌어서 옮기고, 탭하면 지워집니다. 그린 구간은 자동 윤곽 대신 쓰입니다."
            : "사람·차·새처럼 움직이는 것이 능선을 가렸다면 그 부분을 드래그해서 빼 주세요. 빨간 띠를 탭하면 지워집니다."}
        </p>
      )}
      <div className={frameClass}
        onPointerDown={begin}
        onPointerMove={move}
        onPointerUp={finish}
        onLostPointerCapture={cancel}
        onPointerCancel={cancel}
      >
        <img src={imageUrl} alt="촬영한 풍경" draggable={false} />
        <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
          {fused && <ContourPath contour={fused} className="line fused" />}
          {reference && <ContourPath contour={reference} className="line reference" />}
          {photo && <ContourPath contour={photo} className="line photo" />}
          {points.length > 1 && (
            <polyline className="line-manual" vectorEffect="non-scaling-stroke" fill="none"
              points={points.map(([x, h]) => `${x.toFixed(4)},${(1 - h).toFixed(4)}`).join(" ")} />
          )}
          {melodyOverlay && <ContourPath contour={{ samples: melodyOverlay }} className="line melody" />}
        </svg>
        {playhead !== null && (
          <span className="playhead" style={{ left: `${100 * playhead}%` }} aria-hidden />
        )}
        {ranges.map(([start, end], i) => (
          <button type="button" className="excluded" key={start} disabled={!editable || drawing}
            aria-label={`제외 구간 ${i + 1} 삭제`}
            style={{ left: `${100 * start}%`, width: `${100 * (end - start)}%` }}
            onClick={(event) => {
              if (event.detail === 0) onChange(ranges.filter((_, index) => index !== i));
            }} />
        ))}
        {draft && <span className="excluded draft" style={{
          left: `${100 * draft[0]}%`, width: `${100 * (draft[1] - draft[0])}%`,
        }} />}
        {drawing && points.map(([x, h], i) => (
          <span key={i} data-index={i} className="handle"
            style={{ left: `${100 * x}%`, top: `${100 * (1 - h)}%` }} />
        ))}
      </div>
      {message && <p role="status">{message}</p>}
      <figcaption>
        <span className="legend photo">자동 윤곽</span>
        {points.length > 1 && <span className="legend manual">직접 그린 윤곽</span>}
        <span className="legend reference">GPS 기준 지평선</span>
        <span className="legend fused">보정된 윤곽</span>
        {melodyOverlay && <span className="legend melody">재생 중인 곡 선율</span>}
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
