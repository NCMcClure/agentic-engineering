// What a placed scan says about the thing it shows: the flats that lie level,
// each with its height, and the circles in a cut at one height. Both are read
// from many triangles at once, since a single one is mostly noise.
import { rng } from "../core/solid.mjs";

const cosine = (degrees) => Math.cos(degrees * Math.PI / 180);
/** A surface this close to level counts as level: noise tips a smoothed normal by several degrees. */
export const LEVEL_DEGREES = 20;

/**
 * The main level flats, largest first: [{ z, area, points, rms, faces }]. Areas are as seen from above; a cloud has
 * none and its flats are counted in points. `noise` is the plane's rms and sets how fine the heights are told apart.
 */
export function levelsOf({ positions: P, triangles: T, normals }, noise, { most = 10 } = {}) {
  const V = P.length / 3, items = T ? T.length / 3 : V, z = new Float64Array(items), w = new Float64Array(items), way = new Int8Array(items), limit = cosine(LEVEL_DEGREES);
  if (T) {
    // Each point takes the mean way the faces round it face, and each face the mean of its points, over and over: a scan's
    // triangles are no larger than its noise, so one of them alone can lean anywhere.
    let N = new Float64Array(P.length);
    const up = new Float64Array(items);
    for (let t = 0; t < items; t++) {
      const a = 3 * T[3 * t], b = 3 * T[3 * t + 1], c = 3 * T[3 * t + 2];
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, s = ux * vy - uy * vx;
      for (const i of [a, b, c]) { N[i] += x; N[i + 1] += y; N[i + 2] += s; }
      up[t] = s / 2;
      z[t] = (P[a + 2] + P[b + 2] + P[c + 2]) / 3;
    }
    for (let round = 0; round < 2; round++) {
      const M = new Float64Array(P.length);
      for (let t = 0; t < T.length; t += 3) { const a = 3 * T[t], b = 3 * T[t + 1], c = 3 * T[t + 2]; for (let k = 0; k < 3; k++) { const s = N[a + k] + N[b + k] + N[c + k]; M[a + k] += s; M[b + k] += s; M[c + k] += s; } }
      N = M;
    }
    for (let t = 0; t < items; t++) {
      const a = 3 * T[3 * t], b = 3 * T[3 * t + 1], c = 3 * T[3 * t + 2], x = N[a] + N[b] + N[c], y = N[a + 1] + N[b + 1] + N[c + 1], s = N[a + 2] + N[b + 2] + N[c + 2];
      if (Math.abs(s) >= limit * Math.hypot(x, y, s)) { way[t] = Math.sign(s); w[t] = up[t] * way[t]; } // below 0 where noise folded a triangle over: it takes back what its neighbours count twice
    }
  } else for (let i = 0; i < V; i++) {
    z[i] = P[3 * i + 2];
    const s = normals ? normals[3 * i + 2] / (Math.hypot(normals[3 * i], normals[3 * i + 1], normals[3 * i + 2]) || 1) : 1;
    if (Math.abs(s) >= limit) { way[i] = Math.sign(s); w[i] = 1; }
  }
  const out = [], total = w.reduce((s, x) => s + x, 0);
  for (const side of [1, -1]) {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < items; i++) if (way[i] === side) { if (z[i] < lo) lo = z[i]; if (z[i] > hi) hi = z[i]; }
    if (!(hi >= lo)) continue;
    const bin = Math.max(noise / 2, (hi - lo) / 20000, 1e-9), bins = new Float64Array(Math.ceil((hi - lo) / bin) + 3);
    for (let i = 0; i < items; i++) if (way[i] === side) bins[Math.floor((z[i] - lo) / bin) + 1] += w[i];
    const upTo = new Float64Array(bins.length + 1);
    for (let i = 0; i < bins.length; i++) upTo[i + 1] = upTo[i] + bins[i];
    const sum = (a, b) => upTo[Math.min(bins.length, Math.max(0, b + 1))] - upTo[Math.min(bins.length, Math.max(0, a))];
    // Seven bins are three and a half times the noise across. A flat stands out from the bins on both sides of it; a slope does not.
    const order = [...bins.keys()].sort((a, b) => sum(b - 3, b + 3) - sum(a - 3, a + 3)), taken = [];
    for (const i of order) {
      const here = sum(i - 3, i + 3);
      if (here < 0.003 * total || taken.length >= most) break;
      if (taken.some((j) => Math.abs(i - j) < 10)) continue;
      if (here < 2 * Math.max(sum(i - 13, i - 7), sum(i + 7, i + 13))) continue;
      taken.push(i);
    }
    for (const i of taken) {
      let mid = lo + (i - 0.5) * bin, reach = 4 * bin + 3 * noise, rms = 0, area = 0;
      for (let round = 0; round < 6; round++) {
        let s = 0, squares = 0, n = 0, seen = 0;
        for (let k = 0; k < items; k++) if (way[k] === side && Math.abs(z[k] - mid) <= reach) { const x = Math.abs(w[k]), e = z[k] - mid; s += x * e; squares += x * e * e; n += x; seen += w[k]; }
        if (!n) break;
        area = seen;
        rms = Math.sqrt(Math.max(0, squares / n - (s / n) ** 2));
        mid += s / n;
        reach = Math.max(3 * rms, 1e-9);
      }
      out.push({ z: mid, area: T ? area : null, points: T ? null : area, rms, faces: normals || T ? (side > 0 ? "up" : "down") : "unknown" });
    }
  }
  return out.sort((a, b) => (b.area ?? b.points) - (a.area ?? a.points)).slice(0, most);
}

/** The part of a surface that lies, at least partly, in a window seen from above. */
export function inWindow({ positions: P, triangles: T, normals }, [x0, y0, x1, y1]) {
  const V = P.length / 3, held = new Uint8Array(V);
  for (let i = 0; i < V; i++) if (P[3 * i] >= x0 && P[3 * i] <= x1 && P[3 * i + 1] >= y0 && P[3 * i + 1] <= y1) held[i] = 1;
  if (T) return { positions: P, normals, triangles: T.filter((_, k) => { const t = k - (k % 3); return held[T[t]] || held[T[t + 1]] || held[T[t + 2]]; }) };
  return { positions: P.filter((_, k) => held[(k / 3) | 0]), normals: normals && normals.filter((_, k) => held[(k / 3) | 0]), triangles: null };
}

// ---- a cut at one height ------------------------------------------------------------------------

/**
 * The scan cut at height z: { X, Y, NX, NY, W, chains, segments, slab }. One entry a crossed triangle, in order along
 * each line of the cut; NX, NY is the way the surface faces there and W the length. `segments` holds the ends, four a
 * line, for drawing. From a cloud: the points within `slab` of the height, in one chain of no order.
 */
export function cutAt({ positions: P, triangles: T, normals }, z, slab) {
  const X = [], Y = [], NX = [], NY = [], W = [], segments = [];
  if (!T) {
    for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i + 2] - z) <= slab) { X.push(P[i]); Y.push(P[i + 1]); NX.push(normals?.[i] ?? 0); NY.push(normals?.[i + 1] ?? 0); W.push(1); }
    return { X, Y, NX, NY, W, segments, slab, chains: X.length ? [[0, X.length]] : [], ordered: false };
  }
  const V = P.length / 3, ends = [], raw = [];
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t], b = T[t + 1], c = T[t + 2], ha = P[3 * a + 2] >= z, hb = P[3 * b + 2] >= z, hc = P[3 * c + 2] >= z;
    if (ha === hb && hb === hc) continue;
    // The corner alone on its side, and the two edges that leave it.
    const [o, p, q] = hb === hc ? [a, b, c] : ha === hc ? [b, c, a] : [c, a, b];
    const on = (i) => { const f = (z - P[3 * o + 2]) / (P[3 * i + 2] - P[3 * o + 2]); return [P[3 * o] + f * (P[3 * i] - P[3 * o]), P[3 * o + 1] + f * (P[3 * i + 1] - P[3 * o + 1])]; };
    const [x0, y0] = on(p), [x1, y1] = on(q), length = Math.hypot(x1 - x0, y1 - y0);
    if (!length) continue;
    const ux = P[3 * b] - P[3 * a], uy = P[3 * b + 1] - P[3 * a + 1], uz = P[3 * b + 2] - P[3 * a + 2], vx = P[3 * c] - P[3 * a], vy = P[3 * c + 1] - P[3 * a + 1], vz = P[3 * c + 2] - P[3 * a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, size = Math.hypot(nx, ny) || 1, key = (i) => Math.min(o, i) * V + Math.max(o, i);
    raw.push([(x0 + x1) / 2, (y0 + y1) / 2, nx / size, ny / size, length, x0, y0, x1, y1]);
    ends.push(key(p), key(q));
  }
  const on = new Map();
  ends.forEach((k, i) => { const list = on.get(k); if (list) list.push(i >> 1); else on.set(k, [i >> 1]); });
  const done = new Uint8Array(raw.length), chains = [];
  const walk = (i, side) => { const out = []; for (;;) { const next = on.get(ends[2 * i + side]).find((j) => !done[j]); if (next === undefined) return out; done[next] = 1; out.push(next); side = ends[2 * next] === ends[2 * i + side] ? 1 : 0; i = next; } };
  for (let i = 0; i < raw.length; i++) {
    if (done[i]) continue;
    done[i] = 1;
    const ahead = walk(i, 1), back = walk(i, 0), from = X.length;
    for (const j of [...back.reverse(), i, ...ahead]) { const r = raw[j]; X.push(r[0]); Y.push(r[1]); NX.push(r[2]); NY.push(r[3]); W.push(r[4]); segments.push(r[5], r[6], r[7], r[8]); }
    chains.push([from, X.length]);
  }
  return { X, Y, NX, NY, W, segments, slab: 0, chains, ordered: true };
}

const BINS = 72;
/** Circles are looked for in this many lines of a cut, the longest first. */
const CHAINS = 60;

/**
 * The circles in a cut, best covered first: [{ x, y, diameter, rms, covered, side, points }]. `side` is outer where
 * the surface faces away from the centre (a boss), inner where it faces it (a hole), unknown when nothing says.
 * Circles through three points of one line are tried, and the best is fitted to every point near it; a circle counts
 * when points lie on at least three tenths of it.
 */
export function circlesIn(cut, noise, { least = 0.3, most = 24 } = {}) {
  const { X, Y, NX, NY, W, chains, ordered } = cut, random = rng(1), used = new Uint8Array(X.length), found = [];
  if (!X.length) return found;
  let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (let i = 0; i < X.length; i++) { lo = [Math.min(lo[0], X[i]), Math.min(lo[1], Y[i])]; hi = [Math.max(hi[0], X[i]), Math.max(hi[1], Y[i])]; }
  const span = Math.hypot(hi[0] - lo[0], hi[1] - lo[1]), smallest = Math.max(5 * noise, 0.002 * span);
  const slack = (r) => Math.min(0.12 * r, Math.max(3 * noise, 0.008 * r));
  const faces = (i, c) => { const dx = X[i] - c.x, dy = Y[i] - c.y; return (dx * NX[i] + dy * NY[i]) / (Math.hypot(dx, dy) || 1); };
  /** Which of `list` lie on the circle, and what share of it they cover. */
  const judge = (c, list, tol, step = 1) => {
    const bins = new Uint8Array(BINS);
    let n = 0, off = 0, out = 0, sure = 0;
    for (let k = 0; k < list.length; k += step) {
      const i = list[k], e = Math.hypot(X[i] - c.x, Y[i] - c.y) - c.r;
      if (e > tol || e < -tol) continue;
      const f = faces(i, c);
      if (NX[i] || NY[i]) { if (Math.abs(f) < 0.6) continue; sure++; if (f > 0) out++; }
      n++;
      off += Math.abs(e);
      bins[Math.min(BINS - 1, Math.floor((Math.atan2(Y[i] - c.y, X[i] - c.x) / (2 * Math.PI) + 0.5) * BINS))] = 1;
    }
    const covered = bins.reduce((s, b) => s + b, 0) / BINS, mixed = sure ? Math.min(out, sure - out) / sure : 0;
    return { n, covered, out: sure ? out / sure : null, score: mixed > 0.25 ? 0 : covered * (1 - 0.5 * off / (n || 1) / tol) };
  };
  const through = (i, j, k) => {
    const ax = X[j] - X[i], ay = Y[j] - Y[i], bx = X[k] - X[i], by = Y[k] - Y[i], d = 2 * (ax * by - ay * bx);
    if (!d) return null;
    const a = ax * ax + ay * ay, b = bx * bx + by * by, x = (by * a - ay * b) / d, y = (ax * b - bx * a) / d;
    return { x: X[i] + x, y: Y[i] + y, r: Math.hypot(x, y) };
  };
  const fit = (c, tol) => {
    for (let round = 0; round < 12; round++) {
      // Gauss and Newton on the distance to the circle, each point weighted by the length it stands for.
      const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], v = [0, 0, 0];
      let n = 0, squares = 0, weight = 0;
      for (let i = 0; i < X.length; i++) {
        const dx = X[i] - c.x, dy = Y[i] - c.y, l = Math.hypot(dx, dy), e = l - c.r;
        if (used[i] || !l || Math.abs(e) > tol || ((NX[i] || NY[i]) && Math.abs(faces(i, c)) < 0.6)) continue;
        const row = [dx / l, dy / l, 1];
        for (let a = 0; a < 3; a++) { v[a] += W[i] * row[a] * e; for (let b = 0; b < 3; b++) m[a][b] += W[i] * row[a] * row[b]; }
        n++; squares += W[i] * e * e; weight += W[i];
      }
      if (n < 6) return null;
      const s = solve3(m, v);
      if (!s) return null;
      c = { x: c.x + s[0], y: c.y + s[1], r: c.r + s[2], rms: Math.sqrt(squares / weight), n };
      if (!(c.r > 0)) return null;
      tol = Math.min(tol, Math.max(3 * c.rms, 0.004 * c.r));
    }
    return { ...c, tol };
  };
  const everything = [...X.keys()], lengths = chains.map(([a, b]) => { let s = 0; for (let i = a; i < b; i++) s += W[i]; return s; });
  for (const at of [...chains.keys()].sort((a, b) => lengths[b] - lengths[a]).slice(0, CHAINS)) for (let round = 0; round < 8 && found.length < most; round++) {
    const list = [];
    for (let i = chains[at][0]; i < chains[at][1]; i++) if (!used[i]) list.push(i);
    if (list.length < 10) break;
    const step = Math.max(1, Math.floor(list.length / 1200)), tries = ordered ? 600 : 6000;
    let best = { score: 0 };
    for (let k = 0; k < tries; k++) {
      // Three points within a stretch of any length, so a small arc on a long outline is met as often as the whole.
      const i = Math.floor(random() * list.length);
      let j, l;
      if (ordered) { const w = Math.exp(Math.log(6) + random() * Math.log(list.length / 6)); j = Math.floor(i + w / 2) % list.length; l = Math.floor(i + w) % list.length; } else {
        const w = span * Math.exp(-4 * random()), close = () => { for (let g = 0; g < 40; g++) { const q = Math.floor(random() * list.length); if (Math.hypot(X[list[q]] - X[list[i]], Y[list[q]] - Y[list[i]]) < w) return q; } return i; };
        j = close(); l = close();
      }
      const c = through(list[i], list[j], list[l]);
      if (!c || c.r < smallest || c.r > span) continue;
      const q = judge(c, list, slack(c.r), step);
      if (q.score > best.score) best = { ...c, ...q };
    }
    if (best.score < 0.2) break;
    const c = fit(best, slack(best.r));
    if (!c || c.r < smallest || c.r > span) break;
    const q = judge(c, everything.filter((i) => !used[i]), Math.max(c.tol, slack(c.r) / 2));
    if (q.covered < least || q.n < 12 || c.rms > Math.max(2 * noise, 0.02 * c.r)) break;
    for (const i of everything) if (Math.abs(Math.hypot(X[i] - c.x, Y[i] - c.y) - c.r) <= 1.5 * slack(c.r)) used[i] = 1;
    found.push({ x: c.x, y: c.y, diameter: 2 * c.r, rms: c.rms, covered: q.covered, side: q.out === null ? "unknown" : q.out > 0.5 ? "outer" : "inner", points: q.n });
  }
  return found.sort((a, b) => b.covered * Math.sqrt(b.diameter) - a.covered * Math.sqrt(a.diameter));
}

/** m x = v for a 3 x 3, by Cramer; null when it has no one answer. */
function solve3(m, v) {
  const det = (a) => a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]), d = det(m);
  if (Math.abs(d) < 1e-12 * Math.max(...m.flat().map(Math.abs)) ** 3) return null;
  return [0, 1, 2].map((k) => det(m.map((r, i) => r.map((x, j) => (j === k ? v[i] : x)))) / d);
}
