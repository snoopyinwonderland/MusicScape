import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseClef, layoutStaff, prefersFlats, spell } from "../src/lib/staff.ts";

test("spelling with sharps or flats", () => {
  assert.deepEqual(spell(60, false), { step: 28, accidental: null }); // C4
  assert.deepEqual(spell(61, false), { step: 28, accidental: "sharp" }); // C#4
  assert.deepEqual(spell(61, true), { step: 29, accidental: "flat" }); // Db4
  assert.deepEqual(spell(71, true), { step: 34, accidental: null }); // B4
  assert.equal(prefersFlats(5, "major"), true); // F major
  assert.equal(prefersFlats(2, "minor"), true); // D minor = F major
  assert.equal(prefersFlats(7, "major"), false); // G major
  assert.equal(prefersFlats(9, "minor"), false); // A minor = C major
});

test("treble positions and ledger lines", () => {
  const [e4, f5, c4, a5] = layoutStaff([64, 77, 60, 81], "treble", false);
  assert.equal(e4.position, 0); // bottom line
  assert.equal(f5.position, 8); // top line
  assert.equal(c4.position, -2); // middle C: one ledger below
  assert.deepEqual(c4.ledgers, [-2]);
  assert.equal(a5.position, 10);
  assert.deepEqual(a5.ledgers, [10]);
  assert.deepEqual(e4.ledgers, []);
});

test("bass clef and clef choice", () => {
  const [g2, c4] = layoutStaff([43, 60], "bass", false);
  assert.equal(g2.position, 0);
  assert.equal(c4.position, 10); // middle C: one ledger above the bass staff
  assert.equal(chooseClef([48, 50, 52, 55]), "bass");
  assert.equal(chooseClef([60, 64, 67]), "treble");
});
