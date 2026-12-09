// The journey file: its check, its loader, its strip sheet, and the figure model
// it becomes. Pictures are computed (design-ui-fixtures), never committed.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { PL, PLUGIN, runNode, tempDir, write } from "./design-fixtures.mjs";
import { CTA, lone, savePng } from "./design-ui-fixtures.mjs";

import { PlError } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/args.mjs";
import { checkJourney, journeyFile, journeyHash, journeyModel, journeySheet, LIMITS, loadJourney, resolveStep }
  from "../../../plugins/agentic-engineering/skills/design/scripts/lib/journey.mjs";
import { DEFAULT_CONFIG } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/project.mjs";
import { decodePng, encodePng } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/png.mjs";
import { checkModel } from "../../../plugins/agentic-engineering/skills/docs/scripts/lib/model-check.mjs";

const ENV = { PL_RUN: "", PL_DIR: "", PL_SHOTS_DIR: "" };
const pl = (dir, args) => runNode(PL, args, { cwd: dir, env: ENV });
const SHOTS = ".agents/perceptual/shots";

/** A project with config, one shot (with regions and a viewport) and one capture. */
function project({ viewport = [1280, 800], picture = true } = {}) {
  const dir = tempDir("pl-journey-");
  write(dir, ".agents/perceptual/config.json", JSON.stringify({ version: 1 }));
  write(dir, `${SHOTS}/home__empty__desktop/shot.json`, JSON.stringify({
    name: "home__empty__desktop", meta: viewport ? { viewport } : {}, regions: { dropzone: [0.2, 0.3, 0.8, 0.7] },
  }));
  if (picture) {
    savePng(dir, `${SHOTS}/home__empty__desktop/candidate.png`, lone(160, 100));
    savePng(dir, "captures/done.png", lone(160, 100));
  }
  return dir;
}

const valid = () => ({
  version: 1, name: "first-share", arrives: "From a link a colleague sent.", goal: "I want to send a big file to someone.",
  value: "The share link is on screen, ready to copy.", budget: { steps: 3 }, source: "candidate",
  steps: [
    { id: "drop-file", shot: "home__empty__desktop", screen: "Home", target: "dropzone", label: "Drop a file here",
      action: "drops a file on the page", purpose: "Start a share by giving it a file." },
    { id: "copy-link", image: "captures/done.png", screen: "Share ready", target: [0.35, 0.5, 0.65, 0.58], label: "Copy link",
      action: "copies the link", purpose: "Hand over the link.", knows: "I just uploaded my file." },
  ],
});

const check = (dir, doc, extra = {}) => checkJourney(doc, { root: dir, config: structuredClone(DEFAULT_CONFIG), source: "candidate", ...extra });
const has = (list, ...words) => list.some((m) => words.every((w) => m.includes(w)));

// ---- checkJourney -----------------------------------------------------------------------------

test("a valid journey has no errors and no warnings", () => {
  const dir = project();
  const r = check(dir, valid());
  assert.deepEqual(r, { errors: [], warnings: [] });
});

test("LIMITS is frozen and states the numbers", () => {
  assert.ok(Object.isFrozen(LIMITS));
  assert.deepEqual(LIMITS.steps, [1, 12]);
  assert.equal(LIMITS.label, 60);
});

test("top-level errors name the field and what to write", () => {
  const dir = project();
  assert.ok(check(dir, null).errors.length);
  assert.ok(check(dir, []).errors.length);
  for (const [mutate, field] of [
    [(d) => { d.version = 2; }, "version"],
    [(d) => { delete d.name; }, "name"],
    [(d) => { d.name = "bad name"; }, "name"],
    [(d) => { delete d.arrives; }, "arrives"],
    [(d) => { d.goal = "x".repeat(141); }, "goal"],
    [(d) => { d.value = ""; }, "value"],
    [(d) => { delete d.budget; }, "budget.steps"],
    [(d) => { d.budget = { steps: 0 }; }, "budget.steps"],
    [(d) => { d.budget = { steps: 2.5 }; }, "budget.steps"],
    [(d) => { d.steps = "no"; }, "steps"],
    [(d) => { d.steps = []; }, "steps"],
    [(d) => { d.steps = Array.from({ length: 13 }, (_, i) => ({ ...valid().steps[0], id: `s${i}` })); }, "steps"],
  ]) {
    const doc = valid();
    mutate(doc);
    const r = check(dir, doc);
    assert.ok(has(r.errors, field), `${field}: ${r.errors.join(" | ")}`);
  }
});

test("step errors name the step id and the field", () => {
  const dir = project();
  const cases = [
    [(s) => { s.id = "Bad_Id"; }, "id"],
    [(s) => { delete s.screen; }, "screen"],
    [(s) => { s.screen = "x".repeat(29); }, "screen"],
    [(s) => { delete s.label; }, "label"],
    [(s) => { s.label = "x".repeat(61); }, "label"],
    [(s) => { delete s.action; }, "action"],
    [(s) => { s.action = "x".repeat(81); }, "action"],
    [(s) => { delete s.purpose; }, "purpose"],
    [(s) => { s.purpose = "x".repeat(141); }, "purpose"],
    [(s) => { s.knows = "x".repeat(141); }, "knows"],
    [(s) => { s.image = "captures/done.png"; }, "shot"], // both
    [(s) => { delete s.shot; }, "shot"], // neither
    [(s) => { s.shot = "bad name!"; }, "shot"],
    [(s) => { s.shot = "no-such-shot"; }, "no-such-shot"],
    [(s) => { delete s.target; }, "target"],
    [(s) => { s.target = "missing-region"; }, "dropzone"], // lists the region names it has
    [(s) => { s.target = [0.5, 0.5, 0.4, 0.6]; }, "target"],
    [(s) => { s.target = [0, 0, 1.2, 1]; }, "target"],
    [(s) => { s.target = [0, 0, 1]; }, "target"],
    [(s) => { s.target = "dropzone"; s.image = "captures/done.png"; delete s.shot; }, "target"], // an image has no regions
  ];
  for (const [mutate, word] of cases) {
    const doc = valid();
    mutate(doc.steps[0]);
    const r = check(dir, doc);
    const id = doc.steps[0].id;
    assert.ok(r.errors.some((e) => e.includes(word) && (id === "Bad_Id" || e.includes(id))), `${word}: ${r.errors.join(" | ")}`);
  }
  const dup = valid();
  dup.steps[1].id = "drop-file";
  assert.ok(has(check(dir, dup).errors, "drop-file", "twice"));
});

test("a box target is accepted for a shot, and a region name for a shot only", () => {
  const dir = project();
  const doc = valid();
  doc.steps[0].target = [0.1, 0.1, 0.5, 0.5];
  assert.deepEqual(check(dir, doc).errors, []);
});

test("warnings: a missing picture, a label leaked into goal or knows, a tall picture", () => {
  const dir = project();
  const missing = valid();
  missing.steps[1].image = "captures/nope.png";
  assert.ok(has(check(dir, missing).warnings, "copy-link", "render"), "missing picture");
  assert.deepEqual(check(dir, missing).errors, []);

  const leakGoal = valid();
  leakGoal.goal = "I want to DROP A FILE HERE now.";
  assert.ok(has(check(dir, leakGoal).warnings, "goal", "Drop a file here"));
  const leakKnows = valid();
  leakKnows.steps[1].knows = "I pressed copy link before.";
  assert.ok(has(check(dir, leakKnows).warnings, "copy-link", "knows", "Copy link"));

  // a 160 x 100 picture against a 1280 x 800 viewport is fine; a 160 x 400 one is a scroll
  const tall = project();
  savePng(tall, "captures/tall.png", { width: 160, height: 400, channels: 3, data: new Uint8Array(160 * 400 * 3) });
  assert.deepEqual(check(tall, valid()).warnings, []);
  const shotTall = valid();
  savePng(tall, `${SHOTS}/home__empty__desktop/candidate.png`, { width: 160, height: 400, channels: 3, data: new Uint8Array(160 * 400 * 3) });
  assert.ok(has(check(tall, shotTall).warnings, "drop-file", "scroll"), check(tall, shotTall).warnings.join(" | "));
});

test("the source comes from the call, then the file, then the config", () => {
  const dir = project();
  const doc = valid();
  doc.source = "other"; // no other.png: the picture is missing
  assert.ok(has(checkJourney(doc, { root: dir, config: structuredClone(DEFAULT_CONFIG) }).warnings, "drop-file"));
  assert.deepEqual(checkJourney(doc, { root: dir, config: structuredClone(DEFAULT_CONFIG), source: "candidate" }).warnings, []);
  delete doc.source;
  assert.deepEqual(checkJourney(doc, { root: dir, config: structuredClone(DEFAULT_CONFIG) }).warnings, []);
});

// ---- files and hash -----------------------------------------------------------------------------

test("journeyFile resolves a name and a path", () => {
  const dir = project();
  assert.equal(journeyFile(dir, "first-share"), path.join(dir, ".agents/perceptual/journeys/first-share.json"));
  assert.equal(journeyFile(dir, "sub/x.json"), path.join(dir, "sub/x.json"));
  assert.equal(journeyFile(dir, "x.json"), path.join(dir, "x.json"));
  const abs = path.join(dir, "elsewhere", "j.json");
  assert.equal(journeyFile(dir, abs), abs);
  assert.throws(() => journeyFile(dir, "bad name"), (e) => e instanceof PlError && e.code === 2);
});

test("loadJourney reads a journey and throws a PlError on missing and on bad JSON", () => {
  const dir = project();
  write(dir, ".agents/perceptual/journeys/first-share.json", JSON.stringify(valid()));
  const { doc, file } = loadJourney(dir, "first-share");
  assert.equal(doc.name, "first-share");
  assert.equal(file, path.join(dir, ".agents/perceptual/journeys/first-share.json"));
  assert.throws(() => loadJourney(dir, "absent"), (e) => e instanceof PlError && e.code === 2 && e.message.includes("absent.json"));
  write(dir, "bad.json", "{ nope");
  assert.throws(() => loadJourney(dir, "bad.json"), (e) => e instanceof PlError && e.code === 2 && e.message.includes("bad.json"));
});

test("journeyHash is stable across key order and changes with a step", () => {
  const a = valid();
  const b = JSON.parse(JSON.stringify(a, Object.keys(a).sort()));
  b.steps = a.steps.map((s) => Object.fromEntries(Object.entries(s).reverse()));
  assert.match(journeyHash(a), /^[0-9a-f]{64}$/);
  assert.equal(journeyHash(a), journeyHash(b));
  const c = valid();
  c.steps[0].label = "Drop it";
  assert.notEqual(journeyHash(a), journeyHash(c));
});

test("resolveStep finds the picture, the box, the regions and the viewport", () => {
  const dir = project();
  const config = structuredClone(DEFAULT_CONFIG);
  const [shot, image] = valid().steps;
  const a = resolveStep(shot, { root: dir, config, source: "candidate" });
  assert.equal(a.image, path.join(dir, SHOTS, "home__empty__desktop", "candidate.png"));
  assert.deepEqual(a.box, [0.2, 0.3, 0.8, 0.7]);
  assert.deepEqual(a.regions, { dropzone: [0.2, 0.3, 0.8, 0.7] });
  assert.deepEqual(a.viewport, [1280, 800]);
  assert.equal(a.exists, true);
  const b = resolveStep(image, { root: dir, config, source: "candidate" });
  assert.equal(b.image, path.join(dir, "captures/done.png"));
  assert.deepEqual(b.box, [0.35, 0.5, 0.65, 0.58]);
  assert.deepEqual(b.regions, {});
  assert.equal(b.viewport, null);
  const none = resolveStep({ ...shot, target: "nope" }, { root: dir, config, source: "candidate" });
  assert.equal(none.box, null);
  const obj = project();
  write(obj, `${SHOTS}/home__empty__desktop/shot.json`, JSON.stringify({ name: "x", meta: { viewport: { width: 390, height: 844 } }, regions: {} }));
  assert.deepEqual(resolveStep(shot, { root: obj, config, source: "candidate" }).viewport, [390, 844]);
});

// ---- the sheet ---------------------------------------------------------------------------------

test("journeySheet fits the width, round-trips as a PNG, and draws a placeholder for a missing picture", () => {
  const dir = project();
  const config = structuredClone(DEFAULT_CONFIG);
  const doc = valid();
  doc.steps[1].image = "captures/nope.png";
  const resolved = doc.steps.map((s) => resolveStep(s, { root: dir, config, source: "candidate" }));
  const img = journeySheet(doc, resolved, { maxWidth: 900 });
  assert.ok(img.width <= 900 && img.height > 0);
  const back = decodePng(encodePng(img));
  assert.equal(back.width, img.width);
  assert.equal(back.height, img.height);
  // more than four screens wraps to a second row, still within the width
  const many = { ...valid(), steps: Array.from({ length: 6 }, (_, i) => ({ ...valid().steps[0], id: `s${i}`, screen: `S${i}` })) };
  const r6 = many.steps.map((s) => resolveStep(s, { root: dir, config, source: "candidate" }));
  const wide = journeySheet(many, r6, { maxWidth: 1200 });
  assert.ok(wide.width <= 1200);
  assert.ok(wide.height > journeySheet({ ...many, steps: many.steps.slice(0, 4) }, r6.slice(0, 4), { maxWidth: 1200 }).height);
});

// ---- the model -------------------------------------------------------------------------------------

const journeyOf = (screens) => ({
  ...valid(), budget: { steps: screens.length },
  steps: screens.map((screen, i) => ({ id: `step-${i + 1}`, image: "x.png", screen, target: [0.1, 0.1, 0.3, 0.2],
    label: `Label ${i + 1}`, action: `does thing ${i + 1}`, purpose: `Purpose ${i + 1}.` })),
});
const noNulls = (model) => assert.equal(JSON.stringify(model).includes("null"), false);

test("journeyModel passes checkModel for 1 step, 3 steps on 3 screens, 12 steps on 3 screens, and 7 runs", () => {
  const shapes = {
    "1 step": ["Home"],
    "2 steps on one screen": ["Home", "Home"],
    "3 steps on 3 screens": ["Home", "Upload", "Done"],
    "12 steps on 3 screens": [..."AAAABBBBCCCC"].map((c) => `Screen ${c}`),
    "7 runs": ["A", "B", "C", "D", "E", "F", "G"],
    "7 runs with repeats": ["A", "A", "B", "C", "C", "D", "E", "F", "G", "G"],
    "a screen visited twice": ["A", "B", "A"],
  };
  for (const [what, screens] of Object.entries(shapes)) {
    const out = journeyModel(journeyOf(screens));
    assert.equal(out.error, undefined, `${what}: ${out.error}`);
    const { errors } = checkModel(out.model);
    assert.deepEqual(errors, [], `${what}: ${errors.join(" | ")}`);
    noNulls(out.model);
    assert.equal(out.model.lens, "path");
    assert.equal(out.model.entities[0].id, "visitor");
    assert.equal(out.model.entities.at(-1).id, "value");
  }
});

test("journeyModel puts one entity per run, and none for steps within a run", () => {
  const { model } = journeyModel(journeyOf(["Home", "Home", "Done"]));
  assert.deepEqual(model.entities.map((e) => e.id), ["visitor", "screen-1", "screen-2", "value"]);
  assert.deepEqual(model.data.screens.map((r) => r.of), ["screen-1", "screen-2"]);
});

test("journeyModel with 8 runs names the step to split at", () => {
  const out = journeyModel(journeyOf(["A", "B", "C", "D", "E", "F", "G", "H"]));
  assert.equal(out.model, undefined);
  assert.match(out.error, /step-8/);
  assert.match(out.error, /split/i);
});

test("journeyModel with a report puts the hero on the weakest step and carries numbers only", () => {
  const doc = journeyOf(["Home", "Upload", "Done"]);
  const report = {
    scorecard: { weakest: "step-2" },
    steps: [
      { id: "step-1", target: { rank: 1, pull: 0.9 }, strong: 0.8, readers: null },
      { id: "step-2", target: { rank: null, pull: 0.1 }, strong: 0.7, readers: { hitRate: 0.25 } },
      { id: "step-3", target: { rank: 2, pull: 0.5 }, strong: 0.6, readers: { hitRate: 1 } },
    ],
  };
  const { model, error } = journeyModel(doc, report);
  assert.equal(error, undefined);
  assert.deepEqual(checkModel(model).errors, []);
  assert.equal(model.hero.beat, "run-2");
  noNulls(model);
  const rows = Object.fromEntries(model.data.steps.map((r) => [r.id, r]));
  assert.deepEqual(rows["step-1"], { id: "step-1", of: "screen-1", at: "run-1", rank: 1, pull: 0.9, strong: 0.8 });
  assert.deepEqual(rows["step-2"], { id: "step-2", of: "screen-2", at: "run-2", pull: 0.1, strong: 0.7, hit: 0.25, found: false });
  assert.equal(rows["step-3"].hit, 1);
  // with no report the hero is the last told beat
  const bare = journeyModel(doc).model;
  assert.equal(bare.hero.beat, "run-3");
  assert.equal(bare.data.steps, undefined);
});

// ---- the command ----------------------------------------------------------------------------------

function cliProject() {
  const dir = project();
  write(dir, ".agents/perceptual/journeys/first-share.json", JSON.stringify(valid()));
  return dir;
}

test("pl journey check: exit 1 on an error, 0 on warnings alone, json carries the lists", () => {
  const dir = cliProject();
  const ok = pl(dir, ["journey", "check", "first-share"]);
  assert.equal(ok.status, 0, ok.stderr);
  const bad = valid();
  delete bad.steps[0].label;
  write(dir, ".agents/perceptual/journeys/bad.json", JSON.stringify(bad));
  const r = pl(dir, ["journey", "check", "bad", "--json"]);
  assert.equal(r.status, 1, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.ok(doc.file.endsWith("bad.json") && doc.errors.length && Array.isArray(doc.warnings));
  const warn = valid();
  warn.steps[1].image = "captures/nope.png";
  write(dir, "warn.json", JSON.stringify(warn));
  const w = pl(dir, ["journey", "check", "./warn.json"]);
  assert.equal(w.status, 0, w.stderr);
  assert.match(w.stdout, /warning/);
  assert.equal(pl(dir, ["journey", "check", "absent"]).status, 2);
  assert.equal(pl(dir, ["journey", "check"]).status, 2);
});

test("pl journey sheet writes a PNG at the default path, or at --out", () => {
  const dir = cliProject();
  const r = pl(dir, ["journey", "sheet", "first-share", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  const file = JSON.parse(r.stdout).sheet;
  assert.equal(file, path.join(dir, ".agents/perceptual/runs/journeys/first-share.sheet.png"));
  const img = decodePng(fs.readFileSync(file));
  assert.ok(img.width > 0 && img.width <= 1568);
  const out = path.join(dir, "out", "s.png");
  const r2 = pl(dir, ["journey", "sheet", "first-share", "--out", out, "--max-width", "800"]);
  assert.equal(r2.status, 0, r2.stderr);
  assert.ok(decodePng(fs.readFileSync(out)).width <= 800);
  const empty = valid();
  empty.steps = [];
  write(dir, "empty.json", JSON.stringify(empty));
  assert.equal(pl(dir, ["journey", "sheet", "empty.json"]).status, 2);
});

test("pl journey model writes a model that passes checkModel, with or without a run's report", () => {
  const dir = cliProject();
  const r = pl(dir, ["journey", "model", "first-share", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  const file = JSON.parse(r.stdout).model;
  assert.equal(file, path.join(dir, ".agents/perceptual/runs/journeys/first-share.model.json"));
  assert.deepEqual(checkModel(JSON.parse(fs.readFileSync(file, "utf8"))).errors, []);
  assert.equal(pl(dir, ["journey", "model", "first-share", "--run", "nope"]).status, 2);
  write(dir, ".agents/perceptual/runs/r1/first-use.first-share.json", JSON.stringify({
    scorecard: { weakest: "copy-link" },
    steps: [{ id: "drop-file", target: { rank: 1, pull: 0.7 }, strong: 0.6, readers: null }, { id: "copy-link", target: { rank: null, pull: 0.1 }, strong: 0.5, readers: null }],
  }));
  const out = path.join(dir, "m.json");
  const r2 = pl(dir, ["journey", "model", "first-share", "--run", "r1", "--out", out]);
  assert.equal(r2.status, 0, r2.stderr);
  const model = JSON.parse(fs.readFileSync(out, "utf8"));
  assert.equal(model.hero.beat, "run-2");
  const split = journeyOf(["A", "B", "C", "D", "E", "F", "G", "H"]);
  write(dir, "long.json", JSON.stringify(split));
  const e = pl(dir, ["journey", "model", "long.json"]);
  assert.equal(e.status, 1);
  assert.match(e.stderr + e.stdout, /step-8/);
});

test("pl journey: --help exits 0, an unknown subcommand or flag exits 2, and a folder with no harness works", () => {
  const dir = cliProject();
  for (const args of [["journey", "--help"], ["journey", "check", "--help"], ["journey", "sheet", "--help"], ["journey", "model", "--help"]]) {
    const r = pl(dir, args);
    assert.equal(r.status, 0, args.join(" "));
    assert.match(r.stdout, /usage: pl\.mjs journey/);
  }
  assert.equal(pl(dir, ["journey", "frobnicate", "first-share"]).status, 2);
  assert.equal(pl(dir, ["journey"]).status, 2);
  assert.equal(pl(dir, ["journey", "check", "first-share", "--bogus"]).status, 2);
  assert.equal(pl(dir, ["journey", "check", "first-share", "--out", "x"]).status, 2, "a flag of another subcommand");

  // no .agents/perceptual/config.json: a journey of image steps, given by path, still works
  const bare = tempDir("pl-journey-bare-");
  savePng(bare, "a.png", lone(160, 100));
  const doc = valid();
  doc.steps = [{ id: "only", image: "a.png", screen: "Home", target: CTA, label: "Go", action: "clicks", purpose: "Start." }];
  write(bare, "j.json", JSON.stringify(doc));
  assert.equal(pl(bare, ["journey", "check", "j.json"]).status, 0);
  const s = pl(bare, ["journey", "sheet", "j.json", "--out", "s.png"]);
  assert.equal(s.status, 0, s.stderr);
  assert.ok(fs.existsSync(path.join(bare, "s.png")));
  assert.equal(pl(bare, ["journey", "model", "j.json", "--out", "m.json"]).status, 0);
});

test("pl journey names what it writes after the journey's own name, as first-use does, not after its file", () => {
  const dir = cliProject();
  write(dir, "drafts/candidate-path.json", JSON.stringify(valid()));
  const r = pl(dir, ["journey", "sheet", "drafts/candidate-path.json", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).sheet, path.join(dir, ".agents/perceptual/runs/journeys/first-share.sheet.png"));
});
