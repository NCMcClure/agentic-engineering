// The mesh as the checks see it: every part in one space, welded by position,
// with its edges counted and its shells told apart.
//
// Welding comes first because a file splits a vertex wherever a normal or a UV
// changes, and an STL shares none at all: counted as stored, a sound cube has
// 24 open edges. Two bodies are never welded to each other, so two parts that
// touch stay two solids and do not read as one with an edge used four times.
import { Bvh } from "./bvh.mjs";

/** Merge distance unless --weld names one: a millionth of the diagonal, or what a 32-bit float can hold at that size, whichever is more. */
export function weldTolerance(positions) {
  let far = 0;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const v = positions[i], k = i % 3;
    if (v < lo[k]) lo[k] = v;
    if (v > hi[k]) hi[k] = v;
    if (Math.abs(v) > far) far = Math.abs(v);
  }
  return Math.max(1e-6 * Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), far * 2 ** -21) || 1e-9;
}

/** Map every vertex to the first one within `tol` of it in the same body: { map, points }. */
export function weld(P, bodyOf, tol) {
  const n = P.length / 3, cell = 8 * tol;
  let size = 16;
  while (size < 2 * n) size *= 2;
  const head = new Int32Array(size).fill(-1), next = new Int32Array(n), map = new Uint32Array(n);
  const points = [], body = [];
  const slot = (x, y, z) => ((Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0) & (size - 1);
  // imul wraps a large cell number, and a clash of cells only costs a comparison.
  const cellOf = (v) => Math.floor(v / cell);
  const t2 = tol * tol;
  for (let i = 0; i < n; i++) {
    const x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2];
    const x0 = cellOf(x - tol), x1 = cellOf(x + tol), y0 = cellOf(y - tol), y1 = cellOf(y + tol), z0 = cellOf(z - tol), z1 = cellOf(z + tol);
    let found = -1;
    for (let cx = x0; found < 0 && cx <= x1; cx++) for (let cy = y0; found < 0 && cy <= y1; cy++) for (let cz = z0; found < 0 && cz <= z1; cz++) {
      for (let j = head[slot(cx, cy, cz)]; j >= 0; j = next[j]) {
        if (body[j] === bodyOf[i] && (points[3 * j] - x) ** 2 + (points[3 * j + 1] - y) ** 2 + (points[3 * j + 2] - z) ** 2 <= t2) { found = j; break; }
      }
    }
    if (found < 0) {
      found = body.length;
      body.push(bodyOf[i]);
      points.push(x, y, z);
      const s = slot(cellOf(x), cellOf(y), cellOf(z));
      next[found] = head[s];
      head[s] = found;
    }
    map[i] = found;
  }
  return { map, points: Float64Array.from(points) };
}

/** Edges of the given triangles: for each, its ends, how often it runs each way, and the first triangle on it. */
export function edgesOf(T, list, V) {
  let size = 16;
  while (size < 4 * list.length + 4) size *= 2;
  const keys = new Float64Array(size).fill(-1), slotOf = new Int32Array(size);
  const a = [], b = [], ahead = [], back = [], tri = [];
  const edgeId = new Int32Array(3 * list.length);
  for (let i = 0; i < list.length; i++) for (let k = 0; k < 3; k++) {
    const p = T[3 * list[i] + k], q = T[3 * list[i] + (k + 1) % 3], lo = Math.min(p, q), hi = Math.max(p, q), key = lo * V + hi;
    let s = ((Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663)) >>> 0) & (size - 1);
    while (keys[s] !== -1 && keys[s] !== key) s = (s + 1) & (size - 1);
    if (keys[s] === -1) { keys[s] = key; slotOf[s] = a.length; a.push(lo); b.push(hi); ahead.push(0); back.push(0); tri.push(list[i]); }
    const e = slotOf[s];
    if (p < q) ahead[e]++; else back[e]++;
    edgeId[3 * i + k] = e;
  }
  return { a, b, ahead, back, tri, edgeId, count: a.length };
}

export class UnionFind {
  constructor(n) { this.up = Uint32Array.from({ length: n }, (_, i) => i); }
  find(i) { while (this.up[i] !== i) { this.up[i] = this.up[this.up[i]]; i = this.up[i]; } return i; }
  join(i, j) { i = this.find(i); j = this.find(j); if (i !== j) this.up[Math.max(i, j)] = Math.min(i, j); }
}

/** Twice the area vector of a triangle. */
export function cross(P, T, t) {
  const a = 3 * T[3 * t], b = 3 * T[3 * t + 1], c = 3 * T[3 * t + 2];
  const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

/** The middle of a triangle. */
export const middle = (P, T, t) => [0, 1, 2].map((k) => (P[3 * T[3 * t] + k] + P[3 * T[3 * t + 1] + k] + P[3 * T[3 * t + 2] + k]) / 3);

export class Mesh {
  /** `model` is what a reader returned. */
  constructor(model, { weldMm = null } = {}) {
    const parts = model.parts, nv = parts.reduce((n, p) => n + p.positions.length / 3, 0), nt = parts.reduce((n, p) => n + p.triangles.length / 3, 0);
    const raw = new Float64Array(3 * nv), bodyOf = new Uint32Array(nv);
    this.T = new Uint32Array(3 * nt);
    this.partOf = new Uint32Array(nt);
    this.ranges = [];
    const bodies = new Map();
    let v = 0, t = 0;
    parts.forEach((p, i) => {
      const n = p.positions.length / 3, m = p.triangles.length / 3;
      raw.set(p.positions, 3 * v);
      if (!bodies.has(p.body)) bodies.set(p.body, bodies.size);
      bodyOf.fill(bodies.get(p.body), v, v + n);
      for (let k = 0; k < 3 * m; k++) this.T[3 * t + k] = p.triangles[k] + v;
      this.partOf.fill(i, t, t + m);
      this.ranges.push({ vertex: v, triangle: t, triangles: m });
      v += n; t += m;
    });
    this.parts = parts;
    this.count = nt;
    this.stored = nv;
    this.weld = weldMm ?? weldTolerance(raw);
    const { map, points } = weld(raw, bodyOf, this.weld);
    this.map = map;
    this.P = points;
    this.V = points.length / 3;
    for (let k = 0; k < this.T.length; k++) this.T[k] = map[this.T[k]];
    this.#faces();
    this.#shells();
  }

  /** Areas, the box, and the triangles that have none: collapsed by the weld, or thinner than it. */
  #faces() {
    const { P, T, count } = this;
    this.area2 = new Float64Array(count);
    this.degenerate = [];
    const live = [];
    this.lo = [Infinity, Infinity, Infinity];
    this.hi = [-Infinity, -Infinity, -Infinity];
    for (let t = 0; t < count; t++) {
      const [x, y, z] = cross(P, T, t), a = T[3 * t], b = T[3 * t + 1], c = T[3 * t + 2];
      this.area2[t] = Math.hypot(x, y, z);
      let longest = 0;
      for (const [p, q] of [[a, b], [b, c], [c, a]]) longest = Math.max(longest, Math.hypot(P[3 * p] - P[3 * q], P[3 * p + 1] - P[3 * q + 1], P[3 * p + 2] - P[3 * q + 2]));
      const collapsed = a === b || b === c || c === a;
      if (collapsed || this.area2[t] <= this.weld * longest) this.degenerate.push(t);
      // A thin sliver still joins its neighbours, so only a collapsed one leaves the edge count.
      if (!collapsed) live.push(t);
      for (const p of [a, b, c]) for (let k = 0; k < 3; k++) {
        if (P[3 * p + k] < this.lo[k]) this.lo[k] = P[3 * p + k];
        if (P[3 * p + k] > this.hi[k]) this.hi[k] = P[3 * p + k];
      }
    }
    this.live = Uint32Array.from(live);
    this.area = this.area2.reduce((s, a) => s + a, 0) / 2;
  }

  /** Count each edge, then gather the triangles that share edges into shells. */
  #shells() {
    const { P, T, live } = this;
    const edges = this.edges = edgesOf(T, live, this.V);
    this.open = [];
    this.crowded = [];
    this.clashing = [];
    for (let e = 0; e < edges.count; e++) {
      const n = edges.ahead[e] + edges.back[e];
      if (n === 1) this.open.push(e);
      else if (n > 2) this.crowded.push(e);
      else if (edges.ahead[e] !== edges.back[e]) this.clashing.push(e);
    }
    const sets = new UnionFind(live.length), first = new Int32Array(edges.count).fill(-1);
    for (let i = 0; i < edges.edgeId.length; i++) {
      const e = edges.edgeId[i], row = (i / 3) | 0;
      if (first[e] < 0) first[e] = row; else sets.join(first[e], row);
    }
    const number = new Map(), lists = [];
    this.shellOf = new Int32Array(this.count).fill(-1);
    for (let i = 0; i < live.length; i++) {
      const root = sets.find(i);
      if (!number.has(root)) { number.set(root, lists.length); lists.push([]); }
      lists[number.get(root)].push(live[i]);
      this.shellOf[live[i]] = number.get(root);
    }
    this.shells = lists.map((list, id) => ({ id, triangles: Uint32Array.from(list), balanced: true, volume: 0, moment: [0, 0, 0], area: 0, lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] }));
    // A shell bounds a volume when every edge is run as often one way as the other.
    for (let e = 0; e < edges.count; e++) if (edges.ahead[e] !== edges.back[e]) this.shells[this.shellOf[edges.tri[e]]].balanced = false;
    const o = [0, 1, 2].map((k) => (this.lo[k] + this.hi[k]) / 2);
    for (const s of this.shells) {
      for (const t of s.triangles) {
        const v = [0, 1, 2].map((j) => [0, 1, 2].map((k) => P[3 * T[3 * t + j] + k] - o[k])), [a, b, c] = v;
        const six = a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
        s.volume += six / 6;
        s.area += this.area2[t] / 2;
        for (let k = 0; k < 3; k++) {
          s.moment[k] += (six / 24) * (a[k] + b[k] + c[k]);
          for (let j = 0; j < 3; j++) { s.lo[k] = Math.min(s.lo[k], v[j][k] + o[k]); s.hi[k] = Math.max(s.hi[k], v[j][k] + o[k]); }
        }
      }
    }
    this.centre = o;
  }

  /** The tree over everything that has an area. */
  get tree() { return (this.treeOfAll ??= new Bvh(this.P, this.T, this.live)); }
  /** The tree over one shell, or over any list of triangles. */
  treeOf(shell) { return this.shells.length === 1 ? this.tree : (shell.tree ??= new Bvh(this.P, this.T, shell.triangles)); }

  /** Where a triangle is, in words: its part, and a point on it. */
  partName(t) { return this.parts[this.partOf[t]].name; }
  edgePoint(e) { return [0, 1, 2].map((k) => (this.P[3 * this.edges.a[e] + k] + this.P[3 * this.edges.b[e] + k]) / 2); }
}
