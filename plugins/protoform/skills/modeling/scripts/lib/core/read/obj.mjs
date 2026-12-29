// OBJ: the one mesh format here that keeps polygons, so the only one quad
// share and vertex valence can be read from. No unit and no axis. An object
// (o) is a part; in a file with none, a group (g) is.
import { MdlError } from "../args.mjs";
import { UnionFind } from "../mesh.mjs";

export function readObj(bytes) {
  if (bytes.includes(0)) throw new MdlError("it is not text");
  const v = [], vt = [], vn = [], faces = [];
  let object = null, group = null, objects = false, groups = false, lines = 0;
  const text = bytes.toString("utf8").replace(/\\\r?\n/g, " ");
  const numbers = (words, need, n) => {
    const out = words.slice(0, need).map(Number);
    if (out.length < need || out.some((x) => !Number.isFinite(x))) throw new MdlError(`line ${n} should hold ${need} numbers`);
    return out;
  };
  for (const line of text.split(/\r\n|\n|\r/)) {
    lines++;
    const words = line.trim().split(/\s+/), key = words.shift();
    if (key === "v") v.push(...numbers(words, 3, lines));
    else if (key === "vt") vt.push(...numbers([...words, "0"], 2, lines));
    else if (key === "vn") vn.push(...numbers(words, 3, lines));
    else if (key === "o") { object = words.join(" "); objects = true; }
    else if (key === "g") { group = words.join(" "); groups = true; }
    else if (key === "f") {
      const index = (raw, total, what) => {
        if (raw === undefined || raw === "") return -1;
        const i = Number(raw), at = i < 0 ? total + i : i - 1;
        if (!Number.isInteger(i) || i === 0 || at < 0 || at >= total) throw new MdlError(`line ${lines} names ${what} ${raw}, and there are ${total}`);
        return at;
      };
      const corners = words.map((w) => { const [a, b, c] = w.split("/"); return [index(a, v.length / 3, "vertex"), index(b, vt.length / 2, "texture point"), index(c, vn.length / 3, "normal")]; });
      if (corners.length < 3 || corners.some((c) => c[0] < 0)) throw new MdlError(`line ${lines} is a face with fewer than three vertices`);
      faces.push({ corners, object, group });
    }
  }
  if (!faces.length) throw new MdlError("it holds no faces");
  const nameOf = (f) => (objects ? f.object : groups ? f.group : null) ?? "(unnamed)";
  const byName = new Map();
  for (const f of faces) { if (!byName.has(nameOf(f))) byName.set(nameOf(f), []); byName.get(nameOf(f)).push(f); }
  // Groups can cut one closed surface into pieces: two that share a vertex are one body, so the seam is not an opening.
  const names = [...byName.keys()], bodies = new UnionFind(names.length);
  if (!objects) {
    const owner = new Map();
    names.forEach((name, i) => { for (const f of byName.get(name)) for (const c of f.corners) { if (owner.has(c[0])) bodies.join(owner.get(c[0]), i); else owner.set(c[0], i); } });
  }
  const parts = names.map((name, i) => {
    const local = new Map(), positions = [], triangles = [], uv = [], normals = [], starts = [0], polygon = [], tuples = new Set();
    let hasUv = true, hasNormals = true;
    for (const { corners } of byName.get(name)) {
      const ids = corners.map((c) => {
        tuples.add(c.join("/"));
        if (!local.has(c[0])) { local.set(c[0], positions.length / 3); positions.push(v[3 * c[0]], v[3 * c[0] + 1], v[3 * c[0] + 2]); }
        if (c[1] < 0) hasUv = false;
        if (c[2] < 0) hasNormals = false;
        return local.get(c[0]);
      });
      polygon.push(...ids);
      starts.push(polygon.length);
      for (const tri of cut(ids.map((id) => positions.slice(3 * id, 3 * id + 3)))) for (const k of tri) {
        triangles.push(ids[k]);
        uv.push(...(corners[k][1] < 0 ? [0, 0] : vt.slice(2 * corners[k][1], 2 * corners[k][1] + 2)));
        normals.push(...(corners[k][2] < 0 ? [0, 0, 0] : vn.slice(3 * corners[k][2], 3 * corners[k][2] + 3)));
      }
    }
    return {
      name, path: [name], body: bodies.find(i), positions: Float64Array.from(positions), triangles: Uint32Array.from(triangles), vertices: tuples.size,
      uv: hasUv ? Float64Array.from(uv) : null, normals: hasNormals ? Float64Array.from(normals) : null, polygons: { starts: Uint32Array.from(starts), corners: Uint32Array.from(polygon) }, origin: null,
    };
  });
  return { format: "obj", unit: null, up: null, uvTop: false, sharesVertices: true, named: objects || groups, groups: [], parts };
}

/** Cut a polygon into triangles by clipping ears, so a concave one keeps its shape; a fan would fold it. */
export function cut(points) {
  const n = points.length;
  if (n === 3) return [[0, 1, 2]];
  const normal = [0, 0, 0];
  points.forEach((p, i) => { const q = points[(i + 1) % n]; for (let k = 0; k < 3; k++) normal[k] += (p[(k + 1) % 3] - q[(k + 1) % 3]) * (p[(k + 2) % 3] + q[(k + 2) % 3]); });
  const drop = normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs))), a = (drop + 1) % 3, b = (drop + 2) % 3, s = normal[drop] < 0 ? -1 : 1;
  const side = (i, j, k) => s * ((points[j][a] - points[i][a]) * (points[k][b] - points[i][b]) - (points[j][b] - points[i][b]) * (points[k][a] - points[i][a]));
  const left = points.map((_, i) => i), out = [];
  while (left.length > 3) {
    let ear = left.findIndex((j, x) => {
      const i = left[(x + left.length - 1) % left.length], k = left[(x + 1) % left.length];
      return side(i, j, k) > 0 && !left.some((m) => m !== i && m !== j && m !== k && side(i, j, m) >= 0 && side(j, k, m) >= 0 && side(k, i, m) >= 0);
    });
    if (ear < 0) ear = 1; // no ear in a flat or self-crossing outline: take one and go on
    out.push([left[(ear + left.length - 1) % left.length], left[ear], left[(ear + 1) % left.length]]);
    left.splice(ear, 1);
  }
  return [...out, left];
}
