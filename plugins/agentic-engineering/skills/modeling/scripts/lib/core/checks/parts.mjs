// The parts of a model against each other: names, contacts, clearances, and
// anything left hanging.
import { between, Bvh } from "../bvh.mjs";
import { middle } from "../mesh.mjs";
import { clusters, inside, overlapDepth, SHELL_CAP } from "../solid.mjs";
import { at, round } from "../units.mjs";
import { notSolid } from "./surface.mjs";

/** The triangles a name stands for: the part of that name, or every part under a node of it. { triangles } or { why }. */
export function select(ctx, name) {
  const { mesh } = ctx;
  let hits = mesh.parts.flatMap((p, i) => (p.name === name ? [i] : []));
  if (hits.length > 1) return { why: `${hits.length} parts are named '${name}'` };
  if (!hits.length) hits = mesh.parts.flatMap((p, i) => (p.path.includes(name) ? [i] : []));
  return hits.length ? gather(ctx, hits, name) : { why: `there is no part '${name}'` };
}

/** The same for a list of part indices. */
export function gather(ctx, hits, name) {
  const { mesh } = ctx;
  const wanted = new Set(hits), triangles = mesh.live.filter((t) => wanted.has(mesh.partOf[t]));
  if (!triangles.length) return { why: `'${name}' holds no triangle with an area` };
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const t of triangles) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) {
    const v = mesh.P[3 * mesh.T[3 * t + j] + k];
    lo[k] = Math.min(lo[k], v);
    hi[k] = Math.max(hi[k], v);
  }
  return { triangles, lo, hi, tree: new Bvh(mesh.P, mesh.T, triangles), open: notSolid(mesh, triangles) };
}

/** The distance between two named parts, above 0 a gap and below 0 an overlap, held to a range. */
function meet(ctx, id, pair, spec) {
  const { mesh } = ctx, cache = (ctx.selected ??= new Map()), get = (n) => { if (!cache.has(n)) cache.set(n, select(ctx, n)); return cache.get(n); };
  const a = get(pair.a), b = get(pair.b), full = `${id}.${pair.id}`;
  if (a.why || b.why) return ctx.unmeasured(full, [a.why, b.why].filter(Boolean).join("; "));
  const held = { ...spec, limit: pair.range }, near = between(a.tree, b.tree), [low, high] = pair.range;
  const where = near.triangle < 0 ? null : `${mesh.partName(near.triangle)}, ${at(middle(mesh.P, mesh.T, near.triangle))}`;
  const open = [a.open && `${pair.a}: ${a.open}`, b.open && `${pair.b}: ${b.open}`].filter(Boolean).join("; ");
  if (open) {
    // The gap is known and wrong either way; an overlap would need an inside to be seen.
    if (near.distance < low || (high !== null && near.distance > high)) return ctx.row(full, near.distance, held, { where, method: "least distance between the two surfaces" });
    return ctx.unmeasured(full, `the surfaces are ${round(near.distance)} mm apart, but an overlap cannot be ruled out (${open})`);
  }
  const vertex = (s) => { const v = 3 * mesh.T[3 * s.triangles[0]]; return [mesh.P[v], mesh.P[v + 1], mesh.P[v + 2]]; };
  const meets = near.distance <= mesh.weld || inside(b.tree, vertex(a)) || inside(a.tree, vertex(b));
  if (!meets) return ctx.row(full, near.distance, held, { where, method: "least distance between the two surfaces" });
  const { depth, at: deepest, sampled } = overlapDepth(mesh, a, b);
  return ctx.row(full, depth > mesh.weld ? -depth : near.distance, held, { where: depth > mesh.weld ? at(deepest) : where, method: `deepest point of one inside the other${sampled ? ", edges sampled" : ""}`, why: depth > mesh.weld ? `they overlap by ${round(depth)} mm` : null });
}

export const parts = {
  "parts.names": (ctx, spec) => {
    const { model } = ctx;
    if (!model.named) return [ctx.unmeasured("parts.names", model.format === "stl" ? "this STL holds no part names; a GLB, an OBJ or an ASCII STL with named solids does" : "the file holds no part names")];
    const has = new Set([...model.parts.flatMap((p) => p.path), ...model.unreadable.map((u) => u.part)]), missing = spec.brief.filter((n) => !has.has(n));
    // A node of the right name with nothing in it is not the part.
    const empty = missing.filter((n) => model.groups.includes(n));
    return [ctx.row("parts.names", missing.length, spec, {
      where: missing.join(", ") || null, method: "names of nodes, objects or solids, matched exactly",
      why: missing.length ? `${empty.length ? `${empty.join(", ")} is there and holds no mesh; ` : ""}the file has ${[...has].slice(0, 12).join(", ")}${has.size > 12 ? ` and ${has.size - 12} more` : ""}` : null,
    })];
  },
  "parts.floating": (ctx, spec) => {
    const { mesh, frame } = ctx, { touch, against } = spec.with, groups = clusters(mesh, touch);
    if (!groups) return [ctx.unmeasured("parts.floating", `${mesh.shells.length} shells are too many to compare in pairs (past ${SHELL_CAP}); the surface may be in loose triangles`)];
    const bottom = (g) => Math.min(...g.map((s) => (frame.sign > 0 ? s.lo[frame.h] : -s.hi[frame.h]))), low = ctx.low()[2], area = (g) => g.reduce((x, s) => x + s.area, 0);
    const main = groups.reduce((a, b) => (area(b) > area(a) ? b : a));
    const loose = groups.filter((g) => (against === "bed" ? bottom(g) > low + touch : g !== main));
    const names = loose.map((g) => { const s = g[0].triangles[0]; return `${mesh.partName(s)} (${at(middle(mesh.P, mesh.T, s))})`; });
    return [ctx.row("parts.floating", loose.length, spec, {
      where: names.slice(0, 5).join("; ") || null, method: `shells within ${touch} mm of each other are one group; ${against === "bed" ? "a group must reach the bed" : "all should be one with the largest"}`,
    })];
  },
  contact: (ctx, spec) => spec.brief.map((pair) => meet(ctx, "contact", pair, spec)),
  clearance: (ctx, spec) => spec.brief.map((pair) => meet(ctx, "clearance", pair, spec)),
};
