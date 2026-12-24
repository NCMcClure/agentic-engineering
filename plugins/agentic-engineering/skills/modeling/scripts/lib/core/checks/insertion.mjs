// Can a part be put where the model has it: straight in, along one direction,
// past the parts it has to pass. The other checks look at the end position only.
import { between } from "../bvh.mjs";
import { inside, overlapDepth } from "../solid.mjs";
import { at, round } from "../units.mjs";
import { gather, select } from "./parts.mjs";
import { alongPath, blocked, sides, WITHIN } from "./sweep.mjs";

/** A direction in the tool's axes (X width, Y depth, front -Y, Z up) as the file has it. */
export function inFile({ w, d, h, sign }, [x, y, z]) {
  const v = [0, 0, 0];
  v[w] = x;
  v[h] = sign * z;
  // Depth is the axis left over, and runs whichever way keeps the three right-handed: against Z in a +Y-up file.
  v[d] = (h === 1 ? -sign : sign) * y;
  return v;
}

/** How deep two closed solids overlap where they stand. */
function overlapAt(mesh, a, b) {
  const vertex = (s) => { const v = 3 * mesh.T[3 * s.triangles[0]]; return [mesh.P[v], mesh.P[v + 1], mesh.P[v + 2]]; };
  const meets = between(a.tree, b.tree, { enough: mesh.weld, limit: mesh.weld * 1.000001 }).distance <= mesh.weld || inside(b.tree, vertex(a)) || inside(a.tree, vertex(b));
  return meets ? overlapDepth(mesh, a, b).depth : 0;
}

/** What the part has to pass: [{ name, triangles, tree, open } or { name, why }]. Parts that are one surface go together. */
function obstacles(ctx, own, past) {
  const { mesh } = ctx, mine = new Set(own.triangles.map((t) => mesh.partOf[t]));
  if (past) return past.map((name) => {
    const found = select(ctx, name);
    return found.why || !found.triangles.some((t) => mine.has(mesh.partOf[t])) ? { ...found, name } : { name, why: "the part to insert is in it" };
  });
  const bodies = new Map();
  mesh.parts.forEach((p, i) => { if (!mine.has(i)) bodies.set(p.body, [...(bodies.get(p.body) ?? []), i]); });
  return [...bodies.values()].map((list) => { const name = [...new Set(list.map((i) => mesh.parts[i].name))].join(" + "); return { ...gather(ctx, list, name), name }; });
}

function insert(ctx, spec, want) {
  const { mesh } = ctx, id = `insertion.${want.id}`, own = select(ctx, want.part);
  if (own.why) return ctx.unmeasured(id, own.why);
  if (own.open) return ctx.unmeasured(id, `${want.part}: ${own.open}, so it has no inside to run into`);
  const others = obstacles(ctx, own, want.past);
  if (!others.length) return ctx.unmeasured(id, "there is no other part to pass");
  // A position is only as good as the weld, so nothing finer than two of them is called a hit.
  const slack = Math.max(want.tolerance, 2 * mesh.weld), path = alongPath(mesh, inFile(ctx.frame, want.along)), thin = slack * 1e-6;
  const mover = sides(path, own.triangles, thin), hits = [], unknown = [];
  for (const o of others) {
    if (o.why) { unknown.push(`${o.name}: ${o.why}`); continue; }
    if (o.open) { unknown.push(`${o.name}: ${o.open}, so it has no inside to run into`); continue; }
    const other = sides(path, o.triangles, thin);
    let hit = blocked(mover, other, slack);
    if (hit && !hit.unsure) {
      const part = want.from === null ? hit : blocked(mover, other, slack, want.from), depth = overlapAt(mesh, own, o);
      if (depth > (part ? slack : mesh.weld)) { unknown.push(`${want.part} and ${o.name} run ${round(depth)} mm into each other in the end position already; that is for a contact or a clearance to judge, and a path to there means nothing until it is put right`); continue; }
      hit = part;
    }
    if (hit?.unsure) unknown.push(`${o.name}: it grazes the path by so near ${round(slack)} mm, or in so many pieces, that it could not be settled; set a tolerance further from the fit`);
    else if (hit) hits.push({ ...hit, name: o.name });
  }
  const held = { ...spec, limit: want.tolerance }, back = want.from === null ? "" : `, from ${round(want.from)} mm back`;
  const method = `straight path along ${want.said}${back}, no turning or tilting: every face of one against every face of the other, none sampled; what blocks it, seen along the path, must be wider than ${round(slack)} mm, its width good to ${100 * WITHIN}%`;
  if (!hits.length) return unknown.length ? ctx.unmeasured(id, unknown.join("; ")) : ctx.row(id, 0, held, { method });
  hits.sort((a, b) => b.width - a.width);
  const [worst, ...rest] = hits;
  return ctx.row(id, worst.width, held, {
    method, where: `${worst.name}, ${at(path.back(worst.obstacle))}`,
    why: `${worst.name} stands in the path over a patch ${worst.least ? "at least " : ""}${round(worst.width)} mm wide, met ${round(worst.before)} mm before the end position by ${want.part}'s own surface at ${at(path.back(worst.part))} (where it is at the end); there ${worst.name} is behind ${want.part} once it is in: an opening too small for it, an overhang, or a hook or undercut that catches`
      + `${rest.length ? `; also in the way: ${rest.map((r) => r.name).join(", ")}` : ""}${unknown.length ? `; not judged: ${unknown.join("; ")}` : ""}`,
  });
}

export const insertion = { insertion: (ctx, spec) => spec.brief.map((want) => insert(ctx, spec, want)) };
