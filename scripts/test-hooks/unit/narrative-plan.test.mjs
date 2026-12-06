// plugins/agentic-engineering/lib/narrative-plan.mjs: what a plan.json must be,
// who may mark it accepted, and whether a deck, a cut or a draft serves its
// beats. Every case is the factory's plan with one edit, the reason in the
// title, and no plan is read from a fixture file. The rules are tested on the
// functions and the wording and exit codes on the command line, since a route
// reads those lines back to the person.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  COMMANDS, CONTEXTS, KINDS, LIMITS, NEEDS_SOURCE, PASS_COVERAGE, PASS_SHAPE, SCALES, STATES, STATUSES, STRUCTURES,
  accept, checkPlan, cleanProse, coverage, covers, main, markerProblems, planStates, proseUnits, readPlan, sealOf, skeleton, unitsOf,
} from "../../../plugins/agentic-engineering/lib/narrative-plan.mjs";
import { REPO, runNode, tempDir, write } from "./helpers.mjs";

const SCRIPT = "plugins/agentic-engineering/lib/narrative-plan.mjs";
const ON = "2026-01-15";
const SEAL = /^\d{4}-\d{2}-\d{2}:[0-9a-f]{12}$/;
// What no line this checker prints may say: it checks shape, and never calls a story good.
const FORBIDDEN = new RegExp(["valid", "story works", "complete"].join("|"), "i");
/** What check says of an accepted record that no longer matches its seal: the person first, then the two ways back. */
const changed = (label, back = "proposed", on = ON) => `${label} changed since accepted on ${on}: show the person the change; after their yes run accept on it again, or set it back to ${back}`;
const SENTENCES = "is more than one sentence: if it is one, rephrase it so that no full stop is followed by a capital letter (a title such as Dr. reads as an ending)";
const PICK = "no storyline is picked: a full plan is accepted on one picked storyline, so write one to three and run accept storyline:<id> after the person's pick";

/** A full answer-first plan, drafted and not yet accepted, with nothing to find in it. */
const valid = () => ({
  schema: 1,
  name: "pricing-memo",
  title: "Why the team tier needs a new price",
  kind: "memo",
  scale: "full",
  structure: "answer-first",
  status: "draft",
  contract: {
    audience: "The leadership team, who set prices once a quarter and read the memo before the meeting.",
    intent: "Get a decision on the team tier's price before the quarter closes.",
    change: "They stop treating the team tier as a loss leader and approve the new price.",
    afterlife: "Filed with the pricing decisions and read again at the next review.",
    message: "Raising the team tier to 24 dollars a seat pays for its support without losing the teams that stay.",
    context: "read-alone",
    limits: { words: 900, pages: 2 },
    state: "proposed",
  },
  storylines: [
    { id: "price-first", structure: "answer-first", premise: "Open on the new price and its date, then the two reasons it holds, the risk, and the decision.", spine: ["Raise the team tier to 24 dollars a seat", "A seat costs more to support than it brings in", "The teams that stay are on shared billing", "Approve it on Thursday"], differs: "The price leads, and the reasons follow as support.", state: "picked" },
  ],
  beats: [
    { id: "the-answer", function: "answer", summary: "Raise the team tier to 24 dollars a seat this quarter.", telling: "Open on the number and the date, with no wind-up.", state: "proposed" },
    { id: "support-cost", function: "support", summary: "Supporting a team seat costs more than the seat brings in.", telling: "One line of arithmetic, then the yearly total.", claims: ["cost-per-seat"], state: "proposed" },
    { id: "last-increase", function: "evidence", summary: "The last increase lost two percent of teams and none of the large ones.", telling: "A two-row table, small teams against large.", claims: ["churn-2025"], state: "proposed" },
    { id: "who-stays", function: "support", summary: "The teams that stay are the ones on shared billing.", telling: "Name two customers the readers know.", claims: ["shared-billing"], state: "proposed" },
    { id: "the-risk", function: "risk", summary: "A competitor could undercut the new price within the year.", telling: "Say it plainly and say what would be done about it.", state: "proposed" },
    { id: "the-ask", function: "ask", summary: "Approve the new price at Thursday's review.", telling: "Close on the decision and who makes it.", state: "proposed" },
  ],
  claims: [
    { id: "cost-per-seat", text: "A team seat costs 31 dollars a month to support and brings in 18.", source: "finance/support-costs.md:14" },
    { id: "churn-2025", text: "The 2025 increase lost two percent of team accounts.", source: "https://example.com/pricing/2025-review" },
    { id: "shared-billing", text: "Nine in ten teams that renewed use shared billing.", source: "stated: head of support, 2026-11-12" },
  ],
  retired: [],
});

/** A skeleton with every empty field given something plain to say. */
function fill(plan, name = "launch-clip") {
  let n = 0;
  const say = (key) => ({ name, context: "watched", structure: "contrast" })[key] ?? `Plain words for ${key} ${++n}`;
  const walk = (node) => {
    for (const [key, value] of Object.entries(node)) {
      if (value === "") node[key] = say(Array.isArray(node) ? "line" : key);
      else if (value && typeof value === "object") walk(value);
    }
  };
  walk(plan);
  if (plan.scale === "full") plan.contract.limits = { minutes: 5 };
  for (const claim of plan.claims) claim.source = "stated: the team, 2026";
  return plan;
}
/** A light answer-first plan: the skeleton, filled in. */
const light = () => fill(skeleton({ light: true }));

/** The factory's plan with one edit, checked. */
const broken = (edit, options) => { const plan = valid(); edit(plan); return checkPlan(plan, options); };
const has = (list, pattern) => assert.ok(list.some((line) => pattern.test(line)), `expected ${pattern} in\n  ${list.join("\n  ") || "(nothing)"}`);
const lacks = (list, pattern) => assert.ok(!list.some((line) => pattern.test(line)), `did not expect ${pattern} in\n  ${list.join("\n  ")}`);
const clean = (result, why) => assert.deepEqual([result.errors, result.warnings], [[], []], why);

/** Mark every record accepted and seal it as accept would, whether or not the structure's rules are met. */
function sealAll(plan) {
  plan.contract.state = "accepted";
  plan.contract.seal = `${ON}:${sealOf("contract", plan.contract, plan)}`;
  for (const beat of plan.beats) {
    beat.state = "accepted";
    beat.seal = `${ON}:${sealOf("beat", beat, plan)}`;
  }
  plan.status = "accepted";
  plan.seal = `${ON}:${sealOf("plan", plan, plan)}`;
  return plan;
}
/** The factory's plan as accept leaves it: contract, every beat and the plan sealed. */
const accepted = (plan = valid()) => accept(plan, ["contract", "plan"], { on: ON }).plan;

/** A structure's own plan: the filled skeleton, which meets that structure's rules. */
const of = (structure, options = {}) => picked(fill(skeleton({ structure, ...options }), "worked-example"));
/** A full plan made from a structure's skeleton, given the one picked storyline a full plan is accepted on. */
function picked(plan) {
  if (plan.scale === "full" && plan.structure && !plan.storylines) {
    plan.storylines = [{ id: "the-one", structure: plan.structure, premise: "The piece, told the one way it can be.", spine: ["It opens", "It turns", "It closes"], differs: "The only storyline this piece supports.", state: "picked" }];
  }
  return plan;
}
/** One edit to a plan, checked as a draft and again once everything is sealed. */
function rule(make, edit) {
  const draft = make(); edit(draft);
  const sealed = make(); edit(sealed); sealAll(sealed);
  return { draft: checkPlan(draft), sealed: checkPlan(sealed) };
}
/** A structure rule: a warning while the plan is a draft, an error once it is accepted. */
function isRule(make, edit, pattern) {
  const { draft, sealed } = rule(make, edit);
  has(draft.warnings, pattern);
  lacks(draft.errors, pattern);
  has(sealed.errors, pattern);
}

// ---- the vocabulary ----------------------------------------------------

test("the two pass sentences are fixed, and say shape and coverage and nothing more", () => {
  assert.equal(PASS_SHAPE, "Narrative plan shape check passed.");
  assert.equal(PASS_COVERAGE, "Narrative plan shape and beat coverage checks passed.");
  assert.equal(NEEDS_SOURCE, "needs-source");
});

test("the enums are the plan format's, and none can be edited", () => {
  assert.deepEqual([...STATUSES], ["candidate", "draft", "accepted"]);
  assert.deepEqual([...STATES], ["proposed", "accepted"]);
  assert.deepEqual([...SCALES], ["light", "full"]);
  assert.deepEqual([...KINDS], ["pitch", "memo", "update", "talk", "data-story", "copy", "script", "fiction", "other"]);
  assert.deepEqual([...CONTEXTS], ["read-alone", "presented-live", "watched", "heard"]);
  for (const frozen of [STATUSES, STATES, SCALES, KINDS, CONTEXTS, STRUCTURES, STRUCTURES.contrast.functions, LIMITS, LIMITS.beats.light, COMMANDS]) assert.ok(Object.isFrozen(frozen));
});

test("STRUCTURES names each structure's functions, and each throughline's signposts in order", () => {
  assert.deepEqual(Object.keys(STRUCTURES), ["answer-first", "contrast", "explainer", "two-throughline", "four-throughline"]);
  assert.deepEqual([...STRUCTURES["answer-first"].functions], ["answer", "context", "support", "evidence", "risk", "ask"]);
  assert.deepEqual([...STRUCTURES.contrast.functions], ["what-is", "what-could-be", "call", "reward"]);
  assert.deepEqual([...STRUCTURES.explainer.functions], ["hook", "misconception", "build", "aha", "apply", "recap"]);
  const two = STRUCTURES["two-throughline"];
  assert.deepEqual(JSON.parse(JSON.stringify(two.throughlines)), { topic: ["setup", "explore", "reveal", "proof"], audience: ["status-quo", "provocation", "new-model", "agency"] });
  assert.deepEqual([...two.functions], [...two.throughlines.topic, ...two.throughlines.audience]);
  const four = STRUCTURES["four-throughline"];
  assert.deepEqual([...four.functions], ["signpost"]);
  assert.deepEqual(Object.keys(four.throughlines), ["overall", "main", "influence", "relationship"]);
  for (const signposts of Object.values(four.throughlines)) assert.deepEqual([...signposts], [1, 2, 3, 4]);
  for (const plain of ["answer-first", "contrast", "explainer"]) assert.equal(STRUCTURES[plain].throughlines, undefined);
});

test("LIMITS holds the numbers the format states", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(LIMITS.beats)), { light: [1, 6], full: [3, 32] });
  assert.deepEqual([LIMITS.name, LIMITS.title, LIMITS.id, LIMITS.contract, LIMITS.message, LIMITS.summary, LIMITS.telling, LIMITS.claim], [40, 80, 32, 240, 160, 140, 400, 240]);
  assert.deepEqual([[...LIMITS.storylines], LIMITS.premise, [...LIMITS.spine], LIMITS.spineLine, LIMITS.differs], [[1, 3], 300, [3, 9], 140, 160]);
});

// ---- shape -------------------------------------------------------------

test("the full plan passes with no error, no warning and no note", () => {
  const result = checkPlan(valid());
  assert.deepEqual([result.errors, result.warnings, result.notes], [[], [], []]);
  assert.deepEqual(result.counts, { beats: 6, accepted: 0, proposed: 6, claims: 3, needsSource: 0, storylines: 1, retired: 0 });
});

test("a filled skeleton passes, light and full, in every structure", () => {
  clean(checkPlan(light()), "the light skeleton, filled");
  assert.deepEqual([light().scale, light().structure, light().status, light().beats.length], ["light", "answer-first", "draft", 2]);
  for (const structure of Object.keys(STRUCTURES)) {
    for (const options of [{ structure }, { structure, light: true }]) clean(checkPlan(fill(skeleton(options))), JSON.stringify(options));
  }
  const offered = fill(skeleton());
  assert.deepEqual([offered.status, offered.structure, offered.storylines.length, offered.beats], ["candidate", undefined, 2, []]);
  clean(checkPlan(offered), "a full plan before a storyline is picked");
});

/** Every empty field of a skeleton, named the way the checker names it. */
function empties(plan) {
  const out = [];
  for (const key of ["name", "title"]) if (plan[key] === "") out.push(`${key} is missing`);
  for (const [key, value] of Object.entries(plan.contract)) if (value === "") out.push(`contract.${key}`);
  for (const beat of plan.beats) for (const [key, value] of Object.entries(beat)) if (value === "") out.push(`beat '${beat.id}': ${key}`);
  for (const claim of plan.claims) if (claim.text === "") out.push(`claim '${claim.id}': text`);
  for (const line of plan.storylines ?? []) {
    for (const [key, value] of Object.entries(line)) if (value === "") out.push(`storyline '${line.id}': ${key}`);
    line.spine.forEach((words, i) => { if (words === "") out.push(`storyline '${line.id}': spine line ${i + 1}`); });
  }
  for (const [key, value] of Object.entries(plan.storyform ?? {})) if (value === "") out.push(`storyform.${key}`);
  for (const line of plan.storyform?.throughlines ?? []) if (line.summary === "") out.push(`storyform throughline '${line.id}': summary`);
  return out;
}

test("an unfilled skeleton fails on every empty field", () => {
  for (const options of [{ light: true }, {}, { structure: "answer-first" }, { structure: "contrast", light: true }, { structure: "two-throughline" }, { structure: "four-throughline" }]) {
    const plan = skeleton(options);
    const { errors } = checkPlan(plan);
    const blank = empties(plan);
    assert.ok(blank.length >= 5, `${JSON.stringify(options)} leaves fields to fill`);
    for (const where of blank) assert.ok(errors.some((e) => e.includes(where)), `${JSON.stringify(options)}: no error names "${where}" in\n  ${errors.join("\n  ")}`);
    if (plan.scale === "full") has(errors, /contract\.limits sets no number/);
  }
});

test("something that is not a plan is one error, not a crash", () => {
  for (const value of [null, [], "x", 3, undefined]) assert.deepEqual(checkPlan(value).errors, ["the plan is not a JSON object"]);
  assert.ok(checkPlan({}).errors.length > 5, "an empty object names what is missing");
  assert.ok(checkPlan({ contract: 3, beats: [null, 4], claims: "x", storylines: {}, retired: 2, storyform: [] }).errors.length > 5, "wrong types are findings too");
});

test("schema other than 1 fails: the format has one version", () => {
  has(broken((p) => { p.schema = 2; }).errors, /^schema is 2, expected 1$/);
  has(broken((p) => { delete p.schema; }).errors, /^schema is undefined, expected 1$/);
});

test("an unknown key fails at the top, in the contract and in a beat, naming the keys that are allowed", () => {
  has(broken((p) => { p.tone = "warm"; }).errors, /^unknown key 'tone' in the plan: it holds schema, name, title, kind, scale, structure, status, seal, contract, storylines, storyform, beats, claims, retired$/);
  has(broken((p) => { p.contract.deadline = "Friday"; }).errors, /^unknown key 'deadline' in the contract: it holds audience, intent, change, afterlife, message, context, setting, limits, state, seal$/);
  has(broken((p) => { p.beats[1].slide = 3; }).errors, /^unknown key 'slide' in beat 'support-cost': it holds id, function, throughline, signpost, summary, telling, claims, share, state, seal$/);
  has(broken((p) => { p.contract.limits.hours = 2; }).errors, /^unknown key 'hours' in contract\.limits: it holds words, pages, slides, minutes, seconds, note$/);
  has(broken((p) => { p.claims[0].url = "x"; }).errors, /^unknown key 'url' in claim 'cost-per-seat': it holds id, text, source$/);
});

test("a name is kebab-case, at most 40 characters, and its folder's own", () => {
  has(broken((p) => { p.name = "Pricing Memo"; }).errors, /^name "Pricing Memo" is not kebab-case$/);
  has(broken((p) => { p.name = "a".repeat(41); }).errors, /^name is 41 characters, over 40$/);
  has(broken((p) => { p.name = ""; }).errors, /^name is missing/);
  has(checkPlan(valid(), { dir: path.join("plans", "pricing-note") }).errors, /^name 'pricing-memo' is not its folder's, 'pricing-note'$/);
  clean(checkPlan(valid(), { dir: path.join("plans", "pricing-memo") }), "the folder's name");
});

test("a title, a kind, a scale and a status are held to their lists and lengths", () => {
  has(broken((p) => { p.title = "t".repeat(81); }).errors, /^title is 81 characters, over 80$/);
  has(broken((p) => { p.kind = "essay"; }).errors, /^kind "essay" is not one of pitch, memo, /);
  clean(broken((p) => { delete p.kind; }), "kind is optional");
  has(broken((p) => { p.scale = "big"; }).errors, /^scale "big" is not one of light, full$/);
  has(broken((p) => { p.status = "done"; }).errors, /^status "done" is not one of candidate, draft, accepted$/);
  has(broken((p) => { delete p.structure; }).errors, /^structure is missing: one of answer-first, contrast, explainer, two-throughline, four-throughline/);
  has(broken((p) => { p.structure = "hero"; }).errors, /^structure "hero" is not one of answer-first, /);
});

test("the message is one sentence of at most 160 characters", () => {
  has(broken((p) => { p.contract.message = "Raise the price. It pays for support."; }).errors, new RegExp(`^contract\\.message ${SENTENCES.replace(/[.()]/g, "\\$&")}$`));
  has(broken((p) => { p.contract.message = "m".repeat(161); }).errors, /^contract\.message is 161 characters, over 160$/);
  clean(broken((p) => { p.contract.message = "m".repeat(160); }), "160 fits");
  has(broken((p) => { delete p.contract.message; }).errors, /^contract\.message is missing/);
});

test("one sentence is judged by a full stop before a capital, so an abbreviation inside a sentence passes", () => {
  for (const one of ["We ship v2 on Dec. 15 so plan for it.", "Hosted costs $1,400 vs. $500 for ours.", "Staging freezes at 12 p.m. Friday, e.g. for the upgrade.", "Ship it (see sec. 4) by noon.", "Is it ready?"]) {
    clean(broken((p) => { p.contract.message = one; }), one);
    clean(broken((p) => { p.beats[0].summary = one; }), one);
  }
  for (const two of ["Raise the price. It pays for support.", "Is it ready? Ship it.", 'She said "no." Then she left.', "It froze. (Nobody merged.)", "\u00c9lan ships today. \u00c9t\u00e9 follows."]) {
    has(broken((p) => { p.contract.message = two; }).errors, /^contract\.message is more than one sentence/);
  }
  // Where the rule still trips on one sentence, the message says how to get past it.
  assert.deepEqual(broken((p) => { p.contract.message = "Ask Dr. Shah before the review."; }).errors, [`contract.message ${SENTENCES}`]);
});

test("a contract field is at most 240 characters, and context is one of four", () => {
  has(broken((p) => { p.contract.audience = "a".repeat(241); }).errors, /^contract\.audience is 241 characters, over 240$/);
  has(broken((p) => { p.contract.context = "email"; }).errors, /^contract\.context "email" is not one of read-alone, presented-live, watched, heard$/);
  has(broken((p) => { p.contract.setting = ""; }).errors, /^contract\.setting is empty/);
  clean(broken((p) => { p.contract.setting = "Read on a phone, between meetings."; }), "setting is optional");
});

test("a full plan needs every contract field and a numeric limit; a light one needs audience and change and no limits", () => {
  for (const key of ["audience", "intent", "change", "afterlife"]) has(broken((p) => { delete p.contract[key]; }).errors, new RegExp(`^contract\\.${key} is missing`));
  has(broken((p) => { delete p.contract.limits; }).errors, /^contract\.limits is missing: a full plan sets at least one of words, pages, slides, minutes, seconds$/);
  has(broken((p) => { p.contract.limits = { note: "short" }; }).errors, /^contract\.limits sets no number: a full plan sets at least one of/);
  has(broken((p) => { p.contract.limits.words = 0; }).errors, /^contract\.limits\.words is 0: a number above 0$/);
  has(broken((p) => { p.contract.limits.minutes = "ten"; }).errors, /^contract\.limits\.minutes is "ten": a number above 0$/);

  const small = light();
  assert.equal(small.contract.limits, undefined, "the light skeleton sets no limits");
  assert.deepEqual(Object.keys(small.contract), ["audience", "change", "message", "context", "state"]);
  clean(checkPlan(small), "light, with no limits, intent or afterlife");
  for (const key of ["audience", "change", "message"]) {
    const plan = light(); delete plan.contract[key];
    has(checkPlan(plan).errors, new RegExp(`^contract\\.${key} is missing`));
  }
});

test("a beat id is kebab-case, short, used once, and never one that was retired", () => {
  has(broken((p) => { p.beats[1].id = "the-answer"; }).errors, /^beat id 'the-answer' is used twice$/);
  has(broken((p) => { p.beats[0].id = "The_Answer"; }).errors, /^beat id "The_Answer" is not kebab-case$/);
  has(broken((p) => { p.beats[0].id = "b".repeat(33); }).errors, /^beat id 'b{33}' is 33 characters, over 32$/);
  has(broken((p) => { p.retired = ["the-ask"]; }).errors, /^beat id 'the-ask' is retired: a cut beat's id is never used again$/);
  clean(broken((p) => { p.retired = ["an-old-beat"]; }), "a retired id that no beat uses");
  has(broken((p) => { p.retired = ["old", "old"]; }).errors, /^retired lists 'old' twice$/);
});

test("a beat's function comes from its plan's structure, not another's", () => {
  has(broken((p) => { p.beats[2].function = "aha"; }).errors, /^beat 'last-increase': function "aha" is not one of answer, context, support, evidence, risk, ask \(the answer-first structure's\)$/);
  has(broken((p) => { delete p.beats[2].function; }).errors, /^beat 'last-increase': function undefined is not one of/);
  has(broken((p) => { p.beats[2].throughline = "topic"; }).errors, /^beat 'last-increase': throughline belongs to the throughline structures, and answer-first is not one$/);
});

test("a summary is one sentence of at most 140 characters, and a telling at most 400", () => {
  has(broken((p) => { p.beats[0].summary = "s".repeat(141); }).errors, /^beat 'the-answer': summary is 141 characters, over 140$/);
  has(broken((p) => { p.beats[0].summary = "Raise the price. Do it now."; }).errors, new RegExp(`^beat 'the-answer': summary ${SENTENCES.replace(/[.()]/g, "\\$&")}$`));
  has(broken((p) => { p.beats[0].summary = " "; }).errors, /^beat 'the-answer': summary is missing$/);
  has(broken((p) => { p.beats[0].telling = "t".repeat(401); }).errors, /^beat 'the-answer': telling is 401 characters, over 400$/);
  clean(broken((p) => { delete p.beats[0].telling; }), "a draft may leave a telling out");
});

test("a beat cites only claims the plan holds", () => {
  has(broken((p) => { p.beats[1].claims = ["cost-per-seat", "made-up"]; }).errors, /^beat 'support-cost': claim 'made-up' is not a claim$/);
  has(broken((p) => { p.beats[1].claims = "cost-per-seat"; }).errors, /^beat 'support-cost': claims is not a list of claim ids$/);
  has(broken((p) => { p.claims[1].id = "cost-per-seat"; }).errors, /^claim id 'cost-per-seat' is used twice$/);
  has(broken((p) => { p.claims[0].text = "c".repeat(241); }).errors, /^claim 'cost-per-seat': text is 241 characters, over 240$/);
});

test("a claim's source is one of four forms", () => {
  for (const source of ["docs/pricing.md:3", "notes with spaces/q3.txt:120", "https://example.com/a?b=1#c", "stated: the CFO, in the Q3 review", NEEDS_SOURCE]) {
    assert.deepEqual(broken((p) => { p.claims[0].source = source; }).errors, [], source);
  }
  for (const source of ["somewhere", "docs/pricing.md", "docs/pricing.md:0", "http://example.com/a", "https://", "stated:", "stated: the CFO", "see the deck: 12"]) {
    has(broken((p) => { p.claims[0].source = source; }).errors, /^claim 'cost-per-seat': source .* (is none of path:line, an https:\/\/ URL, 'stated: <who>, <when>', needs-source|does not say who and when: 'stated: <who>, <when>')$/);
  }
  has(broken((p) => { delete p.claims[0].source; }).errors, /^claim 'cost-per-seat': source is missing: path:line, an https:\/\/ URL, 'stated: <who>, <when>', or needs-source$/);
});

test("a claim no beat cites is a warning: it is in the plan and in nothing the piece says", () => {
  const result = broken((p) => { p.claims.push({ id: "spare", text: "Nobody mentions this.", source: "stated: the team, 2026" }); });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, ["claim 'spare' is cited by no beat"]);
});

test("needs-source is a note, and an error when sources are required", () => {
  const edit = (p) => { p.claims[2].source = NEEDS_SOURCE; };
  const open = broken(edit);
  assert.deepEqual([open.errors, open.warnings, open.notes], [[], [], ["claim 'shared-billing' needs a source"]]);
  assert.equal(open.counts.needsSource, 1);
  const strict = broken(edit, { requireSources: true });
  assert.deepEqual([strict.errors, strict.notes], [["claim 'shared-billing' needs a source"], []]);
});

test("with a repo, a path:line source resolves: the file is there and has that line", (t) => {
  const repo = tempDir(t, "narrative-repo-");
  write(repo, "finance/support-costs.md", `${Array.from({ length: 14 }, (_, i) => `line ${i + 1}`).join("\n")}\n`);
  clean(checkPlan(valid(), { repo }), "line 14 of a 14-line file");
  has(broken((p) => { p.claims[0].source = "finance/support-costs.md:15"; }, { repo }).errors, /^claim 'cost-per-seat': source 'finance\/support-costs\.md:15' is past the end: the file has 14 lines$/);
  has(broken((p) => { p.claims[0].source = "finance/gone.md:1"; }, { repo }).errors, /^claim 'cost-per-seat': source 'finance\/gone\.md:1': no such file in the repo$/);
  has(broken((p) => { p.claims[0].source = "../elsewhere.md:1"; }, { repo }).errors, /^claim 'cost-per-seat': source '\.\.\/elsewhere\.md:1' is outside the repo$/);
  assert.deepEqual(broken((p) => { p.claims[0].source = "finance/gone.md:1"; }).errors, [], "with no repo only the form is checked");
});

test("a light plan holds 1 to 6 beats, a full one 3 to 32", () => {
  const one = light(); one.beats = one.beats.slice(0, 1);
  clean(checkPlan(one), "one short clip is one beat");
  const seven = light();
  while (seven.beats.length < 7) seven.beats.push({ ...seven.beats[1], id: `support-${seven.beats.length + 1}` });
  has(checkPlan(seven).errors, /^7 beats: a light plan has 1 to 6$/);
  seven.beats.pop();
  clean(checkPlan(seven), "six fit");
  has(broken((p) => { p.beats = p.beats.slice(0, 2); p.claims = []; p.beats[1].claims = []; }).errors, /^2 beats: a full plan has 3 to 32$/);
  has(broken((p) => { p.beats = []; p.claims = []; }).errors, /^0 beats: a full plan has 3 to 32$/);
  has(broken((p) => { delete p.beats; p.claims = []; }).errors, /^beats is missing/);
});

test("a beat's share of the runtime is above 0 and at most 1", () => {
  for (const share of [0, -0.2, 1.01, "half", null]) has(broken((p) => { p.beats[0].share = share; }).errors, /^beat 'the-answer': share .* is not a number above 0 and at most 1$/);
  for (const share of [0.05, 0.5, 1]) clean(broken((p) => { p.beats[0].share = share; }), `share ${share}`);
});

test("storylines are one to three, each its own, and a candidate plan is one with none picked", () => {
  const offered = () => fill(skeleton());
  const edit = (change) => { const plan = offered(); change(plan); return checkPlan(plan); };
  clean(edit((p) => { p.storylines.pop(); }), "one real storyline may be offered alone");
  has(edit((p) => { p.storylines = []; }).errors, /^0 storylines: offer 1 to 3$/);
  has(edit((p) => { p.storylines.push({ ...p.storylines[0], id: "c", differs: "Third." }, { ...p.storylines[0], id: "d", differs: "Fourth." }); }).errors, /^4 storylines: offer 1 to 3$/);
  has(edit((p) => { p.storylines[1].differs = p.storylines[0].differs; }).errors, /^storyline 'b': differs says what storyline 'a' says: each differs in its own way$/);
  has(edit((p) => { p.storylines[0].spine.pop(); }).errors, /^storyline 'a': spine has 2 lines, and takes 3 to 9$/);
  has(edit((p) => { p.storylines[0].spine[1] = "s".repeat(141); }).errors, /^storyline 'a': spine line 2 is 141 characters, over 140$/);
  has(edit((p) => { p.storylines[0].premise = "p".repeat(301); }).errors, /^storyline 'a': premise is 301 characters, over 300$/);
  has(edit((p) => { p.storylines[0].structure = "hero"; }).errors, /^storyline 'a': structure "hero" is not one of/);
  has(edit((p) => { p.storylines[0].state = "accepted"; }).errors, /^storyline 'a': state "accepted" is not one of proposed, picked, dropped$/);
  has(edit((p) => { p.storylines[0].state = "picked"; }).errors, /^storyline 'a' is picked: the status is candidate only while none is$/);
  has(edit((p) => { delete p.storylines; }).errors, /^status is candidate and no storylines are offered/);
  has(edit((p) => { p.status = "draft"; p.structure = "contrast"; }).errors, /^no storyline is picked: the status is candidate until one is$/);
  has(edit((p) => { p.beats = [{ id: "one", function: "answer", summary: "One beat.", state: "proposed" }]; }).errors, /^the beats have no structure to take their functions from: pick a storyline first$/);
});

// ---- structures ---------------------------------------------------------

test("answer-first opens on its one answer: a warning in a draft, an error once accepted", () => {
  const swap = (p) => { [p.beats[0], p.beats[1]] = [p.beats[1], p.beats[0]]; };
  const { draft, sealed } = rule(valid, swap);
  assert.deepEqual(draft.errors, []);
  assert.deepEqual(draft.warnings, ["the first beat, 'support-cost', is not the answer: an answer-first piece opens on it"]);
  assert.deepEqual(sealed.errors, draft.warnings);
  isRule(valid, (p) => { p.beats[4].function = "answer"; }, /^2 answer beats \('the-answer', 'the-risk'\): one, and it comes first$/);
  isRule(valid, (p) => { p.beats[0].function = "context"; }, /^no answer beat: an answer-first piece opens on its one answer$/);
});

test("answer-first: evidence cites a claim, support is counted by scale, and one ask is the most", () => {
  isRule(valid, (p) => { p.beats[2].claims = []; p.beats[1].claims.push("churn-2025"); }, /^evidence beat 'last-increase' cites no claim$/);
  isRule(valid, (p) => { delete p.beats[2].claims; p.beats[1].claims.push("churn-2025"); }, /^evidence beat 'last-increase' cites no claim$/);
  isRule(valid, (p) => { p.beats[3].function = "context"; }, /^1 support beat: a full answer-first plan has at least 2$/);
  isRule(valid, (p) => { p.beats[4].function = "ask"; }, /^2 ask beats \('the-risk', 'the-ask'\): at most one$/);
  isRule(light, (p) => { p.beats[1].function = "context"; }, /^0 support beats: a light answer-first plan has at least 1$/);
});

test("contrast opens on what is, grounds it in a claim, and calls once after the last of it", () => {
  const contrast = () => {
    const plan = of("contrast");
    plan.beats.push({ id: "reward", function: "reward", summary: "What the reader gets for acting.", telling: "One picture of the day after.", state: "proposed" });
    return plan;
  };
  clean(checkPlan(contrast()), "what-is, what-could-be, call, reward");
  isRule(contrast, (p) => { p.beats[2].function = "what-could-be"; }, /^0 call beats: a contrast piece has one, after the last what-is$/);
  isRule(contrast, (p) => { p.beats[3].function = "call"; }, /^2 call beats: a contrast piece has one, after the last what-is$/);
  isRule(contrast, (p) => { p.beats[3].function = "what-is"; p.beats[3].claims = ["claim-1"]; }, /^what-is beat 'reward' comes after the call, 'call': the call follows the last what-is$/);
  isRule(contrast, (p) => { p.beats[0].claims = []; p.beats[1].claims = ["claim-1"]; }, /^what-is beat 'what-is' cites no claim$/);
  isRule(contrast, (p) => { [p.beats[0], p.beats[1]] = [p.beats[1], p.beats[0]]; }, /^the first beat, 'what-could-be', is not a what-is: a contrast piece opens on what is$/);
  isRule(contrast, (p) => { [p.beats[2], p.beats[3]] = [p.beats[3], p.beats[2]]; }, /^the reward, 'reward', is not the last beat$/);
  isRule(contrast, (p) => { p.beats[1].function = "reward"; }, /^2 reward beats \('what-could-be', 'reward'\): at most one, and it comes last$/);
});

test("an explainer has one aha, built toward, with the misconception before the first build", () => {
  const explainer = () => of("explainer");
  assert.deepEqual(explainer().beats.map((b) => b.function), ["misconception", "build", "aha"]);
  isRule(explainer, (p) => { p.beats[1].function = "aha"; }, /^2 aha beats: an explainer has exactly one$/);
  isRule(explainer, (p) => { p.beats[2].function = "apply"; }, /^0 aha beats: an explainer has exactly one$/);
  isRule(explainer, (p) => { p.beats[1].function = "hook"; }, /^no build beat before the aha, 'aha': the aha lands on what was built$/);
  isRule(explainer, (p) => { [p.beats[1], p.beats[2]] = [p.beats[2], p.beats[1]]; }, /^no build beat before the aha, 'aha'/);
  isRule(explainer, (p) => { p.beats[0].function = "hook"; }, /^no misconception beat before the first build, 'build'$/);
});

test("two-throughline runs both throughlines, each in signpost order, and its storyform says how it ends", () => {
  const two = () => of("two-throughline");
  assert.deepEqual(two().beats.map((b) => [b.throughline, b.function]), [["audience", "status-quo"], ["topic", "setup"], ["topic", "reveal"], ["audience", "agency"]]);
  isRule(two, (p) => { [p.beats[1], p.beats[2]] = [p.beats[2], p.beats[1]]; }, /^beat 'setup' \(setup\) comes after 'reveal' \(reveal\): the topic throughline runs setup, explore, reveal, proof$/);
  isRule(two, (p) => { p.beats = p.beats.filter((b) => b.throughline === "topic"); }, /^no beat on the audience throughline: a two-throughline piece runs both$/);
  isRule(two, (p) => { p.beats[2].function = "explore"; }, /^no reveal beat: a two-throughline piece has setup, reveal, status-quo, agency$/);
  isRule(two, (p) => { p.beats.splice(3, 0, { ...p.beats[2], id: "proof", function: "proof" }); }, /^proof beat 'proof' cites no claim$/);

  const edit = (change) => { const plan = two(); change(plan); return checkPlan(plan); };
  has(edit((p) => { delete p.storyform.outcome; }).errors, /^storyform\.outcome is missing$/);
  has(edit((p) => { delete p.storyform; }).errors, /^storyform is missing: the two-throughline structure needs outcome, resolve$/);
  has(edit((p) => { p.storyform.judgment = "good"; }).errors, /^unknown key 'judgment' in storyform: it holds outcome, resolve, voice$/);
  clean(edit((p) => { p.storyform.voice = "Second person, present tense."; }), "voice is optional");
  has(edit((p) => { p.beats[1].throughline = "audience"; }).errors, /^beat 'setup': function 'setup' is the topic throughline's, not the audience one's$/);
  has(edit((p) => { delete p.beats[1].throughline; }).errors, /^beat 'setup': throughline undefined is not one of topic, audience$/);
  has(edit((p) => { p.beats[1].signpost = 3; }).errors, /^beat 'setup': signpost 3 does not match its function, which is signpost 1 of the topic throughline$/);
  clean(edit((p) => { p.beats[1].signpost = 1; }), "a signpost that matches its function");
});

test("two-throughline warns past three beats in a row on one throughline, accepted or not", () => {
  const long = () => {
    const plan = of("two-throughline");
    plan.beats.splice(2, 0, { ...plan.beats[1], id: "explore-a", function: "explore" }, { ...plan.beats[1], id: "explore-b", function: "explore" });
    return plan;
  };
  const expected = ["4 beats in a row on the topic throughline, from 'setup': past 3 the other one goes quiet"];
  assert.deepEqual(checkPlan(long()).warnings, expected);
  const sealed = checkPlan(sealAll(long()));
  assert.deepEqual([sealed.errors, sealed.warnings], [[], expected]);
});

test("four-throughline at full scale gives each throughline all four signposts", () => {
  const four = () => of("four-throughline");
  assert.equal(four().beats.length, 16);
  isRule(four, (p) => { p.beats = p.beats.filter((b) => !(b.throughline === "influence" && b.signpost === 3)); }, /^the influence throughline has no signpost 3$/);
  const edit = (change) => { const plan = four(); change(plan); return checkPlan(plan); };
  has(edit((p) => { p.beats[0].signpost = 5; }).errors, /^beat 'overall-1': signpost 5 is not a whole number from 1 to 4$/);
  has(edit((p) => { p.beats[0].throughline = "villain"; }).errors, /^beat 'overall-1': throughline "villain" is not one of overall, main, influence, relationship$/);
  has(edit((p) => { p.storyform.throughlines.pop(); }).errors, /^storyform\.throughlines names 3 of the four: overall, main, influence, relationship, each once$/);
  has(edit((p) => { delete p.storyform.judgment; }).errors, /^storyform\.judgment is missing$/);
  clean(edit((p) => { p.storyform.driver = "action"; p.storyform.limit = "the season ends"; p.storyform.throughlines[1].who = "Mara"; }), "driver, limit and who are optional");
});

test("the same story at light scale passes with one beat per throughline and the main one's first and last", () => {
  const small = () => of("four-throughline", { light: true });
  assert.deepEqual(small().beats.map((b) => `${b.throughline}-${b.signpost}`), ["overall-1", "main-1", "influence-1", "relationship-1", "main-4"]);
  clean(checkPlan(small()), "five beats");
  clean(checkPlan(sealAll(small())), "and accepted");
  isRule(small, (p) => { p.beats.pop(); }, /^the main throughline has no signpost 4: a light plan still opens and closes the main one$/);
  isRule(small, (p) => { p.beats.splice(2, 1); }, /^the influence throughline has no beat: a light plan gives each of the four at least one$/);
});

test("a storyform on a structure with no throughlines fails", () => {
  has(broken((p) => { p.storyform = { outcome: "They approve it.", resolve: "They change." }; }).errors, /^storyform belongs to the throughline structures, and answer-first is not one: remove it$/);
});

// ---- states and seals -----------------------------------------------------

test("a seal is twelve hex characters over a record's structure fields", () => {
  const plan = valid();
  for (const [kind, record] of [["contract", plan.contract], ["beat", plan.beats[1]], ["plan", plan]]) assert.match(sealOf(kind, record, plan), /^[0-9a-f]{12}$/);
  assert.equal(sealOf("plan", plan), sealOf("plan", plan, plan));
  assert.notEqual(sealOf("beat", plan.beats[0], plan), sealOf("beat", plan.beats[1], plan));
  assert.throws(() => sealOf("claim", plan.claims[0], plan), /kind "claim" is not contract, beat, or plan/);
});

test("accepted with no seal fails: the record was marked by hand", () => {
  has(broken((p) => { p.contract.state = "accepted"; }).errors, /^the contract is accepted with no seal \(marked by hand\): only the accept command writes accepted$/);
  const beat = (p) => { Object.assign(p, accepted(p)); delete p.beats[2].seal; };
  assert.deepEqual(broken(beat).errors, ["beat 'last-increase' is accepted with no seal (marked by hand): only the accept command writes accepted"]);
  assert.deepEqual(broken((p) => { Object.assign(p, accepted(p)); delete p.seal; }).errors, ["the plan is accepted with no seal (marked by hand): only the accept command writes accepted"]);
  has(broken((p) => { Object.assign(p, accepted(p)); p.seal = "yes"; }).errors, /^the plan's seal "yes" is not YYYY-MM-DD:<12 hex>$/);
});

test("an accepted beat whose summary changed fails, and one whose telling changed passes", () => {
  const edited = accepted();
  edited.beats[1].summary = "Supporting a team seat costs twice what the seat brings in.";
  assert.deepEqual(checkPlan(edited).errors, [changed("beat 'support-cost'")]);
  const retold = accepted();
  retold.beats[1].telling = "Lead with the yearly total this time.";
  clean(checkPlan(retold), "telling is expression");
});

test("setting, a claim's source and a beat's share are free to change under a seal", () => {
  const plan = accepted();
  plan.contract.setting = "Read on a phone, between meetings.";
  plan.claims[0].source = "finance/support-costs.md:22";
  plan.beats[0].share = 0.4;
  clean(checkPlan(plan), "none of them is structure");
});

test("every other contract field is structure: changing one breaks the contract's seal alone", () => {
  for (const edit of [(c) => { c.audience = "The board."; }, (c) => { c.message = "Raise the price now."; }, (c) => { c.context = "heard"; }, (c) => { c.limits.words = 600; }, (c) => { delete c.afterlife; c.afterlife = "Kept in the wiki."; }]) {
    const plan = accepted();
    edit(plan.contract);
    assert.deepEqual(checkPlan(plan).errors, [changed("the contract")]);
  }
});

test("a changed claim text breaks the seal of the beat that cites it, and of no other", () => {
  const plan = accepted();
  plan.claims[1].text = "The 2025 increase lost five percent of team accounts.";
  assert.deepEqual(checkPlan(plan).errors, [changed("beat 'last-increase'")]);
});

test("an accepted beat needs an accepted contract", () => {
  const plan = accept(valid(), ["contract", "beat:the-answer"], { on: ON }).plan;
  clean(checkPlan(plan), "an accepted beat under an accepted contract");
  plan.contract.state = "proposed";
  delete plan.contract.seal;
  assert.deepEqual(checkPlan(plan).errors, ["1 beat accepted under a proposed contract ('the-answer'): an accepted beat needs an accepted contract"]);
});

test("an accepted plan needs every beat accepted, and its contract", () => {
  const one = accepted();
  one.beats[4].state = "proposed";
  delete one.beats[4].seal;
  assert.deepEqual(checkPlan(one).errors, ["the plan is accepted and 1 beat is still proposed ('the-risk'): accept it, or set the plan back to draft"]);
  const open = accepted();
  open.contract.state = "proposed";
  has(checkPlan(open).errors, /^the plan is accepted under a proposed contract$/);
});

test("an accepted full plan says how every beat is told", () => {
  const plan = accepted();
  delete plan.beats[3].telling;
  assert.deepEqual(checkPlan(plan).errors, ["beat 'who-stays' has no telling: an accepted full plan says how every beat is told"]);
});

test("reordering beats breaks the plan's seal and no beat's", () => {
  const plan = accepted();
  [plan.beats[1], plan.beats[3]] = [plan.beats[3], plan.beats[1]];
  assert.deepEqual(checkPlan(plan).errors, [changed("the plan", "draft")]);
  const cut = accepted();
  cut.retired.push("an-old-beat");
  assert.deepEqual(checkPlan(cut).errors, [changed("the plan", "draft")]);
});

test("a record set back to proposed with its old seal still on it is a warning, not an error", () => {
  const plan = accepted();
  plan.status = "draft";
  plan.beats[0].state = "proposed";
  const result = checkPlan(plan);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, ["beat 'the-answer' is not accepted and still carries a seal: accept writes a new one", "the plan is not accepted and still carries a seal: accept writes a new one"]);
});

test("accept contract, then plan, seals everything, and the plan is ready", () => {
  const before = valid();
  const { plan, done, refused } = accept(before, ["contract", "plan"], { on: ON });
  assert.deepEqual(refused, []);
  assert.deepEqual(before, valid(), "accept does not touch the plan it was given");
  assert.match(plan.contract.seal, SEAL);
  assert.match(plan.seal, SEAL);
  assert.ok(plan.seal.startsWith(`${ON}:`));
  assert.deepEqual([plan.status, plan.contract.state, plan.beats.map((b) => b.state)], ["accepted", "accepted", Array(6).fill("accepted")]);
  for (const beat of plan.beats) assert.equal(beat.seal, `${ON}:${sealOf("beat", beat, plan)}`);
  clean(checkPlan(plan), "what accept leaves passes the check");
  assert.deepEqual(done, [`contract accepted, seal ${plan.contract.seal}`, `plan accepted with 6 beats, seal ${plan.seal}`]);
  assert.deepEqual(planStates(plan), { status: "accepted", contract: "accepted", beats: { accepted: plan.beats.map((b) => b.id), proposed: [] }, storyline: "price-first", ready: true, blockers: [] });
});

test("planStates on a draft says what stands between it and ready", () => {
  assert.deepEqual(planStates(valid()), {
    status: "draft", contract: "proposed",
    beats: { accepted: [], proposed: ["the-answer", "support-cost", "last-increase", "who-stays", "the-risk", "the-ask"] },
    storyline: "price-first", ready: false,
    blockers: ["the plan is draft, not accepted", "the contract is proposed", "6 beats proposed: the-answer, support-cost, last-increase, who-stays, the-risk, the-ask"],
  });
  const off = valid(); off.schema = 2;
  has(planStates(off).blockers, /^the shape check finds 1 error$/);
  assert.equal(planStates(null).ready, false);
});

test("accept plan is refused under a proposed contract, unless contract is listed before it", () => {
  const alone = accept(valid(), ["plan"], { on: ON });
  assert.deepEqual(alone.refused, ["plan not accepted: the contract is still proposed; accept it first, or list contract before plan"]);
  assert.deepEqual([alone.done, alone.plan], [[], valid()], "a refusal changes nothing");
  assert.deepEqual(accept(valid(), ["plan", "contract"], { on: ON }).refused, alone.refused, "contract after plan is too late");
  const small = accept(light(), ["contract", "plan"], { on: ON });
  assert.deepEqual([small.refused, small.plan.status, planStates(small.plan).ready], [[], "accepted", true], "the light path is one call");
  const clip = light(); clip.beats = clip.beats.slice(0, 1);
  assert.deepEqual(accept(clip, ["contract", "plan"], { on: ON }).refused, [], "a one-beat clip can be accepted");
});

test("accept plan is refused while the check has errors, and a refusal accepts nothing", () => {
  const unmet = valid(); unmet.beats[3].function = "context";
  const first = accept(unmet, ["contract", "plan"], { on: ON });
  assert.deepEqual(first.refused, ["plan not accepted: 1 support beat: a full answer-first plan has at least 2"]);
  assert.equal(first.plan.contract.state, "proposed", "the contract listed before it is not accepted either");
  const untold = valid(); delete untold.beats[0].telling;
  assert.deepEqual(accept(untold, ["contract", "plan"], { on: ON }).refused, ["plan not accepted: beat 'the-answer' has no telling: an accepted full plan says how every beat is told"]);
  const wrong = valid(); wrong.beats[0].summary = "";
  has(accept(wrong, ["contract", "plan"], { on: ON }).refused, /^plan not accepted: beat 'the-answer': summary is missing$/);
  assert.deepEqual(accept(valid(), ["contract", "plan"], { on: ON, dir: path.join("plans", "other") }).refused, ["plan not accepted: name 'pricing-memo' is not its folder's, 'other'"]);
});

test("accept contract is refused while the check has an error in the contract, naming each, and writes nothing", () => {
  const plan = valid(); plan.contract.audience = ""; plan.contract.context = "email";
  const first = accept(plan, ["contract", "beats"], { on: ON });
  assert.deepEqual(first.refused, [
    "contract not accepted: contract.audience is missing", 'contract not accepted: contract.context "email" is not one of read-alone, presented-live, watched, heard',
    "beats not accepted: the contract is still proposed, and an accepted beat needs an accepted contract",
  ]);
  assert.deepEqual([first.done, first.plan], [[], plan], "nothing is sealed: the beats listed after it are not accepted either");
  for (const options of [{}, { light: true }, { structure: "contrast" }]) {
    const raw = accept(skeleton(options), ["contract"], { on: ON });
    assert.ok(raw.refused.length >= 3 && raw.refused.every((line) => line.startsWith("contract not accepted: contract.")), `an empty contract is not sealed (${JSON.stringify(options)}): ${raw.refused.join("; ")}`);
    assert.equal(raw.plan.contract.state, "proposed");
  }
  // An error elsewhere in the plan is not the contract's: the contract stop comes before the beats are written.
  const early = valid(); early.beats[0].summary = ""; early.schema = 2;
  assert.deepEqual(accept(early, ["contract"], { on: ON }).refused, []);
  assert.deepEqual(checkPlan(plan).contract, ["contract.audience is missing", 'contract.context "email" is not one of read-alone, presented-live, watched, heard'], "checkPlan says which of its errors are the contract's");
  assert.deepEqual(checkPlan(valid()).contract, []);
});

test("a changed contract is accepted again by name, and that breaks the plan's seal until the plan is accepted again", () => {
  const plan = accepted();
  plan.contract.audience = "The board, who meet once a quarter.";
  assert.deepEqual(checkPlan(plan).errors, [changed("the contract")]);
  assert.deepEqual(accept(plan, ["plan"], { on: "2026-02-01" }).refused, [`plan not accepted: ${changed("the contract")}`], "the plan target does not seal a changed contract");
  const again = accept(plan, ["contract"], { on: "2026-02-01" });
  assert.deepEqual(again.refused, []);
  assert.deepEqual(again.done, [`contract accepted again: changed since ${ON}, seal ${again.plan.contract.seal}`]);
  assert.ok(again.plan.contract.seal.startsWith("2026-02-01:"));
  assert.deepEqual(checkPlan(again.plan).errors, [changed("the plan", "draft")], "the plan was accepted under the contract as it was");
  const whole = accept(again.plan, ["plan"], { on: "2026-02-02" });
  assert.deepEqual(whole.done, [`plan accepted again: changed since ${ON}, with 6 beats, seal ${whole.plan.seal}`]);
  clean(checkPlan(whole.plan), "contract, then plan, each after a yes");
  assert.deepEqual(accept(plan, ["contract", "plan"], { on: "2026-02-01" }).refused, [], "or both in one call");
});

test("the plan's seal covers the picked storyline: swapping or deleting the pick breaks it", () => {
  const two = () => {
    const plan = valid();
    plan.storylines.push({ ...plan.storylines[0], id: "risk-first", differs: "The risk leads, and the price follows it.", state: "dropped" });
    return accepted(plan);
  };
  clean(checkPlan(two()), "one picked, one dropped");
  const swapped = two();
  swapped.storylines[0].state = "dropped"; swapped.storylines[1].state = "picked";
  assert.deepEqual(checkPlan(swapped).errors, [changed("the plan", "draft")]);
  const reworded = two();
  reworded.storylines[1].premise = "Open on what a rival could do, then the price.";
  clean(checkPlan(reworded), "a storyline's own words are not under the seal: the pick is");
  const gone = two();
  delete gone.storylines;
  assert.deepEqual(checkPlan(gone).errors, [PICK, changed("the plan", "draft")]);
  const again = accept(swapped, ["plan"], { on: "2026-02-01" });
  assert.deepEqual(again.done, [`plan accepted again: changed since ${ON}, with 6 beats, seal ${again.plan.seal}`]);
  assert.notEqual(sealOf("plan", two()), sealOf("plan", swapped));
});

test("a full plan is not accepted without one picked storyline, and a light plan needs none", () => {
  const bare = valid(); delete bare.storylines;
  clean(checkPlan(bare), "a draft may still be waiting for its storyline");
  assert.deepEqual(accept(bare, ["contract", "plan"], { on: ON }).refused, [`plan not accepted: ${PICK}`]);
  assert.deepEqual(planStates(bare).blockers.at(-1), "no storyline is picked");
  const drafted = fill(skeleton({ structure: "explainer" }));
  assert.equal(drafted.storylines, undefined, "skeleton --structure prints a draft that still needs its storyline");
  assert.deepEqual(accept(drafted, ["contract", "plan"], { on: ON }).refused, [`plan not accepted: ${PICK}`]);
  has(checkPlan(sealAll(fill(skeleton({ structure: "explainer" })))).errors, /^no storyline is picked: a full plan is accepted on one picked storyline/);
  const unpicked = valid(); unpicked.storylines[0].state = "proposed";
  assert.deepEqual(accept(unpicked, ["contract", "plan"], { on: ON }).refused, ["plan not accepted: no storyline is picked: the status is candidate until one is"]);
  const one = accept(unpicked, ["storyline:price-first", "contract", "plan"], { on: ON });
  assert.deepEqual([one.refused, one.plan.status, planStates(one.plan).storyline], [[], "accepted", "price-first"], "a single real storyline, picked by the person, is enough");
  assert.deepEqual(accept(light(), ["contract", "plan"], { on: ON }).refused, [], "the light path has no storyline stop");
});

test("accept says when it seals again a record that changed since its seal", () => {
  const plan = accepted();
  plan.beats[1].summary = "Supporting a team seat costs twice what the seat brings in.";
  const again = accept(plan, ["beat:support-cost"], { on: "2026-02-01" });
  assert.deepEqual(again.done, [`beat 'support-cost' accepted again: changed since ${ON}, seal ${again.plan.beats[1].seal}`]);
  const first = accept(valid(), ["contract", "beat:the-answer"], { on: ON });
  assert.ok(first.done.every((line) => !line.includes("again")), "a first acceptance is not a second");
});

test("accept refuses a beat under a proposed contract, an id the plan does not have, and a word that is no target", () => {
  const under = "the contract is still proposed, and an accepted beat needs an accepted contract";
  assert.deepEqual(accept(valid(), ["beat:the-answer"], { on: ON }).refused, [`beat 'the-answer' not accepted: ${under}`]);
  assert.deepEqual(accept(valid(), ["beats"], { on: ON }).refused, [`beats not accepted: ${under}`]);
  assert.deepEqual(accept(valid(), ["contract", "beat:no-such"], { on: ON }).refused, ["beat 'no-such' not accepted: the plan has no such beat"]);
  assert.deepEqual(accept(valid(), ["everything"], { on: ON }).refused, ["'everything' is not a target: contract, storyline:<id>, beat:<id>, beats, plan"]);
  assert.deepEqual(accept(valid(), ["contract"], { on: "soon" }).refused, ['nothing accepted: "soon" is not a date, YYYY-MM-DD']);
  assert.deepEqual(accept(null, ["contract"], { on: ON }).refused, ["nothing accepted: the plan is not a JSON object"]);
  const noContract = valid(); delete noContract.contract;
  assert.deepEqual(accept(noContract, ["contract"], { on: ON }).refused, ["contract not accepted: the plan has no contract"]);
});

test("accept beat:<id> seals one beat again after a change, and beats accepts every proposed one", () => {
  const edited = accepted();
  edited.beats[1].summary = "Supporting a team seat costs twice what the seat brings in.";
  const again = accept(edited, ["beat:support-cost"], { on: "2026-02-01" });
  assert.deepEqual(again.refused, []);
  assert.equal(again.plan.beats[1].seal, `2026-02-01:${sealOf("beat", edited.beats[1], edited)}`);
  clean(checkPlan(again.plan), "sealed again");

  const some = accept(valid(), ["contract", "beats"], { on: ON });
  assert.deepEqual([some.refused, some.plan.status, some.plan.beats.every((b) => b.state === "accepted" && SEAL.test(b.seal))], [[], "draft", true]);
  assert.equal(some.done.at(-1), "6 beats accepted");
});

test("accept storyline:<id> picks it, drops the others, and sets the structure", () => {
  const offered = fill(skeleton());
  offered.storylines.push({ ...offered.storylines[0], id: "c", differs: "Leads with the customer." });
  offered.storylines[1].structure = "explainer";
  const { plan, done, refused } = accept(offered, ["storyline:b"], { on: ON });
  assert.deepEqual(refused, []);
  assert.deepEqual(plan.storylines.map((s) => [s.id, s.state]), [["a", "dropped"], ["b", "picked"], ["c", "dropped"]]);
  assert.deepEqual([plan.structure, plan.status, planStates(plan).storyline], ["explainer", "draft", "b"]);
  assert.deepEqual(Object.keys(plan).slice(0, 5), ["schema", "name", "title", "scale", "structure"], "structure lands beside scale");
  assert.deepEqual(done, ["storyline 'b' picked, structure explainer; dropped a, c"]);
  assert.deepEqual(accept(offered, ["storyline:z"], { on: ON }).refused, ["storyline 'z' not picked: the plan offers a, b, c"]);
  has(checkPlan({ ...plan, structure: "contrast" }).errors, /^storyline 'b' is picked and its structure is explainer; the plan's is contrast$/);
});

test("accept keeps keys it does not know how to seal, and a second run changes nothing", () => {
  const plan = valid();
  plan.beats[0].slide = 4;
  plan.note = "kept";
  const first = accept(plan, ["contract", "beats"], { on: ON });
  assert.deepEqual(first.refused, []);
  assert.deepEqual([first.plan.beats[0].slide, first.plan.note], [4, "kept"]);
  plan.contract.reviewer = "sam";
  has(accept(plan, ["contract"], { on: ON }).refused, /^contract not accepted: unknown key 'reviewer' in the contract/);
  assert.deepEqual(Object.keys(first.plan.beats[0]), ["id", "function", "summary", "telling", "state", "seal", "slide"], "the seal lands beside the state");

  const whole = accepted();
  const second = accept(whole, ["contract", "beats", "plan"], { on: "2027-03-03" });
  assert.deepEqual(second.plan, whole, "the same plan, with the seals and the dates it had");
  assert.deepEqual(second.done, [`contract already accepted, seal ${whole.contract.seal}`, "no beat is proposed", `plan already accepted, seal ${whole.seal}`]);
});

test("ids are never reused: a cut beat's id moves to retired, and the plan is accepted again without it", () => {
  const plan = accepted();
  const [cut] = plan.beats.splice(4, 1);
  plan.retired.push(cut.id);
  assert.deepEqual(checkPlan(plan).errors, [changed("the plan", "draft")]);
  const again = accept(plan, ["plan"], { on: "2026-02-01" });
  assert.deepEqual(again.refused, []);
  assert.ok(again.plan.seal.startsWith("2026-02-01:"));
  assert.ok(again.plan.beats.every((b) => b.seal.startsWith(`${ON}:`)), "the beats keep the seals they had");
  clean(checkPlan(again.plan), "accepted again");
});

// ---- coverage --------------------------------------------------------------

/** A deck that follows the medium contract: a title frame, then one slide per beat. */
const deck = (plan = valid()) => ({
  schema: 1, plan: plan.name, medium: "deck",
  slides: [{ id: "s01", beats: [], frame: "title" }, ...plan.beats.map((b, i) => ({ id: `s0${i + 2}`, beats: [b.id], seconds: 20 }))],
});
/** A medium file read and covered the way the cover command does it. */
function cover(medium, { plan = valid(), key = null, ...options } = {}) {
  const read = unitsOf(medium, { key, plan });
  return { ...read, ...coverage(plan, read.units, { omits: read.omits, ...options }) };
}

test("covers is the plain two-way core: targets nobody cites, units that cite nothing, citations of nothing", () => {
  const units = [{ id: "c1", beats: ["s010"] }, { id: "c2", beats: [] }, { id: "c3", beats: [], frame: "end-card" }, { id: "c4", beats: ["s999", "s010"] }];
  assert.deepEqual(covers(["s010", "s020"], units), { unserved: ["s020"], idle: ["c2"], unknown: [{ unit: "c4", beat: "s999" }] });
  assert.deepEqual(covers([], []), { unserved: [], idle: [], unknown: [] });
});

test("a medium that serves every beat passes", () => {
  const result = cover(deck());
  assert.deepEqual(result.problems, []);
  assert.equal(result.key, "slides");
  assert.deepEqual(result.units[0], { id: "s01", beats: [], frame: "title", seconds: null });
  assert.deepEqual(result.units[1], { id: "s02", beats: ["the-answer"], frame: null, seconds: 20 });
  assert.equal(result.ok, true);
  assert.deepEqual([result.served, result.unserved, result.idle, result.unknown, result.retired, result.omitted, result.badOmits], [valid().beats.map((b) => b.id), [], [], [], [], [], []]);
  assert.deepEqual(result.proposed, valid().beats.map((b) => b.id), "a draft plan's beats are still proposed");
  assert.deepEqual(cover(deck(), { plan: accepted() }).proposed, []);
});

test("an unserved beat fails, and the same beat left out with a reason passes", () => {
  const short = deck(); short.slides.pop();
  const missing = cover(short);
  assert.deepEqual([missing.ok, missing.unserved], [false, ["the-ask"]]);
  short.omits = [{ beat: "the-ask", why: "The ask is made in the room, not on a slide." }];
  const left = cover(short);
  assert.deepEqual([left.ok, left.unserved, left.omitted], [true, [], [{ beat: "the-ask", why: "The ask is made in the room, not on a slide." }]]);
});

test("an omit with no reason, or of a beat a unit serves, fails", () => {
  const short = deck(); short.slides.pop();
  short.omits = [{ beat: "the-ask", why: "  " }];
  const silent = cover(short);
  assert.deepEqual([silent.ok, silent.unserved, silent.badOmits], [false, ["the-ask"], [{ beat: "the-ask", why: "", problem: "no-reason" }]]);
  const both = deck(); both.omits = [{ beat: "the-ask", why: "Said aloud." }];
  assert.deepEqual([cover(both).ok, cover(both).badOmits], [false, [{ beat: "the-ask", why: "Said aloud.", problem: "served" }]]);
  const stray = deck(); stray.omits = [{ beat: "nobody", why: "x" }, { beat: "gone", why: "x" }];
  const plan = valid(); plan.retired = ["gone"];
  assert.deepEqual(cover(stray, { plan }).badOmits.map((o) => o.problem), ["unknown", "retired"]);
  const bad = deck(); bad.omits = [{ why: "no beat named" }];
  assert.deepEqual(cover(bad).problems, ["omits[0] names no beat"]);
});

test("a unit with no beats and no frame is idle, and with a frame it passes", () => {
  const medium = deck(); delete medium.slides[0].frame;
  assert.deepEqual([cover(medium).ok, cover(medium).idle], [false, ["s01"]]);
  medium.slides[0].frame = "divider";
  assert.deepEqual([cover(medium).ok, cover(medium).idle], [true, []]);
  medium.slides[0].frame = "Title Slide";
  assert.deepEqual(cover(medium).problems, ["unit 's01': frame \"Title Slide\" is not a word such as title, divider, end-card"]);
});

test("a citation of an unknown id and of a retired id are told apart", () => {
  const plan = valid(); plan.retired = ["old-hook"];
  const medium = deck(plan);
  medium.slides[2].beats.push("made-up");
  medium.slides[3].beats.push("old-hook");
  const result = cover(medium, { plan });
  assert.equal(result.ok, false);
  assert.deepEqual(result.unknown, [{ unit: "s03", beat: "made-up" }]);
  assert.deepEqual(result.retired, [{ unit: "s04", beat: "old-hook" }]);
});

test("a medium made for another plan fails, and so does one with no schema or a unit id used twice", () => {
  const other = deck(); other.plan = "another-plan";
  assert.deepEqual(cover(other).problems, ["this file is for plan 'another-plan', not 'pricing-memo'"]);
  assert.deepEqual(unitsOf(other).problems, [], "with no plan to hold it to, the name is only read");
  const none = deck(); delete none.plan; delete none.schema;
  assert.deepEqual(cover(none).problems, ["schema is undefined, expected 1", "plan is missing: the name of the narrative plan this file cites"]);
  const twice = deck(); twice.slides[2].id = "s02";
  assert.deepEqual(cover(twice).problems, ["unit id 's02' is used twice"]);
  const wrong = deck(); wrong.slides[1].beats = "the-answer"; wrong.slides[2].seconds = "20";
  assert.deepEqual(cover(wrong).problems, ["unit 's02': beats is not a list of beat ids", "unit 's03': seconds \"20\" is not a number from 0 up"]);
  assert.deepEqual(unitsOf([]).problems, ["the medium file is not a JSON object"]);
});

test("two lists that could be the units need a key", () => {
  const cut = { schema: 1, plan: "pricing-memo", clips: [{ id: "c1", beats: ["the-answer"] }], titles: [{ id: "t1", beats: ["the-ask"] }], audio: [{ id: "a1", file: "vo.wav" }] };
  const unsure = unitsOf(cut);
  assert.deepEqual([unsure.key, unsure.units, unsure.problems], [null, [], ["2 lists could be the units (clips, titles): name one with --key"]]);
  const said = unitsOf(cut, { key: "clips" });
  assert.deepEqual([said.key, said.units.map((u) => u.id), said.problems], ["clips", ["c1"], []]);
  assert.deepEqual(unitsOf(cut, { key: "shots" }).problems, ["'shots' is not a list in this file: the units could be clips, titles"]);
  assert.deepEqual(unitsOf({ schema: 1, plan: "pricing-memo", notes: ["x"] }).problems, ["no list of units: one top-level list whose items carry id and beats"]);
});

test("seconds are summed against the contract's limit, in seconds or minutes", () => {
  const plan = valid(); plan.contract.limits = { minutes: 1.5 };
  assert.deepEqual(cover(deck(plan), { plan }).seconds, { total: 120, limit: 90, over: true });
  plan.contract.limits = { seconds: 120 };
  assert.deepEqual(cover(deck(plan), { plan }).seconds, { total: 120, limit: 120, over: false });
  assert.equal(cover(deck(plan), { plan }).ok, true, "running long is a warning, not a failure");
  assert.deepEqual(cover(deck()).seconds, { total: 120, limit: null, over: false });
  const untimed = deck(); for (const slide of untimed.slides) delete slide.seconds;
  assert.deepEqual(cover(untimed).seconds, { total: null, limit: null, over: false });
});

test("cited-only passes with beats unserved and still fails an unknown one", () => {
  const animatic = { schema: 1, plan: "pricing-memo", shots: [{ id: "s010", beats: ["the-answer"] }] };
  assert.equal(cover(animatic).ok, false);
  const some = cover(animatic, { citedOnly: true });
  assert.deepEqual([some.ok, some.served, some.unserved.length], [true, ["the-answer"], 5]);
  animatic.shots.push({ id: "s020", beats: ["made-up"] });
  assert.deepEqual([cover(animatic, { citedOnly: true }).ok, cover(animatic, { citedOnly: true }).unknown], [false, [{ unit: "s020", beat: "made-up" }]]);
});

const DRAFT = [
  "---", "title: Pricing", "<!-- beat: not-a-marker -->", "---", "",
  "# Why the team tier needs a new price", "",
  "<!-- beat: the-answer -->", "Raise it to 24 dollars. Do it this quarter.", "",
  "## What it costs", "",
  "<!-- beat: support-cost, last-increase -->", "A seat costs 31 dollars to support. It brings in 18.", "Small teams left; large ones stayed.", "",
  "```html", "<!-- beat: in-a-fence -->", "```", "",
  "<!--beats: who-stays the-risk-->", "- Shared billing keeps teams. That is most of them.", "- A rival could undercut us.", "",
  "<!-- frame: sign-off -->", "Thanks for reading.", "",
].join("\n");

test("proseUnits reads one unit per marker, and leaves frontmatter, the H1 and fenced code alone", () => {
  assert.deepEqual(proseUnits(DRAFT), [
    { id: "L8", beats: ["the-answer"], frame: null, line: 8, endLine: 11, words: 12 },
    { id: "L13", beats: ["support-cost", "last-increase"], frame: null, line: 13, endLine: 19, words: 20 },
    { id: "L21", beats: ["who-stays", "the-risk"], frame: null, line: 21, endLine: 23, words: 14 },
    { id: "L25", beats: [], frame: "sign-off", line: 25, endLine: 26, words: 3 },
  ]);
  const result = coverage(valid(), proseUnits(DRAFT));
  assert.deepEqual([result.ok, result.unserved, result.idle], [false, ["the-ask"], []]);
  assert.deepEqual(proseUnits(""), []);
});

test("proseUnits flags text before the first marker as a unit that cites nothing", () => {
  const text = ["# Title", "", "An opening nobody planned.", "It runs two lines.", "", "<!-- beat: the-answer -->", "Raise it."].join("\n");
  const units = proseUnits(text);
  assert.deepEqual(units[0], { id: "L3", beats: [], frame: null, line: 3, endLine: 4, words: 8 });
  assert.deepEqual(coverage(valid(), units, { citedOnly: true }).idle, ["L3"]);
  assert.deepEqual(proseUnits("<!-- beat: -->\nNo id named.")[0].beats, [], "a marker that names nothing cites nothing");
});

test("cleanProse removes the marker lines and nothing else", () => {
  const lines = DRAFT.split("\n");
  const markers = [8, 13, 21, 25];
  assert.equal(cleanProse(DRAFT), lines.filter((_, i) => !markers.includes(i + 1)).join("\n"));
  assert.match(cleanProse(DRAFT), /<!-- beat: not-a-marker -->[\s\S]*<!-- beat: in-a-fence -->/, "a comment in frontmatter or a fence is the draft's own");
  assert.equal(cleanProse("no markers\r\nat all\r\n"), "no markers\r\nat all\r\n");
  assert.deepEqual(proseUnits(cleanProse(DRAFT)).map((u) => u.beats), [[]], "nothing is left to cite a beat");
});

test("skim keeps the headings and each paragraph's first sentence", () => {
  assert.equal(cleanProse(DRAFT, { skim: true }), [
    "# Why the team tier needs a new price", "Raise it to 24 dollars.", "## What it costs", "A seat costs 31 dollars to support.",
    "- Shared billing keeps teams.", "- A rival could undercut us.", "Thanks for reading.", "",
  ].join("\n\n").replace(/\n\n$/, "\n"));
});

test("skim keeps a list item's marker with its first sentence, and does not stop at an abbreviation", () => {
  const skim = (...lines) => cleanProse(lines.join("\n"), { skim: true });
  assert.equal(skim("1. Merge your branch first. Then wait.", "2) Tag it. Then tell the channel.", "- [ ] Check staging. Twice."), "1. Merge your branch first.\n\n2) Tag it.\n\n- [ ] Check staging.\n");
  assert.equal(skim("Staging freezes at 12 p.m. Friday, e.g. for the upgrade. Merge before then."), "Staging freezes at 12 p.m. Friday, e.g. for the upgrade.\n");
  assert.equal(skim("We ship v2 on Dec. 15 so plan for it. Tell your team."), "We ship v2 on Dec. 15 so plan for it.\n");
  assert.equal(skim("3. Costs $1,400 vs. $500 for ours."), "3. Costs $1,400 vs. $500 for ours.\n");
  assert.equal(skim('He said "wait." Then it shipped.'), 'He said "wait."\n');
  assert.equal(skim("No full stop here"), "No full stop here\n");
});

test("a fence closes only on a fence at least as long as the one that opened it", () => {
  const nested = ["<!-- beat: the-answer -->", "An example follows.", "````md", "```", "<!-- beat: in-a-nested-fence -->", "```", "````", "After the example.", ""].join("\n");
  assert.deepEqual(proseUnits(nested).map((u) => [u.beats, u.words]), [[["the-answer"], 9]], "the marker inside the four-backtick fence is the example's own");
  assert.match(cleanProse(nested), /<!-- beat: in-a-nested-fence -->/);
  const longer = ["<!-- beat: the-answer -->", "```", "<!-- beat: inside -->", "`````", "<!-- beat: the-ask -->", "Approve it."].join("\n");
  assert.deepEqual(proseUnits(longer).map((u) => u.beats), [["the-answer"], ["the-ask"]], "a longer fence closes a shorter one");
  const tildes = ["<!-- beat: the-answer -->", "~~~", "```", "<!-- beat: inside -->", "~~~", "<!-- beat: the-ask -->", "Approve it."].join("\n");
  assert.deepEqual(proseUnits(tildes).map((u) => u.beats), [["the-answer"], ["the-ask"]], "and only its own character closes it");
});

test("a comment that tries to be a marker and is not one is reported by line, and never left in the clean copy", () => {
  const draft = ["# Pricing", "", "<!-- beat: the-answer -->", "Raise it.", "", "<!-- Beat: support-cost -->", "A seat costs more than it brings in.", "", "<!-- frame: sign-off --> thanks", "Thanks for reading.", "", "<!-- a note about the next beat -->", "```", "<!-- Beat: in-a-fence -->", "```", ""].join("\n");
  assert.deepEqual(markerProblems(draft), [{ line: 6, text: "<!-- Beat: support-cost -->" }, { line: 9, text: "<!-- frame: sign-off --> thanks" }]);
  assert.deepEqual(markerProblems(DRAFT), []);
  const cleaned = cleanProse(draft);
  assert.doesNotMatch(cleaned, /Beat: support-cost|frame: sign-off/, "no marker, well formed or not, reaches a reader");
  assert.match(cleaned, /<!-- a note about the next beat -->[\s\S]*<!-- Beat: in-a-fence -->/, "any other comment, and a fence, are the draft's own");
  assert.doesNotMatch(cleanProse(draft, { skim: true }), /Beat:|frame:/);
  assert.deepEqual(proseUnits(draft).map((u) => [u.id, u.beats, u.words]), [["L3", ["the-answer"], 21]], "a malformed marker starts no unit and is not counted as text");
});

test("cover fails a malformed marker with its line number", (t) => {
  const { dir } = planted(t);
  const draft = write(dir, "draft.md", ["<!-- beat: the-answer, support-cost, last-increase, who-stays, the-risk -->", "Raise it.", "", "<!-- Beat: the-ask -->", "Approve it on Thursday.", ""].join("\n"));
  const r = cli("cover", dir, draft);
  assert.deepEqual([r.status, r.lines.filter((l) => l.startsWith("error:"))], [1, [
    "error: line 4 looks like a beat marker and is not one: write <!-- beat: id --> or <!-- frame: word -->, in lowercase and alone on its line",
    "error: beat 'the-ask' is served by no section: start one with <!-- beat: the-ask -->",
  ]]);
});

// ---- the command line ------------------------------------------------------

/** A plan in a folder of its own name, as a repo holds one. */
function planted(t, plan = valid()) {
  const root = tempDir(t, "narrative-");
  const file = write(root, `${plan.name}/plan.json`, `${JSON.stringify(plan, null, 2)}\n`);
  return { root, dir: path.dirname(file), file };
}
/** Run main in this process; returns the exit code and what it printed. */
function cli(...argv) {
  let stdout = "", stderr = "";
  const status = main(argv, { out: (s) => { stdout += s; }, err: (s) => { stderr += s; } });
  return { status, stdout, stderr, lines: stdout.split("\n").filter(Boolean) };
}

test("COMMANDS names the five commands, each with its usage and flags", () => {
  assert.deepEqual(Object.keys(COMMANDS), ["skeleton", "check", "cover", "accept", "clean"]);
  assert.deepEqual(JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(COMMANDS).map(([name, c]) => [name, Object.keys(c.flags)])))), {
    skeleton: ["light", "structure"], check: ["ready", "require-sources", "repo"], cover: ["key", "cited-only"], accept: ["on"], clean: ["skim", "out"],
  });
  for (const [name, command] of Object.entries(COMMANDS)) assert.ok(command.usage.startsWith(`${name} `) || command.usage === name, name);
});

test("check prints the fixed sentence last and exits 0, through the script as a person runs it", (t) => {
  const { dir, file } = planted(t);
  for (const given of [dir, file]) {
    const r = runNode(SCRIPT, ["check", given]);
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, `${PASS_SHAPE}\n`, ""]);
  }
});

test("check prints error, warning and note lines, then the file and its count, and exits 1", (t) => {
  const plan = valid();
  plan.schema = 2;
  plan.claims[2].source = NEEDS_SOURCE;
  plan.claims.push({ id: "spare", text: "Nobody mentions this.", source: "stated: the team, 2026" });
  const { file } = planted(t, plan);
  const r = runNode(SCRIPT, ["check", file]);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, `error: schema is 2, expected 1\nwarning: claim 'spare' is cited by no beat\nnote: claim 'shared-billing' needs a source\n${file}: 1 error(s)\n`);
});

test("check holds a plan to its folder's name, resolves sources with --repo, and requires them when asked", (t) => {
  const { root, dir, file } = planted(t);
  const moved = write(root, "elsewhere/plan.json", fs.readFileSync(file, "utf8"));
  assert.match(cli("check", moved).stdout, /^error: name 'pricing-memo' is not its folder's, 'elsewhere'\n/);
  assert.deepEqual(cli("check", dir, "--repo", root).lines, ["error: claim 'cost-per-seat': source 'finance/support-costs.md:14': no such file in the repo", `${file}: 1 error(s)`]);
  write(root, "finance/support-costs.md", "x\n".repeat(13));
  assert.deepEqual(cli("check", dir, "--repo", root).lines, ["error: claim 'cost-per-seat': source 'finance/support-costs.md:14' is past the end: the file has 13 lines", `${file}: 1 error(s)`]);
  write(root, "finance/support-costs.md", "x\n".repeat(14));
  assert.equal(cli("check", dir, "--repo", root).stdout, `${PASS_SHAPE}\n`);
  assert.equal(cli("check", dir, `--repo=${root}`).status, 0);

  const open = valid(); open.claims[0].source = NEEDS_SOURCE;
  const loose = planted(t, open);
  assert.deepEqual(cli("check", loose.dir).lines, ["note: claim 'cost-per-seat' needs a source", PASS_SHAPE]);
  const strict = cli("check", loose.dir, "--require-sources");
  assert.deepEqual([strict.status, strict.lines], [1, ["error: claim 'cost-per-seat' needs a source", `${loose.file}: 1 error(s)`]]);
});

test("check --ready on a draft exits 1 and names what is still proposed", (t) => {
  const { dir, file } = planted(t);
  assert.equal(cli("check", dir).status, 0, "a draft passes the shape check");
  const r = cli("check", dir, "--ready");
  assert.equal(r.status, 1);
  assert.deepEqual(r.lines, [
    "error: not ready: the plan is draft, not accepted",
    "error: not ready: the contract is proposed",
    "error: not ready: 6 beats proposed: the-answer, support-cost, last-increase, who-stays, the-risk, the-ask",
    `${file}: 3 error(s)`,
  ]);
  const done = planted(t, accepted());
  assert.equal(cli("check", done.dir, "--ready").stdout, `${PASS_SHAPE}\n`);
});

test("--json prints one object that carries the pass sentence, or null", (t) => {
  const { dir } = planted(t);
  const pass = JSON.parse(cli("check", dir, "--json").stdout);
  assert.deepEqual(Object.keys(pass), ["ok", "pass", "errors", "warnings", "notes", "states"]);
  assert.deepEqual([pass.ok, pass.pass, pass.errors, pass.states.ready], [true, PASS_SHAPE, [], false]);
  const failed = cli("check", dir, "--ready", "--json");
  const fail = JSON.parse(failed.stdout);
  assert.deepEqual([failed.status, fail.ok, fail.pass, fail.errors.length, fail.states.contract], [1, false, null, 3, "proposed"]);
  const ready = planted(t, accepted());
  assert.equal(JSON.parse(cli("check", ready.dir, "--ready", "--json").stdout).states.ready, true);
});

test("cover passes on a medium that serves every beat, and its last line is the coverage sentence", (t) => {
  const { dir } = planted(t);
  const medium = write(dir, "deck.json", JSON.stringify(deck()));
  const r = runNode(SCRIPT, ["cover", dir, medium]);
  assert.deepEqual([r.status, r.stderr], [0, ""]);
  assert.deepEqual(r.stdout.split("\n").filter(Boolean), ["note: 6 cited beats are still proposed: the-answer, support-cost, last-increase, who-stays, the-risk, the-ask", PASS_COVERAGE]);
  const json = JSON.parse(cli("cover", dir, medium, "--json").stdout);
  assert.deepEqual([json.ok, json.pass, json.coverage.ok, json.coverage.served.length], [true, PASS_COVERAGE, true, 6]);
  assert.deepEqual(Object.keys(json), ["ok", "pass", "errors", "warnings", "notes", "states", "coverage"]);
});

test("cover names an unserved beat, an idle unit, an unknown citation and a retired one, each in its own words", (t) => {
  const plan = valid(); plan.retired = ["old-hook"];
  const { dir } = planted(t, plan);
  const medium = deck(plan);
  medium.slides.pop();
  delete medium.slides[0].frame;
  medium.slides[2].beats.push("made-up");
  medium.slides[3].beats.push("old-hook");
  medium.omits = [{ beat: "the-risk", why: "" }];
  const file = write(dir, "deck.json", JSON.stringify(medium));
  const r = cli("cover", dir, file);
  assert.equal(r.status, 1);
  assert.deepEqual(r.lines.filter((l) => l.startsWith("error:")), [
    "error: beat 'the-ask' is served by no unit: cite it, or list it under omits with a why",
    "error: unit 's01' cites no beat and has no frame",
    "error: unit 's03' cites 'made-up', which is not a beat of this plan",
    "error: unit 's04' cites 'old-hook', which was retired from this plan",
    "error: omits leaves out 'the-risk', which a unit serves: drop the omit, or the citation",
  ]);
  assert.equal(r.lines.at(-1), `${file}: 5 error(s)`);
});

test("cover reports a plan's shape errors under the plan's file, a medium for another plan, and a list it cannot pick", (t) => {
  const plan = valid(); plan.schema = 2;
  const { dir, file } = planted(t, plan);
  const other = deck(plan); other.plan = "another-plan";
  const medium = write(dir, "deck.json", JSON.stringify(other));
  assert.deepEqual(cli("cover", dir, medium).lines.slice(0, 2), [`error: ${file}: schema is 2, expected 1`, "error: this file is for plan 'another-plan', not 'pricing-memo'"]);

  const good = planted(t);
  const cut = write(good.dir, "cut.json", JSON.stringify({ schema: 1, plan: "pricing-memo", clips: valid().beats.map((b, i) => ({ id: `c${i}`, beats: [b.id] })), titles: [{ id: "t1", beats: ["the-ask"] }] }));
  const unsure = cli("cover", good.dir, cut);
  assert.deepEqual([unsure.status, unsure.lines], [1, ["error: 2 lists could be the units (clips, titles): name one with --key", `${cut}: 1 error(s)`]]);
  assert.equal(cli("cover", good.dir, cut, "--key", "clips").status, 0);
});

test("cover warns when the units run past the contract's time, and --cited-only lets unserved beats through", (t) => {
  const plan = valid(); plan.contract.limits = { seconds: 100 };
  const { dir } = planted(t, plan);
  const long = write(dir, "deck.json", JSON.stringify(deck(plan)));
  const r = cli("cover", dir, long);
  assert.equal(r.status, 0);
  assert.equal(r.lines[0], "warning: the units run 120 seconds, over the contract's 100");
  assert.equal(r.lines.at(-1), PASS_COVERAGE);

  const shots = { schema: 1, plan: plan.name, shots: [{ id: "s010", beats: ["the-answer"], seconds: 4 }] };
  const animatic = write(dir, "shots.json", JSON.stringify(shots));
  assert.equal(cli("cover", dir, animatic).status, 1);
  const some = cli("cover", dir, animatic, "--cited-only");
  assert.deepEqual([some.status, some.lines.at(-1)], [0, PASS_SHAPE], "a part is not coverage: the run ends on the shape sentence");
  has(some.lines, /^note: 5 beats not served yet, so this run does not say coverage: support-cost, last-increase, who-stays, the-risk, the-ask$/);
  assert.equal(JSON.parse(cli("cover", dir, animatic, "--cited-only", "--json").stdout).pass, PASS_SHAPE);
  assert.equal(cli("cover", dir, long, "--cited-only").lines.at(-1), PASS_COVERAGE, "with every beat served, --cited-only still ends on the coverage sentence");
  shots.omits = plan.beats.slice(1).map((b) => ({ beat: b.id, why: "Not in the animatic." }));
  write(dir, "shots.json", JSON.stringify(shots));
  assert.equal(cli("cover", dir, animatic, "--cited-only").lines.at(-1), PASS_COVERAGE, "left out with a reason counts");
  delete shots.omits;
  shots.shots[0].beats.push("made-up");
  write(dir, "shots.json", JSON.stringify(shots));
  assert.equal(cli("cover", dir, animatic, "--cited-only").status, 1);
});

test("cover reads a prose draft by its markers", (t) => {
  const { dir } = planted(t);
  const draft = write(dir, "draft.md", DRAFT);
  const r = cli("cover", dir, draft);
  assert.deepEqual([r.status, r.lines.filter((l) => l.startsWith("error:"))], [1, ["error: beat 'the-ask' is served by no section: start one with <!-- beat: the-ask -->"]]);
  write(dir, "draft.md", [
    "# Pricing", "", "Unplanned opening.", "It runs two lines.", "",
    "<!-- beat: the-answer, support-cost, last-increase, made-up -->", "Raise it, because a seat costs more than it brings in.", "",
    "<!-- beat: who-stays, the-risk, the-ask -->", "Most teams stay. Approve it on Thursday.", "",
    "<!-- frame: sign-off -->", "",
  ].join("\n"));
  const again = cli("cover", dir, draft);
  assert.deepEqual(again.lines.filter((l) => !l.startsWith("note:")), [
    "error: lines 3 to 4 cite no beat: put <!-- beat: id --> or <!-- frame: word --> above them",
    "error: the marker at line 6 cites 'made-up', which is not a beat of this plan",
    "warning: the marker at line 12 has no text under it",
    `${draft}: 2 error(s)`,
  ]);
  assert.equal(cli("cover", dir, draft, "--key", "slides").status, 2, "--key is for a JSON medium");
});

test("accept writes the seals in place, leaves no temp file, and the result parses", (t) => {
  const { dir, file } = planted(t);
  const r = runNode(SCRIPT, ["accept", dir, "contract", "plan", "--on", ON]);
  assert.deepEqual([r.status, r.stderr], [0, ""]);
  assert.deepEqual(fs.readdirSync(dir), ["plan.json"]);
  const raw = fs.readFileSync(file, "utf8");
  const plan = JSON.parse(raw);
  assert.ok(raw.endsWith("}\n") && raw.includes('\n  "schema": 1'), "two-space JSON with a final newline, as it was");
  assert.deepEqual(plan, accepted());
  assert.deepEqual(r.stdout.split("\n").filter(Boolean), [`contract accepted, seal ${plan.contract.seal}`, `plan accepted with 6 beats, seal ${plan.seal}`, `${file}: written`]);
  const bad = planted(t, skeleton({ light: true }));
  const before = fs.readFileSync(bad.file, "utf8");
  const refusedRun = cli("accept", bad.file, "contract");
  assert.equal(refusedRun.status, 1, "an empty contract is not sealed");
  has(refusedRun.lines, /^error: contract not accepted: contract\.audience is missing$/);
  assert.equal(fs.readFileSync(bad.file, "utf8"), before, "and nothing is written");
  assert.equal(cli("check", dir, "--ready").stdout, `${PASS_SHAPE}\n`);

  const again = cli("accept", dir, "contract", "plan");
  assert.deepEqual([again.status, again.lines.at(-1), fs.readFileSync(file, "utf8")], [0, `${file}: unchanged`, raw], "a second run writes nothing");
});

test("accept keeps the file's own indentation, and dates the seal today when no date is given", (t) => {
  const root = tempDir(t, "narrative-");
  const file = write(root, "pricing-memo/plan.json", `${JSON.stringify(valid(), null, "\t")}\n`);
  assert.equal(cli("accept", file, "contract").status, 0);
  const raw = fs.readFileSync(file, "utf8");
  assert.ok(raw.includes('\n\t"schema": 1'));
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const [date] = JSON.parse(raw).contract.seal.split(":");
  assert.ok(Math.abs(Date.parse(date) - Date.parse(today)) <= 86400000, `${date} is today (${today})`);
});

test("a refused accept exits 1, says why, and writes nothing", (t) => {
  const { dir, file } = planted(t);
  const before = fs.readFileSync(file, "utf8");
  const r = cli("accept", dir, "plan");
  assert.deepEqual([r.status, r.lines], [1, ["error: plan not accepted: the contract is still proposed; accept it first, or list contract before plan", `${file}: 1 error(s)`]]);
  assert.equal(fs.readFileSync(file, "utf8"), before);
  const json = JSON.parse(cli("accept", dir, "plan", "--json").stdout);
  assert.deepEqual([json.ok, json.pass, json.errors.length, json.done, json.states.status], [false, null, 1, [], "draft"]);
  assert.deepEqual(fs.readdirSync(dir), ["plan.json"]);
});

test("accept storyline:<id> on the command line picks a storyline of a candidate plan", (t) => {
  const { dir, file } = planted(t, fill(skeleton(), "two-ways"));
  const r = cli("accept", dir, "storyline:a", "--json");
  const out = JSON.parse(r.stdout);
  assert.deepEqual([r.status, out.done, out.states.storyline, out.states.status], [0, ["storyline 'a' picked, structure contrast; dropped b"], "a", "draft"]);
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).structure, "contrast");
});

test("clean prints the draft without its markers, or writes it where asked and never over the draft", (t) => {
  const dir = tempDir(t, "narrative-");
  const draft = write(dir, "draft.md", DRAFT);
  const r = runNode(SCRIPT, ["clean", draft]);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, cleanProse(DRAFT), ""]);
  assert.equal(cli("clean", draft, "--skim").stdout, cleanProse(DRAFT, { skim: true }));
  const out = path.join(dir, "clean.md");
  const wrote = cli("clean", draft, "--out", out);
  assert.deepEqual([wrote.status, wrote.stdout, fs.readFileSync(out, "utf8")], [0, `${out}: written\n`, cleanProse(DRAFT)]);
  assert.deepEqual(fs.readdirSync(dir).sort(), ["clean.md", "draft.md"]);
  const json = JSON.parse(cli("clean", draft, "--json").stdout);
  assert.deepEqual([json.ok, json.pass, json.text], [true, null, cleanProse(DRAFT)]);
  const over = cli("clean", draft, "--out", draft);
  assert.deepEqual([over.status, fs.readFileSync(draft, "utf8")], [2, DRAFT]);
  assert.match(over.stderr, /--out is the draft itself/);
});

test("skeleton prints a plan to fill in, light or full, in the structure asked for", () => {
  const r = runNode(SCRIPT, ["skeleton", "--light"]);
  assert.deepEqual([r.status, JSON.parse(r.stdout)], [0, skeleton({ light: true })]);
  assert.deepEqual(JSON.parse(cli("skeleton").stdout), skeleton());
  assert.deepEqual(JSON.parse(cli("skeleton", "--structure", "explainer", "--json").stdout), skeleton({ structure: "explainer" }));
  const bad = cli("skeleton", "--structure", "hero");
  assert.deepEqual([bad.status, bad.stdout], [2, ""]);
  assert.match(bad.stderr, /structure 'hero' is not one of answer-first, contrast, explainer, two-throughline, four-throughline/);
  assert.throws(() => skeleton({ structure: "hero" }), /is not one of answer-first/);
});

test("a file that is not JSON exits 1, and says where it stops being JSON", (t) => {
  const root = tempDir(t, "narrative-");
  const file = write(root, "pricing-memo/plan.json", '{\n  "schema": 1,\n}\n');
  const r = runNode(SCRIPT, ["check", file]);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, `error: ${file} is not JSON (line 3, column 1)\n${file}: 1 error(s)\n`);
  const word = write(root, "word/plan.json", "undefined");
  assert.equal(cli("check", word).stdout, `error: ${word} is not JSON\n${word}: 1 error(s)\n`, "with no place when the engine names none");
  assert.deepEqual(JSON.parse(cli("check", file, "--json").stdout).errors.length, 1);
  assert.throws(() => readPlan(file), (e) => e.code === 1 && /is not JSON/.test(e.message));
  const good = planted(t);
  const medium = write(good.dir, "deck.json", "not json");
  assert.equal(cli("cover", good.dir, medium).status, 1);
  assert.equal(cli("accept", file, "contract").status, 1);
});

test("readPlan takes the folder or the file, and a path that cannot be read is exit 2", (t) => {
  const { root, dir, file } = planted(t);
  assert.deepEqual(readPlan(dir), { file, dir, plan: valid() });
  assert.deepEqual(readPlan(file), { file, dir, plan: valid() });
  assert.throws(() => readPlan(path.join(root, "nowhere")), (e) => e.code === 2 && /cannot read/.test(e.message));

  const gone = runNode(SCRIPT, ["check", path.join(root, "nowhere")]);
  assert.deepEqual([gone.status, gone.stdout], [2, ""]);
  assert.match(gone.stderr, /^narrative-plan: cannot read .*nowhere\n$/);
  assert.equal(cli("check", root).status, 2, "a folder with no plan.json in it");
  assert.equal(cli("cover", dir, path.join(dir, "deck.json")).status, 2);
  assert.equal(cli("check", dir, "--repo", path.join(root, "nowhere")).status, 2);
  assert.equal(cli("clean", path.join(root, "draft.md")).status, 2);
  assert.equal(cli("clean", write(root, "d.md", "x\n"), "--out", path.join(root, "no", "such", "folder", "o.md")).status, 2);
  assert.equal(cli("accept", path.join(root, "nowhere"), "contract").status, 2);
});

test("usage errors exit 2 with the reason on stderr and nothing on stdout", (t) => {
  const { dir } = planted(t);
  const cases = [
    [[], /no command/], [["publish"], /unknown command 'publish'/], [["check"], /usage: node narrative-plan\.mjs check/],
    [["check", dir, dir], /usage: node narrative-plan\.mjs check/], [["check", dir, "--fix"], /unknown option --fix/],
    [["check", dir, "--repo"], /--repo needs a value/], [["check", dir, "--ready=yes"], /--ready takes no value/],
    [["cover", dir], /usage: node narrative-plan\.mjs cover/], [["accept", dir], /usage: node narrative-plan\.mjs accept/],
    [["accept", dir, "everything"], /'everything' is not a target: contract, storyline:<id>, beat:<id>, beats, plan/],
    [["accept", dir, "contract", "--on", "yesterday"], /--on wants a date, YYYY-MM-DD, and got 'yesterday'/],
    [["accept", dir, "contract", "--on", "2026-02-30"], /--on wants a date/],
    [["clean"], /usage: node narrative-plan\.mjs clean/], [["skeleton", "extra"], /usage: node narrative-plan\.mjs skeleton/],
  ];
  for (const [argv, reason] of cases) {
    const r = cli(...argv);
    assert.deepEqual([r.status, r.stdout], [2, ""], argv.join(" "));
    assert.match(r.stderr, reason, argv.join(" "));
  }
  assert.equal(runNode(SCRIPT, ["check", dir, "--fix"]).status, 2);
});

test("--help prints the usage of the script and of each command, and exits 0", () => {
  const top = cli("--help");
  assert.deepEqual([top.status, top.stderr], [0, ""]);
  for (const name of Object.keys(COMMANDS)) {
    assert.ok(top.stdout.includes(`  ${COMMANDS[name].usage}`), name);
    const r = cli(name, "--help");
    assert.deepEqual([r.status, r.stderr], [0, ""]);
    assert.ok(r.stdout.startsWith(`usage: node narrative-plan.mjs ${COMMANDS[name].usage}\n`), name);
  }
  assert.match(top.stdout, /Exit codes: 0 passed or done; 1 a check found something, a file is not JSON, or an accept was refused; 2 usage, or a path that cannot be read\./);
});

test("main returns the exit code without ending the process or setting its exit code", (t) => {
  const { dir } = planted(t);
  const saved = process.exitCode;
  assert.equal(cli("check", dir).status, 0);
  assert.equal(cli("check", dir, "--ready").status, 1);
  assert.equal(cli("check").status, 2);
  assert.equal(process.exitCode, saved);
});

test("no line on any path says a plan is good: not the words this checker must never print", (t) => {
  const said = [];
  const say = (...argv) => { const r = cli(...argv); said.push(r.stdout, r.stderr); return r; };
  const { root, dir } = planted(t);
  const medium = write(dir, "deck.json", JSON.stringify(deck()));
  const draft = write(dir, "draft.md", DRAFT);
  const junk = write(root, "junk/plan.json", "undefined");
  const done = planted(t, accepted());
  const messy = (() => {
    const plan = accepted();
    plan.schema = 3; plan.tone = "x"; plan.name = "Not Kebab"; plan.contract.message = "One. Two."; plan.contract.context = "email";
    plan.beats[0].function = "aha"; plan.beats[1].summary = ""; plan.beats[2].claims = ["nope"]; plan.beats[3].share = 2;
    plan.claims[0].source = "somewhere"; plan.claims[1].source = NEEDS_SOURCE; plan.retired = ["the-ask"]; delete plan.beats[4].seal;
    plan.storyform = {}; plan.storylines = [{ id: "a" }];
    return planted(t, plan);
  })();
  say("--help"); say(); say("publish");
  for (const name of Object.keys(COMMANDS)) { say(name, "--help"); say(name, "--nope"); say(name); }
  for (const where of [dir, done.dir, messy.dir, junk, path.join(root, "nowhere")]) {
    say("check", where); say("check", where, "--ready"); say("check", where, "--json"); say("check", where, "--require-sources", "--repo", root);
    say("cover", where, medium); say("cover", where, draft); say("cover", where, medium, "--cited-only", "--json"); say("cover", where, junk);
    say("accept", where, "plan"); say("accept", where, "contract", "beats", "plan", "--json"); say("accept", where, "storyline:a", "beat:zz");
  }
  say("clean", draft); say("clean", draft, "--skim", "--json"); say("clean", junk, "--out", junk);
  for (const structure of [null, ...Object.keys(STRUCTURES)]) for (const small of [false, true]) {
    const plan = skeleton({ structure, light: small });
    const result = checkPlan(plan, { requireSources: true });
    const sealed = checkPlan(sealAll(structuredClone(plan)));
    said.push(JSON.stringify(plan), ...result.errors, ...result.warnings, ...result.notes, ...sealed.errors, ...sealed.warnings, ...planStates(plan).blockers);
  }
  assert.ok(said.join("").length > 10000, "the sweep printed something to read");
  const hit = said.join("\n").split("\n").find((line) => FORBIDDEN.test(line));
  assert.equal(hit, undefined, `a line says what the checker must not: ${hit}`);
  assert.doesNotMatch(fs.readFileSync(path.join(REPO, SCRIPT), "utf8"), FORBIDDEN, "nor does any word of its source");
});

test("the module never ends the process itself, and holds no em-dash", () => {
  const source = fs.readFileSync(path.join(REPO, SCRIPT), "utf8");
  assert.doesNotMatch(source, new RegExp(`process\\.${"exit"}\\b(?!Code)`));
  assert.match(source, /process\.exitCode = main\(\)/);
  assert.ok(!source.includes(String.fromCharCode(0x2014)));
  assert.ok(!source.includes("\r\n"));
});
