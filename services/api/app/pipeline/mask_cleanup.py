"""Clean sky pixels before reducing the image to columns."""

import numpy as np
from scipy import ndimage


def clean_sky(sky: np.ndarray, min_width_px: int = 3) -> np.ndarray:
    # Closing bridges thin obstructions, including a wire spanning the whole frame.
    closed = ndimage.grey_closing(sky, size=(min_width_px, min_width_px), mode="nearest")
    seeds = np.zeros_like(sky)
    seeds[0] = closed[0]
    connected = ndimage.binary_propagation(seeds, mask=closed)

    # Label only enclosed holes. Ground and blank margins touching the frame stay intact.
    holes = ndimage.binary_fill_holes(connected) & ~connected
    labels, count = ndimage.label(holes)
    if count:
        areas = np.bincount(labels.ravel())
        small = areas <= max(16, round(sky.size * 0.001))
        small[0] = False
        connected |= small[labels]
    return connected
