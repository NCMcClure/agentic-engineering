// Blender and the Unreal editor for a camera move: where each is, what build it
// is, and one run of either with a job. Finding a program and running it, judged
// by its result file alone, is lib/dcc-run.mjs at the plugin's root, shared with
// the other areas; here are the camera's scripts, variables, measured builds and
// sentences. The Python each tool runs is scripts/dcc/camera_blender.py and
// camera_unreal.py, run from the plugin by path and never copied into a
// repository. The calls those scripts make were measured by two probes; the
// scripts themselves have not yet run in a tool.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { blenderVersion, findExe, runJob as runTool, tail, unrealVersion } from "../../../../lib/dcc-run.mjs";
import { PlError } from "./args.mjs";
import { MEASURED_ON, blenderArgv, judgeRun, unrealRenderArgv, unrealScriptArgv } from "./camera-native.mjs";
import { ffmpegPath } from "./ffmpeg.mjs";

export { blenderVersion, unrealVersion };

const DCC_DIR = path.join(import.meta.dirname, "..", "dcc");
/** The script each tool runs, by absolute path inside the plugin. */
export const SCRIPTS = Object.freeze({ blender: path.join(DCC_DIR, "camera_blender.py"), unreal: path.join(DCC_DIR, "camera_unreal.py") });
/** The environment variable that names each tool's executable when it is not on PATH. */
export const ENV = Object.freeze({ blender: "PL_BLENDER", unreal: "PL_UNREAL", ffmpeg: "PL_FFMPEG" });
const PROGRAM = { blender: "blender", unreal: "UnrealEditor-Cmd" };

/** What each missing tool blocks, and what still works without it: the sentences `camera doctor` prints and a command exits 2 with. */
export const MISSING = Object.freeze({
  blender: "Blender was not found, so no Blender shot can be applied, checked or rendered. Install Blender 5.0 or later (5.2 LTS is the build the calls were measured on), "
    + "or point PL_BLENDER at its executable. Resolving and sampling a move, and cutting footage that already exists, need no Blender.",
  unreal: "The Unreal command-line editor (UnrealEditor-Cmd) was not found, so no Unreal shot can be built or rendered with the editor closed. "
    + "Point PL_UNREAL at it: it sits in the engine's own folder under Engine/Binaries/<platform>/. With the editor open and a tool that runs an editor Python file, "
    + "`camera apply --print-job` still works, since the agent makes that call.",
  ffmpeg: "ffmpeg was not found, so a cut cannot be assembled and a video file cannot be read. Install it (brew install ffmpeg, apt install ffmpeg, winget install ffmpeg) "
    + "or point PL_FFMPEG at it. A folder of PNG frames needs no ffmpeg.",
});

/**
 * What to say when the editor is open and its MCP server lists no tool that runs an editor Python file: no stock
 * tool runs a console command or a Python file, and the stock keyframing tool takes no tangents. The three ways
 * on, in the order to offer them.
 */
export const UNREAL_STOCK_ONLY = "The editor is open and its MCP server lists no tool that runs an editor Python file, so this session cannot set exact curves in it: "
  + "the stock keyframing tool takes an interpolation name and no tangents. In order: (1) close the editor and apply from the command line, which is exact and is the default; "
  + "(2) on the person's yes, since it drives their window, type the `py` command into the editor's console box through the MCP server's UI automation; "
  + "(3) key through the stock tool with auto tangents, and say that the curve is then close and not exact.";

/** A tool's executable: the path its variable names (when that file exists), else the program on PATH, else null. */
export const toolPath = (tool, opts) => findExe(PROGRAM[tool], ENV[tool], opts);

/** The executable, or exit 2 with the tool's sentence: what needed it, the variable to set, and what still works. */
export function needTool(tool, neededFor, opts) {
  const exe = toolPath(tool, opts);
  if (exe) return exe;
  const named = (opts?.env ?? process.env)[ENV[tool]];
  throw new PlError(`${neededFor} needs ${tool === "blender" ? "Blender" : "the Unreal command-line editor"}. `
    + `${named ? `${ENV[tool]} names ${named}, and no file is there. ` : ""}${MISSING[tool]}`);
}

const numbers = (version) => (String(version ?? "").match(/\d+/g) ?? []).map(Number);

/** What to say about a build next to the measured one: null when it is the measured build, a refusal below Blender 5.0, else a caution. */
export function versionNote(tool, version) {
  if (!version) return { level: "note", text: `its version could not be read; the calls the script makes were measured on ${MEASURED_ON[tool]}` };
  const [a, b, c] = numbers(version), [ma, mb, mc] = numbers(MEASURED_ON[tool]);
  if (tool === "blender" && a < 5) return { level: "refuse", text: `Blender ${version} is too old: the script uses the slotted actions of 5.0 and later, and refuses anything earlier` };
  if (a === ma && b === mb && (c ?? mc) === mc) return null;
  return { level: "note", text: `${version} is not the build the calls the script makes were measured on (${MEASURED_ON[tool]}); read the result's warnings and check the first render by eye` };
}

/** Which tools are here: [{ id, found, path, version, env, note, sentence }]. `sentence` is set for a missing tool. */
export function doctor(opts = {}) {
  const out = [];
  for (const id of ["blender", "unreal"]) {
    const exe = toolPath(id, opts);
    const version = exe ? (id === "blender" ? blenderVersion(exe, opts) : unrealVersion(exe)) : null;
    out.push({ id, found: Boolean(exe), path: exe, version, env: ENV[id], measuredOn: MEASURED_ON[id], note: exe ? versionNote(id, version)?.text ?? null : null, sentence: exe ? null : MISSING[id] });
  }
  const ff = opts.env ? findExe("ffmpeg", ENV.ffmpeg, opts) : ffmpegPath();
  out.push({ id: "ffmpeg", found: Boolean(ff), path: ff, version: null, env: ENV.ffmpeg, measuredOn: null, note: null, sentence: ff ? null : MISSING.ffmpeg });
  return out;
}

/** One run of a tool with a camera job, judged by judgeRun: `expect` is the move the result must have been made from. */
export const runJob = ({ tool, expect = null, ...run }) => runTool({ ...run, judge: (outcome) => judgeRun({ tool, expect, ...outcome }) });

/** Run the Blender script with a job: { ok, result, problems, warnings, status, seconds, log }. */
export function runBlender({ exe, blend, job, result, ...rest }) {
  return runJob({ tool: "blender", exe, args: blenderArgv({ blend: blend && fs.existsSync(blend) ? blend : null, script: SCRIPTS.blender, job, result }), resultFile: result, ...rest });
}

/** Run the Unreal script with the editor closed: the exit code is ignored, the result file decides. */
export function runUnreal({ exe, uproject, job, result, ...rest }) {
  return runJob({ tool: "unreal", exe, args: unrealScriptArgv({ uproject, script: SCRIPTS.unreal, job, result }), resultFile: result, ...rest });
}

/**
 * The command-line render of a sequence through a saved preset. Here the exit code is good (0 rendered, 3 no
 * such sequence), but 0 does not mean the right picture: a broken camera binding renders the default view.
 * Returns { ok, status, seconds, problems, log }.
 */
export function renderUnreal({ exe, uproject, map, sequence, preset, size, timeout = 0, spawn = spawnSync, now = () => performance.now() }) {
  const t0 = now();
  const r = spawn(exe, unrealRenderArgv({ uproject, map, sequence, preset, size }), { encoding: "utf8", maxBuffer: 1 << 28, timeout: timeout || undefined, windowsHide: true });
  const seconds = Number(((now() - t0) / 1000).toFixed(2));
  const problems = [];
  if (r?.error) problems.push(`${path.basename(exe)} could not be started: ${r.error.message}`);
  else if (r.status === 3) problems.push(`the render exited 3: the sequence ${sequence} does not exist in the project (apply the move first)`);
  else if (r.status !== 0) problems.push(`the render exited ${r.status}`);
  return { ok: problems.length === 0, status: r?.status ?? null, seconds, problems, log: problems.length ? tail(`${r?.stdout ?? ""}\n${r?.stderr ?? ""}`) : "" };
}
