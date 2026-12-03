"""Build catalog entries from MIDI / MusicXML files.

TODO(codex):
  - `uv sync --extra music`.
  - Extract the main melody line (highest voice / named melody track; skyline heuristic for
    polyphonic MIDI).
  - Emit {track_id, title, artist, license, pitches, durations} and append to the catalog JSON
    (or DB). Expose as a CLI: `uv run python -m app.music.ingest path/to/*.mid --license ...`.
"""


def main() -> None:
    raise NotImplementedError("MIDI ingestion is not implemented yet")


if __name__ == "__main__":
    main()
