// Is the surface sound: edges, winding, shells, bad triangles. Each check is
// (ctx, spec) => rows; ctx is what check.mjs builds.
import { cross, middle } from "../mesh.mjs";
import { deepestOverlap, solidsOf } from "../solid.mjs";
import { at } from "../units.mjs";

const edgeWhere = ({ mesh }, edges) => (edges.length ? `${mesh.partName(mesh.edges.tri[edges[0]])}, ${at(mesh.edgePoint(edges[0]))}${edges.length > 1 ? ` and ${edges.length - 1} more` : ""}` : null);
const faceWhere = ({ mesh }, faces) => (faces.length ? `${mesh.partName(faces[0])}, ${at(middle(mesh.P, mesh.T, faces[0]))}${faces.length > 1 ? ` and ${faces.length - 1} more` : ""}` : null);
const welded = (mesh) => `edges counted after welding points within ${mesh.weld.toPrecision(3)} mm`;
const NOT_CROSSINGS = "edges only: it does not show that no surface passes through another";

export const surface = {
  "mesh.closed": (ctx, spec) => [ctx.row("mesh.closed", ctx.mesh.open.length, spec, { where: edgeWhere(ctx, ctx.mesh.open), method: welded(ctx.mesh) })],
  "mesh.manifold": (ctx, spec) => [ctx.row("mesh.manifold", ctx.mesh.crowded.length, spec, { where: edgeWhere(ctx, ctx.mesh.crowded), method: `${welded(ctx.mesh)}; ${NOT_CROSSINGS}` })],
  "mesh.winding": (ctx, spec) => [ctx.row("mesh.winding", ctx.mesh.clashing.length, spec, { where: edgeWhere(ctx, ctx.mesh.clashing), method: "direction of each edge in its two triangles" })],
  "mesh.outward": (ctx, spec) => {
    const { solids, inverted, open, cavities } = solidsOf(ctx.mesh), method = "signed volume of each closed shell; one inside another shell is a cavity";
    if (!inverted.length && open.length) return [ctx.unmeasured("mesh.outward", `${open.length} of ${ctx.mesh.shells.length} shells are open or wound both ways, so they have no outside`)];
    return [ctx.row("mesh.outward", inverted.length, spec, { where: faceWhere(ctx, inverted.map((s) => s.triangles[0])), method, why: cavities.size ? `${solids.length} solid(s) with ${cavities.size} closed cavity(ies)` : null })];
  },
  "mesh.shells": (ctx, spec) => [ctx.row("mesh.shells", ctx.mesh.shells.length, spec, { method: "triangles joined by shared edges; a closed cavity is a shell too" })],
  "mesh.shell-overlap": (ctx, spec) => {
    const { mesh } = ctx, { solids, open, inverted } = solidsOf(mesh), found = deepestOverlap(mesh), left = open.length + inverted.length;
    if (found.depth === null) return [ctx.unmeasured("mesh.shell-overlap", `${solids.length} closed shells are too many to compare in pairs`)];
    if (found.depth <= spec.limit && left && mesh.shells.length > 1) return [ctx.unmeasured("mesh.shell-overlap", `${left} of ${mesh.shells.length} shells are open or inside out, and only closed ones can be compared`)];
    return [ctx.row("mesh.shell-overlap", found.depth, spec, {
      where: found.pair ? `${mesh.partName(found.pair[0].triangles[0])} and ${mesh.partName(found.pair[1].triangles[0])}, ${at(found.at)}` : null,
      method: `deepest point of one shell inside another, over ${found.pairs} pair(s) whose boxes meet${found.sampled ? ", edges sampled" : ""}; a shell that crosses itself is not found`,
      why: found.depth > spec.limit ? "each shell can be closed and manifold and the whole still not be one sound solid: join them in the tool" : null,
    })];
  },
  "mesh.self-intersection": (ctx) => [ctx.unmeasured("mesh.self-intersection", "this checker does not test triangles against each other; a tool's adapter can, on the document it came from (mdl.mjs run, export or stats)")],
  "faces.count": (ctx, spec) => [ctx.row("faces.count", ctx.mesh.count, spec, { method: "triangles as drawn, each instance counted" })],
  "faces.degenerate": (ctx, spec) => [ctx.row("faces.degenerate", ctx.mesh.degenerate.length, spec, { where: faceWhere(ctx, ctx.mesh.degenerate), method: `triangles no higher than the weld, ${ctx.mesh.weld.toPrecision(3)} mm` })],
  "faces.duplicate": (ctx, spec) => {
    const { T, live } = ctx.mesh, seen = new Set(), twice = [];
    for (const t of live) {
      const key = [T[3 * t], T[3 * t + 1], T[3 * t + 2]].sort((a, b) => a - b).join();
      if (seen.has(key)) twice.push(t); else seen.add(key);
    }
    return [ctx.row("faces.duplicate", twice.length, spec, { where: faceWhere(ctx, twice), method: "triangles on the same three welded points, either way round" })];
  },
  "normals.agree": (ctx, spec) => {
    const { mesh } = ctx;
    let against = 0, known = 0, first = [];
    mesh.parts.forEach((p, i) => {
      if (!p.normals) return;
      for (let k = 0; k < mesh.ranges[i].triangles; k++) {
        const t = mesh.ranges[i].triangle + k, n = p.normals.subarray(9 * k, 9 * k + 9), f = cross(mesh.P, mesh.T, t);
        const sum = [0, 1, 2].map((j) => n[j] + n[3 + j] + n[6 + j]);
        if (!mesh.area2[t] || !Math.hypot(...sum)) continue;
        known += mesh.area2[t];
        if (sum[0] * f[0] + sum[1] * f[1] + sum[2] * f[2] < 0) { against += mesh.area2[t]; if (first.length < 2) first.push(t); }
      }
    });
    if (!known) return [ctx.unmeasured("normals.agree", "the file stores no normals")];
    return [ctx.row("normals.agree", 100 * against / known, spec, { where: first.length ? faceWhere(ctx, first.slice(0, 1)) : null, method: "stored corner normals against the triangle's own, by area" })];
  },
};

/** Quads and valence, which only a format that keeps polygons can answer. */
function polygons(ctx, id) {
  if (ctx.model.parts.every((p) => p.polygons)) return null;
  return [ctx.unmeasured(id, `${ctx.model.format.toUpperCase()} keeps triangles only; export an OBJ beside it, or read the tool's own mesh (mdl.mjs stats)`)];
}

export const faces = {
  "quads.share": (ctx, spec) => {
    const none = polygons(ctx, "quads.share");
    if (none) return none;
    const { tri, quad, ngon } = ctx.facts.polygons;
    return [ctx.row("quads.share", 100 * quad / (tri + quad + ngon), spec, { method: `${quad} quads, ${tri} triangles, ${ngon} larger` })];
  },
  "quads.valence": (ctx, spec) => {
    const none = polygons(ctx, "quads.valence");
    if (none) return none;
    const valence = ctx.facts.valence, inner = Object.values(valence).reduce((a, b) => a + b, 0);
    if (!inner) return [ctx.unmeasured("quads.valence", "no vertex is inside the surface; all are on an open edge")];
    return [ctx.row("quads.valence", 100 * (valence[4] ?? 0) / inner, spec, { method: `${inner} vertices off any open edge; valence ${Object.entries(valence).map(([k, n]) => `${k}: ${n}`).join(", ")}` })];
  },
};

/** Counts of polygons by size, and of inner vertices by how many edges meet there: { polygons, valence }. */
export function polygonFacts(mesh) {
  const polygons = { tri: 0, quad: 0, ngon: 0 }, uses = new Map(), degree = new Map(), rim = new Set();
  mesh.parts.forEach((p, i) => {
    const { starts, corners } = p.polygons;
    for (let f = 0; f + 1 < starts.length; f++) {
      const n = starts[f + 1] - starts[f];
      polygons[n === 3 ? "tri" : n === 4 ? "quad" : "ngon"]++;
      for (let k = 0; k < n; k++) {
        const a = mesh.map[corners[starts[f] + k] + mesh.ranges[i].vertex], b = mesh.map[corners[starts[f] + (k + 1) % n] + mesh.ranges[i].vertex];
        if (a !== b) uses.set(Math.min(a, b) * mesh.V + Math.max(a, b), (uses.get(Math.min(a, b) * mesh.V + Math.max(a, b)) ?? 0) + 1);
      }
    }
  });
  for (const [key, n] of uses) for (const v of [Math.floor(key / mesh.V), key % mesh.V]) { degree.set(v, (degree.get(v) ?? 0) + 1); if (n === 1) rim.add(v); }
  const valence = {};
  for (const [v, n] of degree) if (!rim.has(v)) valence[n] = (valence[n] ?? 0) + 1;
  return { polygons, valence };
}

/** Why a list of triangles is not a solid the overlap test can use, or null when it is one. */
export function notSolid(mesh, triangles) {
  const { inverted } = solidsOf(mesh), shells = new Set([...triangles].map((t) => mesh.shellOf[t])), own = new Set(triangles);
  for (const id of shells) {
    const s = mesh.shells[id];
    if (!s.balanced || !s.triangles.every((t) => own.has(t))) return "its surface is not closed";
    if (inverted.includes(s)) return "its surface is inside out";
  }
  return null;
}
