// The deck's plan: what deck.json must be before anything is designed or
// rendered from it, and the pt deck command that writes, checks and prints it.
// The rules are tested on checkDeck; the exit codes, the files written and the
// lines printed on the command, since the present route reads those back.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { accept, sealOf, STRUCTURES } from "../../../plugins/agentic-engineering/lib/narrative-plan.mjs";
import { ERRORS, LIMITS, NOTES, SUGGESTED, boundOf, checkDeck, passSentence } from "../../../plugins/agentic-engineering/skills/docs/scripts/lib/deck.mjs";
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
  const plan = {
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
  edit(plan);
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

test("new writes a title, a stub per beat and a close; refuses a deck that is there and a plan not accepted", async (t) => {
  const plan = acceptedPlan();
  const dir = repoWith(t, { plan, deck: null });
  const made = await deck(dir, ["new", NAME, "--targets", "web,pptx", "--minutes", "20"]);
  assert.equal(made.code, 0, made.err);
  const written = JSON.parse(fs.readFileSync(deckFile(dir), "utf8"));
  assert.equal(written.slides.length, plan.beats.length + 2);
  assert.equal(written.slides[0].treatment, "title");
  assert.equal(written.slides[0].frame, "title");
  assert.equal(written.slides.at(-1).treatment, "close");
  assert.deepEqual(written.slides.at(-1).beats, ["the-ask"]);
  assert.deepEqual(written.slides.slice(1, -1).map((s) => s.beats[0]), plan.beats.map((b) => b.id));
  assert.deepEqual(written.bound, boundOf(plan));
  assert.deepEqual([written.medium, written.plan, written.name, written.path, written.delivery, written.aspect, written.minutes], ["deck", NAME, NAME, "full", "live", "16:9", 20]);
  assert.deepEqual(written.targets, ["web", "pptx"]);
  const sum = written.slides.reduce((s, x) => s + x.seconds, 0);
  assert.ok(sum <= 20 * 60 * LIMITS.slot, `the stubs fit the slot: ${sum}`);
  // The close has no title yet, so the words-only check says what to write.
  const words = await deck(dir, ["check", NAME, "--stage", "plan"]);
  assert.equal(words.code, 1);
  assert.match(words.out, /slide 'close': title is ""/);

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
