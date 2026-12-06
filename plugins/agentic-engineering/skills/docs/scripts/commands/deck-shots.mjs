// pt deck shots, sheet and pdf: a web deck photographed in the studio.
//   shots   each slide in the still view, at twice size, measured as it is taken
//   sheet   the slides of one target laid out twelve to a page, by the design area's contact sheet
//   pdf     the whole deck, or its notes, printed to one PDF from the print view
// Each is called by pt deck as fn(argv, ctx). Beside what makeContext gives,
// the tests pass stand-ins in ctx: `server`, `capture` and `node` for the
// studio and the camera, and `spawn` for the contact sheet's process.
import { spawn as spawnChild } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { PtError, parseArgs } from "../lib/args.mjs";
import { layout } from "../lib/config.mjs";
import { ASPECTS } from "../lib/deck.mjs";
import { mergeLook } from "../lib/deck-look.mjs";
import { dataHome } from "../lib/home.mjs";
import { capture, ensureServer, installState } from "../lib/studio.mjs";
import { deckAt, ensureScratch, loadDeck, lookName, readLook, readPin, scratchOf, systemNotesOf, variantFlags, variantOf } from "./deck.mjs";
import { requireStudio } from "./studio.mjs";

/** The folder of a deck's scratch each target's pictures are in (scratchOf adds the variant): the studio's photographs, and the .pptx's rendered pages. */
export const TARGET_DIRS = Object.freeze({ web: "web", pptx: "render" });
/** A slide's picture, or one of its reveal steps: what a run owns in its folder, and so what a full run may delete. */
const SLIDE_PICTURE = /^\d+(?:-\d+)?\.png$/;
/** What the camera says when its wait for a page ran out. */
const WAIT_RAN_OUT = /timeout|timed out/i;
/** Slides on one contact sheet, and its columns, unless asked otherwise. */
export const SHEET_PER = 12;
export const SHEET_COLS = 4;
/** The hosts a deck mounted in a person's own app may be photographed on. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
/** The measured findings that fail a shot, and how a line names each. */
const FINDINGS = Object.freeze({ outside: "past the stage's edge", clipped: "clipped", overlaps: "overlapping regions", small: "text under the size floor" });

const SHOTS_HELP = `usage: node pt.mjs deck shots <name> [--slide <id|n>]... [--steps] [--dark] [--look <id>] [--no-titles] [--url <http://localhost:...>] [--repo <dir>] [--json]

Photographs each slide in the studio's still view at twice its size, and
measures it as it is taken: text past the stage's edge, clipped text,
overlapping regions, text under the size floor. Writes, in the deck's scratch
folder:

  web/NN.png        one per slide, numbered in slide order (with --steps, also
                    web/NN-K.png for each reveal step K before the last)
  shots.json        which slide each file is, at which step, theme, look and titles
  checks.web.json   what was measured on each, and anything the page complained of

With --look <id> the folder is web.<id>/ and the files shots.<id>.json and
checks.web.<id>.json; with --no-titles, web.no-titles/ and its two files; with
both, web.<id>.no-titles/. So no run replaces another's pictures.

A run with no --slide replaces its whole set: both files start empty, and a
picture in the folder that this run did not take is deleted. With --slide it
merges into what is there.

  --slide       a slide by id or number from 1; give it again for more
  --steps       every reveal step, not only the slide fully built
  --dark        the dark theme (the light one, or the look's, unless given)
  --look        draw with the candidate look looks/<id>.json merged over the deck's
  --no-titles   leave every slide's title off, for a reader who must not be told
  --url         photograph the deck mounted in your own app instead of the studio's
                (a local host only: localhost, 127.0.0.1 or [::1]). The first
                slide is taken alone first, and the run stops there when no
                deck answers. --look and --no-titles are the studio page's: a
                mounted page has to read look and titles=0 itself, so
                shots.json records them as asked, not as applied.

Exit codes: 0 every slide taken and nothing found, 1 a slide failed to draw,
the page logged an error, or a measured finding, 2 usage or environment.`;

const SHEET_HELP = `usage: node pt.mjs deck sheet <name> [--target web|pptx] [--look <id>] [--no-titles] [--per 12] [--cols 4] [--repo <dir>] [--json]

Lays a target's per-slide pictures out on contact sheets, numbered as the
slides are: web from web/ (deck shots), pptx from render/ (deck render).
Writes sheets/<target>/contact-N.png in the deck's scratch folder. No browser.

  --look        the pictures of a candidate look: web.<id>/ or render.<id>/,
                laid out to sheets/<target>.<id>/
  --no-titles   the titles-off pictures: web.no-titles/ or render.no-titles/,
                laid out to sheets/<target>.no-titles/

Exit codes: 0 written, 2 usage, no pictures, or the sheet could not be made.`;

const PDF_HELP = `usage: node pt.mjs deck pdf <name> [--notes] [--dark] [--out <file>] [--repo <dir>] [--json]

Prints the deck to one vector PDF, a page per slide, from the print view; with
--notes, from the notes view, each slide beside what is said with it. Written
to <name>.pdf (or <name>.notes.pdf) in the deck's out/ folder unless --out.

Exit codes: 0 written, 1 the deck failed to draw, 2 usage or environment.`;

const posix = (p) => p.split(path.sep).join("/");
const pad = (n) => String(n).padStart(2, "0");
const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; } };
const writeJson = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n"); };

/** How many reveal steps a slide has after it arrives: the deck tier's stepsOf, read from deck.json. */
export function stepsOf(slide) {
  if (typeof slide?.steps === "number") return Math.max(0, Math.floor(slide.steps));
  if (Array.isArray(slide?.steps)) return slide.steps.length;
  const held = (slide?.blocks ?? []).find((b) => b && b.kind === "figure" && Array.isArray(b.beats));
  return held ? Math.max(0, held.beats.length - 1) : 0;
}

/** `--slide` may be given more than once; parseArgs keeps one value, so it is taken out first. */
function takeRepeated(argv, name) {
  const values = [], rest = [];
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i];
    if (word === "--") { rest.push(...argv.slice(i)); break; }
    if (word === `--${name}`) {
      if (i + 1 >= argv.length) throw new PtError(`--${name} needs a value`);
      values.push(argv[++i]);
    } else if (word.startsWith(`--${name}=`)) values.push(word.slice(name.length + 3));
    else rest.push(word);
  }
  return { values: values.flatMap((v) => v.split(",")).map((v) => v.trim()).filter(Boolean), rest };
}

/** A deck's slides and stage size, or a PtError that says what is wrong with deck.json. */
function deckShape(at, deck) {
  const rel = posix(path.relative(at.repo, at.deckFile));
  if (!deck || typeof deck !== "object" || !Array.isArray(deck.slides) || !deck.slides.length) throw new PtError(`${rel} has no slides to photograph: run deck check ${at.name}`, 1);
  const ids = deck.slides.map((s) => s?.id);
  if (ids.some((id) => typeof id !== "string" || !id) || new Set(ids).size !== ids.length) throw new PtError(`${rel} has a slide with no id, or two with one: run deck check ${at.name}`, 1);
  const [width, height] = ASPECTS[Object.hasOwn(ASPECTS, String(deck.aspect)) ? deck.aspect : "16:9"];
  return { slides: deck.slides, width, height };
}

/** A slide named by id or by its number from 1, as its index; a PtError naming the slides when it names none. */
function slideIndex(slides, token) {
  const byId = slides.findIndex((s) => s.id === token);
  if (byId >= 0) return byId;
  if (/^\d+$/.test(token) && Number(token) >= 1 && Number(token) <= slides.length) return Number(token) - 1;
  throw new PtError(`no slide '${token}': name one by its id or its number from 1 (${slides.map((s) => s.id).join(", ")})`);
}

/** --url, as a URL on this machine, or a PtError. */
export function localUrl(text) {
  let url;
  try { url = new URL(text); } catch { throw new PtError(`--url '${text}' is not a URL: write it whole, http://localhost:<port>/<path>`); }
  if (!/^https?:$/.test(url.protocol)) throw new PtError(`--url '${text}': an http or https URL only`);
  if (!LOCAL_HOSTS.has(url.hostname)) throw new PtError(`--url '${text}': only a deck on this machine is photographed (localhost, 127.0.0.1 or [::1]), not ${url.hostname}`);
  return url;
}

/**
 * What the design pin cannot give a studio-hosted deck, in the words the
 * studio uses: the deck is drawn without the system's tokens, or without one
 * token file. Nothing when the repo is not pinned.
 */
export function pinNotes(repo) {
  const { pin, pinProblem } = readPin(repo);
  if (pinProblem) return [`${pinProblem}: the deck is drawn without the design system's tokens`];
  if (!pin) return [];
  if (!Array.isArray(pin.tokens)) return [".agents/design.json names no token files: the deck is drawn without the design system's tokens"];
  const notes = [];
  for (const rel of pin.tokens) {
    if (typeof rel !== "string" || !rel.endsWith(".css")) { notes.push(`the pin's token file ${JSON.stringify(rel)} is not a .css path: left out`); continue; }
    const full = path.resolve(repo, rel), back = path.relative(repo, full);
    if (!back || back.startsWith("..") || path.isAbsolute(back) || !fs.existsSync(full)) notes.push(`the pin's token file ${rel} is not in the repo: left out`);
    else if (path.dirname(full) === path.resolve(repo)) notes.push(`the pin's token file ${rel} sits at the repo's root, which the studio does not serve: move it into a folder`);
  }
  return notes;
}

/**
 * The studio a deck is photographed in, or the refusal a deck command gives:
 * it says how to see what the install downloads before anyone says yes to it.
 */
function deckStudio(home, pluginRoot) {
  const state = installState(home, pluginRoot);
  const how = "run `pt setup` to see what it downloads, then `pt setup --yes` only on the person's yes";
  if (state.app !== "ready") throw new PtError(`the studio is ${state.app === "stale" ? "out of date (the plugin was updated)" : "not installed"}: ${how}`);
  if (state.browser !== "ready") throw new PtError(`the browser slides are photographed with is not installed: ${how}`);
  return requireStudio(home, pluginRoot, { browser: true });
}

/** The studio, the camera and the server for one job, from ctx or the real ones. */
function camera(ctx) {
  const home = dataHome(ctx.env);
  const studio = deckStudio(home, ctx.pluginRoot);
  return {
    studio,
    async take(at, shots, { remote = false } = {}) {
      // A deck in a person's own app needs no studio server: the camera goes to the URL as given.
      const server = remote ? { port: 0, stop: async () => {} } : await (ctx.server ?? ensureServer)({ at: layout(at.repo), studio, env: ctx.env, fetch: ctx.fetch });
      try { return await (ctx.capture ?? capture)({ studio, port: server.port, shots, env: ctx.env, node: ctx.node }); } finally { await server.stop(); }
    },
  };
}

const cameraFailed = ({ status, shots }) => status === 2 || (status !== 0 && !shots.length);
const NO_CAMERA = "the camera could not run: is the browser installed? `setup --check` says";

/** pt deck shots <name> */
export async function shots(argv, ctx) {
  const { values: wanted, rest } = takeRepeated(argv, "slide");
  const opts = parseArgs(rest, { steps: "bool", dark: "bool", look: "string", "no-titles": "bool", url: "string", repo: "string" });
  if (opts.help) { ctx.out(SHOTS_HELP + "\n"); return 0; }
  const [name, ...extra] = opts._;
  if (!name || extra.length) throw new PtError(SHOTS_HELP);
  const at = deckAt(name, { repo: opts.repo, cwd: ctx.cwd });
  const deck = loadDeck(at);
  const { slides, width, height } = deckShape(at, deck);
  const remote = opts.url ? localUrl(opts.url) : null;
  const indexes = wanted.length ? [...new Set(wanted.map((t) => slideIndex(slides, t)))].sort((a, b) => a - b) : slides.map((_, i) => i);
  // The look the slides are drawn with: the candidate over the deck's own, as the studio's page merges them. Its `dark` is the theme.
  const drawn = opts.look === undefined ? deck.look : mergeLook(deck.look, readLook(at, opts.look));
  const cam = camera(ctx);
  ensureScratch(at);
  const titles = !opts.noTitles, look = opts.look ?? null;
  const variant = variantOf({ look, titles });
  const where = scratchOf(at, variant);
  const folder = path.basename(where.web);
  const theme = opts.dark ? "dark" : drawn?.dark === true ? "dark" : "light";
  // What the pin cannot give, then what the system gives the look: the roles its tokens name and the ones that fell back.
  const notes = remote ? [] : [...pinNotes(at.repo), ...systemNotesOf(at.repo, { dark: theme === "dark" })];
  // The studio's page applies a look and takes titles off. A mounted page is the person's: nothing here can see whether it did.
  if (remote && (look || !titles)) notes.push(`--look and --no-titles are honoured by the studio's page: the page at ${remote.href} has to read look and titles=0 from its query itself, so shots.json records them as asked, and a blind read of slides that still show their titles is not blind`);

  // One shot per slide, fully built; with --steps one per step as well, the last being the slide fully built.
  const planned = [];
  for (const index of indexes) {
    const slide = slides[index], last = stepsOf(slide);
    const steps = opts.steps ? Array.from({ length: last + 1 }, (_, k) => k) : [null];
    for (const step of steps) {
      const full = step === null || step === last;
      const file = full ? `${pad(index + 1)}.png` : `${pad(index + 1)}-${step}.png`;
      const q = new URLSearchParams({ ...(remote ? {} : { name }), view: "still", slide: slide.id, ...(step === null ? {} : { step: String(step) }), theme });
      if (look) q.set("look", look);
      if (!titles) q.set("titles", "0");
      let url = `/deck?${q}`;
      if (remote) {
        const u = new URL(remote.href);
        for (const [k, v] of q) u.searchParams.set(k, v);
        url = u.href;
      }
      planned.push({
        entry: { n: index + 1, slide: slide.id, file: `${folder}/${file}`, step: step ?? last, theme, ...(remote ? { url: remote.href, asked: { look, titles } } : { titles, look }) },
        shot: { url, selector: "[data-pt-deck-stage]", out: path.join(where.web, file), colorScheme: theme, viewport: { width, height }, measure: true },
      });
    }
  }

  const asked = planned.map((p) => p.shot);
  let result;
  if (remote && asked.length > 1) {
    // A page with no deck on it never says it is ready, and the camera waits a minute and a half for each slide. So the first slide is asked alone.
    const first = await cam.take(at, asked.slice(0, 1), { remote: true });
    if (cameraFailed(first)) throw new PtError(NO_CAMERA);
    const tried = first.shots.find((s) => s.out === asked[0].out);
    if (tried && !tried.ok && (tried.errors ?? []).some((e) => WAIT_RAN_OUT.test(e))) throw noDeckThere(remote, asked.length - 1);
    const rest = await cam.take(at, asked.slice(1), { remote: true });
    if (cameraFailed(rest)) throw new PtError(NO_CAMERA);
    result = { status: first.status || rest.status, shots: [...first.shots, ...rest.shots] };
  } else {
    result = await cam.take(at, asked, { remote: Boolean(remote) });
    if (cameraFailed(result)) throw new PtError(NO_CAMERA);
    const only = result.shots.find((s) => s.out === asked[0].out);
    if (remote && only && !only.ok && (only.errors ?? []).some((e) => WAIT_RAN_OUT.test(e))) throw noDeckThere(remote, 0);
  }
  const taken = (shot) => result.shots.find((s) => s.out === shot.out) ?? { ok: false, errors: ["the camera never got to it"], console: [] };

  const checked = [], lines = [];
  for (const { entry, shot } of planned) {
    const done = taken(shot);
    const m = done.measure ?? null;
    const findings = Object.fromEntries(Object.keys(FINDINGS).map((k) => [k, Array.isArray(m?.[k]) ? m[k] : []]));
    const errors = [...(done.errors ?? []), ...(done.ok && !done.errors?.length && !m ? ["the deck was not measured: window.__ptDeck was not on the page"] : [])];
    const consoleErrors = done.console ?? [];
    const found = Object.values(findings).some((f) => f.length);
    const ok = Boolean(done.ok) && !errors.length && !consoleErrors.length && !found;
    checked.push({ ...entry, ok, errors, console: consoleErrors, ...findings, words: typeof m?.words === "number" ? m.words : null });
    const label = `${entry.file} (${entry.slide}${entry.step === stepsOf(slides[entry.n - 1]) ? "" : `, step ${entry.step}`})`;
    for (const e of errors) lines.push(`error: ${label}: ${e}`);
    for (const c of consoleErrors) lines.push(`console: ${label}: ${c}`);
    for (const [k, what] of Object.entries(FINDINGS)) {
      const list = findings[k];
      if (!list.length) continue;
      const say = k === "overlaps" ? list.map((o) => `${o.a} and ${o.b}`) : list.map((f) => `${f.region ?? f.tag}${f.text ? ` "${f.text}"` : ""}${k === "small" ? ` at ${f.size}px` : ""}`);
      lines.push(`finding: ${label}: ${list.length} ${what}: ${say.slice(0, 4).join("; ")}${list.length > 4 ? "; ..." : ""}`);
    }
    if (ok) lines.push(`wrote ${posix(path.relative(at.repo, shot.out))}`);
  }

  // A run of every slide is the whole set: both files start empty, and a slide picture in the folder
  // that this run did not take is a slide the deck no longer has. A run of some slides merges.
  const whole = wanted.length === 0;
  const byFile = (list) => new Map((Array.isArray(list) ? list : []).filter((e) => e && typeof e.file === "string").map((e) => [e.file, e]));
  const order = (a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0);
  const manifest = whole ? new Map() : byFile(readJson(where.shots, {})?.shots);
  for (const { entry, shot } of planned) {
    if (taken(shot).ok) { manifest.set(entry.file, entry); continue; }
    manifest.delete(entry.file);
    // A slide that failed to draw has no picture: the one from before would pass as this run's.
    fs.rmSync(shot.out, { force: true });
  }
  if (whole && fs.existsSync(where.web)) {
    const mine = new Set(planned.map((p) => path.basename(p.shot.out)));
    for (const f of fs.readdirSync(where.web)) if (SLIDE_PICTURE.test(f) && !mine.has(f)) fs.rmSync(path.join(where.web, f), { force: true });
  }
  writeJson(where.shots, { deck: name, aspect: deck.aspect ?? "16:9", width, height, scale: 2, notes, shots: [...manifest.values()].sort(order) });
  const checks = whole ? new Map() : byFile(readJson(where.checksWeb, {})?.slides);
  for (const c of checked) checks.set(c.file, c);
  writeJson(where.checksWeb, { target: "web", deck: name, slides: [...checks.values()].sort(order) });

  const ok = checked.every((c) => c.ok);
  const said = [...notes.map((n) => `note: ${n}`), ...lines, ok ? `${checked.length} shot${checked.length === 1 ? "" : "s"} of ${name}, nothing measured out of place. This measures fit, not whether a slide reads well.` : `${checked.filter((c) => !c.ok).length} of ${checked.length} shots of ${name} need a look: ${path.basename(where.checksWeb)} has each`];
  if (opts.json) ctx.out(JSON.stringify({ ok, deck: name, theme, ...(remote ? { asked: { look, titles } } : { titles, look }), shots: checked, notes, manifest: where.shots, checks: where.checksWeb }, null, 2) + "\n");
  else ctx.out(said.join("\n") + "\n");
  return ok ? 0 : 1;
}

/** The refusal when nothing at --url ever said it was ready: one message, after one slide's wait. */
function noDeckThere(remote, untried) {
  return new PtError(`--url ${remote.href}: no deck said it was ready there before the wait ran out, so nothing was photographed. Is the app running, and does that page draw the deck (the kit's Deck sets data-pt-deck-ready)?${untried ? ` The other ${untried} slide${untried === 1 ? " was" : "s were"} not tried.` : ""}`, 1);
}

/** Run a Node script, its output kept: resolves to { status, stdout, stderr }. */
function runScript(args, { cwd, env }) {
  return new Promise((resolve) => {
    const child = spawnChild(process.execPath, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("error", (e) => resolve({ status: 127, stdout, stderr: stderr + String(e.message ?? e) }));
    child.on("close", (code) => resolve({ status: code ?? 1, stdout, stderr }));
  });
}

/** The per-slide pictures of a target, in slide order: web's slides fully built, every page render made. */
export function slidePictures(dir, target) {
  if (!fs.existsSync(dir)) return [];
  const keep = target === "web" ? (f) => /^\d+\.png$/.test(f) : (f) => /\.png$/i.test(f) && !/^contact-/.test(f);
  return fs.readdirSync(dir).filter(keep).sort((a, b) => (Number.parseInt(a, 10) || 0) - (Number.parseInt(b, 10) || 0) || (a < b ? -1 : a > b ? 1 : 0)).map((f) => path.join(dir, f));
}

/** pt deck sheet <name> */
export async function sheet(argv, ctx) {
  const opts = parseArgs(argv, { target: "string", look: "string", "no-titles": "bool", per: "int", cols: "int", repo: "string" });
  if (opts.help) { ctx.out(SHEET_HELP + "\n"); return 0; }
  const [name, ...extra] = opts._;
  if (!name || extra.length) throw new PtError(SHEET_HELP);
  const target = opts.target ?? "web";
  if (!Object.hasOwn(TARGET_DIRS, target)) throw new PtError(`--target '${target}' is not one of ${Object.keys(TARGET_DIRS).join(", ")}`);
  const per = opts.per ?? SHEET_PER, cols = opts.cols ?? SHEET_COLS;
  if (per < 1 || cols < 1) throw new PtError("--per and --cols want 1 or more");
  const at = deckAt(name, { repo: opts.repo, cwd: ctx.cwd });
  const which = { look: opts.look ?? null, titles: !opts.noTitles };
  if (which.look !== null) lookName(which.look);
  const where = scratchOf(at, variantOf(which));
  const from = target === "web" ? where.web : where.render;
  const pictures = slidePictures(from, target);
  if (!pictures.length) throw new PtError(`no slide pictures in ${posix(path.relative(at.repo, from))}: run deck ${target === "web" ? "shots" : "render"} ${name}${variantFlags(which)} first`);

  const outDir = where.sheets(target);
  fs.mkdirSync(outDir, { recursive: true });
  // A shorter deck leaves no page of the longer one behind.
  for (const f of fs.readdirSync(outDir)) if (/^contact-\d+\.png$/.test(f)) fs.rmSync(path.join(outDir, f), { force: true });
  const pl = path.join(ctx.pluginRoot, "..", "design", "scripts", "pl.mjs");
  const run = ctx.spawn ?? runScript;
  const written = [];
  for (let k = 0; k * per < pictures.length; k++) {
    const out = path.join(outDir, `contact-${k + 1}.png`);
    const { status, stderr } = await run([pl, "sheet", "contact", ...pictures.slice(k * per, (k + 1) * per), "--cols", String(cols), "--out", out, "--json"], { cwd: at.repo, env: ctx.env });
    if (status !== 0) throw new PtError(`the contact sheet could not be made (pl.mjs sheet contact exited ${status})${stderr ? `: ${String(stderr).trim().split("\n")[0]}` : ""}`);
    written.push(out);
  }
  if (opts.json) ctx.out(JSON.stringify({ ok: true, deck: name, target, look: which.look, titles: which.titles, from, slides: pictures.length, sheets: written }, null, 2) + "\n");
  else ctx.out(written.map((f) => `wrote ${posix(path.relative(at.repo, f))}`).join("\n") + `\n${pictures.length} slides on ${written.length} sheet${written.length === 1 ? "" : "s"}, ${per} to a page\n`);
  return 0;
}

/** pt deck pdf <name> */
export async function pdf(argv, ctx) {
  const opts = parseArgs(argv, { notes: "bool", dark: "bool", out: "string", repo: "string" });
  if (opts.help) { ctx.out(PDF_HELP + "\n"); return 0; }
  const [name, ...extra] = opts._;
  if (!name || extra.length) throw new PtError(PDF_HELP);
  const at = deckAt(name, { repo: opts.repo, cwd: ctx.cwd });
  const deck = loadDeck(at);
  const { width, height } = deckShape(at, deck);
  const cam = camera(ctx);
  ensureScratch(at);
  const view = opts.notes ? "notes" : "print";
  const theme = opts.dark ? "dark" : deck.look?.dark ? "dark" : "light";
  const out = opts.out ? path.resolve(ctx.cwd, opts.out) : path.join(at.deliver, `${name}${opts.notes ? ".notes" : ""}.pdf`);
  const shot = {
    url: `/deck?${new URLSearchParams({ name, view, theme })}`,
    selector: "[data-pt-deck]",
    out,
    colorScheme: theme,
    viewport: { width, height },
    // A slide page is the stage's size; the notes pages take the size their own @page rule sets.
    pdf: opts.notes ? true : { width, height },
  };
  const result = await cam.take(at, [shot]);
  if (cameraFailed(result)) throw new PtError(NO_CAMERA);
  const done = result.shots.find((s) => s.out === out) ?? { ok: false, errors: ["the camera never got to it"], console: [] };
  const errors = done.errors ?? [], complaints = done.console ?? [];
  const ok = Boolean(done.ok) && !errors.length;
  const rel = posix(path.relative(at.repo, out));
  if (opts.json) ctx.out(JSON.stringify({ ok, deck: name, view, file: out, errors, console: complaints }, null, 2) + "\n");
  else ctx.out([...errors.map((e) => `error: ${e}`), ...complaints.map((c) => `console: ${c}`), ...(ok ? [`wrote ${rel}: ${deck.slides.length} ${opts.notes ? "notes pages" : "slides"}, one a page`] : [])].join("\n") + "\n");
  return ok ? 0 : 1;
}
