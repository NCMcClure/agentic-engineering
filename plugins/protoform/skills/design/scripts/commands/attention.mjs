// attention: what pulls the eye on one screen, per shot or per picture. Writes
// attention.<source>.json (the order of looks, the target's pull and rank, each
// region's share, how busy the screen is) and attention.<source>.png (the sheet)
// into the run folder. There is no gate here: the numbers say where the eye
// goes, and a journey's scorecard says whether that is a problem. The
// measurement is in lib/attention.mjs.
import fs from "node:fs";
import path from "node:path";
import { emit, parseArgs, PlError } from "../lib/args.mjs";
import { attentionLine, attentionSheet, isBox, measureAttention, viewportOf } from "../lib/attention.mjs";
import { findRoot, loadConfig, passFile, readJson, runsDir, selected, selectionOf, SELECTION_FLAGS, shotPath, writeJson } from "../lib/project.mjs";
import { thresholdsFor } from "../lib/first-use.mjs";
import { saliencyMap } from "../lib/saliency.mjs";
import { loadPicture, saveSheet } from "../lib/sheets.mjs";

const HELP = `usage: pl.mjs attention SELECTION | --file PATH... [--source ID] [--target NAME|x0,y0,x1,y1]
                         [--run NAME | --out DIR] [--no-sheet] [--json]

Measure what pulls the eye on each screen: the order of looks of a saliency model, how many are
strong, how busy the screen's edges are, and for the target and each region of shot.json its share
of the map against its area (pull), the look that first reaches it (rank), and what came before.

  SELECTION        shot names or globs, --shots a,b, --group NAME, --match GLOB, --all
  --file PATH      measure a picture by path instead (repeatable); no harness needed, and no
                   regions, so a target is a box
  --source ID      which picture of a shot (default: the config's first candidate)
  --target T       a region of each shot's shot.json, or a box x0,y0,x1,y1 in 0..1 of the frame
  --run NAME       the run folder under runs/ (default: attention)
  --out DIR        write the run here instead
  --no-sheet       write the numbers only, not the sheet
  --json           the documents as a JSON array, each with the paths written

Writes <run>/<shot>/attention.<source>.json and .png; for --file, the folder is the file's base
name. Prints one line per screen: <name>: strong 3, edges 0.071, target rank 4 pull 0.75.
Exit 0 when measured, 2 on a usage error (an unknown region, a bad box, a missing picture).`;

const FLAGS = {
  ...SELECTION_FLAGS, file: { type: "string", multi: true }, source: { type: "string" }, target: { type: "string" },
  run: { type: "string" }, out: { type: "string" }, "no-sheet": { type: "bool" }, json: { type: "bool" },
};

/** --target as a box when it has commas, else null. */
function targetBox(text) {
  if (!text.includes(",")) return null;
  const v = text.split(",").map((s) => (s.trim() === "" ? NaN : Number(s)));
  if (!isBox(v)) throw new PlError(`--target '${text}': write a region name, or x0,y0,x1,y1 in 0..1 of the frame with x0 < x1 and y0 < y1`);
  return v;
}

const exists = (file, what) => { if (!fs.existsSync(file)) throw new PlError(`no such picture: ${file}${what ? ` (${what})` : ""}`); return file; };

// The screens to measure, each with its picture, regions, viewport and target, all checked before anything is measured.
function screens(opts, root, config, source) {
  const box = opts.target === undefined ? null : targetBox(opts.target);
  if (opts.file.length) {
    if (opts._.length || opts.shots.length || opts.group || opts.all) throw new PlError("give a shot selection or --file pictures, not both");
    if (opts.target !== undefined && !box) throw new PlError(`--target '${opts.target}': a --file picture has no regions, so give the target as x0,y0,x1,y1 in 0..1`);
    return opts.file.map((f) => {
      const picture = exists(path.resolve(f));
      return { name: path.basename(picture).replace(/\.[^.]+$/, ""), picture, regions: {}, viewport: null, target: box ? { name: null, box } : null, notes: [] };
    });
  }
  return selected(selectionOf(opts), root, config).map((shot) => {
    const dir = shotPath(shot, root, config);
    const doc = readJson(path.join(dir, "shot.json"), {}) ?? {};
    const regions = {}, notes = [];
    for (const [name, b] of Object.entries(doc.regions && typeof doc.regions === "object" ? doc.regions : {})) {
      if (isBox(b)) regions[name] = b;
      else notes.push(`region '${name}' of shot.json is not a 0..1 box: left out`);
    }
    let target = null;
    if (box) target = { name: null, box };
    else if (opts.target !== undefined) {
      if (!(opts.target in regions)) throw new PlError(`${shot}: no region '${opts.target}' in shot.json (have: ${Object.keys(regions).join(", ") || "none"}); or give the target as x0,y0,x1,y1`);
      target = { name: opts.target, box: regions[opts.target] };
    }
    const picture = exists(passFile(dir, source), `shot ${shot}, source ${source}`);
    return { name: shot, picture, regions, viewport: viewportOf(doc.meta?.viewport), target, notes };
  });
}

export async function run(argv) {
  const opts = parseArgs(argv, FLAGS);
  if (opts.help) { emit(null, false, HELP); return 0; }
  const root = findRoot();
  const config = loadConfig(root, { required: !opts.file.length });
  // The strong share first-use scores with, so one screen gets one count from either command.
  const { strongShare } = thresholdsFor(config).thresholds;
  const source = opts.source ?? config.candidates[0];
  const list = screens(opts, root, config, source);
  const runDir = opts.out ? path.resolve(opts.out) : path.join(runsDir(root), opts.run ?? "attention");

  const docs = [], lines = [];
  for (const s of list) {
    const img = loadPicture(s.picture);
    const saliency = saliencyMap(img);
    const doc = measureAttention(img, { regions: s.regions, target: s.target, viewport: s.viewport, saliency, strongShare });
    doc.notes.unshift(...s.notes);
    const json = path.join(runDir, s.name, `attention.${source}.json`);
    writeJson(json, { name: s.name, source, ...doc });
    const sheet = opts.noSheet ? null
      : saveSheet(attentionSheet(img, doc, { saliency, title: s.name, strongShare }), path.join(runDir, s.name, `attention.${source}.png`));
    docs.push({ name: s.name, source, picture: s.picture, json, sheet, ...doc });
    lines.push(`${s.name}: ${attentionLine(doc)}`);
  }
  lines.push(`${docs.length} screen${docs.length === 1 ? "" : "s"} measured -> ${runDir}`);
  emit(docs, opts.json, lines.join("\n"));
  return 0;
}
