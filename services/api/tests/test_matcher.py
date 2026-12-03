import numpy as np

from app.config import get_settings
from app.music.catalog import MelodyCatalog
from app.music.matcher import dtw_batch, match


def _catalog() -> MelodyCatalog:
    return MelodyCatalog.from_json(get_settings().melody_catalog_path)


def test_dtw_identical_is_zero() -> None:
    q = np.sin(np.linspace(0, 6, 64))
    assert dtw_batch(q, q[None, :], band=8)[0] == 0.0


def test_melody_matches_itself_first() -> None:
    catalog = _catalog()
    target = next(t for t in catalog.tracks if t.track_id == "pd-grieg-mountain-king")
    # Transpose + rescale: matching must be key-invariant.
    query = target.curve[: 8 * 4] * 1.7 + 12
    results = match(query, catalog, top_k=3)
    assert results[0].track.track_id == target.track_id
    assert results[0].similarity > 0.9


def test_similarity_in_unit_range() -> None:
    rng = np.random.default_rng(0)
    for s in match(rng.normal(size=128), _catalog(), top_k=10):
        assert 0.0 <= s.similarity <= 1.0
