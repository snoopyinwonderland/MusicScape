import json
from pathlib import Path

import numpy as np
import pytest

from app.music.excerpt import straight_stream
from app.music.shape_index import (
    INDEX_VERSION,
    MIN_WINDOW_NOTES,
    NOTE_COLUMNS,
    ShapeIndex,
    ShapeIndexUnavailableError,
    window_vectors,
)
from app.music.source import _load_source
from app.pipeline.features import count_turns


def test_count_turns() -> None:
    x = np.linspace(0, 1, 64)
    assert count_turns(x) == 0  # a single slope
    assert count_turns(np.sin(x * np.pi)) == 1  # one hump
    assert count_turns(np.sin(x * 4 * np.pi)) == 4  # two full periods: ↗↘↗↘↗
    jitter = x + 0.01 * np.sin(x * 200)  # tiny wiggles are not turns
    assert count_turns(jitter) == 0


def test_windows_skip_short_flat_and_duplicate() -> None:
    assert len(window_vectors(np.arange(60, 60 + MIN_WINDOW_NOTES - 1), (8, 12), 2)[0]) == 0
    flat = np.full(40, 60)
    assert len(window_vectors(flat, (16, 24), 2)[0]) == 0
    scale = np.arange(60, 100)  # one long run, no turns
    assert len(window_vectors(scale, (16,), 2)[0]) == 0
    repeated = np.tile([60, 64, 67, 64], 16)  # same shape every window
    wins, vecs = window_vectors(repeated, (16,), 2)
    assert len(wins) == 1 and vecs.shape == (1, 32)


def _write_index(directory: Path, melodies: dict[str, list[int]]) -> None:
    columns: dict[str, list[np.ndarray]] = {name: [] for name in NOTE_COLUMNS}
    offsets, windows, vectors, streams = [0], [], [], []
    for s, (title, notes) in enumerate(melodies.items()):
        arr = np.asarray(notes, dtype=np.uint8)
        wins, vecs = window_vectors(arr, (16, 24), 2)
        # Eighth notes in 4/4: 8 notes per bar.
        stream = straight_stream(list(arr), [0.5] * arr.size)
        for name in NOTE_COLUMNS:
            columns[name].append(getattr(stream, name))
        offsets.append(offsets[-1] + arr.size)
        windows.append(np.column_stack([np.full(len(wins), s), wins]))
        vectors.append(vecs)
        streams.append({"id": f"s{s}", "work_id": f"w{s}", "title": title, "title_key": title,
                        "artist": "Test", "license": "Public domain", "preview_url": None})
    for name in NOTE_COLUMNS:
        np.save(directory / f"{name}.npy", np.concatenate(columns[name]))
    np.save(directory / "offsets.npy", np.asarray(offsets, dtype=np.int64))
    np.save(directory / "windows.npy", np.concatenate(windows).astype(np.int32))
    np.save(directory / "vectors.npy", np.concatenate(vectors).astype(np.float16))
    (directory / "streams.jsonl").write_text(
        "\n".join(json.dumps(s) for s in streams), encoding="utf-8"
    )
    (directory / "manifest.json").write_text(
        json.dumps({"version": INDEX_VERSION, "licenses": "open"}), encoding="utf-8"
    )


def test_index_finds_the_melody_with_the_same_shape(tmp_path: Path) -> None:
    rng = np.random.default_rng(1)
    melodies = {
        f"random {i}": list(60 + rng.integers(-7, 8, size=48)) for i in range(20)
    }
    target = [60, 62, 64, 67, 69, 67, 64, 62, 60, 59, 57, 59, 60, 64, 67, 72,
              71, 69, 67, 64, 62, 64, 60, 57, 55, 57, 60, 62, 64, 62, 60, 59]
    melodies["target"] = target
    _write_index(tmp_path, melodies)
    index = ShapeIndex.load(tmp_path)

    # A "skyline" with the target's first 24-note shape, transposed and stretched.
    query = np.interp(np.linspace(0, 23, 128), np.arange(24), np.asarray(target[:24]) * 0.7 + 3)
    coarse = index.coarse_scores(np.stack([query, np.ones_like(query)]))
    assert coarse[0] > 0.95 and coarse[1] == pytest.approx(0)
    results = index.match(query, top_k=3)
    assert results[0].title == "target"
    assert results[0].similarity > 0.8
    assert results[0].melody_end - results[0].melody_start + 1 >= MIN_WINDOW_NOTES


def test_missing_index_falls_back_to_sample(tmp_path: Path) -> None:
    with pytest.raises(ShapeIndexUnavailableError):
        ShapeIndex.load(tmp_path)
    catalog = Path(__file__).resolve().parents[1] / "data/melodies/sample_catalog.json"
    loaded = _load_source("shape_index", tmp_path, catalog)
    assert loaded.source.info().name == "sample"
    assert loaded.fallback_reason


def test_index_match_returns_window_pitches(tmp_path: Path) -> None:
    target = [60, 62, 64, 67, 69, 67, 64, 62, 60, 59, 57, 59, 60, 64, 67, 72,
              71, 69, 67, 64, 62, 64, 60, 57]
    _write_index(tmp_path, {"target": target})
    best = ShapeIndex.load(tmp_path).match(np.asarray(target, dtype=float), top_k=1)[0]
    assert best.pitches == target[best.melody_start : best.melody_end + 1]


def test_index_match_returns_context_around_the_window(tmp_path: Path) -> None:
    target = [60, 62, 64, 67, 69, 67, 64, 62, 60, 59, 57, 59, 60, 64, 67, 72,
              71, 69, 67, 64, 62, 64, 60, 57, 55, 57, 60, 62, 64, 62, 60, 59]
    _write_index(tmp_path, {"target": target})
    query = np.asarray(target[12:28], dtype=float)  # matches the window starting at note 12
    best = ShapeIndex.load(tmp_path).match(query, top_k=1)[0]
    s, e = best.melody_start, best.melody_end
    excerpt = best.excerpt
    assert excerpt is not None
    # Whole bars of 8 eighths around the window, matched notes flagged in order.
    first_bar, last_bar = s // 8, e // 8
    assert len(excerpt.measures) == last_bar - first_bar + 1
    assert all(m.length == 4 and not m.pickup for m in excerpt.measures)
    assert [n.pitch for n in excerpt.notes] == target[first_bar * 8 : (last_bar + 1) * 8]
    assert [n.pitch for n in excerpt.notes if n.matched] == target[s : e + 1]
    assert excerpt.notes[0].onset == 0 and excerpt.notes[1].onset == 0.5
