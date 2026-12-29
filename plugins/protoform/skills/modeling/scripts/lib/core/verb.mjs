// What run, stats, export and capture share: find the adapter, parse the
// command's flags together with the tool's own, call the verb, hold what came
// back to the contract, check the model it made, and write the result last.
import fs from "node:fs";
import path from "node:path";
import { ADAPTERS, loadAdapter, needVerb } from "./adapters.mjs";
import { emit, MdlError, parseArgs } from "./args.mjs";
import { loadBrief } from "./brief.mjs";
import { checkFile } from "./check.mjs";
import { flagHelp, ownFlags, validateReturn } from "./contract.mjs";
import { loadProfile } from "./profile.mjs";
import { READABLE } from "./read/model.mjs";
import { clearResult, exitOf, makeResult, resultText, sha256, writeResult } from "./result.mjs";

const OUTPUT = { out: { type: "string" } };
/** Flags for a verb that makes a model, which can then be checked in the same call. */
export const CHECKING = { profile: { type: "string" }, brief: { type: "string" }, samples: { type: "int" } };
export const CHECKING_HELP = `  --profile NAME         check the first model it made against this profile
  --brief FILE           and against this brief (needs --profile)
  --samples N            how many wall samples to take`;
export const COMMON_HELP = `  --input FILE           the tool's document to work on, where the tool takes one
  --timeout SECONDS      give up after this long (default 600)
  --json                 print the result file's JSON`;

/** A file the caller named, absolute; exit 2 when it is not there. */
export function needFile(file, what) {
  const full = path.resolve(file);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) throw new MdlError(`no ${what}: ${file}`);
  return full;
}

/**
 * The parsed call: { tool, adapter, v, opts, words } or { help }. The tool comes first, since which flags are known
 * depends on it; `<verb> --help` alone prints the general help.
 */
async function open(verb, argv, { flags, help, needsOut }, table) {
  if (!argv.length || argv[0] === "--help" || argv[0] === "-h") {
    if (argv.length) return { help };
    throw new MdlError(`name the tool: ${Object.keys(table).join(", ")} (see --help)`);
  }
  if (argv[0].startsWith("-")) throw new MdlError(`the tool comes first: mdl.mjs ${verb} <${Object.keys(table).join("|")}> ...`);
  const adapter = await loadAdapter(argv[0], table), v = adapter.verbs[verb];
  const known = { ...flags, input: { type: "string" }, timeout: { type: "float", default: 600 }, json: { type: "bool" }, ...(needsOut ? OUTPUT : { result: { type: "string" } }), ...v.flags };
  const opts = parseArgs(argv.slice(1), known);
  if (opts.help) return { help: v.unsupported ? `${adapter.title} does not do '${verb}': ${v.unsupported}` : `${help}${v.flags ? `\n\nOnly for ${adapter.title}:\n${flagHelp(v.flags)}` : ""}` };
  needVerb(adapter, verb);
  if (!(opts.timeout > 0)) throw new MdlError("--timeout must be above 0");
  if (needsOut && !opts.out) throw new MdlError("name the folder to write to: --out DIR");
  return { adapter, v, opts };
}

/** Each file the adapter returned, proved to be inside the output folder and hashed. */
function settle(files, outDir, started, warnings) {
  const home = outDir && fs.realpathSync(outDir);
  return files.map((f) => {
    if (!home) throw new MdlError(`it returned a file, ${f.path}, from a verb that has no output folder`);
    const full = path.resolve(home, f.path);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) throw new MdlError(`the adapter says it wrote ${f.path}, and it is not there`);
    const rel = path.relative(home, fs.realpathSync(full));
    if (rel.startsWith("..") || path.isAbsolute(rel)) throw new MdlError(`the adapter returned ${f.path}, which is outside the output folder`);
    // Two seconds of slack, for a file system that keeps time in steps.
    if (fs.statSync(full).mtimeMs < started - 2000) warnings.push(`${f.path} is older than this run: it may be left from an earlier one`);
    return { ...f, path: rel.split(path.sep).join("/"), sha256: sha256(fs.readFileSync(full)), unit: f.unit ?? null, up: f.up ?? null };
  });
}

/** The checker's rows with the adapter's put where the checker had none: a row it did measure is never replaced. */
export function mergeChecks(own, extra, warnings) {
  const rows = [...own];
  for (const row of extra) {
    const i = rows.findIndex((r) => r.id === row.id);
    if (i < 0) rows.push(row);
    else if (rows[i].state === "unmeasured") rows[i] = row;
    else if (row.state !== "unmeasured") warnings.push(`the tool also reported ${row.id} (${row.state}); the exported file's own measurement was kept`);
  }
  return rows;
}

/**
 * Run one verb of one tool. `shape` says what the command adds: its flags, its help, whether it needs --out, and
 * `context(opts, v)`, which returns the verb's own part of ctx. Returns the exit code.
 */
export async function runVerb(verb, argv, shape, { adapters = ADAPTERS } = {}) {
  const call = await open(verb, argv, shape, adapters);
  if (call.help) { emit(null, false, call.help); return 0; }
  const { adapter, v, opts } = call, outDir = shape.needsOut ? path.resolve(opts.out) : null;
  const resultFile = outDir ? path.join(outDir, `${verb}.result.json`) : opts.result ? path.resolve(opts.result) : null;
  if (resultFile) clearResult(resultFile);
  if (opts.brief && !opts.profile) throw new MdlError("--brief needs --profile");
  const profile = opts.profile ? loadProfile(opts.profile) : null, brief = opts.brief ? loadBrief(opts.brief) : null;
  const takes = v.input ?? "none";
  if (opts.input && takes === "none") throw new MdlError(`${adapter.title} takes no --input for '${verb}'`);
  if (!opts.input && takes === "required") throw new MdlError(`${adapter.title} needs --input FILE for '${verb}'`);
  const own = shape.context(opts, v);
  const input = opts.input ? needFile(opts.input, "input file") : null;
  if (outDir) try { fs.mkdirSync(outDir, { recursive: true }); } catch (e) { throw new MdlError(`cannot make the folder ${opts.out}: ${e.message}`); }

  const started = Date.now();
  const ret = validateReturn(verb, await v.call({ verb, flags: ownFlags(v.flags, opts), timeoutMs: Math.round(opts.timeout * 1000), input, outDir, ...own }), adapter.title);
  const warnings = [...ret.warnings], files = settle(ret.files, outDir, started, warnings);
  let checks = ret.checks.length ? ret.checks : null, required = [], skipped = [], facts = ret.facts;
  if (profile && ret.ran) {
    const models = files.filter((f) => f.role === "model" && READABLE.includes(path.extname(f.path).toLowerCase()));
    required = [...new Set([...profile.required, ...(brief?.requires ?? [])])];
    if (!models.length) { warnings.push(`it returned no model file this checker reads (${READABLE.join(", ")}), so nothing was measured`); checks ??= []; }
    else {
      const [first, ...rest] = models, found = checkFile(path.join(outDir, first.path), { profile, brief, unit: first.unit, up: first.up, samples: opts.samples ?? null });
      warnings.push(...found.warnings);
      if (rest.length) warnings.push(`only ${first.path} was checked; ${rest.map((f) => f.path).join(", ")} was not`);
      ({ required, skipped } = found);
      facts = { ...found.facts, ...ret.facts };
      checks = mergeChecks(found.checks, ret.checks, warnings);
    }
  }
  const script = own.script ? { script: path.basename(own.script.path), sha256: own.script.sha256, params: own.params } : {};
  const result = makeResult({ tool: ret.tool, ran: ret.ran, source: script, files, checks, required, skipped: [...skipped, ...ret.skipped.map((why) => ({ id: "tool", why }))], facts, changed: ret.changed, warnings,
    ...(profile ? { profile: profile.name } : {}), profiled: Boolean(profile), ...(ret.preview || (verb === "run" && ret.tool.mode === "live" && ret.ran) ? { preview: ret.preview } : {}), ...(ret.ran ? {} : { error: ret.error, log: ret.log }) });
  if (resultFile) writeResult(resultFile, result);
  emit(result, opts.json, resultText(result) + (resultFile ? `\nresult: ${resultFile}` : ""));
  return exitOf(result);
}
