import test from "node:test";
import assert from "node:assert/strict";
import { normalizeApiBase } from "../src/lib/apiBase.ts";

test("tunnel addresses are kept as origin plus path without trailing slashes", () => {
  assert.equal(normalizeApiBase(" https://abc-def.trycloudflare.com/ "), "https://abc-def.trycloudflare.com");
  assert.equal(normalizeApiBase("http://192.168.0.5:8000"), "http://192.168.0.5:8000");
  assert.equal(normalizeApiBase("https://host.example/musicscape//"), "https://host.example/musicscape");
});

test("query and fragment are dropped", () => {
  assert.equal(normalizeApiBase("https://x.trycloudflare.com/?a=1#b"), "https://x.trycloudflare.com");
});

test("anything that is not an http(s) URL is refused", () => {
  for (const bad of ["", "abc", "javascript:alert(1)", "ftp://host", "data:text/plain,x"]) {
    assert.equal(normalizeApiBase(bad), null, bad);
  }
});
