import type { KeyboardEvent, PointerEvent } from "react";
import { useLang } from "@/components/Lang";
import { compassLabel, normalizeHeading } from "@/lib/viewMap";

export function DirectionDial({ heading, onChange }: { heading: number; onChange: (v: number) => void }) {
  const { lang, t } = useLang();
  function update(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - rect.left - rect.width / 2;
    const dy = e.clientY - rect.top - rect.height / 2;
    if (Math.hypot(dx, dy) > 4) onChange(normalizeHeading(Math.round(Math.atan2(dx, -dy) * 180 / Math.PI)));
  }
  function key(e: KeyboardEvent<HTMLDivElement>) {
    const step = e.shiftKey ? 10 : 1;
    const keys: Record<string, number> = { ArrowRight: heading + step, ArrowUp: heading + step,
      ArrowDown: heading - step, ArrowLeft: heading - step, Home: 0, End: 359 };
    if (e.key in keys) { e.preventDefault(); onChange(normalizeHeading(keys[e.key])); }
  }
  return <div className="heading-dial" role="slider" tabIndex={0} aria-label={t("dial.aria")} aria-valuemin={0}
    aria-valuemax={359} aria-valuenow={heading} aria-valuetext={t("dial.value", { dir: compassLabel(heading, lang), deg: heading })}
    onKeyDown={key} onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); update(e); }}
    onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) update(e); }}>
    <svg viewBox="0 0 80 80" aria-hidden="true">
      <circle cx="40" cy="40" r="37" stroke="#54605f" fill="#1c292a"/>
      {Array.from({length:32}, (_,i) => <path key={i} d={i % 4 === 0 ? "M40 5v6" : "M40 5v2.5"}
        stroke="#9caeaa" transform={`rotate(${i*11.25} 40 40)`}/>)}
      <g transform={`rotate(${heading} 40 40)`}><path d="M40 13 L47 42 L40 38 L33 42Z" fill="#86f1c3"/>
        <path d="M40 66 L35 42 L40 45 L45 42Z" fill="#788984"/></g>
      <circle cx="40" cy="40" r="3" fill="#f9faf3"/>
    </svg>
  </div>;
}
