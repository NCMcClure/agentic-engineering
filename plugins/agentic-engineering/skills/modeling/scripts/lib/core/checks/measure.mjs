// Size, volume, area, unit, axis, pivot and grid: numbers against numbers.
import { deepestOverlap, solidsOf } from "../solid.mjs";
import { at, round } from "../units.mjs";

const SIDES = ["width", "depth", "height"];
const within = (v, [lo, hi]) => v >= lo - 1e-9 * Math.abs(lo) && v <= hi + 1e-9 * Math.abs(hi);
/** What a unit mix-up multiplies a model by. */
const FACTORS = [1000, 304.8, 100, 39.3701, 25.4, 12, 10, 3.28084, 2.54].flatMap((f) => [f, 1 / f]);
const NAMES = { 1000: "metres and millimetres", 304.8: "feet and millimetres", 100: "metres and centimetres", 39.3701: "metres and inches", 25.4: "inches and millimetres", 12: "feet and inches", 10: "centimetres and millimetres", 3.28084: "metres and feet", 2.54: "inches and centimetres" };

/** The one factor every given side is off by, when it is a unit mix-up. */
export function unitFactor(size, brief) {
  const ratios = Object.entries(brief).map(([side, b]) => size[side] / b.value);
  return FACTORS.find((f) => ratios.every((r) => Math.abs(r / f - 1) < 0.02)) ?? null;
}

export const measure = {
  size: (ctx, spec) => Object.entries(spec.brief).map(([side, b]) => ctx.row(`size.${side}`, ctx.size[side], { ...spec, limit: b.range }, { method: `box of every part, up ${ctx.model.up}` })),
  volume: (ctx, spec) => {
    const why = ctx.unsound();
    if (why) return [ctx.unmeasured("volume", `${why}, so it holds no volume`)];
    const overlap = deepestOverlap(ctx.mesh);
    if (overlap.depth === null || overlap.depth > ctx.mesh.weld) return [ctx.unmeasured("volume", overlap.depth === null ? "too many shells to tell whether any overlap" : `shells overlap by ${round(overlap.depth)} mm, and adding them up would count the shared part twice`)];
    return [ctx.row("volume", ctx.facts.volume, spec, { method: "signed tetrahedra, cavities taken off" })];
  },
  area: (ctx, spec) => [ctx.row("area", ctx.mesh.area, spec, { method: "sum of triangles, cavities and touching faces included" })],
  unit: (ctx, spec) => {
    const longest = Math.max(...SIDES.map((s) => ctx.size[s])), size = ctx.brief?.size;
    if (size) {
      const factor = unitFactor(ctx.size, size), off = factor ?? 1;
      const f = factor && (factor > 1 ? factor : Number((1 / factor).toPrecision(6)));
      return [ctx.row("unit", off, { ...spec, limit: [0.98, 1.02], source: "brief", firm: true, unit: "" }, {
        method: "every side against the brief's",
        why: factor ? `every side is ${factor > 1 ? "" : "1/"}${f} of the brief's size${factor > 1 ? " times over" : ""}: ${NAMES[f]} were mixed up` : null,
      })];
    }
    return [ctx.row("unit", longest, spec, { method: `longest side, the file taken as ${ctx.model.unit}${ctx.model.unitDeclared ? "" : ", which nothing in it says"}` })];
  },
  up: (ctx, spec) => {
    const { model, size, brief } = ctx, given = brief?.size;
    // A format that fixes its up axis is not wrong for having one: whoever reads the file turns it.
    const expected = model.upDeclared || model.up === spec.limit;
    const said = model.upDeclared ? `the ${model.format.toUpperCase()} format says ${model.up}` : `the file does not say; ${model.up} was assumed`;
    if (given?.height) {
      const fits = (order) => Object.keys(given).every((side) => within(size[order[SIDES.indexOf(side)]], given[side].range));
      const orders = [["width", "depth", "height"], ["depth", "width", "height"], ["width", "height", "depth"], ["height", "depth", "width"], ["depth", "height", "width"], ["height", "width", "depth"]].filter(fits);
      const upright = orders.some((o) => o[2] === "height"), lying = orders.find((o) => o[2] !== "height");
      const brought = { ...spec, limit: model.up, source: "brief", firm: true };
      if (!upright && lying) {
        const axis = "XYZ"[ctx.frame[{ width: "w", depth: "d" }[lying[2]]]];
        return [ctx.row("up", axis, brought, { method: "the brief's height looked for on each axis", why: `the model matches the brief lying down: its height runs along ${axis}` })];
      }
      if (upright && !lying && expected) return [ctx.row("up", model.up, brought, { method: `the brief's height is on this axis and fits no other; ${said}`, why: "an upside-down model measures the same" })];
      if (upright && lying) return [ctx.unmeasured("up", `the sides are too alike to tell which is the height; ${said}`)];
    }
    if (!expected) return [ctx.row("up", model.up, spec, { method: said, why: `the ${ctx.profile.name} profile expects ${spec.limit}: turn it, or look at how the next program takes it in` })];
    return [ctx.unmeasured("up", `${said}, and nothing shows the model was built that way; a brief with a height settles it`)];
  },
  pivot: (ctx, spec) => {
    const { frame, mesh } = ctx, low = ctx.low(), sides = [ctx.size.width, ctx.size.depth, ctx.size.height];
    const want = spec.brief.at === "center" ? sides.map((v) => v / 2) : spec.brief.at === "base-center" ? [sides[0] / 2, sides[1] / 2, 0] : spec.brief.at;
    const off = want.map((v, k) => low[k] + v), p = [0, 0, 0];
    [frame.w, frame.d, frame.h].forEach((axis, k) => { p[axis] = off[k] * (k === 2 ? frame.sign : 1); });
    return [ctx.row("pivot", Math.hypot(...off), spec, { where: `the pivot should be at ${at(p)}`, method: `the file's origin against the box of ${mesh.parts.length} part(s)` })];
  },
  grid: (ctx, spec) => {
    const low = ctx.low(), { step, axes } = spec.brief;
    let worst = 0, where = null;
    for (const side of axes) for (const [end, v] of [["low", low[SIDES.indexOf(side)]], ["high", low[SIDES.indexOf(side)] + ctx.size[side]]]) {
      const off = Math.abs(v - Math.round(v / step) * step);
      if (off > worst) { worst = off; where = `the ${end} face across ${side}, at ${round(v)} mm`; }
    }
    return [ctx.row("grid", worst, spec, { where, method: `faces of the box against steps of ${round(step)} mm from the origin` })];
  },
};

/** The volume the closed shells hold, null when any of them holds none. */
export const volumeOf = (mesh) => { const { open, inverted } = solidsOf(mesh); return open.length || inverted.length ? null : mesh.shells.reduce((v, s) => v + s.volume, 0); };
