// Where a scan stands: the turn, the scale and the shift that take the numbers
// in its file to a working frame of millimetres, Z up, its main flat at z = 0.
// The surface itself is never copied: scan.json holds the placement, and what
// uses the scan reads the scan's own file through it.
//
// A placement is a rotation, one scale above 0 and a shift, and nothing else is
// built or read here. That is why a scan cannot come out mirrored: turning it
// over is a half turn about X, not a change of sign.
import fs from "node:fs";
import path from "node:path";
import { MdlError } from "../core/args.mjs";
import { rng } from "../core/solid.mjs";

export const FRAME_SCHEMA = 1;
export const FRAME_KIND = "scan placement";
export const NOT_MM = "scan units, not mm";
/** How many points of the surface the plane is looked for in, and how many planes are tried on some of them. */
const SAMPLES = 60000, TRIES = 20000, SUBSET = 2000;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crossed = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };

/**
 * Points spread over the surface by area, with the way each faces: { P, N, count }. From a cloud they are its own
 * points, and N is null unless the file states normals. `within` { point, r } takes them from one place only.
 */
function samples({ positions: P, triangles: T, normals }, random, within) {
  const near = within && ((x, y, z) => (x - within.point[0]) ** 2 + (y - within.point[1]) ** 2 + (z - within.point[2]) ** 2 <= within.r ** 2);
  const total = T ? T.length / 3 : P.length / 3, out = { P: [], N: T || normals ? [] : null };
  if (!T) {
    const pool = [];
    for (let i = 0; i < total; i++) if (!near || near(P[3 * i], P[3 * i + 1], P[3 * i + 2])) pool.push(i);
    const n = Math.min(SAMPLES, pool.length);
    for (let i = 0; i < n; i++) {
      const v = 3 * pool[Math.floor((i + random()) * pool.length / n)];
      out.P.push(P[v], P[v + 1], P[v + 2]);
      if (normals) out.N.push(...unit([normals[v] || 0, normals[v + 1] || 0, normals[v + 2] || 1e-9]));
    }
    return { ...out, count: n };
  }
  const upTo = new Float64Array(total), n = [0, 0, 0];
  const face = (t) => {
    const a = 3 * T[3 * t], b = 3 * T[3 * t + 1], c = 3 * T[3 * t + 2];
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    n[0] = uy * vz - uz * vy; n[1] = uz * vx - ux * vz; n[2] = ux * vy - uy * vx;
    return Math.hypot(n[0], n[1], n[2]);
  };
  let sum = 0, used = 0;
  for (let t = 0; t < total; t++) {
    const a = 3 * T[3 * t], b = 3 * T[3 * t + 1], c = 3 * T[3 * t + 2];
    if (!near || near((P[a] + P[b] + P[c]) / 3, (P[a + 1] + P[b + 1] + P[c + 1]) / 3, (P[a + 2] + P[b + 2] + P[c + 2]) / 3)) { sum += face(t); used++; }
    upTo[t] = sum;
  }
  if (!(sum > 0)) return { ...out, count: 0 };
  const count = used < 50 ? used : SAMPLES;
  for (let i = 0, t = 0; i < count; i++) {
    const target = (i + random()) * sum / count;
    while (t < total - 1 && upTo[t] < target) t++;
    const size = face(t), u = Math.sqrt(random()), v = random(), w = [1 - u, u * (1 - v), u * v];
    for (let k = 0; k < 3; k++) out.P.push(w[0] * P[3 * T[3 * t] + k] + w[1] * P[3 * T[3 * t + 1] + k] + w[2] * P[3 * T[3 * t + 2] + k]);
    for (let k = 0; k < 3; k++) out.N.push(size ? n[k] / size : 0);
  }
  return { ...out, count };
}

/** The direction in which a set of points is thinnest: the smallest eigenvector of a symmetric 3 x 3, by Jacobi turns. */
function thinnest(m) {
  const a = m.map((r) => [...r]), v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 30; sweep++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
    if (Math.abs(a[p][q]) < 1e-300) continue;
    const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(theta || 1) / (Math.abs(theta) + Math.hypot(theta, 1)), c = 1 / Math.hypot(t, 1), s = t * c;
    for (let k = 0; k < 3; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const x = v[k][p], y = v[k][q]; v[k][p] = c * x - s * y; v[k][q] = s * x + c * y; }
  }
  const least = [0, 1, 2].reduce((i, j) => (a[j][j] < a[i][i] ? j : i), 0);
  return unit(v.map((r) => r[least]));
}

/** How wide the samples lie, the far 1 percent at each end of each axis left out: a few loose points do not make a scan large. */
function spanOf(P) {
  const span = [0, 1, 2].map((k) => { const v = P.filter((_, i) => i % 3 === k).sort((a, b) => a - b); return v[Math.floor(0.99 * (v.length - 1))] - v[Math.floor(0.01 * (v.length - 1))]; });
  return Math.hypot(...span);
}

const median = (list) => { const v = [...list].sort((a, b) => a - b); return v[v.length >> 1] ?? 0; };

/** The samples within `reach` of a plane: { share, facing (the mean of their normals along the plane's), centre }. */
function onPlane({ P, N, count }, { n, d }, reach) {
  let used = 0, facing = 0;
  const centre = [0, 0, 0];
  for (let i = 0; i < count; i++) {
    const e = n[0] * P[3 * i] + n[1] * P[3 * i + 1] + n[2] * P[3 * i + 2] - d;
    if (Math.abs(e) > reach) continue;
    used++;
    if (N) facing += n[0] * N[3 * i] + n[1] * N[3 * i + 1] + n[2] * N[3 * i + 2];
    for (let k = 0; k < 3; k++) centre[k] += P[3 * i + k];
  }
  return { share: used / count, facing: N ? facing / (used || 1) : null, centre: centre.map((c) => c / (used || 1)) };
}

/**
 * How far the scan's own points lie from a flat, as an rms: the scan's noise. The samples above lie inside triangles,
 * where the noise of three points partly cancels, and it is points that are compared with a part later.
 */
function spread({ positions: P }, { n, d }, reach, near) {
  const step = 3 * Math.max(1, Math.floor(P.length / 3 / (near ? 2e6 : 2e5))), off = [];
  for (let i = 0; i < P.length; i += step) {
    const e = Math.abs(n[0] * P[i] + n[1] * P[i + 1] + n[2] * P[i + 2] - d);
    if (e <= reach && (!near || (P[i] - near.point[0]) ** 2 + (P[i + 1] - near.point[1]) ** 2 + (P[i + 2] - near.point[2]) ** 2 <= near.r ** 2)) off.push(e);
  }
  off.sort((a, b) => a - b);
  let used = off.length;
  for (let round = 0; round < 20 && used; round++) { const most = 3 * 1.4826 * off[used >> 1]; let k = 0; while (k < off.length && off[k] <= most) k++; if (k === used) break; used = k; }
  return Math.sqrt(off.slice(0, used).reduce((s, e) => s + e * e, 0) / (used || 1));
}

/**
 * The main flat of a scan: { n, d, rms, share, facing, centre, how }, in the scan's own units, n.p = d. Planes through
 * three points are tried and the best is fitted by least squares to what lies within three times its own spread.
 */
export function findPlane(scan, { plane = null, near = null } = {}) {
  const random = rng(1), found = samples(scan, random, near), { P, count } = found;
  if (count < 50) throw new MdlError(near ? `only ${count} piece(s) of the surface are near that point; read it off the height map of the placement given with --frame, or give a wider radius as a fourth number; without --frame it is in the scan's own units` : "the scan has too little surface to find a flat in");
  const span = spanOf(P), wide = 0.005 * span;
  if (plane) {
    const reach = Math.max(1e-9 * span, 3 * 1.4826 * median(distances(P, plane).filter((e) => e < wide)));
    return { ...plane, ...onPlane(found, plane, reach), rms: spread(scan, plane, wide, near), how: "given with --plane" };
  }
  const step = Math.max(1, Math.floor(count / SUBSET)), few = [];
  for (let i = 0; i < count; i += step) few.push(P[3 * i], P[3 * i + 1], P[3 * i + 2]);
  const score = (points, { n, d }) => { let s = 0; for (let i = 0; i < points.length; i += 3) { const e = (n[0] * points[i] + n[1] * points[i + 1] + n[2] * points[i + 2] - d) / wide; if (e < 1 && e > -1) s += 1 - e * e; } return s * 3 / points.length; };
  let best = [];
  const pick = () => { const i = 3 * Math.floor(random() * few.length / 3); return [few[i], few[i + 1], few[i + 2]]; };
  for (let i = 0; i < TRIES; i++) {
    const a = pick(), b = pick(), c = pick(), n = crossed(b.map((v, k) => v - a[k]), c.map((v, k) => v - a[k])), size = Math.hypot(...n);
    if (size < 1e-4 * span * span) continue; // three points almost in a line say nothing about a plane
    const p = { n: n.map((v) => v / size) };
    p.d = dot(p.n, a);
    p.score = score(few, p);
    if (best.length < 8 || p.score > best.at(-1).score) best = [...best, p].sort((x, y) => y.score - x.score).slice(0, 8);
  }
  if (!best.length) throw new MdlError("no flat was found: the points lie on a line");
  let { n, d } = best.map((p) => ({ ...p, score: score(P, p) })).sort((x, y) => y.score - x.score)[0], reach = wide;
  for (let round = 0; round < 20; round++) {
    const c = [0, 0, 0], m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], inside = [];
    for (let i = 0; i < count; i++) if (Math.abs(n[0] * P[3 * i] + n[1] * P[3 * i + 1] + n[2] * P[3 * i + 2] - d) <= reach) inside.push(i);
    if (inside.length < 10) break;
    for (const i of inside) for (let k = 0; k < 3; k++) c[k] += P[3 * i + k] / inside.length;
    for (const i of inside) for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) m[k][j] += (P[3 * i + k] - c[k]) * (P[3 * i + j] - c[j]) / inside.length;
    n = thinnest(m);
    d = dot(n, c);
    const next = Math.min(wide, Math.max(1e-9 * span, 3 * 1.4826 * median(distances(P, { n, d }).filter((e) => e <= reach))));
    if (Math.abs(next - reach) < 1e-3 * reach && round > 2) break;
    reach = next;
  }
  return { n, d, ...onPlane(found, { n, d }, reach), rms: spread(scan, { n, d }, wide, near), how: near ? "found near the point given with --near" : "found: the flat with the most surface" };
}
function distances(P, { n, d }) { const out = new Array(P.length / 3); for (let i = 0; i < out.length; i++) out[i] = Math.abs(n[0] * P[3 * i] + n[1] * P[3 * i + 1] + n[2] * P[3 * i + 2] - d); return out; }

// ---- the placement ------------------------------------------------------------------------------

/** { R (three rows), scale, t }: a point p of the scan is at scale * R p + t. */
const turned = (rows, f) => ({ ...f, R: rows.map((r) => [0, 1, 2].map((k) => r[0] * f.R[0][k] + r[1] * f.R[1][k] + r[2] * f.R[2][k])), t: rows.map((r) => dot(r, f.t)) });

/** The scan stood on a plane: its normal up, X along the scan's own axis that lies nearest to it (or a former frame's X), the origin at `centre`. */
export function standOn({ n, d }, up, scale, centre, along = null) {
  const z = n.map((v) => v * up), least = along ?? [0, 1, 2].map((k) => (k === z.reduce((i, v, j) => (Math.abs(v) < Math.abs(z[i]) - 1e-9 ? j : i), 0) ? 1 : 0));
  const x = unit(least.map((v, k) => v - dot(least, z) * z[k])), R = [x, crossed(z, x), z];
  return { R, scale, t: [-scale * dot(x, centre), -scale * dot(R[1], centre), -scale * d * up] };
}
export const flipped = (f) => turned([[1, 0, 0], [0, -1, 0], [0, 0, -1]], f);
export const shifted = (f, [x, y]) => ({ ...f, t: [f.t[0] - x, f.t[1] - y, f.t[2]] });
export const spun = (f, degrees) => { const a = degrees * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return turned([[c, -s, 0], [s, c, 0], [0, 0, 1]], f); };
export const rescaled = (f, scale) => ({ ...f, scale, t: f.t.map((v) => v * scale / f.scale) });

/** A point of the frame in the scan's own numbers. */
export const unplaced = (p, { R, scale, t }) => { const q = p.map((v, k) => (v - t[k]) / scale); return [0, 1, 2].map((k) => R[0][k] * q[0] + R[1][k] * q[1] + R[2][k] * q[2]); };

/** Every point of the scan in the frame, as a new flat array. */
export function placed(P, { R, scale, t }) {
  const out = new Float64Array(P.length), [a, b, c] = R.map((r) => r.map((v) => v * scale));
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i], y = P[i + 1], z = P[i + 2];
    out[i] = a[0] * x + a[1] * y + a[2] * z + t[0];
    out[i + 1] = b[0] * x + b[1] * y + b[2] * z + t[1];
    out[i + 2] = c[0] * x + c[1] * y + c[2] * z + t[2];
  }
  return out;
}

/** scan.json as it is written. */
export function frameDoc({ frame, source, scaleSource, plane, noise, longest = null }) {
  const { R, scale, t } = frame;
  return {
    schema: FRAME_SCHEMA, kind: FRAME_KIND, source, unit: scaleSource === null ? "scan units" : "mm", scale, scaleSource, rotation: R.flat(), translation: t,
    matrix: [...R.flatMap((r, k) => [...r.map((v) => v * scale), t[k]]), 0, 0, 0, 1], plane, noise, longest,
    reads: "a point p of the scan is at scale * rotation * p + translation; the matrix is the same, row by row. noise is the rms of the main flat, in this file's unit; triangles with a side over longest, in the scan's own unit, are left out as fillings",
  };
}

/** Is this parsed JSON a placement this command wrote? */
export const isFrame = (doc) => doc?.schema === FRAME_SCHEMA && doc?.kind === FRAME_KIND;

/** A placement from a file: { frame, source, scaleSource, plane, noise, unit }. One that is mirrored, skewed or not a placement is refused. */
export function readFrame(file) {
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { throw new MdlError(e.code === "ENOENT" ? `no such file: ${file}` : `${file} is not a placement that mdl.mjs scan wrote (${e.code ?? "it is not JSON"})`); }
  if (!isFrame(doc)) throw new MdlError(`${file} is not a placement that mdl.mjs scan wrote`);
  const numbers = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite), bad = (why) => new MdlError(`${file} is a broken placement: ${why}`);
  if (!numbers(doc.rotation, 9) || !numbers(doc.translation, 3) || !(doc.scale > 0) || !Number.isFinite(doc.scale) || !(doc.noise >= 0)) throw bad("its rotation, translation, scale or noise is missing");
  const R = [doc.rotation.slice(0, 3), doc.rotation.slice(3, 6), doc.rotation.slice(6)];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (Math.abs(dot(R[i], R[j]) - (i === j ? 1 : 0)) > 1e-6) throw bad("its rotation is not a rotation");
  if (dot(crossed(R[0], R[1]), R[2]) < 0) throw bad("it mirrors the scan");
  if (doc.unit !== "mm" && doc.unit !== "scan units") throw bad(`its unit is '${doc.unit}'`);
  if (typeof doc.source?.sha256 !== "string") throw bad("it does not say which scan it is for");
  return { frame: { R, scale: doc.scale, t: doc.translation }, source: doc.source, scaleSource: doc.unit === "mm" ? String(doc.scaleSource) : null, plane: doc.plane ?? null, noise: doc.noise, unit: doc.unit, longest: doc.longest > 0 && Number.isFinite(doc.longest) ? doc.longest : null };
}

/** Write scan.json whole. A file of that name which is not a placement is refused, never replaced. */
export function writeFrame(file, doc) {
  if (fs.existsSync(file)) readFrame(file);
  const temp = `${file}.${process.pid}.tmp`;
  try { fs.writeFileSync(temp, JSON.stringify(doc, null, 2) + "\n"); fs.renameSync(temp, file); } catch (e) { fs.rmSync(temp, { force: true }); throw new MdlError(`${path.basename(file)} could not be written: ${e.message}`); }
}
