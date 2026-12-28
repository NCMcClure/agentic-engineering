// A profile is a target's limits as JSON, assets/profiles/<name>.json:
//   { schema: 1, name, title, unit, up, required: [id],
//     limits: { <id>: { limit, source, warn?, level?, with? } } }
//   unit, up  what an STL or OBJ is taken to be when nobody says
//   required  checks whose absence makes the verdict incomplete
//   limit     a number, or [low, high] for a range, in the check's own unit
//   source    a link to where the number comes from, or "proposed". A proposed
//             limit warns and never fails, whatever else the profile says:
//             a number nobody can point to must not stop anybody's work. A
//             brief that sets the same limit makes it firm.
//   warn      a second, milder limit: past it is a warning
//   level     "warn" for a sourced limit whose source calls it a sign, not a
//             fault
//   with      the other numbers the check needs, each { value, source }
import fs from "node:fs";
import path from "node:path";
import { MdlError } from "./args.mjs";
import { CHECKS } from "./catalogue.mjs";
import { frameOf, mmPer } from "./units.mjs";

export const PROFILES = path.join(import.meta.dirname, "..", "..", "..", "assets", "profiles");
export const PROPOSED = "proposed";

export const profileNames = (dir = PROFILES) => fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();

/** Everything wrong with a profile, as sentences. */
export function profileProblems(profile, name) {
  const bad = [], sourced = (s) => s === PROPOSED || /^https:\/\/\S+$/.test(s ?? "");
  if (profile?.schema !== 1) return ["schema is not 1"];
  if (profile.name !== name) bad.push(`name is '${profile.name}', not '${name}'`);
  if (!profile.title) bad.push("title is missing");
  try { mmPer(profile.unit); frameOf(profile.up); } catch (e) { bad.push(e.message); }
  for (const id of profile.required ?? []) if (!Object.hasOwn(profile.limits ?? {}, id)) bad.push(`required ${id} has no limit`);
  for (const [id, spec] of Object.entries(profile.limits ?? {})) {
    const check = Object.hasOwn(CHECKS, id) ? CHECKS[id] : null;
    if (!check) { bad.push(`limits.${id} is not a check`); continue; }
    if (check.brief) bad.push(`limits.${id} belongs in a brief`);
    if (!sourced(spec.source)) bad.push(`limits.${id}.source must be a link or "${PROPOSED}"`);
    const fits = check.hold === "range" ? Array.isArray(spec.limit) && spec.limit.length === 2 && spec.limit.every(Number.isFinite) : check.hold === "same" ? typeof spec.limit === "string" : Number.isFinite(spec.limit);
    if (!fits) bad.push(`limits.${id}.limit does not suit the check`);
    if (spec.level !== undefined && spec.level !== "warn") bad.push(`limits.${id}.level can only be "warn"`);
    for (const [key, w] of Object.entries(spec.with ?? {})) if (w?.value === undefined || !sourced(w.source)) bad.push(`limits.${id}.with.${key} needs a value and a source`);
  }
  return bad;
}

export function loadProfile(name, dir = PROFILES) {
  if (!name) throw new MdlError(`name a profile: --profile ${profileNames(dir).join(" or ")}`);
  if (!profileNames(dir).includes(name)) throw new MdlError(`no profile '${name}'; there is ${profileNames(dir).join(", ")}`);
  let profile;
  try { profile = JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), "utf8")); } catch (e) { throw new MdlError(`the profile ${name} cannot be read: ${e.message}`); }
  const bad = profileProblems(profile, name);
  if (bad.length) throw new MdlError(`the profile ${name} is not sound:\n  ${bad.join("\n  ")}`);
  return profile;
}
