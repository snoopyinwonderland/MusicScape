"""Pick up to N well-known, safely public-domain melodies from the shape index for the showcase.

The hand-picked SONGS in build_showcase.py come first. The rest are chosen automatically:

- **Safe:** the index's license field is set by uploaders and is not proof (it lists composers who
  are still in copyright). Only composers on COMPOSERS, all of whom died by 1929, are used: their
  works were published before 1930, so they are public domain in the US (where the site is
  hosted), the EU and Korea.
- **Known:** a piece with many arrangements in the index is one people play, so titles are ranked
  by how many streams share their title.
- **The usual tune:** among a title's streams, the one whose opening is most like the others'
  (the medoid of the first windows), so the familiar version is used rather than a variation.

Writes scripts/showcase_songs.json, read by build_showcase.load_songs.

  uv run python scripts/pick_showcase_songs.py --count 1000
"""

import argparse
import json
import re
import sys
import unicodedata
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.config import get_settings  # noqa: E402
from app.music.shape_index import ShapeIndex  # noqa: E402

OUT = Path(__file__).with_name("showcase_songs.json")
DEATH_CUTOFF = 1929
MIN_NOTES = 24
MIN_ROLE = 0.8


@dataclass(frozen=True)
class Composer:
    pattern: str  # regex on lower-cased "title artist" text
    ko: str
    died: int
    # 1: household names; 3: polyphony, where one voice taken alone is not a tune people know.
    # Among pieces with few arrangements, lower tiers come first.
    tier: int = 2


COMPOSERS = [
    Composer(r"\b(j\.? ?s\.?|johann sebastian|joh\. seb\.)? ?bach\b", "바흐", 1750, 1),
    Composer(r"\bmozart\b", "모차르트", 1791, 1),
    Composer(r"\bbeethoven\b", "베토벤", 1827, 1),
    Composer(r"\bchopin\b", "쇼팽", 1849, 1),
    Composer(r"\bt[sc]?ch?ai?[kc]ovs?k[iy]|\btchaikowsky\b|\bчайков", "차이콥스키", 1893, 1),
    Composer(r"\bh[aä]e?ndel\b", "헨델", 1759, 1),
    Composer(r"\bvivaldi\b", "비발디", 1741, 1),
    Composer(r"\bschubert\b", "슈베르트", 1828, 1),
    Composer(r"\bbrahms\b", "브람스", 1897, 1),
    Composer(r"\bdvo[rř][aá]k\b", "드보르자크", 1904, 1),
    Composer(r"\bgrieg\b", "그리그", 1907, 1),
    Composer(r"\bdebussy\b", "드뷔시", 1918, 1),
    Composer(r"\bverdi\b", "베르디", 1901, 1),
    Composer(r"\bpuccini\b", "푸치니", 1924, 1),
    Composer(r"\bbizet\b", "비제", 1875, 1),
    Composer(r"\bjohann strauss|\bstrauss (ii|jr|sohn)|\bjosef strauss|\bstrauss,? johann",
             "요한 슈트라우스", 1899, 1),
    Composer(r"\bmendelssohn\b", "멘델스존", 1847, 1),
    Composer(r"\bschumann\b", "슈만", 1856, 1),
    Composer(r"\bhaydn\b", "하이든", 1809, 1),
    Composer(r"\bliszt\b", "리스트", 1886, 1),
    Composer(r"\brossini\b", "로시니", 1868, 1),
    Composer(r"\bwagner\b", "바그너", 1883, 1),
    Composer(r"\bpachelbel\b", "파헬벨", 1706, 1),
    Composer(r"\bsatie\b", "사티", 1925, 1),
    Composer(r"\bsaint[- ]sa[eë]ns\b", "생상스", 1921, 1),
    Composer(r"\boffenbach\b", "오펜바흐", 1880, 1),
    Composer(r"\bpurcell\b", "퍼셀", 1695),
    Composer(r"\btelemann\b", "텔레만", 1767),
    Composer(r"\bscarlatti\b", "스카를라티", 1757),
    Composer(r"\bcorelli\b", "코렐리", 1713),
    Composer(r"\bgluck\b", "글루크", 1787),
    Composer(r"\bboccherini\b", "보케리니", 1805),
    Composer(r"\bpaganini\b", "파가니니", 1840),
    Composer(r"\bweber\b", "베버", 1826),
    Composer(r"\bberlioz\b", "베를리오즈", 1869),
    Composer(r"\bgounod\b", "구노", 1893),
    Composer(r"\bmassenet\b", "마스네", 1912),
    Composer(r"\bdelibes\b", "들리브", 1891),
    Composer(r"\bm[ou]u?ss?org?sk[iy]\b", "무소르그스키", 1881),
    Composer(r"\brimsky[- ]korsakov", "림스키코르사코프", 1908),
    Composer(r"\bborodin\b", "보로딘", 1887),
    Composer(r"\bglinka\b", "글린카", 1857),
    Composer(r"\bsmetana\b", "스메타나", 1884),
    Composer(r"\bmahler\b", "말러", 1911),
    Composer(r"\bbruckner\b", "브루크너", 1896),
    Composer(r"\bfranck\b", "프랑크", 1890),
    Composer(r"\bfaur[eé]\b", "포레", 1924),
    Composer(r"\balb[eé]niz\b", "알베니스", 1909),
    Composer(r"\bgranados\b", "그라나도스", 1916),
    Composer(r"\bsarasate\b", "사라사테", 1908),
    Composer(r"\bjoplin\b", "조플린", 1917),
    Composer(r"\bsousa\b", "수자", 1932 - 3),  # marches all published before 1930
    Composer(r"\bstephen (c\. )?foster\b|\bs\. ?c\. ?foster\b", "포스터", 1864),
    Composer(r"\blowell mason\b", "로웰 메이슨", 1872),
    Composer(r"\bgruber\b", "그루버", 1863),
    Composer(r"\bleontovych\b|\bleontovich\b", "레온토비치", 1921),
    Composer(r"\badolphe adam\b|\badam, adolphe\b", "아당", 1856),
    Composer(r"\bclementi\b", "클레멘티", 1832),
    Composer(r"\bburgm[uü]e?ller\b", "부르크뮐러", 1874),
    Composer(r"\bhumperdinck\b", "훔퍼딩크", 1921),
    Composer(r"\bleoncavallo\b", "레온카발로", 1919),
    Composer(r"\bwaldteufel\b", "발트토이펠", 1915),
    Composer(r"\bivanovici\b", "이바노비치", 1902),
    Composer(r"\bsupp[eé]\b", "주페", 1895),
    Composer(r"\bponchielli\b", "폰키엘리", 1886),
    Composer(r"\bsullivan\b", "설리번", 1900),
    Composer(r"\bgershwin\b", "", 0),  # never: listed so it can't fall through to another name
    Composer(r"\bdonizetti\b", "도니체티", 1848),
    Composer(r"\bbellini\b", "벨리니", 1835),
    Composer(r"\bmonteverdi\b", "몬테베르디", 1643, 3),
    Composer(r"\bpalestrina\b", "팔레스트리나", 1594, 3),
    Composer(r"\bbyrd\b", "버드", 1623, 3),
    Composer(r"\btallis\b", "탤리스", 1585, 3),
    Composer(r"\bdowland\b", "다울랜드", 1626, 3),
    Composer(r"\bcouperin\b", "쿠프랭", 1733, 3),
    Composer(r"\brameau\b", "라모", 1764),
    Composer(r"\blully\b", "륄리", 1687, 3),
    Composer(r"\bcarulli\b", "카룰리", 1841),
    Composer(r"\bsor\b", "소르", 1839),
    Composer(r"\btarr[eé]ga\b", "타레가", 1909),
    Composer(r"\bgiuliani\b", "줄리아니", 1829),
    Composer(r"\bfield\b, john|\bjohn field\b", "존 필드", 1837),
    Composer(r"\bmacdowell\b", "맥도웰", 1908),
    Composer(r"\bscriabin\b|\bskryabin\b", "스크랴빈", 1915),
    Composer(r"\blyadov\b|\bliadov\b", "랴도프", 1914),
    Composer(r"\bcui\b", "퀴", 1918),
    Composer(r"\barensky\b", "아렌스키", 1906),
    Composer(r"\bgrainger\b", "", 0),
    Composer(r"\bsibelius\b", "", 0),
    Composer(r"\bravel\b", "", 0),
    Composer(r"\brachmanin", "", 0),
    Composer(r"\bshostakovich|\bschostakowitsch", "", 0),
    Composer(r"\bprokofiev|\bprokofieff", "", 0),
    Composer(r"\bstravinsk", "", 0),
    Composer(r"\bbart[oó]k\b", "", 0),
    Composer(r"\bkhachaturian\b", "", 0),
    Composer(r"\bholst\b", "", 0),
    Composer(r"\belgar\b", "", 0),
    Composer(r"\bstrauss\b", "", 0),  # plain "Strauss" may be Richard (died 1949)
]
# Titles never used: modern pieces under an old name, and teaching material rather than songs.
EXCLUDE_TITLE = re.compile(
    # K.331: the hand-picked Rondo alla Turca; other uploads title first-movement variations so.
    r"k\.? ?331|adagio in g minor|albinoni|exercise|lesson|method|manual|harmony|studien|scales?\b|"
    r"solfeg|vocalise|warm[- ]?up|sight[- ]?reading|cadenza|fingering"
)


def composer_of(text: str) -> Composer | None:
    """The first COMPOSERS entry whose pattern occurs in `text` (any case)."""
    low = unicodedata.normalize("NFC", text).lower()
    for c in COMPOSERS:
        if re.search(c.pattern, low):
            return c
    return None


def is_public(c: Composer | None) -> bool:
    return c is not None and 0 < c.died <= DEATH_CUTOFF


def medoid(vectors: np.ndarray, roles: np.ndarray) -> int:
    """Row most correlated with the others (opening vectors are z-normalized); ties → role."""
    if len(vectors) == 1:
        return 0
    v = vectors.astype(np.float64)
    sims = v @ v.T
    total = sims.sum(axis=1) - np.diag(sims)
    best = total.max()
    near = np.flatnonzero(total >= best - 1e-9)
    return int(near[np.argmax(roles[near])])


def by_composer(members: list[int], found: list[Composer | None]) -> dict[Composer, list[int]]:
    """Split one title's streams by composer: a common title ("Ave Maria", "Minuet") is many
    works. Streams naming no listed composer (arrangers) join the title's only composer, and
    are dropped when it has several. Any never-public composer among a single-composer title's
    arrangers is kept as its own entry so the caller can reject it."""
    named = {c for c in found if c is not None}
    out: dict[Composer, list[int]] = defaultdict(list)
    for i, c in zip(members, found, strict=True):
        if c is not None:
            out[c].append(i)
        elif len(named) == 1:
            out[next(iter(named))].append(i)
    return dict(out)


SAME_STEPS = 8


def opening_steps(pitches: np.ndarray, n: int = SAME_STEPS) -> tuple[int, ...]:
    """The first `n` intervals with repeated notes folded: the same tune in any key, whether an
    arrangement splits a long note or not. (Shape vectors are no test: unrelated openings
    correlate above 0.9.)"""
    p = np.asarray(pitches, dtype=int)
    p = p[np.concatenate([[True], np.diff(p) != 0])] if len(p) else p
    return tuple(int(d) for d in np.diff(p)[:n])


STRONG_ARRANGEMENTS = 3


def rank_key(
    arrangements: int, tier: int, role: float, key: str
) -> tuple[int, int, int, float, str]:
    """Sort key, smallest first. Pieces arranged STRONG_ARRANGEMENTS times or more are known
    whoever wrote them and go first by count; below that a household name beats a count of 2."""
    strong = arrangements >= STRONG_ARRANGEMENTS
    return (0 if strong else 1, 0 if strong else tier, -arrangements, -role, key)


def clean_title(title: str) -> str:
    """Drop a leading "Surname Given Names 5 6 " some uploads put before the title."""
    title = " ".join(title.split())
    m = re.match(r"^[A-Z][\w'.-]+ (?:[\w'.-]+ ){0,3}\d+ \d+ (.+)$", title)
    return m.group(1) if m else title


def slugify(text: str, taken: set[str]) -> str:
    base = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    base = re.sub(r"[^a-z0-9]+", "-", base).strip("-")[:48].strip("-") or "song"
    slug, n = base, 2
    while slug in taken:
        slug, n = f"{base}-{n}", n + 1
    taken.add(slug)
    return slug


@dataclass(frozen=True)
class Pick:
    stream: str
    id: str
    ko: str
    title: str
    composer: str
    arrangements: int


def pick(index: ShapeIndex, count: int, fixed: list[tuple[str, str]]) -> list[Pick]:
    """`fixed`: (stream id, slug) already chosen by hand; their titles are skipped."""
    streams = index.streams
    by_id = {str(s["id"]): i for i, s in enumerate(streams)}
    fixed_titles = {str(streams[by_id[w]]["title_key"]) for w, _ in fixed if w in by_id}
    taken = {slug for _, slug in fixed}

    # First window of each stream: the opening's shape vector.
    order = np.lexsort((index.windows[:, 1], index.windows[:, 0]))
    first_rows: dict[int, int] = {}
    for row in order:
        first_rows.setdefault(int(index.windows[row, 0]), int(row))

    groups: dict[str, list[int]] = defaultdict(list)
    for i, s in enumerate(streams):
        key = str(s.get("title_key") or "")
        if len(key) >= 4 and key not in fixed_titles and not EXCLUDE_TITLE.search(key):
            groups[key].append(i)

    def opening(i: int) -> np.ndarray:
        return np.asarray(index.vectors[first_rows[i]], dtype=np.float32)

    candidates: list[tuple[tuple[int, int, int, float, str], Composer, int]] = []
    for key, members in groups.items():
        found = [composer_of(f"{streams[i]['title']} {streams[i]['artist']}") for i in members]
        for composer, own in by_composer(members, found).items():
            if not is_public(composer):
                continue
            usable = [
                i for i in own
                if i in first_rows
                and float(streams[i].get("role") or 0) >= MIN_ROLE
                and int(index.offsets[i + 1] - index.offsets[i]) >= MIN_NOTES
            ]
            if not usable:
                continue
            roles = np.array([float(streams[i].get("role") or 0) for i in usable])
            vecs = np.stack([opening(i) for i in usable])
            chosen = usable[medoid(vecs, roles)]
            candidates.append(
                (rank_key(len(own), composer.tier, float(roles.max()), key), composer, chosen)
            )

    candidates.sort(key=lambda c: c[0])
    # One tune once: the same melody under another title (Stille Nacht / Silent Night, the Ode to
    # Joy as a hymn) has the same opening.
    def steps(i: int) -> tuple[int, ...]:
        return opening_steps(index.stream_notes(i).pitches)

    seen = {steps(by_id[w]) for w, _ in fixed if w in by_id}
    picks = []
    for rank, composer, chosen in candidates:
        if len(picks) >= count - len(fixed):
            break
        tune = steps(chosen)
        if len(tune) < SAME_STEPS or tune in seen:
            continue
        seen.add(tune)
        arrangements = -rank[2]
        s = streams[chosen]
        title = clean_title(str(s["title"]))
        picks.append(Pick(str(s["id"]), slugify(title, taken), title, title, composer.ko,
                          arrangements))
    return picks


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--count", type=int, default=1000, help="songs in all, hand-picked included")
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()

    from build_showcase import SONGS  # noqa: PLC0415 (a sibling script)

    index = ShapeIndex.load(get_settings().shape_index_dir)
    picks = pick(index, args.count, [(w, slug) for w, slug, *_ in SONGS])
    args.out.write_text(json.dumps(
        [p.__dict__ for p in picks], ensure_ascii=False, indent=0
    ) + "\n", encoding="utf-8")
    tail = picks[-1].arrangements if picks else 0
    print(f"wrote {args.out}: {len(picks)} songs (+{len(SONGS)} by hand), "
          f"arrangements {picks[0].arrangements if picks else 0}..{tail}")


if __name__ == "__main__":
    main()
