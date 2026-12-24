// A bounding volume tree over triangles, and the three questions asked of it:
// every crossing along a ray, the nearest point on the surface, and the least
// distance between two surfaces. Median split, so its depth is bounded by the
// triangle count and a fixed stack is enough. Written for this plugin; the
// closest-point cases are the standard ones (Ericson, Real-Time Collision
// Detection, 5.1.5 and 5.1.9).

const LEAF = 4;

export class Bvh {
  /** P: flat xyz. T: flat vertex indices, three a triangle. `list`: which triangles, all of them when left out. */
  constructor(P, T, list = null) {
    const n = list ? list.length : T.length / 3;
    this.P = P;
    this.T = T;
    this.order = list ? Uint32Array.from(list) : Uint32Array.from({ length: n }, (_, i) => i);
    const nodes = Math.max(1, 4 * Math.ceil(n / LEAF) + 1);
    this.box = new Float64Array(nodes * 6);
    this.start = new Uint32Array(nodes);
    this.count = new Uint32Array(nodes); // 0 for an inner node
    this.left = new Uint32Array(nodes);  // its children are left and left + 1
    const centre = (t, k) => P[3 * T[3 * t] + k] + P[3 * T[3 * t + 1] + k] + P[3 * T[3 * t + 2] + k]; // three times it: only the order matters
    const key = new Float64Array(n);
    let used = 1;
    const todo = [[0, 0, n]];
    while (todo.length) {
      const [node, from, size] = todo.pop();
      const o = node * 6;
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], cl = [Infinity, Infinity, Infinity], ch = [-Infinity, -Infinity, -Infinity];
      for (let i = from; i < from + size; i++) {
        const t = this.order[i];
        for (let k = 0; k < 3; k++) {
          for (let j = 0; j < 3; j++) {
            const v = P[3 * T[3 * t + j] + k];
            if (v < lo[k]) lo[k] = v;
            if (v > hi[k]) hi[k] = v;
          }
          const c = centre(t, k);
          if (c < cl[k]) cl[k] = c;
          if (c > ch[k]) ch[k] = c;
        }
      }
      for (let k = 0; k < 3; k++) { this.box[o + k] = lo[k]; this.box[o + 3 + k] = hi[k]; }
      if (size <= LEAF) { this.start[node] = from; this.count[node] = size; continue; }
      const axis = ch[0] - cl[0] >= ch[1] - cl[1] ? (ch[0] - cl[0] >= ch[2] - cl[2] ? 0 : 2) : (ch[1] - cl[1] >= ch[2] - cl[2] ? 1 : 2);
      const half = size >> 1;
      for (let i = from; i < from + size; i++) key[i] = centre(this.order[i], axis);
      select(this.order, key, from, from + size - 1, from + half);
      this.left[node] = used;
      todo.push([used, from, half], [used + 1, from + half, size - half]);
      used += 2;
    }
    this.stack = new Uint32Array(128);
  }

  get size() { return this.order.length; }

  /** Call visit(t, triangle, exits) for every triangle the line o + t*d meets with tMin < t < tMax. `exits` is true where the line leaves the solid. */
  ray(ox, oy, oz, dx, dy, dz, tMin, tMax, visit) {
    const { box, P, T, order, start, count, left, stack } = this;
    const O = [ox, oy, oz], D = [dx, dy, dz];
    let top = 0;
    stack[top++] = 0;
    while (top) {
      const node = stack[--top], b = node * 6;
      let t0 = tMin, t1 = tMax;
      for (let k = 0; k < 3 && t0 <= t1; k++) {
        const pad = 1e-12 * (Math.abs(box[b + k]) + Math.abs(box[b + 3 + k]) + Math.abs(O[k]));
        const lo = box[b + k] - pad - O[k], hi = box[b + 3 + k] + pad - O[k];
        if (D[k] === 0) { if (lo > 0 || hi < 0) t1 = -Infinity; continue; }
        const u = lo / D[k], v = hi / D[k];
        t0 = Math.max(t0, Math.min(u, v));
        t1 = Math.min(t1, Math.max(u, v));
      }
      if (t0 > t1) continue;
      if (!count[node]) { stack[top++] = left[node]; stack[top++] = left[node] + 1; continue; }
      for (let i = start[node]; i < start[node] + count[node]; i++) {
        const tri = order[i], a = 3 * T[3 * tri], p = 3 * T[3 * tri + 1], q = 3 * T[3 * tri + 2];
        const e1x = P[p] - P[a], e1y = P[p + 1] - P[a + 1], e1z = P[p + 2] - P[a + 2];
        const e2x = P[q] - P[a], e2y = P[q + 1] - P[a + 1], e2z = P[q + 2] - P[a + 2];
        const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x;
        const det = e1x * hx + e1y * hy + e1z * hz;
        if (det === 0) continue;
        const sx = ox - P[a], sy = oy - P[a + 1], sz = oz - P[a + 2];
        const u = (sx * hx + sy * hy + sz * hz) / det;
        if (!(u >= 0 && u <= 1)) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const v = (dx * qx + dy * qy + dz * qz) / det;
        if (!(v >= 0 && u + v <= 1)) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) / det;
        if (t > tMin && t < tMax) visit(t, tri, det < 0);
      }
    }
  }

  /** How far the surface is from a point, at most `limit`. */
  nearest(x, y, z, limit = Infinity) {
    const { box, P, T, order, start, count, left } = this;
    const out = [0, 0, 0];
    let best = limit * limit;
    const gap = (node) => {
      const b = node * 6;
      const gx = Math.max(box[b] - x, 0, x - box[b + 3]), gy = Math.max(box[b + 1] - y, 0, y - box[b + 4]), gz = Math.max(box[b + 2] - z, 0, z - box[b + 5]);
      return gx * gx + gy * gy + gz * gz;
    };
    const stack = [0], dist = [gap(0)];
    while (stack.length) {
      const node = stack.pop();
      if (dist.pop() >= best) continue;
      if (count[node]) {
        for (let i = start[node]; i < start[node] + count[node]; i++) {
          const t = order[i];
          closest(P, 3 * T[3 * t], 3 * T[3 * t + 1], 3 * T[3 * t + 2], x, y, z, out);
          const d = (out[0] - x) ** 2 + (out[1] - y) ** 2 + (out[2] - z) ** 2;
          if (d < best) best = d;
        }
        continue;
      }
      const l = left[node], gl = gap(l), gr = gap(l + 1);
      if (gl < gr) { stack.push(l + 1, l); dist.push(gr, gl); } else { stack.push(l, l + 1); dist.push(gl, gr); }
    }
    return Math.sqrt(best);
  }
}

/** Partition order[from..to] so the k-th smallest key stands at k (Hoare's quickselect, middle pivot). */
function select(order, key, from, to, k) {
  while (from < to) {
    const pivot = key[(from + to) >> 1];
    let i = from, j = to;
    while (i <= j) {
      while (key[i] < pivot) i++;
      while (key[j] > pivot) j--;
      if (i <= j) {
        const o = order[i], v = key[i];
        order[i] = order[j]; key[i] = key[j];
        order[j] = o; key[j] = v;
        i++; j--;
      }
    }
    if (k <= j) to = j; else if (k >= i) from = i; else return;
  }
}

/** The point of triangle a, b, c (offsets into P) nearest to x, y, z, into `out`. */
export function closest(P, a, b, c, x, y, z, out) {
  const abx = P[b] - P[a], aby = P[b + 1] - P[a + 1], abz = P[b + 2] - P[a + 2], acx = P[c] - P[a], acy = P[c + 1] - P[a + 1], acz = P[c + 2] - P[a + 2];
  const set = (s, t) => { out[0] = P[a] + s * abx + t * acx; out[1] = P[a + 1] + s * aby + t * acy; out[2] = P[a + 2] + s * abz + t * acz; };
  let px = x - P[a], py = y - P[a + 1], pz = z - P[a + 2];
  const d1 = abx * px + aby * py + abz * pz, d2 = acx * px + acy * py + acz * pz;
  if (d1 <= 0 && d2 <= 0) return set(0, 0);
  px = x - P[b]; py = y - P[b + 1]; pz = z - P[b + 2];
  const d3 = abx * px + aby * py + abz * pz, d4 = acx * px + acy * py + acz * pz;
  if (d3 >= 0 && d4 <= d3) return set(1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return set(d1 === d3 ? 0 : d1 / (d1 - d3), 0);
  px = x - P[c]; py = y - P[c + 1]; pz = z - P[c + 2];
  const d5 = abx * px + aby * py + abz * pz, d6 = acx * px + acy * py + acz * pz;
  if (d6 >= 0 && d5 <= d6) return set(0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return set(0, d2 === d6 ? 0 : d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6) || 1);
    return set(1 - w, w);
  }
  const all = va + vb + vc;
  return all ? set(vb / all, vc / all) : set(0, 0);
}

const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Squared distance between segments p1-q1 and p2-q2 (offsets into P and Q). */
function segments(P, p1, q1, Q, p2, q2) {
  const ux = P[q1] - P[p1], uy = P[q1 + 1] - P[p1 + 1], uz = P[q1 + 2] - P[p1 + 2], vx = Q[q2] - Q[p2], vy = Q[q2 + 1] - Q[p2 + 1], vz = Q[q2 + 2] - Q[p2 + 2];
  const rx = P[p1] - Q[p2], ry = P[p1 + 1] - Q[p2 + 1], rz = P[p1 + 2] - Q[p2 + 2];
  const a = ux * ux + uy * uy + uz * uz, e = vx * vx + vy * vy + vz * vz, f = vx * rx + vy * ry + vz * rz, c = ux * rx + uy * ry + uz * rz;
  let s = 0, t = 0;
  if (a > 0 && e > 0) {
    const b = ux * vx + uy * vy + uz * vz, denom = a * e - b * b;
    s = denom > 1e-14 * a * e ? clamp((b * f - c * e) / denom) : 0;
    t = (b * s + f) / e;
    if (t < 0) { t = 0; s = clamp(-c / a); } else if (t > 1) { t = 1; s = clamp((b - c) / a); }
  } else if (a > 0) s = clamp(-c / a);
  else if (e > 0) t = clamp(f / e);
  return (rx + s * ux - t * vx) ** 2 + (ry + s * uy - t * vy) ** 2 + (rz + s * uz - t * vz) ** 2;
}

/** Does segment p-q (in P) pass through triangle a, b, c (in Q)? */
function pierces(P, p, q, Q, a, b, c) {
  const dx = P[q] - P[p], dy = P[q + 1] - P[p + 1], dz = P[q + 2] - P[p + 2];
  const e1x = Q[b] - Q[a], e1y = Q[b + 1] - Q[a + 1], e1z = Q[b + 2] - Q[a + 2], e2x = Q[c] - Q[a], e2y = Q[c + 1] - Q[a + 1], e2z = Q[c + 2] - Q[a + 2];
  const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x;
  const det = e1x * hx + e1y * hy + e1z * hz;
  if (det === 0) return false;
  const sx = P[p] - Q[a], sy = P[p + 1] - Q[a + 1], sz = P[p + 2] - Q[a + 2];
  const u = (sx * hx + sy * hy + sz * hz) / det;
  if (!(u >= 0 && u <= 1)) return false;
  const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
  const v = (dx * qx + dy * qy + dz * qz) / det;
  if (!(v >= 0 && u + v <= 1)) return false;
  const t = (e2x * qx + e2y * qy + e2z * qz) / det;
  return t >= 0 && t <= 1;
}

/** Squared distance between two triangles; 0 when they cross. */
function triangles(A, i, B, j, out) {
  const P = A.P, Q = B.P;
  const p = [3 * A.T[3 * i], 3 * A.T[3 * i + 1], 3 * A.T[3 * i + 2]], q = [3 * B.T[3 * j], 3 * B.T[3 * j + 1], 3 * B.T[3 * j + 2]];
  let best = Infinity;
  for (let k = 0; k < 3; k++) {
    if (pierces(P, p[k], p[(k + 1) % 3], Q, q[0], q[1], q[2]) || pierces(Q, q[k], q[(k + 1) % 3], P, p[0], p[1], p[2])) return 0;
    for (let m = 0; m < 3; m++) best = Math.min(best, segments(P, p[k], p[(k + 1) % 3], Q, q[m], q[(m + 1) % 3]));
    closest(Q, q[0], q[1], q[2], P[p[k]], P[p[k] + 1], P[p[k] + 2], out);
    best = Math.min(best, (out[0] - P[p[k]]) ** 2 + (out[1] - P[p[k] + 1]) ** 2 + (out[2] - P[p[k] + 2]) ** 2);
    closest(P, p[0], p[1], p[2], Q[q[k]], Q[q[k] + 1], Q[q[k] + 2], out);
    best = Math.min(best, (out[0] - Q[q[k]]) ** 2 + (out[1] - Q[q[k] + 1]) ** 2 + (out[2] - Q[q[k] + 2]) ** 2);
  }
  return best;
}

/**
 * The least distance between two surfaces and the triangle of A it is at. Stops as soon as it is no more than
 * `enough`, and looks no further than `limit`: { distance: Infinity } then means farther apart than that.
 */
export function between(A, B, { enough = 0, limit = Infinity } = {}) {
  const near = (i, j) => {
    let d = 0;
    for (let k = 0; k < 3; k++) {
      const g = Math.max(A.box[6 * i + k] - B.box[6 * j + 3 + k], B.box[6 * j + k] - A.box[6 * i + 3 + k], 0);
      d += g * g;
    }
    return d;
  };
  const stop = enough * enough, out = [0, 0, 0];
  let best = limit * limit, tri = -1;
  const stack = [[0, 0, near(0, 0)]];
  while (stack.length) {
    const [i, j, d] = stack.pop();
    if (d > best || (tri >= 0 && d >= best)) continue;
    const la = A.count[i], lb = B.count[j];
    if (la && lb) {
      for (let x = A.start[i]; x < A.start[i] + la; x++) for (let y = B.start[j]; y < B.start[j] + lb; y++) {
        const t = triangles(A, A.order[x], B, B.order[y], out);
        if (t < best || (tri < 0 && t <= best)) { best = t; tri = A.order[x]; if (best <= stop) return { distance: Math.sqrt(best), triangle: tri }; }
      }
      continue;
    }
    // Split the node that is not a leaf, or the larger of two.
    const span = (N, k) => Math.max(N.box[6 * k + 3] - N.box[6 * k], N.box[6 * k + 4] - N.box[6 * k + 1], N.box[6 * k + 5] - N.box[6 * k + 2]);
    const next = lb || (!la && span(A, i) >= span(B, j)) ? [[A.left[i], j], [A.left[i] + 1, j]] : [[i, B.left[j]], [i, B.left[j] + 1]];
    const [m, n] = next.map(([a, b]) => [a, b, near(a, b)]);
    if (m[2] < n[2]) stack.push(n, m); else stack.push(m, n);
  }
  return { distance: tri < 0 ? Infinity : Math.sqrt(best), triangle: tri };
}
