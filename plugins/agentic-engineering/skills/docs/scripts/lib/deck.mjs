// What a deck's plan, deck.json, must be. Pure: a parsed deck and its narrative
// plan in, findings out. A deck is a medium file of the shared narrative plan
// (lib/narrative-plan.mjs): it lives at .agents/narrative/<name>/deck.json
// beside plan.json, its units are `slides`, and every slide cites beat ids or
// carries a `frame` (title and section slides only, equal to the treatment).
//
// Two stages. `plan` is the words-only stop: titles, beats, treatment, tier,
// seconds and what is seen; blocks, `said`, claims, steps and the look are not
// read. `final`, the default, reads everything.
//
// A finding is { code, message, slide? }. Errors fail the check (exit 1);
// notes are printed and never fail it. Every code is a named constant in
// ERRORS or NOTES, and every limit is a named constant below. A pass is one
// fixed sentence, PASS, which says shape and coverage and nothing else: no
// line here calls a deck good.
//
// The only reads outside the values given are through the `exists` function
// the caller passes (does a media file exist in the repo), and the design
// pin's colour check, which is itself pure.
//
// A name read from the deck (a treatment, a block kind, a role, a beat's
// function) indexes a table only through Object.hasOwn: "toString" and
// "constructor" are names every object answers to, and none is a treatment.
import { checkPlan, coverage, planStates, sealOf, unitsOf, NEEDS_SOURCE } from "../../../../lib/narrative-plan.mjs";
import { check as designCheck } from "../../../../lib/design-check.mjs";

const freeze = (value) => {
  if (value && typeof value === "object") { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};

/** The whole of what a passing check says, with N the number of slides. */
export const passSentence = (n) => `ok: ${n} slide${n === 1 ? "" : "s"}, every beat served or left out with a reason, every slide bound to a beat, budgets kept. This checks shape and coverage, not whether the deck is good.`;

export const STAGES = freeze(["plan", "final"]);
export const PATHS = freeze(["full", "light"]);
export const STATUSES = freeze(["outline", "planned", "designed", "checked"]);
export const TARGETS = freeze(["web", "pptx"]);
export const DELIVERIES = freeze(["live", "pre-read"]);
/** Each aspect and the stage it is drawn on, in pixels. */
export const ASPECTS = freeze({ "16:9": [1280, 720], "4:3": [1024, 768] });
export const TREATMENTS = freeze(["title", "section", "statement", "number", "points", "steps", "compare", "table", "chart", "figure", "clip", "quote", "code", "close"]);
/** Treatments whose slide may cite no beat, carrying `frame` equal to the treatment instead. */
export const FRAMES = freeze(["title", "section"]);
export const TIERS = freeze(["standard", "enhanced", "showcase"]);
export const SLIDE_STATES = freeze(["planned", "drafted", "rendered", "accepted"]);
export const CHART_TYPES = freeze(["bar", "line", "pie"]);
export const SHAPES = freeze(["square", "soft", "round"]);
export const TITLE_SLIDES = freeze(["center", "left", "band"]);
export const MOTIONS = freeze(["arrive", "none"]);
/**
 * What a look sets in kind, each a closed list whose first is what a deck gets
 * when nobody chooses. `family` is a whole set of layouts: the house (the
 * kit's figures and banner as slides), the deck as a ranking chart, the deck
 * as a manuscript page under an editor's pencil. `ground` is what the slides
 * sit on, `titling` how a content slide's title is set, and `mark` what the
 * one accent draws.
 */
export const FAMILIES = freeze(["house", "leaderboard", "galley"]);
export const GROUNDS = freeze(["grid", "plain", "bands"]);
export const TITLINGS = freeze(["display", "small"]);
export const MARKS = freeze(["point", "rule", "bar"]);
/** The roles the kit's deck.css reads. */
export const ROLES = freeze(["bg", "surface", "ink", "ink-2", "ink-3", "rule", "line", "accent", "accent-ink", "accent-soft", "display", "body", "mono", "radius", "gutter", "gap"]);
/** Each block kind and the keys it takes beside `kind`, `claim` and `step`; the first list is what it needs. */
export const BLOCKS = freeze({
  text: [["text"], []],
  points: [["items"], []],
  number: [["value"], ["label", "unit"]],
  quote: [["text"], ["by"]],
  code: [["text"], ["lang"]],
  image: [["src"], ["alt"]],
  compare: [["left", "right"], []],
  table: [["columns", "rows"], []],
  chart: [["categories", "series"], ["type", "unit"]],
  figure: [["name"], ["beat", "at", "beats"]],
  clip: [["src", "poster"], ["seconds"]],
});
/** Block kinds that state a fact, so they name the claim it comes from. */
export const CLAIMED = freeze(["number", "table", "chart", "quote"]);
/** The block a treatment's layout leads with: a slide without one draws an empty frame. */
export const LEADS = freeze({
  number: ["number"], points: ["points"], steps: ["points"], compare: ["compare"], table: ["table"], chart: ["chart"],
  figure: ["figure", "image"], clip: ["clip", "image"], quote: ["quote"], code: ["code"],
});
/** Labels that name a topic and state no point. Compared lowercased, without end punctuation. */
export const BARE_LABELS = freeze(["agenda", "overview", "introduction", "results", "summary", "next steps", "thank you", "thanks", "questions", "q&a", "conclusion", "background"]);

/**
 * Treatments that suit each beat function the shared checker knows. A slide
 * whose treatment suits none of its beats' functions is a note.
 */
export const SUGGESTED = freeze({
  answer: ["statement", "number", "chart", "figure", "quote"],
  context: ["points", "statement", "figure", "table"],
  support: ["points", "number", "chart", "table", "figure", "compare", "steps"],
  evidence: ["number", "chart", "table", "quote", "figure", "clip"],
  risk: ["points", "compare", "statement", "table"],
  ask: ["close", "statement", "points"],
  "what-is": ["number", "chart", "quote", "statement", "figure", "clip", "table"],
  "what-could-be": ["statement", "figure", "clip", "compare", "quote"],
  call: ["close", "statement"],
  reward: ["statement", "figure", "close", "quote"],
  hook: ["statement", "number", "quote", "clip", "figure"],
  misconception: ["statement", "compare", "quote"],
  build: ["steps", "figure", "points", "chart", "code", "clip"],
  aha: ["statement", "figure", "clip", "number"],
  apply: ["steps", "code", "points", "figure", "compare"],
  recap: ["points", "close", "statement"],
  setup: ["statement", "points", "figure"],
  explore: ["points", "figure", "chart", "table", "steps", "code"],
  reveal: ["statement", "figure", "number", "clip"],
  proof: ["number", "chart", "table", "quote", "figure", "clip", "code"],
  "status-quo": ["statement", "number", "quote", "chart"],
  provocation: ["statement", "quote", "compare", "number"],
  "new-model": ["figure", "compare", "steps", "statement"],
  agency: ["close", "steps", "statement", "points"],
  signpost: ["statement", "quote", "figure", "clip", "points"],
});

/**
 * Beat functions whose slide shows how something works or how it changes: a
 * piece added to a model, the pieces clicking, the same thing changed, the
 * ground walked, what the walk found, the other way to see it. Each is
 * SUGGESTED a figure. The functions that state a fact, give a reason or ask
 * (answer, support, evidence, ask and the rest) are left out although some
 * may take a figure: asked of every deck, the question would be noise.
 */
export const MECHANISM = freeze(["what-could-be", "build", "aha", "explore", "reveal", "new-model"]);

export const LIMITS = freeze({
  name: 40, id: 32,
  /** A content slide's title: at least this many words, at most this many characters. */
  titleWords: 4, titleChars: 90,
  /** A title in a script written without spaces (Chinese, Japanese, Thai) has no words to count: at least this many of its characters. */
  titleUnspaced: 8,
  /** A note: more lines than this in one code block. Code is not counted as words, so this is what holds it. */
  codeLines: 12,
  /** At most this many showcase slides in a deck. */
  showcase: 3,
  /** A live deck's slides sum to at most this share of the slot. */
  slot: 0.9,
  /** A light deck holds at most this many slides, appendix left out. */
  light: 5,
  /** Words on a slide, by delivery: points in one list, words in one point, words on the slide. */
  words: { live: { points: 4, point: 12, total: 40 }, "pre-read": { points: 6, point: 28, total: 150 } },
  /** Notes: more beats than this on one slide; `said` read at this many words a minute. */
  beatsPerSlide: 2, wordsPerMinute: 150,
  /** Notes: the tier mix a deck aims at, how far a share may drift, and the fewest content slides it is read on. */
  tierMix: { standard: 0.6, enhanced: 0.3, showcase: 0.1 }, tierSlack: 0.2, tierFrom: 5,
  /** A note: the fewest content slides a deck with nothing that moves is asked about its MECHANISM beats on. */
  figureFrom: 5,
});

/** Codes of findings that fail the check. */
export const ERRORS = freeze({
  SHAPE: "shape",                   // a key not known, a value off a closed list, a missing or mistyped field
  UNITS: "units",                   // what the shared checker finds in the slide list: schema, plan name, ids
  PLAN: "plan-shape",               // the narrative plan fails its own shape check
  UNSERVED: "beat-unserved",        // a beat no slide cites and no omit leaves out
  IDLE: "slide-idle",               // a slide that cites no beat and carries no frame
  UNKNOWN: "beat-unknown",          // a slide cites a beat the plan never had
  RETIRED: "beat-retired",          // a slide cites a beat the plan retired
  OMIT: "omit-bad",                 // an omit with no why, of a served beat, of no beat, or twice
  FRAME: "frame",                   // a frame on a slide that is not title or section, or not equal to its treatment
  TITLE_WORDS: "title-words",       // a content title under LIMITS.titleWords words
  TITLE_LENGTH: "title-length",     // a title over LIMITS.titleChars characters
  TITLE_LABEL: "title-label",       // a content title that is a bare label
  TITLE_TWICE: "title-twice",       // two slides with the same title
  FIRST: "first-title",             // the first slide is not a title slide
  LAST: "last-close",               // the last slide before the appendix is not a close slide
  CLOSE_BEAT: "close-beat",         // the close slide cites no beat
  SHOWCASE: "showcase-cap",         // more than LIMITS.showcase showcase slides
  MINUTES: "minutes-missing",       // a live deck with no slot
  TIME: "time-over",                // a live deck's slides past LIMITS.slot of the slot
  SECONDS: "seconds-zero",          // a slide of a live deck, before the appendix, with no time on the clock
  LIGHT: "light-over",              // a light deck past LIMITS.light slides
  POINTS: "words-points",           // more points in one list than the delivery takes
  POINT: "words-point",             // one point longer than the delivery takes
  WORDS: "words-total",             // more words on a slide than the delivery takes
  SAID: "said-missing",             // a live content slide with nothing to say, at the final stage
  CLAIM: "claim-missing",           // a number, table, chart or quote that names no claim
  CLAIM_UNKNOWN: "claim-unknown",   // a claim id the plan does not have
  MEDIA_OUTSIDE: "media-outside",   // a media path that is a URL, absolute, or leaves the repo
  MEDIA_MISSING: "media-missing",   // a media file that is not in the repo
  CHART_NEGATIVE: "chart-negative", // a chart value below 0, which neither target draws
  COLOUR: "look-colour",            // a raw colour in look, in a repo pinned to a design system
});

/** Codes of findings that are printed and never fail the check. */
export const NOTES = freeze({
  PLAN_OPEN: "plan-not-accepted",   // the plan is not accepted yet
  PROPOSED: "beat-proposed",        // a served beat that is still proposed
  TIER_MIX: "tier-mix",             // the tier mix is far from LIMITS.tierMix
  BEATS: "beats-many",              // a slide serving more than LIMITS.beatsPerSlide beats
  FIT: "treatment-fit",             // a treatment SUGGESTED for none of the slide's beats' functions
  SAID_LONG: "said-long",           // `said` takes longer than the slide's seconds at LIMITS.wordsPerMinute
  BOUND_CHANGED: "bound-changed",   // a beat changed since the deck was bound to it
  BOUND_GONE: "bound-gone",         // the deck is bound to a beat the plan no longer has
  BOUND_NEW: "bound-new",           // a beat of the plan the deck is not bound to
  UNBOUND: "unbound",               // the deck is bound to nothing
  NEEDS_SOURCE: "claim-needs-source", // a slide's claim is marked needs-source
  LEAD: "lead-missing",             // a slide without the block its treatment leads with
  PLAN_LIMIT: "plan-limit",         // the slides' seconds or count past the plan's contract
  PIN: "pin-unread",                // the design pin could not be read, so the colour rule did not run
  SYSTEM: "system-look",            // what the pinned design system gives the deck's look, and what it does not
  SECTION_BLOCKS: "section-blocks", // a section slide that carries blocks, so it is held to the content rules
  CODE_LONG: "code-long",           // a code block of more than LIMITS.codeLines lines
  MEDIA_UNSERVED: "media-unserved", // a web deck's media outside the folder the studio serves it from
  FIGURE_NONE: "figure-none",       // LIMITS.figureFrom content slides or more, a MECHANISM beat served, and no figure or clip anywhere
  FIGURE_STEPS: "figure-steps",     // a slide's steps are not one per beat, after the first, of the figure block it holds
});

const KEYS = freeze({
  deck: ["schema", "plan", "medium", "name", "path", "status", "targets", "delivery", "aspect", "minutes", "look", "omits", "bound", "slides"],
  slide: ["id", "beats", "frame", "title", "treatment", "tier", "seconds", "cuttable", "appendix", "notes", "blocks", "claims", "steps", "state"],
  notes: ["seen", "said"],
  look: ["roles", "scale", "shape", "titleSlide", "motion", "dark", "family", "ground", "titling", "mark", "pick"],
  side: ["title", "items", "text"],
  series: ["name", "values"],
});
const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const TOKEN = /^--[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX12 = /^[0-9a-f]{12}$/;

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNumber = (v) => typeof v === "number" && Number.isFinite(v);
const text = (v) => typeof v === "string" && v.trim() !== "";
const list = (v) => (Array.isArray(v) ? v : []);
const show = (v) => (v === undefined ? "undefined" : JSON.stringify(v));
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** Words in a string: runs of non-space holding a letter or a digit. */
export const wordsIn = (s) => (typeof s === "string" ? s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0);
/** A title as it is compared: lowercased, runs of space as one, end punctuation off. */
const labelOf = (s) => s.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!?:;,]+$/, "").trim();
/** Characters of the scripts that are written without spaces between words. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/gu;
const unspacedIn = (s) => (typeof s === "string" ? (s.match(UNSPACED) ?? []).length : 0);
const own = (table, key) => (typeof key === "string" && Object.hasOwn(table, key) ? table[key] : undefined);
/** A repo-relative path with its "." and ".." parts worked out. */
const tidy = (posix) => posix.split("/").reduce((parts, p) => { if (p === "..") parts.pop(); else if (p !== "." && p !== "") parts.push(p); return parts; }, []).join("/");

/** Every beat's seal as the deck's `bound` stores it: { beatId: 12 hex }. */
export function boundOf(plan) {
  return Object.fromEntries(list(plan?.beats).filter((b) => isObject(b) && typeof b.id === "string").map((b) => [b.id, sealOf("beat", b, plan)]));
}

/** The visible text of one block, as lines a reader sees: what words are counted from. Code and chart data are left out. */
function visible(block) {
  switch (block.kind) {
    case "text": case "quote": return [block.text, block.by];
    case "points": return list(block.items);
    case "number": return [String(block.value ?? ""), block.label, block.unit];
    case "compare": return [block.left, block.right].filter(isObject).flatMap((s) => [s.title, s.text, ...list(s.items)]);
    case "table": return [...list(block.columns), ...list(block.rows).flatMap((row) => list(row).map(String))];
    default: return [];
  }
}

/**
 * Check a parsed deck against its parsed plan.
 * @param {unknown} deck
 * @param {unknown} plan
 * @param {{ stage?: "plan" | "final", dir?: string | null, pin?: object | null, pinProblem?: string | null, exists?: ((rel: string) => boolean) | null, mediaDir?: string | null }} [options]
 *   `dir` is the deck's folder name, which `name` has to be; `pin` the repo's
 *   parsed .agents/design.json, or null when the repo is not pinned;
 *   `pinProblem` why a pin that is there could not be read; `exists` says
 *   whether a repo-relative media path is a file (left out, existence is not checked);
 *   `mediaDir` is the folder the studio serves this deck's media from, from the
 *   repo's root (left out, where a web deck's media sits is not read);
 *   `systemNotes` is what the pinned design system gives the deck's look and
 *   what it does not, in sentences (systemLook's), each printed as a note.
 * @returns {{ ok: boolean, stage: string, errors: object[], notes: object[], slides: number, pass: string | null }}
 */
export function checkDeck(deck, plan, { stage = "final", dir = null, pin = null, pinProblem = null, exists = null, mediaDir = null, systemNotes = [] } = {}) {
  const errors = [], notes = [];
  const bad = (code, message, slide) => errors.push(slide ? { code, message: `slide '${slide}': ${message}`, slide } : { code, message });
  const note = (code, message, slide) => notes.push(slide ? { code, message: `slide '${slide}': ${message}`, slide } : { code, message });
  const done = () => {
    const n = list(deck?.slides).length, ok = errors.length === 0;
    return { ok, stage, errors, notes, slides: n, pass: ok ? passSentence(n) : null };
  };
  if (!STAGES.includes(stage)) throw new TypeError(`checkDeck: stage ${show(stage)} is not one of ${STAGES.join(", ")}`);
  if (!isObject(deck)) { bad(ERRORS.SHAPE, "the deck is not a JSON object"); return done(); }
  const final = stage === "final";
  /** A section slide is a divider. One that carries blocks is a content slide under another name, and is held to the content rules where blocks are read. */
  const loaded = (slide) => final && slide.treatment === "section" && list(slide.blocks).length > 0;
  const isContent = (slide) => !FRAMES.includes(slide.treatment) || loaded(slide);
  const shape = (message, slide) => bad(ERRORS.SHAPE, message, slide);
  const closed = (record, keys, where, slide) => {
    for (const key of Object.keys(record)) if (!keys.includes(key)) shape(`unknown key '${key}' in ${where}: it holds ${keys.join(", ")}`, slide);
  };
  const oneOf = (value, label, options, slide) => { if (!options.includes(value)) shape(`${label} ${show(value)} is not one of ${options.join(", ")}`, slide); };
  const str = (value, label, slide, { optional = false } = {}) => {
    if (value === undefined && optional) return false;
    if (!text(value)) { shape(`${label} is ${value === undefined ? "missing" : `${show(value)}, not words`}`, slide); return false; }
    return true;
  };
  const bool = (value, label, slide) => { if (value !== undefined && typeof value !== "boolean") shape(`${label} is ${show(value)}, not true or false`, slide); };

  // ---- the plan and the slide list, through the shared checker ----
  const planOk = isObject(plan);
  if (!planOk) bad(ERRORS.PLAN, "the narrative plan is not a JSON object");
  else {
    for (const message of checkPlan(plan).errors) bad(ERRORS.PLAN, `the plan: ${message}`);
    const states = planStates(plan);
    if (!states.ready) note(NOTES.PLAN_OPEN, `the plan is not accepted yet (${states.blockers.join("; ")}): its beats can still change under the deck`);
  }
  const read = unitsOf(deck, { key: "slides", plan: planOk ? plan : null });
  for (const message of read.problems) bad(ERRORS.UNITS, message);

  // ---- the deck's own fields ----
  closed(deck, KEYS.deck, "the deck");
  if (deck.medium !== "deck") shape(`medium is ${show(deck.medium)}, expected "deck"`);
  if (str(deck.name, "name")) {
    if (!ID.test(deck.name) || deck.name.length > LIMITS.name) shape(`name '${deck.name}' is not kebab-case of at most ${LIMITS.name} characters`);
    else if (dir !== null && dir !== deck.name) shape(`name '${deck.name}' is not its folder's, '${dir}'`);
  }
  oneOf(deck.path, "path", PATHS);
  oneOf(deck.status, "status", STATUSES);
  if (!Array.isArray(deck.targets) || !deck.targets.length) shape(`targets is ${show(deck.targets)}: a list of ${TARGETS.join(", ")}, or both`);
  else {
    for (const t of deck.targets) oneOf(t, "target", TARGETS);
    if (new Set(deck.targets).size !== deck.targets.length) shape("targets names one target twice");
  }
  oneOf(deck.delivery, "delivery", DELIVERIES);
  oneOf(deck.aspect, "aspect", Object.keys(ASPECTS));
  const live = deck.delivery === "live";
  if (deck.minutes !== undefined && !(isNumber(deck.minutes) && deck.minutes > 0)) shape(`minutes is ${show(deck.minutes)}: a number above 0`);
  else if (deck.minutes === undefined && live) bad(ERRORS.MINUTES, "a live deck has no minutes: the length of the slot it is presented in");

  // ---- the slides' own fields ----
  const slides = list(deck.slides).filter(isObject);
  if (deck.slides !== undefined && !Array.isArray(deck.slides)) shape("slides is not a list");
  const claimIds = new Map(list(plan?.claims).filter(isObject).map((c) => [c.id, c]));
  const beatsById = new Map(list(plan?.beats).filter(isObject).map((b) => [b.id, b]));
  const limits = LIMITS.words[live ? "live" : "pre-read"];
  for (const [i, slide] of slides.entries()) {
    const id = text(slide.id) ? slide.id : `slides[${i}]`;
    closed(slide, KEYS.slide, "the slide", id);
    if (text(slide.id) && (!ID.test(slide.id) || slide.id.length > LIMITS.id)) shape(`id is not kebab-case of at most ${LIMITS.id} characters`, id);
    oneOf(slide.treatment, "treatment", TREATMENTS, id);
    oneOf(slide.tier, "tier", TIERS, id);
    if (slide.state !== undefined) oneOf(slide.state, "state", SLIDE_STATES, id);
    bool(slide.cuttable, "cuttable", id);
    bool(slide.appendix, "appendix", id);
    if (!slide.appendix) {
      if (!isNumber(slide.seconds)) shape(`seconds is ${show(slide.seconds)}: how long the slide is up, a number`, id);
      else if (live && slide.seconds <= 0) bad(ERRORS.SECONDS, `seconds is ${slide.seconds}: a live slide is on screen for some time, so its seconds are above 0 (a slide nobody presents goes to the appendix)`, id);
      else if (slide.seconds < 0) shape(`seconds is ${slide.seconds}: a number from 0`, id);
    }
    if (loaded(slide)) note(NOTES.SECTION_BLOCKS, "a section slide carries blocks: a section is a divider, so with blocks it is held to the content rules (a title that states its point, seen, said, the word limits)", id);
    if (slide.frame !== undefined) {
      if (!FRAMES.includes(slide.treatment)) bad(ERRORS.FRAME, `frame ${show(slide.frame)} on a ${slide.treatment} slide: only ${FRAMES.join(" and ")} slides carry a frame`, id);
      else if (slide.frame !== slide.treatment) bad(ERRORS.FRAME, `frame ${show(slide.frame)} is not its treatment, '${slide.treatment}'`, id);
    }
    // Title.
    if (str(slide.title, "title", id)) {
      if (slide.title.length > LIMITS.titleChars) bad(ERRORS.TITLE_LENGTH, `title is ${slide.title.length} characters, over ${LIMITS.titleChars}`, id);
      if (isContent(slide)) {
        if (BARE_LABELS.includes(labelOf(slide.title))) bad(ERRORS.TITLE_LABEL, `title "${slide.title}" is a label: state the slide's point as a sentence`, id);
        else if (unspacedIn(slide.title)) {
          // No spaces to count words by: the title's own characters, against a threshold of their own.
          if (wordsIn(slide.title) < LIMITS.titleWords && unspacedIn(slide.title) < LIMITS.titleUnspaced) bad(ERRORS.TITLE_WORDS, `title "${slide.title}" has ${count(unspacedIn(slide.title), "character")} in a script written without spaces: a content title states its point in at least ${LIMITS.titleUnspaced}`, id);
        } else if (wordsIn(slide.title) < LIMITS.titleWords) bad(ERRORS.TITLE_WORDS, `title "${slide.title}" has ${count(wordsIn(slide.title), "word")}: a content title states its point in at least ${LIMITS.titleWords}`, id);
      }
    }
    // Notes: what is seen is planned with the words; what is said by the final stage on a live deck.
    if (slide.notes !== undefined && !isObject(slide.notes)) shape("notes is not an object of seen and said", id);
    const seen = isObject(slide.notes) ? slide.notes.seen : undefined, said = isObject(slide.notes) ? slide.notes.said : undefined;
    if (isObject(slide.notes)) closed(slide.notes, KEYS.notes, "notes", id);
    if (isContent(slide)) str(seen, "notes.seen", id);
    else if (seen !== undefined && typeof seen !== "string") shape(`notes.seen is ${show(seen)}, not words`, id);
    if (final) {
      if (said !== undefined && typeof said !== "string") shape(`notes.said is ${show(said)}, not words`, id);
      else if (live && isContent(slide) && !slide.appendix && !text(said)) bad(ERRORS.SAID, "a live content slide has nothing in notes.said: what the speaker says with it", id);
      if (text(said) && isNumber(slide.seconds) && wordsIn(said) > (slide.seconds * LIMITS.wordsPerMinute) / 60) {
        note(NOTES.SAID_LONG, `notes.said is ${count(wordsIn(said), "word")}, about ${Math.ceil((wordsIn(said) * 60) / LIMITS.wordsPerMinute)} seconds at ${LIMITS.wordsPerMinute} words a minute, and the slide has ${slide.seconds}`, id);
      }
    }
    // Beats: how many, and whether the treatment suits their functions.
    const cited = list(slide.beats).filter((b) => typeof b === "string");
    if (cited.length > LIMITS.beatsPerSlide) note(NOTES.BEATS, `serves ${count(cited.length, "beat")}: more than ${LIMITS.beatsPerSlide} on one slide is usually two slides`, id);
    const fns = cited.map((b) => beatsById.get(b)?.function).filter((fn) => typeof fn === "string");
    if (fns.length && TREATMENTS.includes(slide.treatment) && !FRAMES.includes(slide.treatment) && slide.treatment !== "close" && !fns.some((fn) => list(own(SUGGESTED, fn)).includes(slide.treatment))) {
      note(NOTES.FIT, `a ${slide.treatment} slide for ${[...new Set(fns)].join(", ")} beats: suggested ${[...new Set(fns.flatMap((fn) => list(own(SUGGESTED, fn))))].join(", ")}`, id);
    }
    if (final) checkFinal(slide, id);
  }

  /** What only the final stage reads on one slide: claims, steps, blocks, words, media. */
  function checkFinal(slide, id) {
    if (slide.claims !== undefined && (!Array.isArray(slide.claims) || slide.claims.some((c) => typeof c !== "string"))) shape("claims is not a list of claim ids", id);
    const cited = list(slide.claims).filter((c) => typeof c === "string");
    const named = (claim) => {
      if (!claimIds.has(claim)) { bad(ERRORS.CLAIM_UNKNOWN, `claim '${claim}' is not a claim of the plan`, id); return; }
      if (claimIds.get(claim).source === NEEDS_SOURCE) note(NOTES.NEEDS_SOURCE, `claim '${claim}' is marked ${NEEDS_SOURCE}: the slide shows a fact nobody has sourced`, id);
    };
    cited.forEach(named);
    if (slide.steps !== undefined && !(Number.isInteger(slide.steps) && slide.steps >= 0)) shape(`steps is ${show(slide.steps)}: a whole number of reveal steps`, id);
    const steps = Number.isInteger(slide.steps) ? slide.steps : 0;
    if (slide.blocks !== undefined && !Array.isArray(slide.blocks)) { shape("blocks is not a list", id); return; }
    const blocks = list(slide.blocks);
    let total = isContent(slide) ? wordsIn(slide.title) : 0;
    for (const [b, block] of blocks.entries()) {
      const where = `block ${b + 1}`;
      if (!isObject(block)) { shape(`${where} is not an object`, id); continue; }
      if (!Object.hasOwn(BLOCKS, String(block.kind))) { shape(`${where}: kind ${show(block.kind)} is not one of ${Object.keys(BLOCKS).join(", ")}`, id); continue; }
      const [needs, takes] = BLOCKS[block.kind], label = `${where} (${block.kind})`;
      closed(block, ["kind", "claim", "step", ...needs, ...takes], label, id);
      for (const key of needs) if (block[key] === undefined) shape(`${label}: ${key} is missing`, id);
      if (block.step !== undefined && !(Number.isInteger(block.step) && block.step >= 0 && block.step <= steps)) shape(`${label}: step ${show(block.step)} is not a whole number from 0 to the slide's ${steps} steps`, id);
      if (block.claim !== undefined) { if (typeof block.claim === "string") named(block.claim); else shape(`${label}: claim ${show(block.claim)} is not a claim id`, id); }
      if (CLAIMED.includes(block.kind) && block.claim === undefined && !cited.length) bad(ERRORS.CLAIM, `${label} states a fact and names no claim: give it a claim, or the slide its claims`, id);
      blockShape(block, label, id);
      const pointLists = block.kind === "points" ? [block.items] : block.kind === "compare" ? [block.left?.items, block.right?.items] : [];
      for (const items of pointLists.map(list)) {
        if (items.length > limits.points) bad(ERRORS.POINTS, `${label} has ${items.length} points: a ${deck.delivery} slide takes ${limits.points}`, id);
        for (const item of items) if (wordsIn(item) > limits.point) bad(ERRORS.POINT, `${label}: a point of ${wordsIn(item)} words, over ${limits.point}: "${String(item).slice(0, 60)}"`, id);
      }
      total += visible(block).reduce((sum, line) => sum + wordsIn(line), 0);
      if (block.kind === "code" && text(block.text)) {
        const lines = block.text.replace(/\s+$/, "").split("\n").length;
        if (lines > LIMITS.codeLines) note(NOTES.CODE_LONG, `${label} has ${lines} lines: more than ${LIMITS.codeLines} does not fit a slide at the code size, and code is not counted as words, so prose does not belong in one`, id);
      }
      for (const key of block.kind === "image" ? ["src"] : block.kind === "clip" ? ["src", "poster"] : []) media(block[key], `${label}: ${key}`, id);
    }
    if (total > limits.total) bad(ERRORS.WORDS, `${total} words on the slide: a ${deck.delivery} slide takes ${limits.total}`, id);
    // A figure stepped through beats: step 0 holds the first, so the reveals are the beats after it.
    const held = blocks.find((block) => isObject(block) && block.kind === "figure" && Array.isArray(block.beats) && block.beats.length);
    if (held && Number.isInteger(slide.steps) && slide.steps >= 0 && slide.steps !== held.beats.length - 1) {
      const needs = held.beats.length - 1;
      note(NOTES.FIGURE_STEPS, `steps is ${slide.steps} and its figure block holds ${count(held.beats.length, "beat")}: the first beat is the slide as it arrives, so ${count(held.beats.length, "beat")} take ${count(needs, "step")} (${slide.steps < needs ? "the beats past the last step are never shown" : "the last beat is held through the reveals left over"})`, id);
    }
    const lead = own(LEADS, slide.treatment);
    if (lead && !blocks.some((block) => isObject(block) && lead.includes(block.kind))) note(NOTES.LEAD, `a ${slide.treatment} slide with no ${lead.join(" or ")} block: its layout leads with one`, id);
  }

  /** The shape inside a block. */
  function blockShape(block, label, id) {
    const strings = (v, key) => { if (v !== undefined && (!Array.isArray(v) || v.some((x) => typeof x !== "string"))) shape(`${label}: ${key} is not a list of words`, id); };
    if (["text", "quote", "code"].includes(block.kind) && block.text !== undefined && !text(block.text)) shape(`${label}: text is empty`, id);
    for (const key of ["by", "lang", "label", "unit", "alt"]) if (block[key] !== undefined && typeof block[key] !== "string") shape(`${label}: ${key} is ${show(block[key])}, not words`, id);
    if (block.kind === "points") { strings(block.items, "items"); if (Array.isArray(block.items) && !block.items.length) shape(`${label}: items is empty`, id); }
    if (block.kind === "number" && block.value !== undefined && !isNumber(block.value) && !text(block.value)) shape(`${label}: value is ${show(block.value)}, not a number or words`, id);
    if (block.kind === "compare") for (const side of ["left", "right"]) {
      const s = block[side];
      if (s === undefined) continue;
      if (!isObject(s)) { shape(`${label}: ${side} is not an object of title, items, text`, id); continue; }
      closed(s, KEYS.side, `${label} ${side}`, id);
      strings(s.items, `${side}.items`);
    }
    if (block.kind === "table") {
      strings(block.columns, "columns");
      if (block.rows !== undefined && !Array.isArray(block.rows)) shape(`${label}: rows is not a list of rows`, id);
      list(block.rows).forEach((row, r) => {
        if (!Array.isArray(row) || row.some((cell) => typeof cell !== "string" && !isNumber(cell))) shape(`${label}: row ${r + 1} is not a list of words and numbers`, id);
        else if (Array.isArray(block.columns) && row.length !== block.columns.length) shape(`${label}: row ${r + 1} has ${row.length} cells and the table ${block.columns.length} columns`, id);
      });
    }
    if (block.kind === "chart") {
      if (block.type !== undefined) oneOf(block.type, `${label}: type`, CHART_TYPES, id);
      strings(block.categories, "categories");
      if (block.series !== undefined && (!Array.isArray(block.series) || !block.series.length)) shape(`${label}: series is not a list of { name, values }`, id);
      list(block.series).forEach((s, n) => {
        if (!isObject(s)) { shape(`${label}: series ${n + 1} is not an object`, id); return; }
        closed(s, KEYS.series, `${label} series ${n + 1}`, id);
        if (!text(s.name)) shape(`${label}: series ${n + 1} has no name`, id);
        if (!Array.isArray(s.values) || s.values.some((v) => !isNumber(v))) shape(`${label}: series ${n + 1} values is not a list of numbers`, id);
        else if (Array.isArray(block.categories) && s.values.length !== block.categories.length) shape(`${label}: series ${n + 1} has ${s.values.length} values and the chart ${block.categories.length} categories`, id);
        if (Array.isArray(s.values) && s.values.some((v) => isNumber(v) && v < 0)) bad(ERRORS.CHART_NEGATIVE, `${label}: series ${n + 1} holds ${s.values.find((v) => isNumber(v) && v < 0)}: a value below 0 is drawn by neither target, so show a fall as two bars (before and after) or as a table`, id);
      });
    }
    if (block.kind === "figure") {
      if (block.name !== undefined && (!text(block.name) || !ID.test(block.name))) shape(`${label}: name ${show(block.name)} is not a figure's kebab-case name`, id);
      if (block.beat !== undefined && !text(block.beat)) shape(`${label}: beat is ${show(block.beat)}, not a beat of the figure`, id);
      if (block.at !== undefined && !(isNumber(block.at) && block.at >= 0)) shape(`${label}: at is ${show(block.at)}: a number from 0`, id);
      strings(block.beats, "beats");
    }
    if (block.kind === "clip" && block.seconds !== undefined && !(isNumber(block.seconds) && block.seconds > 0)) shape(`${label}: seconds is ${show(block.seconds)}: a number above 0`, id);
  }

  /** A media path: repo-relative, inside the repo, and there. */
  function media(value, label, id) {
    if (!text(value)) { shape(`${label} is ${show(value)}, not a path`, id); return; }
    const posix = value.replaceAll("\\", "/");
    const parts = posix.split("/");
    if (/^[a-z][a-z0-9+.-]*:/i.test(posix) || posix.startsWith("/") || parts.reduce((depth, p) => (depth < 0 ? depth : p === ".." ? depth - 1 : p === "." || p === "" ? depth : depth + 1), 0) < 0) {
      bad(ERRORS.MEDIA_OUTSIDE, `${label} '${value}' is not a path inside the repo: copy the file in and name it from the repo root`, id);
    } else if (typeof exists === "function" && !exists(posix)) bad(ERRORS.MEDIA_MISSING, `${label} '${value}' is not in the repo`, id);
    else if (text(mediaDir) && list(deck.targets).includes("web") && !tidy(posix).startsWith(`${tidy(mediaDir)}/`)) {
      note(NOTES.MEDIA_UNSERVED, `${label} '${value}' is not under ${tidy(mediaDir)}/: the studio serves a deck's media from there only, so the web deck will not show it. Copy the file in and name it from the repo's root`, id);
    }
  }

  // ---- the look: shape, and no raw colour in a pinned repo ----
  if (final && deck.look !== undefined) {
    const look = deck.look;
    if (!isObject(look)) shape("look is not an object");
    else {
      closed(look, KEYS.look, "look");
      if (look.scale !== undefined && !(isNumber(look.scale) && look.scale > 0)) shape(`look.scale is ${show(look.scale)}: a number above 0`);
      if (look.shape !== undefined) oneOf(look.shape, "look.shape", SHAPES);
      if (look.titleSlide !== undefined) oneOf(look.titleSlide, "look.titleSlide", TITLE_SLIDES);
      if (look.motion !== undefined) oneOf(look.motion, "look.motion", MOTIONS);
      if (look.family !== undefined) oneOf(look.family, "look.family", FAMILIES);
      if (look.ground !== undefined) oneOf(look.ground, "look.ground", GROUNDS);
      if (look.titling !== undefined) oneOf(look.titling, "look.titling", TITLINGS);
      if (look.mark !== undefined) oneOf(look.mark, "look.mark", MARKS);
      bool(look.dark, "look.dark");
      const roles = look.roles;
      if (roles !== undefined && !isObject(roles)) shape("look.roles is not an object of role names");
      const literal = [];
      for (const [role, value] of Object.entries(isObject(roles) ? roles : {})) {
        if (!ROLES.includes(role)) shape(`look.roles: '${role}' is not one of ${ROLES.join(", ")}`);
        if (isObject(value)) {
          closed(value, ["token"], `look.roles.${role}`);
          if (typeof value.token !== "string" || !TOKEN.test(value.token)) shape(`look.roles.${role}: token ${show(value.token)} is not a custom property, --name`);
        } else if (text(value)) literal.push({ path: `look.roles.${role}`, text: value });
        else shape(`look.roles.${role} is ${show(value)}: a literal, or { "token": "--name" }`);
      }
      if (pinProblem) note(NOTES.PIN, `the colour rule did not run: ${pinProblem}`);
      else if (isObject(pin) && literal.length) {
        const found = designCheck(literal, { ...pin, banned: { ...(isObject(pin.banned) ? pin.banned : {}), values: ["color"] } }, { allow: [], full: false }).findings;
        for (const f of found.filter((x) => x.rule === "color")) bad(ERRORS.COLOUR, `${f.file} is the raw colour ${f.text}: this repo is pinned to ${pin.system ?? "a design system"}, so a role names one of its tokens, { "token": "--name" }`);
      }
    }
  }

  // ---- a pinned repo: what the system gives the look, said so no role is on a fallback unseen ----
  if (final) for (const line of list(systemNotes)) if (text(line)) note(NOTES.SYSTEM, line);

  // ---- coverage both ways, through the shared checker ----
  if (planOk) {
    const cover = coverage(plan, read.units, { omits: read.omits });
    for (const beat of cover.unserved) bad(ERRORS.UNSERVED, `beat '${beat}' is served by no slide: cite it, or leave it out in omits with a why`);
    for (const slide of cover.idle) bad(ERRORS.IDLE, `cites no beat and carries no frame: cite the beat it serves (only a title or section slide carries frame)`, slide);
    for (const { unit, beat } of cover.unknown) bad(ERRORS.UNKNOWN, `cites '${beat}', which is not a beat of the plan`, unit);
    for (const { unit, beat } of cover.retired) bad(ERRORS.RETIRED, `cites '${beat}', a beat the plan retired`, unit);
    const why = { "no-reason": "says no why", served: "is served by a slide", unknown: "is not a beat of the plan", retired: "is a retired beat", twice: "is left out twice" };
    for (const omit of cover.badOmits) bad(ERRORS.OMIT, `omits '${omit.beat}', which ${own(why, omit.problem) ?? omit.problem}`);
    if (cover.proposed.length) note(NOTES.PROPOSED, `${count(cover.proposed.length, "served beat")} still proposed: ${cover.proposed.join(", ")}`);
    const timed = slides.filter((s) => !s.appendix && isNumber(s.seconds)).reduce((sum, s) => sum + s.seconds, 0);
    const cap = isObject(plan.contract?.limits) ? plan.contract.limits : {};
    const capSeconds = [cap.seconds, isNumber(cap.minutes) ? cap.minutes * 60 : undefined].filter(isNumber);
    if (capSeconds.length && timed > Math.min(...capSeconds)) note(NOTES.PLAN_LIMIT, `the slides take ${timed} seconds and the plan's contract allows ${Math.min(...capSeconds)}`);
    const presented = slides.filter((s) => !s.appendix).length;
    if (isNumber(cap.slides) && presented > cap.slides) note(NOTES.PLAN_LIMIT, `${count(presented, "slide")} and the plan's contract allows ${cap.slides}`);
  }

  // ---- the order, the caps and the clock ----
  const main = slides.filter((s) => !s.appendix);
  if (main.length) {
    if (main[0].treatment !== "title") bad(ERRORS.FIRST, `the first slide is ${show(main[0].treatment)}, not a title slide`, text(main[0].id) ? main[0].id : undefined);
    const last = main.at(-1);
    if (last.treatment !== "close") bad(ERRORS.LAST, `the last slide before the appendix is ${show(last.treatment)}, not a close slide`, text(last.id) ? last.id : undefined);
    else if (!list(last.beats).length) bad(ERRORS.CLOSE_BEAT, "the close slide cites no beat: it lands on one", text(last.id) ? last.id : undefined);
  } else bad(ERRORS.SHAPE, "the deck has no slides");
  const titled = new Map();
  for (const slide of slides) {
    if (!text(slide.title)) continue;
    const key = labelOf(slide.title);
    if (titled.has(key)) bad(ERRORS.TITLE_TWICE, `title "${slide.title}" is the title of slide '${titled.get(key)}' too: each slide makes its own point`, slide.id);
    else titled.set(key, slide.id);
  }
  const showcase = slides.filter((s) => s.tier === "showcase");
  if (showcase.length > LIMITS.showcase) bad(ERRORS.SHOWCASE, `${showcase.length} showcase slides (${showcase.map((s) => s.id).join(", ")}): at most ${LIMITS.showcase}`);
  if (live && isNumber(deck.minutes) && deck.minutes > 0) {
    const sum = main.filter((s) => isNumber(s.seconds)).reduce((total, s) => total + s.seconds, 0);
    const room = Math.floor(deck.minutes * 60 * LIMITS.slot);
    if (sum > room) bad(ERRORS.TIME, `the slides take ${sum} seconds and a ${deck.minutes}-minute slot leaves ${room} (${Math.round(LIMITS.slot * 100)} percent): cut, or mark slides cuttable and move them to the appendix`);
  }
  if (deck.path === "light" && main.length > LIMITS.light) bad(ERRORS.LIGHT, `a light deck of ${main.length} slides: it holds at most ${LIMITS.light}, or it takes the full path`);
  const content = main.filter((s) => isContent(s) && TIERS.includes(s.tier));
  if (content.length >= LIMITS.tierFrom) {
    const off = Object.entries(LIMITS.tierMix).filter(([tier, share]) => Math.abs(content.filter((s) => s.tier === tier).length / content.length - share) > LIMITS.tierSlack);
    if (off.length) note(NOTES.TIER_MIX, `the tiers run ${TIERS.map((t) => `${content.filter((s) => s.tier === t).length} ${t}`).join(", ")}: a deck aims at about ${Object.entries(LIMITS.tierMix).map(([t, s]) => `${Math.round(s * 100)} percent ${t}`).join(", ")}`);
  }

  // ---- nothing moves: a deck with a mechanism to show and no figure or clip to show it ----
  const moves = (s) => ["figure", "clip"].includes(s.treatment) || (final && list(s.blocks).some((block) => isObject(block) && ["figure", "clip"].includes(block.kind)));
  if (main.filter(isContent).length >= LIMITS.figureFrom && !slides.some(moves)) {
    const fnsOf = (s) => list(s.beats).map((b) => beatsById.get(b)?.function).filter((fn) => MECHANISM.includes(fn));
    const asked = main.filter((s) => isContent(s) && fnsOf(s).length);
    if (asked.length) note(NOTES.FIGURE_NONE, `no slide is a figure or a clip, and ${asked.map((s) => s.id).join(", ")} ${asked.length === 1 ? "serves" : "serve"} ${[...new Set(asked.flatMap(fnsOf))].join(", ")} beats: where a beat is a mechanism, a process or a change, ask whether a figure the speaker steps through would show what its words cannot`);
  }

  // ---- drift: the beats the deck was bound to ----
  if (planOk) {
    const now = boundOf(plan);
    if (deck.bound === undefined) note(NOTES.UNBOUND, "the deck is bound to no beat: run check --rebind once the slides are read against the plan");
    else if (!isObject(deck.bound)) shape("bound is not an object of beat ids and seals");
    else {
      for (const [beat, seal] of Object.entries(deck.bound)) {
        if (typeof seal !== "string" || !HEX12.test(seal)) { shape(`bound.${beat} is ${show(seal)}, not a 12-character seal`); continue; }
        if (!Object.hasOwn(now, beat)) note(NOTES.BOUND_GONE, `the deck is bound to beat '${beat}', which the plan no longer has`);
        else if (now[beat] !== seal) note(NOTES.BOUND_CHANGED, `beat '${beat}' changed since the deck was bound to it: read its slides again, then run check --rebind`);
      }
      for (const beat of Object.keys(now)) if (!Object.hasOwn(deck.bound, beat)) note(NOTES.BOUND_NEW, `beat '${beat}' is new since the deck was bound: read it against the slides, then run check --rebind`);
    }
  }
  return done();
}

/** One line per finding, the way the CLI prints them. */
export const findingLine = (kind, f) => `${kind}: ${f.code}: ${f.message}`;

/**
 * A new deck over a plan: a title slide and one stub slide per beat, the last
 * beat's being the close (a deck ends on its ask or its point, so no beat is
 * cited by two stubs). That is beats + 1 slides. Only the last is a close: a
 * beat before it whose function suggests a close first (a call that a reward
 * follows) takes its next suggestion. Titles start as the beat's summary; the
 * rest is left for the words-only stop.
 * @param {object} plan The parsed plan.
 * @param {{ name: string, light?: boolean, targets?: string[], delivery?: string, minutes?: number | null, aspect?: string }} options
 */
export function newDeck(plan, { name, light = false, targets = ["web"], delivery = "live", minutes = null, aspect = "16:9" }) {
  const beats = list(plan.beats).filter((b) => isObject(b) && typeof b.id === "string");
  const ids = new Set(beats.map((b) => b.id));
  const free = (id) => { let out = id, n = 2; while (ids.has(out)) out = `${id}-${n++}`; ids.add(out); return out; };
  const slide = (fields) => ({ ...fields, tier: "standard", seconds: 0, notes: { seen: "", said: "" }, state: "planned" });
  const slides = [
    slide({ id: free("title"), beats: [], frame: "title", title: text(plan.title) ? plan.title : name, treatment: "title" }),
    ...beats.map((b, i) => slide({
      id: b.id, beats: [b.id], title: typeof b.summary === "string" ? b.summary.replace(/\.$/, "") : "",
      treatment: i === beats.length - 1 ? "close" : list(own(SUGGESTED, b.function)).find((t) => t !== "close") ?? "statement",
    })),
  ];
  // An even share of the room the clock leaves, in whole seconds; a minute a slide when there is no clock.
  const each = isNumber(minutes) && minutes > 0 ? Math.max(1, Math.floor((minutes * 60 * (LIMITS.slot - 0.05)) / slides.length)) : 60;
  for (const s of slides) s.seconds = each;
  const deck = { schema: 1, plan: plan.name, medium: "deck", name, path: light ? "light" : "full", status: "outline", targets, delivery, aspect };
  if (isNumber(minutes)) deck.minutes = minutes;
  return Object.assign(deck, { omits: [], bound: boundOf(plan), slides });
}

/**
 * Which beats to put on one slide when a title and a stub per beat would pass
 * the slide limit of the plan's contract: pairs of neighbouring beat ids, as
 * many as the deck is over by, no beat in two. The pair that lands the close
 * comes first (the last two beats, when both could close a deck), then
 * neighbours that do the same work, from the end, then whatever neighbours
 * are left, from the end. Fewer pairs than asked when the beats run out; none
 * within the limit.
 * @param {object} plan The parsed plan.
 * @param {number | undefined} limit contract.limits.slides
 * @returns {string[][]}
 */
export function foldSuggestions(plan, limit) {
  const beats = list(plan?.beats).filter((b) => isObject(b) && typeof b.id === "string");
  if (!isNumber(limit)) return [];
  const over = beats.length + 1 - limit;
  if (over <= 0) return [];
  const closes = (b) => list(own(SUGGESTED, b.function)).includes("close");
  const pairs = [], used = new Set();
  const take = (i) => {
    if (pairs.length >= over || i < 0 || i + 1 >= beats.length || used.has(i) || used.has(i + 1)) return;
    used.add(i); used.add(i + 1);
    pairs.push([beats[i].id, beats[i + 1].id]);
  };
  const end = beats.length - 2;
  if (end >= 0 && closes(beats[end]) && closes(beats[end + 1])) take(end);
  for (let i = end; i >= 0; i--) if (typeof beats[i].function === "string" && beats[i].function === beats[i + 1].function) take(i);
  for (let i = end; i >= 0; i--) take(i);
  return pairs;
}

/** The words-only plan, one row per slide: number, title, treatment, tier, seconds, seen, said. */
export function planRows(deck) {
  return list(deck?.slides).filter(isObject).map((s, i) => ({
    n: i + 1, id: s.id ?? null, title: s.title ?? "", treatment: s.treatment ?? "", tier: s.tier ?? "",
    seconds: isNumber(s.seconds) ? s.seconds : null, seen: s.notes?.seen ?? "", said: s.notes?.said ?? "", appendix: s.appendix === true,
  }));
}

/** The ghost deck: numbered titles of the slides before the appendix, and nothing else. */
export function ghostTitles(deck) {
  return list(deck?.slides).filter((s) => isObject(s) && !s.appendix).map((s, i) => `${i + 1}. ${typeof s.title === "string" ? s.title : ""}`).join("\n") + "\n";
}
