// check: measure one model file against a profile and a brief, and say what
// passed, what failed, and what was not measured.
import path from "node:path";
import { emit, MdlError, parseArgs } from "../lib/core/args.mjs";
import { BRIEF_HELP, loadBrief } from "../lib/core/brief.mjs";
import { checkFile } from "../lib/core/check.mjs";
import { loadProfile, profileNames } from "../lib/core/profile.mjs";
import { clearResult, exitOf, makeResult, resultText, sha256, writeResult } from "../lib/core/result.mjs";
import { mmPer, frameOf } from "../lib/core/units.mjs";

const HELP = () => `usage: mdl.mjs check <file.glb|.gltf|.stl|.obj|.ply> --profile NAME [--brief FILE] [options]

  --profile NAME         ${profileNames().join(" or ")} (mdl.mjs profiles shows their limits and where each comes from)
  --brief FILE           the numbers fixed before building; a miss on one of them always fails
  --unit U, --up AXIS    what an STL, OBJ or PLY is in, since none of them says (default: the profile's; AXIS is +Z, +Y, ...)
  --samples N            how many lines to measure walls with (default: the profile's)
  --weld MM              how close two points are the same one (default: a millionth of the diagonal)
  --result FILE          also write the result, as .json, last and whole
  --json                 print the result as JSON

Everything is reported in millimetres. Each check is pass, fail, warn or not measured, and the summary counts all four.
A proposed limit only warns. The verdict is fail when a check fails, incomplete when a required one could not be measured.
Exit codes: 0 passed, 1 failed or incomplete, 2 usage, or a file that is broken.

${BRIEF_HELP}`;

export function run(argv) {
  const opts = parseArgs(argv, { profile: { type: "string" }, brief: { type: "string" }, unit: { type: "string" }, up: { type: "string" }, samples: { type: "int" }, weld: { type: "float" }, result: { type: "string" }, json: { type: "bool" } });
  if (opts.help) { emit(null, false, HELP()); return 0; }
  if (opts._.length !== 1) throw new MdlError(opts._.length ? `one file at a time, got ${opts._.join(", ")}` : "name the file to check (see --help)");
  const result = opts.result ? path.resolve(opts.result) : null;
  if (result) clearResult(result);
  if (opts.unit) mmPer(opts.unit, "--unit");
  if (opts.up) frameOf(opts.up, "--up");
  if (opts.samples !== undefined && !(opts.samples >= 1 && opts.samples <= 1e6)) throw new MdlError("--samples must be from 1 to 1000000");
  if (opts.weld !== undefined && !(opts.weld > 0)) throw new MdlError("--weld must be above 0");
  const profile = loadProfile(opts.profile), brief = opts.brief ? loadBrief(opts.brief) : null;
  const found = checkFile(opts._[0], { profile, brief, unit: opts.unit ?? null, up: opts.up ?? null, weld: opts.weld ?? null, samples: opts.samples ?? null });
  const { file, ...rest } = found;
  const doc = makeResult({ tool: { name: "mdl-check", version: null, mode: "file" }, files: [file], ...rest, profile: profile.name, brief: brief ? { path: opts.brief, sha256: sha256(brief.text) } : null });
  if (result) writeResult(result, doc);
  emit(doc, opts.json, `${resultText(doc)}${result ? `\nresult: ${opts.result}` : ""}`);
  return exitOf(doc);
}
