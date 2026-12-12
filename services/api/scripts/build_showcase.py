"""Build the main page's showcase (docs/GAME_DESIGN.md §13) from the DEM and the shape index.

    uv run python scripts/build_showcase.py --out ../../apps/web/public/showcase

Two static outputs the web reads without the API:
- index.json: opening-screen scenes (a landmark, a heading, the song its ridge plays) and the
  song list.
- songs/<id>.json: where one song's phrases are hidden in the area (event-file format, one bar
  per find).

Songs are a fixed list of public-domain works in the index; viewpoints and name anchors are public
landmarks; other places are grid samples of the map, not anyone's position. Panoramas are cached in
data/expeditions/ (git-ignored) so picking again is quick.
"""

import argparse
import json
import math
import sys
import time
from dataclasses import dataclass
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from plan_expedition import grid  # noqa: E402

from app.config import get_settings  # noqa: E402
from app.expedition import (  # noqa: E402
    Phrase,
    compact_rests,
    heading_scores,
    pick_phrases,
)
from app.music.excerpt import StreamNotes, phrase_staff  # noqa: E402
from app.music.shape_index import ShapeIndex  # noqa: E402
from app.pipeline.reference.dem import DemReferenceProvider, get_dem_provider  # noqa: E402
from app.pipeline.reference.horizon import column_azimuths  # noqa: E402
from app.schemas import CaptureMeta  # noqa: E402
from app.showcase import (  # noqa: E402
    Landmark,
    TimedPhrase,
    describe_place,
    final_fit,
    final_score,
    melody_scorer,
    pick_finds,
    pick_scenes,
    terrain_share,
)
from app.walk import same_points  # noqa: E402

PANORAMA_STEP = 0.5
SAMPLES = 128
LAYER_EDGES_M = [0, 1_500, 5_000, 15_000, 50_000]
# Every phrase: with notes required to rise and fall with the ridge, the opening four alone leave
# almost nothing; the score is checked on screen with the tape laid over the ridge.
PHRASES_PER_SONG = 999
SEOUL_BOX = (37.42, 37.72, 126.80, 127.20)

# (work id in the shape index, file id, Korean title, original title, composer). Public domain only.
# Each stream was checked by its opening notes to carry the tune itself, not an inner voice, the
# bass or a variation (v0.14 replaced the Ode to Joy, Twinkle, Minuet in G, Habanera, Spring,
# Rondo alla Turca and Silent Night streams, and dropped Mary Had a Little Lamb: no melody stream).
SONGS = [
    ("work-dc094e6d951484da", "ode-to-joy", "환희의 송가", "Ode to Joy", "베토벤"),
    ("work-ed2f9ef51fb2010c", "fur-elise", "엘리제를 위하여", "Für Elise", "베토벤"),
    ("work-917217403f4bea0c", "moonlight", "월광 소나타", "Moonlight Sonata", "베토벤"),
    ("work-7bffeb039d826edc", "twinkle", "작은 별 변주곡", "Ah vous dirai-je, maman", "모차르트"),
    ("work-9e32b707f069de4f", "kleine-nachtmusik", "아이네 클라이네 나흐트무지크",
     "Eine kleine Nachtmusik", "모차르트"),
    ("work-4a7416ac1474078d", "alla-turca", "터키 행진곡", "Rondo alla Turca", "모차르트"),
    ("work-b3154231fed5bc7c", "minuet-in-g", "미뉴에트 G장조", "Minuet in G", "바흐 음악 수첩"),
    ("work-00f878ace8acf214", "mountain-king", "산속 마왕의 궁전에서",
     "In the Hall of the Mountain King", "그리그"),
    ("work-5f413cd2a30f84e2", "sugar-plum", "사탕 요정의 춤",
     "Dance of the Sugar Plum Fairy", "차이콥스키"),
    ("work-453cd706acf03d1f", "flower-waltz", "꽃의 왈츠", "Waltz of the Flowers", "차이콥스키"),
    ("work-b812d594385f72ac", "new-world", "신세계 교향곡 2악장",
     "Largo (New World)", "드보르자크"),
    ("work-0b256ead3092ccb0", "humoresque", "유머레스크", "Humoresque", "드보르자크"),
    ("work-b494fd0b9bc4f20e", "habanera", "하바네라", "Habanera (Carmen)", "비제"),
    ("work-fd04d1c6ca07238d", "william-tell", "윌리엄 텔 서곡", "William Tell Overture", "로시니"),
    ("work-14ebfd7f81344933", "radetzky", "라데츠키 행진곡",
     "Radetzky March", "요한 슈트라우스 1세"),
    ("work-725f117ad5db711d", "bridal-chorus", "결혼 행진곡", "Bridal Chorus", "바그너"),
    ("work-827b1f00e7a400f6", "gymnopedie", "짐노페디 1번", "Gymnopédie No.1", "사티"),
    ("work-d231b6086b13f174", "clair-de-lune", "달빛", "Clair de lune", "드뷔시"),
    ("work-088756d4faa2e020", "spring", "사계 중 봄", "The Four Seasons: Spring", "비발디"),
    ("work-87de94eff73748ed", "o-sole-mio", "오 솔레 미오", "'O Sole Mio", "디 카푸아"),
    ("work-699bf0e3de2b6a98", "sorrento", "돌아오라 소렌토로", "Torna a Surriento", "데 쿠르티스"),
    ("work-f58fe6ca6f28fd3c", "funiculi", "푸니쿨리 푸니쿨라", "Funiculì, Funiculà", "덴차"),
    ("work-31c3f9f7fd3b297e", "amazing-grace", "어메이징 그레이스", "Amazing Grace", "미국 찬송가"),
    ("work-ef0900dcd2b749a0", "silent-night", "고요한 밤 거룩한 밤", "Silent Night", "그루버"),
    ("work-16dea73f9766673f", "joy-to-the-world", "기쁘다 구주 오셨네", "Joy to the World", "캐럴"),
    ("work-22460ec590e47572", "grandfathers-clock", "할아버지의 낡은 시계",
     "My Grandfather's Clock", "헨리 클레이 워크"),
    ("work-4c887b9725fb2c6f", "danny-boy", "대니 보이", "Londonderry Air", "아일랜드 민요"),
    ("work-f301f048233d1ca6", "last-rose", "한 떨기 장미꽃",
     "The Last Rose of Summer", "아일랜드 민요"),
    ("work-73d2de4bda718b62", "auld-lang-syne", "석별의 정", "Auld Lang Syne", "스코틀랜드 민요"),
    ("work-194a8134b0de09ac", "annie-laurie", "애니 로리", "Annie Laurie", "스코틀랜드 민요"),
    ("work-0acf7e07e460ac53", "scarborough-fair", "스카보로 페어", "Scarborough Fair", "영국 민요"),
    ("work-37e4fbd38f50c5d1", "home-sweet-home", "즐거운 나의 집", "Home Sweet Home", "비숍"),
    ("work-e9210c9ded0ea25f", "swanee-river", "스와니 강", "Old Folks at Home", "포스터"),
    ("work-44675eb1db2919b5", "oh-susanna", "오 수재너", "Oh! Susanna", "포스터"),
    # v0.13: the stream carrying the well-known tune, checked by its opening notes.
    ("work-7bf2d875c5b6b64b", "swan-lake", "백조의 호수", "Swan Lake: Scene", "차이콥스키"),
    ("work-51e76952a8736f4d", "blue-danube", "아름답고 푸른 도나우",
     "An der schönen blauen Donau", "요한 슈트라우스 2세"),
    ("work-4f7a0be11249a579", "hungarian-dance", "헝가리 무곡 5번", "Hungarian Dance No.5",
     "브람스"),
    ("work-257505e6cc80f632", "can-can", "천국과 지옥 (캉캉)", "Orphée aux enfers: Galop",
     "오펜바흐"),
    ("work-1e994b8a5cba3e53", "air-on-g", "G선상의 아리아", "Air on the G String", "바흐"),
    ("work-eb8e5d47349296d6", "nocturne", "녹턴 Op.9 2번", "Nocturne Op.9 No.2", "쇼팽"),
    ("work-7237c0f363f12995", "donna-mobile", "여자의 마음", "La donna è mobile", "베르디"),
    ("work-20cc79ff9158b4d0", "pomp", "위풍당당 행진곡 1번", "Pomp and Circumstance No.1", "엘가"),
    ("work-c1581395522829ff", "csardas", "차르다시", "Csárdás", "몬티"),
    ("work-c7da486cf10abfcf", "ave-maria", "아베 마리아", "Ave Maria D.839", "슈베르트"),
    ("work-b9066ebcf1b967a3", "barcarolle", "뱃노래", "Barcarolle (Hoffmann)", "오펜바흐"),
    ("work-43e15560437979cf", "marseillaise", "라 마르세예즈", "La Marseillaise", "루제 드 릴"),
    ("work-0c252d90388fab72", "rule-britannia", "룰 브리타니아", "Rule, Britannia!", "안"),
    ("work-c3f6eb738657e1eb", "home-on-the-range", "언덕 위의 집", "Home on the Range",
     "미국 민요"),
]

# Public landmarks. `view=True`: an opening-screen viewpoint; all of them name nearby places.
# Coordinates are approximate (±200 m), enough for "near X" and a summit's view.
LANDMARKS = [
    Landmark("북한산 백운대", 37.6588, 126.9779, True),
    Landmark("도봉산 자운봉", 37.6990, 127.0154, True),
    Landmark("수락산 정상", 37.6978, 127.0815, True),
    Landmark("불암산 정상", 37.6545, 127.0907, True),
    Landmark("북악산 백악마루", 37.5937, 126.9727, True),
    Landmark("인왕산 정상", 37.5850, 126.9577, True),
    Landmark("안산 봉수대", 37.5760, 126.9435, True),
    Landmark("낙산공원", 37.5806, 127.0076, True),
    Landmark("남산 팔각정", 37.5512, 126.9882, True),
    Landmark("응봉산", 37.5505, 127.0300, True),
    Landmark("용마산 정상", 37.5737, 127.0931, True),
    Landmark("아차산", 37.5600, 127.1035, True),
    Landmark("하늘공원", 37.5683, 126.8853, True),
    Landmark("개화산", 37.5783, 126.8063, True),
    Landmark("관악산 연주대", 37.4449, 126.9636, True),
    Landmark("청계산 매봉", 37.4396, 127.0484, True),
    Landmark("남한산성 수어장대", 37.4786, 127.1810, True),
    Landmark("광화문", 37.5759, 126.9769),
    Landmark("서울역", 37.5547, 126.9707),
    Landmark("용산역", 37.5298, 126.9648),
    Landmark("여의도공원", 37.5257, 126.9224),
    Landmark("홍대입구역", 37.5572, 126.9245),
    Landmark("연신내역", 37.6190, 126.9210),
    Landmark("월드컵경기장", 37.5683, 126.8972),
    Landmark("목동", 37.5267, 126.8750),
    Landmark("김포공항", 37.5586, 126.7944),
    Landmark("고척스카이돔", 37.4982, 126.8671),
    Landmark("구로디지털단지역", 37.4853, 126.9015),
    Landmark("신림역", 37.4842, 126.9297),
    Landmark("서울대", 37.4602, 126.9520),
    Landmark("사당역", 37.4765, 126.9816),
    Landmark("강남역", 37.4979, 127.0276),
    Landmark("수서역", 37.4873, 127.1018),
    Landmark("롯데월드", 37.5111, 127.0982),
    Landmark("올림픽공원", 37.5207, 127.1215),
    Landmark("천호역", 37.5386, 127.1237),
    Landmark("건대입구역", 37.5404, 127.0692),
    Landmark("서울숲", 37.5444, 127.0374),
    Landmark("동대문", 37.5711, 127.0095),
    Landmark("청량리역", 37.5803, 127.0472),
    Landmark("미아사거리역", 37.6131, 127.0300),
    Landmark("노원역", 37.6551, 127.0613),
    Landmark("이태원", 37.5345, 126.9946),
    Landmark("보라매공원", 37.4930, 126.9190),
    Landmark("선유도공원", 37.5430, 126.8990),
    Landmark("반포한강공원", 37.5100, 126.9960),
    Landmark("뚝섬한강공원", 37.5296, 127.0700),
    Landmark("양재역", 37.4842, 127.0346),
    Landmark("대모산", 37.4740, 127.0780),
    Landmark("우면산", 37.4680, 127.0140),
    Landmark("고덕역", 37.5550, 127.1540),
    Landmark("망우역", 37.5995, 127.0920),
    Landmark("성북동", 37.5890, 127.0067),
    Landmark("평창동", 37.6110, 126.9700),
    Landmark("진관사", 37.6385, 126.9430),
    Landmark("우이동", 37.6630, 127.0120),
    Landmark("방화역", 37.5775, 126.8127),
    Landmark("개봉역", 37.4946, 126.8586),
    # Around Seoul, inside the default box.
    Landmark("행주산성", 37.5987, 126.8243),
    Landmark("고양 화정역", 37.6345, 126.8326),
    Landmark("고양 원당역", 37.6532, 126.8429),
    Landmark("고양 삼송역", 37.6531, 126.8955),
    Landmark("고양 지축역", 37.6480, 126.9139),
    Landmark("의정부 장암역", 37.7000, 127.0533),
    Landmark("구리역", 37.6030, 127.1435),
    Landmark("하남 미사역", 37.5630, 127.1930),
    Landmark("성남 모란역", 37.4320, 127.1290),
    Landmark("과천 정부청사역", 37.4265, 126.9895),
    Landmark("광명 철산역", 37.4761, 126.8680),
    Landmark("부천역", 37.4840, 126.7827),
    Landmark("김포 고촌", 37.6010, 126.7700),
    Landmark("광명역", 37.4166, 126.8848),
    Landmark("석수역", 37.4351, 126.9022),
    Landmark("인덕원역", 37.4016, 126.9767),
    Landmark("오류동역", 37.4945, 126.8448),
    Landmark("청계산입구역", 37.4486, 127.0560),
    Landmark("복정역", 37.4709, 127.1266),
    Landmark("갈매역", 37.6337, 127.1149),
    Landmark("남양주 별내역", 37.6421, 127.1273),
    Landmark("남양주 퇴계원", 37.6480, 127.1440),
    Landmark("남양주 진접", 37.7210, 127.1890),
    Landmark("남양주 덕소역", 37.5870, 127.2088),
    Landmark("고양 대곡역", 37.6317, 126.8113),
    Landmark("고양 식사동", 37.6760, 126.8090),
    Landmark("고양 벽제", 37.7050, 126.8800),
    Landmark("양주 송추", 37.7250, 126.9800),
    Landmark("북한산 효자동", 37.6780, 126.9370),
]


@dataclass(frozen=True)
class Song:
    id: str
    ko: str
    title: str
    composer: str
    license: str
    pitches: np.ndarray
    onsets: np.ndarray
    durations: np.ndarray
    phrases: list[Phrase]
    # The stream's notes with their measures, for bar lines and the time signature on the staff.
    stream: StreamNotes | None = None


PICKED = Path(__file__).with_name("showcase_songs.json")


def song_list() -> list[tuple[str, str, str, str, str]]:
    """The hand-picked SONGS, then those chosen by pick_showcase_songs.py (if it has been run)."""
    picked = json.loads(PICKED.read_text(encoding="utf-8")) if PICKED.exists() else []
    return SONGS + [(p["stream"], p["id"], p["ko"], p["title"], p["composer"]) for p in picked]


def load_songs(index: ShapeIndex, per_song: int = PHRASES_PER_SONG) -> list[Song]:
    by_work = {str(s["id"]): i for i, s in enumerate(index.streams)}
    songs = []
    for work, slug, ko, title, composer in song_list():
        stream = by_work.get(work)
        if stream is None:
            print(f"  skip {ko}: {work} is not in this index")
            continue
        notes = index.stream_notes(stream)
        rows = index.windows[index.windows[:, 0] == stream][:, 1:]
        phrases = pick_phrases(rows, notes.pitches)[:per_song]
        if not phrases:
            continue
        songs.append(Song(
            slug, ko, title, composer, str(index.streams[stream]["license"]),
            notes.pitches.astype(float), notes.onsets.astype(float), notes.durations.astype(float),
            phrases, notes,
        ))
    return songs


def panoramas(
    provider: DemReferenceProvider, points: list[tuple[float, float]], eye: float, cache: Path
) -> np.ndarray:
    latlon = np.round(np.array(points), 5)
    if cache.exists():
        saved = np.load(cache)
        if same_points(saved["latlon"], latlon) and float(saved["eye"]) == eye:
            print(f"panoramas from {cache}")
            return np.asarray(saved["angles"])
    bearings = np.arange(0, 360, PANORAMA_STEP)
    out = np.full((len(points), bearings.size), np.nan)
    t0 = time.time()
    for i, (lat, lon) in enumerate(points):
        profile = provider.horizon_profile(CaptureMeta(lat=lat, lon=lon), bearings, eye)
        if profile.angles is not None:
            out[i] = profile.angles
        if (i + 1) % 100 == 0:
            print(f"  {i + 1}/{len(points)} panoramas, {time.time() - t0:.0f}s", flush=True)
    cache.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(cache, latlon=latlon, eye=eye, angles=out)
    return out


def rounded(values: np.ndarray, digits: int = 2) -> list[float | None]:
    return [None if not math.isfinite(v) else round(float(v), digits) for v in values]


def timed_phrase(song: Song, j: int) -> TimedPhrase:
    """Phrase j in time, rests closed up: what the strip on screen shows."""
    phrase = song.phrases[j]
    s, e = phrase.start, phrase.start + phrase.length
    onsets = compact_rests(song.onsets[s:e], song.durations[s:e])
    return TimedPhrase(song.pitches[s:e], onsets, song.durations[s:e])


def bar(song: Song, j: int, place: dict) -> dict:
    phrase = song.phrases[j]
    s, e = phrase.start, phrase.start + phrase.length
    onsets = compact_rests(song.onsets[s:e], song.durations[s:e])
    lengths = song.durations[s:e]
    notes = [
        [int(song.pitches[s + k]), round(float(onsets[k]), 3), round(float(lengths[k]), 3)]
        for k in range(e - s)
    ]
    out = {"index": j, "start": s, "length": phrase.length, "notes": notes, "required": True,
           "places": [place]}
    # Estimated from the stream; scripts/add_bar_staff.py then reads the score's own bars.
    if song.stream is not None:
        out["staff"] = phrase_staff(song.stream, s, e - 1)
    # Notes that go against this place's ridge on both sides: drawn in a dotted ring, not played.
    if place.get("ridge"):
        settings = get_settings()
        ridge = np.array([np.nan if v is None else v for v in place["ridge"]], dtype=float)
        fit = final_fit(timed_phrase(song, j), ridge, settings.min_query_span,
                        settings.min_query_turns)
        if fit is not None and fit[1]:
            out["skip"] = fit[1]
    return out


def scene_place(
    provider: DemReferenceProvider, pid: str, lat: float, lon: float, heading: float, score: float,
    label: str, fov: float, eye: float,
) -> dict | None:
    az = column_azimuths(heading, fov, SAMPLES)
    meta = CaptureMeta(lat=lat, lon=lon, eye_height_m=eye)
    ridge = provider.horizon_profile(meta, az, eye).angles
    layers = provider.horizon_bands(meta, az, LAYER_EDGES_M)
    if ridge is None or layers is None:
        return None
    return {"id": pid, "lat": round(lat, 5), "lon": round(lon, 5), "heading": float(heading),
            "score": round(score, 3), "label": label, "ridge": rounded(ridge),
            "layers": [rounded(row) for row in layers]}


def best_over(table: np.ndarray, axis: int) -> tuple[np.ndarray, np.ndarray]:
    """nanmax and nanargmax without warnings; all-NaN slices give NaN and index 0."""
    filled = np.nan_to_num(table, nan=-np.inf)
    arg = filled.argmax(axis=axis)
    best = filled.max(axis=axis)
    return np.where(np.isfinite(best), best, np.nan), arg


def main() -> None:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("--box", nargs=4, type=float, default=SEOUL_BOX,
                    metavar=("LAT0", "LAT1", "LON0", "LON1"))
    ap.add_argument("--area", default="서울 일대", help="the box's name in the UI")
    ap.add_argument("--step-km", type=float, default=1.0)
    ap.add_argument("--heading-step", type=float, default=5.0)
    ap.add_argument("--fov", type=float, default=60.0)
    ap.add_argument("--eye-height", type=float, default=1.6)
    # Lowest of shape, bends and note-by-note direction (app.showcase.melody_scorer). With a
    # thousand songs the floor can be strict: at 0.9 a 16-note phrase has about one note off the
    # ridge, and 218 songs still find a place (855 at 0.8, where tunes with stray notes got in).
    ap.add_argument("--scene-floor", type=float, default=0.9)
    ap.add_argument("--find-floor", type=float, default=0.9)
    ap.add_argument("--per-viewpoint", type=int, default=2)
    ap.add_argument("--min-terrain", type=float, default=0.8,
                    help="opening scenes: least share of the skyline that is land, not buildings")
    ap.add_argument("--per-song", type=int, default=3)
    ap.add_argument("--scenes", type=int, default=36, help="opening scenes, landmarks first")
    ap.add_argument("--phrases", type=int, default=PHRASES_PER_SONG,
                    help="phrases per song to hide, from the start")
    ap.add_argument("--bpm", type=float, default=80)
    ap.add_argument("--cache", type=Path, default=Path(__file__).resolve().parents[1]
                    / "data" / "expeditions" / "showcase-panoramas.npz")
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()

    settings = get_settings()
    provider = get_dem_provider(settings)
    songs = load_songs(ShapeIndex.load(settings.shape_index_dir), args.phrases)
    owners = [(k, j) for k, song in enumerate(songs) for j in range(len(song.phrases))]
    columns = [[c for c, (kk, _) in enumerate(owners) if kk == k] for k in range(len(songs))]
    scorer = melody_scorer([timed_phrase(songs[k], j) for k, j in owners])
    print(f"{len(songs)} songs, {len(owners)} phrases")

    views = [lm for lm in LANDMARKS if lm.view]
    points = [(lm.lat, lm.lon) for lm in views] + grid(*args.box, args.step_km)
    pano = panoramas(provider, points, args.eye_height, args.cache)
    bearings = np.arange(0, 360, PANORAMA_STEP)

    best = np.full((len(points), len(owners)), np.nan)
    best_heading = np.full_like(best, np.nan)
    headings = np.arange(0, 360, args.heading_step)
    hero = np.full((len(views), headings.size, len(songs)), np.nan)
    hero_phrase = np.zeros(hero.shape, dtype=int)
    for i in range(len(points)):
        if np.isnan(pano[i]).all():
            continue
        _, table = heading_scores(
            pano[i], bearings, scorer, len(owners), args.fov, args.heading_step,
            settings.contour_samples, settings.min_query_span, settings.min_query_turns,
        )
        best[i], rows = best_over(table, axis=0)
        best_heading[i] = headings[rows]
        if i < len(views):
            for k, cols in enumerate(columns):
                hero[i, :, k], which = best_over(table[:, cols], axis=1)
                hero_phrase[i, :, k] = which

    anchors = list(LANDMARKS)
    latlon = np.array(points)
    views_at: dict[tuple[float, float, float, str], dict | None] = {}

    def view_at(lat: float, lon: float, heading: float, label: str) -> dict | None:
        """The scene as published (its own ridge and layers), computed once."""
        key = (lat, lon, heading, label)
        if key not in views_at:
            views_at[key] = scene_place(provider, "", lat, lon, heading, 0.0, label, args.fov,
                                        args.eye_height)
        return views_at[key]

    def shown_score(place: dict | None, song: Song, j: int) -> float | None:
        """Score of the ridge the screen draws (candidates were searched on the panorama)."""
        if place is None:
            return None
        ridge = np.array([np.nan if v is None else v for v in place["ridge"]], dtype=float)
        return final_score(timed_phrase(song, j), ridge, settings.min_query_span,
                           settings.min_query_turns)

    def mountains(place: dict) -> bool:
        """Opening scenes show mountains: not a view a near wall fills."""
        return terrain_share(
            np.array(place["ridge"], dtype=float), np.array(place["layers"], dtype=float)
        ) >= args.min_terrain

    hero_scores: dict[tuple[int, int, int], float] = {}

    def hero_ok(v: int, h: int, k: int) -> bool:
        view = views[v]
        place = view_at(view.lat, view.lon, float(headings[h]), view.name)
        score = shown_score(place, songs[k], int(hero_phrase[v, h, k]))
        if place is None or score is None or score < args.scene_floor or not mountains(place):
            return False
        hero_scores[(v, h, k)] = score
        return True

    scenes = []
    for v, h, k in pick_scenes(hero, headings, args.scene_floor, args.per_viewpoint,
                               accept=hero_ok):
        song, view, j = songs[k], views[v], int(hero_phrase[v, h, k])
        place = dict(view_at(view.lat, view.lon, float(headings[h]), view.name) or {},
                     id=f"s{len(scenes) + 1}", score=round(hero_scores[(v, h, k)], 3))
        scenes.append({"id": place["id"], "viewpoint": view.name, "song": song.id,
                       "bar": bar(song, j, place)})
        print(f"scene {view.name} {headings[h]:.0f}°: {song.ko} phrase {j + 1} "
              f"{place['score']:.3f} (search {hero[v, h, k]:.3f})")

    def finds(k: int) -> list[dict]:
        song, cols = songs[k], columns[k]
        scores: dict[tuple[int, int], float] = {}

        def where(p: int, jj: int) -> dict | None:
            lat, lon = points[p]
            label = views[p].name if p < len(views) else describe_place(lat, lon, anchors)
            return view_at(lat, lon, float(best_heading[p, cols[jj]]), label)

        def find_ok(p: int, jj: int) -> bool:
            score = shown_score(where(p, jj), song, jj)
            if score is None or score < args.find_floor:
                return False
            scores[(p, jj)] = score
            return True

        bars = []
        for p, jj in pick_finds(best[:, cols], latlon, args.find_floor, args.per_song,
                                accept=find_ok):
            place = dict(where(p, jj) or {}, id=f"{song.id}-{len(bars) + 1}",
                         score=round(scores[(p, jj)], 3))
            bars.append(bar(song, jj, place))
        return bars

    out_songs = []
    found: dict[str, list[dict]] = {}
    (args.out / "songs").mkdir(parents=True, exist_ok=True)
    for k, song in enumerate(songs):
        bars = finds(k)
        top = max((b["places"][0]["score"] for b in bars), default=None)
        print(f"{song.ko}: {[(b['index'] + 1, b['places'][0]['score']) for b in bars]}")
        if not bars:
            continue
        found[song.id] = bars
        (args.out / "songs" / f"{song.id}.json").write_text(json.dumps({
            "version": 1, "id": song.id, "title": song.title, "ko": song.ko,
            "artist": song.composer, "composer": song.composer, "license": song.license,
            "bpm": args.bpm, "fov": args.fov, "floor": args.find_floor, "bars": bars,
        }, ensure_ascii=False), encoding="utf-8")
        out_songs.append({"id": song.id, "ko": song.ko, "title": song.title,
                          "composer": song.composer, "finds": len(bars), "best": top})

    # Few landmark views pass a strict score with a short song list; fill the opening screen with
    # each remaining song's best find (a map point, named by the landmark it is near). Only this
    # run's finds: a file left by an earlier run must not put an unlisted song on the screen.
    shown = {s["song"] for s in scenes}
    extra = []
    for song in songs:
        if song.id in shown or song.id not in found:
            continue
        top = max(found[song.id], key=lambda b: b["places"][0]["score"])
        place = top["places"][0]
        if place["score"] < args.scene_floor or not mountains(place):
            continue
        extra.append((place["score"], song, top))
    for score, song, top in sorted(extra, key=lambda e: -e[0])[: max(0, args.scenes - len(scenes))]:
        label = top["places"][0]["label"]
        place = dict(top["places"][0], id=f"s{len(scenes) + 1}")
        scenes.append({"id": place["id"], "song": song.id, "bar": dict(top, places=[place]),
                       "viewpoint": f"{label} 지점" if label.endswith("km") else label})
        print(f"scene {label} {place['heading']:.0f}°: {song.ko} "
              f"phrase {top['index'] + 1} {score:.3f}")

    # A song that no longer passes the floor leaves no stale file behind.
    kept = {f"{s['id']}.json" for s in out_songs}
    for old in (args.out / "songs").glob("*.json"):
        if old.name not in kept:
            old.unlink()
    index = {
        "version": 1, "area": args.area, "bpm": args.bpm, "fov": args.fov,
        "eye_height": args.eye_height, "score": "shape_bends_steps_skips",
        "scenes": scenes, "songs": out_songs,
    }
    (args.out / "index.json").write_text(json.dumps(index, ensure_ascii=False), encoding="utf-8")
    print(f"wrote {args.out}: {len(scenes)} scenes, {len(out_songs)}/{len(songs)} songs")


if __name__ == "__main__":
    main()
