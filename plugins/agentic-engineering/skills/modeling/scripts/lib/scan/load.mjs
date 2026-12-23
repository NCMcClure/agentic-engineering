// A scan as flat arrays, in the numbers the file holds: its unit, tilt and
// origin mean nothing until `scan` has placed it. None of what a model needs
// (parts, corners, polygons) is built, which at three million triangles counts.
import { MdlError } from "../core/args.mjs";
import { weld, weldTolerance } from "../core/mesh.mjs";
import { plyArrays } from "../core/read/ply.mjs";
import { readRaw } from "../core/read/model.mjs";
import { sha256 } from "../core/result.mjs";

// A photogrammetry tool closes what it never saw with a few huge flat triangles: on two real scans of three million, 0.2
// percent of the triangles held 75 percent of the surface, and one such sheet was the largest and flattest of them all.
/** A triangle this many times longer than the middle one is such a filling, when no more than this share of them are and there are enough to tell. */
const FILL_TIMES = 20, FILL_SHARE = 0.01, FILL_LEAST = 5000;

/** Leave out the triangles longer than `longest`, or than what the scan itself says when that is "auto": { triangles, longest, left, share }. */
function withoutFills(P, T, longest) {
  const n = T.length / 3, long = new Float64Array(n), side = (a, b) => Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]);
  for (let t = 0; t < n; t++) { const a = 3 * T[3 * t], b = 3 * T[3 * t + 1], c = 3 * T[3 * t + 2]; long[t] = Math.max(side(a, b), side(b, c), side(c, a)); }
  if (longest === "auto") {
    if (n < FILL_LEAST) return { triangles: T, longest: null, left: 0 };
    longest = FILL_TIMES * Float64Array.from(long).sort()[n >> 1];
    if (!(longest > 0) || long.reduce((s, l) => s + (l > longest), 0) > FILL_SHARE * n) return { triangles: T, longest: null, left: 0 };
  }
  let kept = 0, all = 0, gone = 0;
  const out = new T.constructor(T.length);
  for (let t = 0; t < n; t++) {
    const [a, b, c] = [3 * T[3 * t], 3 * T[3 * t + 1], 3 * T[3 * t + 2]], u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), v = [0, 1, 2].map((k) => P[c + k] - P[a + k]);
    const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
    all += area;
    if (long[t] > longest) { gone += area; continue; }
    for (let k = 0; k < 3; k++) out[3 * kept + k] = T[3 * t + k];
    kept++;
  }
  if (!kept) throw new MdlError("every triangle of the scan is longer than the placement allows; place it again with --keep-fills");
  return { triangles: kept === n ? T : out.slice(0, 3 * kept), longest, left: n - kept, share: gone / all };
}

/**
 * { positions, normals, triangles, format, sha256, longest, warnings }. `triangles` is null for a point cloud; `normals`,
 * one a point, only when the file states them. `longest`: "auto" to find and leave out the sheets a scanner fills
 * gaps with, null to keep every triangle, a number (in the scan's units) to leave out the longer ones.
 */
export function loadScan(file, { longest = null } = {}) {
  const { ext, bytes, raw } = readRaw(file, { ".ply": (b) => plyArrays(b) }), warnings = [...(raw.warnings ?? [])];
  let { positions, normals = null, triangles } = ext === ".ply" ? raw : joined(raw, file);
  let bad = 0;
  for (let i = 0; i < positions.length; i += 3) if (!Number.isFinite(positions[i] + positions[i + 1] + positions[i + 2])) bad++;
  if (bad && (triangles || 3 * bad === positions.length)) throw new MdlError(`${file} has ${bad} point(s) whose position is not a finite number`);
  if (bad) {
    // A depth camera's cloud marks a pixel it saw nothing in this way.
    const keep = (a) => { const out = new a.constructor(positions.length - 3 * bad); let o = 0; for (let i = 0; i < positions.length; i += 3) if (Number.isFinite(positions[i] + positions[i + 1] + positions[i + 2])) { out[o++] = a[i]; out[o++] = a[i + 1]; out[o++] = a[i + 2]; } return out; };
    [normals, positions] = [normals && keep(normals), keep(positions)];
    warnings.push(`${bad} point(s) had no finite position and were left out`);
  }
  if (triangles && longest !== null) {
    const found = withoutFills(positions, triangles, longest);
    ({ triangles, longest } = found);
    if (found.left) warnings.push(`${found.left} triangle(s), with ${(100 * found.share).toFixed(0)}% of the surface, are over ${FILL_TIMES} times longer than the middle one: sheets the scanner closed gaps with, not the object. They were left out; mdl.mjs scan --keep-fills keeps them`);
  } else longest = null;
  if (triangles) {
    // A point no triangle uses is no surface: a cleaned-up scan can keep thousands where something was cut away.
    const to = new Int32Array(positions.length / 3).fill(-1);
    let n = 0;
    for (const v of triangles) if (to[v] < 0) to[v] = 0;
    for (let i = 0; i < to.length; i++) if (!to[i]) { positions.copyWithin(3 * n, 3 * i, 3 * i + 3); normals?.copyWithin(3 * n, 3 * i, 3 * i + 3); to[i] = n++; }
    if (n < to.length) {
      warnings.push(`${to.length - n} point(s) are in no triangle and were left out`);
      [positions, normals, triangles] = [positions.slice(0, 3 * n), normals && normals.slice(0, 3 * n), triangles.map((v) => to[v])];
    }
  }
  if (positions.length < 9) throw new MdlError(`${file} holds ${positions.length / 3} point(s), too few to be a scan`);
  return { positions, normals, triangles, format: raw.format ?? "ply", sha256: sha256(bytes), longest, warnings };
}

/** A model's parts as one surface, with the points an STL or a texture seam repeats joined again. */
function joined(raw, file) {
  if (raw.unreadable?.length) throw new MdlError(`${file}: '${raw.unreadable[0].part}' cannot be read: ${raw.unreadable[0].why}`);
  if (!raw.parts.length) throw new MdlError(`${file} holds no triangles`);
  const points = raw.parts.reduce((n, p) => n + p.positions.length, 0), corners = raw.parts.reduce((n, p) => n + p.triangles.length, 0);
  const all = new Float64Array(points), triangles = new Uint32Array(corners);
  let v = 0, c = 0;
  for (const p of raw.parts) {
    all.set(p.positions, v);
    for (let k = 0; k < p.triangles.length; k++) triangles[c + k] = p.triangles[k] + v / 3;
    v += p.positions.length;
    c += p.triangles.length;
  }
  if (all.some((x) => !Number.isFinite(x))) throw new MdlError(`${file} has a point whose position is not a finite number`);
  const { map, points: positions } = weld(all, new Uint8Array(points / 3), weldTolerance(all));
  for (let k = 0; k < corners; k++) triangles[k] = map[triangles[k]];
  return { positions, triangles };
}
