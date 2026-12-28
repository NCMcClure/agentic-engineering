// One job in one Blender process: write the job, start Blender on it, read the
// result file, clean up. The rules of a run (no shell, the result file is the
// only proof) are lib/dcc-run.mjs's at the plugin's root.
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { blenderArgv, blenderVersion, findExe, judgeResult, runJob } from "../../../../../lib/dcc-run.mjs";
import { MdlError } from "../core/args.mjs";

export const VAR = "PL_BLENDER";
const SCRIPT = path.join(import.meta.dirname, "..", "..", "dcc", "model_blender.py");
const SCHEMA = 1, OLDEST = 5;
/** The builds the real runs behind this adapter were made on. */
export const MEASURED = Object.freeze(["5.0.0", "5.2.2"]);

/** { exe, version, why }: `why` says what to do when there is no Blender to use. Only --version is run, which opens no window. */
export function findBlender({ env = process.env, platform = process.platform, spawn = spawnSync } = {}) {
  const exe = findExe("blender", VAR, { env, platform, blenderInstalls: true });
  if (!exe) {
    return { exe: null, version: null, why: env[VAR] ? `${VAR} names ${env[VAR]}, and there is no such file; point it at the Blender program or unset it`
      : `no Blender on PATH${platform === "win32" ? " or in the Blender Foundation folder" : ""}; install Blender 5.0 or later from blender.org, or set ${VAR} to its program${platform === "darwin" ? " (/Applications/Blender.app/Contents/MacOS/Blender)" : ""}` };
  }
  const version = blenderVersion(exe, { spawn });
  if (!version) return { exe, version: null, why: `${exe} did not answer --version as Blender does; set ${VAR} to the Blender program itself` };
  if (Number.parseInt(version, 10) < OLDEST) return { exe, version, why: `Blender ${version} at ${exe} is too old: this needs 5.0 or later; install one, or set ${VAR} to it` };
  return { exe, version, why: null };
}

/** The same, or exit 2: called before anything in the output folder is touched. */
export function needBlender(deps) {
  const found = findBlender(deps);
  if (found.why) throw new MdlError(found.why);
  return found;
}

export const isMeasured = (version) => MEASURED.includes(version.split(" ")[0]);

/**
 * Run `job` ({ action, input, ... }) in the Blender needBlender found, and return { ok, result, error, log, warnings,
 * version }. A job that failed, ran out of time or left no result comes back with ok false, never as a throw.
 */
export function launch({ exe, version }, job, { timeoutMs, env = process.env, spawn = spawnSync, tmp = os.tmpdir() }) {
  const home = fs.mkdtempSync(path.join(tmp, "mdl-blender-")), id = crypto.randomUUID();
  const jobFile = path.join(home, "job.json"), resultFile = path.join(home, "result.json");
  let proc = null;
  try {
    fs.writeFileSync(jobFile, JSON.stringify({ schema: SCHEMA, id, ...job }));
    const blend = job.input && path.extname(job.input.path).toLowerCase() === ".blend" ? job.input.path : null;
    const run = runJob({
      exe, resultFile, timeout: timeoutMs,
      // Off is Blender's default, and said anyway: another person's .blend can carry scripts that run on opening. The flag
      // has to come before the file.
      args: ["--disable-autoexec", ...blenderArgv({ blend, script: SCRIPT, job: jobFile, result: resultFile })],
      judge: (r) => judgeResult({ tool: "blender", schema: SCHEMA, ...r, match: (found) => (found.job === id ? null : "the result is another job's, not this one's") }),
      // Its temporary files go where this run's are removed, so a killed Blender leaves none; SIGKILL, since a script in
      // an endless loop never gets to hear a polite signal.
      spawn: (file, args, opts) => (proc = spawn(file, args, { ...opts, killSignal: "SIGKILL", env: { ...env, TMP: home, TEMP: home, TMPDIR: home } })),
    });
    const output = `${proc?.stdout ?? ""}\n${proc?.stderr ?? ""}`.trim(), result = run.result?.job === id ? run.result : null;
    const log = [output.slice(-2400), result?.trace].filter(Boolean).join("\n").slice(-4000);
    return { ok: run.ok, result, version: result?.version ?? version, warnings: run.warnings, log, error: run.ok ? null : failure(run, proc, result, timeoutMs, fs.existsSync(resultFile)) };
  } finally {
    // A killed process can hold a file for a moment on Windows; what is left then is in the system's temporary folder.
    try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* left for the system */ }
  }
}

function failure(run, proc, result, timeoutMs, wrote) {
  if (proc?.error?.code === "ETIMEDOUT") return `Blender was stopped after ${timeoutMs / 1000} s: the job had not finished (--timeout SECONDS gives it longer)`;
  if (result?.error) return result.error;
  if (!proc?.error && !wrote) return `Blender ended (exit ${run.status}) before the job was finished and left no result: it could not open the file, it crashed, or the script closed it; the log's last lines say which`;
  return run.problems.join("; ");
}
