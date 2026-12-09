// pt deck: a slide deck's plan, deck.json, beside the narrative plan it cites.
// This file writes it (new), checks it (check) and prints it in words (show);
// the subcommands that render it live in their own files and are imported
// only when they run, so a part of the plugin that is not present is named
// rather than crashed on.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PtError, parseArgs } from "../lib/args.mjs";
import { DRAFTS_DIR, ensureDrafts, readConfig } from "../lib/config.mjs";
import { PLUGIN_ROOT, repoRoot } from "../lib/home.mjs";
import { foldSuggestions, ASPECTS, DELIVERIES, LIMITS, STAGES, TARGETS, boundOf, checkDeck, findingLine, ghostTitles, newDeck, planRows } from "../lib/deck.mjs";
import { checkPlan, planStates, readPlan } from "../../../../lib/narrative-plan.mjs";
import { PIN } from "../../../../lib/design-check.mjs";
import { fontFacesIn, systemLook, tokensIn } from "../lib/deck-look.mjs";

/** Where a deck's plan lives, under the repo root. */
export const NARRATIVE_DIR = ".agents/narrative";

/**
 * Every subcommand: the file it lives in (null for this one), the function
 * that file exports, and the part of the plugin it is, for the sentence a
 * missing file is reported with. Each function is called as fn(argv, ctx):
 * argv is what follows the subcommand's word (the deck's name and the flags),
 * ctx is what makeContext returns.
 */
export const SUBCOMMANDS = {
  new: [null, "newCommand", "write a deck.json over an accepted plan: a title and one slide per beat, the last the close"],
  check: [null, "checkCommand", "check a deck's shape and that it serves the plan's beats, both ways"],
  show: [null, "showCommand", "print the words-only plan as a table, or the numbered titles alone (--titles)"],
  shots: ["deck-shots", "shots", "the deck's screenshots in the studio", "the web deck's screenshot part"],
  sheet: ["deck-shots", "sheet", "lay the slides out on contact sheets", "the web deck's screenshot part"],
  pdf: ["deck-shots", "pdf", "print the deck, or its notes, to a PDF", "the web deck's screenshot part"],
  pptx: ["deck-pptx", "pptx", "write the deck as a .pptx with native tables and charts", "the PowerPoint builder"],
  render: ["deck-pptx", "render", "render a .pptx to pages with LibreOffice", "the PowerPoint builder"],
};

const HELP = `usage: node pt.mjs deck <subcommand> <name> [options] [--repo <dir>] [--json]

${Object.entries(SUBCOMMANDS).map(([name, [, , what]]) => `  ${name.padEnd(7)} ${what}`).join("\n")}

<name> is a folder of ${NARRATIVE_DIR}/ that holds plan.json; the deck is deck.json beside it.
Scratch goes to ${DRAFTS_DIR}/decks/<name>/, each variant in a folder and files
of its own: web/ and render/ for the deck as it is, web.<look>/ for a candidate
look, web.no-titles/ for the titles-off run. Each subcommand takes --help.
Exit codes: 0 done or passed, 1 a check found something, 2 usage or environment.`;

const NEW_HELP = `usage: node pt.mjs deck new <name> [--targets web,pptx] [--delivery live|pre-read] [--minutes N] [--aspect 16:9|4:3] [--light] [--repo <dir>]

Writes ${NARRATIVE_DIR}/<name>/deck.json over the plan beside it: a title slide
and one stub slide per beat, the last beat's as the close, bound to the beats
as they are now. Never writes over a deck that is there.

  --targets    web, pptx, or both (web unless given)
  --delivery   live (the default) or pre-read
  --minutes    the slot; a live deck needs one (the plan's contract minutes unless given)
  --aspect     16:9 (the default) or 4:3
  --light      the light path: at most ${LIMITS.light} slides, and the plan need not be accepted

Exit codes: 0 written, 1 the deck is there, the plan is not ready, or a live
deck has no slot to plan against (it says what to ask), 2 usage.`;

const CHECK_HELP = `usage: node pt.mjs deck check <name> [--stage plan|final] [--rebind] [--repo <dir>] [--json]

Checks deck.json against its plan: closed lists and ids, every beat served or
left out with a why, every slide citing a beat or a frame, titles that state a
point, the order, the caps, the clock, the words on a slide, claims, media, and
the look. It checks shape and coverage, not whether the deck is good.

  --stage plan    the words-only stop: titles, beats, treatment, tier, seconds, seen
  --stage final   everything (the default)
  --rebind        first write bound from the plan's beats as they are now

Each finding is 'error: <code>: ...' or 'note: <code>: ...'; notes never fail.
Exit codes: 0 passed, 1 a finding, 2 usage or a file that cannot be read.`;

const SHOW_HELP = `usage: node pt.mjs deck show <name> [--titles] [--out <file>] [--repo <dir>] [--json]

Prints the words-only plan as a table: number, title, treatment, tier,
seconds, seen, said. With --titles it writes the numbered titles of the slides
before the appendix, and nothing else, to titles.txt in the deck's scratch
folder (or to --out), and prints where.

Exit codes: 0 done, 2 usage or a file that cannot be read.`;

/**
 * What every subcommand is given beside its argv. Each key may be passed in
 * `deps` (the tests do); left out, it is the process's.
 * @returns {{ cwd: string, env: object, out: (s: string) => void, err: (s: string) => void, pluginRoot: string, commandsDir: string }}
 */
export function makeContext(deps = {}) {
  return {
    cwd: deps.cwd ?? process.cwd(),
    env: deps.env ?? process.env,
    out: deps.out ?? ((s) => process.stdout.write(s)),
    err: deps.err ?? ((s) => process.stderr.write(s)),
    pluginRoot: deps.pluginRoot ?? PLUGIN_ROOT,
    commandsDir: deps.commandsDir ?? import.meta.dirname,
  };
}

/**
 * Where one deck's files are. `name` is the folder of the narrative plan.
 * @param {string} name
 * @param {{ repo?: string, cwd?: string }} [where] `repo` is --repo, as given.
 * @returns {{ repo: string, name: string, dir: string, deckFile: string, planFile: string, scratch: string, deliver: string }}
 *   `dir` the plan's folder, `scratch` ${DRAFTS_DIR}/decks/<name>/ (made by
 *   ensureScratch), `deliver` the deliverables folder, <dir>/out.
 */
export function deckAt(name, { repo, cwd = process.cwd() } = {}) {
  if (typeof name !== "string" || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name)) throw new PtError(`'${name ?? ""}' is not a deck's name: the kebab-case folder of its plan under ${NARRATIVE_DIR}/`);
  const root = repoRoot(repo, { cwd });
  const dir = path.join(root, NARRATIVE_DIR, name);
  return {
    repo: root, name, dir,
    deckFile: path.join(dir, "deck.json"), planFile: path.join(dir, "plan.json"),
    scratch: path.join(root, DRAFTS_DIR, "decks", name), deliver: path.join(dir, "out"),
  };
}

/** A candidate look's name: the stem of a file in the deck's looks/ folder. */
export const LOOK_NAME = /^[a-z0-9][a-z0-9-]*$/i;
/** What the titles-off run is called in a folder's or a file's name. No look may take it. */
export const NO_TITLES = "no-titles";

/**
 * The suffix one variant of a deck carries on its folders and files: "" for
 * the deck as it is, ".<look>" for a candidate look, ".no-titles" for the
 * titles-off run, ".<look>.no-titles" for both. A look's name holds no dot,
 * so no two variants share a suffix.
 */
export const variantOf = ({ look = null, titles = true } = {}) => `${look ? `.${look}` : ""}${titles ? "" : `.${NO_TITLES}`}`;
/** The flags that ask for a variant, as a command line says them: for a message that names the command to run. */
export const variantFlags = ({ look = null, titles = true } = {}) => `${look ? ` --look ${look}` : ""}${titles ? "" : " --no-titles"}`;

/**
 * Where one variant's scratch goes, under the deck's scratch folder. No
 * variant writes where another reads, so a candidate look or a titles-off
 * run never replaces the pictures or the checks of the deck as it is.
 * @returns {{ web: string, render: string, sheets: (target: string) => string, shots: string, checksWeb: string, checksPptx: string, text: string }}
 */
export function scratchOf(at, variant = "") {
  const file = (name) => path.join(at.scratch, name);
  return {
    web: file(`web${variant}`), render: file(`render${variant}`),
    sheets: (target) => path.join(at.scratch, "sheets", `${target}${variant}`),
    shots: file(`shots${variant}.json`), checksWeb: file(`checks.web${variant}.json`),
    checksPptx: file(`checks.pptx${variant}.json`), text: file(`text${variant}.md`),
  };
}

/** A look's name as --look gives it, or a PtError: it names folders and files, so it is held to LOOK_NAME. */
export function lookName(id) {
  if (typeof id !== "string" || !LOOK_NAME.test(id)) throw new PtError(`--look '${id}' is not a look's name: the stem of a file in the deck's looks/ folder`);
  if (id.toLowerCase() === NO_TITLES) throw new PtError(`--look '${id}': '${NO_TITLES}' is the titles-off run's own name, so no look takes it`);
  return id;
}

/** A candidate look, looks/<id>.json in the deck's scratch folder, parsed: a PtError when the name, the file or its JSON is not one. */
export function readLook(at, id) {
  lookName(id);
  const file = path.join(at.scratch, "looks", `${id}.json`);
  const rel = path.relative(at.repo, file).split(path.sep).join("/");
  if (!fs.existsSync(file)) throw new PtError(`no look '${id}': ${rel} is not there`);
  let look;
  try { look = JSON.parse(fs.readFileSync(file, "utf8")); } catch { throw new PtError(`${rel} is not JSON`, 1); }
  if (look === null || typeof look !== "object" || Array.isArray(look)) throw new PtError(`${rel} is not a JSON object`, 1);
  return look;
}

/** Make the deck's scratch folder, inside the ignored drafts folder; returns it. */
export function ensureScratch(at) {
  ensureDrafts(at.repo);
  fs.mkdirSync(at.scratch, { recursive: true });
  return at.scratch;
}

/** The plan beside a deck, parsed. A file that is not JSON exits 1; one that cannot be read exits 2. */
export function loadPlan(at) {
  if (!fs.existsSync(at.planFile)) throw new PtError(`no plan at ${path.relative(at.repo, at.planFile).split(path.sep).join("/")}: a deck cites a narrative plan, so write one first`);
  try { return readPlan(at.planFile).plan; } catch (e) { throw new PtError(e.message, typeof e.code === "number" ? e.code : 2); }
}

/** The deck, parsed. A file that is not JSON exits 1; one that is not there exits 2. */
export function loadDeck(at) {
  let raw;
  try { raw = fs.readFileSync(at.deckFile, "utf8"); } catch { throw new PtError(`no deck at ${path.relative(at.repo, at.deckFile).split(path.sep).join("/")}: write one with deck new ${at.name}`); }
  try { return JSON.parse(raw); } catch (e) { throw new PtError(`${path.relative(at.repo, at.deckFile).split(path.sep).join("/")} is not JSON: ${e.message}`, 1); }
}

/** The repo's design pin: { pin } when it is pinned, { pin: null } when not, and { pinProblem } when the pin cannot be read. */
export function readPin(repo) {
  const file = path.join(repo, PIN);
  if (!fs.existsSync(file)) return { pin: null, pinProblem: null };
  try {
    const pin = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!pin || typeof pin !== "object" || Array.isArray(pin)) return { pin: null, pinProblem: `${PIN} is not a JSON object` };
    return { pin, pinProblem: null };
  } catch (e) { return { pin: null, pinProblem: `${PIN} is not JSON: ${e.message}` }; }
}

/** The text of each token file the pin names, by its path in the repo; a file outside the repo, or not there, is left out. */
export function tokenFilesOf(repo, pin) {
  const files = {};
  for (const rel of Array.isArray(pin?.tokens) ? pin.tokens : []) {
    if (typeof rel !== "string") continue;
    const file = path.resolve(repo, rel);
    if (!file.startsWith(path.resolve(repo) + path.sep)) continue;
    try { files[rel] = fs.readFileSync(file, "utf8"); } catch { /* not there: its tokens are not read */ }
  }
  return files;
}

/**
 * What the pinned design system gives the deck's look, in sentences: the
 * roles its tokens name, the ones mixed from those, and the ones on a
 * fallback. Nothing when the repo is not pinned or its pin cannot be read.
 * `dark` reads the system's dark declarations.
 */
export function systemNotesOf(repo, { dark = false } = {}) {
  const { pin } = readPin(repo);
  if (!pin) return [];
  const files = tokenFilesOf(repo, pin);
  return systemLook(tokensIn(files, { dark }), { system: typeof pin.system === "string" && pin.system ? pin.system : "the design system", faces: fontFacesIn(files) }).notes;
}

/** The folder the studio serves a deck's media from, from the repo's root with forward slashes; null when the repo's config cannot be read. */
export function mediaDirOf(at) {
  try { return `${readConfig(at.repo).figuresDir.split(path.sep).join("/").replace(/\/+$/, "")}/decks/${at.name}/media`; } catch { return null; }
}

const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
const json = (ctx, doc) => ctx.out(JSON.stringify(doc, null, 2) + "\n");

/** pt deck new <name> */
export async function newCommand(argv, ctx) {
  const opts = parseArgs(argv, { targets: "string", delivery: "string", minutes: "string", aspect: "string", light: "bool", repo: "string" });
  if (opts.help) { ctx.out(NEW_HELP + "\n"); return 0; }
  const [name, ...extra] = opts._;
  if (!name || extra.length) throw new PtError(NEW_HELP);
  const targets = (opts.targets ?? "web").split(",").map((t) => t.trim()).filter(Boolean);
  if (!targets.length || targets.some((t) => !TARGETS.includes(t)) || new Set(targets).size !== targets.length) throw new PtError(`--targets '${opts.targets}': ${TARGETS.join(", ")}, or both, comma-separated`);
  const delivery = opts.delivery ?? "live";
  if (!DELIVERIES.includes(delivery)) throw new PtError(`--delivery '${delivery}' is not one of ${DELIVERIES.join(", ")}`);
  const aspect = opts.aspect ?? "16:9";
  if (!Object.hasOwn(ASPECTS, aspect)) throw new PtError(`--aspect '${aspect}' is not one of ${Object.keys(ASPECTS).join(", ")}`);
  let minutes = null;
  if (opts.minutes !== undefined) {
    minutes = Number(opts.minutes);
    if (!/^\d+(?:\.\d+)?$/.test(opts.minutes) || !(minutes > 0)) throw new PtError(`--minutes wants a number above 0, got '${opts.minutes}'`);
  }

  const at = deckAt(name, { repo: opts.repo, cwd: ctx.cwd });
  const plan = loadPlan(at);
  const rel = path.relative(at.repo, at.deckFile).split(path.sep).join("/");
  if (fs.existsSync(at.deckFile)) { ctx.err(`${rel} is there already: nothing written. Change it, or check it with deck check ${name}\n`); return 1; }
  const { errors } = checkPlan(plan, { dir: at.dir });
  if (errors.length) {
    ctx.err(`${errors.map((e) => `error: plan-shape: the plan: ${e}`).join("\n")}\nnothing written: the plan fails its shape check (${errors.length} error${errors.length === 1 ? "" : "s"})\n`);
    return 1;
  }
  if (!opts.light) {
    const states = planStates(plan);
    if (!states.ready) { ctx.err(`nothing written: the plan is not accepted (${states.blockers.join("; ")}). A full deck is built on an accepted plan; --light takes the light path\n`); return 1; }
  }
  const fromPlan = plan.contract?.limits?.minutes;
  if (minutes === null && typeof fromPlan === "number" && fromPlan > 0) minutes = fromPlan;
  if (minutes === null && delivery === "live") {
    // Not a usage error: the slot is the person's to say, so this asks for it.
    ctx.err(`nothing written: a live deck is planned against its slot, and neither --minutes nor the plan's contract limits gives one. Ask the person how many minutes they have, then add --minutes <N>; a deck that is sent to be read takes --delivery pre-read and has no slot\n`);
    return 1;
  }

  const deck = newDeck(plan, { name, light: opts.light, targets, delivery, minutes, aspect });
  writeJson(at.deckFile, deck);
  const n = deck.slides.length;
  const notes = opts.light && n > LIMITS.light
    ? [`a light deck holds at most ${LIMITS.light} slides and this one starts with ${n} (a title and one per beat): put two beats on one slide, leave a beat out in omits with a why, or take the full path. deck check says light-over until it holds ${LIMITS.light}`]
    : [];
  // The contract's own slide limit: the stubs are one per beat, so a plan of more beats than slides starts over it.
  const cap = plan.contract?.limits?.slides;
  if (typeof cap === "number" && Number.isFinite(cap) && n > cap) {
    const folds = foldSuggestions(plan, cap).map(([a, b]) => `'${a}' with '${b}'`);
    notes.push(`the plan's contract allows ${cap} slide${cap === 1 ? "" : "s"} and this deck starts with ${n} (a title and one per beat): put two beats on one slide${folds.length ? `, for a start ${folds.join(", and ")}` : ""}, or leave a beat out in omits with a why. deck check says plan-limit until it holds ${cap}`);
  }
  if (opts.json) json(ctx, { ok: true, file: rel, slides: n, notes });
  else ctx.out([`wrote ${rel}: ${n} slides (a title and one per beat, the last beat's as the close). Write each title as its point and what is seen with it, then deck check ${name} --stage plan`, ...notes.map((line) => `note: ${line}`)].join("\n") + "\n");
  return 0;
}

/** pt deck check <name> */
export async function checkCommand(argv, ctx) {
  const opts = parseArgs(argv, { stage: "string", rebind: "bool", repo: "string" });
  if (opts.help) { ctx.out(CHECK_HELP + "\n"); return 0; }
  const [name, ...extra] = opts._;
  if (!name || extra.length) throw new PtError(CHECK_HELP);
  const stage = opts.stage ?? "final";
  if (!STAGES.includes(stage)) throw new PtError(`--stage '${stage}' is not one of ${STAGES.join(", ")}`);
  const at = deckAt(name, { repo: opts.repo, cwd: ctx.cwd });
  const plan = loadPlan(at);
  const deck = loadDeck(at);
  const rel = path.relative(at.repo, at.deckFile).split(path.sep).join("/");
  const said = [];
  if (opts.rebind) {
    if (!deck || typeof deck !== "object" || Array.isArray(deck)) throw new PtError(`${rel} is not a JSON object: nothing to rebind`, 1);
    const bound = boundOf(plan);
    if (Object.hasOwn(deck, "bound") || !Object.hasOwn(deck, "slides")) deck.bound = bound;
    else {
      // A new key goes just before the slides, where deck new puts it.
      const entries = Object.entries(deck);
      for (const [k] of entries) delete deck[k];
      for (const [k, v] of entries) { if (k === "slides") deck.bound = bound; deck[k] = v; }
    }
    writeJson(at.deckFile, deck);
    said.push(`rebound ${rel} to ${Object.keys(bound).length} beats as they are now`);
  }
  const result = checkDeck(deck, plan, { stage, dir: name, ...readPin(at.repo), systemNotes: systemNotesOf(at.repo, { dark: deck?.look?.dark === true }), mediaDir: mediaDirOf(at), exists: (p) => { try { return fs.statSync(path.join(at.repo, p)).isFile(); } catch { return false; } } });
  if (opts.json) json(ctx, { ...result, file: rel, rebound: opts.rebind });
  else {
    const lines = [
      ...said,
      ...result.errors.map((f) => findingLine("error", f)),
      ...result.notes.map((f) => findingLine("note", f)),
      result.ok ? result.pass : `${rel}: ${result.errors.length} error${result.errors.length === 1 ? "" : "s"}`,
    ];
    ctx.out(lines.join("\n") + "\n");
  }
  return result.ok ? 0 : 1;
}

/** pt deck show <name> */
export async function showCommand(argv, ctx) {
  const opts = parseArgs(argv, { titles: "bool", out: "string", repo: "string" });
  if (opts.help) { ctx.out(SHOW_HELP + "\n"); return 0; }
  const [name, ...extra] = opts._;
  if (!name || extra.length || (opts.out && !opts.titles)) throw new PtError(SHOW_HELP);
  const at = deckAt(name, { repo: opts.repo, cwd: ctx.cwd });
  const deck = loadDeck(at);
  if (opts.titles) {
    const file = opts.out ? path.resolve(ctx.cwd, opts.out) : path.join(ensureScratch(at), "titles.txt");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, ghostTitles(deck));
    if (opts.json) json(ctx, { ok: true, file });
    else ctx.out(`wrote ${file}\n`);
    return 0;
  }
  const rows = planRows(deck);
  if (opts.json) { json(ctx, { ok: true, slides: rows }); return 0; }
  const cell = (v) => String(v ?? "").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
  const table = [
    "| # | Title | Treatment | Tier | Seconds | Seen | Said |",
    "|---|---|---|---|---|---|---|",
    ...rows.map((r) => `| ${r.n}${r.appendix ? " (appendix)" : ""} | ${cell(r.title)} | ${cell(r.treatment)} | ${cell(r.tier)} | ${r.seconds ?? ""} | ${cell(r.seen)} | ${cell(r.said)} |`),
  ];
  ctx.out(table.join("\n") + "\n");
  return 0;
}

/** pt deck <subcommand> ...: route to the subcommand, importing its file only when it runs. */
export async function run(argv, deps = {}) {
  const ctx = makeContext(deps);
  const [sub, ...rest] = argv;
  if (sub === "--help" || sub === "-h") { ctx.out(HELP + "\n"); return 0; }
  if (!sub || !Object.hasOwn(SUBCOMMANDS, sub)) throw new PtError(`${sub ? `unknown deck subcommand '${sub}'\n` : ""}${HELP}`);
  const [file, fn, , part] = SUBCOMMANDS[sub];
  if (file === null) return await { newCommand, checkCommand, showCommand }[fn](rest, ctx);
  const source = path.join(ctx.commandsDir, `${file}.mjs`);
  if (!fs.existsSync(source)) throw new PtError(`pt deck ${sub}: ${part} of the plugin is not present (commands/${file}.mjs is missing): update the plugin, or use deck new, check and show meanwhile`);
  const mod = await import(pathToFileURL(source).href);
  if (typeof mod[fn] !== "function") throw new PtError(`pt deck ${sub}: commands/${file}.mjs does not export ${fn}: ${part} of the plugin is not present in full`);
  return await mod[fn](rest, ctx);
}
