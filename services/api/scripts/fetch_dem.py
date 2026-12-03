"""Download public Copernicus GLO-30 COGs intersecting a WGS84 bounding box."""

import argparse
import math
import shutil
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

from app.config import Settings

BUCKET = "https://copernicus-dem-30m.s3.amazonaws.com"
KOREA = (124.5, 33, 132, 39)


def tile_names(bbox: tuple[float, float, float, float]) -> list[str]:
    west, south, east, north = bbox
    if not (-180 <= west < east <= 180 and -90 <= south < north <= 90):
        raise ValueError("Expected west south east north in WGS84 degrees")
    names = []
    for y in range(math.floor(south), math.ceil(north)):
        for x in range(math.floor(west), math.ceil(east)):
            lat = f"{'N' if y >= 0 else 'S'}{abs(y):02d}"
            lon = f"{'E' if x >= 0 else 'W'}{abs(x):03d}"
            names.append(f"Copernicus_DSM_COG_10_{lat}_00_{lon}_00_DEM")
    return names


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--bbox", nargs=4, type=float, default=KOREA, metavar=("WEST", "SOUTH", "EAST", "NORTH")
    )
    parser.add_argument("--output", type=Path, default=Settings().dem_dir)
    args = parser.parse_args()
    names = tile_names(tuple(args.bbox))
    with urlopen(f"{BUCKET}/tileList.txt", timeout=60) as response:
        available = set(response.read().decode().split())
    args.output.mkdir(parents=True, exist_ok=True)
    for name in names:
        target = args.output / f"{name}.tif"
        if target.exists() or name not in available:
            continue
        with NamedTemporaryFile(dir=args.output, suffix=".part", delete=False) as tmp:
            partial = Path(tmp.name)
        try:
            with (
                urlopen(f"{BUCKET}/{name}/{name}.tif", timeout=90) as src,
                partial.open("wb") as dst,
            ):
                shutil.copyfileobj(src, dst)
                expected = src.headers.get("Content-Length")
                if expected and dst.tell() != int(expected):
                    raise OSError("Incomplete DEM download")
            partial.replace(target)
        finally:
            partial.unlink(missing_ok=True)
        print(target.name)


if __name__ == "__main__":
    main()
