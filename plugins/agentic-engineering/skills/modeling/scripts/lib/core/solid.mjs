// Questions about the inside of a mesh: is a point in it, how thick is the
// wall, how deep do two solids run into each other, and which shells touch.
// All of them count crossings along a line with a sign, +1 going in and -1
// coming out, so a cavity and two overlapping shells are both read right,
// where counting odd and even is not.
import { Bvh, between } from "./bvh.mjs";
import { cross, edgesOf, middle, UnionFind } from "./mesh.mjs";

/** More shells than this and the pair checks say so rather than run for minutes. */
export const SHELL_CAP = 2000;
/** At most this many edges of a solid are followed through another when their overlap is measured. */
export const EDGE_CAP = 20000;

/** A small seeded generator (mulberry32): the same file gives the same samples. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Three directions along no axis and no common diagonal, so a line through a
// shared edge, which counts twice, is outvoted by the other two.
const LINES = [[0.5377, 0.2113, 0.8162], [-0.3319, 0.8941, 0.3006], [0.7219, -0.6131, -0.3208]];

/** Is the point inside the solid the tree's triangles bound? They must be closed, with outward winding. */
export function inside(tree, p) {
  let votes = 0;
  for (const d of LINES) {
    let depth = 0;
    tree.ray(p[0], p[1], p[2], d[0], d[1], d[2], 0, Infinity, (t, tri, exits) => { depth += exits ? 1 : -1; });
    if (depth > 0) votes++;
  }
  return votes >= 2;
}

/**
 * The closed shells sorted into solids: each outward shell with the cavities in it. A closed shell that is inside out
 * and lies in no other is `inverted`, and an open one bounds nothing.
 */
export function solidsOf(mesh) {
  if (mesh.solids) return mesh.solids;
  const out = { solids: [], inverted: [], open: [], cavities: new Set() };
  const closed = [];
  for (const s of mesh.shells) if (s.balanced) closed.push(s); else out.open.push(s);
  const outward = closed.filter((s) => s.volume > 0).sort((a, b) => a.volume - b.volume);
  const holes = new Map();
  for (const s of closed.filter((c) => c.volume <= 0)) {
    const v = 3 * mesh.T[3 * s.triangles[0]], p = [mesh.P[v], mesh.P[v + 1], mesh.P[v + 2]];
    const host = outward.find((h) => p.every((x, k) => x > h.lo[k] && x < h.hi[k]) && inside(mesh.treeOf(h), p));
    if (!host) { out.inverted.push(s); continue; }
    out.cavities.add(s.id);
    holes.set(host, [...(holes.get(host) ?? []), s]);
  }
  out.solids = outward.map((s) => {
    const cavities = holes.get(s) ?? [];
    const triangles = cavities.length ? Uint32Array.from([s, ...cavities].flatMap((c) => [...c.triangles])) : s.triangles;
    const tree = cavities.length ? new Bvh(mesh.P, mesh.T, triangles) : null;
    return { shell: s, cavities, triangles, lo: s.lo, hi: s.hi, get tree() { return tree ?? mesh.treeOf(s); } };
  });
  return (mesh.solids = out);
}

/** How deep the edges of A, and points in the middle of A's walls, lie inside B: { depth, at }. */
function depthInto(mesh, a, b) {
  const { P, T } = mesh, tree = b.tree, tol = mesh.weld;
  let depth = 0, where = null;
  const lo = b.lo.map((v) => v - tol), hi = b.hi.map((v) => v + tol);
  const probe = (p) => {
    if (p.some((v, k) => v < lo[k] || v > hi[k])) return;
    const d = tree.nearest(p[0], p[1], p[2]);
    if (d > depth && d > tol && inside(tree, p)) { depth = d; where = p; }
  };
  const list = a.triangles.filter((t) => [0, 1, 2].every((k) => {
    const v = [P[3 * T[3 * t] + k], P[3 * T[3 * t + 1] + k], P[3 * T[3 * t + 2] + k]];
    return Math.max(...v) >= lo[k] && Math.min(...v) <= hi[k];
  }));
  const edges = edgesOf(T, list, mesh.V), step = Math.max(1, edges.count / EDGE_CAP);
  for (let i = 0; i < edges.count; i += step) {
    const e = Math.floor(i), p = 3 * edges.a[e], q = 3 * edges.b[e], d = [P[q] - P[p], P[q + 1] - P[p + 1], P[q + 2] - P[p + 2]];
    const cuts = [0, 1];
    tree.ray(P[p], P[p + 1], P[p + 2], d[0], d[1], d[2], 0, 1, (t) => cuts.push(t));
    cuts.sort((x, y) => x - y);
    const point = (t) => [P[p] + t * d[0], P[p + 1] + t * d[1], P[p + 2] + t * d[2]];
    probe(point(0));
    probe(point(1));
    for (let k = 1; k < cuts.length; k++) probe(point((cuts[k] + cuts[k - 1]) / 2));
  }
  // Two copies of one solid have every edge on the other's surface; the middle of a wall is what is inside.
  const every = Math.max(1, Math.floor(list.length / 200));
  for (let i = 0; i < list.length; i += every) {
    const n = cross(P, T, list[i]), len = Math.hypot(...n);
    if (!len) continue;
    const c = middle(P, T, list[i]), d = n.map((v) => -v / len);
    let far = Infinity;
    a.tree.ray(...c, ...d, 4 * tol, Infinity, (t) => { if (t < far) far = t; });
    if (Number.isFinite(far)) probe(c.map((v, k) => v + d[k] * far / 2));
  }
  return { depth, at: where, sampled: step > 1 };
}

/** How deep two solids run into each other, 0 when they only touch: the deepest point found, so never more than the truth. */
export function overlapDepth(mesh, a, b) {
  const x = depthInto(mesh, a, b), y = depthInto(mesh, b, a);
  return { ...(x.depth >= y.depth ? x : y), sampled: x.sampled || y.sampled };
}

/** Pairs whose boxes come within `reach`, by a sweep along the longest axis. */
export function* nearPairs(items, reach) {
  const span = [0, 1, 2].map((k) => Math.max(...items.map((s) => s.hi[k])) - Math.min(...items.map((s) => s.lo[k])));
  const axis = span.indexOf(Math.max(...span)), sorted = [...items].sort((a, b) => a.lo[axis] - b.lo[axis]);
  for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length && sorted[j].lo[axis] <= sorted[i].hi[axis] + reach; j++) {
    if ([0, 1, 2].every((k) => sorted[i].lo[k] <= sorted[j].hi[k] + reach && sorted[j].lo[k] <= sorted[i].hi[k] + reach)) yield [sorted[i], sorted[j]];
  }
}

/** The deepest overlap of any two solids: { depth, pair, at, pairs }. depth is null when there are too many to compare. */
export function deepestOverlap(mesh) {
  if (mesh.overlap) return mesh.overlap;
  const { solids } = solidsOf(mesh);
  let worst = { depth: 0, pair: null, at: null, pairs: 0, sampled: false };
  if (solids.length > SHELL_CAP) worst.depth = null;
  else if (solids.length > 1) for (const [a, b] of nearPairs(solids, 0)) {
    const found = overlapDepth(mesh, a, b);
    worst.pairs++;
    worst.sampled ||= found.sampled;
    if (found.depth > worst.depth) worst = { ...worst, depth: found.depth, at: found.at, pair: [a, b] };
  }
  return (mesh.overlap = worst);
}

/**
 * Shells gathered into groups that touch, overlap, or come within `reach`: a list of lists of shells. Null when there
 * are too many to compare. A cavity goes with the solid it is in.
 */
export function clusters(mesh, reach) {
  if (mesh.shells.length > SHELL_CAP) return null;
  const { solids, cavities } = solidsOf(mesh), sets = new UnionFind(mesh.shells.length), solidOf = new Map(solids.map((s) => [s.shell.id, s]));
  for (const s of solids) for (const c of s.cavities) sets.join(s.shell.id, c.id);
  if (mesh.shells.length > 1) for (const [a, b] of nearPairs(mesh.shells, reach)) {
    if (cavities.has(a.id) || cavities.has(b.id) || sets.find(a.id) === sets.find(b.id)) continue;
    const buried = (x, y) => { const v = 3 * mesh.T[3 * x.triangles[0]], host = solidOf.get(y.id); return host && inside(host.tree, [mesh.P[v], mesh.P[v + 1], mesh.P[v + 2]]); };
    if (between(mesh.treeOf(a), mesh.treeOf(b), { enough: reach, limit: reach * 1.000001 }).distance <= reach * 1.000001 || buried(a, b) || buried(b, a)) sets.join(a.id, b.id);
  }
  // A solid that touches the wall of a cavity touches the part the cavity is in.
  for (const s of solids) for (const c of s.cavities) for (const other of mesh.shells) {
    if (other === c || sets.find(other.id) === sets.find(c.id) || cavities.has(other.id)) continue;
    if (between(mesh.treeOf(c), mesh.treeOf(other), { enough: reach, limit: reach * 1.000001 }).distance <= reach * 1.000001) sets.join(c.id, other.id);
  }
  const groups = new Map();
  for (const s of mesh.shells) groups.set(sets.find(s.id), [...(groups.get(sets.find(s.id)) ?? []), s]);
  return [...groups.values()];
}

/**
 * Wall thickness, sampled: points spread over the surface by area, each followed straight in until the line is out of
 * the solid. Returns { samples: [{ thickness, weight, point, triangle }], buried, unresolved }, the weights adding up
 * to 1. A point inside another shell is not on the outside of anything, so it is left out and counted.
 */
export function wallSamples(mesh, wanted) {
  const { P, T, tree, weld } = mesh, random = rng(1), samples = [];
  let buried = 0, unresolved = 0;
  for (const s of mesh.shells) {
    // Every shell gets a few, or a small part of a large plate would never be looked at.
    const n = Math.max(Math.min(16, Math.ceil(wanted / mesh.shells.length)), Math.round(wanted * s.area / mesh.area));
    const each = s.area / n;
    let at = 0, sum = mesh.area2[s.triangles[0]] / 2;
    for (let i = 0; i < n; i++) {
      const target = (i + random()) * each;
      while (sum < target && at < s.triangles.length - 1) sum += mesh.area2[s.triangles[++at]] / 2;
      const t = s.triangles[at], normal = cross(P, T, t), len = Math.hypot(...normal);
      if (!len) continue;
      const u = Math.sqrt(random()), v = random(), w = [1 - u, u * (1 - v), u * v];
      const p = [0, 1, 2].map((k) => w[0] * P[3 * T[3 * t] + k] + w[1] * P[3 * T[3 * t + 1] + k] + w[2] * P[3 * T[3 * t + 2] + k]);
      let done = false;
      for (let attempt = 0; attempt < 4 && !done; attempt++) {
        // Straight in; when the line met an edge and the count does not add up, a hair to one side.
        const d = normal.map((x) => -x / len + (attempt ? 1e-3 * (random() - 0.5) : 0)), hits = [];
        tree.ray(...p, ...d, weld, Infinity, (dist, tri, exits) => { if (tri !== t) hits.push([dist, exits ? 1 : -1]); });
        let depth = hits.reduce((x, h) => x + h[1], 0);
        if (depth > 1) { buried++; done = true; break; }
        if (depth < 1) continue;
        hits.sort((a, b) => a[0] - b[0]);
        for (const [dist, exits] of hits) if ((depth -= exits) <= 0) { samples.push({ thickness: dist, weight: each, point: p, triangle: t }); done = true; break; }
      }
      if (!done) unresolved++;
    }
  }
  const total = samples.reduce((x, s) => x + s.weight, 0);
  for (const s of samples) s.weight /= total;
  samples.sort((a, b) => a.thickness - b.thickness);
  return { samples, buried, unresolved };
}
