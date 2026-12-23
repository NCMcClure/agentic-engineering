// Close the cracks between the faces of a Plasticity mesh.
//
// The app meshes each face by itself, along one polyline per solid edge that
// both faces start from. A face that needs finer triangles then adds points on
// that polyline and its neighbour does not have them, so one long side lies
// against several short ones: a T-junction, open to anything that counts
// edges. The two sides are on the same line, so the repair is to give each the
// points the other has, by splitting the triangle that owns the side. No point
// moves, no triangle is removed, and nothing is filled.
//
// A crack is closed only where the app itself says that the two sides are one
// solid edge: a side is matched to an edge of its own face, by lying on that
// edge's polyline. So a sheet's border, a face that is missing and two edges
// that only lie close together all stay as open as they are.
import { edgesOf, weld } from "../core/mesh.mjs";

/** Two points of 32-bit numbers count as one within this many metres: a few units in the last place at the part's furthest coordinate. */
export function noiseOf(positions) {
  let far = 0;
  for (const v of positions) if (Math.abs(v) > far) far = Math.abs(v);
  return Math.max(1e-9, far * 2 ** -21);
}

/**
 * An edge's polyline, with the way along it at each point. The app gives its segments in no order and in either
 * direction, so they are walked from end to end. null when they are not one plain path: then nothing is matched to it.
 */
function lineOf(edge, noise) {
  const raw = edge.positions, count = raw.length / 6, { map, points } = weld(raw, new Uint8Array(2 * count), noise), next = Array.from({ length: points.length / 3 }, () => []);
  for (let i = 0; i < count; i++) if (map[2 * i] !== map[2 * i + 1] && !next[map[2 * i]].includes(map[2 * i + 1])) { next[map[2 * i]].push(map[2 * i + 1]); next[map[2 * i + 1]].push(map[2 * i]); }
  const ends = next.flatMap((to, i) => (to.length === 1 ? [i] : []));
  if (!count || next.some((to) => to.length === 0 || to.length > 2) || ![0, 2].includes(ends.length)) return null;
  const path = [ends[0] ?? 0];
  for (let before = -1; ;) {
    const here = path.at(-1), on = next[here].find((i) => i !== before);
    if (on === undefined) break;
    before = here;
    path.push(on);
    if (on === path[0]) break;
  }
  const n = path.length - 1;
  const s = Float64Array.from(path.flatMap((i) => [points[3 * i], points[3 * i + 1], points[3 * i + 2]])), at = new Float64Array(n + 1), box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) at[i + 1] = at[i] + Math.hypot(s[3 * i + 3] - s[3 * i], s[3 * i + 4] - s[3 * i + 1], s[3 * i + 5] - s[3 * i + 2]);
  for (let i = 0; i < s.length; i++) { const k = i % 3; box[k] = Math.min(box[k], s[i]); box[k + 3] = Math.max(box[k + 3], s[i]); }
  // Its segments by where they lie along its longest side, so that a thread's ten thousand are not all read for each point.
  const axis = [0, 1, 2].reduce((m, k) => (box[k + 3] - box[k] > box[m + 3] - box[m] ? k : m), 0), wide = (box[axis + 3] - box[axis]) / n || 1, bins = Array.from({ length: n }, () => []);
  const binOf = (v) => Math.max(0, Math.min(n - 1, Math.floor((v - box[axis]) / wide)));
  for (let i = 0; i < n; i++) { const p = s[3 * i + axis], q = s[3 * i + 3 + axis]; for (let b = binOf(Math.min(p, q) - 2 * noise); b <= binOf(Math.max(p, q) + 2 * noise); b++) bins[b].push(i); }
  return { edge, s, at, box, length: at[n], closed: !ends.length, near: (point) => bins[binOf(point[axis])] };
}

/** Where along the line a point is, every place within `reach` (at most twice the noise) of it: more than one where a line passes itself or closes. */
function placesOn(line, x, y, z, reach) {
  const { s, at, box } = line, out = [];
  if (x < box[0] - reach || y < box[1] - reach || z < box[2] - reach || x > box[3] + reach || y > box[4] + reach || z > box[5] + reach) return out;
  for (const i of line.near([x, y, z])) {
    const j = 3 * i, ax = s[j], ay = s[j + 1], az = s[j + 2], dx = s[j + 3] - ax, dy = s[j + 4] - ay, dz = s[j + 5] - az, l2 = dx * dx + dy * dy + dz * dz;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / l2)) : 0;
    const off = Math.hypot(x - ax - t * dx, y - ay - t * dy, z - az - t * dz), way = at[i] + t * (at[i + 1] - at[i]), last = out.at(-1);
    if (off > reach) continue;
    // Next to a corner both its segments are in reach; the nearer one is where the point is.
    if (!last || way - last.way > 4 * reach) out.push({ way, off });
    else if (off < last.off) out[out.length - 1] = { way, off };
  }
  return out.map((p) => p.way);
}

/**
 * The solid edge a side runs along, as { line, s, d }: where it starts and how far it goes, negative against the line.
 * null when it lies on none. A side has to lie on the line itself, so its way along it is its own length: one that cuts
 * a curve off is not the app's sampling of that edge, and is left alone.
 */
function sideOn(lines, P, a, b, noise) {
  const chord = Math.hypot(P[3 * b] - P[3 * a], P[3 * b + 1] - P[3 * a + 1], P[3 * b + 2] - P[3 * a + 2]);
  let best = null;
  for (const line of lines) {
    const from = placesOn(line, P[3 * a], P[3 * a + 1], P[3 * a + 2], 2 * noise), to = from.length ? placesOn(line, P[3 * b], P[3 * b + 1], P[3 * b + 2], 2 * noise) : [];
    for (const s of from) for (const u of to) {
      let d = u - s;
      if (line.closed && Math.abs(d) > line.length / 2) d -= Math.sign(d) * line.length;
      const extra = Math.abs(Math.abs(d) - chord);
      if (d && extra <= 4 * noise && (!best || extra < best.extra)) best = { line, s, d, extra };
    }
  }
  return best;
}

/**
 * Stitch one body. `mesh` is { positions, normals?, indices, faces: [{ id, start, count }], edges: [{ id, faces: [id], positions }] },
 * where a face is a run of indices and an edge's positions are its polyline as segments, two points each.
 * Returns { positions, normals, indices, report }. The report, in the mesh's own unit:
 *   cracked   sides with nothing against them before
 *   stitched  solid edges that were given points, added: how many points, widest: how far the furthest was from its side
 *   border    sides still open on an edge the app gives to one face only: a sheet's own rim
 *   left      [{ face, where }], the other sides still open; over: edges with more than two triangles
 */
export function stitch(mesh) {
  const { faces, edges } = mesh, P = Array.from(mesh.positions), N = mesh.normals?.length === mesh.positions.length ? Array.from(mesh.normals) : null;
  const T = mesh.indices, noise = noiseOf(P), faceOf = new Int32Array(T.length / 3).fill(-1);
  faces.forEach((f, i) => faceOf.fill(i, f.start / 3, (f.start + f.count) / 3));
  if (faceOf.includes(-1)) throw new Error("the mesh has triangles that belong to no face");
  const lines = edges.map((e) => lineOf(e, noise)).filter(Boolean), linesOf = new Map(faces.map((f) => [f.id, []]));
  for (const line of lines) for (const id of new Set(line.edge.faces)) linesOf.get(id)?.push(line);

  // Welded face by face first: a side is lone when its own face has nothing on the other side of it.
  const own = new Uint32Array(P.length / 3);
  for (let t = 0; t < faceOf.length; t++) for (let k = 0; k < 3; k++) own[T[3 * t + k]] = faceOf[t] + 1;
  const sides = new Map(lines.map((l) => [l, []]));
  for (const { t, k } of lone(P, T, own, noise).open) {
    const on = sideOn(linesOf.get(faces[faceOf[t]].id), P, T[3 * t + k], T[3 * t + (k + 1) % 3], noise);
    if (on) sides.get(on.line).push({ t, k, ...on });
  }

  // Which points are one is asked of a single weld, here and in the count at the end: two answers would leave a side half stitched.
  const nobody = new Uint32Array(P.length / 3), one = weld(P, nobody, noise).map, same = (v, w) => one[v] === one[w];
  const cracked = lone(P, T, nobody, noise).open.length, cuts = new Map(), done = new Set();
  let added = 0, widest = 0;
  for (const [line, list] of sides) {
    // Every point any side has on this edge. A side that is alone on it, a sheet's rim or one whose neighbour is missing, finds only its own.
    const points = list.flatMap((x) => [0, 1].map((end) => ({ way: x.s + (end ? x.d : 0), v: T[3 * x.t + (x.k + end) % 3] })));
    if (line.closed) for (const p of points) p.way = ((p.way % line.length) + line.length) % line.length;
    points.sort((p, q) => p.way - q.way);
    const kept = points.filter((p, i) => !i || !same(p.v, points[i - 1].v));
    // Where a ring starts, one point may stand at both ends of the count.
    if (line.closed && kept.length > 1 && same(kept[0].v, kept.at(-1).v)) kept.pop();
    const first = (way) => { let lo = 0, hi = kept.length; while (lo < hi) { const m = (lo + hi) >> 1; if (kept[m].way < way) lo = m + 1; else hi = m; } return lo; };
    for (const x of list) {
      const va = T[3 * x.t + x.k], vb = T[3 * x.t + (x.k + 1) % 3], lo = Math.min(x.s, x.s + x.d), hi = Math.max(x.s, x.s + x.d), inside = [];
      // A closed edge starts somewhere, and a side may run over the start.
      for (const turn of line.closed ? [-line.length, 0, line.length] : [0]) for (let i = first(lo - turn); i < kept.length && kept[i].way + turn <= hi; i++) {
        if (!same(kept[i].v, va) && !same(kept[i].v, vb)) inside.push({ v: kept[i].v, way: kept[i].way + turn });
      }
      if (!inside.length) continue;
      inside.sort((p, q) => (p.way - q.way) * Math.sign(x.d));
      const a = [0, 1, 2].map((j) => P[3 * va + j]), run = [0, 1, 2].map((j) => P[3 * vb + j] - a[j]), l2 = run[0] ** 2 + run[1] ** 2 + run[2] ** 2;
      let furthest = 0;
      for (const p of inside) {
        const off = [0, 1, 2].map((j) => P[3 * p.v + j] - a[j]);
        p.share = Math.max(0, Math.min(1, (off[0] * run[0] + off[1] * run[1] + off[2] * run[2]) / l2));
        furthest = Math.max(furthest, Math.hypot(...off.map((o, j) => o - p.share * run[j])));
      }
      // The two sides of the app's own crack are on one line. Anything wider is some other fault, and stays in sight.
      if (furthest > 4 * noise) continue;
      widest = Math.max(widest, furthest);
      added += inside.length;
      done.add(line);
      if (!cuts.has(x.t)) cuts.set(x.t, [[], [], []]);
      cuts.get(x.t)[x.k] = inside;
    }
  }

  // Split the triangles. A new corner has the other side's exact position and this side's own shading, in between its two ends.
  const out = [], from = [];
  const corner = ({ v, share }, a, b) => {
    P.push(P[3 * v], P[3 * v + 1], P[3 * v + 2]);
    if (N) {
      const n = [0, 1, 2].map((j) => N[3 * a + j] * (1 - share) + N[3 * b + j] * share), l = Math.hypot(...n);
      N.push(...(l > 1e-6 ? n.map((c) => Math.fround(c / l)) : [N[3 * a], N[3 * a + 1], N[3 * a + 2]]));
    }
    return P.length / 3 - 1;
  };
  for (let t = 0; t < faceOf.length; t++) {
    const cut = cuts.get(t), v = [T[3 * t], T[3 * t + 1], T[3 * t + 2]];
    if (cut) split([0, 1, 2].map((k) => [v[k], ...cut[k].map((p) => corner(p, v[k], v[(k + 1) % 3]))]), P, out);
    else out.push(v[0], v[1], v[2]);
    while (from.length < out.length / 3) from.push(faceOf[t]);
  }

  const { open, over } = lone(P, out, new Uint32Array(P.length / 3), noise), left = [];
  let border = 0;
  for (const { t, k } of open) {
    const a = out[3 * t + k], b = out[3 * t + (k + 1) % 3], { id } = faces[from[t]], on = sideOn(linesOf.get(id), P, a, b, noise);
    if (on?.line.edge.faces.length === 1) border++;
    else left.push({ face: id, where: [0, 1, 2].map((j) => (P[3 * a + j] + P[3 * b + j]) / 2) });
  }
  return { positions: P, normals: N, indices: out, report: { cracked, stitched: done.size, added, widest, border, left, over } };
}

/**
 * Triangles for one whose sides were cut. `ring` is each corner with the points on the side after it. A plain fan would lay
 * triangles flat along its own corner's cut sides, so ears are cut, the shortest first, wherever three points in a row are
 * not on one side.
 */
function split(ring, P, out) {
  const loop = ring.flatMap((side, k) => side.map((v, i) => ({ v, on: [0, 1, 2].map((s) => s === k || (i === 0 && s === (k + 2) % 3)) })));
  const off = [0, 1, 2].map((s) => loop.filter((p) => !p.on[s]).length), long = (a, b) => Math.hypot(P[3 * a.v] - P[3 * b.v], P[3 * a.v + 1] - P[3 * b.v + 1], P[3 * a.v + 2] - P[3 * b.v + 2]);
  while (loop.length > 3) {
    const n = loop.length;
    let best = -1, least = Infinity;
    for (let i = 0; i < n; i++) {
      const a = loop[(i + n - 1) % n], b = loop[i], c = loop[(i + 1) % n];
      // Not a flat ear, and not the last point off a side: what is left would be flat.
      if ([0, 1, 2].some((s) => (a.on[s] && b.on[s] && c.on[s]) || (!b.on[s] && off[s] === 1))) continue;
      const d = long(a, c);
      if (d < least) { least = d; best = i; }
    }
    const [b] = loop.slice(best, best + 1);
    out.push(loop[(best + n - 1) % n].v, b.v, loop[(best + 1) % n].v);
    b.on.forEach((on, s) => { if (!on) off[s]--; });
    loop.splice(best, 1);
  }
  out.push(...loop.map((p) => p.v));
}

/** The sides one triangle has to itself, as { t, k }, and how many edges have more than two, with points of one owner welded. */
function lone(P, T, owner, noise) {
  const { map } = weld(P, owner, noise), W = Uint32Array.from(T, (v) => map[v]), whole = [], open = [];
  for (let t = 0; t < T.length / 3; t++) if (W[3 * t] !== W[3 * t + 1] && W[3 * t + 1] !== W[3 * t + 2] && W[3 * t + 2] !== W[3 * t]) whole.push(t);
  const e = edgesOf(W, whole, map.length);
  whole.forEach((t, i) => { for (let k = 0; k < 3; k++) { const n = e.edgeId[3 * i + k]; if (e.ahead[n] + e.back[n] === 1) open.push({ t, k }); } });
  let over = 0;
  for (let i = 0; i < e.count; i++) if (e.ahead[i] + e.back[i] > 2) over++;
  return { open, over };
}
