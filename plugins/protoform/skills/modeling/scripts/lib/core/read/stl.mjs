// STL, binary and ASCII. The format has no unit, no axis and no shared
// vertices; ASCII solids may carry names, and each is a part.
import { MdlError } from "../args.mjs";

const part = (name, body, positions, normals) => ({
  name, path: [name], body, positions: Float64Array.from(positions), triangles: Uint32Array.from({ length: positions.length / 3 }, (_, i) => i),
  vertices: positions.length / 3, uv: null, normals: Float64Array.from(normals), polygons: null, origin: null,
});

export function readStl(bytes) {
  const base = { format: "stl", unit: null, up: null, sharesVertices: false, groups: [] };
  const count = bytes.length >= 84 ? bytes.readUInt32LE(80) : 0, needs = 84 + 50 * count;
  const text = bytes.subarray(0, 5).toString("latin1").toLowerCase() === "solid" && /\bfacet\b/i.test(bytes.subarray(0, 2048).toString("latin1"));
  // Some programs start a binary file with "solid" too, so the length decides before the word does.
  if (!text || needs === bytes.length) return { ...base, named: false, ...binary(bytes, count, needs) };
  return { ...base, ...ascii(bytes) };
}

function binary(bytes, count, needs) {
  if (bytes.length < 84) throw new MdlError(`it is ${bytes.length} bytes, too short for a header`);
  if (!count) throw new MdlError("it holds no triangles");
  if (bytes.length < needs) throw new MdlError(`it says ${count} triangles, which need ${needs} bytes, and holds ${bytes.length}: it is cut short`);
  const positions = new Float64Array(9 * count), normals = new Float64Array(9 * count);
  for (let t = 0; t < count; t++) {
    const o = 84 + 50 * t;
    for (let k = 0; k < 9; k++) { positions[9 * t + k] = bytes.readFloatLE(o + 12 + 4 * k); normals[9 * t + k] = bytes.readFloatLE(o + 4 * (k % 3)); }
  }
  return { parts: [part("(unnamed)", 0, positions, normals)], warnings: bytes.length > needs ? [`${bytes.length - needs} bytes after the last triangle were ignored`] : [] };
}

function ascii(bytes) {
  const parts = [], lines = bytes.toString("utf8").split(/\r\n|\n|\r/);
  let name = null, positions = [], normals = [], normal = null, corners = 0, open = false;
  const numbers = (words, n) => {
    const v = words.slice(0, 3).map(Number);
    if (v.length < 3 || v.some((x) => !Number.isFinite(x))) throw new MdlError(`line ${n + 1} should hold three numbers`);
    return v;
  };
  const close = () => { if (positions.length) parts.push(part(name || `solid ${parts.length + 1}`, parts.length, positions, normals)); positions = []; normals = []; };
  lines.forEach((line, n) => {
    const words = line.trim().split(/\s+/), key = words[0].toLowerCase();
    if (key === "solid") { if (open) throw new MdlError(`line ${n + 1} starts a solid inside another`); open = true; name = line.trim().slice(5).trim(); }
    else if (key === "facet") { normal = numbers(words.slice(2), n); corners = 0; }
    else if (key === "vertex") {
      if (!normal || corners === 3) throw new MdlError(`line ${n + 1} is a vertex outside a triangle`);
      positions.push(...numbers(words.slice(1), n));
      normals.push(...normal);
      corners++;
    } else if (key === "endfacet") { if (corners !== 3) throw new MdlError(`the facet ending on line ${n + 1} has ${corners} vertices`); normal = null; }
    else if (key === "endsolid") { close(); open = false; }
  });
  if (open || normal) throw new MdlError("it ends in the middle of a solid: it is cut short");
  if (!parts.length) throw new MdlError("it holds no triangles");
  return { parts, named: parts.every((p) => !/^solid \d+$/.test(p.name)) };
}
