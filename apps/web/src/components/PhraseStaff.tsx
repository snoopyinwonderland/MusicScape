"use client";

import { useMemo } from "react";
import { useLang } from "@/components/Lang";
import { StaffSnippet } from "@/components/StaffSnippet";
import type { Bar } from "@/lib/expedition";
import { barExcerpt, barKey, barMeiOptions, barNoteAt } from "@/lib/showcase";

/**
 * A showcase phrase on the staff under its scene; the sounding note lights up with the tape's hole.
 * `landscape`: the place's skyline faintly under the notes, in time with the scene's playhead.
 */
export function PhraseStaff({ bar, playhead, landscape = false }: { bar: Bar; playhead: number | null; landscape?: boolean }) {
  const { t } = useLang();
  const excerpt = useMemo(() => barExcerpt(bar), [bar]);
  const key = useMemo(() => barKey(bar), [bar]);
  const written = useMemo(() => barMeiOptions(bar), [bar]);
  const played = useMemo(() => bar.notes.map(([, onset, duration]) => [onset, duration] as [number, number]), [bar]);
  const skipped = bar.skip?.length ?? 0;
  // The first bar's number in the song's score (Verovio prints it on the staff); the phrase's
  // place in the list of phrases is no bar number, so it is not shown.
  const from = bar.staff?.number ?? null;
  const ridge = landscape ? bar.places[0]?.ridge ?? null : null;
  return <>
    <StaffSnippet excerpt={excerpt} keyGuess={key} written={written} played={played} activeNote={barNoteAt(bar, playhead)} legend={false}
      ridge={ridge} layers={landscape ? bar.places[0]?.layers ?? null : null} playAt={ridge ? playhead : null}
      skipped={bar.skip} label={(from ? t("staff.phraseLabel", { n: from, notes: bar.notes.length }) : t("staff.phrasePlain", { notes: bar.notes.length }))
        + (skipped ? t("staff.phraseSkipped", { n: skipped }) : "")} />
    {skipped > 0 && <p className="staff-skip-note">
      <span className="skip-ring" aria-hidden="true" /> {t("staff.skipNote")}
    </p>}
  </>;
}
