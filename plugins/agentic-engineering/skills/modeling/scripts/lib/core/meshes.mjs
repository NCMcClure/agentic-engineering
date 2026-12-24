// Writers for a tool that can only hand over triangles: a GLB with named
// parts, and an STL. The GLB is always metres and +Y up, which is what the
// format says it is; the caller says what its numbers are in and the writer
// turns them. Both return a Buffer and touch no disk.
import { MdlError } from "./args.mjs";
import { mmPer } from "./units.mjs";

function turn(from, to) {
  for (const up of [from, to]) if (up !== "+Y" && up !== "+Z") throw new MdlError(`the mesh writers take +Y or +Z up, got '${up}'`);
  if (from === to) return (x, y, z) => [x, y, z];
  return from === "+Z" ? (x, y, z) => [x, z, -y] : (x, y, z) => [x, -z, y];
}

/** Hold the parts to their shape; an index past the end or a NaN would only show as a broken file later. */
function checked(parts) {
  if (!Array.isArray(parts) || !parts.length) throw new MdlError("there are no parts to write");
  return parts.map((p, i) => {
    const who = `part ${i} ('${p?.name ?? ""}')`;
    if (typeof p?.name !== "string" || !p.name.trim()) throw new MdlError(`part ${i} has no name`);
    const count = (p.positions?.length ?? 0) / 3;
    if (!count || !Number.isInteger(count)) throw new MdlError(`${who}: positions must be x,y,z for each vertex`);
    for (const v of p.positions) if (!Number.isFinite(v)) throw new MdlError(`${who}: a position is not a finite number`);
    if (p.normals && p.normals.length !== p.positions.length) throw new MdlError(`${who}: ${p.normals.length} normal values for ${p.positions.length} position values`);
    const indices = p.indices ?? Uint32Array.from({ length: count }, (_, k) => k);
    if (!indices.length || indices.length % 3) throw new MdlError(`${who}: ${indices.length} indices do not make triangles`);
    for (const v of indices) if (!Number.isInteger(v) || v < 0 || v >= count) throw new MdlError(`${who}: index ${v} is outside its ${count} vertices`);
    return { name: p.name, positions: p.positions, normals: p.normals ?? null, indices, count };
  });
}

/** parts [{ name, positions, indices?, normals? }] to a GLB, one named node a part. */
export function writeGlb(parts, { unit, up }) {
  const scale = mmPer(unit, "the parts' unit") / 1000, to = turn(up, "+Y"), chunks = [], json = {
    asset: { version: "2.0", generator: "agentic-engineering modeling" }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], buffers: [{ byteLength: 0 }], bufferViews: [], accessors: [],
  };
  let bytes = 0;
  const add = (array, type, target, more = {}) => {
    const data = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    json.bufferViews.push({ buffer: 0, byteOffset: bytes, byteLength: data.length, target });
    json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType: array instanceof Uint32Array ? 5125 : 5126, count: array.length / (type === "VEC3" ? 3 : 1), type, ...more });
    chunks.push(data);
    bytes += data.length;
    return json.accessors.length - 1;
  };
  for (const p of checked(parts)) {
    const vectors = (from, k) => {
      const out = new Float32Array(from.length);
      for (let i = 0; i < from.length; i += 3) out.set(to(from[i] * k, from[i + 1] * k, from[i + 2] * k), i);
      return out;
    };
    const positions = vectors(p.positions, scale), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    positions.forEach((v, i) => { min[i % 3] = Math.min(min[i % 3], v); max[i % 3] = Math.max(max[i % 3], v); });
    const attributes = { POSITION: add(positions, "VEC3", 34962, { min, max }) };
    if (p.normals) attributes.NORMAL = add(vectors(p.normals, 1), "VEC3", 34962);
    json.meshes.push({ name: p.name, primitives: [{ attributes, indices: add(Uint32Array.from(p.indices), "SCALAR", 34963), mode: 4 }] });
    json.nodes.push({ name: p.name, mesh: json.meshes.length - 1 });
    json.scenes[0].nodes.push(json.nodes.length - 1);
  }
  json.buffers[0].byteLength = bytes;
  return packGlb(json, Buffer.concat(chunks));
}

/** A glTF document and its one buffer as a GLB container. */
export function packGlb(json, bin = null) {
  const pad = (b, fill) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
  const chunk = (type, data) => { const h = Buffer.alloc(8); h.writeUInt32LE(data.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, data]); };
  const body = [chunk(0x4e4f534a, pad(Buffer.from(JSON.stringify(json)), 0x20))];
  if (bin) body.push(chunk(0x004e4942, pad(bin, 0)));
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + body.reduce((n, b) => n + b.length, 0), 8);
  return Buffer.concat([head, ...body]);
}

/**
 * The same parts to an STL, in `toUnit` with `toUp` up: millimetres and Z up unless said, which is what a slicer takes
 * an STL to be. The binary form holds no names; `ascii` writes one named solid a part.
 */
export function writeStl(parts, { unit, up, toUnit = "mm", toUp = "+Z", ascii = false }) {
  const scale = mmPer(unit, "the parts' unit") / mmPer(toUnit, "the file's unit"), to = turn(up, toUp), list = checked(parts), out = [];
  const total = list.reduce((n, p) => n + p.indices.length / 3, 0), data = ascii ? null : Buffer.alloc(84 + 50 * total);
  data?.write("binary STL, agentic-engineering modeling");
  data?.writeUInt32LE(total, 80);
  let o = 84;
  for (const p of list) {
    const name = p.name.replace(/\s+/g, " ").trim();
    out.push(`solid ${name}`);
    for (let i = 0; i < p.indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => { const v = 3 * p.indices[i + k]; return to(p.positions[v] * scale, p.positions[v + 1] * scale, p.positions[v + 2] * scale); });
      const u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], len = Math.hypot(...n) || 1;
      const rows = [n.map((v) => v / len), a, b, c];
      if (ascii) out.push(`facet normal ${rows[0].map(Math.fround).join(" ")}`, " outer loop", ...rows.slice(1).map((r) => `  vertex ${r.map(Math.fround).join(" ")}`), " endloop", "endfacet");
      else { for (const r of rows) for (const v of r) { data.writeFloatLE(v, o); o += 4; } o += 2; }
    }
    out.push(`endsolid ${name}`);
  }
  return data ?? Buffer.from(out.join("\n") + "\n");
}
