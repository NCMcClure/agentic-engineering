// The one result file every command writes, schema 1:
//   { schema: 1, tool { name, version, mode }, ran, verdict, summary,
//     source { script, sha256, params }, files [{ path, sha256, unit, up }],
//     checks [{ id, state, value, limit, unit, where, method, why, source }],
//     required [id], skipped [{ id, why }], facts {}, changed [], warnings [] }
//
// `ran` says the job finished; `verdict` says what the checks found, and one
// never stands in for the other:
//   pass        every check that was judged held, and none that had to be
//               measured was left out
//   fail        at least one check failed
//   incomplete  nothing failed, but a required check could not be measured, or
//               nothing at all could be
//   null        nothing was judged: the job did not finish, or no profile was
//               named. A tool's own rows can still fail such a run, and never
//               pass it: they are a few facts and not a profile's worth
// There is no score: one number hides which check failed. `skipped` lists the
// checks nobody set a limit for, which is not the same as unmeasured.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { MdlError } from "./args.mjs";

export const SCHEMA = 1;
export const sha256 = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");

/** Does check row `id` answer for `wanted`: the id itself, or one of its instances (size.width for size). */
export const covers = (wanted, id) => id === wanted || id.startsWith(`${wanted}.`);

/** The verdict over the rows, and which required checks nothing measured. */
export function judgeRows(checks, required = []) {
  const missing = required.filter((want) => {
    const rows = checks.filter((c) => covers(want, c.id));
    return !rows.length || rows.some((c) => c.state === "unmeasured");
  });
  const measured = checks.some((c) => c.state !== "unmeasured");
  const verdict = checks.some((c) => c.state === "fail") ? "fail" : missing.length || !measured ? "incomplete" : "pass";
  return { verdict, missing };
}

/** One sentence that always says how many checks were not measured. */
export function summarize(checks, { ran = true, verdict = null, missing = [], profiled = true } = {}) {
  if (!ran) return "the job did not finish; nothing was judged";
  if (verdict === null && !checks.length) return "the job finished; no profile was named, so nothing was judged";
  const n = (state) => checks.filter((c) => c.state === state).length;
  const names = (state) => checks.filter((c) => c.state === state).map((c) => c.id).join(", ");
  const parts = [`${n("fail")} failed${n("fail") ? ` (${names("fail")})` : ""}`, `${n("warn")} warned${n("warn") ? ` (${names("warn")})` : ""}`, `${n("pass")} passed`,
    `${n("unmeasured")} unmeasured${n("unmeasured") ? ` (${names("unmeasured")})` : ""}`];
  return `${profiled ? verdict : `${verdict ?? "not judged"}, no profile was named; the tool's own checks`}: ${parts.join(", ")}${missing.length ? `; required but not measured: ${missing.join(", ")}` : ""}`;
}

/** Put the result together; the verdict and the summary are worked out here and nowhere else. */
export function makeResult({ tool, ran = true, source, files = [], checks = null, required = [], skipped = [], facts = {}, changed = [], warnings = [], profiled = true, ...more }) {
  const judged = ran && checks !== null;
  const { verdict: found, missing } = judged ? judgeRows(checks, required) : { verdict: null, missing: [] };
  const verdict = profiled || found === "fail" ? found : null;
  return {
    schema: SCHEMA, tool, ran, verdict, summary: summarize(checks ?? [], { ran, verdict, missing, profiled }),
    source: { script: null, sha256: null, params: {}, ...source }, files, checks: checks ?? [], required, skipped, facts, changed, warnings, ...more,
  };
}

/** 0 when what was judged passed, or nothing was asked to be judged; 1 otherwise. */
export const exitOf = (result) => (result.ran && (result.verdict === "pass" || result.verdict === null) ? 0 : 1);

/**
 * Remove an old result before the job starts, so a run that dies leaves none rather than yesterday's pass. The path
 * comes from a person's flag, so a file that is not one of these results is refused, never deleted.
 */
export function clearResult(file) {
  if (path.extname(file).toLowerCase() !== ".json") throw new MdlError(`the result file must end in .json, got ${file}`);
  let text;
  try { text = fs.readFileSync(file, "utf8"); } catch (e) {
    if (e.code === "ENOENT") return;
    throw new MdlError(`cannot replace ${file}: ${e.message}`);
  }
  let old = null;
  try { old = JSON.parse(text); } catch { /* not a result */ }
  if (old?.schema !== SCHEMA || !("verdict" in old) || !Array.isArray(old.checks)) throw new MdlError(`${file} exists and is not a result of this command; name another file`);
  fs.rmSync(file);
}

/** Write the result last and whole: a reader sees the finished file or none. */
export function writeResult(file, result) {
  const temp = `${file}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(temp, JSON.stringify(result, null, 2) + "\n");
    fs.renameSync(temp, file);
  } catch (e) {
    fs.rmSync(temp, { force: true });
    throw new MdlError(`the result could not be written to ${file}: ${e.message}`);
  }
}

const show = (v) => (Array.isArray(v) ? `${v[0] ?? "any"} to ${v[1] ?? "any"}` : String(v));

/** The result as a person reads it: what is wrong first. */
export function resultText(result) {
  const lines = [], order = ["fail", "warn", "unmeasured", "pass"];
  for (const f of result.files) lines.push(`${f.path}${f.unit ? `  (${f.unit}, up ${f.up})` : ""}`);
  const f = result.facts;
  if (f.size) lines.push(`${f.parts.length} part(s), ${f.triangles} triangles, ${f.size.width} x ${f.size.depth} x ${f.size.height} mm (width x depth x height)`);
  // What a picture cannot say of itself: whose colour is whose, which views to open, and what comes off after what.
  if (f.cut?.looksInto?.length) lines.push(`into the cut: ${f.cut.looksInto.join(", ")}`);
  if (f.explode) lines.push(`spread along ${f.explode.axis}: ${f.explode.order.map((r) => r.parts.join(" + ")).join(", then ")}`);
  if (f.colours) lines.push(`colours: ${f.colours.map((c) => `${c.part} ${c.colour}`).join(", ")}`);
  if (result.error) lines.push(`error: ${result.error}`);
  if (!result.ran && result.log) lines.push("the end of the tool's log:", result.log);
  for (const state of order) for (const c of result.checks.filter((r) => r.state === state)) {
    const unit = c.unit ? ` ${c.unit}` : "";
    const head = `${(state === "unmeasured" ? "not measured" : state).toUpperCase().padEnd(13)}${c.id.padEnd(24)}`;
    lines.push(head + (state === "unmeasured" ? c.why : `${c.value}${unit}${c.limit === null ? "" : `, limit ${show(c.limit)}${unit}`}${c.where ? `, at ${c.where}` : ""}`));
    if (state !== "unmeasured" && c.why) lines.push(`${" ".repeat(37)}${c.why}`);
  }
  for (const w of result.warnings) lines.push(`warning: ${w}`);
  const unset = result.skipped.filter((s) => s.id !== "tool");
  if (unset.length) lines.push(`not judged, no limit set: ${unset.map((s) => s.id).join(", ")}`);
  for (const s of result.skipped) if (s.id === "tool") lines.push(`not measured by the tool: ${s.why}`);
  if (result.preview === true) lines.push("previewed only: the document open in the tool is unchanged");
  if (result.preview === false) lines.push("committed: what was made is now in the document open in the tool");
  lines.push(result.summary);
  return lines.join("\n");
}
