import json

import numpy as np
import pytest

from app.pipeline.reference.buildings import add_buildings
from app.pipeline.reference.tiles import TileSampler
from scripts.fetch_dem import tile_names

rasterio = pytest.importorskip("rasterio")
shapely = pytest.importorskip("shapely")


def test_bilinear_nodata_preference_and_projected_tiles(tmp_path):
    from pyproj import Transformer
    from rasterio.transform import from_origin

    preferred = tmp_path / "preferred"
    preferred.mkdir()
    # Centers straddle the origin of Web Mercator; their average is 25 metres.
    with rasterio.open(
        preferred / "metric.tif",
        "w",
        driver="GTiff",
        width=2,
        height=2,
        count=1,
        dtype="float32",
        crs="EPSG:3857",
        transform=from_origin(-100, 100, 100, 100),
        nodata=-9999,
    ) as ds:
        ds.write(np.array([[10, 20], [30, 40]], dtype="float32"), 1)
    with rasterio.open(
        tmp_path / "base.tif",
        "w",
        driver="GTiff",
        width=4,
        height=4,
        count=1,
        dtype="float32",
        crs="EPSG:4326",
        transform=from_origin(-0.02, 0.02, 0.01, 0.01),
        nodata=-9999,
    ) as ds:
        z = np.full((4, 4), 100, dtype="float32")
        z[0, 0] = -9999
        ds.write(z, 1)
    sample = TileSampler([preferred, tmp_path])
    lat = np.array([[0, 0, 0.014, 1]])
    lon = np.array([[0, 0.012, -0.014, 1]])
    np.testing.assert_allclose(sample(lat, lon), [[25, 100, np.nan, np.nan]])
    project = Transformer.from_crs(3857, 4326, always_xy=True)
    x, y = project.transform(50, -50)
    assert sample(np.array([y]), np.array([x]))[0] == pytest.approx(40)
    assert len(sample.datasets) == 2


def test_roof_intersections_and_official_source_priority(tmp_path):
    from shapely.geometry import box, mapping

    from scripts.fetch_buildings import build, feature, molit

    polygon = box(-0.0002, 0.0009, 0.0002, 0.0011)
    path = tmp_path / "official.geojson"
    path.write_text(
        json.dumps(
            {
                "type": "FeatureCollection",
                "features": [
                    {
                        "type": "Feature",
                        "properties": {"height": 0, "floors": 5},
                        "geometry": mapping(polygon),
                    }
                ],
            }
        )
    )
    db = tmp_path / "footprints.sqlite"
    other = feature("osm", polygon, "80 m", 1)
    assert feature("osm", polygon, "unknown", 0) is None
    assert feature("molit", polygon, 22, 5)[1] == 22
    build(db, [*molit(path, "height", "floors"), other])
    terrain = np.zeros(4)
    actual, inside = add_buildings(
        terrain,
        0,
        0,
        np.array([0, 90, 180, 270]),
        1.6,
        lambda lat, lon: np.zeros_like(lat),
        db,
        3000,
    )
    assert not inside
    assert actual[0] == pytest.approx(np.degrees(np.arctan2(16 - 1.6, 100)), abs=0.04)
    np.testing.assert_array_equal(actual[1:], terrain[1:])
    assert not terrain.any()


def test_download_tile_names_cover_intersecting_degrees_only():
    assert tile_names((-1.1, -1, 0, 0)) == [
        "Copernicus_DSM_COG_10_S01_00_W002_00_DEM",
        "Copernicus_DSM_COG_10_S01_00_W001_00_DEM",
    ]

def test_overpass_query_asks_for_measured_buildings_in_the_box():
    from scripts.fetch_buildings import overpass_query

    q = overpass_query((-0.2, 51.45, 0.05, 51.55))
    # Overpass boxes are south, west, north, east.
    assert q.count("(51.45,-0.2,51.55,0.05)") == 4
    assert 'way["building"]["height"]' in q and 'relation["building"]["building:levels"]' in q
    assert "(._;>;)" in q and "[out:xml]" in q
    with pytest.raises(ValueError):
        overpass_query((0.05, 51.45, -0.2, 51.55))


def test_keep_carries_earlier_buildings_into_a_new_snapshot(tmp_path):
    from shapely.geometry import box

    from scripts.fetch_buildings import build, existing, feature

    db = tmp_path / "footprints.sqlite"
    seoul = feature("osm", box(126.97, 37.57, 126.971, 37.571), "30", None)
    london = feature("osm", box(-0.128, 51.50, -0.127, 51.501), None, 4)
    build(db, [seoul])
    kept = list(existing(db))
    assert [row[:3] for row in kept] == [seoul[:3]]
    # The R-tree keeps bounds in single precision.
    assert kept[0][3] == pytest.approx(seoul[3], abs=1e-4)
    build(db, [*kept, london, seoul])  # the same building twice is stored once
    assert sorted(row[1] for row in existing(db)) == [12.8, 30.0]
    assert list(existing(tmp_path / "missing.sqlite")) == []


def test_osm_closed_way_with_levels(tmp_path):
    from scripts.fetch_buildings import osm

    path = tmp_path / "small.osm"
    path.write_text("""<osm version="0.6" generator="fixture">
      <node id="1" lat="37" lon="127"/><node id="2" lat="37.01" lon="127"/>
      <node id="3" lat="37.01" lon="127.01"/>
      <way id="10"><nd ref="1"/><nd ref="2"/><nd ref="3"/><nd ref="1"/>
      <tag k="building" v="yes"/><tag k="building:levels" v="3"/></way>
    </osm>""")
    rows = list(osm(path))
    assert len(rows) == 1 and rows[0][1] == pytest.approx(9.6)
