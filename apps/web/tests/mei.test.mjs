import assert from "node:assert/strict";
import { test } from "node:test";
import createVerovioModule from "verovio/wasm";
import { VerovioToolkit } from "verovio/esm";
import { excerptToMei } from "../src/lib/mei.ts";

const C = { tonic: 0, mode: "major" };
const note = (pitch, onset, duration, measure, matched = true) => ({ pitch, onset, duration, measure, matched });
const bar = (start, length, pickup = false) => ({ start, length, pickup });
/** The <layer> contents of each bar, notes reduced to their key attributes. */
const layers = (mei) =>
  [...mei.matchAll(/<layer n="1">(.*?)<\/layer>/g)].map(([, body]) =>
    body
      .replace(/<note ([^>]*)\/>/g, (_, a) => {
        const get = (k) => a.match(new RegExp(`(?:^| )${k}="([^"]*)"`))?.[1];
        return `${get("pname")}${get("oct")}:${get("dur")}${get("dots") ? "." : ""}${get("accid") ? `[${get("accid")}]` : ""}${get("tie") ? `~${get("tie")}` : ""} `;
      })
      .replace(/<rest dur="(\d+)"( dots="1")?\/>/g, (_, d, dot) => `r:${d}${dot ? "." : ""} `)
      .trim(),
  );

test("meter, ids, and beams grouped by beat", () => {
  const ex = { measures: [bar(0, 4)], notes: [note(60, 0, 1, 0), note(62, 1, 0.5, 0), note(64, 1.5, 0.5, 0), note(65, 2, 2, 0)] };
  const { mei, noteIds } = excerptToMei(ex, C);
  assert.match(mei, /meter.count="4" meter.unit="4">.*<keySig sig="0"/);
  assert.match(mei, /<beam><note xml:id="n1p0"[^>]*\/><note xml:id="n2p0"[^>]*\/><\/beam>/);
  assert.deepEqual(layers(mei), ["c4:4 <beam>d4:8 e4:8 </beam>f4:2"]);
  assert.deepEqual([...noteIds], [["n0p0", 0], ["n1p0", 1], ["n2p0", 2], ["n3p0", 3]]);
});

test("rests fill gaps and bar ends; pickup bars get none", () => {
  const ex = { measures: [bar(0, 3, true), bar(3, 3)], notes: [note(67, 0, 1, 0), note(72, 3, 1, 1)] };
  const { mei } = excerptToMei(ex, C);
  assert.match(mei, /meter.count="3" meter.unit="4"/);
  assert.deepEqual(layers(mei), ["g4:4", "c5:4 r:2"]);
});

test("notes across a bar line are tied and map to one excerpt note", () => {
  const ex = { measures: [bar(0, 2), bar(2, 2)], notes: [note(61, 1, 2, 0), note(62, 3, 1, 1)] };
  const { mei, noteIds } = excerptToMei(ex, C);
  // C#4 tied into the next bar: the accidental is not repeated after the bar line.
  assert.deepEqual(layers(mei), ["r:4 c4:4[s]~i", "c4:4~t d4:4"]);
  assert.deepEqual([...noteIds.values()], [0, 0, 1]);
});

test("odd lengths are tied, dotted values stay single", () => {
  const ex = { measures: [bar(0, 4)], notes: [note(60, 0, 1.5, 0), note(62, 1.5, 1.25, 0), note(64, 2.75, 1.25, 0)] };
  assert.deepEqual(layers(excerptToMei(ex, C).mei), ["c4:4. d4:4~i d4:16~t e4:4~i e4:16~t"]);
});

test("triplets", () => {
  const t = 1 / 3;
  const ex = { measures: [bar(0, 2)], notes: [note(60, 0, t, 0), note(62, t, t, 0), note(64, 2 * t, t, 0), note(65, 1, 1, 0)] };
  const { mei } = excerptToMei(ex, C);
  assert.match(mei, /<tuplet num="3" numbase="2"><beam>(<note [^>]*dur="8"[^>]*\/>){3}<\/beam><\/tuplet>/);
});

test("key signature, bar-local accidentals, naturals; flats and minor keys", () => {
  const G = { tonic: 7, mode: "major" };
  const ex = {
    measures: [bar(0, 4), bar(4, 4)],
    notes: [note(66, 0, 1, 0), note(65, 1, 1, 0), note(65, 2, 2, 0), note(66, 4, 4, 1)],
  };
  const { mei } = excerptToMei(ex, G);
  assert.match(mei, /<keySig sig="1s"/);
  assert.deepEqual(layers(mei), ["f4:4 f4:4[n] f4:2", "f4:1"]);
  const F = excerptToMei({ measures: [bar(0, 1)], notes: [note(70, 0, 1, 0)] }, { tonic: 5, mode: "major" });
  assert.match(F.mei, /<keySig sig="1f"/);
  assert.deepEqual(layers(F.mei), ["b4:4"]); // B??is in the signature
  const Am = excerptToMei({ measures: [bar(0, 1)], notes: [note(69, 0, 1, 0)] }, { tonic: 9, mode: "minor" });
  assert.match(Am.mei, /<keySig sig="0"/);
});

test("low melodies use the bass clef", () => {
  const ex = { measures: [bar(0, 2)], notes: [note(48, 0, 1, 0), note(43, 1, 1, 0)] };
  const { mei } = excerptToMei(ex, C);
  assert.match(mei, /clef.shape="F" clef.line="4"/);
  assert.deepEqual(layers(mei), ["c3:4 g2:4"]);
});

test("Verovio loads the MEI and draws every note with its id", async () => {
  const toolkit = new VerovioToolkit(await createVerovioModule());
  const ex = {
    measures: [bar(0, 3, true), bar(3, 3), bar(6, 3)],
    notes: [
      note(67, 0, 1, 0, false), note(72, 3, 1.5, 1), note(74, 4.5, 0.5, 1), note(76, 5, 1, 1),
      note(77, 6, 1 / 3, 2), note(79, 6 + 1 / 3, 1 / 3, 2), note(81, 6 + 2 / 3, 1 / 3, 2), note(78, 7, 2, 2, false),
    ],
  };
  const { mei, noteIds } = excerptToMei(ex, { tonic: 7, mode: "major" });
  toolkit.setOptions({ breaks: "none", adjustPageHeight: true, adjustPageWidth: true, header: "none", footer: "none" });
  assert.ok(toolkit.loadData(mei), toolkit.getLog());
  const svg = toolkit.renderToSVG(1);
  for (const id of noteIds.keys()) assert.match(svg, new RegExp(`id="${id}"`), `missing ${id}`);
  // G major: the one-sharp key signature is actually drawn.
  assert.equal((svg.match(/class="keyAccid"/g) ?? []).length, 1);
  toolkit.destroy();
});

