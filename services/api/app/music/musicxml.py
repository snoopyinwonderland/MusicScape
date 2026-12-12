"""Measures of one part of a MusicXML score: number, pickup, time signature, length.

The note streams in the shape index keep each note's measure (its place in the part, from 1) and
beat, but not the score's time signature, and they lay a pickup bar out as a full one. The score
itself has both. Pure: takes the score's bytes (a .mxl archive or plain MusicXML); reading the file
is up to the caller.
"""

import io
import xml.etree.ElementTree as ET
import zipfile
from dataclasses import dataclass


@dataclass(frozen=True)
class ScoreMeasure:
    number: str  # as printed in the score ("0" for a pickup, sometimes "12a")
    implicit: bool  # a pickup or a split bar, not counted
    time: tuple[int, int] | None  # time signature in force
    length: float  # quarters the measure holds


def score_xml(raw: bytes) -> bytes:
    """The MusicXML document of a .mxl archive (its container names it), or `raw` as it is."""
    if not raw.startswith(b"PK"):
        return raw
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names = z.namelist()
        root = None
        if "META-INF/container.xml" in names:
            container = ET.fromstring(z.read("META-INF/container.xml"))
            found = container.find(".//{*}rootfile")
            root = found.get("full-path") if found is not None else None
        if root is None:
            root = next(
                n for n in names
                if n.endswith((".xml", ".musicxml")) and not n.startswith("META-INF")
            )
        return z.read(root)


def _quarter_time(element: ET.Element) -> tuple[int, int] | None:
    beats, unit = element.findtext("beats"), element.findtext("beat-type")
    try:
        # "3+2" beats add up.
        count = sum(int(b) for b in (beats or "").split("+"))
        return (count, int(unit or "")) if count > 0 else None
    except ValueError:
        return None


def part_measures(xml: bytes, part_id: str) -> list[ScoreMeasure]:
    """Every measure of the part, in order. A measure's length is how far its music reaches
    (notes, rests, forwards and backups across voices), else its time signature's."""
    root = ET.fromstring(xml)
    part = next((p for p in root.iter("part") if p.get("id") == part_id), None)
    if part is None:
        return []
    divisions = 1.0
    time: tuple[int, int] | None = None
    out = []
    for measure in part.findall("measure"):
        pos = reach = 0.0
        for el in measure:
            if el.tag == "attributes":
                divisions = float(el.findtext("divisions") or divisions)
                t = el.find("time")
                if t is not None:
                    time = _quarter_time(t) or time
            elif el.tag == "note":
                if el.find("grace") is not None or el.find("chord") is not None:
                    continue
                pos += float(el.findtext("duration") or 0) / divisions
            elif el.tag == "backup":
                pos -= float(el.findtext("duration") or 0) / divisions
            elif el.tag == "forward":
                pos += float(el.findtext("duration") or 0) / divisions
            reach = max(reach, pos)
        if reach <= 0 and time:
            reach = time[0] * 4 / time[1]
        out.append(ScoreMeasure(
            number=measure.get("number", ""), implicit=measure.get("implicit") == "yes",
            time=time, length=round(reach, 4),
        ))
    return out
