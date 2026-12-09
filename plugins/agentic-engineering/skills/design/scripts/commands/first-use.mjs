// first-use: a journey walked cold. walk copies each step's picture to a
// neutral name and writes the prompt a blind reader is given, keeping the key
// apart; score measures what pulls the eye on each step, scores the readers'
// answers against the journey, and writes the findings, a scorecard, and what
// moved since an earlier run. Nothing gates: it exits 0 whenever it scored. The
// thresholds, scoring and findings are in lib/first-use.mjs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { emit, parseArgs, PlError } from "../lib/args.mjs";
import { attentionLine, attentionSheet, isBox, measureAttention } from "../lib/attention.mjs";
import { checkAnswers, deltas, rankFindings, scoreAnswer, scorecard, stepFindings, summariseReaders, thresholdsFor, walkPrompt } from "../lib/first-use.mjs";
import { readImage, resize, writePng } from "../lib/image.mjs";
import { checkJourney, journeyHash, journeySheet, journeySource, loadJourney, resolveStep } from "../lib/journey.mjs";
import { findRoot, loadConfig, readJson, runsDir, timestamp, writeJson } from "../lib/project.mjs";
import { MODEL, saliencyMap } from "../lib/saliency.mjs";
import { loadPicture, MAX_WIDTH, saveSheet } from "../lib/sheets.mjs";

const HELP = `usage: pl.mjs first-use <walk|score> <name|file> [options]

  walk NAME|FILE [--source ID] [--json]
      copy each step's picture, no wider than ${MAX_WIDTH} px, to screen.png in a folder of its own under the
      OS temp directory, and print the prompt to give a blind reader for each step. The key (which
      picture is which step) goes to .agents/perceptual/runs/first-use/<name>.walk.json, apart from
      the folders. Hand a reader only its picture path and prompt.
  score NAME|FILE [--answers FILE] [--source ID] [--run NAME | --out DIR] [--against RUN]
                  [--no-sheets] [--json]
      measure what pulls the eye on each step, score the readers' answers against each step's target,
      and write .agents/perceptual/runs/<run>/first-use.<name>.json with the scorecard and the findings
      ranked worst first. --run defaults to the clock, so earlier runs stay. Deltas are against --against,
      else the newest other run that has a report for this journey. Without --answers the cold walk
      was not run and the findings are from pixels only.

The answers file: { "journey": NAME, "by": "agentic-engineering:first-timer" | "person",
  "answers": { "<step id>": [ { "purpose", "purposeMatch": "yes"|"partly"|"no",
  "act": { "what", "label", "point": [x, y] | null, "sure" }, "alternatives", "unclear" } ] } }

A NAME is .agents/perceptual/journeys/<name>.json. A FILE (a path with a '/' or ending .json) is read
from the folder you are in. A step's image path is from the project root. Thresholds can be set in
config.json under firstUse.thresholds. Exit 0 when it walked or scored (findings included), 2 on a
usage error, a journey with errors, a missing picture, or malformed answers.`;

const SUBS = {
  walk: { source: { type: "string" }, json: { type: "bool" } },
  score: {
    answers: { type: "string" }, source: { type: "string" }, run: { type: "string" }, out: { type: "string" }, against: { type: "string" },
    "no-sheets": { type: "bool" }, json: { type: "bool" },
  },
};

const looksLikePath = (w) => /[\\/]/.test(w) || w.endsWith(".json");
const report = (name) => `first-use.${name}.json`;

/** The journey loaded and checked, with each step's picture resolved and present; a PlError says what to fix. */
function prepare(opts) {
  if (opts._.length !== 1) throw new PlError("first-use takes one journey, a name or a file");
  const root = findRoot();
  const config = loadConfig(root);
  const word = opts._[0];
  const { doc, file } = loadJourney(root, looksLikePath(word) ? path.resolve(word) : word);
  const source = journeySource(doc, config, opts.source ?? null);
  const { errors } = checkJourney(doc, { root, config, source });
  if (errors.length) throw new PlError(`${file} has errors:\n${errors.map((e) => `  ${e}`).join("\n")}`);
  const resolved = doc.steps.map((s) => resolveStep(s, { root, config, source }));
  doc.steps.forEach((s, i) => {
    if (!resolved[i].exists) throw new PlError(`step '${s.id}': no picture at ${resolved[i].image}: render the shot or capture the screen first`);
  });
  return { root, config, doc, file, source, resolved };
}

// ---- walk -----------------------------------------------------------------------------------------------

function walk(opts) {
  const { root, doc, source, resolved } = prepare(opts);
  const steps = doc.steps.map((step, i) => {
    let img = loadPicture(resolved[i].image);
    if (img.width > MAX_WIDTH) img = resize(img, MAX_WIDTH, Math.max(1, Math.round((img.height * MAX_WIDTH) / img.width)), { area: true });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pl-walk-"));
    const image = path.join(dir, "screen.png");
    writePng(image, img);
    return { step: step.id, image, from: resolved[i].image, prompt: walkPrompt(doc, step, image) };
  });
  const key = path.join(runsDir(root), "first-use", `${doc.name}.walk.json`);
  writeJson(key, { journey: doc.name, made: new Date().toISOString(), source, steps: steps.map(({ step, image, from }) => ({ step, image, from })) });
  const out = { journey: doc.name, key, steps: steps.map(({ step, image, prompt }) => ({ step, image, prompt })) };
  emit(out, opts.json, [...out.steps.map((s) => `step ${s.step}\n${s.prompt}`), `key (not for the readers): ${key}`].join("\n\n"));
  return 0;
}

// ---- score ----------------------------------------------------------------------------------------------

/** The newest run folder, by name, other than `runDir`, that holds a report for this journey. */
function earlierRun(root, name, runDir) {
  const base = runsDir(root);
  let names = [];
  try { names = fs.readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { /* no runs yet */ }
  // The newest by when its report was made; a run's folder name says nothing about when (--run names it freely).
  const made = (n) => { const doc = readJson(path.join(base, n, report(name))); return typeof doc?.made === "string" ? doc.made : ""; };
  return names
    .filter((n) => path.resolve(base, n) !== runDir && fs.existsSync(path.join(base, n, report(name))))
    .map((n) => ({ n, made: made(n) }))
    .sort((x, y) => (x.made < y.made ? 1 : x.made > y.made ? -1 : x.n < y.n ? 1 : -1))[0]?.n ?? null;
}

function runName(root, name, opts) {
  if (opts.out) return { runDir: path.resolve(opts.out), run: path.basename(path.resolve(opts.out)) };
  const base = runsDir(root);
  if (opts.run) return { runDir: path.join(base, opts.run), run: opts.run };
  let run = timestamp(), n = 1;
  while (fs.existsSync(path.join(base, run, report(name)))) run = `${timestamp()}-${++n}`;
  return { runDir: path.join(base, run), run };
}

const plainDelta = ([a, b]) => `${a ?? "none"} -> ${b ?? "none"}`;

function summary(rep) {
  const c = rep.scorecard;
  const head = `${rep.journey} (${rep.source}, run ${rep.run}): ${c.steps} steps against a budget of ${c.budget}, readers ${c.readers}, `
    + `reach ${c.reach === null ? "unknown" : `${c.reach}/${c.steps}`}, looks to value ${c.looksToValue}, weakest ${c.weakest ?? "none"}`;
  const lines = [head];
  if (!rep.findings.length) lines.push("no findings");
  for (const f of rep.findings) lines.push(`${f.rank}. [tier ${f.tier}] ${f.step ?? "journey"} ${f.kind}: ${f.evidence}`);
  for (const s of rep.steps) if (s.attention) lines.push(`${s.id}: ${s.line}`);
  if (rep.deltas) {
    const d = rep.deltas;
    lines.push(`against ${rep.against}: resolved ${d.findings.resolved.join(", ") || "none"}; new ${d.findings.new.join(", ") || "none"}; still ${d.findings.still.join(", ") || "none"}`);
    for (const [key, v] of Object.entries(d.scorecard)) lines.push(`  ${key}: ${plainDelta(v)}`);
    for (const [id, moved] of Object.entries(d.steps)) lines.push(`  ${id}: ${Object.entries(moved).map(([k, v]) => `${k} ${plainDelta(v.map((x) => (typeof x === "number" ? Number(x.toFixed(3)) : x)))}`).join(", ")}`);
    lines.push(...d.notes.map((n) => `note: ${n}`));
  }
  return lines;
}

function score(opts) {
  const { root, config, doc, source, resolved } = prepare(opts);
  const { thresholds, notes: thresholdNotes } = thresholdsFor(config);
  let answers = {}, by = null;
  if (opts.answers) {
    const file = path.resolve(opts.answers);
    if (!fs.existsSync(file)) throw new PlError(`no answers at ${file}: write them (see --help), or score without --answers`);
    const given = readJson(file);
    answers = checkAnswers(given, doc);
    by = typeof given.by === "string" ? given.by : null;
  }
  const { runDir, run } = runName(root, doc.name, opts);
  const notes = [...thresholdNotes];
  if (!Object.values(answers).some((l) => l.length)) notes.push("No reader answers: the cold walk was not run, so these findings are from pixels only.");

  const steps = doc.steps.map((step, i) => {
    const r = resolved[i];
    const regions = Object.fromEntries(Object.entries(r.regions).filter(([, b]) => isBox(b)));
    const img = loadPicture(r.image);
    const saliency = saliencyMap(img);
    const target = r.box ? { name: typeof step.target === "string" ? step.target : null, box: r.box } : null;
    const att = measureAttention(img, { regions, target, viewport: r.viewport, strongShare: thresholds.strongShare, saliency });
    const attention = path.join(runDir, step.id, `attention.${source}.json`);
    writeJson(attention, { name: step.id, source, ...att });

    const scored = (answers[step.id] ?? []).map((a) => scoreAnswer(step, a, r.box, regions, thresholds));
    const readers = summariseReaders(scored);
    const sheet = opts.noSheets ? null
      : saveSheet(attentionSheet(img, att, {
        saliency, title: step.id, strongShare: thresholds.strongShare,
        readers: scored.filter((a) => a.point).map((a) => ({ point: a.point, hit: a.where === "hit" })),
      }), path.join(runDir, step.id, `attention.${source}.png`));

    const t = att.target;
    const doc2 = {
      id: step.id, screen: step.screen, attention, sheet,
      target: t ? { rank: t.rank, pull: t.pull, strength: t.strength, areaShare: t.areaShare, cssSize: t.cssSize ?? null } : null,
      strong: att.strong, edgeDensity: att.edgeDensity, flat: att.flat, looks: att.peaks.length, leader: att.peaks[0]?.region ?? null,
      readers, line: attentionLine(att),
    };
    doc2.findings = stepFindings(doc2, thresholds);
    for (const n of att.notes) notes.push(`${step.id}: ${n}`);
    return doc2;
  });

  const findings = rankFindings(steps, doc, thresholds);
  const card = scorecard(steps, doc, thresholds);
  const journeySheetFile = opts.noSheets ? null
    : saveSheet(journeySheet(doc, resolved), path.join(runDir, `journey.${doc.name}.png`));

  const rep = {
    journey: doc.name, journeyHash: journeyHash(doc), source, run, made: new Date().toISOString(), model: MODEL, thresholds, by,
    scorecard: card, steps, findings, against: null, deltas: null, sheet: journeySheetFile, notes,
  };

  let before = null;
  if (opts.against) {
    before = readJson(path.join(runsDir(root), opts.against, report(doc.name)), null);
    if (!before) throw new PlError(`no report at ${path.join(runsDir(root), opts.against, report(doc.name))}: name a run that scored this journey`);
    rep.against = opts.against;
  } else {
    const name = earlierRun(root, doc.name, runDir);
    if (name) { before = readJson(path.join(runsDir(root), name, report(doc.name))); rep.against = name; }
  }
  if (before) rep.deltas = deltas(rep, before);

  const file = path.join(runDir, report(doc.name));
  // `line` is for the summary only; the file keeps the numbers
  const kept = { ...rep, steps: steps.map(({ line, ...s }) => s) };
  writeJson(file, kept);
  emit(kept, opts.json, [...summary(rep).map((l) => l), ...rep.notes.map((n) => `note: ${n}`), file].join("\n"));
  return 0;
}

export async function run(argv) {
  const [kind, ...rest] = argv;
  if (!kind) throw new PlError(HELP);
  if (kind === "--help" || kind === "-h") { emit(null, false, HELP); return 0; }
  if (!SUBS[kind]) throw new PlError(`unknown first-use subcommand '${kind}' (walk, score)\n${HELP}`);
  const opts = parseArgs(rest, SUBS[kind]);
  if (opts.help) { emit(null, false, HELP); return 0; }
  if (opts.run && opts.out) throw new PlError("give --run or --out, not both");
  return kind === "walk" ? walk(opts) : score(opts);
}
