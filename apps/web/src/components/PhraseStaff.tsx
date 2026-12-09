"use client";

import { useMemo } from "react";
import { StaffSnippet } from "@/components/StaffSnippet";
import type { Bar } from "@/lib/expedition";
import { barExcerpt, barKey, barNoteAt } from "@/lib/showcase";

/** A showcase phrase on the staff under its scene; the sounding note lights up with the tape's hole. */
export function PhraseStaff({ bar, playhead }: { bar: Bar; playhead: number | null }) {
  const excerpt = useMemo(() => barExcerpt(bar), [bar]);
  const key = useMemo(() => barKey(bar), [bar]);
  return <StaffSnippet excerpt={excerpt} keyGuess={key} activeNote={barNoteAt(bar, playhead)} legend={false}
    label={`이 소절의 악보: 음 ${bar.notes.length}개`} />;
}
