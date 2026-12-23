// UVs and vertex splits: what a renderer pays for and what a texture needs.
import { middle } from "../mesh.mjs";
import { at } from "../units.mjs";

/** Every triangle with UVs: visit(triangle, area, uv of its six numbers, signed UV area as the format counts it). */
function eachUv(ctx, visit) {
  const { mesh, model } = ctx;
  mesh.parts.forEach((p, i) => {
    if (!p.uv) return;
    for (let k = 0; k < mesh.ranges[i].triangles; k++) {
      const u = p.uv.subarray(6 * k, 6 * k + 6), signed = (u[2] - u[0]) * (u[5] - u[1]) - (u[4] - u[0]) * (u[3] - u[1]);
      // glTF counts V down from the top, so a picture that reads the right way round has a negative area there.
      visit(mesh.ranges[i].triangle + k, mesh.area2[mesh.ranges[i].triangle + k], u, model.uvTop ? -signed : signed, i);
    }
  });
}

function shareOf(ctx, id, spec, picked, extra) {
  let bad = 0, all = 0, worst = -1;
  eachUv(ctx, (t, area, u, signed) => {
    if (id === "uv.flipped" && !signed) return;
    all += area;
    if (!picked(u, signed)) return;
    bad += area;
    if (worst < 0 || area > ctx.mesh.area2[worst]) worst = t;
  });
  if (!all) return [ctx.unmeasured(id, "there are no usable UVs")];
  return [ctx.row(id, 100 * bad / all, spec, { where: worst < 0 ? null : `${ctx.mesh.partName(worst)}, ${at(middle(ctx.mesh.P, ctx.mesh.T, worst))}`, ...extra })];
}

export const detail = {
  "uv.present": (ctx, spec) => {
    if (ctx.model.format === "stl") return [ctx.unmeasured("uv.present", "STL cannot hold UVs")];
    const used = new Array(ctx.mesh.parts.length).fill(false);
    eachUv(ctx, (t, area, u, signed, part) => { if (signed) used[part] = true; });
    const without = ctx.mesh.parts.filter((_, i) => !used[i]).map((p) => p.name);
    return [ctx.row("uv.present", without.length, spec, { where: without.slice(0, 5).join(", ") || null, method: "parts whose first UV set covers some area", why: without.length ? "fine when nothing on it is textured" : null })];
  },
  "uv.range": (ctx, spec) => shareOf(ctx, "uv.range", spec, (u) => u.some((v) => v < -1e-6 || v > 1 + 1e-6), { method: "area of triangles with a corner outside 0 to 1", why: "a tiling texture is meant to pass 1; a baked or atlas one is not" }),
  "uv.flipped": (ctx, spec) => shareOf(ctx, "uv.flipped", spec, (u, signed) => signed < 0, { method: "winding in the texture against winding in space", why: "mirrored halves are often meant; writing on them reads backwards" }),
  "vertices.split": (ctx, spec) => {
    const { model, mesh } = ctx;
    if (!model.sharesVertices) return [ctx.unmeasured("vertices.split", "STL stores three points for every triangle, whatever the model")];
    if (mesh.count < spec.with.fewest) return [ctx.unmeasured("vertices.split", `${mesh.count} triangles are too few for the ratio to mean anything; it is judged from ${spec.with.fewest}`)];
    const stored = model.parts.reduce((n, p) => n + p.vertices, 0);
    return [ctx.row("vertices.split", stored / mesh.count, spec, { method: `${stored} stored vertices, ${mesh.V} distinct points, ${mesh.count} triangles`, why: "3 is fully faceted; hard edges and UV seams that are meant cost some" })];
  },
};
