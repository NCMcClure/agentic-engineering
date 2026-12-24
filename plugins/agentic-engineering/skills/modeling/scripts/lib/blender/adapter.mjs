// The Blender adapter: every verb is one headless Blender on
// dcc/model_blender.py, whose docstring is the documentation of what a script
// is given. What a file holds is read back here and compared with what the
// scene held, since an exporter that drops a part still says it finished.
import fs from "node:fs";
import path from "node:path";
import { MdlError } from "../core/args.mjs";
import { VIEWS } from "../core/contract.mjs";
import { readModel } from "../core/read/model.mjs";
import { MM, mmPer, UPS } from "../core/units.mjs";
import { findBlender, isMeasured, launch, MEASURED, needBlender, VAR } from "./launch.mjs";

const TAKES = [".blend", ".glb", ".gltf", ".stl", ".obj"], BARE = [".stl", ".obj"], STYLES = ["clay", "parts", "wire", "silhouette"];
const INPUT_FLAGS = {
  "input-unit": { type: "string", value: "UNIT", help: "what one unit in an STL or OBJ --input is: mm (default), cm, m, in, ft" },
  "input-up": { type: "string", value: "AXIS", help: "which way is up in an STL or OBJ --input: +Z (default), +Y, ..." },
};
const CAPTURE_FLAGS = {
  style: { type: "string", value: "STYLE", default: "clay", help: "clay (default), parts (a colour each; the result's facts.colours says which is whose), wire (every edge drawn), silhouette (black on white)" },
  only: { type: "string", value: "NAME,NAME", help: "draw these parts and no others, as when a housing hides a joint" },
  cut: { type: "string", value: "SPEC", help: `take material away to show the inside, in mm with Z up; each cut face is closed flat and drawn
                         pale in its part's colour (in clay: orange). A cut picture is named <view>.cut.png.
                         x=12.5        removes what is above x = 12.5; x=12.5:below removes the other side. Also y=, z=
                         wedge:z:0:90  removes the wedge around the Z axis from the first angle to the second, turning
                         counter-clockwise as seen from +Z; it may pass 180. wedge:z@10,-5:0:90 turns about the line
                         through x = 10, y = -5 (the other two coordinates, in x, y, z order).
                         0 is +X about z, +Y about x, +Z about y. About z the 'front' camera stands at -90, 'right' at 0.
                         The result's facts.cut has each cut area and which views look into the cut` },
  whole: { type: "string", value: "NAME,NAME", help: "parts --cut leaves uncut, such as a bolt" },
  explode: { type: "string", value: "AXIS[:FACTOR]", help: `spread the parts along +X, -X, +Y, -Y, +Z or -Z in the order they come apart, with one even gap, wide enough
                         that neighbours do not cover each other in a drawn view, but for views that look nearly along the
                         axis. FACTOR (1 unless said) scales the gap. A part that is in another's way along the axis goes
                         before it; else their middles decide, so a part shut inside another comes out on the side it is
                         nearer to, and from the very middle on the side the sign names. Equal parts side by side move as
                         one, and the first part stays where it is. With --cut, the parts are cut first, in place.
                         The result's facts.explode has the order` },
};
/** STL has no unit, and a slicer takes it for millimetres with Z up; the OBJ is written the same way so that both read alike. */
const FORMATS = { glb: { unit: "m", up: "+Y" }, stl: { unit: "mm", up: "+Z" }, obj: { unit: "mm", up: "+Z" } };

/** The --input as the job takes it, or null. */
export function inputOf({ input, flags }) {
  const said = [flags.inputUnit, flags.inputUp].some((v) => v !== undefined);
  if (!input) { if (said) throw new MdlError("--input-unit and --input-up say what an --input file is in, and there is none"); return null; }
  const ext = path.extname(input).toLowerCase(), unit = flags.inputUnit ?? "mm", up = flags.inputUp ?? "+Z";
  if (!TAKES.includes(ext)) throw new MdlError(`Blender takes no ${ext || "nameless"} file here; it takes ${TAKES.join(", ")}`);
  if (said && !BARE.includes(ext)) throw new MdlError(`a ${ext} file says itself what its unit and up axis are; --input-unit and --input-up are for STL and OBJ`);
  if (!UPS.includes(up)) throw new MdlError(`--input-up is '${up}'; use one of ${UPS.join(", ")}`);
  return { path: input, metres: mmPer(unit, "--input-unit") / 1000, up };
}

const NUM = "(-?(?:\\d+(?:\\.\\d+)?|\\.\\d+))", AXES = "xyz";
const PLANE = new RegExp(`^([xyz])=${NUM}(?::(above|below))?$`, "i"), WEDGE = new RegExp(`^wedge:([xyz])(?:@${NUM},${NUM})?:${NUM}:${NUM}$`, "i");
const axisOf = (letter) => AXES.indexOf(letter.toLowerCase());

/**
 * --cut as the job takes it, lengths in metres. No sign, "<" or bracket starts or breaks it: PowerShell splits a word
 * such as -x=12.5 at its point, and both shells take "<" for a file.
 */
export function cutOf(spec) {
  const plane = PLANE.exec(spec), wedge = WEDGE.exec(spec);
  if (plane) return { spec, kind: "plane", axis: axisOf(plane[1]), at: Number(plane[2]) / 1000, below: plane[3]?.toLowerCase() === "below" };
  if (!wedge) throw new MdlError(`--cut is '${spec}'; it takes x=0 (removes what is above x = 0 mm), x=0:below, wedge:z:0:90 or wedge:z@10,5:0:90 (removes from the first angle to the second), with x, y or z`);
  const [from, to] = [Number(wedge[4]), Number(wedge[5])], sweep = (((to - from) % 360) + 360) % 360;
  if (!sweep) throw new MdlError(`--cut is '${spec}', whose two angles are the same direction, so there is no wedge between them`);
  return { spec, kind: "wedge", axis: axisOf(wedge[1]), through: [wedge[2], wedge[3]].map((v) => Number(v ?? 0) / 1000), from, sweep };
}

/** --explode as the job takes it. */
export function explodeOf(spec) {
  const m = new RegExp(`^([+-]?)([xyz])(?::${NUM})?$`, "i").exec(spec), factor = Number(m?.[3] ?? 1);
  if (!m || !(factor > 0)) throw new MdlError(`--explode is '${spec}'; it takes +X, -X, +Y, -Y, +Z or -Z, and :FACTOR above 0 after it, such as +Z:1.5`);
  return { spec: `${m[1] || "+"}${m[2].toUpperCase()}`, axis: axisOf(m[2]), sign: m[1] === "-" ? -1 : 1, factor };
}

/** The share of a cut's faces a view has to see to count as looking into it. */
const LOOKS = 0.25;

/** What the pictures hold beside the shapes, as { facts, warnings }: the cut, the order of an explode, the colour list. */
export function pictureFacts({ cut, explode, colours }, { views, flags }) {
  const facts = {}, warnings = [];
  if (cut) {
    const uncapped = [...cut.open, ...cut.failed], looks = (names) => names.filter((v) => cut.seen[v] >= LOOKS), looksInto = looks(views), better = looks(Object.keys(cut.seen));
    facts.cut = { spec: flags.cut, parts: cut.parts, whole: cut.whole, removed: cut.removed, uncapped, views: Object.fromEntries(views.map((v) => [v, cut.seen[v]])), looksInto };
    for (const name of cut.open) warnings.push(`${name} is open (an edge without a face on both sides), so its cut is left without a cut face and shows the inside of its skin; it is not hollow because it looks so`);
    for (const name of cut.failed) warnings.push(`Blender could not close the cut through ${name}, so it is left without a cut face; check its mesh with stats, or move the cut a little`);
    for (const name of cut.turned) warnings.push(`${name} had faces that disagree about which side is out; they were turned outwards for the cut, so a closed hollow inside it would show as solid`);
    if (cut.removed.length) warnings.push(`not drawn, since the cut removes all of it: ${cut.removed.join(", ")}; --whole keeps a part`);
    if (cut.parts.length && !looksInto.length) warnings.push(`none of the drawn views looks into the cut${better.length ? `; --views ${better.join(",")} ${better.length > 1 ? "do" : "does"}` : ", and no named view does: other parts or the cut's own walls hide it"}`);
  }
  if (explode) {
    const { spec } = explodeOf(flags.explode), { along } = explode;
    facts.explode = { axis: spec, gap: explode.gap, order: explode.order };
    if (along.length) warnings.push(`${and(along)} ${along.length > 1 ? "look" : "looks"} nearly along ${spec[1]}, so the parts still cover each other there`);
  }
  if (colours) {
    const by = Map.groupBy(colours, (c) => c.colour), shared = [...by.values()].filter((l) => l.length > 1);
    facts.colours = colours.map((c) => (by.get(c.colour).length > 1 ? { ...c, sharedWith: by.get(c.colour).filter((o) => o !== c).map((o) => o.part) } : c));
    if (shared.length) warnings.push(`there are more parts than colours, so ${shared.map((l) => `${and(l.map((c) => c.part))} are ${l.length > 2 ? "all" : "both"} ${l[0].colour}`).join("; ")}`);
  }
  return { facts, warnings };
}

/** A path this verb will write, cleared of an earlier run's file. The input is never one: it would be lost. */
function target(ctx, name) {
  const file = path.join(ctx.outDir, name);
  if (!fs.existsSync(file)) return file;
  const real = (p) => { const r = fs.realpathSync.native(p); return process.platform === "win32" ? r.toLowerCase() : r; };
  if (ctx.input && real(ctx.input) === real(file)) throw new MdlError(`--input is ${name} in the output folder, which this command writes; give another --out, so that the input is kept`);
  fs.rmSync(file);
  return file;
}

/** The mesh.self-intersection row out of what Blender found. */
export function intersectionRow({ parts, big, most, tested }) {
  const id = "mesh.self-intersection", within = parts.filter((p) => p.within), list = within.length ? within : parts, key = within.length ? "within" : "between";
  if (!list.length && big.length) return { id, state: "unmeasured", why: `${big.join(", ")} has more than ${most} triangles, too many to test against each other` };
  const method = `BVH overlap on the evaluated mesh in Blender, not the exported file; ${tested} part(s), each against itself and never against another; faces that share a point, only touch or lie flat on each other are not counted`;
  const base = { id, value: list.reduce((n, p) => n + p[key], 0), limit: 0, method };
  if (!list.length) return { ...base, state: "pass" };
  const where = `${list[0].name}, ${list[0].at.join(", ")} mm${list.length > 1 ? ` and in ${list.slice(1).map((p) => p.name).join(", ")}` : ""}`;
  return within.length ? { ...base, state: "fail", where, why: "pairs of triangles of one surface pass through each other" }
    // Loose pieces pushed into each other are how much game geometry is made, and a fault only where a solid is needed.
    : { ...base, state: "warn", where, why: "separate pieces inside one part pass through each other: sound for a picture or a game, not for a print; join them with a Boolean" };
}

const and = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);

/** What a script can get wrong and still leave a sound file: a cutter that became a part, and sizes a scale distorts. */
export function trapWarnings({ operands = [], scaled = [] }) {
  return [
    ...operands.map(({ name, by }) => `${name} is exported as a part of its own, and is also what ${and(by.map((b) => `the Boolean "${b.modifier}" on ${b.object} (${b.operation})`))} ${by.length > 1 ? "work" : "works"} with; mdl.helper(obj) keeps it out, unless it is meant to be a part`),
    ...scaled.map(({ name, scale, own, modifiers }) => `${name} is scaled ${scale.join(" x ")}${own ? "" : " by its parent"}, and ${and(modifiers.map((m) => `"${m.name}" (${m.type})`))} ${modifiers.length > 1 ? "work" : "works"} before the scale does: sizes set there come out ${
      new Set(scale).size === 1 ? `${scale[0]} times as large` : "multiplied by it, differently along each axis"}; build it at its real size, or apply the scale to the mesh`),
  ];
}

/** Read an export back and hold it to what the scene held: { problems, warnings }. */
export function readBack(file, { unit, up }, written) {
  let model;
  try { model = readModel(file, { unit, up }); } catch (e) { if (!(e instanceof MdlError)) throw e; return { problems: [e.message], warnings: [] }; }
  const problems = [], warnings = [], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of model.parts) for (let i = 0; i < p.positions.length; i += 3) {
    const [x, y, z] = p.positions.subarray(i, i + 3), at = up === "+Y" ? [x, -z, y] : [x, y, z];
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], at[k]); hi[k] = Math.max(hi[k], at[k]); }
  }
  // Six decimals of a millimetre are what an OBJ keeps, and a 32-bit float less than that on something large.
  const far = Math.max(...written.low.map(Math.abs), ...written.high.map(Math.abs)), slack = 1e-3 + 1e-5 * far;
  if ([0, 1, 2].some((k) => !(Math.abs(lo[k] - written.low[k]) <= slack && Math.abs(hi[k] - written.high[k]) <= slack))) {
    const box = (a, b) => `${a.map((v) => v.toFixed(2)).join(", ")} to ${b.map((v) => v.toFixed(2)).join(", ")} mm`;
    problems.push(`the file spans ${box(lo, hi)}, and the scene ${box(written.low, written.high)}`);
  }
  if (model.named) {
    const names = new Set(model.parts.map((p) => p.name)), lost = written.names.filter((n) => !names.has(n));
    if (lost.length && model.parts.length === new Set(written.names).size) warnings.push(`the ${path.extname(file).slice(1).toUpperCase()} spells some names its own way: ${lost.join(", ")}`);
    else if (lost.length) problems.push(`the file is missing ${lost.join(", ")}`);
  }
  return { problems, warnings };
}

/** The adapter over a way to start Blender; `deps` lets a test stand in for the program. */
export function makeAdapter(deps = {}) {
  /** `more` says what will be written, and is asked only once the input is taken and Blender is there: it clears old files. */
  const start = (ctx, action, more = () => ({})) => {
    const input = inputOf(ctx), blender = needBlender(deps), done = launch(blender, { action, input, ...more() }, { ...deps, timeoutMs: ctx.timeoutMs });
    const ret = { tool: { name: "blender", version: done.version, mode: "headless" }, ran: done.ok, log: done.log, warnings: [...done.warnings] };
    if (!done.ok) ret.error = done.error;
    if (done.ok && done.result.intersections) ret.checks = [intersectionRow(done.result.intersections)];
    if (done.ok) ret.warnings.push(...trapWarnings(done.result));
    if (done.ok && done.result.facts) {
      ret.facts = done.result.facts;
      if (input && [".glb", ".gltf", ".stl"].includes(path.extname(input.path).toLowerCase())) {
        const { polygons, valence, ...facts } = ret.facts;
        ret.facts = { ...facts, parts: facts.parts.map(({ polygons: _, valence: __, ...p }) => p) };
        ret.skipped = ["polygons and valence: this kind of file keeps triangles only, with points split at every hard edge"];
      }
    }
    return { ret, result: done.result };
  };
  /** An export that does not hold what the scene did is a failed job, and no file of it is left to be taken for a good one. */
  const settle = (ret, model, form, written, drop) => {
    if (ret.ran) {
      const back = readBack(model, form, written);
      ret.warnings.push(...back.warnings);
      if (back.problems.length) Object.assign(ret, { ran: false, error: `${path.basename(model)} does not hold what the scene does: ${back.problems.join("; ")}` });
    }
    if (!ret.ran) { for (const f of drop) fs.rmSync(f, { force: true }); delete ret.checks; }
    return ret.ran;
  };

  return {
    contract: 1, name: "blender", title: "Blender",
    verbs: {
      probe: {
        call: async () => {
          const { exe, version, why } = findBlender(deps);
          return { found: !why, version, mode: "headless", path: exe, ...(why ? { why } : {}), notes: why || isMeasured(version) ? [] : [`this adapter was measured on ${MEASURED.join(" and ")}, not on ${version}; look at the first captures before trusting it`], details: { variable: VAR } };
        },
      },
      run: {
        input: "optional", flags: INPUT_FLAGS,
        call: async (ctx) => {
          let blend, model;
          const { ret, result } = start(ctx, "run", () => {
            [blend, model] = ["model.blend", "model.glb"].map((name) => target(ctx, name));
            return { script: { path: ctx.script.path, text: ctx.script.text }, params: ctx.params, blend, model };
          });
          if (!settle(ret, model, FORMATS.glb, result?.written, [blend, model])) return ret;
          // A .blend that came in may count in another unit than metres, and keeps it.
          const unit = Object.keys(MM).find((u) => Math.abs(MM[u] / 1000 / result.metres - 1) < 1e-4);
          if (!unit) ret.warnings.push(`one unit in the .blend is ${result.metres} m, which has no name here; the GLB is in metres`);
          return { ...ret, changed: result.changed, files: [{ path: model, ...FORMATS.glb, role: "model" }, ...(unit ? [{ path: blend, unit, up: "+Z", role: "source" }] : [])] };
        },
      },
      stats: { input: "required", flags: INPUT_FLAGS, call: async (ctx) => start(ctx, "stats").ret },
      export: {
        input: "required", formats: Object.keys(FORMATS), flags: INPUT_FLAGS,
        call: async (ctx) => {
          const form = FORMATS[ctx.format];
          let model;
          const { ret, result } = start(ctx, "export", () => ({ format: ctx.format, model: (model = target(ctx, `${ctx.name}.${ctx.format}`)) }));
          return settle(ret, model, form, result?.written, [model]) ? { ...ret, files: [{ path: model, ...form, role: "model" }] } : ret;
        },
      },
      capture: {
        input: "required",
        flags: { ...INPUT_FLAGS, ...CAPTURE_FLAGS },
        call: async (ctx) => {
          const { style } = ctx.flags, cut = ctx.flags.cut === undefined ? null : cutOf(ctx.flags.cut), explode = ctx.flags.explode === undefined ? null : explodeOf(ctx.flags.explode);
          const [whole, only] = [ctx.flags.whole, ctx.flags.only].map((names) => [...new Set((names ?? "").split(",").map((s) => s.trim()).filter(Boolean))]);
          if (!STYLES.includes(style)) throw new MdlError(`--style is '${style}'; use one of ${STYLES.join(", ")}`);
          if (ctx.flags.whole !== undefined && !cut) throw new MdlError("--whole says what --cut leaves, and there is no --cut");
          if (ctx.flags.whole !== undefined && !whole.length) throw new MdlError("--whole names no part");
          if (ctx.flags.only !== undefined && !only.length) throw new MdlError("--only names no part");
          // The plain name is clay's, so that the four styles, cut and exploded or not, can share one folder.
          const kind = `${style === "clay" ? "" : `.${style}`}${cut ? ".cut" : ""}${explode ? ".exploded" : ""}`;
          let views;
          const { ret, result } = start(ctx, "capture", () => ({
            views: (views = ctx.views.map((name) => ({ name, ...VIEWS[name], path: target(ctx, `${name}${kind}.png`) }))), size: ctx.size, style,
            ...(cut ? { cut, whole, angles: VIEWS } : {}), ...(explode ? { explode } : {}), ...(only.length ? { only } : {}),
          }));
          if (!ret.ran) { for (const v of views) fs.rmSync(v.path, { force: true }); return ret; }
          const { facts, warnings } = pictureFacts(result, ctx);
          return { ...ret, facts, warnings: [...ret.warnings, ...warnings], files: result.pictures.map((p) => ({ path: p.path, unit: null, up: null, role: "picture", view: p.view })) };
        },
      },
    },
  };
}

export const adapter = makeAdapter();
