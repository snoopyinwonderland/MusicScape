import pytest

from scripts.label_skyline import sample_clicks


def test_clicks_interpolate_at_bin_centers_and_leave_untraced_ends_blank():
    labels = sample_clicks([(0.25, 0.25), (0.75, 0.75)])
    assert len(labels) == 128
    assert labels[:32] == [None] * 32
    assert labels[96:] == [None] * 32
    assert labels[64] == pytest.approx(64.5 / 128, abs=0.00001)


def test_clicks_must_progress_to_the_right():
    with pytest.raises(ValueError):
        sample_clicks([(0.2, 0.5), (0.1, 0.7)])
