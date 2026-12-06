import { useRef, useState, type PointerEvent } from "react";

import { MAX_POINTS, dragBy, insertPoint, movePoint, nearestPoint, removePoint, replaceSpan } from "@/lib/polyline";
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

/** Below this many pixels of travel a gesture counts as a tap (a finger wobbles more than a mouse). */
const TAP_PX = { mouse: 3, touch: 8 };
/** How far from a point's dot a press still grabs it. */
const GRAB_PX = { mouse: 12, touch: 28 };
const forPointer = (e: PointerEvent, v: { mouse: number; touch: number }) => (e.pointerType === "mouse" ? v.mouse : v.touch);

type Gesture =
  | { kind: "range"; id: number; start: number; clientX: number; clientY: number }
  /**
   * A point is selected: a drag anywhere moves it by the pointer's motion (like a trackpad, so the
   * finger never has to cover it); a tap picks another point (`near`) or lets go.
   */
  | {
      kind: "point"; id: number; index: number; near: number | null; clientX: number; clientY: number;
      moved: boolean; origin: PolylinePoint; from: PolylinePoint;
    }
  /** Nothing selected: a tap picks the point under it (`near`) or adds one; a drag traces a section. */
  | { kind: "add"; id: number; near: number | null; clientX: number; clientY: number; trace: PolylinePoint[] };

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

/** Like `position`, but not clamped, so a drag keeps its full motion near the edges. */
function rawPosition(event: PointerEvent<HTMLDivElement>): PolylinePoint {
  const bounds = event.currentTarget.getBoundingClientRect();
  return [(event.clientX - bounds.left) / bounds.width, 1 - (event.clientY - bounds.top) / bounds.height];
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
  /** The point a tap picked; it shows a delete button. Cleared whenever the points are replaced. */
  const [selected, setSelected] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [seenPoints, setSeenPoints] = useState(points);
  if (seenPoints !== points) {
    setSeenPoints(points);
    if (selected !== null && (seenPoints.length !== points.length || selected >= points.length)) setSelected(null);
  }
  const shown = mode === "draw" && editable ? selected : null;

  /** The path being traced, drawn live until the finger lifts. */
  const [trace, setTrace] = useState<PolylinePoint[] | null>(null);

  function cancel() {
    active.current = null;
    setDraft(null);
    setDragging(null);
    setTrace(null);
  }

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (!editable || active.current || event.button !== 0 || !event.isPrimary) return;
    if ((event.target as HTMLElement).closest("[data-action]")) return; // its own click handles it
    setMessage("");
    const { pointerId: id, clientX, clientY } = event;
    if (mode === "exclude") {
      active.current = { kind: "range", id, start: position(event)[0], clientX, clientY };
    } else {
      const bounds = event.currentTarget.getBoundingClientRect();
      const near = nearestPoint(points, clientX - bounds.left, clientY - bounds.top, bounds.width, bounds.height,
        forPointer(event, GRAB_PX));
      active.current = shown === null
        ? { kind: "add", id, near, clientX, clientY, trace: [position(event)] }
        : { kind: "point", id, index: shown, near, clientX, clientY, moved: false, origin: points[shown], from: rawPosition(event) };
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
    if (g.kind === "point" && (g.moved || travelled(event, g) >= forPointer(event, TAP_PX))) {
      g.moved = true;
      setDragging(g.index);
      onPointsChange(movePoint(points, g.index, dragBy(g.origin, g.from, rawPosition(event))));
    }
    if (g.kind === "add") {
      g.trace.push(position(event));
      if (travelled(event, g) >= forPointer(event, TAP_PX) || trace) setTrace([...g.trace]);
    }
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const g = active.current;
    if (!g || event.pointerId !== g.id) return;
    cancel();
    if (!editable) return;
    const tap = travelled(event, g) < forPointer(event, TAP_PX);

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
      // After a drag the point stays picked for another nudge; a tap picks another point or lets go.
      if (!g.moved) setSelected(g.near === null || g.near === g.index ? null : g.near);
    } else if (tap) {
      if (g.near !== null) { setSelected(g.near); return; }
      const next = insertPoint(points, position(event));
      if (next === null) setMessage(`점은 최대 ${MAX_POINTS}개까지 찍을 수 있습니다.`);
      else onPointsChange(next);
    } else {
      const next = replaceSpan(points, [...g.trace, position(event)]);
      if (next === points) setMessage("그은 구간이 너무 짧거나 점이 너무 많습니다.");
      else onPointsChange(next);
    }
  }

  function deleteSelected() {
    if (shown === null) return;
    setSelected(null);
    onPointsChange(removePoint(points, shown));
  }

  const drawing = mode === "draw";
  const frameClass = ["frame", editable && "editable", drawing && "draw"].filter(Boolean).join(" ");

  return (
    <figure className="overlay">
      {photo && (
        <p className="exclusion-help">
          {drawing
            ? shown !== null
              ? "점을 골랐습니다. 화면 아무 곳에서나 끌면 손가락이 움직인 만큼 점이 따라옵니다. ×는 지우기, 빈 곳을 탭하면 선택이 풀립니다."
              : "처음부터 그릴 때는 왼쪽부터 점을 탭하면 차례로 이어집니다. 있는 윤곽을 고칠 때는 '현재 윤곽에서 시작'을 누른 뒤 틀린 부분을 손가락으로 따라 그으면 그 구간만 새 선으로 바뀝니다. 점 하나만 옮기려면 그 점을 탭해 고르세요. 그린 구간은 자동 윤곽 대신 쓰입니다."
            : "사람·차·새처럼 움직이는 것이 능선을 가렸다면 그 부분을 드래그해서 빼 주세요. 빨간 띠를 탭하면 지워집니다."}
        </p>
      )}
      <div className={frameClass}
        onPointerDown={begin}
        onPointerMove={move}
        onPointerUp={finish}
        onLostPointerCapture={cancel}
        onPointerCancel={cancel}
        onContextMenu={(event) => { if (editable) event.preventDefault(); }}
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
          {trace && trace.length > 1 && (
            <polyline className="line-trace" vectorEffect="non-scaling-stroke" fill="none"
              points={trace.map(([x, h]) => `${x.toFixed(4)},${(1 - h).toFixed(4)}`).join(" ")} />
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
          <span key={i} className={`handle${i === shown ? " selected" : ""}${i === dragging ? " dragging" : ""}`}
            style={{ left: `${100 * x}%`, top: `${100 * (1 - h)}%` }} />
        ))}
        {drawing && shown !== null && points[shown] && (
          <button type="button" className="handle-delete" data-action="delete" aria-label={`점 ${shown + 1} 지우기`}
            style={{ left: `${100 * points[shown][0]}%`, top: `${100 * (1 - points[shown][1])}%` }}
            onClick={deleteSelected}>×</button>
        )}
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
