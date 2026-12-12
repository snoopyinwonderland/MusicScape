import test from "node:test";
import assert from "node:assert/strict";
import {
  CARD_FORMATS, CARD_SIZES, cardLayout, formatCoords, osmLink, postUrl, sharedSpotId, sitesFor, spotLink, wrapText,
} from "../src/lib/shareCard.ts";

const inside = (r, w, h) => r.x >= 0 && r.y >= 0 && r.x + r.w <= w && r.y + r.h <= h;
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test("every card's parts sit on the card without overlapping", () => {
  for (const format of CARD_FORMATS) {
    const L = cardLayout(format);
    assert.deepEqual({ w: L.w, h: L.h }, CARD_SIZES[format]);
    const parts = ["brand", "headline", "scene", "staff", "info", "map", "foot"].map((k) => [k, L[k]]);
    for (const [k, r] of parts) assert.ok(inside(r, L.w, L.h), `${format} ${k} off the card`);
    for (let i = 0; i < parts.length; i++)
      for (let j = i + 1; j < parts.length; j++)
        assert.ok(!overlap(parts[i][1], parts[j][1]), `${format}: ${parts[i][0]} overlaps ${parts[j][0]}`);
  }
});

test("the story keeps clear of the bars stories lay over their top and bottom", () => {
  const L = cardLayout("story");
  for (const k of ["brand", "headline", "scene", "staff", "info", "map", "foot"]) {
    assert.ok(L[k].y >= 250, `${k} under the top bar`);
    assert.ok(L[k].y + L[k].h <= L.h - 250, `${k} under the reply box`);
  }
});

test("every card has room for a map the coordinates strip leaves the pin clear of", () => {
  for (const format of CARD_FORMATS) {
    const L = cardLayout(format);
    // The pin is at the map's middle; the strip along the bottom is 1.15 × the text size.
    assert.ok(L.map.h / 2 > L.text * 1.15 + L.text * 0.5, `${format}: the strip covers the pin`);
    assert.ok(L.map.w >= L.text * 10, `${format}: too narrow for the coordinates`);
  }
});

test("coordinates read to about a metre, with their hemispheres", () => {
  assert.equal(formatCoords(37.575944, 126.976889), "37.57594°N 126.97689°E");
  assert.equal(formatCoords(-33.8568, -0.12), "33.85680°S 0.12000°W");
  const url = new URL(osmLink(48.85837, 2.294481));
  assert.equal(url.hostname, "www.openstreetmap.org");
  assert.equal(url.searchParams.get("mlat"), "48.85837");
  assert.equal(url.hash, "#map=18/48.85837/2.29448");
});

test("the link holds the walk and the stop only, and reads back", () => {
  const link = spotLink("https://example.github.io", "/MusicScape", "gwanghwamun", "gwanghwamun-aida-16");
  const url = new URL(link);
  assert.equal(url.pathname, "/MusicScape/walk/");
  assert.deepEqual([...url.searchParams.keys()], ["route", "spot"]);
  assert.equal(sharedSpotId(url.search), "gwanghwamun-aida-16");
  assert.equal(new URL(spotLink("http://localhost:3000", "", "tokyo", "tokyo-barcarolle-6")).pathname, "/walk/");
});

test("a shared stop id that is not a plain id is ignored", () => {
  assert.equal(sharedSpotId("?spot=<script>"), null);
  assert.equal(sharedSpotId("?spot="), null);
  assert.equal(sharedSpotId("?route=paris"), null);
});

test("posting pages carry the text and the link, encoded", () => {
  const text = "광화문의 지붕선 & 'Aida'";
  const link = "https://example.github.io/MusicScape/walk/?route=gwanghwamun&spot=a";
  for (const site of ["x", "threads", "facebook", "weibo"]) {
    const url = new URL(postUrl(site, text, link));
    assert.equal(url.protocol, "https:");
    const values = [...url.searchParams.values()].join(" ");
    assert.ok(values.includes(link), `${site} has the link`);
    if (site !== "facebook") assert.ok(values.includes(text), `${site} has the text`);
  }
  assert.equal(sitesFor("zh-Hans")[0], "weibo");
  assert.ok(!sitesFor("ko").includes("weibo"));
  // Instagram first where it is used, and offered in every language; LINE is not offered.
  assert.equal(sitesFor("ko")[0], "instagram");
  for (const lang of ["ko", "en", "zh-Hans"]) {
    assert.ok(sitesFor(lang).includes("instagram"));
    assert.ok(!sitesFor(lang).includes("line"));
  }
});

test("wrapText breaks at spaces, between characters without them, and cuts the rest with …", () => {
  const measure = (s) => s.length * 10;
  assert.deepEqual(wrapText("A phrase I found in the city", 120, measure), ["A phrase I", "found in th…"]);
  assert.deepEqual(wrapText("A phrase I found", 160, measure, 2), ["A phrase I found"]);
  assert.deepEqual(wrapText("我在城市里发现的一小节", 50, measure), ["我在城市里", "发现的一…"]);
  for (const line of wrapText("내가 발견한 도시의 한 소절이 아주 길게 이어져요", 90, measure, 3)) assert.ok(measure(line) <= 90, line);
});
