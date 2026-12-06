// The deck's plan: what deck.json must be before anything is designed or
// rendered from it, and the pt deck command that writes, checks and prints it.
// The rules are tested on checkDeck; the exit codes, the files written and the
// lines printed on the command, since the present route reads those back.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { accept, sealOf, skeleton, STRUCTURES } from "../../../plugins/agentic-engineering/lib/narrative-plan.mjs";
import { ERRORS, FAMILIES, GROUNDS, LIMITS, MARKS, MECHANISM, NOTES, SUGGESTED, TITLINGS, boundOf, checkDeck, foldSuggestions, ghostTitles, newDeck, passSentence, planRows } from "../../../plugins/agentic-engineering/skills/docs/scripts/lib/deck.mjs";
import { SUBCOMMANDS, run } from "../../../plugins/agentic-engineering/skills/docs/scripts/commands/deck.mjs";
import { COMMANDS } from "../../../plugins/agentic-engineering/skills/docs/scripts/pt.mjs";
import { REPO, runNode, tempDir, write } from "./helpers.mjs";

const DOCS = path.join(REPO, "plugins", "agentic-engineering", "skills", "docs");
const PT = path.join(DOCS, "scripts", "pt.mjs");
const ON = "2026-12-01";
const NAME = "q3-pricing";
const PASS = "ok: 7 slides, every beat served or left out with a reason, every slide bound to a beat, budgets kept. This checks shape and coverage, not whether the deck is good.";
// What no line may say: the check reads shape and coverage, and never calls a deck good.
const FORBIDDEN = /\bvalid\b|\bcomplete\b|deck is good|looks good|ready to present/i;

/** A drafted answer-first plan for a live talk, with nothing to find in it. `edit` runs before anything is sealed. */
function draftPlan(edit = () => {}) {
  const raw = {
    schema: 1, name: NAME, title: "Why the team tier needs a new price", kind: "talk", scale: "full", structure: "answer-first", status: "draft",
    contract: {
      audience: "The leadership team, who set prices once a quarter.",
      intent: "Get a decision on the team tier's price before the quarter closes.",
      change: "They approve the new price.",
      afterlife: "Filed with the pricing decisions.",
      message: "Raising the team tier to 24 dollars a seat pays for its support without losing the teams that stay.",
      context: "presented-live",
      limits: { minutes: 15 },
      state: "proposed",
    },
    storylines: [{
      id: "raise-it", structure: "answer-first", premise: "Say the new price first, then what it pays for and who stays.",
      spine: ["The price goes to 24 dollars a seat.", "A seat costs more to support than it brings in.", "The teams that matter stay."],
      differs: "It opens on the number, not on the cost.", state: "proposed",
    }],
    beats: [
      { id: "the-answer", function: "answer", summary: "Raise the team tier to 24 dollars a seat this quarter.", telling: "Open on the number.", state: "proposed" },
      { id: "support-cost", function: "support", summary: "Supporting a team seat costs more than the seat brings in.", telling: "One line of arithmetic.", claims: ["cost-per-seat"], state: "proposed" },
      { id: "last-increase", function: "evidence", summary: "The last increase lost two percent of teams and none of the large ones.", telling: "A two-row table.", claims: ["churn-2025"], state: "proposed" },
      { id: "who-stays", function: "support", summary: "The teams that stay are the ones on shared billing.", telling: "Name two customers.", claims: ["shared-billing"], state: "proposed" },
      { id: "the-risk", function: "risk", summary: "A competitor could undercut the new price within the year.", telling: "Say it plainly.", state: "proposed" },
      { id: "the-ask", function: "ask", summary: "Approve the new price at Thursday's review.", telling: "Close on the decision.", state: "proposed" },
    ],
    claims: [
      { id: "cost-per-seat", text: "A team seat costs 31 dollars a month to support and brings in 18.", source: "finance/support-costs.md:14" },
      { id: "churn-2025", text: "The 2025 increase lost two percent of team accounts.", source: "https://example.com/pricing/2025-review" },
      { id: "shared-billing", text: "Nine in ten teams that renewed use shared billing.", source: "stated: head of support, 2026-11-12" },
    ],
    retired: [],
  };
  edit(raw);
  // A full plan is accepted on one picked storyline: the module's own accept makes the pick, as the person's would.
  const { plan, refused } = accept(raw, ["storyline:raise-it"], { on: ON });
  assert.deepEqual(refused, [], "the factory's storyline is picked");
  return plan;
}
/** The same plan as accept leaves it, after the person's yes. */
function acceptedPlan(edit) {
  const { plan, refused } = accept(draftPlan(edit), ["contract", "plan"], { on: ON });
  assert.deepEqual(refused, [], "the factory's plan accepts");
  return plan;
}

const said = "Here is what I want you to take from this slide, in a sentence or two.";
/** The worked example: B1's shape over the plan, a live 15-minute talk. */
function goodDeck(plan = acceptedPlan()) {
  return {
    schema: 1, plan: NAME, medium: "deck", name: NAME, path: "full", status: "planned", targets: ["web", "pptx"], delivery: "live", aspect: "16:9", minutes: 15,
    look: { roles: { accent: { token: "--color-accent" }, ink: "#111111" }, shape: "soft", titleSlide: "left", motion: "arrive", dark: false },
    omits: [],
    bound: boundOf(plan),
    slides: [
      { id: "title", beats: [], frame: "title", title: "Why the team tier needs a new price", treatment: "title", tier: "standard", seconds: 20, notes: { seen: "The title and who is speaking", said: "" }, state: "planned" },
      { id: "the-answer", beats: ["the-answer"], title: "Raise the team tier to 24 dollars a seat this quarter", treatment: "statement", tier: "standard", seconds: 90,
        notes: { seen: "The new price, large", said }, blocks: [{ kind: "text", text: "24 dollars a seat from January." }], state: "drafted" },
      { id: "support-cost", beats: ["support-cost"], title: "A team seat costs more to support than it brings in", treatment: "number", tier: "enhanced", seconds: 90,
        notes: { seen: "31 dollars against 18", said }, blocks: [{ kind: "number", value: 31, unit: "dollars", label: "to support a seat each month", claim: "cost-per-seat" }], state: "drafted" },
      { id: "last-increase", beats: ["last-increase"], title: "The last increase cost us small teams and no large ones", treatment: "table", tier: "standard", seconds: 90,
        notes: { seen: "Two rows, small against large", said }, blocks: [{ kind: "table", columns: ["Accounts", "Lost"], rows: [["Small teams", "2%"], ["Large teams", 0]], claim: "churn-2025" }], state: "drafted" },
      { id: "who-stays", beats: ["who-stays"], title: "The teams that stay are the ones on shared billing", treatment: "points", tier: "standard", seconds: 90, claims: ["shared-billing"],
        notes: { seen: "Three short points", said }, blocks: [{ kind: "points", items: ["Shared billing renews", "Card billing churns", "Two named customers"] }], steps: 3, state: "drafted" },
      { id: "the-risk", beats: ["the-risk"], title: "A competitor could undercut us within the year", treatment: "compare", tier: "enhanced", seconds: 90,
        notes: { seen: "Their price against ours", said }, blocks: [{ kind: "compare", left: { title: "Them", items: ["Cheaper seats"] }, right: { title: "Us", items: ["Better support"] }, step: 1 }], steps: 1, state: "drafted" },
      { id: "close", beats: ["the-ask"], title: "Approve the new price at Thursday's review", treatment: "close", tier: "standard", seconds: 60,
        notes: { seen: "The decision and its owner", said }, blocks: [{ kind: "points", items: ["Decision: the new price", "Owner: the pricing lead"] }], state: "drafted" },
    ],
  };
}

const codes = (findings) => findings.map((f) => f.code);
const has = (result, code) => assert.ok(codes(result.errors).includes(code), `expected ${code} in\n  ${result.errors.map((f) => `${f.code}: ${f.message}`).join("\n  ") || "(nothing)"}`);
const notes = (result, code) => assert.ok(codes(result.notes).includes(code), `expected note ${code} in\n  ${result.notes.map((f) => `${f.code}: ${f.message}`).join("\n  ") || "(nothing)"}`);
/** The worked example with one edit, checked. */
const broken = (edit, options = {}) => { const plan = acceptedPlan(); const deck = goodDeck(plan); edit(deck, plan); return checkDeck(deck, plan, options); };
const slide = (deck, id) => deck.slides.find((s) => s.id === id);

test("the worked example passes with nothing to say, and says the fixed sentence", () => {
  const plan = acceptedPlan();
  const result = checkDeck(goodDeck(plan), plan);
  assert.deepEqual([result.errors, result.notes], [[], []]);
  assert.equal(result.ok, true);
  assert.equal(result.pass, PASS);
  assert.equal(passSentence(7), PASS);
  assert.doesNotMatch(PASS.replace("not whether the deck is good", ""), FORBIDDEN);
});

test("something that is not a deck is one finding, not a crash", () => {
  for (const value of [null, [], "x", 3]) assert.deepEqual(codes(checkDeck(value, acceptedPlan()).errors), [ERRORS.SHAPE]);
  assert.ok(checkDeck({}, acceptedPlan()).errors.length > 5, "an empty object names what is missing");
});

/** One minimal failing case per hard finding, named for its rule. */
const CASES = {
  [ERRORS.SHAPE]: (d) => { d.colour = "blue"; },
  [ERRORS.UNITS]: (d) => { d.plan = "another-plan"; },
  [ERRORS.PLAN]: (d, p) => { p.beats[0].summary = "Changed after the yes."; },
  [ERRORS.UNSERVED]: (d) => { d.slides = d.slides.filter((s) => s.id !== "the-risk"); },
  [ERRORS.IDLE]: (d) => { slide(d, "the-risk").beats = []; },
  [ERRORS.UNKNOWN]: (d) => { slide(d, "the-risk").beats.push("ghost"); },
  [ERRORS.RETIRED]: () => null, // needs a plan that retired a beat: its own test below
  [ERRORS.OMIT]: (d) => { d.omits = [{ beat: "the-risk", why: "" }]; },
  [ERRORS.FRAME]: (d) => { slide(d, "the-answer").frame = "title"; },
  [ERRORS.TITLE_WORDS]: (d) => { slide(d, "the-answer").title = "Prices go up"; },
  [ERRORS.TITLE_LENGTH]: (d) => { slide(d, "the-answer").title = `Raise the price ${"and say why ".repeat(8)}`; },
  [ERRORS.TITLE_LABEL]: (d) => { slide(d, "the-risk").title = "Next steps"; },
  [ERRORS.TITLE_TWICE]: (d) => { slide(d, "the-risk").title = slide(d, "who-stays").title; },
  [ERRORS.FIRST]: (d) => { d.slides.push(d.slides.shift()); d.slides.at(-1).appendix = true; },
  [ERRORS.LAST]: (d) => { slide(d, "close").treatment = "points"; },
  [ERRORS.CLOSE_BEAT]: (d) => { slide(d, "close").beats = []; },
  [ERRORS.SHOWCASE]: (d) => { for (const s of d.slides.slice(1, 5)) s.tier = "showcase"; },
  [ERRORS.MINUTES]: (d) => { delete d.minutes; },
  [ERRORS.TIME]: (d) => { d.minutes = 5; },
  [ERRORS.LIGHT]: (d) => { d.path = "light"; },
  [ERRORS.POINTS]: (d) => { slide(d, "who-stays").blocks[0].items.push("Four", "Five"); },
  [ERRORS.POINT]: (d) => { slide(d, "who-stays").blocks[0].items[0] = "one two three four five six seven eight nine ten eleven twelve thirteen"; },
  [ERRORS.WORDS]: (d) => { slide(d, "the-answer").blocks.push({ kind: "text", text: "word ".repeat(40) }); },
  [ERRORS.SAID]: (d) => { slide(d, "the-risk").notes.said = ""; },
  [ERRORS.CLAIM]: (d) => { delete slide(d, "support-cost").blocks[0].claim; },
  [ERRORS.CLAIM_UNKNOWN]: (d) => { slide(d, "support-cost").blocks[0].claim = "nope"; },
  [ERRORS.MEDIA_OUTSIDE]: (d) => { slide(d, "the-answer").blocks.push({ kind: "image", src: "https://example.com/a.png" }); },
  [ERRORS.MEDIA_MISSING]: (d) => { slide(d, "the-answer").blocks.push({ kind: "image", src: "media/price.png", alt: "The new price" }); },
  [ERRORS.COLOUR]: () => null, // needs a pin: its own test below
  [ERRORS.SECONDS]: (d) => { slide(d, "the-risk").seconds = 0; },
  [ERRORS.CHART_NEGATIVE]: (d) => { slide(d, "last-increase").blocks.push({ kind: "chart", categories: ["Small", "Large"], series: [{ name: "Change", values: [2, -1] }], claim: "churn-2025" }); },
};

test("every hard finding has a minimal failing case, named for its rule", () => {
  assert.deepEqual(Object.keys(CASES).sort(), Object.values(ERRORS).sort(), "one case per code");
  for (const [code, edit] of Object.entries(CASES)) {
    if (code === ERRORS.RETIRED || code === ERRORS.COLOUR) continue;
    const result = broken(edit, { exists: () => false });
    has(result, code);
    assert.equal(result.ok, false);
    assert.equal(result.pass, null, `${code}: a failure prints no pass sentence`);
  }
});

test("coverage runs both ways: a beat nobody serves, a citation of no beat, and a retired beat", () => {
  const unserved = broken(CASES[ERRORS.UNSERVED]);
  assert.match(unserved.errors.find((f) => f.code === ERRORS.UNSERVED).message, /beat 'the-risk' is served by no slide/);
  const unknown = broken(CASES[ERRORS.UNKNOWN]);
  assert.match(unknown.errors.find((f) => f.code === ERRORS.UNKNOWN).message, /slide 'the-risk': cites 'ghost', which is not a beat of the plan/);
  const plan = acceptedPlan((p) => { p.retired = ["old-hook"]; });
  const deck = goodDeck(plan);
  slide(deck, "the-risk").beats.push("old-hook");
  has(checkDeck(deck, plan), ERRORS.RETIRED);
});

test("omits leave a beat out only with a why", () => {
  const edit = (why) => (d) => { d.slides = d.slides.filter((s) => s.id !== "the-risk"); d.omits = [{ beat: "the-risk", why }]; };
  const without = broken(edit("  "));
  has(without, ERRORS.OMIT);
  assert.match(without.errors.find((f) => f.code === ERRORS.OMIT).message, /omits 'the-risk', which says no why/);
  assert.equal(broken(edit("The board heard it last week.")).ok, true);
  has(broken((d) => { d.omits = [{ beat: "the-answer", why: "Served anyway." }]; }), ERRORS.OMIT);
});

test("a title or section slide with its frame is exempt from citing a beat; without one it is idle", () => {
  const section = { id: "evidence", beats: [], frame: "section", title: "What the last increase showed", treatment: "section", tier: "standard", seconds: 5 };
  assert.deepEqual(broken((d) => { d.slides.splice(2, 0, { ...section }); }).errors, []);
  const bare = broken((d) => { const { frame: _frame, ...rest } = section; d.slides.splice(2, 0, rest); });
  has(bare, ERRORS.IDLE);
  assert.match(bare.errors.find((f) => f.code === ERRORS.IDLE).message, /slide 'evidence': cites no beat and carries no frame/);
  has(broken((d) => { delete slide(d, "title").frame; }), ERRORS.IDLE);
  has(broken((d) => { d.slides.splice(2, 0, { ...section, frame: "title" }); }), ERRORS.FRAME);
});

test("at most three showcase slides", () => {
  assert.equal(LIMITS.showcase, 3);
  assert.deepEqual(broken((d) => { for (const s of d.slides.slice(1, 4)) s.tier = "showcase"; }).errors, []);
  assert.match(broken(CASES[ERRORS.SHOWCASE]).errors[0].message, /4 showcase slides .*: at most 3/);
});

test("a live deck fits 90 percent of its slot; a pre-read has no clock", () => {
  assert.equal(LIMITS.slot, 0.9);
  // 20 + 5 x 90 + 60 = 530 seconds of slides.
  assert.equal(broken((d) => { d.minutes = 10; }).ok, true, "600 seconds leaves 540");
  const tight = broken((d) => { d.minutes = 9; });
  has(tight, ERRORS.TIME);
  assert.match(tight.errors.find((f) => f.code === ERRORS.TIME).message, /the slides take 530 seconds and a 9-minute slot leaves 486 \(90 percent\)/);
  assert.equal(broken((d) => { d.minutes = 9; slide(d, "the-risk").appendix = true; d.slides.push(d.slides.splice(5, 1)[0]); }).ok, true, "the appendix is off the clock");
  assert.equal(broken((d) => { d.delivery = "pre-read"; d.minutes = 1; }).ok, true);
  assert.equal(broken((d) => { d.delivery = "pre-read"; delete d.minutes; }).ok, true, "a pre-read needs no slot");
});

test("a light deck holds five slides at most", () => {
  const result = broken((d) => { d.path = "light"; });
  assert.match(result.errors.find((f) => f.code === ERRORS.LIGHT).message, /a light deck of 7 slides: it holds at most 5/);
  assert.equal(broken((d) => { d.path = "light"; for (const id of ["last-increase", "the-risk"]) { d.slides = d.slides.filter((s) => s.id !== id); d.omits.push({ beat: id, why: "Short version." }); } }).ok, true);
});

test("words on a slide: four points of twelve live, six of twenty-eight in a pre-read", () => {
  assert.deepEqual(LIMITS.words, { live: { points: 4, point: 12, total: 40 }, "pre-read": { points: 6, point: 28, total: 150 } });
  const five = (d) => { slide(d, "who-stays").blocks[0].items.push("Fourth point here", "Fifth point here"); };
  has(broken(five), ERRORS.POINTS);
  assert.equal(broken((d) => { five(d); d.delivery = "pre-read"; }).ok, true);
  const long = (d) => { slide(d, "who-stays").blocks[0].items[0] = "word ".repeat(13).trim(); };
  has(broken(long), ERRORS.POINT);
  assert.equal(broken((d) => { long(d); d.delivery = "pre-read"; }).ok, true);
  has(broken((d) => { long(d); d.delivery = "pre-read"; slide(d, "who-stays").blocks[0].items[0] = "word ".repeat(29).trim(); }), ERRORS.POINT);
  const crowded = (n) => (d) => { slide(d, "the-answer").blocks = [{ kind: "text", text: "word ".repeat(n).trim() }]; };
  // The title is 11 words: 29 more is 40, and 30 more is one over.
  assert.equal(broken(crowded(29)).ok, true);
  has(broken(crowded(30)), ERRORS.WORDS);
  assert.equal(broken((d) => { crowded(139)(d); d.delivery = "pre-read"; }).ok, true);
  has(broken((d) => { crowded(140)(d); d.delivery = "pre-read"; }), ERRORS.WORDS);
  has(broken((d) => { slide(d, "the-risk").blocks[0].left.items = ["a", "b", "c", "d", "e"]; }), ERRORS.POINTS);
});

test("--stage plan reads the words only: blocks and said are not read", () => {
  const edit = (d) => {
    for (const s of d.slides) { delete s.notes.said; s.blocks = [{ kind: "nope" }]; }
    slide(d, "support-cost").blocks = "not a list";
    d.look = { roles: { ink: 3 } };
  };
  const plan = broken(edit, { stage: "plan" });
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.pass, PASS);
  const final = broken(edit);
  has(final, ERRORS.SAID);
  has(final, ERRORS.SHAPE);
  // What the words-only stop needs is still read.
  has(broken((d) => { delete slide(d, "the-risk").tier; }, { stage: "plan" }), ERRORS.SHAPE);
  has(broken((d) => { delete slide(d, "the-risk").seconds; }, { stage: "plan" }), ERRORS.SHAPE);
  has(broken((d) => { slide(d, "the-risk").notes.seen = ""; }, { stage: "plan" }), ERRORS.SHAPE);
  has(broken(CASES[ERRORS.TITLE_LABEL], { stage: "plan" }), ERRORS.TITLE_LABEL);
});

test("a number, table, chart or quote names a claim; media is inside the repo and there", () => {
  assert.equal(broken((d) => { slide(d, "support-cost").claims = ["cost-per-seat"]; delete slide(d, "support-cost").blocks[0].claim; }).ok, true, "the slide's claims cover its blocks");
  const chart = { kind: "chart", type: "bar", categories: ["Small", "Large"], series: [{ name: "Lost", values: [2, 0] }], unit: "%" };
  assert.equal(broken((d) => { slide(d, "last-increase").blocks.push({ ...chart, claim: "churn-2025" }); }).ok, true);
  has(broken((d) => { slide(d, "the-answer").blocks.push({ ...chart }); }), ERRORS.CLAIM);
  has(broken((d) => { slide(d, "the-answer").blocks.push({ kind: "quote", text: "Worth it.", by: "A customer" }); }), ERRORS.CLAIM);
  const image = (src) => (d) => { slide(d, "the-answer").blocks.push({ kind: "image", src }); };
  assert.equal(broken(image("media/price.png"), { exists: (p) => p === "media/price.png" }).ok, true);
  has(broken(image("media/price.png"), { exists: () => false }), ERRORS.MEDIA_MISSING);
  for (const src of ["/etc/hosts", "../outside.png", "media/../../outside.png", "file:///tmp/a.png"]) has(broken(image(src), { exists: () => true }), ERRORS.MEDIA_OUTSIDE);
  has(broken((d) => { slide(d, "the-answer").blocks.push({ kind: "clip", src: "media/a.mp4", poster: "media/missing.png", seconds: 4 }); }, { exists: (p) => p.endsWith(".mp4") }), ERRORS.MEDIA_MISSING);
});

test("a claim marked needs-source on a slide is a note, never a failure", () => {
  const plan = acceptedPlan((p) => { p.claims[0].source = "needs-source"; });
  const result = checkDeck(goodDeck(plan), plan);
  assert.equal(result.ok, true);
  notes(result, NOTES.NEEDS_SOURCE);
});

test("a pinned repo has no raw colour in the look; an unpinned one is not asked", () => {
  const pin = { schema: 1, system: "house", banned: { values: [] }, tokens: [] };
  const pinned = broken(() => {}, { pin });
  has(pinned, ERRORS.COLOUR);
  assert.match(pinned.errors[0].message, /look\.roles\.ink is the raw colour #111111: this repo is pinned to house/);
  assert.equal(broken((d) => { d.look.roles.ink = { token: "--color-fg" }; }, { pin }).ok, true);
  assert.equal(broken((d) => { d.look.roles.display = "Manrope"; d.look.roles.ink = { token: "--color-fg" }; }, { pin }).ok, true, "a font is not a colour");
  assert.equal(broken(() => {}, { pin: null }).ok, true);
  const unread = broken(() => {}, { pinProblem: ".agents/design.json is not JSON" });
  assert.equal(unread.ok, true);
  notes(unread, NOTES.PIN);
});

test("notes are printed and never fail: each one on a deck that passes", () => {
  const cases = {
    [NOTES.BEATS]: (d) => { slide(d, "the-answer").beats.push("support-cost", "who-stays"); },
    [NOTES.FIT]: (d) => { slide(d, "the-answer").treatment = "code"; slide(d, "the-answer").blocks = [{ kind: "code", text: "price = 24" }]; },
    [NOTES.SAID_LONG]: (d) => { slide(d, "the-answer").notes.said = "word ".repeat(300); },
    [NOTES.LEAD]: (d) => { slide(d, "support-cost").blocks = [{ kind: "text", text: "Thirty one against eighteen." }]; slide(d, "support-cost").claims = ["cost-per-seat"]; },
    [NOTES.TIER_MIX]: (d) => { for (const s of d.slides.slice(1, 4)) s.tier = "showcase"; },
    [NOTES.UNBOUND]: (d) => { delete d.bound; },
    [NOTES.BOUND_GONE]: (d) => { d.bound["old-beat"] = "0123456789ab"; },
    [NOTES.BOUND_NEW]: (d) => { delete d.bound["the-risk"]; },
    [NOTES.BOUND_CHANGED]: (d) => { d.bound["the-risk"] = "0123456789ab"; },
    [NOTES.PLAN_LIMIT]: (d, p) => { void p; d.minutes = 30; slide(d, "the-answer").seconds = 900; },
  };
  for (const [code, edit] of Object.entries(cases)) {
    const result = broken(edit);
    notes(result, code);
    assert.deepEqual(result.errors, [], `${code} is a note`);
    assert.equal(result.pass, PASS);
  }
  const draft = draftPlan();
  const open = checkDeck(goodDeck(draft), draft);
  assert.equal(open.ok, true, "a deck over a drafted plan still passes its own check");
  notes(open, NOTES.PLAN_OPEN);
  notes(open, NOTES.PROPOSED);
});

/** The worked example retold as an explainer: the same six beats, two of them a mechanism (a build and its aha). */
function explainerPlan() {
  return acceptedPlan((raw) => {
    raw.structure = "explainer";
    raw.storylines[0].structure = "explainer";
    ["hook", "misconception", "build", "aha", "apply", "recap"].forEach((fn, i) => { raw.beats[i].function = fn; });
  });
}
/** A figure stepped through three beats on the slide that serves the build beat. */
const stepped = (d, steps) => {
  const s = slide(d, "last-increase");
  Object.assign(s, { treatment: "figure", blocks: [{ kind: "figure", name: "seat-cost", beats: ["whole", "cost", "gap"] }] });
  if (steps === undefined) delete s.steps; else s.steps = steps;
};

test("a deck of five content slides or more with a mechanism beat and nothing that moves is a note, never a failure", () => {
  // The functions that count are ones the treatment table gives a figure to.
  assert.ok(MECHANISM.length >= 4);
  for (const fn of MECHANISM) assert.ok(SUGGESTED[fn].includes("figure"), `${fn} is suggested a figure`);
  for (const fn of ["answer", "support", "evidence", "risk", "ask", "call", "recap"]) assert.ok(!MECHANISM.includes(fn), `${fn} states, and is not asked`);
  assert.equal(LIMITS.figureFrom, 5);

  const plan = explainerPlan();
  for (const stage of ["plan", "final"]) {
    const result = checkDeck(goodDeck(plan), plan, { stage });
    notes(result, NOTES.FIGURE_NONE);
    assert.deepEqual(result.errors, [], "a note, so the check still passes");
    assert.equal(result.pass, PASS);
    const found = result.notes.find((f) => f.code === NOTES.FIGURE_NONE);
    assert.match(found.message, /and last-increase, who-stays serve build, aha beats/, "it names the slides whose beats are a mechanism");
    assert.doesNotMatch(found.message, FORBIDDEN);
  }
  const absent = (result, why) => assert.ok(!codes(result.notes).includes(NOTES.FIGURE_NONE), why);
  // Absent: an answer-first deck has no mechanism beat to ask about.
  absent(checkDeck(goodDeck(), acceptedPlan()), "no beat of the plan is a mechanism");
  // Absent: one slide is a figure, or a clip, by its treatment at the plan stage and by a block at the final one.
  for (const treatment of ["figure", "clip"]) {
    const deck = goodDeck(plan);
    slide(deck, "who-stays").treatment = treatment;
    absent(checkDeck(deck, plan, { stage: "plan" }), `a ${treatment} slide is planned`);
  }
  const drawn = goodDeck(plan);
  stepped(drawn);
  absent(checkDeck(drawn, plan), "a figure block is on a slide");
  // Absent: under five content slides the deck is too short to be asked.
  const short = goodDeck(plan);
  short.slides = short.slides.filter((s) => !["the-answer", "the-risk"].includes(s.id));
  short.omits = [{ beat: "the-answer", why: "Said on the title slide." }, { beat: "the-risk", why: "Taken in questions." }];
  absent(checkDeck(short, plan), "four content slides");
});

test("a figure slide's steps that are not one per beat after the first are a note", () => {
  const plan = explainerPlan();
  const at = (steps, options) => { const deck = goodDeck(plan); stepped(deck, steps); return checkDeck(deck, plan, options); };
  for (const steps of [3, 0, 5]) {
    const result = at(steps);
    notes(result, NOTES.FIGURE_STEPS);
    assert.deepEqual(result.errors, [], "a note, so the check still passes");
    assert.equal(result.pass, PASS);
    const found = result.notes.find((f) => f.code === NOTES.FIGURE_STEPS);
    assert.equal(found.slide, "last-increase");
    assert.match(found.message, new RegExp(`steps is ${steps}\\b.*3 beats.*2 steps`));
  }
  const absent = (result, why) => assert.ok(!codes(result.notes).includes(NOTES.FIGURE_STEPS), why);
  absent(at(2), "three beats take two steps: the first beat is the slide as it arrives");
  absent(at(undefined), "with no steps the deck counts them from the beats itself");
  absent(at(3, { stage: "plan" }), "blocks are not read at the plan stage");
  // A figure held at one beat, or left to play, has no reveals to count.
  const held = goodDeck(plan);
  stepped(held, 0);
  slide(held, "last-increase").blocks = [{ kind: "figure", name: "seat-cost", beat: "cost" }];
  absent(checkDeck(held, plan), "one beat held");
});

test("check prints the two figure notes and still exits 0", async (t) => {
  const plan = explainerPlan();
  const none = repoWith(t, { plan, deck: goodDeck(plan) });
  const asked = await deck(none, ["check", NAME]);
  assert.equal(asked.code, 0);
  assert.match(asked.out, /^note: figure-none: no slide is a figure or a clip/m);
  assert.equal(asked.out.trim().split("\n").at(-1), PASS);

  const off = goodDeck(plan);
  stepped(off, 3);
  const dir = repoWith(t, { plan, deck: off });
  const counted = await deck(dir, ["check", NAME]);
  assert.equal(counted.code, 0);
  assert.match(counted.out, /^note: figure-steps: slide 'last-increase': steps is 3/m);
  assert.doesNotMatch(counted.out, /figure-none/);
  assert.equal(counted.out.trim().split("\n").at(-1), PASS);
});

test("every beat function the shared checker knows has suggested treatments", () => {
  const functions = new Set(Object.values(STRUCTURES).flatMap((s) => s.functions));
  for (const fn of functions) assert.ok(SUGGESTED[fn]?.length, `${fn} has a row`);
  assert.deepEqual(Object.keys(SUGGESTED).sort(), [...functions].sort());
});

test("bound stores the shared checker's 12-hex seal of each beat", () => {
  const plan = acceptedPlan();
  assert.equal(boundOf(plan)["the-ask"], sealOf("beat", plan.beats.at(-1), plan));
  assert.match(boundOf(plan)["the-ask"], /^[0-9a-f]{12}$/);
  has(broken((d) => { d.bound["the-ask"] = "not-a-seal"; }), ERRORS.SHAPE);
});

// ---- the command --------------------------------------------------------

/** A repo with the plan (and a deck, unless deck is null) under .agents/narrative/<NAME>/. */
function repoWith(t, { plan = acceptedPlan(), deck } = {}) {
  const dir = tempDir(t, "deck-");
  write(dir, `.agents/narrative/${NAME}/plan.json`, JSON.stringify(plan, null, 2) + "\n");
  const d = deck === undefined ? goodDeck(plan) : deck;
  if (d) write(dir, `.agents/narrative/${NAME}/deck.json`, JSON.stringify(d, null, 2) + "\n");
  return dir;
}
/** Run pt deck in-process; returns { code, out, err }. */
async function deck(dir, argv, deps = {}) {
  let out = "", err = "";
  const code = await run([...argv, "--repo", dir], { cwd: dir, out: (s) => { out += s; }, err: (s) => { err += s; }, ...deps });
  return { code, out, err };
}
const deckFile = (dir) => path.join(dir, ".agents", "narrative", NAME, "deck.json");

test("pt deck is in the command table and routes to this file", () => {
  assert.deepEqual(COMMANDS.deck.slice(0, 2), ["deck", "run"]);
  const help = runNode(PT, ["deck", "--help"]);
  assert.equal(help.status, 0);
  for (const sub of Object.keys(SUBCOMMANDS)) assert.match(help.stdout, new RegExp(`^  ${sub} `, "m"));
});

test("check passes the worked example with the fixed sentence as its last line, and exits 0", async (t) => {
  const dir = repoWith(t);
  const { code, out } = await deck(dir, ["check", NAME]);
  assert.equal(code, 0);
  assert.equal(out.trim().split("\n").at(-1), PASS);
  assert.doesNotMatch(out.replace("not whether the deck is good", ""), FORBIDDEN);
  const cli = runNode(PT, ["deck", "check", NAME, "--repo", dir]);
  assert.equal(cli.status, 0);
  assert.equal(cli.stdout.trim(), PASS);
  const asJson = JSON.parse((await deck(dir, ["check", NAME, "--json"])).out);
  assert.equal(asJson.ok, true);
  assert.equal(asJson.pass, PASS);
});

test("check prints coded errors and exits 1; notes print and leave the exit code alone", async (t) => {
  const plan = acceptedPlan();
  const failing = goodDeck(plan);
  slide(failing, "the-risk").title = "Next steps";
  const dir = repoWith(t, { plan, deck: failing });
  const bad = await deck(dir, ["check", NAME]);
  assert.equal(bad.code, 1);
  assert.match(bad.out, /^error: title-label: slide 'the-risk': title "Next steps" is a label/m);
  assert.match(bad.out, /\.agents\/narrative\/q3-pricing\/deck\.json: 1 error\n$/);

  const noted = goodDeck(plan);
  slide(noted, "the-answer").beats.push("support-cost", "who-stays");
  const quiet = repoWith(t, { plan, deck: noted });
  const ok = await deck(quiet, ["check", NAME]);
  assert.equal(ok.code, 0);
  assert.match(ok.out, /^note: beats-many: slide 'the-answer': serves 3 beats/m);
  assert.equal(ok.out.trim().split("\n").at(-1), PASS);
});

test("check --stage plan skips blocks and said on the command too", async (t) => {
  const plan = acceptedPlan();
  const words = goodDeck(plan);
  for (const s of words.slides) { delete s.blocks; s.notes.said = ""; }
  const dir = repoWith(t, { plan, deck: words });
  assert.equal((await deck(dir, ["check", NAME, "--stage", "plan"])).code, 0);
  assert.equal((await deck(dir, ["check", NAME])).code, 1);
  await assert.rejects(deck(dir, ["check", NAME, "--stage", "draft"]), (e) => e.code === 2 && /--stage 'draft'/.test(e.message));
});

test("--rebind rewrites bound from the plan as it is; a beat changed since shows as a note", async (t) => {
  const draft = draftPlan();
  const dir = repoWith(t, { plan: draft, deck: goodDeck(draft) });
  const changed = draftPlan((p) => { p.beats[4].summary = "A competitor could match the new price within six months."; });
  write(dir, `.agents/narrative/${NAME}/plan.json`, JSON.stringify(changed, null, 2) + "\n");
  const before = await deck(dir, ["check", NAME]);
  assert.equal(before.code, 0);
  assert.match(before.out, /^note: bound-changed: beat 'the-risk' changed since the deck was bound to it/m);
  const after = await deck(dir, ["check", NAME, "--rebind"]);
  assert.equal(after.code, 0);
  assert.match(after.out, /^rebound \.agents\/narrative\/q3-pricing\/deck\.json to 6 beats/m);
  assert.doesNotMatch(after.out, /bound-changed/);
  const written = JSON.parse(fs.readFileSync(deckFile(dir), "utf8"));
  assert.deepEqual(written.bound, boundOf(changed));
  assert.deepEqual(Object.keys(written).slice(-2), ["bound", "slides"], "bound keeps its place");
});

test("new writes a title and a stub per beat, the last beat's as the close; refuses a deck that is there and a plan not accepted", async (t) => {
  const plan = acceptedPlan();
  const dir = repoWith(t, { plan, deck: null });
  const made = await deck(dir, ["new", NAME, "--targets", "web,pptx", "--minutes", "20"]);
  assert.equal(made.code, 0, made.err);
  assert.match(made.out, /7 slides \(a title and one per beat, the last beat's as the close\)/);
  const written = JSON.parse(fs.readFileSync(deckFile(dir), "utf8"));
  assert.equal(written.slides.length, plan.beats.length + 1);
  assert.equal(written.slides[0].treatment, "title");
  assert.equal(written.slides[0].frame, "title");
  assert.equal(written.slides.at(-1).treatment, "close");
  assert.deepEqual(written.slides.at(-1).beats, ["the-ask"]);
  assert.equal(written.slides.filter((s) => s.treatment === "close").length, 1, "one close");
  assert.deepEqual(written.slides.slice(1).map((s) => s.beats), plan.beats.map((b) => [b.id]), "no beat is cited by two stubs");
  assert.deepEqual(written.bound, boundOf(plan));
  assert.deepEqual([written.medium, written.plan, written.name, written.path, written.delivery, written.aspect, written.minutes], ["deck", NAME, NAME, "full", "live", "16:9", 20]);
  assert.deepEqual(written.targets, ["web", "pptx"]);
  const sum = written.slides.reduce((s, x) => s + x.seconds, 0);
  assert.ok(sum <= 20 * 60 * LIMITS.slot, `the stubs fit the slot: ${sum}`);
  assert.ok(written.slides.every((s) => s.seconds > 0), "no stub starts at zero seconds");
  // Nothing says what is seen yet, so the words-only check says what to write.
  const words = await deck(dir, ["check", NAME, "--stage", "plan"]);
  assert.equal(words.code, 1);
  assert.match(words.out, /slide 'the-ask': notes\.seen is ""/);

  const again = await deck(dir, ["new", NAME]);
  assert.equal(again.code, 1);
  assert.match(again.err, /is there already: nothing written/);
  assert.deepEqual(JSON.parse(fs.readFileSync(deckFile(dir), "utf8")), written, "nothing was written over");

  const open = repoWith(t, { plan: draftPlan(), deck: null });
  const refused = await deck(open, ["new", NAME]);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /nothing written: the plan is not accepted/);
  assert.equal(fs.existsSync(deckFile(open)), false);
  const light = await deck(open, ["new", NAME, "--light", "--delivery", "pre-read"]);
  assert.equal(light.code, 0, light.err);
  assert.equal(JSON.parse(fs.readFileSync(deckFile(open), "utf8")).path, "light");

  const broke = repoWith(t, { plan: draftPlan((p) => { delete p.title; }), deck: null });
  const shape = await deck(broke, ["new", NAME, "--light"]);
  assert.equal(shape.code, 1);
  assert.match(shape.err, /error: plan-shape: the plan: title is missing/);
});

/** A light plan of `n` beats, written from the shared module's own skeleton and accepted by its own accept. */
function lightPlan(n = 4) {
  const plan = skeleton({ light: true });
  Object.assign(plan, { name: NAME, title: "Cold start, from 4.1 seconds to 1.6" });
  Object.assign(plan.contract, {
    audience: "The mobile team at Thursday's demo, who all felt the slow launch.",
    change: "They agree to keep the lazy-loading rule.",
    message: "Loading three modules on first use cut cold start from 4.1 seconds to 1.6.",
    context: "presented-live",
  });
  const beat = (id, fn, summary) => ({ id, function: fn, summary, state: "proposed" });
  plan.beats = [
    beat("faster", "answer", "Cold start fell from 4.1 seconds to 1.6 once three modules loaded on first use."),
    ...Array.from({ length: n - 2 }, (_, i) => beat(`reason-${i + 1}`, "support", `Module ${i + 1} of the ones loaded at launch is needed by few sessions.`)),
    beat("keep-the-rule", "ask", "Keep the rule: a module that is not on the first screen loads on first use."),
  ];
  const done = accept(plan, ["contract", "plan"], { on: ON });
  assert.deepEqual(done.refused, [], "the light plan accepts");
  return done.plan;
}

test("new --light on a 4-beat plan writes 5 slides that pass the words-only check once the titles and what is seen are filled", async (t) => {
  const plan = lightPlan(4);
  const dir = repoWith(t, { plan, deck: null });
  const made = await deck(dir, ["new", NAME, "--light", "--targets", "web", "--delivery", "live", "--minutes", "5"]);
  assert.equal(made.code, 0, made.err);
  assert.doesNotMatch(made.out, /light cap|at most 5/);
  const written = JSON.parse(fs.readFileSync(deckFile(dir), "utf8"));
  assert.equal(written.slides.length, 5);
  assert.equal(written.path, "light");
  for (const s of written.slides.slice(1)) { s.title = `${s.title.split(" ").slice(0, 8).join(" ")}`; s.notes.seen = "One line, large."; }
  fs.writeFileSync(deckFile(dir), JSON.stringify(written, null, 2) + "\n");
  const words = await deck(dir, ["check", NAME, "--stage", "plan"]);
  assert.equal(words.code, 0, words.out);
  assert.equal(words.out.trim().split("\n").at(-1), passSentence(5));
});

test("new --light says when the plan's beats take a light deck past its five slides", async (t) => {
  for (const n of [5, 6]) {
    const dir = repoWith(t, { plan: lightPlan(n), deck: null });
    const made = await deck(dir, ["new", NAME, "--light", "--minutes", "5"]);
    assert.equal(made.code, 0, made.err);
    assert.match(made.out, new RegExp(`^note: a light deck holds at most 5 slides and this one starts with ${n + 1}`, "m"));
    assert.match(made.out, /put two beats on one slide, leave a beat out in omits with a why, or take the full path/);
    const asJson = repoWith(t, { plan: lightPlan(n), deck: null });
    assert.equal(JSON.parse((await deck(asJson, ["new", NAME, "--light", "--minutes", "5", "--json"])).out).notes.length, 1);
  }
});

test("new on a live deck with no slot anywhere asks for the minutes, writes nothing, and is not a usage error", async (t) => {
  const dir = repoWith(t, { plan: lightPlan(4), deck: null });
  const asked = await deck(dir, ["new", NAME, "--light"]);
  assert.equal(asked.code, 1);
  assert.match(asked.err, /^nothing written: a live deck is planned against its slot/);
  assert.match(asked.err, /Ask the person how many minutes they have, then add --minutes <N>/);
  assert.match(asked.err, /--delivery pre-read/);
  assert.equal(fs.existsSync(deckFile(dir)), false);
  assert.equal((await deck(dir, ["new", NAME, "--light", "--delivery", "pre-read"])).code, 0, "a pre-read has no slot to ask for");
});

test("show prints the words-only table; show --titles writes numbered titles and nothing else", async (t) => {
  const plan = acceptedPlan();
  const d = goodDeck(plan);
  d.slides.push({ ...slide(d, "the-risk"), id: "backup", title: "The numbers behind the risk, in full", appendix: true });
  const dir = repoWith(t, { plan, deck: d });
  const table = await deck(dir, ["show", NAME]);
  assert.equal(table.code, 0);
  assert.match(table.out, /^\| # \| Title \| Treatment \| Tier \| Seconds \| Seen \| Said \|$/m);
  assert.match(table.out, /^\| 3 \| A team seat costs more to support than it brings in \| number \| enhanced \| 90 \| 31 dollars against 18 \| /m);

  const titles = await deck(dir, ["show", NAME, "--titles"]);
  assert.equal(titles.code, 0);
  const file = path.join(dir, ".agents", "picture-this", "drafts", "decks", NAME, "titles.txt");
  assert.equal(fs.readFileSync(file, "utf8"), `${d.slides.filter((s) => !s.appendix).map((s, i) => `${i + 1}. ${s.title}`).join("\n")}\n`);
  assert.match(titles.out, /titles\.txt/);
  const out = path.join(dir, "ghost.txt");
  assert.equal((await deck(dir, ["show", NAME, "--titles", "--out", out])).code, 0);
  assert.equal(fs.readFileSync(out, "utf8"), fs.readFileSync(file, "utf8"));
});

test("an unknown subcommand exits 2; one whose part of the plugin is missing exits 2 and says which", async (t) => {
  const unknown = runNode(PT, ["deck", "paint", NAME]);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /^unknown deck subcommand 'paint'/);
  const dir = repoWith(t);
  const empty = tempDir(t, "commands-");
  for (const [sub, part] of [["shots", "web deck's screenshot part"], ["sheet", "web deck's screenshot part"], ["pdf", "web deck's screenshot part"], ["pptx", "PowerPoint builder"], ["render", "PowerPoint builder"]]) {
    await assert.rejects(deck(dir, [sub, NAME], { commandsDir: empty }), (e) => e.code === 2 && e.message.includes(`pt deck ${sub}: the ${part} of the plugin is not present`), sub);
  }
  // A module that is there is called with (argv, ctx).
  write(empty, "deck-shots.mjs", "export async function shots(argv, ctx) { ctx.out(JSON.stringify(argv) + ' ' + typeof ctx.cwd + '\\n'); return 0; }\n");
  const called = await deck(dir, ["shots", NAME], { commandsDir: empty });
  assert.equal(called.code, 0);
  assert.equal(called.out, `${JSON.stringify([NAME, "--repo", dir])} string\n`);
  await assert.rejects(deck(dir, ["sheet", NAME], { commandsDir: empty }), (e) => e.code === 2 && /does not export sheet/.test(e.message));
});

test("a deck or plan that cannot be read exits 2, and one that is not JSON exits 1", async (t) => {
  const none = repoWith(t, { deck: null });
  await assert.rejects(deck(none, ["check", NAME]), (e) => e.code === 2 && /no deck at/.test(e.message));
  fs.writeFileSync(deckFile(none), "{ not json");
  await assert.rejects(deck(none, ["check", NAME]), (e) => e.code === 1 && /is not JSON/.test(e.message));
  const empty = tempDir(t, "deck-");
  await assert.rejects(deck(empty, ["check", NAME]), (e) => e.code === 2 && /no plan at/.test(e.message));
  await assert.rejects(deck(empty, ["check", "Not_A_Name"]), (e) => e.code === 2 && /is not a deck's name/.test(e.message));
});

test("the deck's source never calls process.exit", () => {
  for (const rel of ["scripts/lib/deck.mjs", "scripts/commands/deck.mjs", "scripts/pt.mjs"]) {
    assert.doesNotMatch(fs.readFileSync(path.join(DOCS, rel), "utf8"), /process\.exit\s*\(/, rel);
  }
});

// ---- two ways past the check, and what a title, a code block and a chart are held to ----

test("zero seconds on the clock: a live slide is up for some time, a pre-read may hold zeros, and the appendix is off the clock", () => {
  const zeroed = broken((d) => { for (const s of d.slides) s.seconds = 0; });
  has(zeroed, ERRORS.SECONDS);
  assert.equal(zeroed.errors.filter((f) => f.code === ERRORS.SECONDS).length, 7, "every slide of a live deck");
  assert.equal(zeroed.pass, null, "'budgets kept' is not said of a deck with no time on it");
  assert.match(zeroed.errors.find((f) => f.code === ERRORS.SECONDS).message, /slide 'title': seconds is 0: a live slide is on screen for some time/);
  assert.equal(broken((d) => { d.delivery = "pre-read"; for (const s of d.slides) s.seconds = 0; }).ok, true);
  assert.equal(broken((d) => { d.slides.push({ ...slide(d, "the-risk"), id: "backup", title: "The numbers behind the risk, in full", appendix: true, seconds: 0 }); }).ok, true);
  has(broken((d) => { slide(d, "the-risk").seconds = -30; }), ERRORS.SECONDS);
  has(broken((d) => { d.delivery = "pre-read"; slide(d, "the-risk").seconds = -30; }), ERRORS.SHAPE);
  has(broken(CASES[ERRORS.SECONDS], { stage: "plan" }), ERRORS.SECONDS);
});

test("a section slide carries no blocks: with blocks it is held to the content rules", () => {
  const section = { id: "evidence", beats: [], frame: "section", title: "Results", treatment: "section", tier: "standard", seconds: 5 };
  assert.deepEqual(broken((d) => { d.slides.splice(2, 0, { ...section }); }).errors, [], "a bare divider may be a label");
  const loaded = broken((d) => { d.slides.splice(2, 0, { ...section, blocks: [{ kind: "points", items: ["Churn fell", "Revenue rose"] }] }); });
  notes(loaded, NOTES.SECTION_BLOCKS);
  has(loaded, ERRORS.TITLE_LABEL);
  has(loaded, ERRORS.SAID);
  assert.ok(loaded.errors.some((f) => f.code === ERRORS.SHAPE && /slide 'evidence': notes\.seen is missing/.test(f.message)));
  const crowded = broken((d) => { d.slides.splice(2, 0, { ...section, title: "What the last increase showed us all", notes: { seen: "A wall of words", said }, blocks: [{ kind: "text", text: "word ".repeat(40) }] }); });
  has(crowded, ERRORS.WORDS);
  assert.equal(broken((d) => { d.slides.splice(2, 0, { ...section, title: "What the last increase showed us all", notes: { seen: "Two points", said }, blocks: [{ kind: "points", items: ["Churn fell"] }] }); }).ok, true, "a section that meets the content rules passes, with the note");
  assert.deepEqual(broken((d) => { d.slides.splice(2, 0, { ...section, blocks: [{ kind: "points", items: ["Churn fell"] }] }); }, { stage: "plan" }).errors, [], "the words-only stop does not read blocks");
});

test("code is not counted as words, and a code block past its line cap is a note", () => {
  assert.equal(LIMITS.codeLines, 12);
  const code = (lines) => (d) => { slide(d, "the-answer").blocks = [{ kind: "code", text: Array.from({ length: lines }, (_, i) => `this line ${i} is prose hiding in a code block`).join("\n") }]; };
  const short = broken(code(12));
  assert.deepEqual([short.errors, short.notes.filter((f) => f.code === NOTES.CODE_LONG)], [[], []]);
  const long = broken(code(13));
  assert.deepEqual(long.errors, [], "code is left out of the word count");
  assert.match(long.notes.find((f) => f.code === NOTES.CODE_LONG).message, /slide 'the-answer': block 1 \(code\) has 13 lines: more than 12/);
});

test("titles that differ only by case or inner whitespace are the same title", () => {
  const twice = broken((d) => { slide(d, "the-risk").title = "The  teams that STAY are the ones on shared   billing."; });
  has(twice, ERRORS.TITLE_TWICE);
  assert.equal(broken((d) => { slide(d, "the-risk").title = "The teams that stay are the ones on card billing"; }).ok, true);
});

test("a title in a script written without spaces is counted in characters, against a named threshold", () => {
  assert.equal(LIMITS.titleUnspaced, 8);
  assert.equal(broken((d) => { slide(d, "the-answer").title = "\u7f13\u5b58\u628a\u52a0\u8f7d\u65f6\u95f4\u51cf\u534a\u4e86"; }).ok, true, "ten Han characters state a point");
  assert.equal(broken((d) => { slide(d, "the-answer").title = "\u30ad\u30e3\u30c3\u30b7\u30e5\u3067\u8aad\u307f\u8fbc\u307f\u304c\u534a\u5206\u306b\u306a\u3063\u305f"; }).ok, true, "and Japanese");
  const short = broken((d) => { slide(d, "the-answer").title = "\u7ed3\u679c\u5f88\u597d"; });
  has(short, ERRORS.TITLE_WORDS);
  assert.match(short.errors.find((f) => f.code === ERRORS.TITLE_WORDS).message, /has 4 characters in a script written without spaces: a content title states its point in at least 8/);
  has(broken((d) => { slide(d, "the-answer").title = "Prices go up"; }), ERRORS.TITLE_WORDS);
});

test("a name that is a property every object inherits is a finding, never a crash", () => {
  for (const word of ["toString", "constructor", "__proto__", "hasOwnProperty", "valueOf"]) {
    for (const edit of [
      (d) => { slide(d, "the-answer").treatment = word; },
      (d) => { slide(d, "the-answer").blocks = [{ kind: word }]; },
      (d) => { d.aspect = word; },
      (d) => { d.delivery = word; },
      (d) => { slide(d, "the-answer").tier = word; },
      // Defined, not assigned: assigning to __proto__ sets no key of the object's own.
      (d) => { Object.defineProperty(d.look.roles, word, { value: "#111111", enumerable: true }); },
      (d, p) => { p.beats[0].function = word; },
    ]) {
      const result = broken(edit, { exists: () => true });
      assert.equal(result.ok, false, word);
      assert.ok(result.errors.every((f) => typeof f.message === "string"), word);
    }
  }
});

test("a negative chart value is refused: neither target draws below the axis", () => {
  const result = broken(CASES[ERRORS.CHART_NEGATIVE]);
  assert.match(result.errors.find((f) => f.code === ERRORS.CHART_NEGATIVE).message, /slide 'last-increase': block 2 \(chart\): series 1 holds -1: a value below 0 is drawn by neither target/);
});

test("media the studio will not serve is a note on a web deck, and only there", () => {
  const mediaDir = `.agents/picture-this/figures/decks/${NAME}/media`;
  const image = (src) => (d) => { slide(d, "the-answer").blocks.push({ kind: "image", src, alt: "The new price" }); };
  const elsewhere = broken(image("docs/img/price.png"), { exists: () => true, mediaDir });
  assert.equal(elsewhere.ok, true, "a note, never a failure");
  assert.match(elsewhere.notes.find((f) => f.code === NOTES.MEDIA_UNSERVED).message, /slide 'the-answer': block 2 \(image\): src 'docs\/img\/price\.png' is not under \.agents\/picture-this\/figures\/decks\/q3-pricing\/media\/: the studio serves a deck's media from there only/);
  assert.deepEqual(broken(image(`${mediaDir}/price.png`), { exists: () => true, mediaDir }).notes, []);
  assert.deepEqual(broken(image(`./${mediaDir}/sub/../price.png`), { exists: () => true, mediaDir }).notes, []);
  assert.deepEqual(broken((d) => { image("docs/img/price.png")(d); d.targets = ["pptx"]; }, { exists: () => true, mediaDir }).notes, [], "a .pptx reads the file from the repo");
  assert.deepEqual(broken(image("docs/img/price.png"), { exists: () => true }).notes, [], "not asked without the folder");
  const clip = broken((d) => { slide(d, "the-answer").blocks.push({ kind: "clip", src: `${mediaDir}/a.mp4`, poster: "posters/a.png" }); }, { exists: () => true, mediaDir });
  assert.equal(clip.notes.filter((f) => f.code === NOTES.MEDIA_UNSERVED).length, 1, "a clip's poster too");
});

test("check hands the checker the deck's media folder, so the note is printed by the command", async (t) => {
  const plan = acceptedPlan();
  const d = goodDeck(plan);
  slide(d, "the-answer").blocks.push({ kind: "image", src: "docs/price.png", alt: "The new price" });
  const dir = repoWith(t, { plan, deck: d });
  write(dir, "docs/price.png", "png");
  const out = await deck(dir, ["check", NAME]);
  assert.equal(out.code, 0, out.out);
  assert.match(out.out, /^note: media-unserved: slide 'the-answer': block 2 \(image\): src 'docs\/price\.png' is not under \.agents\/picture-this\/figures\/decks\/q3-pricing\/media\//m);
});

// ---- the plan-shaping helpers, run -------------------------------------------

test("newDeck: a title and one stub per beat, the last the close, ids kept apart from a beat named title", () => {
  const plan = acceptedPlan();
  const made = newDeck(plan, { name: NAME, minutes: 20 });
  assert.deepEqual(made.slides.map((s) => s.id), ["title", ...plan.beats.map((b) => b.id)]);
  assert.deepEqual(made.slides.map((s) => s.treatment), ["title", "statement", "points", "number", "points", "points", "close"]);
  assert.deepEqual(made.slides.map((s) => s.title), [plan.title, ...plan.beats.map((b) => b.summary.replace(/\.$/, ""))]);
  assert.equal(new Set(made.slides.map((s) => s.seconds)).size, 1, "an even share");
  assert.equal(made.slides[0].seconds, Math.floor((20 * 60 * 0.85) / 7));
  assert.equal(newDeck(plan, { name: NAME, delivery: "pre-read" }).slides[0].seconds, 60, "a minute a slide with no clock");
  assert.equal(Object.hasOwn(newDeck(plan, { name: NAME, delivery: "pre-read" }), "minutes"), false);
  const clash = newDeck({ ...plan, beats: [{ ...plan.beats[0], id: "title" }, plan.beats[1]] }, { name: NAME, minutes: 5 });
  assert.deepEqual(clash.slides.map((s) => s.id), ["title-2", "title", "support-cost"]);
  assert.deepEqual(clash.slides.map((s) => s.treatment), ["title", "statement", "close"]);
  const odd = newDeck({ ...plan, beats: [{ ...plan.beats[0], function: "constructor" }, plan.beats[1]] }, { name: NAME, minutes: 5 });
  assert.equal(odd.slides[1].treatment, "statement", "a function the table does not know gets a statement, not a crash");
  assert.deepEqual(newDeck({ ...plan, beats: [] }, { name: NAME, minutes: 5 }).slides.map((s) => s.treatment), ["title"]);
});

test("planRows and ghostTitles: the words-only rows, and the numbered titles before the appendix", () => {
  const d = goodDeck();
  d.slides.push({ ...slide(d, "the-risk"), id: "backup", title: "The numbers behind the risk, in full", appendix: true });
  const rows = planRows(d);
  assert.deepEqual(rows[2], { n: 3, id: "support-cost", title: "A team seat costs more to support than it brings in", treatment: "number", tier: "enhanced", seconds: 90, seen: "31 dollars against 18", said, appendix: false });
  assert.equal(rows.at(-1).appendix, true);
  assert.deepEqual(planRows(null), []);
  const ghost = ghostTitles(d).split("\n");
  assert.equal(ghost.length, 8, "seven titles and the last line's end");
  assert.equal(ghost[0], "1. Why the team tier needs a new price");
  assert.equal(ghost[6], "7. Approve the new price at Thursday's review");
  assert.doesNotMatch(ghostTitles(d), /in full/);
});

test("a look may differ in kind: family, ground, titling and mark, each off a closed list", () => {
  assert.deepEqual([FAMILIES[0], GROUNDS[0], TITLINGS[0], MARKS[0]], ["house", "grid", "display", "point"], "the first of each is what a deck gets when nobody chooses");
  for (const family of FAMILIES) for (const ground of GROUNDS) assert.equal(broken((d) => { Object.assign(d.look, { family, ground, titling: TITLINGS.at(-1), mark: MARKS.at(-1) }); }).ok, true, `${family} on ${ground}`);
  for (const [key, list] of [["family", FAMILIES], ["ground", GROUNDS], ["titling", TITLINGS], ["mark", MARKS]]) {
    const off = broken((d) => { d.look[key] = "constructor"; });
    has(off, ERRORS.SHAPE);
    assert.ok(off.errors.some((e) => e.message.includes(`look.${key}`) && e.message.includes(list.join(", "))), `look.${key}: a name every object answers to is not on the list, and the message names the list`);
    has(broken((d) => { d.look[key] = 3; }), ERRORS.SHAPE);
  }
  has(broken((d) => { d.look.layout = "wide"; }), ERRORS.SHAPE);
});

/** The worked plan ending as a contrast piece does: a call, then a reward. Read by newDeck and foldSuggestions, which take any plan's beats. */
function callThenReward() {
  const plan = acceptedPlan();
  return { ...plan, beats: [...plan.beats.slice(0, -1), { ...plan.beats.at(-1), function: "call" }, { id: "the-reward", function: "reward", summary: "A price that pays for its support keeps the team tier alive.", telling: "Close on the tier a year on.", state: "accepted" }] };
}

test("newDeck: only the last slide is a close, so a call beat before the end takes its next suggestion", () => {
  const plan = callThenReward();
  const made = newDeck(plan, { name: NAME, minutes: 20 });
  assert.deepEqual(made.slides.slice(-2).map((s) => [s.id, s.treatment]), [["the-ask", "statement"], ["the-reward", "close"]]);
  assert.equal(made.slides.filter((s) => s.treatment === "close").length, 1, "one close, the last");
  assert.equal(SUGGESTED.call[0], "close", "the table still suggests a close for a call: it is the stub that knows it is not the last");
});

test("foldSuggestions: which beats to put on one slide when the stubs pass the contract's slide limit", () => {
  const plan = callThenReward();
  // Seven beats and a title is eight slides. A limit of seven wants one fold: the two that land the close.
  assert.deepEqual(foldSuggestions(plan, 7), [["the-ask", "the-reward"]]);
  // A limit of six wants two: the close, then two neighbours that do the same work.
  const two = foldSuggestions(plan, 6);
  assert.equal(two.length, 2);
  assert.deepEqual(two[0], ["the-ask", "the-reward"]);
  assert.ok(two[1].every((id) => plan.beats.some((b) => b.id === id)) && !two[1].some((id) => two[0].includes(id)), "no beat is folded twice");
  assert.deepEqual(foldSuggestions(plan, 8), [], "within the limit, nothing to fold");
  assert.deepEqual(foldSuggestions(acceptedPlan(), 6), [["the-risk", "the-ask"]], "no close pair and no two neighbours alike: the last two beats");
  assert.equal(foldSuggestions(plan, 1).length, 3, "never more pairs than the beats can make");
  assert.deepEqual(foldSuggestions(plan, undefined), []);
  assert.deepEqual(foldSuggestions({ beats: "nope" }, 1), []);
});

test("new says when the stubs pass the contract's slide limit, and which beats to fold", async (t) => {
  const plan = acceptedPlan((p) => { p.contract.limits.slides = 6; });
  const dir = repoWith(t, { plan, deck: null });
  const made = await deck(dir, ["new", NAME]);
  assert.equal(made.code, 0, made.err);
  assert.match(made.out, /note: the plan's contract allows 6 slides and this deck starts with 7 \(a title and one per beat\): put two beats on one slide/);
  assert.match(made.out, /for a start 'the-risk' with 'the-ask'/, "it names a pair to fold: with no two beats doing the same work, the close and the beat before it");
  assert.match(made.out, /deck check says plan-limit until it holds 6/);
  const within = repoWith(t, { plan: acceptedPlan((p) => { p.contract.limits.slides = 7; }), deck: null });
  assert.doesNotMatch((await deck(within, ["new", NAME])).out, /contract allows/);
});

test("what a pinned system gives the look is printed by deck check as notes, and never fails it", () => {
  const plan = acceptedPlan();
  const lines = ["the deck's look is tidewater's: bg from --tide-paper", "tidewater's tokens name no mono: mono is ui-monospace, monospace, not the kit's own. Name a token in look.roles to set one"];
  const result = checkDeck(goodDeck(plan), plan, { systemNotes: lines });
  assert.equal(result.ok, true);
  assert.deepEqual(result.notes.filter((n) => n.code === NOTES.SYSTEM).map((n) => n.message), lines);
  assert.equal(NOTES.SYSTEM, "system-look");
  assert.deepEqual(checkDeck(goodDeck(plan), plan, { systemNotes: "nope" }).notes, []);
  assert.deepEqual(checkDeck(goodDeck(plan), plan, { stage: "plan", systemNotes: lines }).notes.filter((n) => n.code === NOTES.SYSTEM), [], "the words-only stage reads no look");
});
