// What scan and fit share as commands: lists of numbers from a flag, and an
// output folder that never holds an earlier run's pictures beside this run's.
import fs from "node:fs";
import path from "node:path";
import { MdlError } from "../core/args.mjs";
import { clearResult, sha256 } from "../core/result.mjs";

/** `1,2,3` as numbers, held to how many there must be. */
export function numbers(text, flag, counts = null, shape = "") {
  const words = text.split(","), list = words.map((w) => (w.trim() === "" ? NaN : Number(w)));
  if (list.some((v) => !Number.isFinite(v)) || (counts && !counts.includes(list.length))) throw new MdlError(`${flag} wants ${shape || "numbers with commas between them"}, got '${text}'`);
  return list;
}

/** Make the folder, and take away the last run's result and the pictures that result lists, and nothing else. */
export function startOutput(out, name) {
  const dir = path.resolve(out), file = path.join(dir, `${name}.result.json`);
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { throw new MdlError(`cannot make the folder ${out}: ${e.message}`); }
  let old = null;
  try { old = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* none, or not a result: clearResult says which */ }
  clearResult(file);
  if (old?.tool?.name === `mdl-${name}`) for (const f of old.files ?? []) if (f?.role === "picture" && typeof f.path === "string" && /^[\w.-]+\.png$/.test(f.path)) fs.rmSync(path.join(dir, f.path), { force: true });
  return { dir, file };
}

/** Write one file of a run into its folder and return its row for the result. */
export function put(dir, name, bytes, role) {
  try { fs.writeFileSync(path.join(dir, name), bytes); } catch (e) { throw new MdlError(`${name} could not be written: ${e.message}`); }
  return { path: name, role, sha256: sha256(bytes), unit: null, up: null };
}
