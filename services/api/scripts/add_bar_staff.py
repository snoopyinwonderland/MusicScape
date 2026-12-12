"""Add bar lines, the time signature and the first bar's number to the phrases already built,
without picking again.

    uv run python scripts/add_bar_staff.py ../../apps/web/public \
        --musicsearch K:/MusicSearch --scores K:/mxl "K:/Music Analysis/MusicXML"

Every bar in walk/*.json, showcase/index.json and showcase/songs/*.json gets `staff`: where its
notes sit in the song's measures. They come from the song's own score (MusicSearch records which
file and part each stream came from; `--scores` are the folders those paths start in), read in
memory, nothing extracted: `app.music.excerpt.score_staff`. A song whose score is not found, or
whose bars do not lie on the stream's (`fits`), falls back to the estimate from the stream alone
(`phrase_staff`, no bar number). The song is found by its id in the showcase song list and checked
note for note; a bar whose notes differ from the index (a different build) is left as it is.
build_showcase.py and build_walk.py write the estimate; run this after them.
"""

import argparse
import json
import sqlite3
import sys
from collections.abc import Iterator
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_showcase import song_list  # noqa: E402

from app.config import get_settings  # noqa: E402
from app.music.excerpt import (  # noqa: E402
    StreamNotes,
    measure_grid,
    phrase_staff,
    score_staff,
)
from app.music.musicxml import ScoreMeasure, part_measures, score_xml  # noqa: E402
from app.music.shape_index import ShapeIndex  # noqa: E402


def bars_in(data: dict[str, Any]) -> Iterator[tuple[str, dict[str, Any]]]:
    """(song id, bar) of every bar in a walk, the showcase index, or a showcase song file."""
    for spot in data.get("spots", []):
        yield spot["song"], spot["bar"]
    for scene in data.get("scenes", []):
        yield scene["song"], scene["bar"]
    if "bars" in data and "id" in data:
        for bar in data["bars"]:
            yield data["id"], bar


class Scores:
    """Each song's score measures, read once."""

    def __init__(self, musicsearch: Path, roots: list[Path]) -> None:
        db = musicsearch / "data" / "search-index-v2" / "search.sqlite"
        self.db = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True)
        self.roots = roots
        self.cache: dict[str, list[ScoreMeasure] | None] = {}

    def get(self, work: str) -> list[ScoreMeasure] | None:
        if work not in self.cache:
            self.cache[work] = self._load(work)
        return self.cache[work]

    def _load(self, work: str) -> list[ScoreMeasure] | None:
        row = self.db.execute(
            "select source, stream_id from works where id = ?", (work,)
        ).fetchone()
        if row is None:
            return None
        source, stream = row
        path = next((r / source for r in self.roots if (r / source).is_file()), None)
        if path is None:
            return None
        return part_measures(score_xml(path.read_bytes()), str(stream).split(":")[0])


def staff_for(
    notes: StreamNotes, s: int, e: int, score: list[ScoreMeasure] | None
) -> tuple[dict[str, object], bool]:
    """(staff, read from the score?)."""
    if score is not None and fits(notes, s, e, score):
        staff = score_staff(notes, s, e, score)
        if staff is not None:
            return staff, True
    return phrase_staff(notes, s, e), False


def fits(notes: StreamNotes, s: int, e: int, measures: list[ScoreMeasure]) -> bool:
    """Do the stream's bars s..e lie on the score's? Their lengths in the stream (from one bar's
    first note to the next's; the piece's first bar is padded there, so it is not compared) must
    be the score's. MusicSearch's own bar numbers can differ: it counts a pickup the score numbers
    1 as bar 0."""
    first, last = int(notes.measures[s]), int(notes.measures[e])
    if first < 1 or last > len(measures):
        return False
    grid, _ = measure_grid(notes)
    for m in range(max(first, 2), min(last, len(grid) - 2) + 1):
        if abs(float(grid[m + 1] - grid[m]) - measures[m - 1].length) > 0.02:
            return False
    return True


def main() -> None:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("public", type=Path, help="apps/web/public")
    ap.add_argument("--musicsearch", type=Path, required=True)
    ap.add_argument("--scores", type=Path, nargs="+", required=True,
                    help="folders the MusicSearch source paths start in")
    args = ap.parse_args()

    index = ShapeIndex.load(get_settings().shape_index_dir)
    by_work = {str(s["id"]): i for i, s in enumerate(index.streams)}
    scores = Scores(args.musicsearch, args.scores)
    streams: dict[str, tuple[str, StreamNotes]] = {}
    for work, slug, *_ in song_list():
        if work in by_work:
            streams[slug] = (work, index.stream_notes(by_work[work]))

    files = [
        *sorted((args.public / "walk").glob("*.json")),
        args.public / "showcase" / "index.json",
        *sorted((args.public / "showcase" / "songs").glob("*.json")),
    ]
    meters: dict[str, int] = {}
    guessed: set[str] = set()
    for path in files:
        data = json.loads(path.read_text(encoding="utf-8"))
        done = missed = 0
        for song, bar in bars_in(data):
            found = streams.get(song)
            s, n = int(bar["start"]), int(bar["length"])
            if found is None or (
                [int(p) for p in found[1].pitches[s : s + n]] != [b[0] for b in bar["notes"]]
            ):
                missed += 1
                continue
            work, notes = found
            bar["staff"], from_score = staff_for(notes, s, s + n - 1, scores.get(work))
            if not from_score:
                guessed.add(song)
            meter = bar["staff"]["meter"]
            key = f"{meter[0]}/{meter[1]}" if meter else "none"
            meters[key] = meters.get(key, 0) + 1
            done += 1
        if done:
            path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        if missed:
            print(f"{path.relative_to(args.public)}: {missed} bars left (not in the index)")
    print("meters:", dict(sorted(meters.items(), key=lambda kv: -kv[1])))
    print(f"estimated without the score: {sorted(guessed) or 'none'}")


if __name__ == "__main__":
    main()
