"""Build the melody shape index from MusicSearch data. Reads MusicSearch files read-only.

    uv run python scripts/build_shape_index.py --musicsearch K:/MusicSearch
    uv run python scripts/build_shape_index.py --musicsearch K:/MusicSearch --limit 2000  # quick

Inputs (under <musicsearch>/data):
  search-index-v2/search.sqlite  stream metadata (title, composer, role, license) and notes:
                                 MIDI pitch, onset/duration in quarters, measure, beat, pickup
  youtube-matches.json           optional representative video per work

Selection:
  --licenses open  public domain + CC0, without a MusicSearch license conflict (default)
  --licenses all   everything, including research-preview / unknown (internal research only)
  One stream per work: the highest melody-role stream, role >= --min-role.
"""

import argparse
import json
import re
import sqlite3
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

from app.config import get_settings
from app.music.shape_index import (
    INDEX_VERSION,
    MIN_WINDOW_NOTES,
    NOTE_COLUMNS,
    VECTOR_DIM,
    window_vectors,
)

WORK_ID = re.compile(r"^(work-[0-9a-f]{16})")
OPEN_LICENSES = {"publicdomain": "Public domain", "cc-zero": "CC0 1.0"}
WINDOW_LENGTHS = (16, 24, 32)


def parse_notes(raw: str) -> dict[str, np.ndarray]:
    """MusicSearch notes JSON → one array per NOTE_COLUMNS entry (same order as the stream)."""
    notes = json.loads(raw)
    return {
        "pitches": np.asarray([n["p"] for n in notes], dtype=np.uint8),
        "onsets": np.asarray([n["o"] for n in notes], dtype=np.float32),
        "durations": np.asarray([n["d"] for n in notes], dtype=np.float32),
        "measures": np.asarray([n["m"] for n in notes], dtype=np.int32),
        "beats": np.asarray([n["b"] for n in notes], dtype=np.float32),
        # MusicSearch numbers an anacrusis bar "0".
        "pickups": np.asarray([str(n.get("mn")) == "0" for n in notes], dtype=bool),
    }


def license_label(license_: str | None, policy: str | None, conflict: int | None) -> str | None:
    """Label for open works, or None when the stream is not openly licensed."""
    if conflict:
        return None
    if license_ in OPEN_LICENSES:
        return OPEN_LICENSES[license_]
    if policy == "public-domain":
        return "Public domain"
    return None


def clean_artist(composer: str | None) -> str:
    first = (composer or "").strip().splitlines()[0] if (composer or "").strip() else ""
    return re.sub(r"^(composed by|music by)\s+", "", first, flags=re.I).strip() or "Unknown"


def select_streams(search_db: Path, scope: str, min_role: float) -> dict[str, dict[str, object]]:
    db = sqlite3.connect(f"file:{search_db.as_posix()}?mode=ro", uri=True)
    best: dict[str, dict[str, object]] = {}
    query = (
        "select id, title, normalized_title, composer, role, license, access_policy, "
        "license_conflict from works"
    )
    for sid, title, norm, composer, role, lic, policy, conflict in db.execute(query):
        label = license_label(lic, policy, conflict)
        if label is None:
            if scope == "open":
                continue
            label = f"{lic or policy or 'unknown'} (internal research only)"
        if role is None or role < min_role:
            continue
        m = WORK_ID.match(sid)
        if not m:
            continue
        work = m.group(1)
        if work in best and float(best[work]["role"]) >= role:  # type: ignore[arg-type]
            continue
        best[work] = {
            "id": sid,
            "work_id": work,
            "title": (title or norm or "Untitled").strip(),
            "title_key": re.sub(r"\W+", " ", (norm or title or "").casefold()).strip(),
            "artist": clean_artist(composer),
            "license": label,
            "role": float(role),
        }
    db.close()
    return best


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("--musicsearch", type=Path, required=True)
    ap.add_argument("--out", type=Path, default=get_settings().shape_index_dir)
    ap.add_argument("--licenses", choices=["open", "all"], default="open")
    ap.add_argument("--min-role", type=float, default=0.6)
    ap.add_argument("--min-turns", type=int, default=get_settings().min_query_turns)
    ap.add_argument("--limit", type=int, default=0, help="index at most N works (for testing)")
    ap.add_argument("--no-calibrate", action="store_true",
                    help="skip calibration.json (match % then falls back to the raw score)")
    args = ap.parse_args()

    data = args.musicsearch / "data"
    search_db = data / "search-index-v2" / "search.sqlite"
    if not search_db.exists():
        print(f"missing input: {search_db}", file=sys.stderr)
        return 2

    t0 = time.time()
    selected = select_streams(search_db, args.licenses, args.min_role)
    print(f"selected {len(selected)} works ({args.licenses}) in {time.time() - t0:.0f}s")
    by_stream = {str(meta["id"]): meta for meta in selected.values()}

    videos: dict[str, str] = {}
    yt = data / "youtube-matches.json"
    if yt.exists():
        for work, entry in json.loads(yt.read_text(encoding="utf-8")).get("works", {}).items():
            if entry.get("url") and entry.get("embeddable", True):
                videos[work] = entry["url"]

    db = sqlite3.connect(f"file:{search_db.as_posix()}?mode=ro", uri=True)
    columns: dict[str, list[np.ndarray]] = {name: [] for name in NOTE_COLUMNS}
    offsets = [0]
    window_rows: list[np.ndarray] = []
    vector_rows: list[np.ndarray] = []
    streams: list[dict[str, object]] = []
    skipped_short = skipped_flat = 0

    for sid in sorted(by_stream):
        meta = by_stream[sid]
        row = db.execute("select notes from works where id = ?", (sid,)).fetchone()
        if not row or not row[0]:
            continue
        notes = parse_notes(row[0])
        pitches = notes["pitches"]
        if pitches.size < MIN_WINDOW_NOTES:
            skipped_short += 1
            continue
        wins, vecs = window_vectors(pitches, WINDOW_LENGTHS, args.min_turns)
        if not len(wins):
            skipped_flat += 1
            continue
        s = len(streams)
        streams.append({**meta, "preview_url": videos.get(str(meta["work_id"]))})
        for name in NOTE_COLUMNS:
            columns[name].append(notes[name])
        offsets.append(offsets[-1] + pitches.size)
        window_rows.append(np.column_stack([np.full(len(wins), s, dtype=np.int32), wins]))
        vector_rows.append(vecs)
        if len(streams) % 5000 == 0:
            print(f"  {len(streams)} streams, {sum(map(len, window_rows))} windows")
        if args.limit and len(streams) >= args.limit:
            break
    db.close()

    if not streams:
        print("nothing indexed", file=sys.stderr)
        return 1

    args.out.mkdir(parents=True, exist_ok=True)
    windows = np.concatenate(window_rows).astype(np.int32)
    for name in NOTE_COLUMNS:
        np.save(args.out / f"{name}.npy", np.concatenate(columns[name]))
    np.save(args.out / "offsets.npy", np.asarray(offsets, dtype=np.int64))
    np.save(args.out / "windows.npy", windows)
    np.save(args.out / "vectors.npy", np.concatenate(vector_rows).astype(np.float16))
    with (args.out / "streams.jsonl").open("w", encoding="utf-8") as f:
        for meta in streams:
            f.write(json.dumps(meta, ensure_ascii=False) + "\n")
    manifest = {
        "version": INDEX_VERSION,
        "built_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "licenses": args.licenses,
        "min_role": args.min_role,
        "min_turns": args.min_turns,
        "window_lengths": list(WINDOW_LENGTHS),
        "vector_dim": VECTOR_DIM,
        "streams": len(streams),
        "windows": int(windows.shape[0]),
        "skipped_short": skipped_short,
        "skipped_flat": skipped_flat,
        "with_preview": sum(1 for s in streams if s["preview_url"]),
        "limit": args.limit or None,
    }
    (args.out / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(json.dumps(manifest, indent=2))
    print(f"indexed in {time.time() - t0:.0f}s → {args.out}")
    # A calibration made for the previous index no longer applies (it is keyed by window count).
    (args.out / "calibration.json").unlink(missing_ok=True)
    if not args.no_calibrate:
        from calibrate_shape_index import run as calibrate  # sibling script

        calibrate(args.out, per_bucket=150)
    print(f"done in {time.time() - t0:.0f}s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
