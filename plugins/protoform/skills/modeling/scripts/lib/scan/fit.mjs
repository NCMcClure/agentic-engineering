// A part against a scan of the thing it has to fit: which of the scan's points
// lie inside it, how deep, in how many separate places, and how close the rest
// come. Only the part has an inside; a scan is open and noisy and is taken as
// points. A scan's large triangles are filled in with points of their own, or a
// wall with no corner near the part would run through it unseen.
//
// Every point is tested. None is left out by chance, so no cluster can be; only
// the 1 percent figure is worked out on a sample when there are very many.
import { MdlError } from "../core/args.mjs";
import { Bvh, closest } from "../core/bvh.mjs";
import { notSolid } from "../core/checks/surface.mjs";
import { Mesh, UnionFind } from "../core/mesh.mjs";
import { inside, rng } from "../core/solid.mjs";
import { toZUp } from "../core/units.mjs";

/** A model's parts in the scan's frame: [{ name, id, why }] or, for a closed one, { name, id, P, T, list, tree, lo, hi, isIn }. */
export function partsOf(model) {
  const to = toZUp(model.up), taken = new Map();
  const parts = model.parts.map((p) => {
    const positions = new Float64Array(p.positions.length);
    for (let i = 0; i < positions.length; i += 3) positions.set(to(p.positions[i], p.positions[i + 1], p.positions[i + 2]), i);
    return { ...p, positions };
  });
  const idOf = (name) => { const n = (taken.get(name) ?? 0) + 1; taken.set(name, n); return n > 1 ? `${name}#${n}` : name; };
  const out = [];
  if (parts.length) {
    const mesh = new Mesh({ parts });
    parts.forEach((p, i) => {
      const list = mesh.live.filter((t) => mesh.partOf[t] === i), part = { name: p.name, id: idOf(p.name) }, why = list.length ? notSolid(mesh, list) : "no triangle of it has an area";
      out.push(why ? { ...part, why } : { ...part, ...solid(mesh, list) });
    });
  }
  for (const u of model.unreadable) out.push({ name: u.part, id: idOf(u.part), why: u.why });
  return out;
}

/** A closed part with a quick answer to "is this point in it". */
function solid({ P, T }, list) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], tree = new Bvh(P, T, list);
  for (const t of list) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) { const v = P[3 * T[3 * t + j] + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  // The box in cells. One the surface does not pass through is all in or all out, so it is asked about once.
  const cell = Math.max(...hi.map((v, k) => v - lo[k])) / 96 || 1, n = hi.map((v, k) => Math.max(1, Math.ceil((v - lo[k]) / cell))), state = new Uint8Array(n[0] * n[1] * n[2]);
  const UNKNOWN = 0, IN = 1, OUT = 2, SURFACE = 3, slot = (k, v) => Math.min(n[k] - 1, Math.max(0, Math.floor((v - lo[k]) / cell)));
  for (const t of list) {
    const c = [0, 1, 2].map((j) => 3 * T[3 * t + j]), a = [], b = [];
    for (let k = 0; k < 3; k++) { a[k] = slot(k, Math.min(P[c[0] + k], P[c[1] + k], P[c[2] + k]) - 1e-6 * cell); b[k] = slot(k, Math.max(P[c[0] + k], P[c[1] + k], P[c[2] + k]) + 1e-6 * cell); }
    const u = [0, 1, 2].map((k) => P[c[1] + k] - P[c[0] + k]), v = [0, 1, 2].map((k) => P[c[2] + k] - P[c[0] + k]);
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], reach = 0.501 * cell * (Math.abs(f[0]) + Math.abs(f[1]) + Math.abs(f[2]));
    for (let z = a[2]; z <= b[2]; z++) for (let y = a[1]; y <= b[1]; y++) for (let x = a[0]; x <= b[0]; x++) {
      const off = f[0] * (lo[0] + (x + 0.5) * cell - P[c[0]]) + f[1] * (lo[1] + (y + 0.5) * cell - P[c[0] + 1]) + f[2] * (lo[2] + (z + 0.5) * cell - P[c[0] + 2]);
      if (Math.abs(off) <= reach) state[x + n[0] * (y + n[1] * z)] = SURFACE;
    }
  }
  const isIn = (x, y, z) => {
    if (x < lo[0] || x > hi[0] || y < lo[1] || y > hi[1] || z < lo[2] || z > hi[2]) return false;
    const i = slot(0, x) + n[0] * (slot(1, y) + n[1] * slot(2, z));
    if (state[i] === UNKNOWN) state[i] = inside(tree, [0, 1, 2].map((k) => lo[k] + ([slot(0, x), slot(1, y), slot(2, z)][k] + 0.5) * cell)) ? IN : OUT;
    return state[i] === SURFACE ? inside(tree, [x, y, z]) : state[i] === IN;
  };
  return { P, T, list, tree, lo, hi, isIn };
}

/** The scan as points on request: its own, and filled-in ones on every triangle with a side longer than `step`. */
export class ScanPoints {
  constructor(P, T, step) {
    this.P = P; this.T = T; this.step = step; this.coarse = false;
    const long = [];
    if (T) for (let t = 0; t < T.length; t += 3) {
      const a = 3 * T[t], b = 3 * T[t + 1], c = 3 * T[t + 2];
      const side = (p, q) => (P[p] - P[q]) ** 2 + (P[p + 1] - P[q + 1]) ** 2 + (P[p + 2] - P[q + 2]) ** 2, most = Math.max(side(a, b), side(b, c), side(c, a));
      if (most > step * step) long.push(a, b, c, Math.ceil(Math.sqrt(most) / step));
    }
    this.long = Float64Array.from(long);
  }
  /** Call visit(x, y, z) for every point in the box; returns how many were the scan's own and how many filled in. */
  each([x0, y0, z0], [x1, y1, z1], visit) {
    const { P, long } = this;
    let own = 0, filled = 0;
    for (let i = 0; i < P.length; i += 3) { const x = P[i], y = P[i + 1], z = P[i + 2]; if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1) { own++; visit(x, y, z); } }
    for (let i = 0; i < long.length; i += 4) {
      const a = long[i], b = long[i + 1], c = long[i + 2];
      if (Math.min(P[a], P[b], P[c]) > x1 || Math.max(P[a], P[b], P[c]) < x0 || Math.min(P[a + 1], P[b + 1], P[c + 1]) > y1 || Math.max(P[a + 1], P[b + 1], P[c + 1]) < y0 || Math.min(P[a + 2], P[b + 2], P[c + 2]) > z1 || Math.max(P[a + 2], P[b + 2], P[c + 2]) < z0) continue;
      const n = Math.min(3000, long[i + 3]);
      if (n < long[i + 3]) this.coarse = true;
      for (let j = 0; j <= n; j++) for (let k = 0; k <= n - j; k++) {
        if ((j === n || k === n || j + k === 0)) continue; // a corner is one of the scan's own
        const u = j / n, v = k / n, w = 1 - u - v, x = w * P[a] + u * P[b] + v * P[c], y = w * P[a + 1] + u * P[b + 1] + v * P[c + 1], z = w * P[a + 2] + u * P[b + 2] + v * P[c + 2];
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1) { filled++; visit(x, y, z); }
      }
    }
    return { own, filled };
  }
}

/** Points (flat xyz) gathered so that two within `reach` of each other are in one group: a list of lists of indices. */
export function groups(Q, reach) {
  const n = Q.length / 3, cell = reach / Math.sqrt(3), cells = new Map(), key = (x, y, z) => `${x},${y},${z}`;
  // A cell's diagonal is the reach, so all that is in one cell is one group; only cells have to be joined.
  for (let i = 0; i < n; i++) {
    const at = [0, 1, 2].map((k) => Math.floor(Q[3 * i + k] / cell)), id = key(...at), c = cells.get(id);
    if (c) c.points.push(i); else cells.set(id, { at, points: [i], id: cells.size });
  }
  const sets = new UnionFind(cells.size), r2 = reach * reach;
  const meet = (a, b) => a.points.some((i) => b.points.some((j) => (Q[3 * i] - Q[3 * j]) ** 2 + (Q[3 * i + 1] - Q[3 * j + 1]) ** 2 + (Q[3 * i + 2] - Q[3 * j + 2]) ** 2 <= r2));
  for (const c of cells.values()) for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) for (let z = -2; z <= 2; z++) {
    const other = cells.get(key(c.at[0] + x, c.at[1] + y, c.at[2] + z));
    if (other && other.id > c.id && sets.find(c.id) !== sets.find(other.id) && meet(c, other)) sets.join(c.id, other.id);
  }
  const out = new Map();
  for (const c of cells.values()) { const root = sets.find(c.id); if (!out.has(root)) out.set(root, []); const list = out.get(root); for (const i of c.points) list.push(i); }
  return [...out.values()];
}

/** How deep noise is taken to reach: this many times the plane's rms. */
export const NOISE_TIMES = 3;
const SAMPLED = 100000;
const middleOf = (sorted) => sorted[sorted.length >> 1];

/**
 * One closed part against the scan: { near, inside, clusters, allowed, clearance, tested }. `allow` is
 * [{ name, lo, hi }]; a point in such a box is counted under its name and nowhere else. Lengths in mm.
 */
export function compare(part, points, { noise, reach, group, allow }) {
  const band = NOISE_TIMES * noise, { tree } = part, inside = [], depth = [], outside = [], named = allow.map(() => ({ count: 0, deepest: 0, least: Infinity }));
  let inBox = 0;
  const tested = points.each(part.lo.map((v) => v - reach), part.hi.map((v) => v + reach), (x, y, z) => {
    const within = part.isIn(x, y, z), k = allow.findIndex(({ lo, hi }) => x >= lo[0] && x <= hi[0] && y >= lo[1] && y <= hi[1] && z >= lo[2] && z <= hi[2]);
    if (x >= part.lo[0] && x <= part.hi[0] && y >= part.lo[1] && y <= part.hi[1] && z >= part.lo[2] && z <= part.hi[2]) inBox++;
    if (k >= 0) {
      if (within) { named[k].count++; named[k].deepest = Math.max(named[k].deepest, tree.nearest(x, y, z)); } else named[k].least = Math.min(named[k].least, tree.nearest(x, y, z, Math.min(reach, named[k].least)));
    } else if (within) { inside.push(x, y, z); depth.push(tree.nearest(x, y, z)); } else outside.push(x, y, z);
  });

  // The 1 percent is of the points within reach, which every distance has to be known for; the least is over all of them.
  const count = outside.length / 3, random = rng(1), share = Math.min(1, SAMPLED / (count || 1)), gaps = [];
  let least = Infinity, at = null, measured = 0;
  for (let i = 0; i < count; i++) {
    const take = share === 1 || random() < share, limit = take ? reach : Math.min(reach, least), d = tree.nearest(outside[3 * i], outside[3 * i + 1], outside[3 * i + 2], limit);
    if (take) { measured++; if (d < reach) gaps.push(d); }
    if (d < limit && d < least) { least = d; at = outside.slice(3 * i, 3 * i + 3); }
  }
  gaps.sort((a, b) => a - b);

  const clusters = groups(inside, group).map((list) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], centre = [0, 0, 0], depths = [];
    let deepest = -1, where = null, deeper = 0;
    for (const i of list) {
      for (let k = 0; k < 3; k++) { const v = inside[3 * i + k]; lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); centre[k] += v / list.length; }
      depths.push(depth[i]);
      if (depth[i] > band) deeper++;
      if (depth[i] > deepest) { deepest = depth[i]; where = inside.slice(3 * i, 3 * i + 3); }
    }
    depths.sort((a, b) => a - b);
    // Of many thousand noisy points a few always lie past three times the rms. They are noise while they are under 1 percent and not twice as deep again.
    const withinNoise = deepest <= band || (deepest <= 2 * band && deeper < 0.01 * list.length);
    return { count: list.length, deepest, typical: middleOf(depths), deeper, withinNoise, at: where, centre, box: { min: lo, max: hi }, points: list.map((i) => [inside[3 * i], inside[3 * i + 1], inside[3 * i + 2]]) };
  }).sort((a, b) => b.deepest - a.deepest);
  const all = Float64Array.from(depth).sort();
  return {
    near: inside.length / 3 + count + named.reduce((s, a) => s + a.count, 0) > 0 && (all.length > 0 || least < reach || named.some((a) => a.count || a.least < reach)),
    tested, clusters,
    inside: { count: all.length, share: inBox ? all.length / inBox : 0, deepest: all.length ? all.at(-1) : 0, typical: all.length ? middleOf(all) : 0 },
    clearance: { least: least < reach ? least : null, nearest1Percent: gaps.length ? gaps[Math.floor(0.01 * (gaps.length - 1))] : null, at, within: reach, points: count, measured },
    allowed: Object.fromEntries(allow.map((a, k) => [a.name, { count: named[k].count, deepest: named[k].deepest, least: named[k].least < reach ? named[k].least : null }])),
  };
}

/** The point of a part's surface nearest to p. */
export function nearestOn({ P, T, list }, p) {
  const out = [0, 0, 0];
  let best = Infinity, at = null;
  for (const t of list) {
    closest(P, 3 * T[3 * t], 3 * T[3 * t + 1], 3 * T[3 * t + 2], ...p, out);
    const d = (out[0] - p[0]) ** 2 + (out[1] - p[1]) ** 2 + (out[2] - p[2]) ** 2;
    if (d < best) { best = d; at = [...out]; }
  }
  return at;
}

/** The two axes a cut across `axis` is drawn on, first the one that runs to the right: a cut across Z is seen from above, across X from +X, across Y from -Y. */
export const PLANES = Object.freeze({ 0: [1, 2], 1: [0, 2], 2: [0, 1] });

/** Where a plane across `axis` meets the part: flat [u0, v0, u1, v1, turn] a line, `turn` below 0 where going right enters the part. */
export function outline({ P, T, list }, axis, value) {
  const [u, v] = PLANES[axis], out = [];
  for (const t of list) {
    const c = [0, 1, 2].map((j) => 3 * T[3 * t + j]), up = c.map((i) => P[i + axis] >= value);
    if (up[0] === up[1] && up[1] === up[2]) continue;
    const alone = up[1] === up[2] ? 0 : up[0] === up[2] ? 1 : 2, o = c[alone];
    const [a, b] = [1, 2].map((k) => { const i = c[(alone + k) % 3], f = (value - P[o + axis]) / (P[i + axis] - P[o + axis]); return [P[o + u] + f * (P[i + u] - P[o + u]), P[o + v] + f * (P[i + v] - P[o + v])]; });
    const e = [1, 2].map((k) => [0, 1, 2].map((j) => P[c[k] + j] - P[c[0] + j])), i = (u + 1) % 3, j = (u + 2) % 3;
    out.push(...a, ...b, e[0][i] * e[1][j] - e[0][j] * e[1][i]);
  }
  return out;
}

/** NAME=x0,y0,z0,x1,y1,z1 as { name, lo, hi }; the corners may be given in any order. */
export function allowances(words) {
  const seen = new Set();
  return words.map((word) => {
    const at = word.lastIndexOf("="), name = word.slice(0, at).trim(), v = word.slice(at + 1).split(",").map((s) => (s.trim() === "" ? NaN : Number(s)));
    if (at < 1 || !name || v.length !== 6 || !v.every(Number.isFinite)) throw new MdlError(`--allow wants NAME=x0,y0,z0,x1,y1,z1 in mm, got '${word}'`);
    if (seen.has(name)) throw new MdlError(`--allow names '${name}' twice; give each box a name of its own`);
    seen.add(name);
    return { name, lo: [0, 1, 2].map((k) => Math.min(v[k], v[k + 3])), hi: [0, 1, 2].map((k) => Math.max(v[k], v[k + 3])) };
  });
}
