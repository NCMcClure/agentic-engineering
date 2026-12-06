// pt deck: a slide deck's plan, deck.json, beside the narrative plan it cites.
// This file writes it (new), checks it (check) and prints it in words (show);
// the subcommands that render it live in their own files and are imported
// only when they run, so a part of the plugin that is not present is named
// rather than crashed on.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PtError, parseArgs } from "../lib/args.mjs";
import { DRAFTS_DIR, ensureDrafts } from "../lib/config.mjs";
import { PLUGIN_ROOT, repoRoot } from "../lib/home.mjs";
import { ASPECTS, DELIVERIES, STAGES, TARGETS, boundOf, checkDeck, findingLine, ghostTitles, newDeck, planRows } from "../lib/deck.mjs";
import { checkPlan, planStates, readPlan } from "../../../../lib/narrative-plan.mjs";
import { PIN } from "../../../../lib/design-check.mjs";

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
  new: [null, "newCommand", "write a deck.json over an accepted plan: a title, one slide per beat, a close"],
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
Scratch goes to ${DRAFTS_DIR}/decks/<name>/. Each subcommand takes --help.
Exit codes: 0 done or passed, 1 a check found something, 2 usage or environment.`;

const NEW_HELP = `usage: node pt.mjs deck new <name> [--targets web,pptx] [--delivery live|pre-read] [--minutes N] [--aspect 16:9|4:3] [--light] [--repo <dir>]

Writes ${NARRATIVE_DIR}/<name>/deck.json over the plan beside it: a title slide,
one stub slide per beat, and a close that cites the last beat, bound to the
beats as they are now. Never writes over a deck that is there.

  --targets    web, pptx, or both (web unless given)
  --delivery   live (the default) or pre-read
  --minutes    the slot; a live deck needs one (the plan's contract minutes unless given)
  --aspect     16:9 (the default) or 4:3
  --light      the light path: at most 5 slides, and the plan need not be accepted

Exit codes: 0 written, 1 the deck is there or the plan is not ready, 2 usage.`;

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

/** Make the deck's scratch folder, inside the ignored drafts folder; returns it. */
export function ensureScratch(at) {
  ensureDrafts(at.repo);
  fs.mkdirSync(at.scratch, { recursive: true });
  return at.scratch;
}

/** The plan beside a deck, parsed. A file that is not JSON exits 1; one that cannot be read exits 2. */
export function loadPlan(at) {
  if (!fs.existsSync(at.planFile)) throw new PtError(`no plan at ${path.relative(at.repo, at.planFile)}: a deck cites a narrative plan, so write one first`);
  try { return readPlan(at.planFile).plan; } catch (e) { throw new PtError(e.message, typeof e.code === "number" ? e.code : 2); }
}

/** The deck, parsed. A file that is not JSON exits 1; one that is not there exits 2. */
export function loadDeck(at) {
  let raw;
  try { raw = fs.readFileSync(at.deckFile, "utf8"); } catch { throw new PtError(`no deck at ${path.relative(at.repo, at.deckFile)}: write one with deck new ${at.name}`); }
  try { return JSON.parse(raw); } catch (e) { throw new PtError(`${path.relative(at.repo, at.deckFile)} is not JSON: ${e.message}`, 1); }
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
  const rel = path.relative(at.repo, at.deckFile);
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
  if (minutes === null && delivery === "live") throw new PtError("a live deck needs its slot: give --minutes, or set minutes in the plan's contract limits");

  const deck = newDeck(plan, { name, light: opts.light, targets, delivery, minutes, aspect });
  writeJson(at.deckFile, deck);
  if (opts.json) json(ctx, { ok: true, file: rel, slides: deck.slides.length });
  else ctx.out(`wrote ${rel}: ${deck.slides.length} slides (a title, ${deck.slides.length - 2} for the beats, a close). Write each title as its point, then deck check ${name} --stage plan\n`);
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
  const rel = path.relative(at.repo, at.deckFile);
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
  const result = checkDeck(deck, plan, { stage, dir: name, ...readPin(at.repo), exists: (p) => { try { return fs.statSync(path.join(at.repo, p)).isFile(); } catch { return false; } } });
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
