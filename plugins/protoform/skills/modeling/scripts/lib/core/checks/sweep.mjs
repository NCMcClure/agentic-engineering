// Can a solid come straight in to where it stands without running through
// another. Both are seen along the path, as pictures on the plane across it: at
// a point where the front of the part lies ahead of the back of the obstacle,
// the part had to go through it. So every pair of a front face and a back face
// is clipped to where that is so, and the pieces together are the blocked
// patch, whole. Nothing is sampled up to here, and an edge that crosses an edge
// with no corner near is a piece like any other. What is left is to say how
// wide the patch is, for a snug fit leaves slivers of no width.
import { Bvh } from "../bvh.mjs";

/** The width is found to this share of itself. */
export const WITHIN = 0.02;
// The patch is measured from a point along this many lines through it. Fewer
// can only make it look wider, by 1% on a strip, never narrower.
const LINES = Array.from({ length: 12 }, (_, i) => [Math.cos(Math.PI * i / 12), Math.sin(Math.PI * i / 12)]);
/** Pieces gathered before a first look at them, and the most that are ever held. */
const FIRST = 60000, MOST = 4000000;
/** Points looked at: past the first a width is reported as at least that, past the second there is no answer. */
const REFINE = 1500, GIVE_UP = 150000;

/** The mesh's points as [across, across, along] for a unit direction, about the middle of the mesh. */
export function alongPath(mesh, u) {
  const k = u.map(Math.abs).indexOf(Math.min(...u.map(Math.abs))), x = [0, 0, 0];
  x[k] = 1;
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const raw = cross(u, x), len = Math.hypot(...raw), e = raw.map((v) => v / len), axes = [e, cross(u, e), u], o = mesh.centre, Q = new Float64Array(mesh.P.length);
  for (let i = 0; i < Q.length; i += 3) for (let j = 0; j < 3; j++) Q[i + j] = axes[j][0] * (mesh.P[i] - o[0]) + axes[j][1] * (mesh.P[i + 1] - o[1]) + axes[j][2] * (mesh.P[i + 2] - o[2]);
  return { Q, T: mesh.T, back: (p) => [0, 1, 2].map((m) => o[m] + axes[0][m] * p[0] + axes[1][m] * p[1] + axes[2][m] * p[2]) };
}

/** Trees over the triangles that face along the path and against it. One seen on edge, narrower than `thin`, has no picture. */
export function sides({ Q, T }, triangles, thin) {
  const ahead = [], behind = [];
  for (const t of triangles) {
    const a = 3 * T[3 * t], b = 3 * T[3 * t + 1], c = 3 * T[3 * t + 2];
    const ux = Q[b] - Q[a], uy = Q[b + 1] - Q[a + 1], vx = Q[c] - Q[a], vy = Q[c + 1] - Q[a + 1], area = ux * vy - uy * vx;
    if (Math.abs(area) <= thin * Math.max(Math.hypot(ux, uy), Math.hypot(vx, vy), Math.hypot(ux - vx, uy - vy))) continue;
    (area > 0 ? ahead : behind).push(t);
  }
  return { ahead: ahead.length ? new Bvh(Q, T, ahead) : null, behind: behind.length ? new Bvh(Q, T, behind) : null };
}

/** The part of a polygon where nx*x + ny*y + c >= 0. */
function clip(poly, nx, ny, c) {
  const out = [];
  for (let i = 0; i < poly.length; i += 2) {
    const j = i + 2 < poly.length ? i + 2 : 0, x = poly[i], y = poly[i + 1], X = poly[j], Y = poly[j + 1], d = nx * x + ny * y + c, D = nx * X + ny * Y + c;
    if (d >= 0) out.push(x, y);
    if ((d > 0 && D < 0) || (d < 0 && D > 0)) out.push(x + (X - x) * d / (d - D), y + (Y - y) * d / (d - D));
  }
  return out;
}
const areaOf = (poly) => { let s = 0; for (let i = 2; i + 3 < poly.length; i += 2) s += (poly[i] - poly[0]) * (poly[i + 3] - poly[1]) - (poly[i + 1] - poly[1]) * (poly[i + 2] - poly[0]); return Math.abs(s) / 2; };

/**
 * Every place where a face of A lies between `low` and `high` further along than a face of B, as triangles in the
 * plane. `more(cap)` goes on until there are `cap` corners or none are left, and says whether it is done.
 */
class Pieces {
  constructor() { this.points = []; this.work = []; }
  add(A, B, low, high) { if (A && B) this.work.push({ A, B, low, high, stack: [0, 0] }); }
  more(cap) {
    for (const w of this.work) while (w.stack.length) { if (this.points.length / 3 >= cap) return false; this.#step(w); }
    return true;
  }
  #step({ A, B, low, high, stack }) {
    const j = stack.pop(), i = stack.pop(), a = A.box, b = B.box, m = 6 * i, n = 6 * j;
    if (a[m] >= b[n + 3] || b[n] >= a[m + 3] || a[m + 1] >= b[n + 4] || b[n + 1] >= a[m + 4] || a[m + 5] - b[n + 2] <= low || a[m + 2] - b[n + 5] >= high) return;
    const la = A.count[i], lb = B.count[j];
    if (la && lb) {
      for (let x = A.start[i]; x < A.start[i] + la; x++) for (let y = B.start[j]; y < B.start[j] + lb; y++) this.#pair(A, A.order[x], B, B.order[y], low, high);
      return;
    }
    const size = (box, k) => (box[k + 3] - box[k]) + (box[k + 4] - box[k + 1]);
    if (lb || (!la && size(a, m) >= size(b, n))) stack.push(A.left[i], j, A.left[i] + 1, j); else stack.push(i, B.left[j], i, B.left[j] + 1);
  }
  #pair(A, s, B, t, low, high) {
    const { P, T } = A, p = [3 * T[3 * s], 3 * T[3 * s + 1], 3 * T[3 * s + 2]], q = [3 * T[3 * t], 3 * T[3 * t + 1], 3 * T[3 * t + 2]];
    // Measured from a corner of A, so that a far one costs no digits.
    const ox = P[p[0]], oy = P[p[0] + 1], bx = P[q[0]] - ox, by = P[q[0] + 1] - oy;
    let poly = [0, 0, P[p[1]] - ox, P[p[1] + 1] - oy, P[p[2]] - ox, P[p[2] + 1] - oy];
    const [ax, ay] = slope(P, p), [cx, cy, turn] = slope(P, q);
    for (let k = 0; k < 3 && poly.length; k++) {
      const u = q[k], v = q[(k + 1) % 3], nx = -(P[v + 1] - P[u + 1]) * turn, ny = (P[v] - P[u]) * turn;
      poly = clip(poly, nx, ny, -(nx * (P[u] - ox) + ny * (P[u + 1] - oy)));
    }
    if (poly.length < 6) return;
    const gx = ax - cx, gy = ay - cy, g = P[p[0] + 2] - P[q[0] + 2] + cx * bx + cy * by;
    poly = clip(poly, gx, gy, g - low);
    if (high < Infinity && poly.length) poly = clip(poly, -gx, -gy, high - g);
    for (let k = 2; k + 3 < poly.length; k += 2) this.points.push(poly[0] + ox, poly[1] + oy, 0, poly[k] + ox, poly[k + 1] + oy, 0, poly[k + 2] + ox, poly[k + 3] + oy, 0);
  }
}

/** How fast a triangle rises along each axis across the path, and which way round its picture runs. */
function slope(P, [a, b, c]) {
  const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], z = ux * vy - uy * vx;
  return [(uz * vy - uy * vz) / z, (ux * vz - uz * vx) / z, z > 0 ? 1 : -1];
}

/** The blocked patch: how far its rim is from a point, and how much of it is in a square. */
class Patch {
  constructor(points, join) {
    const n = points.length / 9;
    this.P = Float64Array.from(points);
    this.tree = new Bvh(this.P, Uint32Array.from({ length: 3 * n }, (_, i) => i));
    this.join = join;
    const { count, start, left, order } = this.tree;
    this.areas = new Float64Array(count.length);
    // A node's children always come after it.
    for (let i = count.length - 1; i >= 0; i--) {
      if (count[i]) for (let k = start[i]; k < start[i] + count[i]; k++) this.areas[i] += areaOf(this.corners(order[k]));
      else if (left[i]) this.areas[i] = this.areas[left[i]] + this.areas[left[i] + 1];
    }
  }
  corners(t) { const { P } = this; return [P[9 * t], P[9 * t + 1], P[9 * t + 3], P[9 * t + 4], P[9 * t + 6], P[9 * t + 7]]; }

  /** How far the patch goes both ways from a point along a line, no further than `reach`; the shorter of the two. 0 off the patch. */
  #line(x, y, dx, dy, reach) {
    const { tree: { box, count, start, left, order }, P, join } = this, spans = [], stack = [0];
    while (stack.length) {
      const i = stack.pop(), b = 6 * i;
      let from = -reach, to = reach;
      for (const [o, d, k] of [[x, dx, 0], [y, dy, 1]]) {
        const lo = box[b + k] - join - o, hi = box[b + 3 + k] + join - o;
        if (Math.abs(d) < 1e-15) { if (lo > 0 || hi < 0) to = -Infinity; continue; }
        from = Math.max(from, Math.min(lo / d, hi / d));
        to = Math.min(to, Math.max(lo / d, hi / d));
      }
      if (from > to) continue;
      if (!count[i]) { stack.push(left[i], left[i] + 1); continue; }
      for (let k = start[i]; k < start[i] + count[i]; k++) {
        // Where the line crosses each side of the triangle, and corners as good as on it.
        let a = Infinity, z = -Infinity;
        const t = 9 * order[k];
        for (let m = 0; m < 3; m++) {
          const p = t + 3 * m, q = t + 3 * ((m + 1) % 3), px = P[p] - x, py = P[p + 1] - y, qx = P[q] - x, qy = P[q + 1] - y, h = px * dy - py * dx, H = qx * dy - qy * dx, s = px * dx + py * dy, S = qx * dx + qy * dy;
          if (Math.abs(h) <= join) { a = Math.min(a, s); z = Math.max(z, s); }
          if ((h > 0 && H < 0) || (h < 0 && H > 0)) { const at = s + (S - s) * h / (h - H); a = Math.min(a, at); z = Math.max(z, at); }
        }
        if (a <= z) spans.push([a - join, z + join]);
      }
    }
    spans.sort((p, q) => p[0] - q[0]);
    let a = 0, z = -Infinity;
    for (const [s, e] of spans) {
      if (s > z) { if (z >= 0) break; a = s; z = e; } else z = Math.max(z, e);
      if (a > 0) return 0;
    }
    return z < 0 || a > 0 ? 0 : Math.max(0, Math.min(-a, z) - join);
  }

  /** The radius of the largest circle about a point that stays in the patch. */
  room(x, y) {
    let r = 1e300;
    for (const [dx, dy] of LINES) { r = Math.min(r, this.#line(x, y, dx, dy, r)); if (!r) break; }
    return r;
  }

  /** Is there as much as `enough` of the patch in a square? Where pieces lie on one another they count twice, which only errs to yes. */
  fills(x, y, h, enough) {
    const { tree: { box, count, start, left, order } } = this, stack = [0];
    let sum = 0;
    while (stack.length) {
      const i = stack.pop(), b = 6 * i;
      if (box[b] > x + h || box[b + 3] < x - h || box[b + 1] > y + h || box[b + 4] < y - h) continue;
      if (box[b] >= x - h && box[b + 3] <= x + h && box[b + 1] >= y - h && box[b + 4] <= y + h) sum += this.areas[i];
      else if (!count[i]) stack.push(left[i], left[i] + 1);
      else for (let k = start[i]; k < start[i] + count[i]; k++) sum += areaOf(clip(clip(clip(clip(this.corners(order[k]), 1, 0, h - x), -1, 0, h + x), 0, 1, h - y), 0, -1, h + y));
      if (sum >= enough) return true;
    }
    return false;
  }

  /**
   * The widest circle in the patch, when it is wider than `over`: { width, x, y, least }; null when none is. Squares are
   * split where a wider one could still have its middle: no further from the rim than the square's own middle is, plus
   * half its diagonal. `least` says the search was cut short and the width can be more; { unsure } that it was cut short
   * with nothing found.
   */
  widest(over) {
    const b = this.tree.box, h0 = Math.max(b[3] - b[0], b[4] - b[1]) / 2, heap = [];
    let best = { width: 0, x: 0, y: 0 }, looked = 0;
    const bar = () => Math.max(over, best.width) * (1 + WITHIN);
    const put = (x, y, h) => {
      const w = bar();
      if (!this.fills(x, y, h + w / 2, Math.PI * w * w / 4 * (1 - 1e-9))) return;
      const r = this.room(x, y), most = 2 * (r + h * Math.SQRT2);
      looked++;
      if (2 * r > best.width) best = { width: 2 * r, x, y };
      if (most <= bar()) return;
      let i = heap.push([most, x, y, h]) - 1;
      for (let p; i && heap[p = (i - 1) >> 1][0] < heap[i][0]; i = p) [heap[p], heap[i]] = [heap[i], heap[p]];
    };
    const take = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let i = 0, c; (c = 2 * i + 1) < heap.length; i = c) { if (c + 1 < heap.length && heap[c + 1][0] > heap[c][0]) c++; if (heap[c][0] <= heap[i][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; }
      }
      return top;
    };
    put((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, h0);
    while (heap.length) {
      const [most, x, y, h] = take();
      if (most <= bar()) break;
      if (best.width > over ? looked > REFINE : looked > GIVE_UP) return best.width > over ? { ...best, least: true } : { unsure: true };
      for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(x + i * h / 2, y + j * h / 2, h / 2);
    }
    return best.width > over ? { ...best, least: false } : null;
  }
}

/** Where a line along the path through (x, y) meets a tree's triangles, as places along the path. */
const heights = (tree, x, y) => { const out = []; tree?.ray(x, y, 0, 0, 0, 1, -Infinity, Infinity, (t) => out.push(t)); return out; };

/**
 * How a part that ends where it stands is blocked by an obstacle, both from sides(). Slips of up to `slack` along the
 * path or across it are let go. `from` is how far back the path begins, null for as far as it takes. Returns null when
 * the way is free, { unsure } when that could not be settled, or { width, least, before, part, obstacle }: the widest
 * circle that fits in the blocked patch, how long before the end the part meets the obstacle there, and the two points
 * that meet, the part's as it stands at the end.
 */
export function blocked(part, obstacle, slack, from = null) {
  const pieces = new Pieces();
  if (from === null) pieces.add(part.ahead, obstacle.behind, slack, Infinity);
  else {
    // The overlap begins on the way, or it ends on the way, going back; one that does neither is there at the end.
    // One that ends no more than the slack short of where the path begins has only touched.
    pieces.add(part.ahead, obstacle.behind, slack, from);
    pieces.add(part.behind, obstacle.ahead, -slack, from - slack);
  }
  let found = null;
  for (let cap = FIRST, done = false; !done; cap *= 8) {
    done = pieces.more(cap);
    if (!pieces.points.length) return null;
    found = new Patch(pieces.points, slack * 1e-5).widest(slack);
    // Blocked is settled by any of the pieces; how wide it is wants the rest, as far as that is quick.
    if (found?.width && (done || cap > FIRST)) { found.least ||= !done; break; }
    if (!done && cap > MOST / 8) return { unsure: true };
  }
  if (!found || found.unsure) return found;
  const { width, least, x, y } = found, end = from ?? Infinity;
  let before = -Infinity, meet = null;
  for (const a of heights(part.ahead, x, y)) for (const b of heights(obstacle.behind, x, y)) if (a - b > before && a - b <= end) { before = a - b; meet = [a, b]; }
  // Already in it where the path begins.
  if (!(before > 0)) { before = end; const a = Math.max(...heights(part.ahead, x, y)); meet = [a, a - end]; }
  return { width, least, before, part: [x, y, meet[0]], obstacle: [x, y, meet[1]] };
}
