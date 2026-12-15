import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("fixture has expected LibreTV schema", () => {
  const doc = JSON.parse(fs.readFileSync(new URL("./fixture.json", import.meta.url), "utf8"));
  assert.ok(Array.isArray(doc.sources));
  assert.ok(Array.isArray(doc.liveSources));
  assert.ok(doc.sources.every(x => typeof x.name === "string" && typeof x.url === "string"));
  assert.ok(doc.liveSources.every(x => typeof x.name === "string" && typeof x.url === "string"));
});
