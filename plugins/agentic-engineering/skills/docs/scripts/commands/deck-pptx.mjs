// pt deck pptx and pt deck render: a deck as a PowerPoint file with native
// tables and charts, and that file rendered to pages for someone to look at.
//
// pptx plans the file (lib/deck-pptx.mjs), runs the builder installed by
// `pt setup --pptx` (pptx/write.mjs in the data folder) on the plan, reads
// the file back, and checks its text. render converts the file with
// LibreOffice and pdftoppm (lib/office.mjs). Neither claims a check it did
// not run: nobody has looked at a slide until a render was looked at.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PtError, parseArgs } from "../lib/args.mjs";
import { readConfig } from "../lib/config.mjs";
import { dataHome } from "../lib/home.mjs";
import { BLOCKING, checkDump, dumpMarkdown, dumpPptx, planPptx } from "../lib/deck-pptx.mjs";
import { resolveLook } from "../lib/deck-look.mjs";
import { pptxLayout, pptxState, syncPptx } from "../lib/pptx-home.mjs";
import { PDFTOPPM_TIMEOUT_MS, SOFFICE_TIMEOUT_MS, findPdftoppm, findSoffice, pdfPages, pdftoppmArgs, runTool, sofficeArgs } from "../lib/office.mjs";
import { childEnv } from "../lib/studio.mjs";
import { readZip } from "../lib/zip.mjs";
import { deckAt, ensureScratch, loadDeck, loadPlan, readPin } from "./deck.mjs";

const LOOK_NAME = /^[a-z0-9][a-z0-9-]*$/i;

const PPTX_HELP = `usage: node pt.mjs deck pptx <name> [--out <file>] [--look <id>] [--no-titles] [--repo <dir>] [--json]

Writes the deck as a PowerPoint file: one slide master per frame, titles in
title placeholders, bullets as bullet runs, tables and charts as native
PowerPoint tables and charts (bar, line, pie), a figure as its still, a clip
as its poster, and each slide's notes.said as its speaker notes. Then reads
the file back and checks its text. Needs the builder: pt setup --pptx.

  --out         where the file goes (default .agents/narrative/<name>/out/<name>.pptx)
  --look        build with the candidate look looks/<id>.json merged over the deck's
  --no-titles   leave every slide's title off, for a reader who must not be told
                (default file: <name>.no-titles.pptx in the deck's scratch folder)

Writes text.md (each slide's text, tables, charts and notes) and checks.json
in the deck's scratch folder. A text box whose estimated lines pass its
height is a note, and an estimate. Nobody has looked at a slide: deck render.
Exit codes: 0 written and the checks found nothing, 1 a check found something
(the file is still written) or the plan is missing a still or an image (it is
not), 2 the builder is not installed, usage, or environment.`;

const RENDER_HELP = `usage: node pt.mjs deck render <name> [--file <pptx>] [--dpi 96] [--repo <dir>] [--json]

Renders the .pptx with LibreOffice (soffice) to render/<name>.pdf in the
deck's scratch folder, then to one picture a page, render/NN.png, with
pdftoppm. soffice is looked for in PT_SOFFICE, on PATH (soffice, libreoffice),
in the macOS application bundle, and in the Windows program folders.

  --file   the .pptx (default .agents/narrative/<name>/out/<name>.pptx)
  --dpi    the page pictures' resolution (default 96: a 16:9 page is 1280 wide)

Without pdftoppm the PDF is all there is: read it page by page. Without
LibreOffice the visual check was not run, and it says so.
Exit codes: 0 rendered (pictures, or the PDF alone), 1 LibreOffice ran and
gave nothing, or a page count that is not the deck's, 2 not run, usage, or
environment.`;

/** The visual check's three outcomes, as JSON reports them. */
export const VISUAL = Object.freeze({ IMAGES: "images", PDF: "pdf only", NOT_RUN: "not run" });

/** The exact sentences the render prints. */
export const RENDER_SAYS = Object.freeze({
  notRun: "the visual check was not run: LibreOffice (`soffice`) was not found on PATH or in its usual place. Install it or set PT_SOFFICE. The file was built and its text checks ran; nobody has looked at a slide.",
  pdfOnly: (pdf, pages) => `rendered ${pdf} (${pages} page${pages === 1 ? "" : "s"}). Page images were not made because \`pdftoppm\` is not on PATH: read the PDF page by page. Contact sheets were not made.`,
  images: (dir, n, pdf) => `rendered ${n} page${n === 1 ? "" : "s"} to ${dir}/ (01.png on) and ${pdf}. Nobody has looked at them yet: open each page, or lay them out with deck sheet --target pptx.`,
  fonts: "LibreOffice substitutes a font it lacks, so a page can show more or less overflow than PowerPoint will.",
});

const posix = (p) => p.split(path.sep).join("/");
const json = (ctx, doc) => ctx.out(JSON.stringify(doc, null, 2) + "\n");
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** The pixel size of a PNG, JPEG or GIF, or null: read from its header, nothing decoded. */
export function imageSize(buf) {
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf.length >= 10 && buf.toString("latin1", 0, 3) === "GIF") return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}

/** The deck's look, with a candidate look's file merged over it. */
function lookOf(at, deck, id) {
  const base = isObject(deck.look) ? deck.look : {};
  if (id === undefined) return base;
  if (!LOOK_NAME.test(id)) throw new PtError(`--look '${id}' is not a look's name: the stem of a file in the deck's looks/ folder`);
  const file = path.join(at.scratch, "looks", `${id}.json`);
  if (!fs.existsSync(file)) throw new PtError(`no look '${id}': ${posix(path.relative(at.repo, file))} is not there`);
  let over;
  try { over = JSON.parse(fs.readFileSync(file, "utf8")); } catch { throw new PtError(`${posix(path.relative(at.repo, file))} is not JSON`, 1); }
  if (!isObject(over)) throw new PtError(`${posix(path.relative(at.repo, file))} is not a JSON object`, 1);
  return { ...base, ...over, roles: { ...(isObject(base.roles) ? base.roles : {}), ...(isObject(over.roles) ? over.roles : {}) } };
}

/** The text of each token file the pin names, inside the repo. */
function tokenFilesOf(repo, pin) {
  const files = {};
  for (const rel of Array.isArray(pin?.tokens) ? pin.tokens : []) {
    if (typeof rel !== "string") continue;
    const file = path.resolve(repo, rel);
    if (!file.startsWith(path.resolve(repo) + path.sep)) continue;
    try { files[rel] = fs.readFileSync(file, "utf8"); } catch { /* not there: its tokens fall back, with a note */ }
  }
  return files;
}

/** The pictures the deck places: each figure's still and each image or poster in the repo, with their sizes. */
function assetsOf(at, deck, dark) {
  const figures = {}, images = {};
  let stillsDir;
  try { stillsDir = readConfig(at.repo).stillsDir; } catch { stillsDir = null; }
  const sized = (file) => {
    try { return { path: file, ...(imageSize(fs.readFileSync(file)) ?? {}) }; } catch { return null; }
  };
  for (const slide of Array.isArray(deck.slides) ? deck.slides : []) {
    for (const block of Array.isArray(slide?.blocks) ? slide.blocks : []) {
      if (!isObject(block)) continue;
      if (block.kind === "figure" && typeof block.name === "string" && stillsDir) {
        const file = path.join(at.repo, stillsDir, `${block.name}.${dark ? "dark" : "light"}.png`);
        const asset = fs.existsSync(file) ? sized(file) : null;
        if (asset) figures[block.name] = asset;
      }
      for (const rel of block.kind === "image" ? [block.src] : block.kind === "clip" ? [block.poster] : []) {
        if (typeof rel !== "string") continue;
        const file = path.resolve(at.repo, rel);
        if (!file.startsWith(path.resolve(at.repo) + path.sep) || !fs.existsSync(file)) continue;
        const asset = sized(file);
        if (asset) images[rel] = asset;
      }
    }
  }
  return { figures, images };
}

/** The installed builder's state, or the exit-2 message when it cannot run. */
function builderProblem(home, pluginRoot) {
  const state = pptxState(home, pluginRoot);
  if (state === "ready") return null;
  if (state === "stale") return "the .pptx builder is out of date (the plugin was updated): run `pt setup --pptx --yes` to bring it level, then build again";
  return "the .pptx builder is not installed: run `pt setup --pptx` to see what it downloads, then `pt setup --pptx --yes` on the person's yes";
}

/** pt deck pptx <name> */
export async function pptx(argv, ctx) {
  const opts = parseArgs(argv, { out: "string", look: "string", "no-titles": "bool", repo: "string" });
  if (opts.help) { ctx.out(PPTX_HELP + "\n"); return 0; }
  const [name, ...extra] = opts._;
  if (!name || extra.length) throw new PtError(PPTX_HELP);
  const at = deckAt(name, { repo: opts.repo, cwd: ctx.cwd });
  const deck = loadDeck(at);
  if (!isObject(deck)) throw new PtError(`${posix(path.relative(at.repo, at.deckFile))} is not a JSON object`, 1);
  const plan = loadPlan(at);
  const home = dataHome(ctx.env);
  const missing = builderProblem(home, ctx.pluginRoot);
  if (missing) {
    if (opts.json) json(ctx, { ok: false, installed: pptxState(home, ctx.pluginRoot), error: missing });
    else ctx.err(missing + "\n");
    return 2;
  }

  const rawLook = lookOf(at, deck, opts.look);
  const { pin, pinProblem } = readPin(at.repo);
  const look = resolveLook(rawLook, { pin, pinProblem, tokenFiles: pin ? tokenFilesOf(at.repo, pin) : {} });
  const titles = !opts.noTitles;
  const spec = planPptx(deck, plan, look, { ...assetsOf(at, deck, look.dark), titles });
  const blocking = spec.problems.filter((p) => BLOCKING.includes(p.code));
  const planNotes = spec.problems.filter((p) => !BLOCKING.includes(p.code));
  const noteLines = [...look.notes.map((n) => `note: look: ${n}`), ...planNotes.map((p) => `note: ${p.code}: ${p.message}`)];
  if (blocking.length) {
    const lines = [...blocking.map((p) => `error: ${p.code}: ${p.message}`), `nothing written: ${blocking.length} slide${blocking.length === 1 ? "" : "s"} would be missing what ${blocking.length === 1 ? "it shows" : "they show"}`];
    if (opts.json) json(ctx, { ok: false, written: false, problems: blocking, notes: noteLines });
    else ctx.out([...noteLines, ...lines].join("\n") + "\n");
    return 1;
  }

  const scratch = ensureScratch(at);
  const outFile = opts.out ? path.resolve(ctx.cwd, opts.out) : titles ? path.join(at.deliver, `${name}.pptx`) : path.join(scratch, `${name}.no-titles.pptx`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const specFile = path.join(scratch, "pptx-spec.json");
  fs.writeFileSync(specFile, JSON.stringify(spec, null, 2) + "\n");
  syncPptx(home, ctx.pluginRoot);
  const builder = pptxLayout(home);
  const node = ctx.node ?? ((args, options) => runTool(process.execPath, args, { ...options, timeoutMs: SOFFICE_TIMEOUT_MS }));
  fs.rmSync(outFile, { force: true });
  const ran = await node([builder.write, specFile, outFile], { cwd: builder.dir, env: childEnv(ctx.env) });
  const said = (() => { try { return JSON.parse(String(ran.stdout ?? "").trim().split("\n").at(-1)); } catch { return null; } })();
  if (ran.status !== 0 || !fs.existsSync(outFile)) {
    const why = said?.error ?? String(ran.stderr ?? "").trim().split("\n").slice(-3).join(" ") ?? "";
    throw new PtError(`the .pptx builder did not write ${posix(path.relative(at.repo, outFile))} (exit ${ran.status}${ran.timedOut ? ", timed out" : ""})${why ? `: ${why}` : ""}`);
  }

  // Read it back: the text of every slide, then the checks on that text.
  const dump = dumpPptx(readZip(fs.readFileSync(outFile)));
  const textFile = path.join(scratch, "text.md");
  fs.writeFileSync(textFile, `# ${name}: the text of ${posix(path.relative(at.repo, outFile))}\n\n${dumpMarkdown(dump)}`);
  const result = checkDump(deck, dump, { titles });
  const checksFile = path.join(scratch, "checks.json");
  const rel = posix(path.relative(at.repo, outFile));
  fs.writeFileSync(checksFile, JSON.stringify({ target: "pptx", file: rel, titles, ok: result.ok, slides: result.slides, tables: result.tables, charts: result.charts, findings: result.findings, notes: noteLines, estimates: spec.estimates, visualCheck: VISUAL.NOT_RUN }, null, 2) + "\n");
  const where = `text.md and checks.json are in ${posix(path.relative(at.repo, scratch))}/`;
  if (opts.json) json(ctx, { ok: result.ok, written: true, file: rel, text: posix(path.relative(at.repo, textFile)), checks: posix(path.relative(at.repo, checksFile)), ...result, notes: noteLines });
  else {
    ctx.out([
      `wrote ${rel}`,
      ...noteLines,
      ...result.findings.map((f) => `error: ${f.code}: ${f.message}`),
      result.ok ? result.pass : `${result.findings.length} finding${result.findings.length === 1 ? "" : "s"}: the file was written all the same; fix the deck and build again. ${where}`,
      ...(result.ok ? [where] : []),
    ].join("\n") + "\n");
  }
  return result.ok ? 0 : 1;
}

/** pt deck render <name> */
export async function render(argv, ctx) {
  const opts = parseArgs(argv, { file: "string", dpi: "int", repo: "string" });
  if (opts.help) { ctx.out(RENDER_HELP + "\n"); return 0; }
  const [name, ...extra] = opts._;
  if (!name || extra.length) throw new PtError(RENDER_HELP);
  const dpi = opts.dpi ?? 96;
  if (!(dpi >= 24 && dpi <= 600)) throw new PtError(`--dpi ${dpi}: a resolution from 24 to 600`);
  const at = deckAt(name, { repo: opts.repo, cwd: ctx.cwd });
  const deck = loadDeck(at);
  const slides = Array.isArray(deck?.slides) ? deck.slides.length : 0;
  const file = opts.file ? path.resolve(ctx.cwd, opts.file) : path.join(at.deliver, `${name}.pptx`);
  const relFile = posix(path.relative(at.repo, file));
  if (!fs.existsSync(file)) throw new PtError(`no .pptx at ${relFile}: build it with deck pptx ${name}`);

  const soffice = (ctx.findSoffice ?? findSoffice)({ env: ctx.env });
  if (!soffice.path) {
    if (opts.json) json(ctx, { ok: false, visualCheck: VISUAL.NOT_RUN, missing: ["soffice"], looked: soffice.looked, file: relFile });
    else ctx.out(RENDER_SAYS.notRun + "\n");
    return 2;
  }
  const run = ctx.run ?? runTool;
  const scratch = ensureScratch(at);
  const dir = path.join(scratch, "render");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const relDir = posix(path.relative(at.repo, dir));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "pt-soffice-"));
  let office;
  try {
    office = await run(soffice.path, sofficeArgs(file, dir, profile), { cwd: dir, env: ctx.env, timeoutMs: SOFFICE_TIMEOUT_MS });
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
  const written = path.join(dir, `${path.basename(file, path.extname(file))}.pdf`);
  const pdf = path.join(dir, `${name}.pdf`);
  if (fs.existsSync(written) && written !== pdf) fs.renameSync(written, pdf);
  const relPdf = posix(path.relative(at.repo, pdf));
  const fail = (message, extraDoc = {}) => {
    if (opts.json) json(ctx, { ok: false, visualCheck: "failed", file: relFile, error: message, ...extraDoc });
    else ctx.out(message + "\n");
    return 1;
  };
  if (office.status !== 0 || !fs.existsSync(pdf) || fs.statSync(pdf).size === 0) {
    const last = String(office.stderr ?? "").trim().split("\n").slice(-2).join(" ");
    return fail(`LibreOffice ran and wrote no PDF of ${relFile} (exit ${office.status}${office.timedOut ? `, stopped after ${SOFFICE_TIMEOUT_MS / 1000} seconds` : ""})${last ? `: ${last}` : ""}. Nobody has looked at a slide.`);
  }

  const pdftoppm = (ctx.findPdftoppm ?? findPdftoppm)({ env: ctx.env });
  if (!pdftoppm) {
    const pages = pdfPages(fs.readFileSync(pdf));
    if (pages !== slides) return fail(`the render has ${pages} page${pages === 1 ? "" : "s"} and the deck ${slides} slides: ${relPdf} does not show the deck slide for slide. Nobody has looked at a slide.`, { pdf: relPdf, pages, slides });
    if (opts.json) json(ctx, { ok: true, visualCheck: VISUAL.PDF, missing: ["pdftoppm"], file: relFile, pdf: relPdf, pages, slides });
    else ctx.out([RENDER_SAYS.pdfOnly(relPdf, pages), RENDER_SAYS.fonts].join("\n") + "\n");
    return 0;
  }
  const pictures = await run(pdftoppm, pdftoppmArgs(pdf, path.join(dir, "page"), dpi), { cwd: dir, env: ctx.env, timeoutMs: PDFTOPPM_TIMEOUT_MS });
  const made = fs.readdirSync(dir).map((f) => [f, /^page-(\d+)\.png$/.exec(f)]).filter(([, m]) => m).sort((a, b) => Number(a[1][1]) - Number(b[1][1]));
  if (pictures.status !== 0 || !made.length) return fail(`pdftoppm ran and made no page pictures of ${relPdf} (exit ${pictures.status}): read the PDF page by page. Nobody has looked at a slide.`, { pdf: relPdf });
  const width = Math.max(2, String(made.length).length);
  const images = made.map(([f], i) => {
    const to = `${String(i + 1).padStart(width, "0")}.png`;
    fs.renameSync(path.join(dir, f), path.join(dir, to));
    return `${relDir}/${to}`;
  });
  if (images.length !== slides) return fail(`the render has ${images.length} page${images.length === 1 ? "" : "s"} and the deck ${slides} slides: the pictures in ${relDir}/ do not match the deck slide for slide. Nobody has looked at a slide.`, { pdf: relPdf, pages: images.length, slides, images });
  if (opts.json) json(ctx, { ok: true, visualCheck: VISUAL.IMAGES, file: relFile, pdf: relPdf, pages: images.length, slides, images });
  else ctx.out([RENDER_SAYS.images(relDir, images.length, relPdf), RENDER_SAYS.fonts].join("\n") + "\n");
  return 0;
}
