// run: hand a script to a modeling tool, and keep what it made. The script is
// read once and its hash is on the result, so a result names what made it.
import fs from "node:fs";
import { MdlError } from "../lib/core/args.mjs";
import { sha256 } from "../lib/core/result.mjs";
import { CHECKING, CHECKING_HELP, COMMON_HELP, needFile, runVerb } from "../lib/core/verb.mjs";

const HELP = `usage: mdl.mjs run <tool> <script> --out DIR [options]

  <script>               a file in the tool's own language (Python for Blender, JavaScript for Plasticity)
  --out DIR              where its files go, and run.result.json, written last
  --set KEY=VALUE        a parameter for the script, repeatable; a number, true or false is passed as one
  --params FILE          parameters as a JSON object; --set wins over it
${CHECKING_HELP}
${COMMON_HELP}

Exit codes: 0 it ran and what was checked passed, 1 the script failed or a check did, 2 usage or environment.
mdl.mjs run <tool> --help adds the tool's own options.`;

const value = (raw) => (raw === "true" ? true : raw === "false" ? false : raw.trim() !== "" && Number.isFinite(Number(raw)) ? Number(raw) : raw);

function paramsOf(opts) {
  let params = {};
  if (opts.params) {
    try { params = JSON.parse(fs.readFileSync(needFile(opts.params, "params file"), "utf8")); } catch (e) { throw e instanceof MdlError ? e : new MdlError(`--params ${opts.params} is not JSON: ${e.message}`); }
    if (params === null || typeof params !== "object" || Array.isArray(params)) throw new MdlError("--params must hold a JSON object");
  }
  const set = opts.set.map((pair) => { const i = pair.indexOf("="); if (i < 1) throw new MdlError(`--set wants KEY=VALUE, got '${pair}'`); return [pair.slice(0, i), value(pair.slice(i + 1))]; });
  return { ...params, ...Object.fromEntries(set) };
}

export const run = (argv, deps) => runVerb("run", argv, {
  help: HELP, needsOut: true, flags: { ...CHECKING, set: { type: "string", multi: true }, params: { type: "string" } },
  context(opts) {
    if (opts._.length !== 1) throw new MdlError(opts._.length ? `one script at a time, got ${opts._.join(", ")}` : "name the script to run");
    const file = needFile(opts._[0], "script"), bytes = fs.readFileSync(file);
    return { script: { path: file, sha256: sha256(bytes), text: bytes.toString("utf8") }, params: paramsOf(opts) };
  },
}, deps);
