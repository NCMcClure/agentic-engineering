// A brief is the numbers fixed before anything is built, as JSON. What it says
// is the person's own limit: a miss fails, even where a profile only warns, and
// whatever it names has to be measured or the verdict is incomplete.
import fs from "node:fs";
import { MdlError } from "./args.mjs";
import { CHECKS, LIMITABLE } from "./catalogue.mjs";
import { mmPer, round } from "./units.mjs";

/** The shape, as `check --help` prints it. */
export const BRIEF_HELP = `A brief (JSON; every key but unit may be left out, an unknown key is refused):
  {
    "unit": "mm",                       what every length below is in: mm, cm, m, in, ft
    "name": "bracket", "notes": "...",  for the reader; nothing checks them
    "size": { "width": 80, "depth": 40, "height": 25, "tolerance": 0.2 },
                                        width is X and height is up, in any file; name one side or more
    "volume": { "value": 21000, "tolerancePercent": 2 },
    "area":   { "value": 9000, "tolerancePercent": 2 },
    "parts": ["base", "lid"],           names that must be there, spelled exactly
    "contacts":   [{ "a": "base", "b": "lid", "tolerance": 0.05, "overlap": 0 }],
                                        they meet: no gap over tolerance, no overlap deeper than overlap (default: tolerance)
    "clearances": [{ "a": "pin", "b": "hole", "min": 0.2, "max": 0.4 }],
    "shells": 2,                        separate pieces of surface; a closed cavity is one too
    "triangles": 5000,                  the most triangles
    "pivot": { "at": "base-center", "tolerance": 0.1 },
                                        "base-center", "center", or [width, depth, height] of the origin from the box's low corner
    "grid": { "step": 500, "tolerance": 0.1, "axes": ["width", "depth"] },
    "limits": { "wall": 1.2, "mesh.closed": 0 },
                                        a number for a check that takes one, in place of the profile's; percentages as 0 to 100
    "requires": ["mesh.self-intersection"]
                                        checks that must be measured; everything named above already is
  }
  A tolerance is "tolerance" in the brief's unit or "tolerancePercent", one of the two.`;

const KEYS = ["unit", "name", "notes", "size", "volume", "area", "parts", "contacts", "clearances", "shells", "triangles", "pivot", "grid", "limits", "requires"];
const SIDES = ["width", "depth", "height"];
const plain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** Hold a brief to its shape and turn it into millimetres. Throws with every problem at once. */
export function readBrief(doc) {
  const bad = [];
  if (!plain(doc)) throw new MdlError("the brief is not a JSON object");
  const only = (obj, keys, where) => { for (const k of Object.keys(obj)) if (!keys.includes(k)) bad.push(`${where}${k} is not a key it knows (${keys.join(", ")})`); };
  const number = (v, where, { min = 0, above = false, whole = false } = {}) => {
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || (above && v === min) || (whole && !Number.isInteger(v))) { bad.push(`${where} must be a ${whole ? "whole " : ""}number ${above ? "above" : "of at least"} ${min}`); return 0; }
    return v;
  };
  const object = (key) => { if (doc[key] === undefined) return null; if (!plain(doc[key])) { bad.push(`${key} must be an object`); return null; } return doc[key]; };
  const items = (key) => { if (doc[key] === undefined) return []; if (!Array.isArray(doc[key])) { bad.push(`${key} must be a list`); return []; } return doc[key]; };
  only(doc, KEYS, "");
  let mm = 1;
  if (typeof doc.unit !== "string") bad.push("unit is missing: say what the lengths are in (mm, cm, m, in, ft)");
  else try { mm = mmPer(doc.unit, "unit"); } catch (e) { bad.push(e.message); }
  /** The range a value may lie in, from either kind of tolerance. */
  const range = (value, spec, where, scale) => {
    const fixed = spec.tolerance !== undefined, percent = spec.tolerancePercent !== undefined;
    if (fixed === percent) { bad.push(`${where} needs one of tolerance and tolerancePercent`); return [0, 0]; }
    const slack = fixed ? number(spec.tolerance, `${where}.tolerance`) : value * number(spec.tolerancePercent, `${where}.tolerancePercent`) / 100;
    return [round((value - slack) * scale), round((value + slack) * scale)];
  };
  const out = { size: null, volume: null, area: null, parts: null, contacts: [], clearances: [], shells: null, triangles: null, pivot: null, grid: null, limits: {}, requires: [] };

  const size = object("size");
  if (size) {
    only(size, [...SIDES, "tolerance", "tolerancePercent"], "size.");
    const given = SIDES.filter((s) => size[s] !== undefined);
    if (!given.length) bad.push("size names no side: give width, depth or height");
    out.size = Object.fromEntries(given.map((s) => { const v = number(size[s], `size.${s}`, { above: true }); return [s, { value: v * mm, range: range(v, size, "size", mm) }]; }));
  }
  for (const [key, scale] of [["volume", mm ** 3], ["area", mm ** 2]]) {
    const spec = object(key);
    if (!spec) continue;
    only(spec, ["value", "tolerance", "tolerancePercent"], `${key}.`);
    out[key] = range(number(spec.value, `${key}.value`, { above: true }), spec, key, scale);
  }
  if (doc.parts !== undefined) {
    out.parts = items("parts");
    if (!out.parts.length || !out.parts.every((p) => typeof p === "string" && p.trim())) bad.push("parts must be a list of names");
    else if (new Set(out.parts).size !== out.parts.length) bad.push("parts names one part twice");
  }
  const pair = (spec, where, keys) => {
    if (!plain(spec)) { bad.push(`${where} must be an object`); return null; }
    only(spec, ["a", "b", ...keys], `${where}.`);
    for (const k of ["a", "b"]) {
      if (typeof spec[k] !== "string" || !spec[k].trim()) bad.push(`${where}.${k} must be a part's name`);
      else if (Array.isArray(out.parts) && !out.parts.includes(spec[k])) bad.push(`${where}.${k} is '${spec[k]}', which parts does not list`);
    }
    if (spec.a === spec.b) bad.push(`${where} names one part twice`);
    return { a: spec.a, b: spec.b, id: `${spec.a}~${spec.b}` };
  };
  items("contacts").forEach((spec, i) => {
    const where = `contacts[${i}]`, p = pair(spec, where, ["tolerance", "overlap"]);
    if (!p) return;
    const tolerance = number(spec.tolerance, `${where}.tolerance`), overlap = spec.overlap === undefined ? tolerance : number(spec.overlap, `${where}.overlap`);
    out.contacts.push({ ...p, range: [round(-overlap * mm), round(tolerance * mm)] });
  });
  items("clearances").forEach((spec, i) => {
    const where = `clearances[${i}]`, p = pair(spec, where, ["min", "max"]);
    if (!p) return;
    const min = number(spec.min, `${where}.min`), max = spec.max === undefined ? null : number(spec.max, `${where}.max`, { min });
    out.clearances.push({ ...p, range: [round(min * mm), max === null ? null : round(max * mm)] });
  });
  if (doc.shells !== undefined) out.shells = number(doc.shells, "shells", { min: 1, whole: true });
  if (doc.triangles !== undefined) out.triangles = number(doc.triangles, "triangles", { min: 1, whole: true });
  const pivot = object("pivot");
  if (pivot) {
    only(pivot, ["at", "tolerance"], "pivot.");
    const named = ["base-center", "center"].includes(pivot.at);
    if (!named && !(Array.isArray(pivot.at) && pivot.at.length === 3 && pivot.at.every(Number.isFinite))) bad.push('pivot.at must be "base-center", "center" or three numbers');
    else out.pivot = { at: named ? pivot.at : pivot.at.map((v) => v * mm), limit: number(pivot.tolerance, "pivot.tolerance") * mm };
  }
  const grid = object("grid");
  if (grid) {
    only(grid, ["step", "tolerance", "axes"], "grid.");
    const axes = grid.axes ?? SIDES;
    if (!Array.isArray(axes) || !axes.length || !axes.every((a) => SIDES.includes(a))) bad.push(`grid.axes must be some of ${SIDES.join(", ")}`);
    out.grid = { step: number(grid.step, "grid.step", { above: true }) * mm, limit: number(grid.tolerance, "grid.tolerance") * mm, axes };
  }
  for (const [id, v] of Object.entries(object("limits") ?? {})) {
    if (!LIMITABLE.includes(id)) { bad.push(`limits.${id} is not a check that takes a number (${LIMITABLE.join(", ")})`); continue; }
    const { unit } = CHECKS[id];
    out.limits[id] = number(v, `limits.${id}`) * (unit === "mm" ? mm : unit === "mm2" ? mm ** 2 : 1);
  }
  for (const id of items("requires")) if (typeof id === "string" && Object.hasOwn(CHECKS, id)) out.requires.push(id); else bad.push(`requires names '${id}', which is not a check (mdl.mjs profiles --checks lists them)`);
  if (bad.length) throw new MdlError(`the brief is not sound:\n  ${bad.join("\n  ")}`);
  // What the brief gives a number for, it wants measured.
  const named = Object.entries(CHECKS).filter(([, c]) => c.brief && doc[c.brief] !== undefined && !(Array.isArray(doc[c.brief]) && !doc[c.brief].length)).map(([id]) => id);
  out.requires = [...new Set([...named, ...Object.keys(out.limits), ...out.requires])];
  return out;
}

export function loadBrief(file) {
  let text;
  try { text = fs.readFileSync(file, "utf8"); } catch (e) { throw new MdlError(`cannot read the brief ${file}: ${e.code === "ENOENT" ? "no such file" : e.message}`); }
  try { return { ...readBrief(JSON.parse(text.replace(/^\uFEFF/, ""))), text }; } catch (e) {
    if (e instanceof SyntaxError) throw new MdlError(`the brief ${file} is not JSON: ${e.message}`);
    throw new MdlError(`${file}: ${e.message}`);
  }
}
