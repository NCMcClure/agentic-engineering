// first-use: a journey walked cold. The walk (neutral copies and prompts), the
// scoring of readers' answers, the findings and their ranking, the scorecard,
// and the deltas against an earlier run. Pictures are computed
// (design-ui-fixtures), never committed.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { PL, PLUGIN, runNode, tempDir, write } from "./design-fixtures.mjs";
import { CTA, lone, savePng, shouted, tiles } from "./design-ui-fixtures.mjs";

import { DEFAULT_THRESHOLDS, deltas, rankFindings, scoreAnswer, scorecard, stepFindings, thresholdsFor, walkPrompt }
  from "../../../plugins/agentic-engineering/skills/design/scripts/lib/first-use.mjs";
import { measureAttention } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/attention.mjs";
import { MODEL } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/saliency.mjs";
import { decodePng } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/png.mjs";

const T = DEFAULT_THRESHOLDS;
const ENV = { PL_RUN: "", PL_DIR: "", PL_SHOTS_DIR: "" };
const pl = (dir, args) => runNode(PL, args, { cwd: dir, env: ENV });
const RUNS = ".agents/perceptual/runs";

// ---- thresholds -----------------------------------------------------------------------------------

test("the default thresholds are frozen and carry the calibrated numbers", () => {
  assert.ok(Object.isFrozen(DEFAULT_THRESHOLDS));
  assert.deepEqual({ ...DEFAULT_THRESHOLDS }, {
    strongShare: 0.7, strongMax: 3, edgeDensityMax: 0.085, rankMax: 3, strengthMin: 0.18, pullMin: 1, targetMinCss: 24, hitPad: 0.04, readerMiss: 0.5,
  });
});

test("thresholdsFor: defaults, an override, and unknown or non-number keys ignored with notes", () => {
  const plain = thresholdsFor({});
  assert.deepEqual(plain.thresholds, { ...T });
  assert.deepEqual(plain.notes, []);
  assert.deepEqual(thresholdsFor(null).thresholds, { ...T });

  const over = thresholdsFor({ firstUse: { thresholds: { rankMax: 5, bogus: 1, strongMax: "many", pullMin: Number.NaN } } });
  assert.equal(over.thresholds.rankMax, 5);
  assert.equal(over.thresholds.strongMax, T.strongMax);
  assert.equal(over.thresholds.pullMin, T.pullMin);
  assert.ok(!("bogus" in over.thresholds));
  assert.equal(over.notes.length, 3);
  for (const word of ["bogus", "strongMax", "pullMin"]) assert.ok(over.notes.some((n) => n.includes(word)), word);
});

// ---- the walk prompt -----------------------------------------------------------------------------

const JOURNEY = {
  version: 1, name: "zebra-journey", arrives: "From a link.", goal: "I want to send a big file to someone.", value: "The link is ready.",
  budget: { steps: 2 }, source: "candidate",
  steps: [
    { id: "quokka-step", image: "captures/one.png", screen: "Wombat Home", target: CTA, label: "Platypus Button",
      action: "drops a narwhal file", purpose: "Hand over the ocelot.", value: "ignored" },
    { id: "gecko-step", image: "captures/two.png", screen: "Heron Done", target: [0.3, 0.3, 0.6, 0.5], label: "Copy link",
      action: "copies the pangolin", purpose: "Hand over the link.", knows: "I just uploaded my file." },
  ],
};

test("walkPrompt gives the picture, the goal and what is known, and nothing about the product", () => {
  const first = walkPrompt(JOURNEY, JOURNEY.steps[0], "/tmp/pl-walk-x/screen.png");
  assert.ok(first.includes("/tmp/pl-walk-x/screen.png"));
  assert.ok(first.includes("What you want: I want to send a big file to someone."));
  assert.ok(!first.includes("What you already know"));
  const second = walkPrompt(JOURNEY, JOURNEY.steps[1], "/tmp/pl-walk-y/screen.png");
  assert.ok(second.includes("What you already know: I just uploaded my file."));
  assert.match(second.trimEnd().split("\n").at(-1), /JSON/);
  for (const [prompt, step] of [[first, JOURNEY.steps[0]], [second, JOURNEY.steps[1]]]) {
    for (const secret of [step.id, step.screen, step.label, step.action, step.purpose, JOURNEY.name, JOURNEY.value, JOURNEY.arrives]) {
      assert.ok(!prompt.includes(secret), `the prompt leaks '${secret}'`);
    }
  }
  assert.ok(!first.includes("candidate") && !first.includes("one.png"));
});

// ---- scoreAnswer ---------------------------------------------------------------------------------------

const STEP = { id: "s", label: "Copy link" };
const BOX = [0.4, 0.4, 0.6, 0.5];
const REGIONS = { dropzone: [0.1, 0.1, 0.3, 0.3], header: [0, 0, 1, 0.1] };
const answer = (over = {}) => ({
  purpose: "share a file", purposeMatch: "yes",
  act: { what: "use it", label: "Something else", point: [0.9, 0.9], sure: "yes", ...over }, alternatives: [], unclear: ["x"],
});
const score = (a, step = STEP, box = BOX) => scoreAnswer(step, a, box, REGIONS, T);

test("scoreAnswer: an exact label is a hit wherever the point is, ignoring case, spacing and punctuation", () => {
  const r = score(answer({ label: "  COPY   link! ", point: [0.9, 0.9] }));
  assert.equal(r.where, "hit");
  assert.equal(r.label, "  COPY   link! ");
  assert.equal(r.purposeMatch, "yes");
  assert.equal(r.sure, "yes");
  assert.deepEqual(r.unclear, ["x"]);
  assert.equal(r.purpose, "share a file");
});

test("scoreAnswer: a contained label is a hit when the shorter is 3 characters or more", () => {
  assert.equal(score(answer({ label: "Copy", point: null }), { label: "Copy link" }).where, "hit");
  assert.equal(score(answer({ label: "Copy link to clipboard", point: null })).where, "hit");
  assert.equal(score(answer({ label: "Go", point: null }), { label: "Google" }).where, "miss");
  assert.equal(score(answer({ label: "Google", point: null }), { label: "Go" }).where, "miss");
});

test("scoreAnswer: a point inside the box grown by the pad is a hit, one outside is a miss that names the region", () => {
  assert.equal(score(answer({ label: null, point: [0.5, 0.45] })).where, "hit");
  assert.equal(score(answer({ label: null, point: [0.5, 0.5 + 0.039] })).where, "hit");
  assert.equal(score(answer({ label: null, point: [0.5, 0.5 + 0.041] })).where, "miss");
  const miss = score(answer({ label: "Other", point: [0.2, 0.2] }));
  assert.equal(miss.where, "miss");
  assert.equal(miss.on, "dropzone");
  assert.deepEqual(miss.point, [0.2, 0.2]);
  assert.equal(score(answer({ label: "Other", point: [0.9, 0.9] })).on, null);
  assert.equal(score(answer({ label: "Other", point: [0.5, 0.05] })).on, "header");
});

test("scoreAnswer: nothing, or no label and no point, is none", () => {
  assert.equal(score(answer({ what: "nothing", label: null, point: null })).where, "none");
  assert.equal(score(answer({ what: "Nothing", label: "Copy link", point: [0.5, 0.45] })).where, "none");
  assert.equal(score(answer({ what: "look around", label: null, point: null })).where, "none");
  assert.equal(score(answer({ what: "nothing", label: null, point: null })).on, null);
});

// ---- stepFindings -----------------------------------------------------------------------------------

const doc = (over = {}, target = {}) => ({
  id: "s", flat: false, strong: 1, edgeDensity: 0.05, looks: 4, readers: null,
  target: { rank: 1, pull: 2, strength: 1, areaShare: 0.05, cssSize: [100, 40], ...target }, ...over,
});

test("stepFindings: a clear step raises nothing", () => {
  assert.deepEqual(stepFindings(doc(), T), []);
});

test("stepFindings: rank and pull boundaries", () => {
  assert.deepEqual(stepFindings(doc({}, { rank: 3 }), T), []);
  assert.deepEqual(stepFindings(doc({}, { rank: 4 }), T), ["outcompeted"]);
  assert.deepEqual(stepFindings(doc({}, { rank: null, pull: 1 }), T), ["outcompeted"]);
  assert.deepEqual(stepFindings(doc({}, { rank: null, pull: 0.99 }), T), ["unnoticed"]);
  assert.deepEqual(stepFindings(doc({}, { rank: 1, pull: 0.2 }), T), []);
});

test("stepFindings: a target that is reached but faint beside look 1 is outcompeted", () => {
  // The faint button beside a loud block is look 2 on a page of two things, at 0.11 of the block's strength.
  assert.deepEqual(stepFindings(doc({}, { rank: 2, strength: 0.17 }), T), ["outcompeted"]);
  assert.deepEqual(stepFindings(doc({}, { rank: 2, strength: 0.18 }), T), []);
  assert.deepEqual(stepFindings(doc({}, { rank: 1, strength: 0.1 }), T), [], "look 1 is never out-shouted");
});

test("stepFindings: busy, scattered and small boundaries", () => {
  assert.deepEqual(stepFindings(doc({ edgeDensity: 0.085 }), T), []);
  assert.deepEqual(stepFindings(doc({ edgeDensity: 0.0851 }), T), ["noisy"]);
  assert.deepEqual(stepFindings(doc({ strong: 3 }), T), []);
  assert.deepEqual(stepFindings(doc({ strong: 4 }), T), ["scattered"]);
  assert.deepEqual(stepFindings(doc({}, { cssSize: [24, 24] }), T), []);
  assert.deepEqual(stepFindings(doc({}, { cssSize: [23, 80] }), T), ["small"]);
  assert.deepEqual(stepFindings(doc({}, { cssSize: [80, 23] }), T), ["small"]);
  assert.deepEqual(stepFindings(doc({}, { cssSize: undefined }), T), []);
});

test("stepFindings: readers at the miss boundary", () => {
  const readers = (hitRate, purposeShare) => ({ n: 4, hits: hitRate * 4, hitRate, purposeShare, answers: [] });
  assert.deepEqual(stepFindings(doc({ readers: readers(0.51, 0.51) }), T), []);
  assert.deepEqual(stepFindings(doc({ readers: readers(0.5, 1) }), T), ["misled"]);
  assert.deepEqual(stepFindings(doc({ readers: readers(1, 0.5) }), T), ["misread"]);
  assert.deepEqual(stepFindings(doc({ readers: readers(0, 0) }), T), ["misled", "misread"]);
});

test("stepFindings: a flat screen raises no pixel finding, only reader ones", () => {
  const flat = doc({ flat: true, strong: 9, edgeDensity: 0.5 }, { rank: null, pull: 0, cssSize: [3, 3] });
  assert.deepEqual(stepFindings(flat, T), []);
  const withReaders = { ...flat, readers: { n: 2, hits: 0, hitRate: 0, purposeShare: 1, answers: [] } };
  assert.deepEqual(stepFindings(withReaders, T), ["misled"]);
});

// ---- rankFindings and scorecard -----------------------------------------------------------------

const journey3 = { name: "j", budget: { steps: 3 }, steps: [{ id: "a" }, { id: "b" }, { id: "c" }] };
const reader = (hitRate, purposeShare = 1, labels = []) => ({
  n: 3, hits: Math.round(hitRate * 3), hitRate, purposeShare,
  answers: labels.map((label) => ({ where: label === "Copy link" ? "hit" : "miss", label })),
});
function steps3() {
  const a = { ...doc({ id: "a", sheet: "a.png" }, { rank: 5, pull: 0.6 }), readers: null, leader: "nav-signup" };
  const b = { ...doc({ id: "b", sheet: "b.png", edgeDensity: 0.1 }), readers: reader(0, 1, ["Sign up", "Sign up", "Copy link"]) };
  const c = { ...doc({ id: "c", sheet: "c.png" }), readers: reader(1, 0.2, ["Copy link", "Copy link", "Copy link"]) };
  for (const s of [a, b, c]) s.findings = stepFindings(s, T);
  return [a, b, c];
}

test("rankFindings: tier 1 reader plus pixel, tier 2 reader alone and detour, tier 3 pixel alone", () => {
  const steps = steps3();
  const found = rankFindings(steps, { ...journey3, budget: { steps: 2 } }, T);
  assert.deepEqual(found.map((f) => [f.rank, f.tier, f.step, f.kind]), [
    [1, 1, "b", "misled"],
    [2, 2, "c", "misread"],
    [3, 2, null, "detour"],
    [4, 3, "a", "outcompeted"],
    [5, 3, "b", "noisy"],
  ]);
  assert.equal(found[0].look, "b.png");
  assert.match(found[0].evidence, /2 of 3 readers would use 'Sign up' instead/);
  assert.match(found[3].evidence, /look 5 of 4|rank 5|look 5/);
  assert.match(found[3].evidence, /0\.6/);
  assert.match(found[3].evidence, /nav-signup/);
  assert.match(found[2].evidence, /3 steps.*budget of 2/);
  assert.ok(found.every((f) => typeof f.evidence === "string" && f.evidence.length > 10));
  assert.deepEqual(rankFindings(steps, journey3, T).filter((f) => f.kind === "detour"), []);
});

test("rankFindings: within a tier, step order and then the fixed kind order", () => {
  const s = { ...doc({ id: "a", edgeDensity: 0.1, strong: 5 }, { rank: 6 }), readers: null };
  s.findings = stepFindings(s, T);
  assert.deepEqual(s.findings.sort(), ["noisy", "outcompeted", "scattered"]);
  const found = rankFindings([s], { name: "j", budget: { steps: 1 }, steps: [{ id: "a" }] }, T);
  assert.deepEqual(found.map((f) => f.kind), ["outcompeted", "scattered", "noisy"]);
});

test("scorecard: reach, looks to value with a null rank, readers, finding counts and the weakest step", () => {
  const steps = steps3();
  const card = scorecard(steps, journey3, T);
  assert.equal(card.steps, 3);
  assert.deepEqual(card.budget, 3);
  assert.equal(card.readers, 3);
  assert.equal(card.reach, 0); // step a has no readers, so the leading run stops at once
  assert.equal(card.looksToValue, 5 + 1 + 1);
  assert.equal(card.weakest, "b");
  assert.deepEqual(card.findings, { outcompeted: 1, noisy: 1, misled: 1, misread: 1 });

  const unplaced = steps3();
  unplaced[0].target.rank = null;
  assert.equal(scorecard(unplaced, journey3, T).looksToValue, 4 + 1 + 1 + 1);

  const readerSteps = steps3().map((s, i) => ({ ...s, readers: reader(i === 2 ? 0.2 : 1) }));
  readerSteps.forEach((s) => { s.findings = stepFindings(s, T); });
  assert.equal(scorecard(readerSteps, journey3, T).reach, 2);
  const none = steps3().map((s) => ({ ...s, readers: null }));
  none.forEach((s) => { s.findings = stepFindings(s, T); });
  const bare = scorecard(none, journey3, T);
  assert.equal(bare.reach, null);
  assert.equal(bare.readers, 0);
});

test("scorecard: weakest breaks ties by the worse rank, a null rank worst, then the earlier step", () => {
  const mk = (id, rank) => {
    const s = { ...doc({ id }, { rank }), readers: reader(0, 0) };
    s.findings = stepFindings(s, T);
    return s;
  };
  const j = { name: "j", budget: { steps: 3 }, steps: [{ id: "a" }, { id: "b" }, { id: "c" }] };
  assert.equal(scorecard([mk("a", 2), mk("b", 3), mk("c", 1)], j, T).weakest, "b");
  assert.equal(scorecard([mk("a", 2), mk("b", null), mk("c", 3)], j, T).weakest, "b");
  assert.equal(scorecard([mk("a", 2), mk("b", 2), mk("c", 2)], j, T).weakest, "a");
  const clear = [{ ...doc({ id: "a" }), findings: [] }];
  assert.equal(scorecard(clear, { name: "j", budget: { steps: 1 }, steps: [{ id: "a" }] }, T).weakest, null);
});

// ---- deltas ----------------------------------------------------------------------------------------

function report(over = {}) {
  const steps = steps3();
  const j = { ...journey3, budget: { steps: 2 } };
  const findings = rankFindings(steps, j, T);
  return { journey: "j", journeyHash: "h1", model: MODEL, thresholds: { ...T }, steps, findings, scorecard: scorecard(steps, j, T), ...over };
}

test("deltas: changed numbers only, and findings resolved, new and still", () => {
  const before = report();
  const nowSteps = steps3();
  nowSteps[0].target = { ...nowSteps[0].target, rank: 1, pull: 2 };
  nowSteps[0].findings = stepFindings(nowSteps[0], T);
  nowSteps[2].findings = [...nowSteps[2].findings, "scattered"];
  const j = { ...journey3, budget: { steps: 2 } };
  const now = report({ steps: nowSteps, findings: rankFindings(nowSteps, j, T), scorecard: scorecard(nowSteps, j, T) });
  const d = deltas(now, before);
  assert.deepEqual(d.steps.a.rank, [5, 1]);
  assert.deepEqual(d.steps.a.pull, [0.6, 2]);
  assert.ok(!("b" in d.steps), "an unchanged step is left out");
  assert.deepEqual(d.findings.resolved, ["a:outcompeted"]);
  assert.deepEqual(d.findings.new, ["c:scattered"]);
  assert.deepEqual(d.findings.still.sort(), ["b:misled", "b:noisy", "c:misread", "journey:detour"].sort());
  assert.deepEqual(d.scorecard.looksToValue, [7, 3]);
  assert.ok(!("steps" in d.scorecard), "an unchanged number is left out");
  assert.deepEqual(d.notes, []);
});

test("deltas: a changed journey, model or threshold set is noted", () => {
  const before = report();
  assert.equal(deltas(report(), before).notes.length, 0);
  const a = deltas(report({ journeyHash: "h2" }), before);
  assert.equal(a.notes.length, 1);
  assert.match(a.notes[0], /journey/);
  const b = deltas(report({ model: "other/2" }), before);
  assert.equal(b.notes.length, 1);
  assert.match(b.notes[0], /model/);
  const c = deltas(report({ thresholds: { ...T, rankMax: 5 } }), before);
  assert.equal(c.notes.length, 1);
  assert.match(c.notes[0], /threshold/);
  assert.match(a.notes[0], /unlike/);
});

// ---- the CLI ---------------------------------------------------------------------------------------------

// the faint control of `shouted` is look 2, which is fine; a target on bare page is never looked at
const HIDDEN = [0.05, 0.7, 0.25, 0.9];

function project() {
  const dir = tempDir("pl-first-use-");
  write(dir, ".agents/perceptual/config.json", JSON.stringify({ version: 1 }));
  savePng(dir, "captures/first.png", lone(320, 200));
  savePng(dir, "captures/second.png", shouted(320, 200).img);
  write(dir, ".agents/perceptual/journeys/first-share.json", JSON.stringify({
    version: 1, name: "first-share", arrives: "From a link.", goal: "I want to send a big file to someone.",
    value: "The link is ready.", budget: { steps: 2 }, source: "candidate",
    steps: [
      { id: "start-share", image: "captures/first.png", screen: "Welcome", target: CTA, label: "Start sharing",
        action: "starts a share", purpose: "Begin a share." },
      { id: "copy-link", image: "captures/second.png", screen: "Ready", target: HIDDEN, label: "Copy link",
        action: "copies the link", purpose: "Hand over the link.", knows: "I just uploaded my file." },
    ],
  }, null, 2));
  return dir;
}

const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const rd = (answers, extra = {}) => ({ journey: "first-share", by: "person", answers, ...extra });
const ans = (label, point, purposeMatch = "yes") => ({
  purpose: "a screen", purposeMatch, act: { what: "use it", label, point, sure: "yes" }, alternatives: [], unclear: [],
});

test("first-use --help exits 0 and names both subcommands", () => {
  const r = pl(tempDir("pl-first-use-help-"), ["first-use", "--help"]);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /walk/);
  assert.match(r.stdout, /score/);
  assert.equal(pl(tempDir("pl-first-use-help-"), ["first-use", "walk", "--help"]).status, 0);
  assert.equal(pl(tempDir("pl-first-use-help-"), ["first-use"]).status, 2);
  assert.equal(pl(tempDir("pl-first-use-help-"), ["first-use", "dance", "x"]).status, 2);
});

test("walk writes neutral copies, a key apart from them, and prompts that give nothing away", () => {
  const dir = project();
  const r = pl(dir, ["first-use", "walk", "first-share", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.journey, "first-share");
  assert.equal(out.steps.length, 2);
  for (const s of out.steps) {
    assert.ok(fs.existsSync(s.image));
    assert.equal(path.basename(s.image), "screen.png");
    assert.ok(path.basename(path.dirname(s.image)).startsWith("pl-walk-"));
    for (const secret of ["start-share", "copy-link", "first-share", "Welcome", "Ready", "first.png", "second.png"]) {
      assert.ok(!s.image.includes(secret), `the path leaks '${secret}'`);
      assert.ok(!s.prompt.includes(secret), `the prompt leaks '${secret}'`);
    }
    assert.ok(s.prompt.includes(s.image));
    assert.ok(s.prompt.includes("I want to send a big file to someone."));
    assert.ok(decodePng(fs.readFileSync(s.image)).width <= 1568);
  }
  assert.equal(out.steps[0].image === out.steps[1].image, false);
  assert.ok(out.steps[1].prompt.includes("I just uploaded my file."));
  assert.ok(!out.steps[0].prompt.includes("already know"));
  const key = read(out.key);
  assert.equal(path.relative(dir, out.key), path.join(RUNS, "first-use", "first-share.walk.json"));
  assert.equal(key.journey, "first-share");
  assert.equal(key.source, "candidate");
  assert.deepEqual(key.steps.map((s) => s.step), ["start-share", "copy-link"]);
  assert.equal(key.steps[0].image, out.steps[0].image);
  assert.equal(key.steps[0].from, path.join(dir, "captures", "first.png"));
  assert.ok(typeof key.made === "string");

  const text = pl(dir, ["first-use", "walk", "first-share"]);
  assert.equal(text.status, 0);
  assert.match(text.stdout, /^step start-share$/m);
  assert.match(text.stdout, /^step copy-link$/m);
});

test("walk scales a wide picture to 1568 px and exits 2 on a missing picture or a journey with errors", () => {
  const dir = project();
  savePng(dir, "captures/first.png", lone(2000, 500));
  const r = JSON.parse(pl(dir, ["first-use", "walk", "first-share", "--json"]).stdout);
  const img = decodePng(fs.readFileSync(r.steps[0].image));
  assert.equal(img.width, 1568);
  assert.equal(img.height, 392);

  fs.rmSync(path.join(dir, "captures/second.png"));
  const missing = pl(dir, ["first-use", "walk", "first-share"]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /second\.png/);

  const bad = project();
  write(bad, "bad.json", JSON.stringify({ version: 1, name: "bad" }));
  const e = pl(bad, ["first-use", "walk", "bad.json"]);
  assert.equal(e.status, 2);
  assert.match(e.stderr, /arrives/);
});

test("score without answers exits 0, writes the report and both kinds of sheet, and says the cold walk was not run", () => {
  const dir = project();
  const r = pl(dir, ["first-use", "score", "first-share", "--run", "r1", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  const rep = JSON.parse(r.stdout);
  const file = path.join(dir, RUNS, "r1", "first-use.first-share.json");
  assert.deepEqual(read(file), rep);
  assert.equal(rep.journey, "first-share");
  assert.equal(rep.source, "candidate");
  assert.equal(rep.run, "r1");
  assert.equal(rep.model, MODEL);
  assert.deepEqual(rep.thresholds, { ...T });
  assert.equal(rep.by, null);
  assert.match(rep.journeyHash, /^[0-9a-f]{64}$/);
  assert.equal(rep.against, null);
  assert.equal(rep.deltas, null);
  assert.ok(rep.notes.includes("No reader answers: the cold walk was not run, so these findings are from pixels only."));
  assert.equal(rep.steps.length, 2);
  for (const s of rep.steps) {
    assert.equal(s.readers, null);
    assert.ok(fs.existsSync(s.attention), s.attention);
    assert.ok(fs.existsSync(s.sheet), s.sheet);
    assert.ok(fs.existsSync(path.join(dir, RUNS, "r1", s.id, "attention.candidate.json")));
    assert.ok(fs.existsSync(path.join(dir, RUNS, "r1", s.id, "attention.candidate.png")));
  }
  assert.ok(fs.existsSync(rep.sheet));
  assert.equal(path.basename(rep.sheet), "journey.first-share.png");
  assert.equal(rep.steps[0].target.rank, 1);
  assert.deepEqual(rep.steps[0].findings, []);
  assert.ok(rep.steps[1].findings.length > 0, "the shouted-down target raises a pixel finding");
  assert.ok(rep.steps[1].findings.some((k) => k === "unnoticed" || k === "outcompeted"));
  assert.equal(rep.scorecard.readers, 0);
  assert.equal(rep.scorecard.reach, null);
  assert.equal(rep.scorecard.weakest, "copy-link", "no reader findings, so the step with the most pixel findings");
  assert.ok(rep.findings.every((f) => f.tier === 3));

  const text = pl(dir, ["first-use", "score", "first-share", "--run", "r1b", "--no-sheets"]);
  assert.equal(text.status, 0);
  assert.match(text.stdout, /\[tier 3\] copy-link/);
  assert.match(text.stdout, /first-use\.first-share\.json/);
  const bare = read(path.join(dir, RUNS, "r1b", "first-use.first-share.json"));
  assert.equal(bare.sheet, null);
  assert.equal(bare.steps[0].sheet, null);
  assert.ok(!fs.existsSync(path.join(dir, RUNS, "r1b", "start-share", "attention.candidate.png")));
  assert.ok(fs.existsSync(path.join(dir, RUNS, "r1b", "start-share", "attention.candidate.json")));
});

test("score with answers: a hit on step 1 and a miss on step 2 put misled on step 2 at tier 1, and weakest there", () => {
  const dir = project();
  write(dir, "answers.json", JSON.stringify(rd({
    "start-share": [ans("Start sharing", [0.5, 0.49]), ans("Start sharing", null)],
    "copy-link": [ans("Buy now", [0.7, 0.5], "no"), ans("Buy now", [0.7, 0.5], "partly"), ans("Copy link", [0.2, 0.49], "yes")],
  })));
  const r = pl(dir, ["first-use", "score", "first-share", "--answers", "answers.json", "--run", "r1", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  const rep = JSON.parse(r.stdout);
  assert.equal(rep.by, "person");
  const [s1, s2] = rep.steps;
  assert.equal(s1.readers.n, 2);
  assert.equal(s1.readers.hitRate, 1);
  assert.equal(s2.readers.n, 3);
  assert.equal(s2.readers.hits, 1);
  assert.ok(Math.abs(s2.readers.hitRate - 1 / 3) < 1e-9);
  assert.ok(Math.abs(s2.readers.purposeShare - (1 + 0.5) / 3) < 1e-9);
  assert.deepEqual(s2.readers.answers.map((a) => a.where), ["miss", "miss", "hit"]);
  assert.ok(s2.findings.includes("misled"));
  assert.ok(s2.findings.length > 1, "its pixel finding too");
  assert.equal(rep.findings[0].tier, 1);
  assert.equal(rep.findings[0].step, "copy-link");
  assert.equal(rep.findings[0].kind, "misled");
  assert.match(rep.findings[0].evidence, /2 of 3 readers would use 'Buy now' instead/);
  assert.equal(rep.scorecard.weakest, "copy-link");
  assert.equal(rep.scorecard.readers, 3);
  assert.equal(rep.scorecard.reach, 1);
  assert.ok(!rep.notes.some((n) => n.includes("cold walk was not run")));
  const sheet = decodePng(fs.readFileSync(s2.sheet));
  assert.ok(sheet.width > 100);

  const text = pl(dir, ["first-use", "score", "first-share", "--answers", "answers.json", "--run", "r2", "--no-sheets"]);
  assert.match(text.stdout, /1\. \[tier 1\] copy-link misled: /);
});

test("a second score finds the first run on its own and reports what was resolved", () => {
  const dir = project();
  write(dir, "answers.json", JSON.stringify(rd({ "copy-link": [ans("Buy now", [0.7, 0.5], "no")] })));
  const first = JSON.parse(pl(dir, ["first-use", "score", "first-share", "--answers", "answers.json", "--run", "a-first", "--json"]).stdout);
  assert.ok(first.findings.some((f) => f.step === "copy-link"));
  savePng(dir, "captures/second.png", lone(320, 200));
  write(dir, ".agents/perceptual/journeys/first-share.json", JSON.stringify({
    ...read(path.join(dir, ".agents/perceptual/journeys/first-share.json")),
    steps: read(path.join(dir, ".agents/perceptual/journeys/first-share.json")).steps.map((s) => (s.id === "copy-link" ? { ...s, target: CTA } : s)),
  }));
  const r = pl(dir, ["first-use", "score", "first-share", "--run", "b-second", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  const rep = JSON.parse(r.stdout);
  assert.equal(rep.against, "a-first");
  assert.ok(rep.deltas.findings.resolved.some((k) => k.startsWith("copy-link:")));
  assert.deepEqual(rep.deltas.findings.new, []);
  assert.equal(rep.deltas.steps["copy-link"].rank[1], 1);
  assert.ok(rep.deltas.notes.some((n) => /journey/.test(n)), "the journey file changed");
  const text = pl(dir, ["first-use", "score", "first-share", "--run", "c-third", "--against", "a-first", "--no-sheets"]);
  assert.equal(text.status, 0);
  assert.match(text.stdout, /against a-first/);
  assert.match(text.stdout, /resolved/);
  assert.equal(pl(dir, ["first-use", "score", "first-share", "--run", "d", "--against", "nope"]).status, 2);
  const out = path.join(dir, "elsewhere");
  assert.equal(pl(dir, ["first-use", "score", "first-share", "--out", out, "--no-sheets"]).status, 0);
  assert.ok(fs.existsSync(path.join(out, "first-use.first-share.json")));
});

test("malformed answers exit 2 and name the step", () => {
  const dir = project();
  const bad = (answers, extra) => {
    write(dir, "bad.json", JSON.stringify(rd(answers, extra)));
    return pl(dir, ["first-use", "score", "first-share", "--answers", "bad.json", "--run", "x", "--no-sheets"]);
  };
  const good = ans("Copy link", [0.5, 0.5]);
  let r = bad({ "no-such-step": [good] });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no-such-step/);
  r = bad({ "copy-link": [{ purposeMatch: "yes", purpose: "x" }] });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /copy-link/);
  assert.match(r.stderr, /act/);
  for (const point of [[0.5], [1.2, 0.5], ["a", "b"], "centre"]) {
    r = bad({ "copy-link": [{ ...good, act: { ...good.act, point } }] });
    assert.equal(r.status, 2, JSON.stringify(point));
    assert.match(r.stderr, /copy-link/);
    assert.match(r.stderr, /point/);
  }
  r = bad({ "copy-link": [{ ...good, purposeMatch: "maybe" }] });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /copy-link/);
  assert.match(r.stderr, /purposeMatch/);
  r = bad({ "start-share": [good] }, { journey: "other" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /other/);
  write(dir, "bad.json", "{ nope");
  assert.equal(pl(dir, ["first-use", "score", "first-share", "--answers", "bad.json", "--run", "x"]).status, 2);
  assert.equal(pl(dir, ["first-use", "score", "first-share", "--answers", "absent.json", "--run", "x"]).status, 2);
  assert.equal(bad({ "copy-link": [good] }).status, 0);
});

test("score exits 2 on a missing picture", () => {
  const dir = project();
  fs.rmSync(path.join(dir, "captures/first.png"));
  const r = pl(dir, ["first-use", "score", "first-share", "--run", "x"]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /first\.png/);
});

test("the command reads the plugin's own files only", () => {
  const text = fs.readFileSync(path.join(PLUGIN, "scripts", "lib", "first-use.mjs"), "utf8");
  for (const m of text.matchAll(/from "(\.\.?\/[^"]+)"/g)) assert.ok(!m[1].startsWith("../../../"), m[1]);
});

test("the earlier run is the newest by when it was made, not by how its folder sorts", () => {
  const dir = project();
  assert.equal(pl(dir, ["first-use", "score", "first-share", "--run", "zzz-first", "--no-sheets"]).status, 0);
  assert.equal(pl(dir, ["first-use", "score", "first-share", "--run", "aaa-second", "--no-sheets"]).status, 0);
  const r = pl(dir, ["first-use", "score", "first-share", "--no-sheets", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).against, "aaa-second", "a run named zzz sorts last but was made first");
});

test("the strength floor parts a faint target from a quiet one at every capture size", () => {
  for (const [w, h] of [[320, 200], [640, 400], [1440, 900]]) {
    const s = shouted(w, h), faint = measureAttention(s.img, { target: { name: null, box: s.target } });
    assert.deepEqual(stepFindings({ flat: false, strong: 1, edgeDensity: 0, readers: null, target: faint.target }, T), ["outcompeted"], `faint at ${w}`);
    const quiet = measureAttention(tiles(w, h, { odd: 5 }).img);
    assert.ok(quiet.peaks[1].strength > T.strengthMin, `a quiet tile at ${w} is ${quiet.peaks[1].strength}`);
  }
});
