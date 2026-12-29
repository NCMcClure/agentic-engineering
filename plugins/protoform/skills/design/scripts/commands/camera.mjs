// camera: the recipe library and its pins, a move resolved and sampled before
// anything renders, and the move applied, checked and rendered in Blender or
// in the Unreal editor. Every native number is computed here in Node
// (lib/camera-native.mjs); the two Python scripts under scripts/dcc/ only
// apply a job and read values back. A run is judged by the result file its
// script writes, never by an exit code.
import fs from "node:fs";
import path from "node:path";
import { emit, pairs, parseArgs, PlError } from "../lib/args.mjs";
import { CHANNELS, DEFAULT_SUBJECT, compileRigs, frameCount, project, resolveWithSubject, sample, subjectLeaves, validateMove } from "../lib/camera.mjs";
import * as library from "../lib/camera-library.mjs";
import { BINDINGS, MARKER, TOOLS, buildJob, blenderArgv, mcpCall, renderSettings, toBlender, toUnreal, unrealRenderArgv, verify } from "../lib/camera-native.mjs";
import { ENV, SCRIPTS, UNREAL_STOCK_ONLY, doctor, needTool, renderUnreal, runBlender, runUnreal, versionNote } from "../lib/dcc.mjs";
import { NAME_RX, findRoot, loadConfig, runsDir, shotPath, writeJson } from "../lib/project.mjs";

const HELP = `usage: pl.mjs camera <subcommand> [options]

The library (recipes and shooting styles; --data is the area's data directory, --root the repository):
  list     [--data DIR] [--root DIR]                    every recipe and style: the catalog, the library, this repo's pins
  show     ID [--data DIR] [--root DIR]                 one recipe or style, from the pin, else the library, else the catalog
  save     FILE --data DIR [--as ID] [--replace]        keep a recipe or style in the library
  pin      ID... --root DIR [--data DIR] [--upgrade] [--force]
                                                        copy into .agents/camera/ so a shot's move cannot change under it
  status   --root DIR [--data DIR]                      each pin: current, behind, local or missing (exit 1 when any is not current)
  doctor                                                which of Blender, Unreal and ffmpeg are here, and what each missing one blocks

A move, before any render:
  resolve  ID | FILE [--params K=V]... [--fps N[/D]] [--subject X,Y,Z] [--root DIR] --out MOVE.json
                                                        a pinned recipe (or a recipe or move file) into a plain keyed move;
                                                        one line says when the subject leaves the frame, and when a pin was edited
  sample   MOVE.json [--t SECONDS]... [--subject X,Y,Z] every channel at each time, and where the subject lands in frame

In a tool (--tool blender | unreal):
  apply    MOVE.json --tool blender --blend FILE [--scene NAME] [--camera NAME] [--frame-start N] [--replace]
  apply    MOVE.json --tool unreal --uproject FILE --sequence /Game/.. --map /Game/.. [--camera NAME]
           [--binding spawnable|possessable] [--replace] [--tick-resolution N] [--print-job]
                                                        build the camera and its keys, read every frame back, and verify it.
                                                        It writes into the person's own project: the .blend is saved; in Unreal
                                                        a Level Sequence is made, and for a possessable a camera actor and the map
  verify   RESULT.json --move MOVE.json                 a result's read-back against the move (exit 1 when out of tolerance)
  render   MOVE.json --tool T --shot NAME [--source ID] --quality preview|final [--size WxH] [--deterministic]
           [--dof] [--motion-blur] [--engine workbench|eevee|cycles] [--samples N] [--device cpu|gpu]
           (and the same target flags as apply) [--print-job] [--collect]
                                                        preview: <shot>/<source>.mp4; final: <shot>/frames/<source>/000000.png, ...

  --replace     Blender: take over a camera that already has animation or a parent, and a scene whose frame rate
                or range the move would change (without it apply refuses both, and changes nothing).
                Unreal: delete a sequence that exists and build it again
  --binding     Unreal: spawnable (the sequence owns the camera; the default with the editor closed) or possessable
                (an actor in the level; the default with --print-job, since it is the binding measured in an open editor)
  --print-job   write the job and print the script's path and arguments instead of running the tool: for an
                Unreal editor that is open, where the agent makes the call through a tool that runs an editor
                Python file, then runs verify (or render --collect) on the result
  --collect     Unreal only, after a render started that way has finished: move its files into the shot
  --job-dir     where the job and result files go (default: .agents/perceptual/runs/camera/<name>/)
  --timeout     seconds before a tool is stopped (default: none)

Blender is PL_BLENDER, else blender on PATH. The Unreal command-line editor is PL_UNREAL, else UnrealEditor-Cmd on PATH.
Exit codes: 0 done; 1 a check found something (verify out of tolerance, status out of step, a pin refused);
2 usage or environment (a missing tool, a run that failed, a file that cannot be read).`;

const FLAGS = {
  data: { type: "string" }, root: { type: "string" }, as: { type: "string" }, replace: { type: "bool" }, upgrade: { type: "bool" }, force: { type: "bool" },
  params: { type: "string", multi: true }, fps: { type: "string" }, subject: { type: "string" }, out: { type: "string" }, t: { type: "float", multi: true },
  tool: { type: "string" }, blend: { type: "string" }, scene: { type: "string", default: "Shot" }, camera: { type: "string", default: "ShotCam" },
  "frame-start": { type: "int", default: 1 }, uproject: { type: "string" }, sequence: { type: "string" }, map: { type: "string" },
  binding: { type: "string" }, "tick-resolution": { type: "int", default: 24000 }, "print-job": { type: "bool" },
  move: { type: "string" }, shot: { type: "string" }, source: { type: "string", default: "candidate" }, quality: { type: "string", default: "preview" },
  size: { type: "string" }, deterministic: { type: "bool" }, dof: { type: "bool" }, "motion-blur": { type: "bool" }, engine: { type: "string" },
  samples: { type: "int" }, device: { type: "string" }, collect: { type: "bool" }, "job-dir": { type: "string" }, timeout: { type: "float", default: 0 },
  json: { type: "bool" },
};

const SIZES = { preview: [640, 360], final: [1920, 1080] };
const round = (v, n = 6) => (typeof v === "number" ? Number(v.toFixed(n)) : v);
const slash = (p) => p.split(path.sep).join("/");
/** A library call's own error as a usage error: the library throws plain errors with whole sentences. */
const guarded = (fn) => { try { return fn(); } catch (e) { if (e instanceof PlError) throw e; throw new PlError(e.message); } };

function readJsonFile(file, what) {
  let raw;
  try { raw = fs.readFileSync(file, "utf8"); } catch { throw new PlError(`cannot read ${what}: ${file}`); }
  try { return JSON.parse(raw); } catch (e) { throw new PlError(`${file} is not JSON: ${e.message}`); }
}

/** A move file, sound, or exit 2 naming every problem. */
export function loadMove(file) {
  if (!file) throw new PlError("give the move: a move.json written by `camera resolve`");
  const move = readJsonFile(path.resolve(file), "the move");
  if (move?.kind === "recipe") throw new PlError(`${file} is a recipe: resolve it into a move first (camera resolve ${file} --out move.json)`);
  const problems = validateMove(move);
  if (problems.length) throw new PlError(`${file} is not a sound move: ${problems.join("; ")}`);
  return move;
}

function point(text, flag) {
  const v = String(text).split(",").map(Number);
  if (v.length !== 3 || !v.every(Number.isFinite)) throw new PlError(`${flag} wants three numbers X,Y,Z in metres, got '${text}'`);
  return v;
}

function rateOf(text) {
  const m = /^(\d+)(?:\/(\d+))?$/.exec(String(text));
  if (!m || Number(m[1]) === 0 || m[2] === "0") throw new PlError(`--fps wants a rate such as 24 or 24000/1001, got '${text}'`);
  return [Number(m[1]), Number(m[2] ?? 1)];
}

function sizeOf(opts) {
  if (!opts.size) return SIZES[opts.quality] ?? SIZES.preview;
  const m = /^(\d+)x(\d+)$/.exec(opts.size);
  if (!m || Number(m[1]) < 16 || Number(m[2]) < 16) throw new PlError(`--size wants WIDTHxHEIGHT such as 1280x720, got '${opts.size}'`);
  return [Number(m[1]), Number(m[2])];
}

const rootOf = (opts) => (opts.root ? path.resolve(opts.root) : findRoot());

function toolOf(opts) {
  if (!TOOLS.includes(opts.tool)) throw new PlError(`--tool must be ${TOOLS.join(" or ")}${opts.tool ? `, got '${opts.tool}'` : ""}`);
  return opts.tool;
}

// ---- the library -----------------------------------------------------------------------------

function cmdList(opts) {
  const rows = guarded(() => library.list({ data: opts.data ?? null, root: opts.root ? path.resolve(opts.root) : null }));
  emit({ entries: rows }, opts.json, rows.map((r) => `${r.id.padEnd(16)} ${r.kind.padEnd(7)} ${(r.origin + (r.state ? ` (${r.state})` : "")).padEnd(18)} ${r.title ?? ""}`.trimEnd()).join("\n"));
  return 0;
}

function cmdShow(opts) {
  const [id] = opts._;
  if (!id) throw new PlError("show takes one id (see camera list)");
  const found = guarded(() => library.show(id, { data: opts.data ?? null, root: opts.root ? path.resolve(opts.root) : null }));
  emit(found, opts.json, `${found.id}: a ${found.kind} from the ${found.origin}${found.state ? ` (${found.state})` : ""}\n${JSON.stringify(found.content, null, 2)}`);
  return 0;
}

function cmdSave(opts) {
  const [file] = opts._;
  if (!file) throw new PlError("save takes the file of a recipe or style");
  if (!opts.data) throw new PlError("save needs the area's data directory (--data)");
  const done = guarded(() => library.save(file, { data: opts.data, as: opts.as ?? null, replace: opts.replace }));
  emit(done, opts.json, `${done.replaced ? "replaced" : "saved"} the ${done.kind} '${done.id}' in the library: ${done.file}`);
  return 0;
}

function cmdPin(opts) {
  if (!opts._.length) throw new PlError("pin takes one or more ids (see camera list)");
  if (!opts.root) throw new PlError("pin needs the repository to pin into (--root)");
  const done = guarded(() => library.pin(opts._, { data: opts.data ?? null, root: path.resolve(opts.root), upgrade: opts.upgrade, force: opts.force }));
  emit(done, opts.json, done.results.map((r) => `${r.action.padEnd(8)} ${r.kind} '${r.id}'${r.reason ? `: ${r.reason}` : ""}`).join("\n"));
  return done.ok ? 0 : 1;
}

function cmdStatus(opts) {
  const done = guarded(() => library.status({ data: opts.data ?? null, root: rootOf(opts) }));
  const lines = done.pins.map((p) => `${p.state.padEnd(8)} ${p.kind} '${p.id}' from the ${p.origin}${p.source === "gone" ? " (its source is gone; the pin still works)" : ""}`);
  if (!done.pins.length) lines.push("no recipe or style is pinned in this repo");
  lines.push(...done.problems.map((p) => `problem: ${p}`));
  emit(done, opts.json, lines.join("\n"));
  return done.ok ? 0 : 1;
}

function cmdDoctor(opts, env) {
  const tools = doctor(env);
  const lines = tools.map((t) => (t.found
    ? `${t.id}: found at ${t.path}${t.version ? `, version ${t.version}` : ""}${t.note ? `\n  ${t.note}` : ""}`
    : `${t.id}: missing\n  ${t.sentence}`));
  lines.push("", "With the Unreal editor open, check the session's own tool list for one that runs an editor Python file. When there is none:", `  ${UNREAL_STOCK_ONLY}`);
  emit({ tools, unrealStockOnly: UNREAL_STOCK_ONLY }, opts.json, lines.join("\n"));
  return 0;
}

// ---- a move ----------------------------------------------------------------------------------

function cmdResolve(opts) {
  const [what] = opts._;
  if (!what) throw new PlError("resolve takes a pinned recipe's id, or the file of a recipe or a move");
  if (!opts.out) throw new PlError("resolve needs somewhere to write the move (--out move.json)");
  const params = Object.fromEntries(pairs(opts.params, "--params").map(([k, v]) => [k, v !== "" && Number.isFinite(Number(v)) ? Number(v) : v]));
  let source, from, pin = null;
  const notes = [], said = [];
  if (/\.json$/i.test(what) || fs.existsSync(what)) {
    source = readJsonFile(path.resolve(what), "the recipe or move");
    from = what;
  } else {
    const pinned = guarded(() => library.resolvePinned(what, { root: rootOf(opts) }));
    if (pinned.kind !== "recipe") throw new PlError(`'${what}' is a style: it names recipes (${(pinned.content.recipes ?? []).join(", ")}); resolve one of those`);
    source = pinned.recipe;
    from = `the pin of '${what}'`;
    pin = { id: what, local: pinned.local, sha256: pinned.sha256, recorded: pinned.recorded };
    if (pinned.local) notes.push(`the pin of '${what}' was edited since it was pinned (its hash is not the one pin.json records); it is used as it stands, since the repo's copy is the authority. \`camera status\` shows it as local, and \`camera pin ${what} --upgrade --force\` puts the source back.`);
  }
  let move, subject = null;
  if (source?.kind === "move") {
    if (opts.params.length) throw new PlError("--params are a recipe's; a move file has none");
    const problems = validateMove(source);
    if (problems.length) throw new PlError(`${from} is not a sound move: ${problems.join("; ")}`);
    move = compileRigs(source);
    // a move file names no subject, so its framing is checked only against one the caller gives
    if (opts.subject) { const at = point(opts.subject, "--subject"); subject = { at, moves: false, onPurpose: false, leaves: subjectLeaves(move, at) }; }
  } else {
    const ctx = {};
    if (opts.fps) ctx.fps = rateOf(opts.fps);
    if (opts.subject) ctx.subject = { position: point(opts.subject, "--subject") };
    const resolved = guarded(() => resolveWithSubject(source, params, ctx));
    move = resolved.move;
    const at = resolved.subjectAt(0), end = resolved.subjectAt(move.duration);
    subject = { at: ctx.subject?.position ?? [...DEFAULT_SUBJECT.position], moves: at.some((v, k) => v !== end[k]), onPurpose: source.leavesSubject === true, leaves: subjectLeaves(move, resolved.subjectAt) };
  }
  if (subject?.leaves.length) {
    const first = subject.leaves[0], who = `the subject ${subject.moves ? "(walking from" : "at"} (${subject.at.map((v) => round(v, 3)).join(", ")})${subject.moves ? ")" : ""}`;
    if (subject.onPurpose) said.push(`the subject leaves the frame at ${first.from} s, which is what '${move.name}' is for: the move turns away from it`);
    else {
      notes.push(`${who} is ${subject.leaves.map((s) => `${s.how} from ${s.from} s to ${s.to} s`).join(", and ")} of this ${move.duration} s move: sample it (camera sample) and change the parameters, or the recipe, before anything renders`);
    }
  }
  const out = path.resolve(opts.out);
  writeJson(out, move);
  const sampled = CHANNELS.filter((c) => move.channels[c]?.samples);
  emit({ move: out, name: move.name, duration: move.duration, fps: move.fps, frames: frameCount(move), sampled, subject, pin, notes }, opts.json,
    [`wrote ${out}: '${move.name}', ${move.duration} s at ${move.fps[0]}${move.fps[1] === 1 ? "" : `/${move.fps[1]}`} fps (${frameCount(move)} frames)`
    + `${sampled.length ? `; a rig compiled ${sampled.join(", ")} to one key per frame` : "; every channel keeps its exact curve"}`, ...said, ...notes.map((n) => `note: ${n}`)].join("\n"));
  return 0;
}

function cmdSample(opts) {
  const move = loadMove(opts._[0]);
  const times = opts.t.length ? opts.t : [0, 0.25, 0.5, 0.75, 1].map((f) => round(f * move.duration));
  const subject = opts.subject ? point(opts.subject, "--subject") : null;
  const rows = times.map((t) => {
    const s = sample(move, t);
    const row = { t, ...Object.fromEntries(Object.entries(s).map(([k, v]) => [k, round(v)])) };
    if (subject) { const p = project(move, t, subject); row.subject = { u: round(p.u, 4), v: round(p.v, 4), depth: round(p.depth, 4), inFrame: p.inFrame }; }
    return row;
  });
  const cols = ["t", ...CHANNELS, "hfov"];
  const lines = [cols.map((c) => c.padStart(10)).join(""), ...rows.map((r) => cols.map((c) => String(round(r[c], 4)).padStart(10)).join("")
    + (r.subject ? `   subject ${r.subject.inFrame ? `at (${r.subject.u}, ${r.subject.v}) of the frame` : r.subject.u === null ? "behind the camera" : `out of frame at (${r.subject.u}, ${r.subject.v})`}, ${r.subject.depth} m away` : ""))];
  if (subject) lines.push("the subject's place is from the top-left corner: (0.5, 0.5) is the centre of the frame");
  emit({ move: move.name, samples: rows }, opts.json, lines.join("\n"));
  return 0;
}

// ---- in a tool -------------------------------------------------------------------------------

/** What the flags say the job acts on, and the converted move. Throws a usage error naming a missing flag. */
function targetOf(tool, opts, move) {
  if (tool === "blender") {
    if (!opts.blend) throw new PlError("--tool blender needs the .blend to work in (--blend FILE); one that does not exist yet is made");
    // without `replace` the script refuses a camera that already has animation or a parent, and a scene whose rate or range would change
    return { target: { scene: opts.scene, camera: opts.camera, file: path.resolve(opts.blend), replace: Boolean(opts.replace) }, native: toBlender(move, { frameStart: opts.frameStart }) };
  }
  for (const flag of ["sequence", "map"]) if (!opts[flag]) throw new PlError(`--tool unreal needs --${flag}, a content path such as /Game/Shots/${flag === "map" ? "Stage" : "S010"}`);
  // With the editor open the default is the binding the probes measured there. A spawnable is built through a
  // sequence player, which was measured only with the editor closed.
  const binding = opts.binding ?? (opts.printJob ? "possessable" : "spawnable");
  if (!BINDINGS.includes(binding)) throw new PlError(`--binding must be ${BINDINGS.join(" or ")}, got '${binding}'`);
  if (!opts.printJob && !opts.collect && !opts.uproject) throw new PlError("--tool unreal needs the project (--uproject FILE.uproject), unless the job is only printed (--print-job)");
  const route = opts.printJob ? "editor" : "commandlet";
  return {
    target: { sequence: opts.sequence, camera: opts.camera, binding, map: opts.map, route, replace: opts.replace, saveMap: route === "commandlet" },
    native: toUnreal(move, { tickResolution: opts.tickResolution }),
  };
}

function jobDir(opts, ...names) {
  return opts.jobDir ? path.resolve(opts.jobDir) : path.join(runsDir(rootOf(opts)), "camera", ...names);
}

/** Write a job, and remove the result an earlier run left: a result found later was written by the run that follows. */
function writeJob(file, job, resultFile) {
  writeJson(file, job);
  fs.rmSync(resultFile, { force: true });
}

/** What to say of the binding a printed Unreal job uses: the open editor's default, or the one asked for and what was measured of it there. */
function bindingLine(target, asked) {
  if (!asked) return `binding: ${target.binding}, the default with the editor open: it is the binding the probes measured in an open editor (the camera is an actor in the level, and the map is left unsaved)`;
  return target.binding === "spawnable"
    ? "binding: spawnable, as asked: the sequence player it is built through was measured only with the editor closed, so in an open editor this is a first run. Read the result before going on"
    : "binding: possessable, as asked: the camera is an actor in the level, and the map is left unsaved";
}

/**
 * What `--print-job` prints: for Unreal, the call an agent makes through a tool that runs an editor Python file
 * (the job is built for the open editor, so no closed-editor command line is offered for it: run the command
 * again without --print-job for that); for Blender, how the script is run by hand.
 */
function printed(tool, { jobFile, resultFile, blend, target = null, asked = false }) {
  const call = mcpCall({ script: SCRIPTS[tool], job: jobFile, result: resultFile });
  const lines = [`job: ${jobFile}`, `result (written by the script): ${resultFile}`, `script: ${call.file_path}`];
  if (tool === "unreal") {
    lines.push(bindingLine(target, asked),
      "this call creates assets in the person's open project, and a render blocks their editor until it ends: ask them once before the first call into the open editor",
      "with a tool that runs an editor Python file, call it with:", `  file_path: ${call.file_path}`, `  args_json: ${call.args_json}`,
      `the script's run(args) takes that object; the result file is the truth, and its one log line starts with ${MARKER}`);
    return { doc: { job: jobFile, result: resultFile, script: call.file_path, call, binding: target.binding }, text: lines.join("\n") };
  }
  const argv = blenderArgv({ blend: blend && fs.existsSync(blend) ? blend : null, script: SCRIPTS.blender, job: jobFile, result: resultFile });
  lines.push("run it as (one argument per line, after the Blender executable):", ...argv.map((a) => `  ${a}`));
  return { doc: { job: jobFile, result: resultFile, script: call.file_path, call, argv }, text: lines.join("\n") };
}

function verdictLines(v) {
  const lines = [`checked ${v.checked} frame${v.checked === 1 ? "" : "s"} against the move`];
  for (const [c, w] of Object.entries(v.worst)) lines.push(`  ${c.padEnd(9)} worst error ${w.error === Infinity ? "missing" : w.error.toExponential(2)} ${w.unit} (tolerance ${Number(w.tolerance.toPrecision(3))})`);
  lines.push(...v.problems.map((p) => `problem: ${p}`));
  lines.push(v.ok ? "verified: every channel is within tolerance on every frame" : "not verified");
  return lines;
}

function failedRun(run, opts, what) {
  const lines = [`${what} failed:`, ...run.problems.map((p) => `  ${p}`), ...run.warnings.map((w) => `  warning: ${w}`)];
  if (run.log) lines.push("the tool's last lines:", run.log);
  emit({ ok: false, problems: run.problems, warnings: run.warnings, status: run.status, log: run.log }, opts.json, lines.join("\n"));
  return 2;
}

function cmdApply(opts, env) {
  const move = loadMove(opts._[0]);
  const tool = toolOf(opts);
  const { target, native } = targetOf(tool, opts, move);
  const job = guarded(() => buildJob({ tool, actions: ["apply", "readback"], target, move: { id: move.name, sha256: library.contentHash(move) }, native }));
  const dir = jobDir(opts, move.name);
  const jobFile = path.join(dir, "apply.job.json"), resultFile = path.join(dir, "apply.result.json");
  writeJob(jobFile, job, resultFile);
  if (opts.printJob) {
    const p = printed(tool, { jobFile, resultFile, blend: opts.blend, target, asked: opts.binding !== undefined });
    emit({ ...p.doc, next: `pl.mjs camera verify ${resultFile} --move ${opts._[0]}` }, opts.json, `${p.text}\nthen: pl.mjs camera verify "${resultFile}" --move "${opts._[0]}"`);
    return 0;
  }
  const exe = needTool(tool, "applying a move", env);
  const common = { exe, job: jobFile, result: resultFile, expect: job.move, timeout: opts.timeout * 1000, ...(env?.spawn ? { spawn: env.spawn } : {}) };
  const run = tool === "blender" ? runBlender({ ...common, blend: target.file }) : runUnreal({ ...common, uproject: path.resolve(opts.uproject) });
  if (!run.ok) return failedRun(run, opts, `applying '${move.name}' in ${tool}`);
  const v = verify(move, run.result);
  const where = tool === "blender" ? `${target.file}, scene ${target.scene}, camera ${target.camera}` : `${target.sequence}, camera ${target.camera} (${target.binding})`;
  emit({ ok: v.ok, tool, version: run.result.version, target, result: resultFile, seconds: run.seconds, verify: v, warnings: run.warnings }, opts.json,
    [`applied '${move.name}' in ${tool} ${run.result.version ?? ""} (${run.seconds} s): ${where}`, ...run.warnings.map((w) => `warning: ${w}`), ...verdictLines(v), `result: ${resultFile}`].join("\n"));
  return v.ok ? 0 : 1;
}

function cmdVerify(opts) {
  const [file] = opts._;
  if (!file) throw new PlError("verify takes the result file a tool's script wrote");
  if (!opts.move) throw new PlError("verify needs the move the result is checked against (--move move.json)");
  const move = loadMove(opts.move);
  const result = readJsonFile(path.resolve(file), "the result");
  const v = verify(move, result);
  if (result?.move?.sha256 && result.move.sha256 !== library.contentHash(move)) {
    v.ok = false;
    v.problems.push(`the result was made from another move ('${result.move.id}'), not this file: apply this move, or verify against that one`);
  }
  const warnings = Array.isArray(result?.warnings) ? result.warnings : [];
  emit({ ...v, tool: result?.tool ?? null, version: result?.version ?? null, warnings }, opts.json, [...warnings.map((w) => `warning: ${w}`), ...verdictLines(v)].join("\n"));
  return v.ok ? 0 : 1;
}

const FRAME_FILE = /^\d{6}\.png$/;
const escapeRx = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const assetWord = (s) => s.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "x";

/** Where a shot's render goes: a preview is <shot>/<source>.mp4, a final is <shot>/frames/<source>/000000.png upward. */
export function shotOutput(shotDir, source, quality) {
  return quality === "preview" ? { kind: "mp4", dir: shotDir, file: path.join(shotDir, `${source}.mp4`) } : { kind: "png", dir: path.join(shotDir, "frames", source) };
}

function clearFrames(dir) {
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir)) if (FRAME_FILE.test(f)) fs.rmSync(path.join(dir, f));
}

/**
 * Move what Unreal rendered into a staging folder to where the shot keeps it. Unreal names frames
 * <name>.<frame number>.png, so they are renumbered 000000.png upward in frame order. Returns the files written.
 */
export function collectStaged({ staging, name, out }) {
  const have = fs.existsSync(staging) ? fs.readdirSync(staging) : [];
  if (out.kind === "mp4") {
    const video = have.filter((f) => f.toLowerCase().endsWith(".mp4")).sort();
    if (!video.length) return [];
    fs.mkdirSync(out.dir, { recursive: true });
    fs.renameSync(path.join(staging, video.at(-1)), out.file);
    return [out.file];
  }
  const rx = new RegExp(`^${escapeRx(name)}\\.(\\d+)\\.png$`, "i");
  const frames = have.map((f) => [f, rx.exec(f)]).filter(([, m]) => m).map(([f, m]) => [f, Number(m[1])]).sort((a, b) => a[1] - b[1]);
  if (!frames.length) return [];
  fs.mkdirSync(out.dir, { recursive: true });
  clearFrames(out.dir);
  return frames.map(([f], i) => {
    const dest = path.join(out.dir, `${String(i).padStart(6, "0")}.png`);
    fs.renameSync(path.join(staging, f), dest);
    return dest;
  });
}

function cmdRender(opts, env) {
  const move = loadMove(opts._[0]);
  const tool = toolOf(opts);
  if (!["preview", "final"].includes(opts.quality)) throw new PlError(`--quality must be preview or final, got '${opts.quality}'`);
  if (!opts.shot || !NAME_RX.test(opts.shot)) throw new PlError(`render needs the shot its footage belongs to (--shot NAME): one word of letters, digits, '_', '-' and '.'${opts.shot ? `, got '${opts.shot}'` : ""}`);
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(opts.source)) throw new PlError(`--source is a short word without dots, got '${opts.source}'`);
  if (opts.collect && tool !== "unreal") {
    throw new PlError("--collect is for an Unreal render started elsewhere (with --print-job, in an open editor): it moves that render's files into the shot. "
      + "A Blender render writes straight into the shot, so there is nothing to collect: run this without --collect to render.");
  }
  const root = rootOf(opts);
  const shotDir = shotPath(opts.shot, root, loadConfig(root));
  const out = shotOutput(shotDir, opts.source, opts.quality);
  const size = sizeOf(opts);
  const { target, native } = targetOf(tool, opts, move);
  const settings = guarded(() => renderSettings(tool, opts.quality, { deterministic: opts.deterministic, dof: opts.dof, motionBlur: opts.motionBlur || move.motionBlur === true,
    engine: opts.engine ?? null, samples: opts.samples ?? null, device: opts.device ?? null, mode: opts.printJob ? "queue" : "preset",
    platform: env?.platform ?? process.platform }));
  const dir = jobDir(opts, opts.shot, opts.source);
  const jobFile = path.join(dir, "render.job.json"), resultFile = path.join(dir, "render.result.json");
  const moveRef = { id: move.name, sha256: library.contentHash(move) };
  const expected = frameCount(move);
  const done = (files, seconds, extra = {}) => {
    const short = out.kind === "png" && files.length !== expected;
    const lines = [`rendered '${move.name}' in ${tool} (${opts.quality}, ${size[0]}x${size[1]}, ${seconds} s): ${out.kind === "mp4" ? files[0] : `${files.length} frames in ${out.dir}`}`,
      `two runs of this job repeat ${settings.repeats}`];
    if (short) lines.push(`warning: the move has ${expected} frames and ${files.length} were written`);
    if (tool === "unreal") lines.push("look at the first frame before trusting the rest: a camera binding that resolves to nothing renders the default view and still exits 0");
    emit({ ok: true, tool, quality: opts.quality, shot: opts.shot, source: opts.source, files, frames: out.kind === "png" ? files.length : expected, seconds, settings, ...extra }, opts.json, lines.join("\n"));
    return 0;
  };

  if (tool === "blender") {
    Object.assign(settings, { frames: [native.frameStart, native.frameEnd] });
    const job = guarded(() => buildJob({ tool, actions: ["render"], target, move: moveRef, render: { quality: opts.quality, out: out.dir, name: opts.source, size, settings } }));
    writeJob(jobFile, job, resultFile);
    if (opts.printJob) { const p = printed(tool, { jobFile, resultFile, blend: opts.blend }); emit(p.doc, opts.json, p.text); return 0; }
    const exe = needTool(tool, "rendering a shot", env);
    if (!fs.existsSync(target.file)) throw new PlError(`${target.file} does not exist: apply the move first, which makes the file and its camera`);
    if (out.kind === "png") clearFrames(out.dir);
    const run = runBlender({ exe, blend: target.file, job: jobFile, result: resultFile, expect: moveRef, timeout: opts.timeout * 1000, ...(env?.spawn ? { spawn: env.spawn } : {}) });
    if (!run.ok) return failedRun(run, opts, `rendering '${move.name}' in blender`);
    const files = (run.result.render?.files ?? []).filter((f) => fs.existsSync(f));
    if (!files.length) return failedRun({ ...run, problems: ["Blender reported a render and no file is there"] }, opts, `rendering '${move.name}' in blender`);
    return done(files, run.result.render.seconds ?? run.seconds, { warnings: run.warnings });
  }

  // Unreal renders into a staging folder under the run folder, and the files are moved into the shot afterwards
  const staging = path.join(dir, "staged");
  const preset = `${target.sequence.slice(0, target.sequence.lastIndexOf("/"))}/PLR_${assetWord(opts.shot)}_${assetWord(opts.source)}_${opts.quality}`;
  if (opts.collect) {
    const files = collectStaged({ staging, name: opts.source, out });
    if (!files.length) throw new PlError(`nothing to collect: ${staging} holds no ${out.kind === "mp4" ? "video" : "frames"} named for '${opts.source}'. Has the render finished?`);
    return done(files, 0);
  }
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });
  Object.assign(settings, { preset });
  const render = { quality: opts.quality, out: slash(staging), name: opts.source, size, settings };
  const job = guarded(() => buildJob({ tool, actions: ["render"], target, move: moveRef, render }));
  writeJob(jobFile, job, resultFile);
  if (opts.printJob) {
    const statusJob = path.join(dir, "status.job.json"), statusResult = path.join(dir, "status.result.json");
    writeJob(statusJob, { ...job, render: { ...render, settings: { ...settings, mode: "status" } } }, statusResult);
    const p = printed(tool, { jobFile, resultFile, target, asked: opts.binding !== undefined });
    const poll = mcpCall({ script: SCRIPTS.unreal, job: statusJob, result: statusResult });
    emit({ ...p.doc, status: poll }, opts.json, [p.text, "that call starts the render in the script's own queue and returns at once; the person's render queue is not touched",
      `to see whether it has finished, call the same tool with args_json: ${poll.args_json}`, "  (its result says rendering: true or false)",
      "when it has: run this same command with --collect in place of --print-job"].join("\n"));
    return 0;
  }
  const exe = needTool(tool, "rendering a shot", env);
  const uproject = path.resolve(opts.uproject);
  const spawn = env?.spawn ? { spawn: env.spawn } : {};
  const setUp = runUnreal({ exe, uproject, job: jobFile, result: resultFile, expect: moveRef, timeout: opts.timeout * 1000, ...spawn });
  if (!setUp.ok) return failedRun(setUp, opts, `writing the render preset for '${move.name}'`);
  const r = renderUnreal({ exe, uproject, map: target.map, sequence: target.sequence, preset, size, timeout: opts.timeout * 1000, ...spawn });
  if (!r.ok) return failedRun({ problems: r.problems, warnings: [], status: r.status, log: r.log }, opts, `rendering '${move.name}' in unreal`);
  const files = collectStaged({ staging, name: opts.source, out });
  if (!files.length) return failedRun({ problems: [`the render exited 0 and wrote no ${out.kind === "mp4" ? "video" : "frames"} into ${staging}`], warnings: [], status: 0, log: "" }, opts, `rendering '${move.name}' in unreal`);
  return done(files, r.seconds, { preset, argv: unrealRenderArgv({ uproject, map: target.map, sequence: target.sequence, preset, size }), warnings: setUp.warnings });
}

const SUBCOMMANDS = { list: cmdList, show: cmdShow, save: cmdSave, pin: cmdPin, status: cmdStatus, doctor: cmdDoctor, resolve: cmdResolve, sample: cmdSample, apply: cmdApply, verify: cmdVerify, render: cmdRender };

/** The names `camera` answers to, and the variable that names each tool, for the unit that lists them. */
export { SUBCOMMANDS, ENV, versionNote };

/**
 * pl.mjs camera <subcommand>. `env` is for tests: { env, platform } replace the process's own when a tool is
 * looked for, and `spawn` stands in for starting one.
 */
export async function run(argv, env = undefined) {
  const [name, ...rest] = argv;
  if (!name || name === "--help" || name === "-h") { emit(null, false, HELP); return name ? 0 : 2; }
  const fn = SUBCOMMANDS[name];
  if (!fn) throw new PlError(`unknown camera subcommand '${name}' (one of ${Object.keys(SUBCOMMANDS).join(", ")}; see --help)`);
  const opts = parseArgs(rest, FLAGS);
  if (opts.help) { emit(null, false, HELP); return 0; }
  return fn(opts, env);
}
