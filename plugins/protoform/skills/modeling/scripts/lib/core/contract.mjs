// The adapter contract: what a modeling tool's adapter exports, what each verb
// is given, and what it must return. This comment and the validators below are
// the whole contract; an adapter author needs nothing else.
//
// WHERE. An adapter is scripts/lib/<tool>/adapter.mjs and exports `adapter`.
// The tools are the table in adapters.mjs, loaded only when a command names
// one, so importing an adapter must start nothing and touch no disk or port.
//
//   export const adapter = {
//     contract: 1,
//     name: "blender",                  // the key in the table
//     title: "Blender",                 // for a person
//     verbs: {                          // all five keys, always
//       probe:   { call: async (ctx) => ({ ... }) },
//       run:     { call, flags: { ... }, input: "optional" },
//       stats:   { call, input: "required" },
//       export:  { call, formats: ["glb", "stl"] },
//       capture: { unsupported: "one sentence: why not, and what to do instead" },
//     },
//   };
//
// A VERB is either { unsupported: "why" }, which the command prints and exits 2
// on, or { call, flags?, input?, formats? }:
//   call     async (ctx) => the return shape below.
//   flags    the tool's own options, { "allow-document": { type, help, value?,
//            multi?, default? } }. type is "bool", "string", "int" or "float".
//            The command parses them, shows them in `mdl.mjs <verb> <tool>
//            --help`, and passes them in ctx.flags under camelCase keys
//            (ctx.flags.allowDocument). A name the command already uses
//            (COMMAND_FLAGS) is refused when the adapter loads.
//   input    does --input FILE (the .blend to work on) apply: "none" (the
//            default, a tool whose document is already open), "optional" or
//            "required". The command checks that the file exists.
//   formats  export only: the --format values taken, the default first.
//
// CTX, the one argument of every call. All paths are absolute.
//   verb       "probe" | "run" | "stats" | "export" | "capture"
//   flags      the tool's own flags, parsed
//   timeoutMs  give up after this long, kill what was started, and say so
//   input      the --input file, or null
//   outDir     (run, export, capture) an existing folder; every file returned
//              must be inside it. null for probe and stats.
//   script     (run) { path, sha256, text }: run this text, not a second read
//              of the path, so the hash on the result is of what ran
//   params     (run) the --params file merged with each --set KEY=VALUE, a
//              plain object, {} when none. How the script reads them is the
//              adapter's to define and document.
//   format     (export) one of the verb's formats
//   name       (export) the file name to write, without an extension
//   views      (capture) names from VIEWS
//   size       (capture) [width, height] in pixels
//
// RETURNS. Plain JSON-safe objects. Leave out what does not apply.
//   Every verb but probe returns
//     tool      { name, version, mode }  version a string or null; mode is
//               "headless" or "live"
//     ran       false when the tool ran and the job did not finish: the script
//               threw, the time ran out, no result came back. Default true.
//     error     with ran false: what went wrong, one paragraph
//     log       the tail of the tool's own output, at most 4,000 characters
//     warnings  [string]
//   probe    { found, version, mode, path?, notes: [string], why?, details? }
//            found false needs `why`: what is missing and how to put it right.
//            A tool that is absent, closed or refusing is found:false, never a
//            throw. Probe installs nothing, starts no desktop app, and changes
//            nothing in a running one.
//   run      + files, changed ([string]: the objects or parts this run made or
//            altered), checks, preview (true when what was made was rolled
//            back, so the tool's own document is unchanged)
//   stats    + facts, checks, skipped ([string]: what was not measured, and why)
//   export   + files, checks
//   capture  + files
//
//   files    [{ path, unit, up, role, view?, name? }]
//            path   absolute or relative to outDir
//            unit   what one unit in the file means: "mm" "cm" "m" "in" "ft"
//            up     "+X" "-X" "+Y" "-Y" "+Z" "-Z"
//            role   "model" (a mesh the checker can read: .glb .gltf .stl
//                   .obj), "source" (a .blend, a STEP), "picture"
//            A GLB is always m and +Y; a picture's unit and up are null.
//            Put the model to be checked first. Prefer GLB, which keeps names.
//            The command hashes each file; an adapter does not.
//   checks   rows this file's checkRow() accepts, for what only the tool can
//            measure (mesh.self-intersection from Blender's BVH). A row replaces
//            the checker's own `unmeasured` row of the same id, never a pass or
//            a fail. Say in `method` what was measured: the export, or the
//            document it came from.
//   facts    stats' numbers, with these names where they apply: vertices,
//            triangles, polygons { tri, quad, ngon }, valence { "4": 120 },
//            creases, modifiers [string], size { width, depth, height } in mm,
//            parts [{ name, ... }]. Lengths mm, areas mm2, volumes mm3. Other
//            names are the adapter's own.
//
// ERRORS. Throw MdlError (args.mjs) for usage and environment: the tool is not
// there, it refuses the document, a flag is missing. That is exit 2. A job that
// started and failed is returned, ran:false. That is exit 1. Never call
// process.exit, never print: the command prints.
//
// MESHES. A tool that only gives triangles writes its file with meshes.mjs:
//   writeGlb(parts, { unit, up }) -> Buffer    always metres and +Y on disk
//   writeStl(parts, { unit, up, toUnit, toUp, ascii }) -> Buffer
//   parts: [{ name, positions, indices?, normals? }], where positions and
//   normals are flat x,y,z arrays, unit and up say what they are in, and no
//   indices means every three points are a triangle. Winding is
//   counter-clockwise seen from outside.
//   So a Plasticity body in metres, Z up, is writeGlb(parts, { unit: "m",
//   up: "+Z" }) and is returned as { path, unit: "m", up: "+Y", role: "model" }.
import { camel, FLAG_TYPES, MdlError } from "./args.mjs";
import { MM, UPS } from "./units.mjs";

export const CONTRACT = 1;
export const VERBS = Object.freeze(["probe", "run", "stats", "export", "capture"]);
export const STATES = Object.freeze(["pass", "fail", "warn", "unmeasured"]);
export const ROLES = Object.freeze(["model", "source", "picture"]);
/** Flag names the commands use themselves; an adapter may not declare one. */
export const COMMAND_FLAGS = Object.freeze(["help", "json", "out", "input", "timeout", "set", "params", "format", "name", "views", "size", "result",
  "profile", "brief", "unit", "up", "weld", "samples"]);

/**
 * The named views, as degrees. Azimuth 0 is the front: the camera stands at -Y looking to +Y in a Z-up tool, at +Z
 * looking to -Z in a Y-up file. It grows counter-clockwise seen from above, so 90 is the model's +X side. Elevation is
 * above the horizon.
 * The obliques see every side, the top and the underside at least twice.
 */
export const VIEWS = Object.freeze({
  front: { azimuth: 0, elevation: 0 }, right: { azimuth: 90, elevation: 0 }, back: { azimuth: 180, elevation: 0 }, left: { azimuth: 270, elevation: 0 },
  top: { azimuth: 0, elevation: 90 }, bottom: { azimuth: 0, elevation: -90 },
  "oblique-1": { azimuth: 30, elevation: 25 }, "oblique-2": { azimuth: 120, elevation: 25 }, "oblique-3": { azimuth: 210, elevation: 25 },
  "oblique-4": { azimuth: 300, elevation: 25 }, "oblique-5": { azimuth: 45, elevation: -30 }, "oblique-6": { azimuth: 225, elevation: -30 },
});
/** What `capture` draws unless told: the six obliques. */
export const DEFAULT_VIEWS = Object.freeze(Object.keys(VIEWS).filter((v) => v.startsWith("oblique")));

const plain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v) => typeof v === "string" && v.trim() !== "";

/** Hold an adapter to the contract; throws naming everything wrong with it, so its author fixes it in one pass. */
export function validateAdapter(adapter, name) {
  const bad = [];
  if (!plain(adapter)) throw new MdlError(`the ${name} adapter exports no 'adapter' object`);
  if (adapter.contract !== CONTRACT) bad.push(`contract is ${adapter.contract}, not ${CONTRACT}`);
  if (adapter.name !== name) bad.push(`name is '${adapter.name}', not '${name}'`);
  if (!text(adapter.title)) bad.push("title is missing");
  for (const verb of Object.keys(adapter.verbs ?? {})) if (!VERBS.includes(verb)) bad.push(`verbs.${verb} is not a verb`);
  for (const verb of VERBS) {
    const v = adapter.verbs?.[verb];
    if (!plain(v)) { bad.push(`verbs.${verb} is missing: give { call } or { unsupported: "why" }`); continue; }
    if (text(v.unsupported)) { if (v.call) bad.push(`verbs.${verb} has both call and unsupported`); continue; }
    if (typeof v.call !== "function") { bad.push(`verbs.${verb}.call is not a function`); continue; }
    if (!["none", "optional", "required"].includes(v.input ?? "none")) bad.push(`verbs.${verb}.input is '${v.input}'`);
    if (verb === "export" && !(Array.isArray(v.formats) && v.formats.length && v.formats.every(text))) bad.push("verbs.export.formats must list at least one format");
    for (const [flag, spec] of Object.entries(v.flags ?? {})) {
      if (!/^[a-z][a-z0-9-]*$/.test(flag)) bad.push(`verbs.${verb}.flags: '${flag}' is not a flag name`);
      if (COMMAND_FLAGS.includes(flag)) bad.push(`verbs.${verb}.flags: --${flag} is the command's own`);
      if (!plain(spec) || !FLAG_TYPES.includes(spec.type)) bad.push(`verbs.${verb}.flags.${flag}.type must be one of ${FLAG_TYPES.join(", ")}`);
      else if (!text(spec.help)) bad.push(`verbs.${verb}.flags.${flag}.help is missing`);
    }
  }
  if (bad.length) throw new MdlError(`the ${name} adapter breaks the contract:\n  ${bad.join("\n  ")}`);
  return adapter;
}

const ROW_KEYS = ["id", "state", "value", "limit", "unit", "where", "method", "why", "source"];

/** A check row as the result file holds it. Throws on a row that would mislead: no id, an unknown state, a pass with nothing measured. */
export function checkRow(row) {
  const extra = plain(row) ? Object.keys(row).filter((k) => !ROW_KEYS.includes(k)) : ["(not an object)"];
  if (extra.length) throw new MdlError(`a check row has unknown keys: ${extra.join(", ")}`);
  if (!text(row.id)) throw new MdlError("a check row has no id");
  if (!STATES.includes(row.state)) throw new MdlError(`check ${row.id}: state '${row.state}' is not one of ${STATES.join(", ")}`);
  if (row.state === "unmeasured" && !text(row.why)) throw new MdlError(`check ${row.id}: unmeasured needs a why`);
  if (row.state !== "unmeasured" && (row.value === undefined || row.value === null)) throw new MdlError(`check ${row.id}: ${row.state} needs the value that was measured`);
  if (row.state !== "unmeasured" && !text(row.method)) throw new MdlError(`check ${row.id}: ${row.state} needs its method`);
  return Object.fromEntries(ROW_KEYS.map((k) => [k, row[k] ?? null]));
}

/** Hold what a verb returned to its shape, and fill in the defaults. */
export function validateReturn(verb, ret, who) {
  const bad = [];
  if (!plain(ret)) throw new MdlError(`${who} ${verb} returned ${ret === null ? "null" : typeof ret}, not an object`);
  const strings = (key) => { if (!Array.isArray(ret[key] ?? []) || !(ret[key] ?? []).every((s) => typeof s === "string")) bad.push(`${key} must be a list of strings`); return ret[key] ?? []; };
  if (verb === "probe") {
    if (typeof ret.found !== "boolean") bad.push("found must be true or false");
    if (ret.found === false && !text(ret.why)) bad.push("found false needs a why");
    const notes = strings("notes");
    if (bad.length) throw new MdlError(`${who} probe broke the contract: ${bad.join("; ")}`);
    return { found: ret.found, version: ret.version ?? null, mode: ret.mode ?? null, path: ret.path ?? null, why: ret.why ?? null, notes, details: ret.details ?? {} };
  }
  if (!plain(ret.tool) || !text(ret.tool.name) || !["headless", "live"].includes(ret.tool.mode)) bad.push('tool must be { name, version, mode: "headless" | "live" }');
  if (ret.ran !== undefined && typeof ret.ran !== "boolean") bad.push("ran must be true or false");
  if (ret.ran === false && !text(ret.error)) bad.push("ran false needs an error");
  const files = Array.isArray(ret.files ?? []) ? ret.files ?? [] : (bad.push("files must be a list"), []);
  files.forEach((f, i) => {
    if (!plain(f) || !text(f.path)) { bad.push(`files[${i}].path is missing`); return; }
    if (!ROLES.includes(f.role)) bad.push(`files[${i}].role must be one of ${ROLES.join(", ")}`);
    if (f.role !== "picture" && !Object.hasOwn(MM, f.unit)) bad.push(`files[${i}].unit must be one of ${Object.keys(MM).join(", ")}`);
    if (/\.(glb|gltf)$/i.test(f.path) && (f.unit !== "m" || f.up !== "+Y")) bad.push(`files[${i}] is glTF, which is always unit m and up +Y`);
    if (f.role !== "picture" && !UPS.includes(f.up)) bad.push(`files[${i}].up must be one of ${UPS.join(", ")}`);
  });
  const warnings = strings("warnings"), changed = strings("changed"), skipped = strings("skipped");
  if (!Array.isArray(ret.checks ?? [])) bad.push("checks must be a list");
  if (!plain(ret.facts ?? {})) bad.push("facts must be an object");
  if (bad.length) throw new MdlError(`${who} ${verb} broke the contract: ${bad.join("; ")}`);
  return {
    tool: { name: ret.tool.name, version: ret.tool.version ?? null, mode: ret.tool.mode }, ran: ret.ran ?? true, error: ret.error ?? null, log: ret.log ? String(ret.log).slice(-4000) : null,
    files, checks: (ret.checks ?? []).map(checkRow), changed, warnings, skipped, facts: ret.facts ?? {}, preview: ret.preview === true,
  };
}

/** The adapter's flags as help lines. */
export const flagHelp = (flags = {}) => Object.entries(flags)
  .map(([name, f]) => `  ${`--${name}${f.type === "bool" ? "" : ` ${f.value ?? f.type.toUpperCase()}`}`.padEnd(22)} ${f.help}`).join("\n");

/** Only the adapter's own flags out of the parsed options. */
export const ownFlags = (flags, opts) => Object.fromEntries(Object.keys(flags ?? {}).map((n) => [camel(n), opts[camel(n)]]));
