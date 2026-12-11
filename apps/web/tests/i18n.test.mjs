import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { DICTS, format, LANGS, parseLang, pickLang, placeholders, translate } from "../src/lib/i18n.ts";
import { ko } from "../src/lib/i18n/ko.ts";
import { COMPOSERS, composerName, PLACES, placeName, songAliases, songTitle } from "../src/lib/i18n/names.ts";
import { keyLabel } from "../src/lib/melody.ts";
import { compassName, searchSongs } from "../src/lib/showcase.ts";
import { compassLabel } from "../src/lib/viewMap.ts";
import { forkWays, friendName, hint, moreHidden } from "../src/lib/walk.ts";
import {
  LANDMARK_LINES, LANDMARK_LINES_EN, LANDMARK_LINES_ZH, landmarkLine, LINES, LINES_EN, LINES_ZH, pickLine,
} from "../src/lib/walkLines.ts";

const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;
const keys = Object.keys(ko);
const readJson = (path) => JSON.parse(fs.readFileSync(new URL(`../public/${path}`, import.meta.url), "utf8"));

test("every key is in all three languages, non-empty, with the same placeholders", () => {
  for (const lang of LANGS) {
    const dict = DICTS[lang];
    assert.deepEqual(Object.keys(dict).sort(), [...keys].sort(), `${lang} has exactly the Korean keys`);
    for (const key of keys) {
      assert.equal(typeof dict[key], "string", `${lang} ${key}`);
      assert.ok(dict[key].trim().length > 0, `${lang} ${key} is empty`);
      assert.deepEqual(placeholders(dict[key]), placeholders(ko[key]), `${lang} ${key} placeholders`);
    }
  }
});

test("English and Chinese copy has no Korean left in it", () => {
  for (const lang of ["en", "zh-Hans"]) {
    for (const key of keys) assert.doesNotMatch(DICTS[lang][key], HANGUL, `${lang} ${key}`);
  }
});

test("the first visit follows the browser: ko → ko, any zh → zh-Hans, else en", () => {
  assert.equal(pickLang(["ko-KR", "en-US"]), "ko");
  assert.equal(pickLang("ko"), "ko");
  for (const tag of ["zh", "zh-CN", "zh-TW", "zh-Hant-HK", "zh_Hans"]) assert.equal(pickLang([tag]), "zh-Hans", tag);
  assert.equal(pickLang(["en-GB"]), "en");
  assert.equal(pickLang(["fr-FR", "de"]), "en", "a language we do not have falls back to English");
  assert.equal(pickLang(["fr-FR", "zh-CN", "ko"]), "zh-Hans", "the first we have wins");
  assert.equal(pickLang([]), "ko", "nothing known: the default");
  assert.equal(pickLang(undefined), "ko");
});

test("a stored choice is kept only when it is one of the languages", () => {
  for (const lang of LANGS) assert.equal(parseLang(lang), lang);
  for (const bad of [null, undefined, "", "zh", "ja", 3]) assert.equal(parseLang(bad), null);
});

test("format fills names, picks plural forms and leaves unknown names alone", () => {
  assert.equal(format("{n}마디", { n: 3 }), "3마디");
  assert.equal(format("{n:# place|# places}", { n: 1 }), "1 place");
  assert.equal(format("{n:# place|# places}", { n: 4 }), "4 places");
  assert.equal(format("{n:one}", { n: 2 }), "one", "a single form serves both");
  assert.equal(format("{a} and {b}", { a: "x" }), "x and {b}");
  assert.deepEqual(placeholders("{b} {a:x|y} {b}"), ["a", "b"]);
  assert.equal(translate("en", "common.bar", { n: 2 }), "Bar 2");
  assert.equal(translate("zh-Hans", "common.bar", { n: 2 }), "第2小节");
  assert.equal(translate("en", "finder.places", { song: "x", n: 1 }), "‘x’ hides in 1 place");
});

test("compass points, keys, hints and music-box counts speak the chosen language", () => {
  assert.equal(compassLabel(45, "en"), "NE");
  assert.equal(compassLabel(45, "zh-Hans"), "东北");
  assert.equal(compassLabel(45), "북동");
  assert.equal(compassName(180, "en"), "south");
  assert.equal(keyLabel({ tonic: 9, mode: "minor" }, "en"), "A minor");
  assert.equal(keyLabel({ tonic: 0, mode: "major" }, "zh-Hans"), "C大调");
  assert.equal(hint(90, 95, "en"), "Here! This way.");
  assert.match(hint(90, 110, "en"), /right/);
  assert.match(hint(90, 10, "zh-Hans"), /左/);
  assert.equal(moreHidden(1, 3, "en"), "●○○ 2 more places hide this song");
  assert.equal(moreHidden(2, 3, "en"), "●●○ 1 more place hides this song");
  assert.equal(moreHidden(2, 2, "zh-Hans"), "●● 全部集齐了");
  assert.equal(friendName("mouse", "en"), "Country Mouse");
  assert.equal(friendName("mouse", "zh-Hans"), "乡下老鼠");
});

test("fork labels name the streets in the chosen language", () => {
  const lines = [
    { name: "세종대로 (숭례문)", route: [[37.570, 126.977], [37.572, 126.977]] },
    { name: "종로 (흥인지문)", route: [[37.571, 126.977], [37.571, 126.979]], from: { line: 0, at: 111 } },
  ];
  assert.deepEqual(forkWays(lines, { line: 0, at: 111, branch: 1 }, 0, "en").map((w) => w.label),
    ["↑ Sejong-daero (Sungnyemun)", "→ Jongno (Heunginjimun)"]);
});

test("place labels are put together again around the translated place", () => {
  assert.equal(placeName("대모산에서 남동쪽 1.1km", "en"), "1.1 km southeast of Daemosan");
  assert.equal(placeName("대모산에서 남동쪽 1.1km 지점", "zh-Hans"), "大母山东南1.1公里处");
  assert.equal(placeName("빅벤", "en"), "Big Ben");
  assert.equal(placeName("빅벤", "ko"), "빅벤");
  assert.equal(placeName("없는 곳", "en"), "없는 곳", "unknown names are shown as they are");
});

test("songs: Korean title in Korean, the original in English, a common Chinese name when there is one", () => {
  const swan = { ko: "백조의 호수", title: "Swan Lake: Scene" };
  assert.equal(songTitle(swan, "ko"), "백조의 호수");
  assert.equal(songTitle(swan, "en"), "Swan Lake: Scene");
  assert.equal(songTitle(swan, "zh-Hans"), "天鹅湖：场景");
  assert.equal(songTitle({ ko: "Octet Op. 103", title: "Octet Op. 103" }, "zh-Hans"), "Octet Op. 103");
  assert.equal(songTitle({ title: "Ode To Joy" }, "ko"), "Ode To Joy", "an event without a Korean title");
  assert.equal(composerName("베토벤", "en"), "Beethoven");
  assert.equal(composerName("베토벤", "zh-Hans"), "贝多芬");
  const songs = [{ id: "twinkle", ko: "작은 별 변주곡", title: "Ah vous dirai-je, maman", composer: "모차르트", finds: 1, best: 1 }];
  assert.deepEqual(songAliases(songs[0]), ["小星星变奏曲", "Mozart", "莫扎特"]);
  assert.deepEqual(searchSongs(songs, "mozart").map((s) => s.id), ["twinkle"], "found by the composer's English name");
  assert.deepEqual(searchSongs(songs, "小星星").map((s) => s.id), ["twinkle"]);
});

test("every walk, city, street and landmark name in the walk files has a translation", () => {
  const index = readJson("walk/index.json");
  const names = new Set();
  for (const entry of index.walks) {
    names.add(entry.city).add(entry.name);
    const walk = readJson(`walk/${entry.id}.json`);
    names.add(walk.city).add(walk.name);
    (walk.lines ?? []).forEach((l) => names.add(l.name));
    walk.landmarks.forEach((l) => names.add(l.name));
    walk.songs.forEach((s) => assert.ok(COMPOSERS[s.composer], `composer ${s.composer}`));
  }
  for (const name of names) {
    if (!name) continue;
    assert.ok(PLACES[name], `no translation for ${name}`);
    for (const lang of ["en", "zh-Hans"]) assert.doesNotMatch(placeName(name, lang), HANGUL, `${lang} ${name}`);
  }
});

test("every showcase viewpoint, place label and composer has a translation", () => {
  const showcase = readJson("showcase/index.json");
  const labels = new Set([showcase.area, ...showcase.scenes.map((s) => s.viewpoint)]);
  showcase.scenes.forEach((s) => s.bar.places.forEach((p) => labels.add(p.label)));
  showcase.songs.forEach((s) => assert.ok(COMPOSERS[s.composer], `composer ${s.composer}`));
  for (const song of showcase.songs) {
    const finds = readJson(`showcase/songs/${song.id}.json`);
    finds.bars.forEach((b) => b.places.forEach((p) => labels.add(p.label)));
  }
  for (const label of labels) {
    if (!label) continue;
    for (const lang of ["en", "zh-Hans"]) assert.doesNotMatch(placeName(label, lang), HANGUL, `${lang} ${label}`);
  }
});

test("the trail friends say as many lines in every language, and something at every landmark", () => {
  for (const [lang, lines] of [["en", LINES_EN], ["zh-Hans", LINES_ZH]]) {
    assert.deepEqual(Object.keys(lines).sort(), Object.keys(LINES).sort(), lang);
    for (const kind of Object.keys(LINES)) {
      assert.equal(lines[kind].length, LINES[kind].length, `${lang} ${kind}`);
      for (const line of lines[kind]) {
        assert.ok(line.trim(), `${lang} ${kind}`);
        assert.doesNotMatch(line, HANGUL, `${lang} ${kind}: ${line}`);
      }
    }
    assert.notEqual(pickLine("found", lines.found[0], () => 0, lang), lines.found[0]);
    assert.ok(lines.found.includes(pickLine("found", "", () => 0, lang)));
  }
  for (const table of [LANDMARK_LINES_EN, LANDMARK_LINES_ZH]) {
    assert.deepEqual(Object.keys(table).sort(), Object.keys(LANDMARK_LINES).sort());
    for (const line of Object.values(table)) assert.ok(line.trim() && !HANGUL.test(line));
  }
  assert.equal(landmarkLine("빅벤", "en"), LANDMARK_LINES_EN["빅벤"]);
  assert.equal(landmarkLine("빅벤"), LANDMARK_LINES["빅벤"]);
  assert.equal(landmarkLine("없는 곳", "en"), undefined);
  // Every landmark on a walk has its line.
  const index = readJson("walk/index.json");
  for (const entry of index.walks) {
    for (const l of readJson(`walk/${entry.id}.json`).landmarks) assert.ok(LANDMARK_LINES[l.name], l.name);
  }
});
