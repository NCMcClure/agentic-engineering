// plugins/agentic-engineering/lib/font.mjs: the bitmap font several areas draw
// with. Its glyphs are design-sheets' to test, through design's re-export.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import * as font from "../../../plugins/agentic-engineering/lib/font.mjs";
import * as png from "../../../plugins/agentic-engineering/lib/png.mjs";
import * as designFont from "../../../plugins/agentic-engineering/skills/design/scripts/lib/font.mjs";

test("text drawn with the shared font survives a PNG round trip", () => {
  const img = { width: 60, height: 20, channels: 3, data: new Uint8Array(60 * 20 * 3) };
  font.drawText(img, 2, 2, "12 mm", [255, 0, 0], 2);
  const back = png.decodePng(png.encodePng(img));
  assert.deepEqual([back.width, back.height], [60, 20]);
  assert.deepEqual(back.data, img.data);
  assert.ok(back.data.some((v) => v === 255));
});

test("design draws with this same font, and the shared file imports no area", () => {
  assert.deepEqual(Object.keys(designFont).sort(), Object.keys(font).sort());
  assert.equal(designFont.drawText, font.drawText);
  assert.doesNotMatch(fs.readFileSync(path.join(import.meta.dirname, "../../../plugins/agentic-engineering/lib/font.mjs"), "utf8"), /from "[^"]*skills\//);
});
