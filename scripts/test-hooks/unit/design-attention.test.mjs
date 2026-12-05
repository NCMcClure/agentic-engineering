// design's attention measurement of one screen: the saliency map and its order
// of looks turned into numbers about a target and the named regions, a sheet
// that draws them, and the `pl attention` command. Pictures are computed
// (design-ui-fixtures), never committed.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { PL, runNode, tempDir, write } from "./design-fixtures.mjs";
import { CTA, grid, lone, savePng, screen, shouted, speckled, tiles, upscaled } from "./design-ui-fixtures.mjs";

import { attentionSheet, boxCells, measureAttention } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/attention.mjs";
import { MODEL } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/saliency.mjs";
import { decodePng, encodePng } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/png.mjs";

const W = 640, H = 400;
const ENV = { PL_RUN: "", PL_DIR: "", PL_SHOTS_DIR: "" };
const pl = (dir, args) => runNode(PL, args, { cwd: dir, env: ENV });
const SHOTS = ".agents/perceptual/shots";

// Every number in a document, with the path it sits at.
function numbers(v, at = "doc", out = []) {
  if (typeof v === "number") out.push([at, v]);
  else if (Array.isArray(v)) v.forEach((x, i) => numbers(x, `${at}[${i}]`, out));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) numbers(x, `${at}.${k}`, out);
  return out;
}

// ---- measureAttention ------------------------------------------------------------------------

test("a lone button as the target: looked at first, pulls far above its area, nothing competes", () => {
  const doc = measureAttention(lone(W, H), { target: { name: "cta", box: CTA } });
  assert.deepEqual(doc.size, [W, H]);
  assert.equal(doc.model, MODEL);
  assert.equal(doc.flat, false);
  assert.equal(doc.strong, 1);
  assert.equal(doc.target.rank, 1);
  assert.ok(doc.target.pull > 3, `pull ${doc.target.pull}`);
  assert.deepEqual(doc.target.competitors, []);
  assert.equal(doc.peaks[0].strength, 1);
  assert.equal(doc.peaks[0].region, "cta");
  assert.ok(Math.abs(doc.target.areaShare - 0.028) < 1e-6);
});

test("a faint target beside a loud block is out-shouted, and the block is the competitor", () => {
  const { img, target, block } = shouted(W, H);
  const doc = measureAttention(img, { regions: { block }, target: { name: "faint", box: target } });
  assert.notEqual(doc.target.rank, 1);
  assert.ok(doc.target.competitors.length >= 1);
  assert.equal(doc.target.competitors[0].n, 1);
  assert.equal(doc.target.competitors[0].region, "block");
  assert.ok(doc.regions.block.share > doc.target.share);
  assert.equal(doc.regions.block.rank, 1);
});

test("one loud tile among grey ones ranks first; a grey tile does not", () => {
  const { img, boxes } = tiles(W, H, { odd: 5 });
  const odd = measureAttention(img, { target: { name: "odd", box: boxes[5] } });
  assert.equal(odd.target.rank, 1);
  const grey = measureAttention(img, { target: { name: "grey", box: boxes[0] } });
  assert.ok(grey.target.rank === null || grey.target.rank > 1, `rank ${grey.target.rank}`);
  assert.ok(grey.target.competitors.length >= 1);
});

test("edge density rises with noise and with the number of things on the page, and holds across a 2x capture", () => {
  const base = lone(W, H);
  // Grain of up to 10 levels stays under the edge threshold after edgeMap's 1 px blur, so it is not
  // busy; louder noise is, and more of it is busier.
  const d = [0, 10, 30, 50].map((amp) => measureAttention(speckled(base, amp)).edgeDensity);
  assert.ok(d[0] <= d[1] && d[1] < d[2] && d[2] < d[3], `speckled 0/10/30/50: ${d}`);
  const one = measureAttention(lone(W, H)).edgeDensity, twelve = measureAttention(tiles(W, H).img).edgeDensity;
  assert.ok(one < twelve, `lone ${one} vs tiles ${twelve}`);
  const { img } = tiles(W, H);
  const a = measureAttention(img).edgeDensity, b = measureAttention(upscaled(img, 2)).edgeDensity;
  assert.ok(Math.abs(a - b) <= 0.15 * a, `1x ${a} vs 2x ${b}`);
});

test("twelve equal tiles: many strong peaks", () => {
  const doc = measureAttention(tiles(W, H).img);
  assert.ok(doc.strong > 5, `strong ${doc.strong}`);
  assert.equal(doc.target, null);
});

test("a peak names the first region, in order, whose box holds it; the target counts by its name", () => {
  const img = lone(W, H);
  assert.equal(measureAttention(img, { regions: { corner: [0, 0, 0.2, 0.2], cta: CTA } }).peaks[0].region, "cta");
  assert.equal(measureAttention(img, { regions: { page: [0, 0, 1, 1], cta: CTA } }).peaks[0].region, "page");
  assert.equal(measureAttention(img, { regions: { corner: [0, 0, 0.2, 0.2] }, target: { name: "button", box: CTA } }).peaks[0].region, "button");
  assert.equal(measureAttention(img, { regions: { corner: [0, 0, 0.2, 0.2] } }).peaks[0].region, null);
  assert.equal(measureAttention(img, { target: { name: null, box: CTA } }).peaks[0].region, null);
  const doc = measureAttention(img, { regions: { cta: CTA, corner: [0, 0, 0.2, 0.2] } });
  assert.deepEqual(Object.keys(doc.regions), ["cta", "corner"]);
  assert.equal(doc.regions.cta.rank, 1);
  assert.equal(doc.regions.corner.rank, null);
  assert.equal(doc.regions.cta.strength, 1);
});

test("boxCells: whole cells, end exclusive, at least one cell, inside the map", () => {
  assert.deepEqual(boxCells([0, 0, 1, 1], 128, 80), [0, 0, 128, 80]);
  assert.deepEqual(boxCells([0.25, 0.5, 0.75, 1], 128, 80), [32, 40, 96, 80]);
  const tiny = boxCells([0.5, 0.5, 0.5001, 0.5001], 128, 80);
  assert.equal(tiny[2] - tiny[0], 1);
  assert.equal(tiny[3] - tiny[1], 1);
  assert.deepEqual(boxCells([0.999, 0.999, 1, 1], 128, 80), [127, 79, 128, 80]);
  assert.deepEqual(boxCells([0, 0, 0.001, 0.001], 128, 80), [0, 0, 1, 1]);
});

test("the target's CSS size comes from the viewport, and its absence is a note", () => {
  const img = lone(W, H);
  const withVp = measureAttention(img, { target: { name: "cta", box: CTA }, viewport: [1280, 800] });
  assert.deepEqual(withVp.target.cssSize, [256, 112]);
  assert.ok(!withVp.notes.some((n) => n.includes("viewport")));
  const without = measureAttention(img, { target: { name: "cta", box: CTA } });
  assert.ok(!("cssSize" in without.target));
  assert.ok(without.notes.includes("no meta.viewport: the target's size in CSS px is unknown"));
  assert.deepEqual(measureAttention(img, { target: { name: "cta", box: CTA }, viewport: { width: 640, height: 400 } }).target.cssSize, [128, 56]);
});

test("a flat screen: flat, no peaks, nothing strong, shares 0, ranks null, and no NaN anywhere", () => {
  const doc = measureAttention(screen(W, H), { regions: { half: [0, 0, 0.5, 1] }, target: { name: "cta", box: CTA } });
  assert.equal(doc.flat, true);
  assert.deepEqual(doc.peaks, []);
  assert.equal(doc.strong, 0);
  assert.equal(doc.target.share, 0);
  assert.equal(doc.target.rank, null);
  assert.equal(doc.regions.half.rank, null);
  assert.ok(doc.notes.some((n) => n.includes("flat")));
  for (const [at, v] of numbers(doc)) assert.ok(Number.isFinite(v), `${at} is ${v}`);
});

test("stored floats carry at most 5 decimals", () => {
  const { img, boxes } = tiles(W, H, { odd: 5 });
  const doc = measureAttention(img, { target: { name: "odd", box: boxes[5] }, regions: Object.fromEntries(grid(4, 3).map((b, i) => [`t${i}`, b])) });
  for (const [at, v] of numbers(doc)) assert.equal(v, Number(v.toFixed(5)), `${at} is ${v}`);
});

test("a bad target box is refused", () => {
  assert.throws(() => measureAttention(lone(W, H), { target: { name: "x", box: [0.5, 0.5, 0.4, 0.6] } }), /box/);
});

// ---- attentionSheet --------------------------------------------------------------------------

test("the sheet fits its width, round-trips through PNG, and takes readers", () => {
  const { img, target, block } = shouted(W, H);
  const doc = measureAttention(img, { regions: { block }, target: { name: "faint", box: target } });
  for (const maxWidth of [1568, 800]) {
    const sheet = attentionSheet(img, doc, { maxWidth, readers: [{ point: [0.2, 0.49], hit: true }, { point: [0.7, 0.5], hit: false }] });
    assert.ok(sheet.width <= maxWidth, `width ${sheet.width}`);
    assert.equal(sheet.channels, 3);
    const back = decodePng(encodePng(sheet));
    assert.equal(back.width, sheet.width);
    assert.equal(back.height, sheet.height);
    assert.deepEqual(Buffer.from(back.data), Buffer.from(sheet.data));
  }
  const flat = measureAttention(screen(160, 100));
  assert.ok(attentionSheet(screen(160, 100), flat).width <= 1568);
});

// ---- the command -----------------------------------------------------------------------------

function project() {
  const dir = tempDir("pl-attention-");
  assert.equal(pl(dir, ["init"]).status, 0);
  write(dir, `${SHOTS}/home/shot.json`, JSON.stringify({ name: "home", meta: { viewport: [1280, 800] }, regions: { cta: CTA, corner: [0, 0, 0.2, 0.2] } }));
  savePng(dir, `${SHOTS}/home/candidate.png`, lone(320, 200));
  return dir;
}

test("pl attention SHOT --target REGION writes the numbers and the sheet at the default path", () => {
  const dir = project();
  const r = pl(dir, ["attention", "home", "--target", "cta"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^home: strong 1, edges [0-9.]+, target rank 1 pull [0-9.]+$/m);
  const out = path.join(dir, ".agents/perceptual/runs/attention/home");
  const doc = JSON.parse(fs.readFileSync(path.join(out, "attention.candidate.json"), "utf8"));
  assert.equal(doc.target.name, "cta");
  assert.equal(doc.target.rank, 1);
  assert.deepEqual(doc.target.cssSize, [256, 112]);
  assert.deepEqual(Object.keys(doc.regions), ["cta", "corner"]);
  assert.ok(decodePng(fs.readFileSync(path.join(out, "attention.candidate.png"))).width > 0);

  const j = pl(dir, ["attention", "home", "--target", "0.4,0.42,0.6,0.56", "--run", "boxed", "--no-sheet", "--json"]);
  assert.equal(j.status, 0, j.stderr);
  const docs = JSON.parse(j.stdout);
  assert.equal(docs.length, 1);
  assert.equal(docs[0].name, "home");
  assert.equal(docs[0].target.name, null);
  assert.equal(docs[0].target.rank, 1);
  assert.ok(fs.existsSync(docs[0].json));
  assert.equal(docs[0].sheet, null);
  assert.ok(!fs.existsSync(path.join(dir, ".agents/perceptual/runs/boxed/home/attention.candidate.png")));
});

test("pl attention --file measures a picture in a folder with no harness", () => {
  const dir = tempDir("pl-attention-bare-");
  const file = savePng(dir, "shots/landing.png", lone(320, 200));
  const r = pl(dir, ["attention", "--file", file, "--target", "0.4,0.42,0.6,0.56"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^landing: strong 1, edges [0-9.]+, target rank 1 pull [0-9.]+$/m);
  const out = path.join(dir, ".agents/perceptual/runs/attention/landing");
  assert.ok(fs.existsSync(path.join(out, "attention.candidate.json")));
  assert.ok(fs.existsSync(path.join(out, "attention.candidate.png")));
  const o = pl(dir, ["attention", "--file", file, "--out", "here", "--no-sheet"]);
  assert.equal(o.status, 0, o.stderr);
  assert.match(o.stdout, /^landing: strong 1, edges [0-9.]+, no target$/m);
  assert.ok(fs.existsSync(path.join(dir, "here/landing/attention.candidate.json")));
});

test("usage errors exit 2 and name what is wrong", () => {
  const dir = project();
  const unknown = pl(dir, ["attention", "home", "--target", "signup"]);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /signup/);
  assert.match(unknown.stderr, /cta/);
  const bad = pl(dir, ["attention", "home", "--target", "0.5,0.5,0.2,0.9"]);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--target/);
  assert.equal(pl(dir, ["attention"]).status, 2);
  const missing = pl(dir, ["attention", "home", "--source", "other"]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /other\.png/);
  const gone = pl(dir, ["attention", "--file", "nope.png"]);
  assert.equal(gone.status, 2);
  assert.match(gone.stderr, /nope\.png/);
  const named = pl(dir, ["attention", "--file", path.join(dir, SHOTS, "home/candidate.png"), "--target", "cta"]);
  assert.equal(named.status, 2);
  assert.match(named.stderr, /x0,y0,x1,y1/);
  const help = pl(dir, ["attention", "--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /usage: pl\.mjs attention/);
});

test("pl attention counts strong looks at the project's strong share, the one first-use scores with", () => {
  const dir = tempDir("pl-attention-share-");
  const file = savePng(dir, "odd.png", tiles(320, 200, { odd: 5 }).img);
  const count = () => JSON.parse(pl(dir, ["attention", "--file", file, "--no-sheet", "--json"]).stdout)[0].strong;
  write(dir, ".agents/perceptual/config.json", JSON.stringify({ version: 1 }));
  assert.equal(count(), 1, "the quiet tiles sit near 0.23 of the loud one at this size: under the default 0.7");
  write(dir, ".agents/perceptual/config.json", JSON.stringify({ version: 1, firstUse: { thresholds: { strongShare: 0.2 } } }));
  assert.ok(count() > 1, "at 0.2 the quiet tiles count as strong too");
});
