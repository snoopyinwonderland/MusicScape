"use client";

import { useMemo } from "react";
import { useLang } from "@/components/Lang";
import { StaffSnippet } from "@/components/StaffSnippet";
import type { Bar } from "@/lib/expedition";
import { barExcerpt, barKey, barNoteAt } from "@/lib/showcase";

/**
 * A showcase phrase on the staff under its scene; the sounding note lights up with the tape's hole.
 * `landscape`: the place's skyline faintly under the notes, in time with the scene's playhead.
 */
export function PhraseStaff({ bar, playhead, landscape = false }: { bar: Bar; playhead: number | null; landscape?: boolean }) {
  const { t } = useLang();
  const excerpt = useMemo(() => barExcerpt(bar), [bar]);
  const key = useMemo(() => barKey(bar), [bar]);
  const skipped = bar.skip?.length ?? 0;
  const ridge = landscape ? bar.places[0]?.ridge ?? null : null;
  return <>
    <StaffSnippet excerpt={excerpt} keyGuess={key} activeNote={barNoteAt(bar, playhead)} legend={false}
      ridge={ridge} layers={landscape ? bar.places[0]?.layers ?? null : null} playAt={ridge ? playhead : null}
      skipped={bar.skip} number={bar.index + 1} label={t("staff.phraseLabel", { n: bar.index + 1, notes: bar.notes.length }) + (skipped ? t("staff.phraseSkipped", { n: skipped }) : "")} />
    {skipped > 0 && <p className="staff-skip-note">
      <span className="skip-ring" aria-hidden="true" /> {t("staff.skipNote")}
    </p>}
  </>;
}
