import test from "node:test";
import assert from "node:assert/strict";
import {
  barExcerpt, barKey, barMeiOptions, barNoteAt, compassName, nextViewpoint, parseShowcase, parseSongFinds, searchSongs, songFromUrl, songShelf, songUrl, STEADY_BEAT, steadyBar, turnAround,
} from "../src/lib/showcase.ts";
import { angleMapper, ridgeSlots } from "../src/lib/inkScene.ts";
import { barEvents } from "../src/lib/expedition.ts";
import { excerptToMei } from "../src/lib/mei.ts";
import { readdirSync, readFileSync } from "node:fs";

const scene = (id, viewpoint) => ({ id, viewpoint, song: id, bar: { index: 0, start: 0, length: 1, notes: [], required: true, places: [] } });
const scenes = [scene("a", "인왕산"), scene("b", "남산"), scene("c", "인왕산"), scene("d", "관악산")];
const songs = [
  { id: "fur-elise", ko: "엘리제를 위하여", title: "Für Elise", composer: "베토벤", finds: 3, best: 0.9 },
  { id: "twinkle", ko: "작은 별 변주곡", title: "Ah vous dirai-je, maman", composer: "모차르트", finds: 2, best: 0.88 },
];

test("compass names cover the circle", () => {
  assert.deepEqual([0, 44, 46, 90, 180, 225, 270, 337, 359, -10].map((b) => compassName(b)),
    ["북", "북동", "북동", "동", "남", "남서", "서", "북서", "북", "북"]);
});

test("turning around stays at the viewpoint; walking on visits the next one", () => {
  assert.equal(turnAround(scenes, 0), 2);
  assert.equal(turnAround(scenes, 2), 0);
  assert.equal(turnAround(scenes, 1), 1); // only one heading at 남산
  assert.equal(nextViewpoint(scenes, 0), 1);
  assert.equal(nextViewpoint(scenes, 2), 1); // from 인왕산's second scene too
  assert.equal(nextViewpoint(scenes, 3), 0); // wraps
});

test("songs are found by Korean or original title or composer, spaces ignored", () => {
  assert.deepEqual(searchSongs(songs, "엘리 제").map((s) => s.id), ["fur-elise"]);
  assert.deepEqual(searchSongs(songs, "mozart").map((s) => s.id), ["twinkle"], "the composer's English name too");
  assert.deepEqual(searchSongs(songs, "chopin").map((s) => s.id), []);
  assert.deepEqual(searchSongs(songs, "모차르트").map((s) => s.id), ["twinkle"]);
  assert.deepEqual(searchSongs(songs, "maman").map((s) => s.id), ["twinkle"]);
  assert.equal(searchSongs(songs, "  ").length, 2);
  const many = Array.from({ length: 100 }, (_, i) => ({ ...songs[i % 2], id: `s${i}` }));
  const shelf = songShelf(many, "모차르트", 10);
  assert.equal(shelf.shown.length, 10);
  assert.equal(shelf.total, 50);
  assert.deepEqual(songShelf(songs, "", 10).shown.map((s) => s.id), ["fur-elise", "twinkle"]);
});

test("a song link carries only the song", () => {
  const url = songUrl("https://example.test/MusicScape/?api=x#top", "twinkle");
  assert.equal(url, "https://example.test/MusicScape/?song=twinkle");
  assert.equal(songFromUrl("?song=twinkle", songs), "twinkle");
  assert.equal(songFromUrl("?song=unknown", songs), null);
});

test("tape over the ridge: higher notes sit higher, centred on the ridge", () => {
  const rect = { x: 0, y: 0, w: 400, h: 200 };
  const ridge = [0, 1, 2, 1, 0];
  const y = angleMapper(ridge, rect);
  const bar = { index: 0, start: 0, length: 3, required: true, places: [], notes: [[60, 0, 1], [67, 1, 2], [60, 3, 1]] };
  const slots = ridgeSlots(bar, rect, ridge, y, 1.5 / 4);
  assert.ok(slots[1].y < slots[0].y);
  assert.equal(slots[0].y, slots[2].y);
  assert.deepEqual(slots.map((s) => s.active), [false, true, false]);
  assert.ok(Math.abs(slots[1].w - 2 * slots[0].w) < 3); // note value across, whole width = whole phrase
  const centre = (s) => s.y + s.h / 2;
  const mean = slots.reduce((a, s) => a + centre(s), 0) / 3;
  const ridgeMean = [1 / 8, 1 / 2, 7 / 8].reduce((a, c) => a + y(c * 4 <= 2 ? c * 4 : 4 - c * 4), 0) / 3;
  assert.ok(Math.abs(mean - ridgeMean) < 0.5);
});

test("a stray note stays on the tape and staff but sits out", () => {
  const rect = { x: 0, y: 0, w: 400, h: 200 };
  const ridge = [0, 1, 2, 1, 0];
  const y = angleMapper(ridge, rect);
  const bar = { index: 0, start: 0, length: 3, required: true, places: [], skip: [1],
    notes: [[60, 0, 1], [67, 1, 2], [60, 3, 1]] };
  const slots = ridgeSlots(bar, rect, ridge, y, 1.5 / 4);
  assert.deepEqual(slots.map((s) => s.skipped), [false, true, false]);
  assert.deepEqual(slots.map((s) => s.active), [false, false, false]); // its time is a rest
  assert.equal(barNoteAt(bar, 1.5 / 4), null);
  assert.equal(barNoteAt(bar, 0.1), 0);
  // Played: the other notes at their own times, so the rest falls where it was.
  assert.deepEqual(barEvents(bar).map((e) => [e.midi, e.start]), [[60, 0], [60, 3]]);
  assert.equal(barEvents({ ...bar, skip: undefined }).length, 3);
});

test("files are checked before use", () => {
  assert.equal(parseShowcase({ version: 2, scenes: [], songs: [] }), null);
  assert.ok(parseShowcase({ version: 1, area: "서울", bpm: 80, fov: 60, scenes, songs }));
  assert.equal(parseSongFinds({ version: 1, bars: [] }), null);
  assert.ok(parseSongFinds({ version: 1, id: "x", ko: "곡", bars: [] }));
});

test("a phrase becomes one open measure on the staff, its sounding note follows the playhead", () => {
  const bar = { index: 3, start: 40, length: 4, required: true, places: [],
    notes: [[67, 0, 1], [69, 1, 0.5], [71, 1.5, 1.5], [72, 3, 1]] };
  const excerpt = barExcerpt(bar);
  assert.deepEqual(excerpt.measures, [{ start: 0, length: 4, pickup: true }]);
  assert.deepEqual(excerpt.notes.map((n) => [n.pitch, n.onset, n.duration, n.measure, n.matched]),
    [[67, 0, 1, 0, true], [69, 1, 0.5, 0, true], [71, 1.5, 1.5, 0, true], [72, 3, 1, 0, true]]);
  const { mei, noteIds } = excerptToMei(excerpt, barKey(bar));
  assert.ok(!mei.includes("meter.count"), "no time signature for a phrase cut from mid-song");
  assert.equal(new Set(noteIds.values()).size, 4);
  assert.deepEqual([null, 0, 0.2, 0.3, 0.5, 0.99].map((p) => barNoteAt(bar, p)), [null, 0, 0, 1, 2, 3]);
});

test("a phrase placed in its song's measures gets bar lines and a time signature, and only its own notes", () => {
  // 6/8, from the second eighth of a bar; a two-quarter rest the played phrase closes to one.
  const bar = { index: 5, start: 128, length: 4, required: true, places: [],
    notes: [[67, 0, 1], [69, 1, 1.5], [71, 3.5, 1], [72, 4.5, 1.5]],
    staff: { meter: [6, 8], at: 0.5, measures: [3, 3, 3], onsets: [0, 1, 4.5, 5.5] } };
  const excerpt = barExcerpt(bar);
  // The first bar starts at the first note (short, like a pickup), the last stops at the last.
  assert.deepEqual(excerpt.measures, [
    { start: 0, length: 2.5, pickup: false }, { start: 2.5, length: 3, pickup: false }, { start: 5.5, length: 1.5, pickup: false }]);
  assert.deepEqual(excerpt.notes.map((n) => [n.onset, n.measure]), [[0, 0], [1, 0], [4.5, 1], [5.5, 2]]);
  const { mei, noteIds } = excerptToMei(excerpt, barKey(bar), barMeiOptions(bar));
  assert.match(mei, /meter.count="6" meter.unit="8"/);
  assert.equal(mei.match(/<measure /g).length, 3);
  const layers = [...mei.matchAll(/<layer n="1">(.*?)<\/layer>/g)].map(([, body]) => body);
  assert.ok(!layers[0].includes("<rest"), "nothing written before the phrase's first note");
  assert.match(layers[1], /^<rest dur="2"\/>/, "the song's rest written out");
  assert.equal(new Set(noteIds.values()).size, 4);
  // Bars carry the score's numbers on from the first, which Verovio prints at the staff's start;
  // a pickup (no number) is numbered 1, 2, … so nothing shows.
  const numbered = { ...bar, staff: { ...bar.staff, number: "17" } };
  assert.deepEqual([...excerptToMei(barExcerpt(numbered), barKey(bar), barMeiOptions(numbered)).mei.matchAll(/<measure n="([^"]*)"/g)].map((m) => m[1]),
    ["17", "18", "19"]);
  assert.deepEqual([...mei.matchAll(/<measure n="([^"]*)"/g)].map((m) => m[1]), ["1", "2", "3"]);
  // A file without `staff` keeps the open measure, with no time signature.
  assert.deepEqual(barMeiOptions({ ...bar, staff: undefined }), { time: null });
  assert.equal(barExcerpt({ ...bar, staff: undefined }).measures.length, 1);
});

test("steadyBar plays every phrase at one pace, rhythm kept", () => {
  const fast = { index: 0, start: 0, length: 4, required: true, places: [],
    notes: [[60, 0, 0.125], [62, 0.125, 0.125], [64, 0.25, 0.25], [65, 0.5, 0.125]], tail: [[67, 0.625, 0.125]] };
  const s = steadyBar(fast);
  assert.deepEqual(s.notes, [[60, 0, 0.5], [62, 0.5, 0.5], [64, 1, 1], [65, 2, 0.5]]);
  assert.deepEqual(s.tail, [[67, 2.5, 0.5]]);
  assert.equal(fast.notes[0][2], 0.125, "the file's bar is left alone");
  const slow = { ...fast, notes: [[60, 0, 1], [62, 1, 1], [64, 2, 2]], tail: undefined };
  assert.deepEqual(steadyBar(slow).notes.map((n) => n[2]), [STEADY_BEAT, STEADY_BEAT, 2 * STEADY_BEAT]);
  assert.equal(steadyBar({ ...fast, notes: [] }).notes.length, 0);
  const scene = { id: "a", viewpoint: "v", song: "x", bar: fast };
  assert.equal(parseShowcase({ version: 1, area: "", bpm: 80, fov: 60, scenes: [scene], songs: [] }).scenes[0].bar.notes[0][2], 0.5);
  assert.equal(parseSongFinds({ version: 1, id: "x", ko: "곡", bars: [fast] }).bars[0].notes[0][2], 0.5);
});

test("a paced phrase is written in the score's lengths, played at the steady pace", () => {
  // Sixteenths: played as eighths (pace 2), still written as sixteenths in the score's bar.
  const bar = { index: 0, start: 0, length: 4, required: true, places: [],
    notes: [[60, 0, 0.25], [62, 0.25, 0.25], [64, 0.5, 0.25], [65, 0.75, 0.25]],
    staff: { meter: [2, 4], at: 1, measures: [2], onsets: [0, 0.25, 0.5, 0.75], number: "5" } };
  const paced = steadyBar(bar);
  assert.equal(paced.pace, 2);
  assert.deepEqual(paced.notes.map((n) => n[2]), [0.5, 0.5, 0.5, 0.5]);
  assert.deepEqual(barExcerpt(paced).notes.map((n) => [n.onset, n.duration]), [[0, 0.25], [0.25, 0.25], [0.5, 0.25], [0.75, 0.25]]);
  assert.deepEqual(barExcerpt(paced).measures, [{ start: 0, length: 1, pickup: false }]);
  assert.equal(steadyBar(paced).pace, 2, "pacing twice changes nothing");
  // A file without `staff` is written in the score's lengths too.
  const { staff: _none, ...open } = bar;
  assert.deepEqual(barExcerpt(steadyBar(open)).notes.map((n) => n.duration), [0.25, 0.25, 0.25, 0.25]);
});

test("every note of every shipped phrase is drawn on its staff, as the pages load it", async () => {
  // The pages pace each phrase on loading (parseShowcase, parseSongFinds, parseWalk); the staff is
  // drawn from that bar, so this goes the same way down to Verovio's SVG.
  const { createRequire } = await import("node:module");
  const { pathToFileURL } = await import("node:url");
  const { parseWalk } = await import("../src/lib/walk.ts");
  const require = createRequire(import.meta.url);
  const wasm = await import(pathToFileURL(require.resolve("verovio/wasm")));
  const esm = await import(pathToFileURL(require.resolve("verovio/esm")));
  const tk = new esm.VerovioToolkit(await wasm.default());
  tk.setOptions({ breaks: "none", pageWidth: 60000, adjustPageWidth: true, adjustPageHeight: true, scale: 58,
    header: "none", footer: "none" });
  const read = (path) => JSON.parse(readFileSync(new URL(`../public/${path}`, import.meta.url), "utf8"));
  const bars = [];
  bars.push(...parseShowcase(read("showcase/index.json")).scenes.map((s) => ["index", s.bar]));
  for (const f of readdirSync(new URL("../public/showcase/songs/", import.meta.url))) {
    const song = parseSongFinds(read(`showcase/songs/${f}`));
    bars.push(...song.bars.map((b) => [song.id, b]));
  }
  for (const f of readdirSync(new URL("../public/walk/", import.meta.url)).filter((f) => f.endsWith(".json") && f !== "index.json")) {
    const walk = parseWalk(read(`walk/${f}`));
    bars.push(...walk.spots.map((s) => [s.id, s.bar]));
  }
  const drawnOf = (bar) => {
    const { mei, noteIds } = excerptToMei(barExcerpt(bar), barKey(bar), barMeiOptions(bar));
    assert.ok(tk.loadData(mei), tk.getLog());
    const svg = tk.renderToSVG(1);
    return new Set([...noteIds].filter(([id]) => svg.includes(`id="${id}"`)).map(([, i]) => i)).size;
  };
  const short = bars.filter(([, b]) => b.staff).map(([where, b]) => [where, b, drawnOf(b)])
    .filter(([, b, drawn]) => drawn !== b.notes.length).map(([where, b, drawn]) => `${where}#${b.index}: ${drawn}/${b.notes.length}`);
  assert.ok(bars.length > 500);
  assert.ok(bars.some(([, b]) => (b.pace ?? 1) !== 1), "some phrases are paced");
  assert.deepEqual(short, []);
  // Rossini's Semiramide, which once kept 3 of its 16 notes.
  const semiramide = bars.find(([where, b]) => where === "bel-raggio-lusinghier-from-semiramide" && b.index === 38)[1];
  assert.equal(drawnOf(semiramide), 16);
});