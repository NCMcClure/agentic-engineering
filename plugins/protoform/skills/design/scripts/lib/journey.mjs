// The journey file: the path a first-time visitor should take through a UI,
// one step per thing they must do, each naming the screen it happens on and
// the box to use. This holds its check, its loader, the strip sheet that draws
// it, and the picture-this model it becomes. The file sits at
// .agents/perceptual/journeys/<name>.json and is tracked with the repo.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PlError } from "./args.mjs";
import { CELL_H, drawText, textWidth, wrapText } from "./font.mjs";
import { strokeRect, drawArrow } from "./plot.mjs";
import { ACCENT, canvas, DIM, FG, GAP, pad, paste, scaled, stack } from "./raster.mjs";
import { readImage } from "./image.mjs";
import { bar, loadPicture, MAX_WIDTH } from "./sheets.mjs";
import { NAME_RX, passFile, readJson, shotPath, stateDir } from "./project.mjs";
import { viewportOf } from "./attention.mjs";

export const LIMITS = Object.freeze({
  steps: Object.freeze([1, 12]),
  arrives: 140, goal: 140, value: 140, purpose: 140, knows: 140, action: 80, label: 60, screen: 28,
});
const ID_RX = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_RUNS = 7; // picture-this tells 2 to 7 beats: one per run of steps on a screen
const COLS = 4; // screens per row of the strip sheet

const isText = (v) => typeof v === "string" && v.trim() !== "";
const isBox = (v) => Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1) && v[0] < v[2] && v[1] < v[3];
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** The source a journey is read from: the call's, else the file's own, else the config's first candidate. */
export const journeySource = (doc, config, override = null) => override || (isText(doc?.source) ? doc.source : null) || config?.candidates?.[0] || "candidate";

// ---- files ---------------------------------------------------------------------------------------

/**
 * Where a journey lives. A bare name is `<state dir>/journeys/<name>.json`; anything with a path separator
 * or ending `.json` is a path, absolute or from `root` (the command resolves one the person typed from
 * the folder they are in before it gets here).
 */
export function journeyFile(root, nameOrFile) {
  const word = String(nameOrFile ?? "");
  if (/[\\/]/.test(word) || word.endsWith(".json")) return path.resolve(root, word);
  if (!NAME_RX.test(word)) throw new PlError(`'${word}' is not a journey name: letters, digits, '_', '-' and '.', or a path ending .json`);
  return path.join(stateDir(root), "journeys", `${word}.json`);
}

/** The journey and the file it came from; a missing file or bad JSON is a PlError naming the path. */
export function loadJourney(root, nameOrFile) {
  const file = journeyFile(root, nameOrFile);
  if (!fs.existsSync(file)) throw new PlError(`no journey at ${file}: write one (steps, each with a screen and a target) or name another`);
  return { doc: readJson(file), file };
}

const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : isObject(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);

/** sha256 of the journey as canonical JSON (keys sorted), so a report can tell that the journey changed since. */
export const journeyHash = (doc) => crypto.createHash("sha256").update(JSON.stringify(canonical(doc)), "utf8").digest("hex");

// ---- a step's picture --------------------------------------------------------------------------------


/** A step's picture file, its regions and viewport, and its target as a 0..1 box (null when it does not resolve). */
export function resolveStep(step, { root, config, source }) {
  let image = null, regions = {}, viewport = null;
  if (isText(step?.shot) && NAME_RX.test(step.shot)) {
    const dir = shotPath(step.shot, root, config);
    image = passFile(dir, source);
    const shotDoc = readJson(path.join(dir, "shot.json"), null);
    if (isObject(shotDoc)) {
      regions = isObject(shotDoc.regions) ? shotDoc.regions : {};
      viewport = viewportOf(shotDoc.meta?.viewport);
    }
  } else if (isText(step?.image)) image = path.resolve(root, step.image);
  const t = step?.target;
  const box = isBox(t) ? t : typeof t === "string" && isBox(regions[t]) ? regions[t] : null;
  return { image, box, regions, viewport, exists: Boolean(image) && fs.existsSync(image) };
}

/** [width, height] of a picture without decoding all of it when it is a PNG. */
function pictureSize(file) {
  try {
    const fd = fs.openSync(file, "r");
    const head = Buffer.alloc(24);
    try { fs.readSync(fd, head, 0, 24, 0); } finally { fs.closeSync(fd); }
    if (head.subarray(1, 4).toString("latin1") === "PNG") return [head.readUInt32BE(16), head.readUInt32BE(20)];
    const img = readImage(file);
    return [img.width, img.height];
  } catch { return null; }
}

// ---- the check ------------------------------------------------------------------------------------------

/** `{ errors, warnings }`: each a sentence naming the step and the field, and what to write. */
export function checkJourney(doc, { root, config, source = null }) {
  const errors = [], warnings = [];
  const bad = (m) => errors.push(m);
  if (!isObject(doc)) return { errors: ["the journey is not a JSON object: write { \"version\": 1, \"name\": ..., \"steps\": [...] }"], warnings };
  const src = journeySource(doc, config, source);

  if (doc.version !== 1) bad(`version is ${JSON.stringify(doc.version)}: write 1`);
  if (!isText(doc.name) || !NAME_RX.test(doc.name)) bad(`name ${JSON.stringify(doc.name)} is missing or not one word of letters, digits, '_', '-' and '.'`);
  for (const key of ["arrives", "goal", "value"]) {
    if (!isText(doc[key])) bad(`${key} is missing: one sentence of at most ${LIMITS[key]} characters`);
    else if (doc[key].length > LIMITS[key]) bad(`${key} is ${doc[key].length} characters, over ${LIMITS[key]}: cut it`);
  }
  const budget = doc.budget?.steps;
  if (!Number.isInteger(budget) || budget < 1) bad(`budget.steps is ${JSON.stringify(budget)}: write a whole number of at least 1, the steps the visitor should need`);

  const [minS, maxS] = LIMITS.steps;
  if (!Array.isArray(doc.steps) || doc.steps.length < minS || doc.steps.length > maxS) {
    bad(`steps holds ${Array.isArray(doc.steps) ? doc.steps.length : "no list"}: write ${minS} to ${maxS} steps in order; split a longer journey in two files`);
    return { errors, warnings };
  }

  const seen = new Set();
  doc.steps.forEach((step, i) => {
    const id = isText(step?.id) ? step.id : `#${i + 1}`;
    const at = (field) => `step '${id}': ${field}`;
    if (!isObject(step)) { bad(`step #${i + 1} is not an object`); return; }
    if (!isText(step.id) || !ID_RX.test(step.id)) bad(`step #${i + 1}: id ${JSON.stringify(step.id)} is not kebab-case (lowercase words and digits joined by '-')`);
    else if (seen.has(step.id)) bad(`step '${id}': id is used twice: every step needs its own`);
    else seen.add(step.id);
    for (const key of ["screen", "label", "action", "purpose"]) {
      if (!isText(step[key])) bad(`${at(key)} is missing: write at most ${LIMITS[key]} characters`);
      else if (step[key].length > LIMITS[key]) bad(`${at(key)} is ${step[key].length} characters, over ${LIMITS[key]}: cut it`);
    }
    if (step.knows !== undefined && (!isText(step.knows) || step.knows.length > LIMITS.knows)) {
      bad(`${at("knows")} ${isText(step.knows) ? `is ${step.knows.length} characters, over ${LIMITS.knows}` : "is empty"}: say what the visitor has learned by now, or drop it`);
    }

    const hasShot = step.shot !== undefined, hasImage = step.image !== undefined;
    let regions = null; // the shot's region names, once it is found
    if (hasShot === hasImage) bad(`${at("shot")} and image: give exactly one, the shot's name or a picture's path`);
    else if (hasShot) {
      if (!isText(step.shot) || !NAME_RX.test(step.shot)) bad(`${at("shot")} ${JSON.stringify(step.shot)} is not a shot name (letters, digits, '_', '-' and '.')`);
      else if (!fs.existsSync(path.join(shotPath(step.shot, root, config), "shot.json"))) {
        bad(`${at("shot")} '${step.shot}' has no folder under the shots directory: add it with new-shot, or name an existing shot`);
      } else regions = resolveStep(step, { root, config, source: src }).regions;
    } else if (!isText(step.image)) bad(`${at("image")} is empty: write the picture's path from the project root`);

    const t = step.target;
    if (t === undefined) bad(`${at("target")} is missing: ${hasShot ? "a region name of the shot or a box [x0, y0, x1, y1]" : "a box [x0, y0, x1, y1]"} in 0..1`);
    else if (typeof t === "string") {
      if (hasImage) bad(`${at("target")} '${t}' is a region name, but a picture has no regions: write a box [x0, y0, x1, y1] in 0..1`);
      else if (regions && !isBox(regions[t])) bad(`${at("target")} '${t}' is not a region of shot '${step.shot}' (it has: ${Object.keys(regions).join(", ") || "none"}): name one or write a box`);
    } else if (!isBox(t)) bad(`${at("target")} must be a region name or a box of four numbers in 0..1 with x0 < x1 and y0 < y1`);

    const r = resolveStep(step, { root, config, source: src });
    if (r.image && !r.exists && !(hasShot && regions === null)) warnings.push(`${at("picture")} ${path.relative(root, r.image) || r.image} does not exist yet: render the shot or capture the screen`);
    if (r.exists && r.viewport) {
      const size = pictureSize(r.image);
      if (size && size[1] / size[0] > (r.viewport[1] / r.viewport[0]) * 1.05) {
        warnings.push(`${at("picture")} is taller than its ${r.viewport[0]} x ${r.viewport[1]} viewport: a scroll the visitor must make is a step of its own, so split it`);
      }
    }
  });

  const labels = doc.steps.filter((s) => isText(s?.label)).map((s) => s.label.trim());
  const leaks = (text) => labels.filter((l) => String(text).toLowerCase().includes(l.toLowerCase()));
  if (isText(doc.goal)) for (const l of leaks(doc.goal)) warnings.push(`goal contains the label '${l}': it would tell the blind reader the button's words, so say what is wanted instead`);
  doc.steps.forEach((s) => {
    if (isText(s?.knows)) for (const l of leaks(s.knows)) warnings.push(`step '${s.id}': knows contains the label '${l}': it would tell the blind reader the button's words`);
  });
  return { errors, warnings };
}

// ---- the strip sheet ---------------------------------------------------------------------------------------

const ARROW_W = 28;
const PLACEHOLDER = [58, 58, 62];
const TEXT_SCALE = 2;

function placeholder(width, height) {
  const img = canvas(width, height, PLACEHOLDER);
  const text = "not rendered";
  drawText(img, Math.max(0, Math.floor((width - textWidth(text, TEXT_SCALE)) / 2)), Math.floor((height - CELL_H * TEXT_SCALE) / 2), text, FG, TEXT_SCALE);
  return img;
}

/** A copy that is safe to draw on (a picture that needed no scaling comes back as itself). */
const copy = (img) => ({ ...img, data: new Uint8Array(img.data) });

/**
 * The journey's screens in order, wrapping past four to more rows: each picture scaled to fit, its target boxed
 * in the accent, a numbered label above it, an arrow between neighbours, and a header with the goal and the
 * step count against the budget. A step whose picture is missing is a grey tile that says so.
 */
export function journeySheet(journey, resolved, { maxWidth = MAX_WIDTH } = {}) {
  const steps = journey.steps ?? [];
  const cols = Math.max(1, Math.min(COLS, steps.length));
  const inner = maxWidth - 2 * GAP;
  const cell = Math.floor((inner - (cols - 1) * ARROW_W) / cols);
  const tiles = steps.map((step, i) => {
    const r = resolved[i] ?? {};
    let pic = null;
    if (r.exists) { try { pic = loadPicture(r.image); } catch { pic = null; } }
    let img;
    if (pic) {
      // wider than tall screens fill the cell; a tall one is capped at 1.5 cells so a long page does not push the row out
      const k = Math.min(1, cell / pic.width, (cell * 1.5) / pic.height);
      img = copy(scaled(pic, k));
      if (r.box) {
        const [x0, y0, x1, y1] = r.box;
        strokeRect(img, Math.round(x0 * (img.width - 1)), Math.round(y0 * (img.height - 1)), Math.round(x1 * (img.width - 1)), Math.round(y1 * (img.height - 1)), ACCENT, 3);
      }
    } else img = placeholder(cell, Math.round(cell * 0.625));
    const label = `${i + 1}. ${step.screen ?? "?"}: ${step.label ?? "?"}`;
    return stack([bar(cell, label), img], false, { gap: 0 });
  });
  const rows = [];
  for (let i = 0; i < tiles.length; i += cols) {
    const group = tiles.slice(i, i + cols);
    const h = Math.max(...group.map((t) => t.height));
    const row = canvas(group.length * cell + (group.length - 1) * ARROW_W, h);
    group.forEach((t, j) => {
      const x = j * (cell + ARROW_W);
      paste(row, t, x, 0);
      if (j < group.length - 1) {
        const y = Math.round(h / 2);
        drawArrow(row, x + cell + 4, y, x + cell + ARROW_W - 4, y, DIM, 2);
      }
    });
    rows.push(row);
  }
  const budget = journey.budget?.steps;
  const head = [
    ...wrapText(`Goal: ${journey.goal ?? ""}`, inner - 8, TEXT_SCALE).slice(0, 2).map((l) => bar(inner, l)),
    bar(inner, `${steps.length} step${steps.length === 1 ? "" : "s"}, budget ${budget ?? "?"}`, DIM),
  ];
  return pad(stack([...head, ...rows], false, { gap: GAP }));
}

// ---- the figure model --------------------------------------------------------------------------------------------

/** Words cut to fit `max` characters at a word boundary, ending in "..." when cut. */
function cut(text, max) {
  const t = String(text).replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const room = Math.max(1, max - 3), at = t.lastIndexOf(" ", room);
  return `${t.slice(0, at > room / 2 ? at : room).trimEnd()}...`;
}

/** One sentence of at most `max` characters: inner stops become commas, the end one is a full stop. */
function sentence(text, max) {
  const t = String(text).replace(/\s+/g, " ").trim().replace(/[.!?]+\s+/g, ", ").replace(/[.!?:;,]+$/, "");
  const body = t.length > max - 1 ? t.slice(0, Math.max(1, t.lastIndexOf(" ", max - 1) > max / 2 ? t.lastIndexOf(" ", max - 1) : max - 1)).replace(/[.!?:;,\s]+$/, "") : t;
  return `${body}.`;
}

const readable = (name) => cut(String(name).replace(/[-_.]+/g, " ").replace(/^./, (c) => c.toUpperCase()), 60);
const finite = (v) => typeof v === "number" && Number.isFinite(v);

/**
 * The journey as a picture-this model (lens "path"): the visitor, one screen per run of consecutive steps on
 * the same screen, and the value, joined by flows; one beat per run. With a first-use `report` the hero is the
 * weakest step's beat and each step's numbers sit in the model's data. `{ model }`, or `{ error }` saying what to change.
 */
export function journeyModel(journey, report = null) {
  const steps = Array.isArray(journey?.steps) ? journey.steps : [];
  if (!steps.length) return { error: "the journey has no steps: nothing to draw" };
  const runs = [];
  for (const step of steps) {
    const last = runs.at(-1);
    if (last && last.screen === step.screen) last.steps.push(step);
    else runs.push({ screen: step.screen, steps: [step] });
  }
  if (runs.length > MAX_RUNS) {
    return { error: `${runs.length} runs of steps on a screen: a figure tells at most ${MAX_RUNS}. Split the journey in two files at step '${runs[MAX_RUNS].steps[0].id}' (the first file ends before it).` };
  }

  const n = runs.length, count = steps.length;
  const sid = (i) => `screen-${i + 1}`, bid = (i) => `run-${i + 1}`, fid = (i) => `leave-${i + 1}`;
  const entities = [
    { id: "visitor", label: "Visitor", kind: "client", note: cut(journey.arrives ?? "", 36) },
    ...runs.map((r, i) => ({ id: sid(i), label: cut(r.screen, 28), kind: "screen", note: cut(r.steps.map((s) => s.label).join(" / "), 36) })),
    { id: "value", label: "Value", kind: "outcome", note: cut(journey.value ?? "", 36) },
  ];
  const leaving = (r) => cut(r.steps.at(-1).action, 28);
  const flows = [
    { id: "arrive", from: "visitor", to: sid(0), kind: "event", label: "arrives" },
    ...runs.map((r, i) => ({ id: fid(i), from: sid(i), to: i === n - 1 ? "value" : sid(i + 1), kind: "event", label: leaving(r) })),
  ];

  const plain = (r) => sentence(`The visitor ${r.steps.map((s) => s.action).join(", then ")}`, 140);
  let beats;
  if (n === 1) {
    beats = [
      { id: "arrive", title: "Arrives", plain: sentence(journey.arrives ?? "The visitor arrives", 140), focus: ["visitor", sid(0)], flows: ["arrive"], ms: 3000 },
      { id: bid(0), title: cut(runs[0].screen, 40), plain: plain(runs[0]), focus: [sid(0), "value"], flows: [fid(0)], ms: 3000 },
    ];
  } else {
    beats = runs.map((r, i) => ({
      id: bid(i), title: cut(r.screen, 40), plain: plain(r),
      focus: [...(i === 0 ? ["visitor"] : []), sid(i), ...(i === n - 1 ? ["value"] : [])],
      flows: [...(i === 0 ? ["arrive"] : [fid(i - 1)]), ...(i === n - 1 ? [fid(i)] : [])],
      ms: 3000,
    }));
  }
  beats.push({ id: "rest", title: "Rest", plain: "The loop rests.", focus: [], flows: [], rest: true, ms: 1400 });

  const stepBeat = new Map(steps.map((s, i) => [s.id, bid(runs.findIndex((r) => r.steps.includes(s)))]));
  const stepEntity = new Map(steps.map((s) => [s.id, sid(runs.findIndex((r) => r.steps.includes(s)))]));
  const weakest = report?.scorecard?.weakest;
  const hero = { beat: stepBeat.get(weakest) ?? beats[beats.length - 2].id };

  const data = { screens: runs.map((r, i) => ({ id: sid(i), of: sid(i), steps: r.steps.length })) };
  if (Array.isArray(report?.steps)) {
    const rows = [];
    for (const rs of report.steps) {
      if (!stepBeat.has(rs?.id)) continue;
      const row = { id: rs.id, of: stepEntity.get(rs.id), at: stepBeat.get(rs.id) };
      if (finite(rs.target?.rank)) row.rank = rs.target.rank;
      if (finite(rs.target?.pull)) row.pull = rs.target.pull;
      if (finite(rs.strong)) row.strong = rs.strong;
      if (finite(rs.readers?.hitRate)) row.hit = rs.readers.hitRate;
      if (!finite(rs.target?.rank)) row.found = false;
      rows.push(row);
    }
    if (rows.length) data.steps = rows;
  }

  const model = {
    schema: 1, lens: "path",
    title: cut(readable(journey.name ?? `${runs[0].screen} to value`), 60),
    claim: sentence(`A first-time visitor reaches the value in ${count} step${count === 1 ? "" : "s"}: ${journey.value ?? ""}`, 140),
    mechanism: sentence(`A visitor who knows nothing starts at ${runs[0].screen}, uses ${n} screen${n === 1 ? "" : "s"} over ${count} step${count === 1 ? "" : "s"}, and gets the value`, 160),
    entities, flows, beats, hero, data,
  };
  // The docs area's checker holds the model to picture-this (pt model check, and the unit
  // suite runs every shape through it); an area imports no other area's code.
  return { model };
}
