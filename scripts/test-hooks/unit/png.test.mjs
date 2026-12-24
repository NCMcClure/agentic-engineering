// plugins/agentic-engineering/lib/png.mjs: the PNG code several areas share. How
// a file is decoded in full is design-png's to test, through design's thin
// wrapper; here are the shared file's own error, and the wrapper's.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import * as png from "../../../plugins/agentic-engineering/lib/png.mjs";
import { PlError } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/args.mjs";
import * as designPng from "../../../plugins/agentic-engineering/skills/design/scripts/lib/png.mjs";

test("the shared code has its own error, and design's callers still get design's with the same words", () => {
  for (const [call, words] of [[(m) => m.decodePng(Buffer.from("no")), "not a readable PNG: the signature is missing"], [(m) => m.encodePng({ width: 1, height: 1, channels: 2, data: [0, 0] }), "cannot encode 2 channels as PNG"]]) {
    assert.throws(() => call(png), (e) => e instanceof png.PngError && e.message === words);
    assert.throws(() => call(designPng), (e) => e instanceof PlError && e.name === "PlError" && e.code === 2 && e.message === words);
  }
});

test("design offers all of it, and the shared file imports no area", () => {
  for (const name of ["crc32", "decodePng", "encodePng", "isPng"]) assert.equal(typeof designPng[name], "function", name);
  assert.doesNotMatch(fs.readFileSync(path.join(import.meta.dirname, "../../../plugins/agentic-engineering/lib/png.mjs"), "utf8"), /from "[^"]*skills\//);
});
