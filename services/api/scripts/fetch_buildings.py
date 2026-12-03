"""Build a local footprint database from MOLIT vectors and/or regional OSM extracts."""

import argparse
import hashlib
import json
import math
import sqlite3
from collections.abc import Iterable, Iterator
from contextlib import closing, contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any
from urllib.parse import urlparse

import httpx

from app.config import Settings

Feature = tuple[str, float, bytes, tuple[float, float, float, float]]


def positive(value: object) -> float | None:
    try:
        number = float(str(value).lower().removesuffix("m").strip())
    except ValueError:
        return None
    return number if math.isfinite(number) and number > 0 else None


def feature(source: str, geom: Any, height: object, floors: object) -> Feature | None:
    meters = positive(height) or 3.2 * (positive(floors) or 0)
    if meters and geom.geom_type in {"Polygon", "MultiPolygon"} and geom.is_valid and geom.area:
        return source, meters, geom.wkb, geom.bounds
    return None


def molit(path: Path, height: str, levels: str) -> Iterator[Feature]:
    import pyogrio
    import shapely
    from pyogrio.raw import read
    from pyproj import Transformer

    info = pyogrio.read_info(path)
    if not info["crs"]:
        raise ValueError("Missing MOLIT CRS")
    columns = sorted({height, levels}.intersection(info["fields"]))
    if not columns:
        raise ValueError(f"Specify --height-field and --levels-field from {list(info['fields'])}")
    project = Transformer.from_crs(info["crs"], "EPSG:4326", always_xy=True)
    offset = 0
    while True:
        meta, _, geometries, values = read(path, columns=columns, skip_features=offset,
                                          max_features=50_000)
        geom = shapely.transform(shapely.from_wkb(geometries), project.transform, interleaved=False)
        fields = dict(zip(meta["fields"], values, strict=True))
        for i, polygon in enumerate(geom):
            if polygon is None:
                continue
            h = fields[height][i] if height in fields else None
            n = fields[levels][i] if levels in fields else None
            if row := feature("molit", polygon, h, n):
                yield row
        if len(geom) < 50_000:
            break
        offset += len(geom)


def osm(path: Path) -> Iterator[Feature]:
    import shapely
    from pyogrio.raw import read

    # GDAL assembles ways and relations (including courtyards). Push the tag filter
    # down to the driver so untagged buildings never enter the geometry array.
    _, _, geometries, fields = read(
        path, layer="multipolygons", columns=["other_tags"], TAGS_FORMAT="JSON",
        where="""building IS NOT NULL AND (other_tags LIKE '%"height"%' OR
                 other_tags LIKE '%"building:levels"%')""",
    )
    for geometry, value in zip(geometries, fields[0], strict=True):
        tags = json.loads(value) if isinstance(value, str) else value
        if geometry is not None and tags:
            row = feature("osm", shapely.from_wkb(geometry), tags.get("height"),
                          tags.get("building:levels"))
            if row:
                yield row


@contextmanager
def local_file(item: str) -> Iterator[Path]:
    if not item.startswith("https://"):
        yield Path(item)
        return
    with TemporaryDirectory() as directory:
        path = Path(directory) / Path(urlparse(item).path).name
        with httpx.stream("GET", item, follow_redirects=True, timeout=120) as response:
            response.raise_for_status()
            with path.open("wb") as dst:
                dst.writelines(response.iter_bytes())
        yield path


def build(database: Path, features: Iterable[Feature]) -> None:
    # Replace a complete snapshot only after both providers have been ingested.
    database.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=database.parent) as directory:
        temporary = Path(directory) / "footprints.sqlite"
        with closing(sqlite3.connect(temporary)) as db:
            db.executescript("""
                CREATE TABLE footprints(id INTEGER PRIMARY KEY, source TEXT, height REAL, geom BLOB,
                                        fingerprint BLOB, UNIQUE(source,fingerprint));
                CREATE VIRTUAL TABLE bounds USING rtree(id, west,east,south,north);
            """)
            for source, height, geom, (w, s, e, n) in features:
                key = hashlib.sha256(geom).digest()
                cursor = db.execute(
                    "INSERT OR IGNORE INTO footprints VALUES(NULL,?,?,?,?)",
                    (source, height, geom, key),
                )
                if cursor.rowcount:
                    db.execute(
                        "INSERT INTO bounds VALUES(?,?,?,?,?)", (cursor.lastrowid, w, e, s, n)
                    )
            if not db.execute("SELECT 1 FROM footprints LIMIT 1").fetchone():
                raise ValueError("No polygons with usable height or levels in the supplied data")
            db.commit()
        temporary.replace(database)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--molit", action="append", default=[], help="GeoJSON, SHP, ZIP path or HTTPS URL"
    )
    parser.add_argument("--height-field", default="높이")
    parser.add_argument("--levels-field", default="지상층수")
    parser.add_argument("--osm", action="append", default=[], help="OSM PBF path or HTTPS URL")
    parser.add_argument("--output", type=Path, default=Settings().buildings_db)
    args = parser.parse_args()
    if not (args.molit or args.osm):
        parser.error("provide at least one --molit or --osm")

    def rows() -> Iterator[Feature]:
        for item in args.molit:
            with local_file(item) as path:
                yield from molit(path, args.height_field, args.levels_field)
        for item in args.osm:
            with local_file(item) as path:
                yield from osm(path)

    build(args.output, rows())


if __name__ == "__main__":
    main()
