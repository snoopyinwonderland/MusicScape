"use client";

import { useMemo } from "react";
import { StaffSnippet } from "@/components/StaffSnippet";
import type { Bar } from "@/lib/expedition";
import { barExcerpt, barKey, barNoteAt } from "@/lib/showcase";

/** A showcase phrase on the staff under its scene; the sounding note lights up with the tape's hole. */
export function PhraseStaff({ bar, playhead }: { bar: Bar; playhead: number | null }) {
  const excerpt = useMemo(() => barExcerpt(bar), [bar]);
  const key = useMemo(() => barKey(bar), [bar]);
  const skipped = bar.skip?.length ?? 0;
  return <>
    <StaffSnippet excerpt={excerpt} keyGuess={key} activeNote={barNoteAt(bar, playhead)} legend={false}
      skipped={bar.skip} number={bar.index + 1} label={`${bar.index + 1}마디 악보: 음 ${bar.notes.length}개${skipped ? `, 쉬는 음 ${skipped}개` : ""}`} />
    {skipped > 0 && <p className="staff-skip-note">
      <span className="skip-ring" aria-hidden="true" /> 점선 속 음은 이 경관과 방향이 달라서 쉬어 가요
    </p>}
  </>;
}
