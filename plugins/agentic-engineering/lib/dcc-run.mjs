// An external 3D tool, run with a job: where its program is, what build it is,
// the arguments that hand it a script, and one run of it. A tool is started as
// a program with an argument array, never through a shell, so a path with a
// space or a quote arrives whole. A run is judged by the result file its
// script writes and by nothing else: Unreal's commandlet returned 1 on success
// when it was measured, and Blender exits 0 when a script raises unless told
// otherwise. What a job says, and which script reads it, is the area's own.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };

// ---- finding a tool --------------------------------------------------------------------------

/** blender.exe in the newest versioned folder of the installer's own place on Windows, or null. */
function newestBlender(env) {
  const root = path.join(env.ProgramFiles ?? "", "Blender Foundation");
  let names;
  try { names = env.ProgramFiles ? fs.readdirSync(root) : []; } catch { return null; }
  return names.map((name) => /^Blender (\d+)\.(\d+)$/.exec(name)).filter(Boolean)
    .sort((a, b) => b[1] - a[1] || b[2] - a[2])
    .map(([name]) => path.join(root, name, "blender.exe")).find(isFile) ?? null;
}

/**
 * A program: the path its variable names (when that file exists), else the first on PATH, else null. A variable
 * that names no file is null and not papered over. `blenderInstalls` also looks in the Blender Foundation folder
 * on Windows, whose installer puts nothing on PATH.
 */
export function findExe(name, envVar, { env = process.env, platform = process.platform, blenderInstalls = false } = {}) {
  const named = env[envVar];
  if (named) return fs.existsSync(named) ? named : null;
  const exts = platform === "win32" ? [".exe", ".cmd", ""] : [""];
  for (const dir of (env.PATH ?? "").split(path.delimiter).filter(Boolean)) {
    for (const ext of exts) {
      const p = path.join(dir, name + ext);
      if (isFile(p)) return p;
    }
  }
  return blenderInstalls && platform === "win32" ? newestBlender(env) : null;
}

/** "5.2.2 LTS" from Blender's own --version line (a tenth of a second), or null. */
export function blenderVersion(exe, { spawn = spawnSync } = {}) {
  const r = spawn(exe, ["--version"], { encoding: "utf8", timeout: 20000 });
  const m = /^Blender\s+(\d+\.\d+(?:\.\d+)?(?:\s+LTS)?)/m.exec(r?.stdout ?? "");
  return m ? m[1].trim() : null;
}

/** The engine's version from the Build.version file two folders above its Binaries folder, or null: reading a file starts no engine. */
export function unrealVersion(exe) {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(path.dirname(exe), "..", "..", "Build", "Build.version"), "utf8"));
    return [v.MajorVersion, v.MinorVersion, v.PatchVersion].every(Number.isInteger) ? `${v.MajorVersion}.${v.MinorVersion}.${v.PatchVersion}` : null;
  } catch { return null; }
}

// ---- arguments -------------------------------------------------------------------------------

/** A path with every character outside letters, digits and `-._~/:` percent-encoded as UTF-8, and `\` written `/`. */
export function percentEncode(file) {
  let out = "";
  for (const byte of Buffer.from(String(file).replaceAll("\\", "/"), "utf8")) {
    const ch = String.fromCharCode(byte);
    out += /[A-Za-z0-9\-._~/:]/.test(ch) ? ch : `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}

/**
 * Blender's arguments, for an argument array and no shell. The exit-code flag and the .blend both come before
 * --python: after it the flag is too late and the script runs on the empty start-up scene. `blend` is left out
 * for a file that does not exist yet. `unattended: false` leaves out --background, --factory-startup and the
 * exit-code flag: Blender then opens its window with the person's own start-up file and add-ons.
 */
export function blenderArgv({ blend = null, script, job, result, unattended = true }) {
  return [...(unattended ? ["--background", "--factory-startup"] : []), ...(blend ? [blend] : []), ...(unattended ? ["--python-exit-code", "1"] : []),
    "--python", script, "--", "--job", job, "--result", result];
}

/**
 * The closed-editor arguments that run an Unreal script: one array element holds the script and its arguments.
 * The script's path may hold a space; an argument may not (the engine splits on spaces with no quote handling),
 * so both paths are percent-encoded and the script decodes them. No content path and no JSON goes on this line.
 */
export function unrealScriptArgv({ uproject, script, job, result }) {
  return [uproject, "-run=pythonscript", `-script=${String(script).replaceAll("\\", "/")} --job ${percentEncode(job)} --result ${percentEncode(result)}`,
    "-unattended", "-nosplash", "-nullrdr", "-stdout", "-FullStdOutLogOutput"];
}

// ---- a run and its result --------------------------------------------------------------------

/** The JSON a script printed on the line that carries `marker` and a space, or null. An engine prefixes the line with its log category. */
export function parseMarker(stdout, marker) {
  for (const line of String(stdout ?? "").split(/\r?\n/)) {
    const at = line.indexOf(`${marker} `);
    if (at === -1) continue;
    try { return JSON.parse(line.slice(at + marker.length + 1)); } catch { /* cut short: the file is the truth */ }
  }
  return null;
}

/**
 * Whether a run did what it was asked, from the result file alone. No file is a failure whatever the exit code;
 * a file that says ok is a pass whatever the exit code (Unreal's commandlet returned 1 on success and does not
 * pass a script's own code on). `resultText` is the file's text, or null when there is none. `match` is the
 * area's own check that the result is this job's: given the result, it returns a problem or null.
 */
export function judgeResult({ tool, schema, status, resultText, match = null }) {
  const warnings = [];
  if (resultText === null || resultText === undefined) {
    return { ok: false, result: null, warnings, problems: [`${tool} wrote no result file (exit ${status}), so nothing is known to have been done: the result file is the only proof a run finished`] };
  }
  let result;
  try { result = JSON.parse(resultText); } catch (e) { return { ok: false, result: null, warnings, problems: [`${tool}'s result file is not JSON: ${e.message}`] }; }
  if (!isObj(result)) return { ok: false, result: null, warnings, problems: [`${tool}'s result file does not hold an object`] };
  const problems = [];
  if (result.schema !== schema) problems.push(`the result is schema ${JSON.stringify(result.schema)}, and this command reads schema ${schema}`);
  if (result.tool !== tool) problems.push(`the result is from ${JSON.stringify(result.tool)}, not ${tool}`);
  const mismatch = match?.(result);
  if (mismatch) problems.push(mismatch);
  if (result.ok !== true) problems.push(`${tool} reported a failure: ${result.error || "no error text"}`);
  if (tool === "blender" && status !== 0 && result.ok === true) warnings.push(`Blender exited ${status} after writing a result that says ok`);
  for (const w of Array.isArray(result.warnings) ? result.warnings : []) warnings.push(String(w));
  return { ok: problems.length === 0, result, warnings, problems };
}

/** The last lines of a tool's log. */
export const tail = (text, n = 12) => String(text ?? "").trim().split(/\r?\n/).slice(-n).join("\n");

/**
 * One run of a tool with a job. The old result file is removed first, so a file found afterwards was written by
 * this run; then `judge({ status, resultText })` reads the outcome from that file alone and returns what
 * judgeResult does. Returns { ok, result, problems, warnings, status, seconds, log } and never throws for a
 * failed run: `log` is the tool's last lines when it failed, a run stopped after `timeout` milliseconds included.
 */
export function runJob({ exe, args, resultFile, judge, timeout = 0, spawn = spawnSync, now = () => performance.now() }) {
  fs.rmSync(resultFile, { force: true });
  const t0 = now();
  const r = spawn(exe, args, { encoding: "utf8", maxBuffer: 1 << 28, timeout: timeout || undefined, windowsHide: true });
  const seconds = Number(((now() - t0) / 1000).toFixed(2));
  let resultText = null;
  try { resultText = fs.readFileSync(resultFile, "utf8"); } catch { /* no file: the run failed */ }
  const judged = judge({ status: r?.status ?? null, resultText });
  if (r?.error) judged.problems.unshift(r.error.code === "ETIMEDOUT" ? `${path.basename(exe)} was stopped after ${timeout / 1000} s, before it finished` : `${path.basename(exe)} could not be started: ${r.error.message}`);
  const ok = judged.ok && !r?.error;
  return { ...judged, ok, status: r?.status ?? null, seconds, log: ok ? "" : tail(`${r?.stdout ?? ""}\n${r?.stderr ?? ""}`) };
}
