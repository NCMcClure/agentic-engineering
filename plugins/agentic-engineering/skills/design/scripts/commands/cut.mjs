// cut: a film's edit, from the two files beside its narrative plan. check says
// what stops assembly and what is a question; assemble runs ffmpeg once, from
// one argument array, and records how; sheet draws a clip per tile and every
// cut as a before and after; handoff prints the operations that rebuild the cut
// in DaVinci Resolve. The rules and the argument list are lib/cut.mjs; this
// file finds the footage on disk, runs ffmpeg, and writes what it made.
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { readPlan } from "../../../../lib/narrative-plan.mjs";
import { emit, parseArgs, PlError } from "../lib/args.mjs";
import {
  buildAssembly, checkEdit, CODECS, DETERMINISM, drawCard, drawTitle, extensionFor, handoff, joinTiles, measureFindings, QUALITIES, rateOf, secs, timeline,
} from "../lib/cut.mjs";
import { needFfmpeg, probe, rawFrames, transcodeToWav } from "../lib/ffmpeg.mjs";
import { findLag, resamplePoly } from "../lib/dsp.mjs";
import { encodePng } from "../lib/png.mjs";
import { findRoot, loadConfig, runsDir, shotsDir, writeJson } from "../lib/project.mjs";
import { stack } from "../lib/raster.mjs";
import { clipOf, collect, lumaPlane, openSequence } from "../lib/sequence.mjs";
import { cellWidth, gridSheet, IMAGE_SUFFIXES, MAX_WIDTH, saveSheet } from "../lib/sheets.mjs";
import { mono, parseWav, readSound, soundOf } from "../lib/wav.mjs";
import { signature } from "./video.mjs";

const HELP = `usage: pl.mjs cut <command> <cut.json> [options] [--json]

  check     what stops assembly (errors) and what is a question (warnings), against the plan and shots.json
  assemble  [--quality animatic|final] [--codec h264|prores] [--out FILE] [--dry-run] [--mute ROLE]...
            build one ffmpeg argument list and run it; write cut.plan.json beside the film; measure it
  sheet     [--film FILE] [--out FILE] [--max-width PX]
            one tile per clip (its middle frame), and the frame before and after every cut
  handoff   --for resolve [--out FILE]
            the operations that rebuild the cut in DaVinci Resolve, one marker per beat

  --partial        a beat no unit serves yet is a note, not an error (a citation of no beat still fails)
  --allow-outside  let a supplied file from outside the repository in
  --quality        animatic (default): a shot with no render is stood in by a card, a still is held;
                   final: every shot needs its render, and a title uses its own image when it has one

cut.json and shots.json sit beside plan.json in .agents/narrative/<name>/. Footage is a perceptual shot
named <film>__<shot id>: frames/<source>/, <source>.mp4, or <source>.png, and <source>.wav for its sound.
Output goes to .agents/perceptual/runs/video/<film>/. ffmpeg runs from an argument array, never a shell.

Exit codes: 0 done (check: nothing open); 1 the check found something, and nothing was written;
2 usage or environment (no ffmpeg, a file that cannot be read).`;

const FLAGS = {
  quality: { type: "string", default: "animatic" }, codec: { type: "string", default: "h264" }, out: { type: "string" },
  "dry-run": { type: "bool" }, partial: { type: "bool" }, "allow-outside": { type: "bool" }, mute: { type: "string", multi: true },
  film: { type: "string" }, for: { type: "string" }, "max-width": { type: "int", default: MAX_WIDTH }, json: { type: "bool" },
};

const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const VIDEO = new Set([".mp4", ".webm", ".mov", ".mkv", ".avi", ".gif"]);

function readDoc(file, what) {
  let raw;
  try { raw = fs.readFileSync(file, "utf8"); } catch { throw new PlError(`cannot read ${what}: ${file}`); }
  try { return JSON.parse(raw); } catch { throw new PlError(`${file} is not JSON`, 1); }
}

/** The repository a plan folder sits in: three up from .agents/narrative/<name>/, else the usual search. */
function repoOf(dir) {
  const parts = path.resolve(dir).split(path.sep);
  if (parts.length >= 3 && parts.at(-3) === ".agents" && parts.at(-2) === "narrative") return path.resolve(dir, "..", "..", "..");
  return findRoot(dir);
}

/** Everything a command reads: the cut, its shots file and plan, and where things go. */
export function loadEdit(cutFile) {
  if (!cutFile) throw new PlError("give the cut: .agents/narrative/<name>/cut.json");
  const file = path.resolve(cutFile), dir = path.dirname(file);
  const cut = readDoc(file, "the cut");
  const shotsFile = path.join(dir, typeof cut?.shots === "string" && cut.shots ? cut.shots : "shots.json");
  const shots = readDoc(shotsFile, "the shots file");
  let plan;
  try { plan = readPlan(dir).plan; } catch (e) { throw new PlError(e.message, e.code === 1 ? 1 : 2); }
  const root = repoOf(dir);
  const film = typeof cut?.film === "string" && cut.film ? cut.film : "film";
  return { file, dir, cut, shots, shotsFile, plan, root, film, runDir: path.join(runsDir(root), "video", film) };
}

const inside = (root, abs) => { const rel = path.relative(root, abs); return rel && !rel.startsWith("..") && !path.isAbsolute(rel); };
// a path inside the repo is written with forward slashes on every system: it is printed, recorded, and read back
const shown = (root, abs) => (inside(root, abs) ? path.relative(root, abs).split(path.sep).join("/") : abs);

/** A frames folder as ffmpeg reads it: %06d.png numbered from its first file, or null when it is not one. */
function framesOf(dir) {
  const names = fs.readdirSync(dir).filter((f) => IMAGE_SUFFIXES.has(path.extname(f).toLowerCase())).sort();
  if (!names.length || !names.every((f) => /^\d{6}\.png$/.test(f))) return null;
  return { start: Number(names[0].slice(0, 6)), count: names.length };
}

/**
 * Find each clip's footage, each title's picture and each sound on disk. Paths are repository-relative where they
 * can be, since ffmpeg runs from the root. A missing render in an animatic becomes a card under the run folder.
 */
export function resolveMedia(edit, { quality = "animatic", outDir = edit.runDir } = {}) {
  const { cut, shots, root, film } = edit;
  // a frames folder was rendered at the shots file's rate, so that is the rate it is read at and its length is counted in
  const isRate = (v) => Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n) && n > 0);
  const made = isRate(shots?.format?.fps) ? shots.format.fps : isRate(cut?.format?.fps) ? cut.format.fps : [24, 1];
  const fps = rateOf(made), rate = `${made[0]}/${made[1]}`;
  const shotRoot = shotsDir(root, loadConfig(root));
  const resolved = { clips: {}, titles: {}, audio: {} }, notes = [];
  const shotList = Array.isArray(shots?.shots) ? shots.shots : [];
  for (const clip of Array.isArray(cut?.clips) ? cut.clips : []) {
    const shot = shotList.find((s) => s?.id === clip?.shot);
    if (!shot || !clip?.id) continue;
    const source = clip.source ?? "preview";
    const shotDir = path.join(shotRoot, `${film}__${shot.id}`);
    let r = null;
    if (shot.source?.type === "supplied" && typeof shot.source.file === "string") {
      const abs = path.resolve(root, shot.source.file), ext = path.extname(abs).toLowerCase();
      const outside = !inside(root, abs);
      if (isDir(abs)) { const f = framesOf(abs); r = f ? { kind: "frames", file: shown(root, abs), pattern: path.join(shown(root, abs), "%06d.png"), start: f.start, rate, duration: f.count / fps } : null; }
      else if (isFile(abs)) r = { kind: IMAGE_SUFFIXES.has(ext) ? "still" : "video", file: shown(root, abs), duration: null };
      if (r) r.outside = outside;
      else r = { kind: "missing", looked: shot.source.file, outside };
      r.audio = null;
    } else {
      const found = clipOf(shotDir, source);
      if (found && isDir(found)) {
        const f = framesOf(found);
        r = f ? { kind: "frames", file: shown(root, found), pattern: path.join(shown(root, found), "%06d.png"), start: f.start, rate, duration: f.count / fps }
          : { kind: "missing", looked: `${shown(root, found)} named 000000.png, 000001.png, ...` };
      } else if (found) r = { kind: "video", file: shown(root, found), duration: null };
      else {
        const still = [".png", ".jpg", ".jpeg"].map((ext) => path.join(shotDir, source + ext)).find(isFile);
        if (still) r = { kind: "still", file: shown(root, still), duration: null };
        else if (quality === "animatic") r = { kind: "card", file: shown(root, path.join(outDir, "cards", `${shot.id}.png`)), duration: null, card: { shot: shot.id, says: shot.says ?? "" } };
        else r = { kind: "missing", looked: `frames/${source}/, ${source}.mp4 or ${source}.png in ${shown(root, shotDir)}` };
      }
      const sound = r.kind === "missing" || r.kind === "card" ? null : soundOf(shotDir, source);
      r.audio = sound ? shown(root, sound) : null;
    }
    if (r.kind === "video") {
      try {
        const info = probe(path.resolve(root, r.file));
        r.duration = info.duration;
        // a supplied video's own sound is dropped (a rendered shot's sound is the .wav beside it): the check says so
        if (shot.source?.type === "supplied" && info.hasAudio) r.ownSound = true;
      } catch (e) { notes.push(`clip '${clip.id}': its length was not read (${e.message.split(".")[0]}), so its trim was not checked against it`); }
    }
    resolved.clips[clip.id] = r;
  }
  for (const title of Array.isArray(cut?.titles) ? cut.titles : []) {
    if (!title?.id) continue;
    const image = typeof title.image === "string" && title.image ? path.resolve(root, title.image) : null;
    const useImage = image && quality === "final";
    resolved.titles[title.id] = {
      file: useImage ? shown(root, image) : shown(root, path.join(outDir, "titles", `${title.id}.png`)),
      image: image ? shown(root, image) : null,
      drawn: !useImage, exists: image ? isFile(image) : true, outside: image ? !inside(root, image) : false,
    };
  }
  for (const track of Array.isArray(cut?.audio) ? cut.audio : []) {
    if (!track?.id || typeof track.file !== "string") continue;
    const abs = path.resolve(root, track.file);
    resolved.audio[track.id] = { file: shown(root, abs), exists: isFile(abs), outside: !inside(root, abs) };
  }
  return { resolved, notes };
}

function findingLines(result, notes = []) {
  const name = (f) => `[${f.name}]`;
  return [
    ...result.errors.map((f) => `error: ${name(f)} ${f.message}`),
    ...result.warnings.map((f) => `warning: ${name(f)} ${f.message}`),
    ...result.kept.map((f) => `kept: ${name(f)} ${f.id}: ${f.kept}`),
    ...[...result.notes, ...notes].map((n) => `note: ${n}`),
  ];
}
const tally = (r) => `${r.errors.length} error(s), ${r.warnings.length} warning(s), ${r.kept.length} kept`;

function checked(edit, opts, outDir = edit.runDir) {
  const { resolved, notes } = resolveMedia(edit, { quality: opts.quality, outDir });
  const result = checkEdit({ plan: edit.plan, shots: edit.shots, cut: edit.cut, resolved, partial: opts.partial, allowOutside: opts.allowOutside });
  return { resolved, notes, result };
}

// ---- check -------------------------------------------------------------------------------------

function cmdCheck(edit, opts) {
  const { result, notes } = checked(edit, opts);
  const doc = { ok: result.ok, clean: result.clean, errors: result.errors, warnings: result.warnings, kept: result.kept, notes: [...result.notes, ...notes],
    runtime: result.timeline?.total ?? null };
  const lines = [...findingLines(result, notes), `cut check ${path.basename(edit.file)}: ${tally(result)}${result.timeline ? `, runs ${secs(result.timeline.total)} s` : ""}`];
  return [doc, lines.join("\n"), result.clean ? 0 : 1];
}

// ---- assemble ------------------------------------------------------------------------------------

const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
function hashInput(root, rel) {
  const abs = path.resolve(root, rel);
  if (rel.includes("%06d")) {
    const dir = path.dirname(abs), h = crypto.createHash("sha256");
    for (const f of fs.readdirSync(dir).filter((n) => /^\d{6}\.png$/.test(n)).sort()) h.update(`${f}:${sha256(path.join(dir, f))}\n`);
    return h.digest("hex");
  }
  return sha256(abs);
}

function ffmpegVersion(exe) {
  const r = spawnSync(exe, ["-hide_banner", "-version"], { encoding: "utf8" });
  return String(r.stdout ?? "").split("\n")[0].trim() || null;
}

/** Frames of the film at 64 px wide: each one's luma grid and luma spread. */
async function frameStats(file, [w, h]) {
  const width = 64, height = Math.max(2, Math.round((h * width) / w / 2) * 2), out = [];
  for await (const data of rawFrames(file, { width, height })) {
    const img = { width, height, channels: 3, data };
    const y = lumaPlane(img);
    let m = 0;
    for (const v of y) m += v;
    m /= y.length;
    let s = 0;
    for (const v of y) s += (v - m) ** 2;
    out.push({ sig: signature(img), std: Math.sqrt(s / y.length) });
  }
  return out;
}

/** Each voiceover against the film's own sound where it was placed: how late it plays, in ms, by the existing lag measure. */
function voiceoverSync(edit, outAbs, mute) {
  const tracks = (edit.cut.audio ?? []).filter((t) => t.role === "voiceover" && !mute.includes(t.role));
  if (!tracks.length) return [];
  const filmSound = parseWav(transcodeToWav(outAbs, "the film's sound is AAC or PCM in a container"), outAbs);
  const film = mono(filmSound), rate = filmSound.rate;
  return tracks.map((track) => {
    const sound = readSound(path.resolve(edit.root, track.file));
    let vo = mono(sound);
    if (sound.rate !== rate) vo = resamplePoly(vo, rate, sound.rate);
    const from = Math.round((track.in ?? 0) * rate), to = track.out !== undefined ? Math.round(track.out * rate) : vo.length;
    vo = vo.subarray(from, Math.min(to, vo.length));
    const at = Math.round(track.at * rate), heard = film.subarray(at, Math.min(film.length, at + vo.length));
    const tolerance = Math.min(40, ...(edit.cut.sync ?? []).filter((p) => p.audio === track.id).map((p) => p.toleranceMs));
    if (heard.length < 2048 || vo.length < 2048) return { id: track.id, measured: false, why: "under 2048 samples overlap" };
    const { lag, corr, from: readFrom } = findLag(vo.subarray(0, heard.length), heard, rate, 0.5);
    return { id: track.id, measured: true, lagMs: Number((lag * 1000).toFixed(2)), correlation: Number(corr.toFixed(3)), from: readFrom, toleranceMs: tolerance, drift: Math.abs(lag * 1000) > tolerance };
  });
}

async function cmdAssemble(edit, opts) {
  if (!CODECS.includes(opts.codec)) throw new PlError(`--codec is ${CODECS.join(" or ")}`);
  const outAbs = path.resolve(opts.out ?? path.join(edit.runDir, `${edit.film}.${opts.quality}${extensionFor(opts.codec)}`));
  const outDir = path.dirname(outAbs);
  const { resolved, notes, result } = checked(edit, opts, outDir);
  if (!result.ok) {
    const lines = [...findingLines(result, notes), `cut assemble: ${tally(result)}; nothing was written`];
    return [{ ok: false, errors: result.errors, warnings: result.warnings, kept: result.kept, written: null }, lines.join("\n"), 1];
  }
  const mute = opts.mute ?? [];
  const built = buildAssembly(edit.cut, resolved, { out: shown(edit.root, outAbs), quality: opts.quality, codec: opts.codec, mute });
  if (opts.dryRun) {
    const text = [...findingLines(result, notes), "argv (run from the repository's root, no shell):", JSON.stringify(["ffmpeg", ...built.args]), "", "filter graph:", built.graph,
      "", `dry run: ${secs(built.line.total)} s, nothing was written`].join("\n");
    return [{ ok: true, dryRun: true, args: built.args, graph: built.graph, total: built.line.total, written: null }, text, 0];
  }

  const exe = needFfmpeg("assembling a cut", { hint: "Without it, cut check and cut handoff still run." });
  const size = edit.cut.format.size;
  for (const [, r] of Object.entries(resolved.clips)) {
    if (r.kind !== "card") continue;
    const file = path.resolve(edit.root, r.file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, encodePng(drawCard(size, { shot: r.card.shot, says: r.card.says, note: "no render yet" })));
  }
  for (const title of edit.cut.titles ?? []) {
    const r = resolved.titles[title.id];
    if (!r.drawn) continue;
    const file = path.resolve(edit.root, r.file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, encodePng(drawTitle(title.text, size)));
  }
  fs.mkdirSync(outDir, { recursive: true });
  const run = spawnSync(exe, built.args, { cwd: edit.root, encoding: "utf8", maxBuffer: 1 << 26 });
  if (run.error || run.status !== 0) {
    fs.rmSync(outAbs, { force: true }); // ffmpeg may leave an empty file behind, which would read as a film
    const said = String(run.stderr ?? run.error?.message ?? "").trim().split("\n").filter(Boolean);
    const why = [...new Set([said[0], said.at(-1)].filter(Boolean))].join(" ... ");
    throw new PlError(`ffmpeg could not assemble the cut: ${why || `exit ${run.status}`}`);
  }

  // measured from the file written: the frames, then each voiceover against the film's own sound
  const fps = rateOf(edit.cut.format.fps);
  const measured = measureFindings({ frames: await frameStats(outAbs, size), fps, line: built.line, shots: edit.shots, resolved, quality: opts.quality });
  const sync = voiceoverSync(edit, outAbs, mute);
  for (const s of sync.filter((x) => x.drift)) {
    measured.push({ name: "sync-drift", level: "warning", id: s.id, message: `voiceover '${s.id}' plays ${s.lagMs} ms ${s.lagMs > 0 ? "late" : "early"} in the film (tolerance ${s.toleranceMs} ms; correlation ${s.correlation}, from the ${s.from})` });
  }
  for (const f of measured) {
    const k = (edit.cut.keep ?? []).find((e) => e.warning === f.name && e.id === f.id);
    if (k) f.kept = k.why;
  }
  const info = probe(outAbs);
  const record = {
    schema: 1, cut: shown(edit.root, edit.file), film: edit.film, quality: opts.quality, codec: opts.codec, mute,
    ffmpeg: ffmpegVersion(exe), determinism: DETERMINISM, cwd: "the repository's root",
    argv: ["ffmpeg", ...built.args], graph: built.graph,
    inputs: built.inputs.map((i) => ({ ...i, sha256: hashInput(edit.root, i.file) })),
    output: { file: shown(edit.root, outAbs), sha256: sha256(outAbs), bytes: fs.statSync(outAbs).size, duration: info.duration, frames: info.frames },
    timeline: built.line, findings: { check: [...result.warnings, ...result.kept], measured }, sync,
  };
  const planFile = path.join(outDir, "cut.plan.json");
  writeJson(planFile, record);
  const open = measured.filter((f) => !f.kept);
  const lines = [
    ...findingLines(result, notes),
    ...open.map((f) => `warning: [${f.name}] ${f.message}`), ...measured.filter((f) => f.kept).map((f) => `kept: [${f.name}] ${f.id}: ${f.kept}`),
    ...sync.map((s) => (s.measured ? `sync: voiceover '${s.id}' ${s.lagMs >= 0 ? "+" : ""}${s.lagMs} ms (+ is late; correlation ${s.correlation}, from the ${s.from}${s.correlation < 0.5 ? "; weak, a loud bed under it blurs the reading: assemble again with --mute music --mute effects to read it alone" : ""})` : `sync: voiceover '${s.id}' not measured: ${s.why}`)),
    `assembled ${shown(edit.root, outAbs)}: ${info.duration} s, ${info.frames} frames`, `record: ${shown(edit.root, planFile)}`,
  ];
  return [{ ok: true, written: outAbs, plan: planFile, duration: info.duration, measured, sync, warnings: result.warnings }, lines.join("\n"), 0];
}

// ---- sheet -------------------------------------------------------------------------------------

function defaultFilm(edit) {
  for (const quality of ["final", "animatic"]) for (const ext of [".mp4", ".mov"]) {
    const f = path.join(edit.runDir, `${edit.film}.${quality}${ext}`);
    if (isFile(f)) return f;
  }
  throw new PlError(`no assembled film under ${shown(edit.root, edit.runDir)}: run cut assemble first, or give --film FILE`);
}

async function cmdSheet(edit, opts) {
  const film = opts.film ? path.resolve(opts.film) : defaultFilm(edit);
  if (!isFile(film)) throw new PlError(`no such film: ${film}`);
  const line = timeline(edit.cut);
  const seq = openSequence(film, { what: "cut sheet" });
  const fps = seq.fps || rateOf(edit.cut.format.fps), last = Math.max(0, seq.total - 1);
  const index = (t) => Math.max(0, Math.min(last, Math.round(t * fps)));
  const mids = line.clips.map((c) => ({ c, n: index(c.start + c.length / 2) }));
  const clamp = (n) => Math.max(0, Math.min(last, n));
  const joins = line.joins.map((j) => { const tiles = joinTiles(j, fps); return { j, before: clamp(tiles.before), after: clamp(tiles.after) }; });
  const cols = Math.min(4, Math.max(1, mids.length)), pairCols = Math.min(6, Math.max(2, joins.length * 2));
  const cell = Math.min(cellWidth(cols, opts.maxWidth), cellWidth(pairCols, opts.maxWidth));
  const dims = [cell, Math.max(2, Math.round((seq.height * cell) / seq.width))];
  const want = [...new Set([...mids.map((m) => m.n), ...joins.flatMap((j) => [Math.max(0, j.before), j.after])])].sort((a, b) => a - b);
  const frames = new Map((await collect(seq, { at: want, dims })).map((f) => [f.index, f]));
  // a label is cut to its tile's width, so the time comes first after the name and the frame number last
  const tile = (n, label) => ({ img: frames.get(n)?.img, label: `${label} ${(n / fps).toFixed(1)}s #${n}` });
  const parts = [gridSheet(mids.map(({ c, n }) => tile(n, `${c.id} ${c.shot}`)).filter((t) => t.img), { cols, header: `${edit.film}: one tile per clip, its middle frame`, maxWidth: opts.maxWidth })];
  if (joins.length) {
    const pairs = joins.flatMap(({ j, before, after }) => [tile(Math.max(0, before), `${j.type} to ${j.to}`), tile(after, `in ${j.to}`)]).filter((t) => t.img);
    parts.push(gridSheet(pairs, { cols: pairCols, header: "every cut: the frame before it and the frame after", maxWidth: opts.maxWidth }));
  }
  const file = saveSheet(stack(parts, false), path.resolve(opts.out ?? path.join(edit.runDir, "sheet.png")));
  return [{ sheet: file, clips: mids.length, cuts: joins.length }, `cut sheet (${mids.length} clips, ${joins.length} cuts): ${file}`, 0];
}

// ---- handoff -----------------------------------------------------------------------------------

function cmdHandoff(edit, opts) {
  if (opts.for !== "resolve") throw new PlError("cut handoff --for resolve: Resolve is the one editor a hand-off is written for");
  const { resolved, result, notes } = checked(edit, opts);
  if (!result.ok) return [{ ok: false, errors: result.errors }, [...findingLines(result, notes), "cut handoff: fix the errors first; nothing was printed"].join("\n"), 1];
  const doc = handoff({ cut: edit.cut, plan: edit.plan, resolved, line: result.timeline });
  if (opts.out) {
    const file = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, doc.text);
    return [{ ok: true, file, operations: doc.operations }, `hand-off for Resolve (${doc.operations.length} operations): ${file}`, 0];
  }
  return [{ ok: true, heading: doc.heading, operations: doc.operations }, doc.text.trimEnd(), 0];
}

const SUB = { check: cmdCheck, assemble: cmdAssemble, sheet: cmdSheet, handoff: cmdHandoff };

export async function run(argv) {
  const [kind, ...rest] = argv;
  if (!kind) throw new PlError(HELP);
  if (kind === "--help" || kind === "-h") { emit(null, false, HELP); return 0; }
  if (!SUB[kind]) throw new PlError(`unknown cut command '${kind}' (check, assemble, sheet, handoff)`);
  const opts = parseArgs(rest, FLAGS);
  if (opts.help) { emit(null, false, HELP); return 0; }
  if (opts._.length !== 1) throw new PlError(`cut ${kind} takes one cut.json`);
  if (!QUALITIES.includes(opts.quality)) throw new PlError(`--quality is ${QUALITIES.join(" or ")}`);
  if (opts.maxWidth < 200) throw new PlError("--max-width wants 200 or more");
  for (const role of opts.mute) if (!["voiceover", "music", "effects"].includes(role)) throw new PlError(`--mute takes voiceover, music or effects, not '${role}'`);
  const [doc, text, code] = await SUB[kind](loadEdit(opts._[0]), opts);
  emit(doc, opts.json, text);
  return code;
}

