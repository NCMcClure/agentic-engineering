#!/usr/bin/env node
// Check a narrative plan and the files that cite it. A plan is
// `.agents/narrative/<name>/plan.json`: who a piece is for and what it says
// (the contract), the facts it asserts (claims), and its beats in telling
// order, each with an id that never changes. A deck, a shot list, a cut, a
// storyboard, a scene list or a prose draft then cites those ids, and this
// file says whether every beat is served and every unit serves one.
//
// Three things are checked, and nothing else:
//
//   shape     Schema 1 is closed: a key it does not name is an error that
//             lists the keys it does. The numbers are LIMITS. The five
//             structures, their functions and their throughlines are
//             STRUCTURES; a structure's rules about the order and count of
//             beats are warnings while the plan is a draft and errors once it
//             is accepted.
//   states    A model writes `candidate`, `draft` and `proposed`. Only the
//             accept command writes `accepted`, and it stamps a seal,
//             `YYYY-MM-DD:<12 hex>`: the date and a hash of the record's
//             structure fields. An accepted record with no seal was marked by
//             hand; one whose hash no longer matches changed since, and
//             nothing sets it back: the person is shown the change, and after
//             their yes accept seals it again. A seal shows a change, it does
//             not prove anyone said yes.
//   coverage  Both ways: a beat no unit cites, a unit that cites no beat and
//             carries no `frame`, a citation of an id the plan never had, and
//             one of an id it retired.
//
// It never judges whether the story is good. A pass is one of two fixed
// sentences, PASS_SHAPE or PASS_COVERAGE, and they say shape and coverage.
// The coverage one is said only when every beat is served, or left out with a
// reason.
//
// What a seal covers. Contract: every key but `state`, `seal` and `setting`.
// Beat: `id`, `function`, `throughline`, `signpost`, `summary`, `claims`, and
// the text of each claim it cites. Plan: `scale`, `structure`, `storyform`,
// the order of the beat ids, `retired`, the id of the picked storyline, and
// the hash in the contract's own seal (so a contract accepted again leaves the
// plan to be accepted again). So `telling`, `setting`, a claim's `source`, a
// beat's `share` and a storyline's own words change freely under a seal.
//
// A full plan is accepted on one picked storyline, of one to three offered; a
// light plan needs none.
//
// What a medium file owes: `"schema": 1`, `"plan": "<the plan's name>"`, and
// one top-level list of units, each with an `id` and `beats` (a unit that
// serves no beat carries `frame`, a word such as title, divider, end-card).
// `seconds` on a unit is summed against the contract's limit; `omits`, a list
// of { beat, why }, leaves a beat out on purpose. A prose draft cites beats
// with one comment line per section, `<!-- beat: a, b -->` or
// `<!-- frame: sign-off -->`; frontmatter and the H1 need none. A comment line
// that opens on beat or frame and is not that form is a malformed marker:
// cover fails it by line, and clean takes it out with the rest.
//
// CLI:
//   node narrative-plan.mjs skeleton [--light] [--structure <id>]
//   node narrative-plan.mjs check  <plan> [--ready] [--require-sources] [--repo <dir>]
//   node narrative-plan.mjs cover  <plan> <medium.json | draft.md> [--key <list>] [--cited-only]
//   node narrative-plan.mjs accept <plan> <contract | storyline:<id> | beat:<id> | beats | plan>... [--on <YYYY-MM-DD>]
//   node narrative-plan.mjs clean  <draft.md> [--skim] [--out <file>]
//
//   <plan> is the plan's folder or its plan.json. Every command takes --help
//   and --json. Stdout is `error:`, `warning:` and `note:` lines; the last
//   line of a pass is the fixed sentence, and of a failure `<file>: N error(s)`.
//   With --json it is one object: { ok, pass, errors, warnings, notes, states }.
//   Exit 0 passed or done; 1 a check found something, a file is not JSON, or
//   an accept was refused; 2 usage, or a path that cannot be read. A cover
//   run with --cited-only that leaves beats unserved ends on the shape sentence.
//
// As a module: the functions below take parsed values and return findings.
// Only readPlan and main read files, checkPlan only when given a repo, and
// only main writes one. Node 22 stdlib only.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** The whole of what a passing check says. Neither sentence calls a plan good. */
export const PASS_SHAPE = "Narrative plan shape check passed.";
export const PASS_COVERAGE = "Narrative plan shape and beat coverage checks passed.";
/** A claim's source while nobody has found one: a note, and an error when sources are required. */
export const NEEDS_SOURCE = "needs-source";

const deepFreeze = (value) => {
  if (value && typeof value === "object") { Object.values(value).forEach(deepFreeze); Object.freeze(value); }
  return value;
};

/** A plan's status: storylines offered and none picked, being drafted, accepted. */
export const STATUSES = deepFreeze(["candidate", "draft", "accepted"]);
/** A contract's or a beat's state. */
export const STATES = deepFreeze(["proposed", "accepted"]);
export const SCALES = deepFreeze(["light", "full"]);
export const KINDS = deepFreeze(["pitch", "memo", "update", "talk", "data-story", "copy", "script", "fiction", "other"]);
export const CONTEXTS = deepFreeze(["read-alone", "presented-live", "watched", "heard"]);

/**
 * The structures a plan can take. `functions` is what a beat's `function` may
 * be. A throughline structure also has `throughlines`, each name with its
 * signposts in order (function names, or the numbers 1 to 4), and `storyform`:
 * the keys the plan's storyform `needs` and the ones it `takes`.
 */
export const STRUCTURES = deepFreeze({
  "answer-first": { functions: ["answer", "context", "support", "evidence", "risk", "ask"] },
  contrast: { functions: ["what-is", "what-could-be", "call", "reward"] },
  explainer: { functions: ["hook", "misconception", "build", "aha", "apply", "recap"] },
  "two-throughline": {
    functions: ["setup", "explore", "reveal", "proof", "status-quo", "provocation", "new-model", "agency"],
    throughlines: { topic: ["setup", "explore", "reveal", "proof"], audience: ["status-quo", "provocation", "new-model", "agency"] },
    storyform: { needs: ["outcome", "resolve"], takes: ["voice"] },
  },
  "four-throughline": {
    functions: ["signpost"],
    throughlines: { overall: [1, 2, 3, 4], main: [1, 2, 3, 4], influence: [1, 2, 3, 4], relationship: [1, 2, 3, 4] },
    storyform: { needs: ["throughlines", "resolve", "outcome", "judgment"], takes: ["driver", "limit"] },
  },
});

/** Lengths are characters; a pair is a least and a most. */
export const LIMITS = deepFreeze({
  name: 40, title: 80, id: 32,
  contract: 240, message: 160, setting: 240, note: 240,
  storylines: [1, 3], premise: 300, spine: [3, 9], spineLine: 140, differs: 160,
  beats: { light: [1, 6], full: [3, 32] }, summary: 140, telling: 400,
  claim: 240, storyform: 240, who: 80,
  // answer-first: the support beats a plan needs; two-throughline: beats in a row on one throughline before a warning.
  support: { light: 1, full: 2 }, run: 3,
});

/** The command line: each command's usage line, what it does, and its own flags (every one also takes --help and --json). */
export const COMMANDS = deepFreeze({
  skeleton: {
    usage: "skeleton [--light] [--structure <id>]",
    what: "print an empty plan to fill in",
    flags: { light: "bool", structure: "string" },
    help: "Prints a plan with every field there and empty. A full plan with no --structure\nstarts as a candidate: two storylines to write, and no beats until one is picked.\nWith --structure it is a draft that still needs its storyline: a full plan is\naccepted on one picked. --light, with no --structure, is answer-first and needs none.",
  },
  check: {
    usage: "check <plan> [--ready] [--require-sources] [--repo <dir>]",
    what: "check a plan's shape, its states and its seals",
    flags: { ready: "bool", "require-sources": "bool", repo: "string" },
    help: "  --ready             also fail a plan that is not accepted, naming what is still proposed\n  --require-sources   a claim marked needs-source is an error, not a note\n  --repo <dir>        resolve each path:line source there: the file exists and has that line",
  },
  cover: {
    usage: "cover <plan> <medium.json | draft.md> [--key <list>] [--cited-only]",
    what: "check the plan, then that a medium file or a draft serves its beats, both ways",
    flags: { key: "string", "cited-only": "bool" },
    help: "  --key <list>    the top-level list that holds the units, when more than one could\n  --cited-only    a beat nothing serves yet is a note, and the run then ends on the shape\n                  sentence, not the coverage one; a citation of no beat still fails",
  },
  accept: {
    usage: "accept <plan> <contract | storyline:<id> | beat:<id> | beats | plan>... [--on <YYYY-MM-DD>]",
    what: "mark records accepted and seal them, after the person's yes",
    flags: { on: "string" },
    help: "Targets are taken in order. contract is refused while the check has an error in the\ncontract. plan accepts every proposed beat and seals the plan; it is refused while\nthe check has errors, the contract is proposed, or a full plan has no picked\nstoryline, so the light path is: accept <plan> contract plan. A record that changed\nsince its seal is sealed again, and the line says so: run it only after the person\nhas seen the change and said yes. A refusal writes nothing.\n\n  --on <YYYY-MM-DD>   the date to stamp, today when left out",
  },
  clean: {
    usage: "clean <draft.md> [--skim] [--out <file>]",
    what: "print a draft without its beat markers",
    flags: { skim: "bool", out: "string" },
    help: "  --skim         only the headings and each paragraph's first sentence\n  --out <file>   write it there, and never over the draft",
  },
});

const USAGE = `usage: node narrative-plan.mjs <command> [options]    (every command takes --help and --json)

${Object.values(COMMANDS).map((c) => `  ${c.usage}\n      ${c.what}`).join("\n")}

<plan> is the plan's folder or its plan.json.
Exit codes: 0 passed or done; 1 a check found something, a file is not JSON, or an accept was refused; 2 usage, or a path that cannot be read.`;

const KEYS = deepFreeze({
  plan: ["schema", "name", "title", "kind", "scale", "structure", "status", "seal", "contract", "storylines", "storyform", "beats", "claims", "retired"],
  contract: ["audience", "intent", "change", "afterlife", "message", "context", "setting", "limits", "state", "seal"],
  limits: ["words", "pages", "slides", "minutes", "seconds", "note"],
  storyline: ["id", "structure", "premise", "spine", "differs", "state"],
  beat: ["id", "function", "throughline", "signpost", "summary", "telling", "claims", "share", "state", "seal"],
  claim: ["id", "text", "source"],
  throughline: ["id", "summary", "who"],
});
const NAMES = Object.keys(STRUCTURES);
const STORYLINE_STATES = ["proposed", "picked", "dropped"];
const NUMERIC_LIMITS = KEYS.limits.filter((key) => key !== "note");
const TWO_NEEDS = ["setup", "reveal", "status-quo", "agency"];
const SOURCE_FORMS = "path:line, an https:// URL, 'stated: <who>, <when>'";
const TARGETS = "contract, storyline:<id>, beat:<id>, beats, plan";
const TARGET = /^(?:contract|beats|plan|storyline:.+|beat:.+)$/;
const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const SEAL = /^(\d{4}-\d{2}-\d{2}):([0-9a-f]{12})$/;
const MARKER = /^\s*<!--\s*(beats?|frame)\s*:\s*(.*?)\s*-->\s*$/;
// A comment line that opens on beat or frame in any case: a marker, or an attempt at one.
const MARKER_LIKE = /^\s*<!--\s*(?:beats?|frame)\b/i;
const FENCE = /^\s*(`{3,}|~{3,})/;
// Where a sentence ends: its punctuation, any closing quote or bracket, then (looked for,
// not taken) whitespace, any opening quote or bracket, and an uppercase letter.
const SENTENCE_END = /[.!?]["'\u201d\u2019)\]]*(?=\s+["'\u201c\u2018(\[]*\p{Lu})/gu;
// Text that ends inside a dotted abbreviation (p.m, e.g, U.S): the full stop after it ends no sentence.
const DOTTED = /(?:^|[^\p{L}\p{N}.])(?:\p{L}\.)+\p{L}$/u;
const LIST_ITEM = /^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNumber = (v) => typeof v === "number" && Number.isFinite(v);
const text = (v) => typeof v === "string" && v.trim() !== "";
const list = (v) => (Array.isArray(v) ? v : []);
const show = (v) => (v === undefined ? "undefined" : JSON.stringify(v));
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const quoted = (records) => records.map((r) => `'${r.id}'`).join(", ");
/**
 * Where the first sentence of `s` ends, as an index just past it, or -1 when no
 * other sentence follows. "Dec. 15", "vs. $500" and "12 p.m. Friday" end none;
 * a title before a name ("Dr. Shah") still reads as an ending.
 */
function sentenceEnd(s) {
  for (const m of s.matchAll(SENTENCE_END)) {
    if (m[0][0] === "." && DOTTED.test(s.slice(0, m.index))) continue;
    return m.index + m[0].length;
  }
  return -1;
}
const oneSentence = (s) => sentenceEnd(s.trim()) === -1;
const cites = (beat) => list(beat.claims).length > 0;
const structureOf = (plan) => (typeof plan?.structure === "string" && Object.hasOwn(STRUCTURES, plan.structure) ? plan.structure : null);

/** What ends a run early: `code` is the exit code, 1 for a file that is not JSON and 2 for usage or a path that cannot be read. */
class PlanError extends Error {
  constructor(message, code = 2, file = null) {
    super(message);
    this.name = "PlanError";
    this.code = code;
    this.file = file;
  }
}

// ---- seals ---------------------------------------------------------------

/** One spelling of a value whatever order its keys were written in. */
const canonical = (v) => {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (isObject(v)) return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
};

/**
 * The hash a seal carries: twelve hex characters over a record's structure fields.
 * @param {"contract" | "beat" | "plan"} kind
 * @param {object} record The contract, the beat, or the plan itself.
 * @param {object} [plan] The plan the record sits in: a beat's seal reads the text of the claims it cites.
 */
export function sealOf(kind, record, plan = record) {
  let body;
  if (kind === "contract") {
    const { state: _state, seal: _seal, setting: _setting, ...rest } = isObject(record) ? record : {};
    body = rest;
  } else if (kind === "beat") {
    const said = new Map(list(plan?.claims).filter(isObject).map((claim) => [claim.id, claim.text]));
    const claims = Object.fromEntries(list(record?.claims).filter((id) => typeof id === "string").map((id) => [id, said.get(id) ?? null]));
    body = { id: record?.id, function: record?.function, throughline: record?.throughline, signpost: record?.signpost, summary: record?.summary, claims };
  } else if (kind === "plan") {
    body = {
      scale: record?.scale, structure: record?.structure, storyform: record?.storyform,
      beats: list(record?.beats).map((beat) => beat?.id ?? null), retired: [...list(record?.retired)].sort(),
      // The pick the person made, and the contract as they last accepted it (the hash its seal carries).
      storyline: list(record?.storylines).find((line) => line?.state === "picked")?.id ?? null,
      contract: SEAL.exec(typeof record?.contract?.seal === "string" ? record.contract.seal : "")?.[2] ?? null,
    };
  } else throw new TypeError(`sealOf: kind ${show(kind)} is not contract, beat, or plan`);
  return crypto.createHash("sha256").update(`narrative-plan/1/${kind}\n${canonical(body)}`).digest("hex").slice(0, 12);
}

/** Does this record carry a seal that still matches it? */
const sealHolds = (kind, record, plan) => SEAL.exec(typeof record.seal === "string" ? record.seal : "")?.[2] === sealOf(kind, record, plan);
/** The date on an accepted record's seal when the record changed since, or null. */
function changedSince(kind, record, plan) {
  const m = SEAL.exec(typeof record.seal === "string" ? record.seal : "");
  return m && (kind === "plan" ? record.status : record.state) === "accepted" && m[2] !== sealOf(kind, record, plan) ? m[1] : null;
}

// ---- shape -----------------------------------------------------------------

/** A claim's source that is not needs-source: a complaint, or null. With a repo, a path:line has to be there. */
function sourceProblem(source, repo) {
  if (/^https:\/\/\S+$/.test(source) && URL.canParse(source)) return null;
  if (source.startsWith("stated:")) return /^stated:\s*[^\s,][^,]*,\s*\S/.test(source) ? null : `source ${show(source)} does not say who and when: 'stated: <who>, <when>'`;
  const m = /^(.+):([1-9]\d*)$/.exec(source);
  if (!m || m[1].includes("://")) return `source ${show(source)} is none of ${SOURCE_FORMS}, ${NEEDS_SOURCE}`;
  if (repo === null) return null;
  const root = path.resolve(repo), file = path.resolve(root, m[1]), inside = path.relative(root, file);
  if (inside.startsWith("..") || path.isAbsolute(inside)) return `source '${source}' is outside the repo`;
  let body;
  try { body = fs.readFileSync(file, "utf8"); } catch { return `source '${source}': no such file in the repo`; }
  const lines = body === "" ? 0 : body.split("\n").length - (body.endsWith("\n") ? 1 : 0);
  return Number(m[2]) <= lines ? null : `source '${source}' is past the end: the file has ${count(lines, "line")}`;
}

/** Each structure's rules about the order and count of its beats: sentences, one per rule broken. */
const RULES = {
  "answer-first"(beats, { light }) {
    const out = [], of = (fn) => beats.filter((b) => b.function === fn);
    const answers = of("answer"), support = of("support"), asks = of("ask");
    if (!answers.length) out.push("no answer beat: an answer-first piece opens on its one answer");
    else {
      if (beats[0].function !== "answer") out.push(`the first beat, '${beats[0].id}', is not the answer: an answer-first piece opens on it`);
      if (answers.length > 1) out.push(`${answers.length} answer beats (${quoted(answers)}): one, and it comes first`);
    }
    // A light plan of one beat is the answer alone: one short clip is one beat.
    const least = light ? Math.min(LIMITS.support.light, beats.length - 1) : LIMITS.support.full;
    if (support.length < least) out.push(`${count(support.length, "support beat")}: a ${light ? "light" : "full"} answer-first plan has at least ${least}`);
    for (const beat of of("evidence")) if (!cites(beat)) out.push(`evidence beat '${beat.id}' cites no claim`);
    if (asks.length > 1) out.push(`${asks.length} ask beats (${quoted(asks)}): at most one`);
    return out;
  },
  contrast(beats) {
    const out = [], of = (fn) => beats.filter((b) => b.function === fn);
    const calls = of("call"), rewards = of("reward"), lastIs = beats.findLastIndex((b) => b.function === "what-is");
    if (beats[0].function !== "what-is") out.push(`the first beat, '${beats[0].id}', is not a what-is: a contrast piece opens on what is`);
    for (const beat of of("what-is")) if (!cites(beat)) out.push(`what-is beat '${beat.id}' cites no claim`);
    if (calls.length !== 1) out.push(`${count(calls.length, "call beat")}: a contrast piece has one, after the last what-is`);
    else if (beats.indexOf(calls[0]) < lastIs) out.push(`what-is beat '${beats[lastIs].id}' comes after the call, '${calls[0].id}': the call follows the last what-is`);
    if (rewards.length > 1) out.push(`${rewards.length} reward beats (${quoted(rewards)}): at most one, and it comes last`);
    else if (rewards.length && beats.at(-1) !== rewards[0]) out.push(`the reward, '${rewards[0].id}', is not the last beat`);
    return out;
  },
  explainer(beats) {
    const out = [], ahas = beats.filter((b) => b.function === "aha"), build = beats.findIndex((b) => b.function === "build");
    if (ahas.length !== 1) out.push(`${count(ahas.length, "aha beat")}: an explainer has exactly one`);
    else if (build === -1 || build > beats.indexOf(ahas[0])) out.push(`no build beat before the aha, '${ahas[0].id}': the aha lands on what was built`);
    if (build !== -1 && !beats.slice(0, build).some((b) => b.function === "misconception")) out.push(`no misconception beat before the first build, '${beats[build].id}'`);
    return out;
  },
  "two-throughline"(beats, { warn }) {
    const out = [], lines = STRUCTURES["two-throughline"].throughlines;
    for (const [name, order] of Object.entries(lines)) {
      const on = beats.filter((b) => b.throughline === name && order.includes(b.function));
      if (!on.length) { out.push(`no beat on the ${name} throughline: a two-throughline piece runs both`); continue; }
      on.forEach((beat, i) => {
        if (i && order.indexOf(beat.function) < order.indexOf(on[i - 1].function)) out.push(`beat '${beat.id}' (${beat.function}) comes after '${on[i - 1].id}' (${on[i - 1].function}): the ${name} throughline runs ${order.join(", ")}`);
      });
    }
    for (const fn of TWO_NEEDS) if (!beats.some((b) => b.function === fn)) out.push(`no ${fn} beat: a two-throughline piece has ${TWO_NEEDS.join(", ")}`);
    for (const beat of beats) if (beat.function === "proof" && !cites(beat)) out.push(`proof beat '${beat.id}' cites no claim`);
    for (let i = 1, start = 0; i <= beats.length; i++) {
      if (i < beats.length && beats[i].throughline === beats[start].throughline) continue;
      if (i - start > LIMITS.run) warn(`${i - start} beats in a row on the ${beats[start].throughline} throughline, from '${beats[start].id}': past ${LIMITS.run} the other one goes quiet`);
      start = i;
    }
    return out;
  },
  "four-throughline"(beats, { light }) {
    const out = [];
    for (const [name, signposts] of Object.entries(STRUCTURES["four-throughline"].throughlines)) {
      const has = new Set(beats.filter((b) => b.throughline === name).map((b) => b.signpost));
      if (light && !has.size) { out.push(`the ${name} throughline has no beat: a light plan gives each of the four at least one`); continue; }
      // At light scale only the main throughline is held to signposts: its first and its last.
      const needs = !light ? signposts : name === "main" ? [signposts[0], signposts.at(-1)] : [];
      for (const n of needs) if (!has.has(n)) out.push(`the ${name} throughline has no signpost ${n}${light ? ": a light plan still opens and closes the main one" : ""}`);
    }
    return out;
  },
};

/**
 * Check a parsed plan: its shape, its states and its seals.
 * @param {unknown} plan
 * @param {{ dir?: string | null, repo?: string | null, requireSources?: boolean }} [options]
 *   `dir` is the plan's folder, whose name the plan's has to be; `repo` resolves
 *   each path:line source against a checkout; `requireSources` makes a claim
 *   marked needs-source an error.
 * @returns {{ errors: string[], warnings: string[], notes: string[], counts: object, contract: string[] }} Each a list of
 *   sentences; `contract` is the errors that are the contract's own (its seal aside), which accept holds the contract to.
 */
export function checkPlan(plan, { dir = null, repo = null, requireSources = false } = {}) {
  const errors = [], warnings = [], notes = [];
  const counts = { beats: 0, accepted: 0, proposed: 0, claims: 0, needsSource: 0, storylines: 0, retired: 0 };
  const out = { errors, warnings, notes, counts, contract: [] };
  const bad = (message) => { errors.push(message); };
  if (!isObject(plan)) { bad("the plan is not a JSON object"); return out; }

  const closed = (record, keys, where) => {
    for (const key of Object.keys(record)) if (!keys.includes(key)) bad(`unknown key '${key}' in ${where}: it holds ${keys.join(", ")}`);
  };
  /** A field of words: there (unless optional), not blank, within `max`, one sentence when asked. True when it has words. */
  const words = (value, label, max, { optional = false, sentence = false, hint = "" } = {}) => {
    if (value === undefined && optional) return false;
    if (value !== undefined && typeof value !== "string") { bad(`${label} is ${show(value)}, not text`); return false; }
    if (!text(value)) { bad(optional ? `${label} is empty: say it, or leave the key out` : `${label} is missing${hint}`); return false; }
    if (value.length > max) bad(`${label} is ${value.length} characters, over ${max}`);
    if (sentence && !oneSentence(value)) bad(`${label} is more than one sentence: if it is one, rephrase it so that no full stop is followed by a capital letter (a title such as Dr. reads as an ending)`);
    return true;
  };
  const oneOf = (value, label, options) => { if (!options.includes(value)) bad(`${label} ${show(value)} is not one of ${options.join(", ")}`); };
  /** A list of records, with what is not one reported and dropped. */
  const records = (value, what) => {
    if (value !== undefined && !Array.isArray(value)) bad(`${what}s is not a list`);
    return list(value).filter((item, i) => { if (!isObject(item)) bad(`${what} ${i + 1} is not an object`); return isObject(item); });
  };
  /** The ids of one list that hold: kebab-case, short, used once. */
  const idsOf = (items, what) => {
    const seen = new Set();
    for (const { id } of items) {
      if (!text(id) || !ID.test(id)) bad(`${what} id ${show(id)} is not kebab-case`);
      else if (id.length > LIMITS.id) bad(`${what} id '${id}' is ${id.length} characters, over ${LIMITS.id}`);
      else if (seen.has(id)) bad(`${what} id '${id}' is used twice`);
      else seen.add(id);
    }
    return seen;
  };
  /** A record's seal against its state. `back` is the state a changed record goes back to. */
  const sealed = (kind, record, label, sealLabel, on, back) => {
    if (!on) {
      if (record.seal !== undefined) warnings.push(`${label} is not accepted and still carries a seal: accept writes a new one`);
      return;
    }
    const m = SEAL.exec(typeof record.seal === "string" ? record.seal : "");
    if (record.seal === undefined) bad(`${label} is accepted with no seal (marked by hand): only the accept command writes accepted`);
    else if (!m) bad(`${sealLabel} ${show(record.seal)} is not YYYY-MM-DD:<12 hex>`);
    else if (m[2] !== sealOf(kind, record, plan)) bad(`${label} changed since accepted on ${m[1]}: show the person the change; after their yes run accept on it again, or set it back to ${back}`);
  };

  closed(plan, KEYS.plan, "the plan");
  if (plan.schema !== 1) bad(`schema is ${show(plan.schema)}, expected 1`);
  if (words(plan.name, "name", LIMITS.name, { hint: ": kebab-case, the name of the plan's folder" })) {
    const folder = dir === null ? null : path.basename(path.resolve(dir));
    if (!ID.test(plan.name)) bad(`name ${show(plan.name)} is not kebab-case`);
    else if (folder !== null && folder !== plan.name) bad(`name '${plan.name}' is not its folder's, '${folder}'`);
  }
  words(plan.title, "title", LIMITS.title);
  if (plan.kind !== undefined) oneOf(plan.kind, "kind", KINDS);
  oneOf(plan.scale, "scale", SCALES);
  oneOf(plan.status, "status", STATUSES);
  const light = plan.scale === "light", scale = light ? "light" : "full";
  const candidate = plan.status === "candidate", accepted = plan.status === "accepted";
  const structure = structureOf(plan);
  if (plan.structure === undefined) { if (!candidate) bad(`structure is missing: one of ${NAMES.join(", ")} (only a candidate plan has none)`); }
  else if (!structure) bad(`structure ${show(plan.structure)} is not one of ${NAMES.join(", ")}`);

  // The contract: who it is for, what it says, what should change.
  const contract = plan.contract, beforeContract = errors.length;
  if (!isObject(contract)) bad("contract is missing: who the piece is for, what it says, and what should change");
  else {
    closed(contract, KEYS.contract, "the contract");
    for (const key of ["audience", "intent", "change", "afterlife"]) words(contract[key], `contract.${key}`, LIMITS.contract, { optional: light && key !== "audience" && key !== "change" });
    words(contract.message, "contract.message", LIMITS.message, { sentence: true, hint: ": one sentence, what the piece says" });
    oneOf(contract.context, "contract.context", CONTEXTS);
    words(contract.setting, "contract.setting", LIMITS.setting, { optional: true });
    const limits = contract.limits;
    if (limits === undefined) { if (!light) bad(`contract.limits is missing: a full plan sets at least one of ${NUMERIC_LIMITS.join(", ")}`); }
    else if (!isObject(limits)) bad("contract.limits is not an object");
    else {
      closed(limits, KEYS.limits, "contract.limits");
      for (const key of NUMERIC_LIMITS) if (limits[key] !== undefined && !(isNumber(limits[key]) && limits[key] > 0)) bad(`contract.limits.${key} is ${show(limits[key])}: a number above 0`);
      words(limits.note, "contract.limits.note", LIMITS.note, { optional: true });
      if (!light && !NUMERIC_LIMITS.some((key) => limits[key] !== undefined)) bad(`contract.limits sets no number: a full plan sets at least one of ${NUMERIC_LIMITS.join(", ")}`);
    }
    oneOf(contract.state, "contract.state", STATES);
  }
  out.contract.push(...errors.slice(beforeContract));
  if (isObject(contract)) sealed("contract", contract, "the contract", "the contract's seal", contract.state === "accepted", "proposed");

  // Claims: every fact the piece asserts, and where it comes from.
  const claims = records(plan.claims, "claim");
  const claimIds = idsOf(claims, "claim");
  counts.claims = claims.length;
  for (const claim of claims) {
    const label = `claim '${claim.id}'`;
    closed(claim, KEYS.claim, label);
    words(claim.text, `${label}: text`, LIMITS.claim);
    if (!text(claim.source)) bad(`${label}: source is missing: ${SOURCE_FORMS}, or ${NEEDS_SOURCE}`);
    else if (claim.source === NEEDS_SOURCE) { counts.needsSource += 1; (requireSources ? errors : notes).push(`${label} needs a source`); }
    else { const problem = sourceProblem(claim.source, repo); if (problem) bad(`${label}: ${problem}`); }
  }

  // Ids of cut beats: kept so that none is ever used again.
  const retired = new Set();
  if (plan.retired !== undefined && (!Array.isArray(plan.retired) || plan.retired.some((id) => typeof id !== "string"))) bad("retired is not a list of beat ids");
  for (const id of list(plan.retired).filter((id) => typeof id === "string")) {
    if (retired.has(id)) bad(`retired lists '${id}' twice`);
    retired.add(id);
  }
  counts.retired = retired.size;

  // Storylines: the one to three ways the piece could go, until one is picked. A full plan is accepted on the pick.
  const storylines = records(plan.storylines, "storyline");
  counts.storylines = storylines.length;
  if (plan.storylines === undefined) {
    if (candidate) bad("status is candidate and no storylines are offered: write one to three, or set a structure and the status to draft");
    else if (accepted && !light) bad("no storyline is picked: a full plan is accepted on one picked storyline, so write one to three and run accept storyline:<id> after the person's pick");
  } else {
    const [least, most] = LIMITS.storylines, [few, many] = LIMITS.spine;
    if (storylines.length < least || storylines.length > most) bad(`${count(storylines.length, "storyline")}: offer ${least} to ${most}`);
    idsOf(storylines, "storyline");
    const said = new Map();
    for (const line of storylines) {
      const label = `storyline '${line.id}'`;
      closed(line, KEYS.storyline, label);
      oneOf(line.structure, `${label}: structure`, NAMES);
      words(line.premise, `${label}: premise`, LIMITS.premise);
      if (!Array.isArray(line.spine)) bad(`${label}: spine is missing: ${few} to ${many} lines, the piece in order`);
      else {
        if (line.spine.length < few || line.spine.length > many) bad(`${label}: spine has ${count(line.spine.length, "line")}, and takes ${few} to ${many}`);
        line.spine.forEach((step, i) => words(step, `${label}: spine line ${i + 1}`, LIMITS.spineLine));
      }
      if (words(line.differs, `${label}: differs`, LIMITS.differs)) {
        const key = line.differs.trim().toLowerCase();
        if (said.has(key)) bad(`${label}: differs says what storyline '${said.get(key)}' says: each differs in its own way`);
        else said.set(key, line.id);
      }
      oneOf(line.state, `${label}: state`, STORYLINE_STATES);
    }
    const picked = storylines.filter((line) => line.state === "picked");
    if (picked.length > 1) bad(`${picked.length} storylines are picked (${picked.map((line) => line.id).join(", ")}): one`);
    if (candidate) for (const line of picked) bad(`storyline '${line.id}' is picked: the status is candidate only while none is`);
    else if (!picked.length && STATUSES.includes(plan.status)) bad("no storyline is picked: the status is candidate until one is");
    if (picked.length === 1 && structure && picked[0].structure !== structure) bad(`storyline '${picked[0].id}' is picked and its structure is ${picked[0].structure}; the plan's is ${structure}`);
  }

  // The storyform: how a throughline structure ends, and whose story each line is.
  const lines = structure ? STRUCTURES[structure].throughlines : undefined;
  const form = structure ? STRUCTURES[structure].storyform : undefined;
  if (structure && !form) {
    if (plan.storyform !== undefined) bad(`storyform belongs to the throughline structures, and ${structure} is not one: remove it`);
  } else if (form && !isObject(plan.storyform)) bad(`storyform is missing: the ${structure} structure needs ${form.needs.join(", ")}`);
  else if (form) {
    closed(plan.storyform, [...form.needs, ...form.takes], "storyform");
    for (const key of [...form.needs, ...form.takes]) {
      if (key !== "throughlines") words(plan.storyform[key], `storyform.${key}`, LIMITS.storyform, { optional: form.takes.includes(key) });
    }
    if (form.needs.includes("throughlines")) {
      const names = Object.keys(lines), given = records(plan.storyform.throughlines, "storyform throughline");
      const named = names.filter((name) => given.filter((line) => line.id === name).length === 1);
      if (named.length !== names.length || given.length !== names.length) bad(`storyform.throughlines names ${named.length} of the four: ${names.join(", ")}, each once`);
      for (const line of given) {
        const label = `storyform throughline '${line.id}'`;
        closed(line, KEYS.throughline, label);
        words(line.summary, `${label}: summary`, LIMITS.storyform);
        words(line.who, `${label}: who`, LIMITS.who, { optional: true });
      }
    }
  }

  // Beats, in telling order.
  if (plan.beats === undefined && !candidate) bad("beats is missing: the list of beats, in telling order");
  const beats = records(plan.beats, "beat");
  counts.beats = beats.length;
  const [fewest, most] = LIMITS.beats[scale];
  const told = list(plan.beats).length;
  if (Array.isArray(plan.beats) && !(candidate && !told) && (told < fewest || told > most)) bad(`${count(told, "beat")}: a ${scale} plan has ${fewest} to ${most}`);
  if (beats.length && candidate && plan.structure === undefined) bad("the beats have no structure to take their functions from: pick a storyline first");
  idsOf(beats, "beat");
  const cited = new Set();
  const numbered = lines && typeof Object.values(lines)[0][0] === "number";
  for (const [i, beat] of beats.entries()) {
    const label = text(beat.id) ? `beat '${beat.id}'` : `beat ${i + 1}`;
    closed(beat, KEYS.beat, label);
    if (retired.has(beat.id)) bad(`beat id '${beat.id}' is retired: a cut beat's id is never used again`);
    if (structure) {
      const fns = STRUCTURES[structure].functions;
      if (!fns.includes(beat.function)) bad(`${label}: function ${show(beat.function)} is not one of ${fns.join(", ")} (the ${structure} structure's)`);
      if (!lines) {
        for (const key of ["throughline", "signpost"]) if (beat[key] !== undefined) bad(`${label}: ${key} belongs to the throughline structures, and ${structure} is not one`);
      } else {
        const own = typeof beat.throughline === "string" && Object.hasOwn(lines, beat.throughline) ? lines[beat.throughline] : null;
        if (!own) bad(`${label}: throughline ${show(beat.throughline)} is not one of ${Object.keys(lines).join(", ")}`);
        if (numbered) {
          const signposts = Object.values(lines)[0];
          if (!signposts.includes(beat.signpost)) bad(`${label}: signpost ${show(beat.signpost)} is not a whole number from ${signposts[0]} to ${signposts.at(-1)}`);
        } else if (own && fns.includes(beat.function)) {
          // A function is its throughline's signpost, so a signpost written beside it can only repeat it.
          const at = own.indexOf(beat.function);
          if (at === -1) bad(`${label}: function '${beat.function}' is the ${Object.keys(lines).find((name) => lines[name].includes(beat.function))} throughline's, not the ${beat.throughline} one's`);
          else if (beat.signpost !== undefined && beat.signpost !== at + 1) bad(`${label}: signpost ${show(beat.signpost)} does not match its function, which is signpost ${at + 1} of the ${beat.throughline} throughline`);
        }
      }
    }
    words(beat.summary, `${label}: summary`, LIMITS.summary, { sentence: true });
    words(beat.telling, `${label}: telling`, LIMITS.telling, { optional: true });
    if (beat.claims !== undefined && (!Array.isArray(beat.claims) || beat.claims.some((id) => typeof id !== "string"))) bad(`${label}: claims is not a list of claim ids`);
    else for (const id of list(beat.claims)) { if (claimIds.has(id)) cited.add(id); else bad(`${label}: claim '${id}' is not a claim`); }
    if (beat.share !== undefined && !(isNumber(beat.share) && beat.share > 0 && beat.share <= 1)) bad(`${label}: share ${show(beat.share)} is not a number above 0 and at most 1`);
    oneOf(beat.state, `${label}: state`, STATES);
    sealed("beat", beat, label, `${label}: seal`, beat.state === "accepted", "proposed");
  }
  if (beats.length) for (const id of claimIds) if (!cited.has(id)) warnings.push(`claim '${id}' is cited by no beat`);

  // The structure's own rules: questions while the plan is a draft, errors once it is accepted.
  if (structure && beats.length) (accepted ? errors : warnings).push(...RULES[structure](beats, { light, warn: (message) => warnings.push(message) }));

  // States: an accepted beat needs an accepted contract, and an accepted plan needs both.
  const shut = beats.filter((beat) => beat.state === "accepted"), open = beats.filter((beat) => beat.state !== "accepted");
  counts.accepted = shut.length;
  counts.proposed = open.length;
  const contractAccepted = isObject(contract) && contract.state === "accepted";
  if (shut.length && !contractAccepted) bad(`${count(shut.length, "beat")} accepted under a proposed contract (${quoted(shut)}): an accepted beat needs an accepted contract`);
  if (accepted) {
    if (!contractAccepted) bad("the plan is accepted under a proposed contract");
    if (open.length) bad(`the plan is accepted and ${count(open.length, "beat")} ${open.length === 1 ? "is" : "are"} still proposed (${quoted(open)}): accept ${open.length === 1 ? "it" : "them"}, or set the plan back to draft`);
    if (!light) for (const beat of beats) if (beat.telling === undefined) bad(`beat '${beat.id}' has no telling: an accepted full plan says how every beat is told`);
  }
  sealed("plan", plan, "the plan", "the plan's seal", accepted, "draft");
  return out;
}

// ---- states ----------------------------------------------------------------

/** What stands between a plan's states and accepted, as sentences. */
function stateBlockers(plan) {
  const p = isObject(plan) ? plan : {};
  const proposed = list(p.beats).filter(isObject).filter((beat) => beat.state !== "accepted").map((beat) => beat.id);
  const out = [];
  if (p.status !== "accepted") out.push(`the plan is ${text(p.status) ? p.status : "without a status"}, not accepted`);
  if (p.contract?.state !== "accepted") out.push("the contract is proposed");
  if (proposed.length) out.push(`${count(proposed.length, "beat")} proposed: ${proposed.join(", ")}`);
  if (p.scale !== "light" && !list(p.storylines).some((line) => line?.state === "picked")) out.push("no storyline is picked");
  return out;
}

/**
 * Where a plan stands. `ready` is what `check --ready` passes: the plan is
 * accepted, with its contract and every beat, and the check finds no error.
 * @returns {{ status: string | null, contract: string | null, beats: { accepted: string[], proposed: string[] }, storyline: string | null, ready: boolean, blockers: string[] }}
 */
export function planStates(plan) {
  const p = isObject(plan) ? plan : {};
  const beats = list(p.beats).filter(isObject);
  const blockers = stateBlockers(plan);
  const found = checkPlan(plan).errors.length;
  if (found) blockers.push(`the shape check finds ${count(found, "error")}`);
  return {
    status: p.status ?? null,
    contract: isObject(p.contract) ? p.contract.state ?? null : null,
    beats: { accepted: beats.filter((b) => b.state === "accepted").map((b) => b.id), proposed: beats.filter((b) => b.state !== "accepted").map((b) => b.id) },
    storyline: list(p.storylines).find((line) => line?.state === "picked")?.id ?? null,
    ready: blockers.length === 0,
    blockers,
  };
}

/** Today's date where the person is, YYYY-MM-DD. */
function today() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
/** Is this a date that exists, written YYYY-MM-DD? */
function isDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof value === "string" ? value : "");
  if (!m) return false;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return date.getUTCMonth() === Number(m[2]) - 1 && date.getUTCDate() === Number(m[3]);
}
/** Set a key, and put a new one straight after `after`, so that a seal sits beside its state. */
function put(record, key, value, after) {
  if (Object.hasOwn(record, key) || !Object.hasOwn(record, after)) { record[key] = value; return; }
  const entries = Object.entries(record);
  for (const [k] of entries) delete record[k];
  for (const [k, v] of entries) { record[k] = v; if (k === after) record[key] = value; }
}

/**
 * Mark records accepted and seal them. Pure: the plan given is not touched, and
 * a call that refuses anything returns it as it was, with nothing accepted.
 * Only this writes `accepted`, in the turn after the person's yes.
 *
 * Targets, in order: `contract`; `storyline:<id>` (picked, the others dropped,
 * the plan's structure set); `beat:<id>`; `beats` (every proposed one); `plan`
 * (every proposed beat, then the plan). `contract` is refused while checkPlan
 * finds an error in the contract, each named. A beat needs an accepted contract.
 * `plan` is refused while the contract is proposed or the plan, as it would be
 * once accepted, fails checkPlan (a full plan with no picked storyline does);
 * `contract` listed before it in the same call is accepted first. A record
 * already accepted, whose seal still holds, keeps the seal and the date it has;
 * one that changed since its seal is sealed again, and its line says "accepted
 * again: changed since <date>". No key is dropped, known or not.
 *
 * @param {object} plan
 * @param {string[]} targets
 * @param {{ on?: string, dir?: string | null }} [options] `on` is the date to stamp (today); `dir` the plan's folder, for the name check `plan` runs.
 * @returns {{ plan: object, done: string[], refused: string[] }}
 */
export function accept(plan, targets, { on = today(), dir = null } = {}) {
  const done = [], refused = [];
  if (!isObject(plan)) return { plan, done, refused: ["nothing accepted: the plan is not a JSON object"] };
  if (!isDate(on)) return { plan, done, refused: [`nothing accepted: ${show(on)} is not a date, YYYY-MM-DD`] };
  const work = structuredClone(plan);
  const beats = () => list(work.beats).filter(isObject);
  const stamp = (kind, record) => {
    put(record, "state", "accepted", "id");
    put(record, "seal", `${on}:${sealOf(kind, record, work)}`, "state");
    return record.seal;
  };
  const under = "the contract is still proposed, and an accepted beat needs an accepted contract";
  /** Seal a record and say so: "accepted", or "accepted again" when it changed since the seal it had. */
  const seal = (kind, record, name, more = "") => {
    const since = changedSince(kind, record, work);
    if (kind === "plan") { work.status = "accepted"; put(work, "seal", `${on}:${sealOf("plan", work)}`, "status"); } else stamp(kind, record);
    return since ? `${name} accepted again: changed since ${since},${more ? `${more},` : ""} seal ${record.seal}` : `${name} accepted${more}, seal ${record.seal}`;
  };

  for (const target of list(targets)) {
    if (target === "contract") {
      const contract = work.contract;
      if (!isObject(contract)) refused.push("contract not accepted: the plan has no contract");
      else if (checkPlan(work).contract.length) refused.push(...checkPlan(work).contract.map((error) => `contract not accepted: ${error}`));
      else if (contract.state === "accepted" && sealHolds("contract", contract, work)) done.push(`contract already accepted, seal ${contract.seal}`);
      else done.push(seal("contract", contract, "contract"));
    } else if (typeof target === "string" && target.startsWith("storyline:")) {
      const id = target.slice("storyline:".length), offered = list(work.storylines).filter(isObject);
      const pick = offered.find((line) => line.id === id);
      if (!pick) refused.push(`storyline '${id}' not picked: the plan offers ${offered.length ? offered.map((line) => line.id).join(", ") : "no storylines"}`);
      else if (!Object.hasOwn(STRUCTURES, String(pick.structure))) refused.push(`storyline '${id}' not picked: its structure ${show(pick.structure)} is not one of ${NAMES.join(", ")}`);
      else {
        const dropped = offered.filter((line) => line !== pick);
        for (const line of offered) line.state = line === pick ? "picked" : "dropped";
        put(work, "structure", pick.structure, "scale");
        if (work.status === "candidate") work.status = "draft";
        done.push(`storyline '${id}' picked, structure ${pick.structure}${dropped.length ? `; dropped ${dropped.map((line) => line.id).join(", ")}` : ""}`);
      }
    } else if (typeof target === "string" && target.startsWith("beat:")) {
      const id = target.slice("beat:".length), beat = beats().find((b) => b.id === id);
      if (!beat) refused.push(`beat '${id}' not accepted: the plan has no such beat`);
      else if (work.contract?.state !== "accepted") refused.push(`beat '${id}' not accepted: ${under}`);
      else if (beat.state === "accepted" && sealHolds("beat", beat, work)) done.push(`beat '${id}' already accepted, seal ${beat.seal}`);
      else done.push(seal("beat", beat, `beat '${id}'`));
    } else if (target === "beats") {
      const open = beats().filter((beat) => beat.state !== "accepted");
      if (!open.length) done.push("no beat is proposed");
      else if (work.contract?.state !== "accepted") refused.push(`beats not accepted: ${under}`);
      else { for (const beat of open) stamp("beat", beat); done.push(`${count(open.length, "beat")} accepted`); }
    } else if (target === "plan") {
      if (work.contract?.state !== "accepted") { refused.push("plan not accepted: the contract is still proposed; accept it first, or list contract before plan"); continue; }
      const open = beats().filter((beat) => beat.state !== "accepted");
      const already = work.status === "accepted" && !open.length && sealHolds("plan", work, work);
      for (const beat of open) stamp("beat", beat);
      const said = already ? `plan already accepted, seal ${work.seal}` : seal("plan", work, "plan", ` with ${count(beats().length, "beat")}`);
      const { errors } = checkPlan(work, { dir });
      if (errors.length) refused.push(...errors.map((error) => `plan not accepted: ${error}`));
      else done.push(said);
    } else refused.push(`${typeof target === "string" ? `'${target}'` : show(target)} is not a target: ${TARGETS}`);
  }
  return refused.length ? { plan, done: [], refused } : { plan: work, done, refused };
}

// ---- coverage ----------------------------------------------------------------

/**
 * The units of a medium file (deck.json, shots.json, cut.json, storyboard.json,
 * scenes.json): the one top-level list whose items carry `beats`.
 * @param {unknown} medium The parsed file.
 * @param {{ key?: string | null, plan?: object | string | null }} [options] `key` names the list when
 *   more than one could be it; `plan`, the plan or its name, is what the file's `plan` has to say.
 * @returns {{ key: string | null, units: { id: string, beats: string[], frame: string | null, seconds: number | null }[], omits: { beat: string, why: string }[], problems: string[] }}
 */
export function unitsOf(medium, { key = null, plan = null } = {}) {
  const out = { key, units: [], omits: [], problems: [] };
  const bad = (message) => { out.problems.push(message); };
  if (!isObject(medium)) { bad("the medium file is not a JSON object"); return out; }
  if (medium.schema !== 1) bad(`schema is ${show(medium.schema)}, expected 1`);
  const name = isObject(plan) ? plan.name : plan;
  if (!text(medium.plan)) bad("plan is missing: the name of the narrative plan this file cites");
  else if (text(name) && medium.plan !== name) bad(`this file is for plan '${medium.plan}', not '${name}'`);

  const could = Object.keys(medium).filter((k) => k !== "omits" && Array.isArray(medium[k]) && medium[k].some((unit) => isObject(unit) && Object.hasOwn(unit, "beats")));
  if (key === null) {
    if (could.length === 1) out.key = could[0];
    else bad(could.length ? `${could.length} lists could be the units (${could.join(", ")}): name one with --key` : "no list of units: one top-level list whose items carry id and beats");
  } else if (!Array.isArray(medium[key])) {
    out.key = null;
    bad(`'${key}' is not a list in this file${could.length ? `: the units could be ${could.join(", ")}` : ""}`);
  }

  const seen = new Set();
  list(out.key === null ? [] : medium[out.key]).forEach((unit, i) => {
    if (!isObject(unit)) { bad(`${out.key}[${i}] is not an object`); return; }
    const id = text(unit.id) ? unit.id : `${out.key}[${i}]`, label = `unit '${id}'`;
    if (!text(unit.id)) bad(`${out.key}[${i}] has no id`);
    else if (seen.has(id)) bad(`unit id '${id}' is used twice`);
    seen.add(id);
    const read = { id, beats: [], frame: null, seconds: null };
    if (unit.beats !== undefined) {
      if (!Array.isArray(unit.beats) || unit.beats.some((beat) => typeof beat !== "string")) bad(`${label}: beats is not a list of beat ids`);
      else read.beats = [...new Set(unit.beats)];
    }
    if (unit.frame !== undefined && unit.frame !== null) {
      if (!text(unit.frame) || !ID.test(unit.frame)) bad(`${label}: frame ${show(unit.frame)} is not a word such as title, divider, end-card`);
      else read.frame = unit.frame;
    }
    if (unit.seconds !== undefined && unit.seconds !== null) {
      if (!(isNumber(unit.seconds) && unit.seconds >= 0)) bad(`${label}: seconds ${show(unit.seconds)} is not a number from 0 up`);
      else read.seconds = unit.seconds;
    }
    out.units.push(read);
  });

  if (medium.omits !== undefined && !Array.isArray(medium.omits)) bad("omits is not a list of { beat, why }");
  list(medium.omits).forEach((omit, i) => {
    if (!isObject(omit) || !text(omit.beat)) bad(`omits[${i}] names no beat`);
    else out.omits.push({ beat: omit.beat, why: typeof omit.why === "string" ? omit.why : "" });
  });
  return out;
}

/**
 * Coverage both ways, and nothing about plans: which targets no unit cites,
 * which units cite nothing (and carry no `frame`), and which citations name no
 * target. A unit is { id, beats, frame }; `beats` is whatever ids it cites.
 * @returns {{ unserved: string[], idle: string[], unknown: { unit: string, beat: string }[] }}
 */
export function covers(targetIds, units) {
  const targets = new Set(targetIds), hit = new Set(), idle = [], unknown = [];
  for (const unit of list(units)) {
    const cited = list(unit?.beats);
    if (!cited.length && !unit?.frame) idle.push(unit?.id);
    for (const id of cited) { if (targets.has(id)) hit.add(id); else unknown.push({ unit: unit.id, beat: id }); }
  }
  return { unserved: [...targets].filter((id) => !hit.has(id)), idle, unknown };
}

/**
 * A plan's beats against the units of one medium.
 * @param {object} plan
 * @param {{ id: string, beats: string[], frame?: string | null, seconds?: number | null }[]} units From unitsOf or proseUnits.
 * @param {{ omits?: { beat: string, why: string }[], citedOnly?: boolean }} [options] `omits` leaves beats out with a
 *   reason; `citedOnly` lets a beat go unserved (a candidate, or a part) while a citation of no beat still fails.
 * @returns {{ ok: boolean, served: string[], unserved: string[], idle: string[], unknown: object[], retired: object[], proposed: string[], omitted: object[], badOmits: object[], seconds: { total: number | null, limit: number | null, over: boolean } }}
 *   `unknown` and `retired` are { unit, beat } citations; `omitted` the omits that hold; `badOmits` the ones that do not,
 *   each with `problem`: no-reason, served, unknown, retired, or twice. `proposed` is served beats not yet accepted.
 */
export function coverage(plan, units, { omits = [], citedOnly = false } = {}) {
  const beats = list(plan?.beats).filter((beat) => isObject(beat) && typeof beat.id === "string");
  const ids = beats.map((beat) => beat.id), gone = new Set(list(plan?.retired));
  const core = covers(ids, units);
  const served = ids.filter((id) => !core.unserved.includes(id));
  const omitted = [], badOmits = [], left = new Set();
  for (const omit of list(omits)) {
    const beat = omit?.beat, why = typeof omit?.why === "string" ? omit.why.trim() : "";
    const problem = !ids.includes(beat) ? (gone.has(beat) ? "retired" : "unknown") : left.has(beat) ? "twice" : served.includes(beat) ? "served" : why ? null : "no-reason";
    if (problem) badOmits.push({ beat, why, problem });
    else { omitted.push({ beat, why }); left.add(beat); }
  }
  const unserved = core.unserved.filter((id) => !left.has(id));
  const timed = list(units).filter((unit) => isNumber(unit?.seconds));
  const total = timed.length ? Math.round(timed.reduce((sum, unit) => sum + unit.seconds, 0) * 1000) / 1000 : null;
  const limits = isObject(plan?.contract?.limits) ? plan.contract.limits : {};
  const caps = [limits.seconds, isNumber(limits.minutes) ? limits.minutes * 60 : undefined].filter(isNumber);
  const limit = caps.length ? Math.min(...caps) : null;
  const unknown = core.unknown.filter((c) => !gone.has(c.beat)), retired = core.unknown.filter((c) => gone.has(c.beat));
  return {
    ok: !unknown.length && !retired.length && !core.idle.length && !badOmits.length && (citedOnly || !unserved.length),
    served, unserved, idle: core.idle, unknown, retired,
    proposed: beats.filter((beat) => served.includes(beat.id) && beat.state !== "accepted").map((beat) => beat.id),
    omitted, badOmits,
    seconds: { total, limit, over: total !== null && limit !== null && total > limit },
  };
}

// ---- prose -------------------------------------------------------------------

/** Each line of a draft, classed: frontmatter, a marker, the H1, blank, or text (fenced or not). */
function scan(draft) {
  const lines = String(draft ?? "").split("\n");
  const bare = lines.map((line) => line.replace(/\r$/, ""));
  const closes = bare[0]?.trim() === "---" ? bare.findIndex((line, i) => i > 0 && /^(?:---|\.\.\.)\s*$/.test(line)) : -1;
  let fence = null, titled = false, marked = false;
  return lines.map((line, i) => {
    const row = { line, text: bare[i], kind: "text", fenced: false, beats: [], frame: null };
    const opens = FENCE.exec(bare[i]), marker = MARKER.exec(bare[i]);
    if (i <= closes) row.kind = "front";
    // A fence closes on a line of its own character alone, at least as long as the one that opened it.
    else if (fence) { row.fenced = true; if (opens && opens[1][0] === fence[0] && opens[1].length >= fence.length && bare[i].trim() === opens[1]) fence = null; }
    else if (opens) { row.fenced = true; fence = opens[1]; }
    else if (!bare[i].trim()) row.kind = "blank";
    else if (!marker && MARKER_LIKE.test(bare[i])) row.kind = "malformed";
    else if (marker) {
      row.kind = "marker";
      marked = true;
      if (marker[1] === "frame") row.frame = marker[2].split(/\s+/)[0] || null;
      else row.beats = marker[2].split(/[\s,]+/).filter(Boolean);
    } else if (!titled && !marked && /^#\s+\S/.test(bare[i])) { row.kind = "h1"; titled = true; }
    return row;
  });
}

/**
 * The units of a prose draft: one per marker line, `<!-- beat: a, b -->` or
 * `<!-- frame: sign-off -->`, running to the next marker. Frontmatter and the
 * H1 need no marker, and a comment inside a code fence is not one. Other text
 * before the first marker is a unit that cites nothing, so coverage calls it idle.
 * A malformed marker (markerProblems) starts no unit and is not counted as text.
 * @returns {{ id: string, beats: string[], frame: string | null, line: number, endLine: number, words: number }[]}
 *   `id` is `L<line>`, the line the unit starts on; lines count from 1.
 */
export function proseUnits(draft) {
  const units = [];
  let unit = null;
  scan(draft).forEach((row, i) => {
    const line = i + 1;
    if (row.kind === "marker") { unit = { id: `L${line}`, beats: row.beats, frame: row.frame, line, endLine: line, words: 0 }; units.push(unit); return; }
    if (row.kind !== "text" || !row.text.trim()) return;
    if (!unit) { unit = { id: `L${line}`, beats: [], frame: null, line, endLine: line, words: 0 }; units.push(unit); }
    unit.endLine = line;
    unit.words += (row.text.match(/\S*[\p{L}\p{N}]\S*/gu) ?? []).length;
  });
  return units;
}

/**
 * The comment lines of a draft that try to be a marker and are not one: a line
 * that opens `<!--` on beat or frame, in any case, and is not exactly
 * `<!-- beat: a, b -->` or `<!-- frame: word -->` alone on its line. Left as
 * text, such a line would serve no beat and still reach the reader.
 * @returns {{ line: number, text: string }[]} Lines count from 1.
 */
export function markerProblems(draft) {
  return scan(draft).flatMap((row, i) => (row.kind === "malformed" ? [{ line: i + 1, text: row.text.trim() }] : []));
}

/**
 * A draft without its marker lines, malformed ones included, every other line
 * as it was. With `skim`, only what a reader in a hurry takes in: each
 * heading, and the first sentence of each paragraph and list item (the item's
 * marker kept, the sentence found as sentenceEnd finds it).
 */
export function cleanProse(draft, { skim = false } = {}) {
  const rows = scan(draft).filter((row) => row.kind !== "marker" && row.kind !== "malformed");
  if (!skim) return rows.map((row) => row.line).join("\n");
  const out = [];
  let para = [];
  const flush = () => {
    if (para.length) {
      const whole = para.join(" "), bullet = LIST_ITEM.exec(whole)?.[0] ?? "";
      const body = whole.slice(bullet.length), end = sentenceEnd(body);
      out.push(bullet + (end === -1 ? body : body.slice(0, end)));
    }
    para = [];
  };
  for (const row of rows) {
    const line = row.text.trim();
    if (row.kind === "front") continue;
    if (row.fenced || !line) { flush(); continue; }
    if (/^#{1,6}\s/.test(line)) { flush(); out.push(line); continue; }
    if (/^(?:[-*+]|\d+[.)])\s/.test(line)) flush();
    para.push(line);
  }
  flush();
  return out.length ? `${out.join("\n\n")}\n` : "";
}

// ---- a plan to start from ------------------------------------------------------

/** The fewest beats that meet each structure's rules, as [function, throughline, signpost]. */
const STARTS = {
  "answer-first": (light) => (light ? ["answer", "support"] : ["answer", "support", "support"]).map((fn) => [fn]),
  contrast: () => [["what-is"], ["what-could-be"], ["call"]],
  explainer: () => [["misconception"], ["build"], ["aha"]],
  "two-throughline": () => [["status-quo", "audience"], ["setup", "topic"], ["reveal", "topic"], ["agency", "audience"]],
  "four-throughline": (light) => {
    const lines = Object.entries(STRUCTURES["four-throughline"].throughlines);
    if (light) return [...lines.map(([name, signposts]) => ["signpost", name, signposts[0]]), ["signpost", "main", lines[0][1].at(-1)]];
    return lines[0][1].flatMap((n) => lines.map(([name]) => ["signpost", name, n]));
  },
};

/**
 * A plan with every field there and empty, to fill in: checkPlan fails it on
 * each one. A light plan is a draft, answer-first unless a structure is named.
 * A full plan with no structure is a candidate, with two storylines to write
 * and no beats until one is picked.
 * @param {{ light?: boolean, structure?: string | null }} [options]
 */
export function skeleton({ light = false, structure = null } = {}) {
  if (structure !== null && !Object.hasOwn(STRUCTURES, String(structure))) throw new TypeError(`structure '${structure}' is not one of ${NAMES.join(", ")}`);
  const picked = structure ?? (light ? "answer-first" : null);
  const plan = { schema: 1, name: "", title: "", scale: light ? "light" : "full" };
  if (picked) plan.structure = picked;
  plan.status = picked ? "draft" : "candidate";
  plan.contract = light
    ? { audience: "", change: "", message: "", context: "", state: "proposed" }
    : { audience: "", intent: "", change: "", afterlife: "", message: "", context: "", limits: {}, state: "proposed" };
  if (!picked) plan.storylines = ["a", "b"].map((id) => ({ id, structure: "", premise: "", spine: ["", "", ""], differs: "", state: "proposed" }));
  const form = picked ? STRUCTURES[picked].storyform : undefined;
  if (form) plan.storyform = Object.fromEntries(form.needs.map((key) => [key, key === "throughlines" ? Object.keys(STRUCTURES[picked].throughlines).map((id) => ({ id, summary: "" })) : ""]));
  const starts = picked ? STARTS[picked](light) : [];
  plan.beats = starts.map(([fn, throughline, signpost], i) => {
    const same = starts.filter(([other]) => other === fn), nth = starts.slice(0, i + 1).filter(([other]) => other === fn).length;
    const beat = { id: signpost ? `${throughline}-${signpost}` : same.length > 1 ? `${fn}-${nth}` : fn, function: fn };
    if (throughline) beat.throughline = throughline;
    if (signpost) beat.signpost = signpost;
    beat.summary = "";
    if (!light) beat.telling = "";
    // A what-is is grounded in a claim, so the skeleton holds one for it to cite.
    if (fn === "what-is") beat.claims = ["claim-1"];
    beat.state = "proposed";
    return beat;
  });
  plan.claims = plan.beats.some((beat) => beat.claims) ? [{ id: "claim-1", text: "", source: NEEDS_SOURCE }] : [];
  plan.retired = [];
  return plan;
}

// ---- files ---------------------------------------------------------------------

/** Parse JSON, or say the file is not JSON and, where the engine gives a place, where. */
function parseJson(raw, file) {
  try { return JSON.parse(raw); }
  catch (e) {
    // The engine's own wording is not repeated: it differs from one Node to the next.
    const at = /position (\d+)/.exec(String(e?.message))?.[1];
    const before = at === undefined ? null : raw.slice(0, Number(at));
    const where = before === null ? "" : ` (line ${before.split("\n").length}, column ${before.length - before.lastIndexOf("\n")})`;
    throw new PlanError(`${file} is not JSON${where}`, 1, file);
  }
}
function readText(file) {
  try { return fs.readFileSync(file, "utf8"); } catch { throw new PlanError(`cannot read ${file}`, 2); }
}

/**
 * Read a plan from its folder or its plan.json.
 * @returns {{ file: string, dir: string, plan: unknown }}
 * @throws An error whose `code` is 2 when the path cannot be read, 1 when the file is not JSON.
 */
export function readPlan(fileOrDir) {
  let stat;
  try { stat = fs.statSync(fileOrDir); } catch { throw new PlanError(`cannot read ${fileOrDir}`, 2); }
  const file = stat.isDirectory() ? path.join(fileOrDir, "plan.json") : fileOrDir;
  return { file, dir: path.dirname(file), plan: parseJson(readText(file), file) };
}

/** Write through a temp file in the same folder, so a reader never sees half a file and none is left behind. */
function writeAtomic(file, body) {
  const temp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`);
  try {
    fs.writeFileSync(temp, body, { flag: "wx" });
    fs.renameSync(temp, file);
  } catch {
    fs.rmSync(temp, { force: true });
    throw new PlanError(`cannot write ${file}`, 2);
  }
}

// ---- the command line ------------------------------------------------------------

const usage = (name, reason) => new PlanError(`${reason}\nusage: node narrative-plan.mjs ${COMMANDS[name].usage}`, 2);

/** Flags and positional words of one command; `{ help: true }` for --help. */
function parseArgs(name, argv) {
  const spec = { json: "bool", ...COMMANDS[name].flags };
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i];
    if (word === "--help" || word === "-h") return { help: true };
    if (!word.startsWith("--")) { opts._.push(word); continue; }
    const eq = word.indexOf("="), flag = eq === -1 ? word.slice(2) : word.slice(2, eq);
    if (!Object.hasOwn(spec, flag)) throw usage(name, `unknown option --${flag}`);
    if (spec[flag] === "bool") {
      if (eq !== -1) throw usage(name, `--${flag} takes no value`);
      opts[flag] = true;
    } else if (eq !== -1) opts[flag] = word.slice(eq + 1);
    else if (i + 1 < argv.length) opts[flag] = argv[++i];
    else throw usage(name, `--${flag} needs a value`);
  }
  return opts;
}

/** Print a result, as lines or as one JSON object (`more` joins the object, `plain` lines join the text); returns the exit code. */
function report(io, json, { file, errors = [], warnings = [], notes = [], plain = [], pass = null, states = null, more = {} }) {
  const ok = errors.length === 0;
  if (json) io.out(`${JSON.stringify({ ok, pass: ok ? pass : null, errors, warnings, notes, states, ...more }, null, 2)}\n`);
  else {
    const lines = [...errors.map((e) => `error: ${e}`), ...warnings.map((w) => `warning: ${w}`), ...notes.map((n) => `note: ${n}`)];
    const last = ok ? pass : `${file}: ${errors.length} error(s)`;
    io.out(`${[...lines, ...plain, ...(last ? [last] : [])].join("\n")}\n`);
  }
  return ok ? 0 : 1;
}

const RUN = {
  skeleton(opts, io) {
    if (opts._.length) throw usage("skeleton", "skeleton takes no path: it prints the plan");
    if (opts.structure !== undefined && !Object.hasOwn(STRUCTURES, opts.structure)) throw usage("skeleton", `structure '${opts.structure}' is not one of ${NAMES.join(", ")}`);
    io.out(`${JSON.stringify(skeleton({ light: opts.light === true, structure: opts.structure ?? null }), null, 2)}\n`);
    return 0;
  },

  check(opts, io) {
    if (opts._.length !== 1) throw usage("check", "check takes one plan: its folder, or its plan.json");
    const { file, dir, plan } = readPlan(opts._[0]);
    if (opts.repo !== undefined && !fs.statSync(opts.repo, { throwIfNoEntry: false })?.isDirectory()) throw new PlanError(`cannot read ${opts.repo}`, 2);
    const found = checkPlan(plan, { dir, repo: opts.repo ?? null, requireSources: opts["require-sources"] === true });
    const errors = [...found.errors];
    // An accepted plan's own state errors are in the check already; a plan not yet accepted says what is left.
    if (opts.ready && isObject(plan) && plan.status !== "accepted") errors.push(...stateBlockers(plan).map((blocker) => `not ready: ${blocker}`));
    const states = planStates(plan);
    if (errors.length && states.ready) { states.ready = false; states.blockers.push(`this check finds ${count(errors.length, "error")}`); }
    return report(io, opts.json, { file, errors, warnings: found.warnings, notes: found.notes, pass: PASS_SHAPE, states });
  },

  cover(opts, io) {
    if (opts._.length !== 2) throw usage("cover", "cover takes a plan, then a medium file or a draft");
    const [given, mediumFile] = opts._;
    const { file, dir, plan } = readPlan(given);
    const raw = readText(mediumFile);
    const prose = !/\.json$/i.test(mediumFile);
    if (prose && opts.key !== undefined) throw usage("cover", "--key names a list in a JSON medium file, and a draft has none");
    const shape = checkPlan(plan, { dir });
    const errors = shape.errors.map((error) => `${file}: ${error}`), warnings = [...shape.warnings], notes = [...shape.notes];
    const read = prose ? { key: "sections", units: proseUnits(raw), omits: [], problems: markerProblems(raw).map((m) => `line ${m.line} looks like a beat marker and is not one: write <!-- beat: id --> or <!-- frame: word -->, in lowercase and alone on its line`) } : unitsOf(parseJson(raw, mediumFile), { key: opts.key ?? null, plan: isObject(plan) ? plan : null });
    errors.push(...read.problems);
    const result = read.key === null ? null : coverage(plan, read.units, { omits: read.omits, citedOnly: opts["cited-only"] === true });
    if (result) {
      const byId = new Map(read.units.map((unit) => [unit.id, unit]));
      const who = (id) => (prose ? `the marker at line ${byId.get(id)?.line}` : `unit '${id}'`);
      if (opts["cited-only"] && result.unserved.length) notes.push(`${count(result.unserved.length, "beat")} not served yet, so this run does not say coverage: ${result.unserved.join(", ")}`);
      else for (const id of result.unserved) errors.push(prose ? `beat '${id}' is served by no section: start one with <!-- beat: ${id} -->` : `beat '${id}' is served by no unit: cite it, or list it under omits with a why`);
      for (const id of result.idle) {
        const unit = byId.get(id), one = unit?.line === unit?.endLine;
        errors.push(prose ? `${one ? `line ${unit.line} cites` : `lines ${unit.line} to ${unit.endLine} cite`} no beat: put <!-- beat: id --> or <!-- frame: word --> above ${one ? "it" : "them"}` : `unit '${id}' cites no beat and has no frame`);
      }
      for (const c of result.unknown) errors.push(`${who(c.unit)} cites '${c.beat}', which is not a beat of this plan`);
      for (const c of result.retired) errors.push(`${who(c.unit)} cites '${c.beat}', which was retired from this plan`);
      const omitWords = {
        "no-reason": (o) => `omits leaves out '${o.beat}' with no why: say the reason`,
        served: (o) => `omits leaves out '${o.beat}', which a unit serves: drop the omit, or the citation`,
        unknown: (o) => `omits names '${o.beat}', which is not a beat of this plan`,
        retired: (o) => `omits names '${o.beat}', which was retired from this plan`,
        twice: (o) => `omits names '${o.beat}' twice`,
      };
      for (const omit of result.badOmits) errors.push(omitWords[omit.problem](omit));
      if (result.seconds.over) warnings.push(`the units run ${result.seconds.total} seconds, over the contract's ${result.seconds.limit}`);
      if (prose) for (const unit of read.units) if (!unit.words && (unit.beats.length || unit.frame)) warnings.push(`the marker at line ${unit.line} has no text under it`);
      if (result.proposed.length) notes.push(`${count(result.proposed.length, "cited beat")} ${result.proposed.length === 1 ? "is" : "are"} still proposed: ${result.proposed.join(", ")}`);
      for (const omit of result.omitted) notes.push(`left out with a reason: ${omit.beat} (${omit.why})`);
    }
    // Only a run with every beat served, or left out with a reason, says coverage: a part says shape.
    const pass = result && !result.unserved.length ? PASS_COVERAGE : PASS_SHAPE;
    return report(io, opts.json, { file: mediumFile, errors, warnings, notes, pass, states: planStates(plan), more: { coverage: result } });
  },

  accept(opts, io) {
    const [given, ...targets] = opts._;
    if (!given || !targets.length) throw usage("accept", "accept takes a plan, then what to accept");
    const stray = targets.find((target) => !TARGET.test(target));
    if (stray) throw usage("accept", `'${stray}' is not a target: ${TARGETS}`);
    if (opts.on !== undefined && !isDate(opts.on)) throw usage("accept", `--on wants a date, YYYY-MM-DD, and got '${opts.on}'`);
    const { file, dir, plan } = readPlan(given);
    const result = accept(plan, targets, { on: opts.on, dir });
    const states = planStates(result.plan);
    if (result.refused.length) return report(io, opts.json, { file, errors: result.refused, states, more: { done: [], written: false } });
    const written = JSON.stringify(result.plan) !== JSON.stringify(plan);
    // The file keeps the indentation it had.
    if (written) writeAtomic(file, `${JSON.stringify(result.plan, null, /^([ \t]+)"/m.exec(readText(file))?.[1] ?? 2)}\n`);
    return report(io, opts.json, { file, states, plain: [...result.done, `${file}: ${written ? "written" : "unchanged"}`], more: { done: result.done, written } });
  },

  clean(opts, io) {
    if (opts._.length !== 1) throw usage("clean", "clean takes one draft");
    const [draft] = opts._;
    const cleaned = cleanProse(readText(draft), { skim: opts.skim === true });
    const same = (a, b) => { try { return fs.realpathSync(a) === fs.realpathSync(b); } catch { return path.resolve(a) === path.resolve(b); } };
    if (opts.out !== undefined) {
      // Writing over the draft would take its markers off for good, and coverage with them.
      if (same(opts.out, draft)) throw usage("clean", "--out is the draft itself: clean never writes over the marked draft");
      writeAtomic(opts.out, cleaned);
    }
    if (opts.json) return report(io, true, { file: draft, more: opts.out === undefined ? { text: cleaned } : { out: opts.out } });
    io.out(opts.out === undefined ? cleaned : `${opts.out}: written\n`);
    return 0;
  },
};

/**
 * The CLI: prints to `io`, returns the exit code, and never ends the process.
 * @param {string[]} [argv]
 * @param {{ out: (text: string) => void, err: (text: string) => void }} [io]
 */
export function main(argv = process.argv.slice(2), io = { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) }) {
  const [name, ...rest] = argv;
  if (name === "--help" || name === "-h") { io.out(`${USAGE}\n`); return 0; }
  if (!name || !Object.hasOwn(COMMANDS, name)) {
    io.err(`narrative-plan: ${name ? `unknown command '${name}'` : "no command"}\n${USAGE}\n`);
    return 2;
  }
  try {
    const opts = parseArgs(name, rest);
    if (opts.help) { io.out(`usage: node narrative-plan.mjs ${COMMANDS[name].usage}\n\n${COMMANDS[name].what}.\n\n${COMMANDS[name].help}\n`); return 0; }
    return RUN[name](opts, io);
  } catch (e) {
    if (e instanceof PlanError && e.code === 1) return report(io, rest.includes("--json"), { file: e.file, errors: [e.message] });
    io.err(e instanceof PlanError ? `narrative-plan: ${e.message}\n` : `narrative-plan ${name}: internal error: ${e?.stack ?? e}\n`);
    return 2;
  }
}

const invoked = (() => { try { return fs.realpathSync(process.argv[1] ?? "") === fs.realpathSync(import.meta.filename); } catch { return false; } })();
if (invoked) process.exitCode = main();
