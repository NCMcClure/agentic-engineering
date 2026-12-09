// journey: the path a first-time visitor should take, as a file. check holds
// the file to its limits and warns where it would hand the blind reader an
// answer; sheet draws its screens in a strip with each target boxed; model
// writes it as a picture-this figure model. The file and its limits are in
// lib/journey.mjs.
import path from "node:path";
import { emit, parseArgs, PlError } from "../lib/args.mjs";
import { checkJourney, journeyModel, journeySheet, journeySource, loadJourney, resolveStep } from "../lib/journey.mjs";
import { findRoot, loadConfig, readJson, runsDir, writeJson, NAME_RX } from "../lib/project.mjs";
import { MAX_WIDTH, saveSheet } from "../lib/sheets.mjs";

const HELP = `usage: pl.mjs journey <check|sheet|model> <name|file> [options]

  check NAME|FILE [--source ID] [--json]
      hold a journey to its limits: errors (exit 1) and warnings (exit 0)
  sheet NAME|FILE [--source ID] [--out FILE] [--max-width PX] [--json]
      draw its screens in order, each target boxed, to
      .agents/perceptual/runs/journeys/<name>.sheet.png
  model NAME|FILE [--run RUN] [--out FILE] [--json]
      write it as a picture-this model, to .agents/perceptual/runs/journeys/<name>.model.json;
      with --run, the weakest step and each step's numbers come from
      .agents/perceptual/runs/<RUN>/first-use.<name>.json. Exit 1 when it cannot fit.

A NAME is .agents/perceptual/journeys/<name>.json. A FILE (a path with a '/' or ending .json) is read
from the folder you are in. A step's image path is from the project root. The source is --source,
else the journey's own, else the config's first candidate.`;

const SUBS = {
  check: { source: { type: "string" }, json: { type: "bool" } },
  sheet: { source: { type: "string" }, out: { type: "string" }, "max-width": { type: "int", default: MAX_WIDTH }, json: { type: "bool" } },
  model: { run: { type: "string" }, out: { type: "string" }, json: { type: "bool" } },
};
const sub = (kind) => `usage: ${HELP.split("\n").find((l) => l.trim().startsWith(kind + " "))?.trim().replace(/^/, `pl.mjs journey `) ?? ""}`;

const looksLikePath = (w) => /[\\/]/.test(w) || w.endsWith(".json");

export async function run(argv) {
  const [kind, ...rest] = argv;
  if (!kind) throw new PlError(HELP);
  if (kind === "--help" || kind === "-h") { emit(null, false, HELP); return 0; }
  if (!SUBS[kind]) throw new PlError(`unknown journey subcommand '${kind}' (check, sheet, model)\n${HELP}`);
  const opts = parseArgs(rest, SUBS[kind]);
  if (opts.help) { emit(null, false, `${sub(kind)}\n\n${HELP}`); return 0; }
  if (opts._.length !== 1) throw new PlError(`journey ${kind} takes one journey, a name or a file`);
  if (opts.maxWidth !== undefined && opts.maxWidth < 200) throw new PlError("--max-width wants 200 or more");

  const root = findRoot();
  const config = loadConfig(root);
  const word = opts._[0];
  const { doc, file } = loadJourney(root, looksLikePath(word) ? path.resolve(word) : word);
  // Named as walk and score name it, by the journey's own name; the file's name only when that is unusable.
  const name = typeof doc?.name === "string" && NAME_RX.test(doc.name) ? doc.name : path.basename(file).replace(/\.json$/, "");
  const source = journeySource(doc, config, opts.source ?? null);
  const checked = checkJourney(doc, { root, config, source });
  const out = (which) => (opts.out ? path.resolve(opts.out) : path.join(runsDir(root), "journeys", `${name}.${which}`));

  if (kind === "check") {
    const lines = [...checked.errors.map((e) => `error: ${e}`), ...checked.warnings.map((w) => `warning: ${w}`)];
    lines.push(`${name}: ${checked.errors.length} error${checked.errors.length === 1 ? "" : "s"}, ${checked.warnings.length} warning${checked.warnings.length === 1 ? "" : "s"}`);
    emit({ file, ...checked }, opts.json, lines.join("\n"));
    return checked.errors.length ? 1 : 0;
  }

  if (kind === "sheet") {
    if (!Array.isArray(doc?.steps) || !doc.steps.length) throw new PlError(`${file} has no steps: nothing to draw (write at least one)`);
    const resolved = doc.steps.map((s) => resolveStep(s, { root, config, source }));
    const sheet = saveSheet(journeySheet(doc, resolved, { maxWidth: opts.maxWidth }), out("sheet.png"));
    emit({ sheet }, opts.json, sheet);
    return 0;
  }

  // model
  let report = null;
  if (opts.run) {
    const reportFile = path.join(runsDir(root), opts.run, `first-use.${name}.json`);
    report = readJson(reportFile, null);
    if (!report) throw new PlError(`no report at ${reportFile}: run first-use for this journey first`);
  }
  if (checked.errors.length) {
    emit({ error: "the journey has errors", errors: checked.errors }, opts.json, checked.errors.map((e) => `error: ${e}`).join("\n"));
    return 1;
  }
  const { model, error } = journeyModel(doc, report);
  if (error) {
    if (opts.json) emit({ error }, true);
    else process.stderr.write(`${error}\n`);
    return 1;
  }
  const target = out("model.json");
  writeJson(target, model);
  emit({ model: target }, opts.json, target);
  return 0;
}
