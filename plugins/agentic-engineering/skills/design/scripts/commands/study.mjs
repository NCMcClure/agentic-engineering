// study: what the camera did in a reference clip. Finds the cuts, then for each
// shot fits the camera's motion to the optical flow and writes a recipe the
// camera format resolves, with a `learned` block that says what was recovered,
// what was assumed, and what a picture's motion cannot tell. The numerics are
// lib/study.mjs; this file reads the clip and writes the report, the sheet and
// the recipes.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { emit, parseArgs, PlError } from "../lib/args.mjs";
import { CELL_H, drawText, fitText } from "../lib/font.mjs";
import { drawArrow, drawLine } from "../lib/plot.mjs";
import { runsDir, writeJson } from "../lib/project.mjs";
import { canvas, DIM, FG, HUE, QUIET } from "../lib/raster.mjs";
import { fitSize, lumaPlane, openSequence } from "../lib/sequence.mjs";
import { gridSheet, IMAGE_SUFFIXES } from "../lib/sheets.mjs";
import { findCuts, METHOD, STUDY, studyClip } from "../lib/study.mjs";
import { CLIP_FLAGS, clipInput, writeSheet } from "./video.mjs";

const HELP = `usage: pl.mjs study [CLIP] [--cuts-only] [--segment N] [--hfov DEG | --focal MM --sensor MM] [--subject-distance M] [--json]

What the camera did in a reference CLIP (a video file, a folder of frames, or --shot NAME [--source ID]).
The clip is cut into shots first; each shot is then studied alone and written as a camera recipe:

  cuts      a spike in the frame-to-frame brightness of a 4x4 grid against its neighbours, kept only when no
            camera motion explains the new frame; a dissolve or a fade is marked as a soft cut
  motion    per frame pair, the shift, turn and growth of the picture about its centre that most of the frame
            agrees on, so a moving subject is left out; then pan, tilt, roll and zoom over time
  parallax  whether parts of the frame move at their own rate, which is what tells a truck from a pan and a
            dolly from a zoom; without it the recipe says the move is ambiguous
  recipe    one eased curve per component, as layers the camera format resolves, with a 'learned' block:
            what was recovered and how surely, what was assumed, and what cannot be known

  --cuts-only            report the cuts and the shot lengths, and stop
  --segment N            study only shot N (from 1)
  --hfov DEG             the reference's horizontal field of view: pan and tilt become degrees
  --focal MM --sensor MM the same, from a focal length and a sensor width
  --subject-distance M   the reference's distance to its subject: a truck or dolly becomes metres
  --size PX              the frames are analysed at this long side (default 480)
  --every N              analyse every Nth frame (default 2); cuts are always found on every frame
  --name ID              the recipe's id (default: the clip's name; numbered when there are several shots)
  --rate F               frames per second of a folder of frames (a video has its own)
  --out DIR              where the output goes (default runs/study/<clip>/ under the state folder)

Writes study.json, a sheet study.png (per shot: frames with the fitted motion drawn, and the curves, measured
in ink and fitted in yellow), and segments/<n>.recipe.json. With --cuts-only it writes cuts.json alone.

Recovered: roll in degrees, the zoom ratio, timing and easing, the kind of move, shake, the cut rhythm, and
pan and tilt in widths of the frame (degrees with a field of view). Not recovered: distance, focal length,
speed in metres, zoom against dolly and pan against truck in a scene with no parallax, and anything faster
than the flow follows, which is flagged as an underestimate. The largest region that moves as one is taken as
the background, so a subject that fills most of the frame reads as camera motion. Pure JavaScript flow is slow: a minute of video
at the defaults takes minutes. Lower --size or raise --every for a first look.

Exit codes: 0 done, 1 nothing recoverable in any shot, 2 usage or environment (a video file needs ffmpeg).`;

const FLAGS = {
  ...CLIP_FLAGS, "cuts-only": { type: "bool" }, segment: { type: "int" }, hfov: { type: "float" }, focal: { type: "float" }, sensor: { type: "float" },
  "subject-distance": { type: "float" }, size: { type: "int", default: 480 }, every: { type: "int", default: 2 }, name: { type: "string" },
};

const R2D = 180 / Math.PI;
const say = (line) => process.stderr.write(`study: ${line}\n`);
const round = (v, n = 5) => (v === null || v === undefined || !Number.isFinite(v) ? null : Number(v.toFixed(n)));

/** The clip's hash: a file's bytes, or for a folder each frame's name and bytes in name order. */
async function sha256Of(input) {
  const h = crypto.createHash("sha256");
  if (fs.statSync(input).isDirectory()) {
    for (const f of fs.readdirSync(input).filter((n) => IMAGE_SUFFIXES.has(path.extname(n).toLowerCase())).sort()) { h.update(`${f}\0`); h.update(fs.readFileSync(path.join(input, f))); }
  } else for await (const chunk of fs.createReadStream(input)) h.update(chunk);
  return h.digest("hex");
}

/** A sequence as the study's frame source: luma planes at the analysed size, the picture kept beside each for the sheet. */
function sourceOf(seq, dims) {
  return { width: dims[0], height: dims[1], fps: seq.fps ?? null, total: seq.total,
    async* frames(o = {}) { for await (const f of seq.frames({ ...o, dims })) yield { index: f.index, luma: lumaPlane(f.img), img: f.img }; } };
}

// ---- the sheet ---------------------------------------------------------------------------------

/** Where a tile draws its arrows, and what the model says each of those places does: [x, y, dx, dy]. */
function motionGrid({ img, model }) {
  const { width: w, height: h } = img, step = Math.max(10, Math.floor(w / 9)), cx = (w - 1) / 2, cy = (h - 1) / 2, at = [];
  if (model) for (let y = step >> 1; y < h; y += step) for (let x = step >> 1; x < w; x += step) {
    const X = x - cx, Y = y - cy;
    at.push([x, y, model.a * X - model.b * Y + model.tx, model.b * X + model.a * Y + model.ty]);
  }
  return { step, at, top: Math.max(0, ...at.map((p) => Math.hypot(p[2], p[3]))) };
}

/**
 * The fitted motion as arrows over a dimmed frame: what the model says each place does into the next analysed
 * frame. `reach` is the longest arrow among the shot's tiles, so one scale holds across them: a frame where the
 * camera has barely started shows short arrows, not its own noise drawn full length.
 */
function motionTile({ img, model }, reach) {
  const { width: w, height: h } = img, k = Math.max(1, Math.round(480 / w)), out = canvas(w * k, h * k);
  for (let y = 0; y < h * k; y++) for (let x = 0; x < w * k; x++) {
    const i = (Math.floor(y / k) * w + Math.floor(x / k)) * 3, o = (y * w * k + x) * 3;
    out.data[o] = out.data[o + 1] = out.data[o + 2] = Math.round((img.data[i] * 0.2126 + img.data[i + 1] * 0.7152 + img.data[i + 2] * 0.0722) * 0.55);
  }
  if (!model) return out;
  const { step, at, top: own } = motionGrid({ img, model }), top = Math.max(own, reach ?? 0);
  const gain = top > 0.05 ? (0.8 * step) / top : 0;
  for (const [x, y, dx, dy] of at) {
    if (Math.hypot(dx, dy) * gain < 1.5) drawLine(out, x * k - 1, y * k, x * k + 1, y * k, DIM, 3);
    else drawArrow(out, x * k, y * k, Math.round((x + dx * gain) * k), Math.round((y + dy * gain) * k), HUE.yellow, 2);
  }
  return out;
}

/** The four curves of a segment, one small panel each: measured in ink, the fit in yellow where a move was fitted. */
function curveTile(seg, width, height) {
  const out = canvas(width, height), rows = [["pan", "frame-widths"], ["tilt", "frame-widths"], ["roll", "deg"], ["zoom", seg.fit?.curves?.zoom?.of === "travel" ? "travel" : "ratio - 1"]];
  const ph = Math.floor(height / rows.length), line = CELL_H * 2 + 4;
  rows.forEach(([name, unit], r) => {
    const y0 = r * ph + line + 2, y1 = (r + 1) * ph - 6, x0 = 8, x1 = width - 8, vs = seg.series[name], fit = seg.fits[name]?.fitted ?? null;
    const all = fit ? [...vs, ...fit] : vs;
    let lo = Math.min(...all), hi = Math.max(...all);
    // a curve that never left its floor is drawn flat, not zoomed into its own noise
    const floor = { pan: STUDY.panMin, tilt: STUDY.panMin, roll: STUDY.rollMin, zoom: STUDY.zoomMin }[name];
    if (hi - lo < floor) { const mid = (lo + hi) / 2; lo = mid - floor / 2; hi = mid + floor / 2; }
    const X = (i) => x0 + ((x1 - x0) * i) / Math.max(1, vs.length - 1), Y = (v) => y1 - ((y1 - y0) * (v - lo)) / (hi - lo);
    for (const [a, b, c, d] of [[x0, y0, x1, y0], [x0, y1, x1, y1], [x0, y0, x0, y1], [x1, y0, x1, y1]]) drawLine(out, a, b, c, d, QUIET);
    const ease = seg.fit?.curves?.[name]?.pieces.filter((p) => p.ease !== "hold").map((p) => (typeof p.ease === "string" ? p.ease : "bezier")).join(", ");
    drawText(out, x0, r * ph + 2, fitText(`${name}  ${Number((vs.at(-1)).toPrecision(4))} ${unit}${ease ? `  ${ease}` : "  no move"}`, width - 16, 2), fit ? FG : DIM, 2);
    for (let i = 1; i < vs.length; i++) drawLine(out, X(i - 1), Y(vs[i - 1]), X(i), Y(vs[i]), FG, 2);
    if (fit) for (let i = 1; i < fit.length; i++) drawLine(out, X(i - 1), Y(fit[i - 1]), X(i), Y(fit[i]), HUE.yellow, 1);
  });
  return out;
}

function studySheet(result, { name, maxWidth }) {
  const items = [];
  for (const seg of result.segments) {
    const shown = seg.shown.slice(0, 3), reach = Math.max(0, ...shown.map((s) => motionGrid(s).top));
    const tiles = shown.map((s) => ({ img: motionTile(s, reach), label: `shot ${seg.n}  #${s.index}  ${s.model ? "fitted motion" : "not measured"}` }));
    while (tiles.length < 3) tiles.push({ img: canvas(8, 8) });
    const size = tiles[0].img;
    const plot = seg.status === "measured" ? { img: curveTile(seg, Math.max(360, size.width), Math.max(240, size.height)), label: `shot ${seg.n}  ${seg.kind}`, colour: HUE.yellow }
      : { img: canvas(Math.max(8, size.width), Math.max(8, size.height)), label: `shot ${seg.n}  ${seg.status}`, colour: DIM };
    items.push(...tiles, plot);
  }
  const header = `study  ${name}  ${result.shots.length} shot${result.shots.length === 1 ? "" : "s"}, ${result.cuts.length} cut${result.cuts.length === 1 ? "" : "s"}`;
  return gridSheet(items, { cols: 4, header, maxWidth, footer: ["arrows: the fitted camera motion into the next analysed frame, to one scale across a shot, its longest drawn one grid step. curves: measured in ink, fitted in yellow"] });
}

// ---- the command -------------------------------------------------------------------------------

const describe = (r) => {
  if (!r) return "not measured";
  const bits = [];
  if (r.pan.moved) bits.push(`${r.pan.kind} ${r.pan.extent} ${r.pan.unit}`);
  if (r.tilt.moved) bits.push(`${r.tilt.kind} ${r.tilt.extent} ${r.tilt.unit}`);
  if (r.roll.moved) bits.push(`roll ${r.roll.extent} degrees`);
  if (r.zoom.moved) bits.push(`${r.zoom.kind} x${r.zoom.ratio}`);
  if (r.shake.present) bits.push(`shake ${r.shake.amplitude} ${r.shake.unit} rms at ${r.shake.frequency} Hz`);
  return bits.length ? bits.join(", ") : "no move";
};

export async function run(argv) {
  const opts = parseArgs(argv, FLAGS);
  if (opts.help) { emit(null, false, HELP); return 0; }
  if (opts._.length > 1) throw new PlError("study takes one clip (see --help)");
  if (opts.size < 32 || opts.every < 1) throw new PlError("--size wants 32 or more, and --every 1 or more");
  if (opts.hfov !== undefined && (opts.focal !== undefined || opts.sensor !== undefined)) throw new PlError("give the field of view once: --hfov, or --focal with --sensor");
  if ((opts.focal === undefined) !== (opts.sensor === undefined)) throw new PlError("--focal and --sensor go together: the field of view is 2 atan(sensor / (2 focal))");
  const hfov = opts.hfov ?? (opts.focal !== undefined ? round(2 * Math.atan(opts.sensor / (2 * opts.focal)) * R2D, 4) : null);
  if (hfov !== null && !(hfov > 0 && hfov < 180)) throw new PlError(`the field of view must be between 0 and 180 degrees, got ${hfov}`);
  if (opts.subjectDistance !== undefined && !(opts.subjectDistance > 0)) throw new PlError("--subject-distance wants a distance above 0, in metres");
  if (opts.segment !== undefined && opts.segment < 1) throw new PlError("--segment counts shots from 1");
  if (opts.name !== undefined && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(opts.name)) throw new PlError(`--name is a recipe id: lowercase words joined by hyphens, got '${opts.name}'`);

  const clip = clipInput(opts, { path: opts._[0], what: "study" });
  const seq = openSequence(clip.input, { rate: opts.rate ?? null, what: "study" });
  if (seq.kind === "image" || seq.total < 3) throw new PlError(`study: ${clip.name} is ${seq.total} frame${seq.total === 1 ? "" : "s"}; a move needs a clip of at least three`);
  const dims = fitSize(seq.width, seq.height, opts.size), source = sourceOf(seq, dims);
  const dir = opts.out ? path.resolve(opts.out) : path.join(runsDir(clip.root), "study", clip.stem);
  const file = path.basename(clip.input);
  const input = { file, sha256: await sha256Of(clip.input), kind: seq.kind, frames: seq.total, fps: seq.fps ?? null, size: [seq.width, seq.height] };
  const settings = { size: opts.size, every: opts.every, analysed: dims, hfov, subjectDistance: opts.subjectDistance ?? null, segment: opts.segment ?? null };
  const notes = [];
  if (!seq.fps) notes.push(`the clip carries no frame rate (give --rate for a folder of frames): times are left out, and a recipe's seconds assume ${STUDY.assumedFps} fps`);

  if (opts.cutsOnly) {
    const found = await findCuts(source, { progress: say });
    const pub = (c) => { const { position, fromPosition, toPosition, ...rest } = c; return rest; };
    const doc = { schema: 1, kind: "cuts", input, settings: { size: opts.size, analysed: dims }, cuts: found.cuts.map(pub), fast: found.fast,
      shots: found.shots.map(({ firstPosition, lastPosition, ...s }) => s), rhythm: found.rhythm, notes, report: path.join(dir, "cuts.json") };
    writeJson(doc.report, doc);
    const r = found.rhythm, lines = [`cuts of ${clip.name}: ${r.cuts} cut${r.cuts === 1 ? "" : "s"}, ${r.shots} shot${r.shots === 1 ? "" : "s"}; mean shot ${r.meanShot} ${r.unit}, median ${r.medianShot}`
      + `${r.cutsPerMinute === null ? "" : `, ${r.cutsPerMinute} cuts a minute`}`];
    for (const c of doc.cuts) lines.push(`  ${c.kind} cut at frame ${c.frame}${c.t === null ? "" : ` (${c.t} s)`}${c.kind === "soft" ? `, changing from frame ${c.from} to ${c.to}` : ""}`);
    for (const f of doc.fast) lines.push(`  frames ${f.from} to ${f.to}: too fast to follow (a whip, or a run of flashes), not counted as cuts`);
    lines.push(...notes.map((n) => `  note: ${n}`), `  report: ${doc.report}`);
    emit(doc, opts.json, lines.join("\n"));
    return 0;
  }

  const result = await studyClip(source, { every: opts.every, segment: opts.segment ?? null, hfov, subjectDistance: opts.subjectDistance ?? null,
    name: opts.name ?? clip.stem, from: { file, sha256: input.sha256 }, progress: say });
  if (opts.segment !== undefined && !result.segments.length) throw new PlError(`--segment ${opts.segment}: the clip has ${result.shots.length} shot${result.shots.length === 1 ? "" : "s"}`);
  const segDir = path.join(dir, "segments");
  if (opts.segment === undefined && fs.existsSync(segDir)) {
    // a study of the whole clip replaces the last one's recipes, so a shot that is gone leaves no recipe behind
    for (const f of fs.readdirSync(segDir)) if (/^\d+\.recipe\.json$/.test(f)) fs.rmSync(path.join(segDir, f));
  }
  const strip = (c) => { const { position, fromPosition, toPosition, ...rest } = c; return rest; };
  const segments = result.segments.map((s) => {
    let recipe = null;
    if (s.recipe) { recipe = path.join("segments", `${s.n}.recipe.json`); writeJson(path.join(dir, recipe), s.recipe); }
    const curves = s.curves ? Object.fromEntries(Object.entries(s.curves).map(([k, v]) => [k, v.map((x) => round(x, 6))])) : null;
    return { n: s.n, frames: s.frames, seconds: s.seconds, status: s.status, reason: s.reason ?? null, kind: s.kind, kinds: s.kinds, recovered: s.recovered, parallax: s.parallax ?? null,
      fit: s.fit ?? null, assumed: s.assumed ?? { hfov, subjectDistance: opts.subjectDistance ?? null }, cannot: s.cannot, pairs: s.pairs ?? null,
      times: s.times ? s.times.map((t) => round(t, 4)) : null, curves, recipe };
  });
  const doc = { schema: 1, kind: "study", input, settings, method: METHOD, cuts: result.cuts.map(strip), fast: result.fast, rhythm: result.rhythm, segments, notes };
  doc.sheet = writeSheet(studySheet(result, { name: clip.name, maxWidth: opts.maxWidth }), path.join(dir, "study.png"), opts);
  doc.report = path.join(dir, "study.json");
  writeJson(doc.report, doc);

  const lines = [`study of ${clip.name}: ${result.shots.length} shot${result.shots.length === 1 ? "" : "s"}, ${result.cuts.length} cut${result.cuts.length === 1 ? "" : "s"}`];
  for (const s of segments) {
    lines.push(`  shot ${s.n}  frames ${s.frames[0]} to ${s.frames[1]}  ${s.kind}: ${s.status === "measured" ? describe(s.recovered) : s.reason}`);
    if (s.recipe) lines.push(`    recipe: ${path.join(dir, s.recipe)}  (fit max error ${round(s.fit.maxError * 100, 2)} % of the move, ${s.pairs.measured} of ${s.pairs.count} pairs measured)`);
    // the three lines that hold for any clip at all (focal length, scale, composition) stay in the report; the rest are printed
    for (const c of s.status === "measured" ? s.cannot.slice(0, -3) : []) lines.push(`    cannot: ${c}`);
  }
  lines.push(...notes.map((n) => `  note: ${n}`), `  sheet: ${doc.sheet}`, `  report: ${doc.report}`);
  emit(doc, opts.json, lines.join("\n"));
  return segments.some((s) => s.recipe) ? 0 : 1;
}
