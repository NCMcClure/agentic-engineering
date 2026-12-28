// glTF 2.0, as a GLB or a .gltf with its buffers beside it or inside it. One
// part for each node that holds a mesh, in world space. Compressed geometry is
// named and left unread. Everything the file says about sizes is checked
// before memory is taken for it, since the file may be broken or hostile.
import fs from "node:fs";
import path from "node:path";
import { MdlError } from "../args.mjs";

const COMPONENT = { 5120: ["readInt8", 1, 127], 5121: ["readUInt8", 1, 255], 5122: ["readInt16LE", 2, 32767], 5123: ["readUInt16LE", 2, 65535], 5125: ["readUInt32LE", 4, 1], 5126: ["readFloatLE", 4, 1] };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
/** Instances of one mesh can multiply a small file into more than memory holds. */
export const TRIANGLE_CAP = 20_000_000;
const MESHOPT = ["EXT_meshopt_compression", "KHR_meshopt_compression"];
const DRACO = "KHR_draco_mesh_compression", INSTANCING = "EXT_mesh_gpu_instancing";
/** Extensions that change no geometry this reader gives numbers for, or that it reads. */
const HARMLESS = /^(KHR_materials_|KHR_texture_|KHR_lights_|EXT_texture_|EXT_lights_|MSFT_texture_|KHR_mesh_quantization$|KHR_xmp|KHR_animation_pointer$|KHR_node_visibility$)/;

const list = (json, key) => {
  if (json[key] === undefined) return [];
  if (!Array.isArray(json[key]) || json[key].some((x) => x === null || typeof x !== "object")) throw new MdlError(`its '${key}' is not a list of objects`);
  return json[key];
};
const pick = (items, i, what) => {
  if (!Number.isInteger(i) || i < 0 || i >= items.length) throw new MdlError(`it names ${what} ${i}, and there are ${items.length}`);
  return items[i];
};
const whole = (v, what, fallback) => {
  const n = v ?? fallback;
  if (!Number.isSafeInteger(n) || n < 0) throw new MdlError(`${what} is ${n}`);
  return n;
};

/** The JSON and the binary chunk of a GLB. */
function unpack(bytes) {
  if (bytes.length < 20) throw new MdlError(`it is ${bytes.length} bytes, too short for a header`);
  if (bytes.readUInt32LE(4) !== 2) throw new MdlError(`it is glTF container version ${bytes.readUInt32LE(4)}; this reads version 2`);
  const total = bytes.readUInt32LE(8);
  if (total > bytes.length) throw new MdlError(`its header says ${total} bytes and it holds ${bytes.length}: it is cut short`);
  let o = 12, json = null, bin = null;
  while (o + 8 <= total) {
    const size = bytes.readUInt32LE(o), type = bytes.readUInt32LE(o + 4);
    if (o + 8 + size > total) throw new MdlError("a chunk runs past the end of the file");
    const data = bytes.subarray(o + 8, o + 8 + size);
    if (type === 0x4e4f534a) json ??= data;
    else if (type === 0x004e4942) bin ??= data;
    o += 8 + size;
  }
  if (!json) throw new MdlError("it has no JSON chunk");
  return { json, bin };
}

/** A buffer named by a URI: inside the file, or a file in the model's own folder and nowhere else. */
function external(uri, file) {
  const data = /^data:[^,]*;base64,/i.exec(uri);
  if (data) return Buffer.from(uri.slice(data[0].length), "base64");
  let name;
  try { name = decodeURIComponent(uri); } catch { throw new MdlError(`its buffer name '${uri}' cannot be decoded`); }
  const home = path.dirname(path.resolve(file)), target = path.resolve(home, name);
  const within = (root, p) => { const rel = path.relative(root, p); return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel); };
  if (/^[a-z][a-z0-9+.-]*:/i.test(name) || /[\\\0]/.test(name) || path.posix.isAbsolute(name) || !within(home, target)) throw new MdlError(`its buffer '${uri}' is outside the model's own folder; it was not opened`);
  try {
    // A link in the folder can still lead out of it, so the real path is held to the same rule.
    if (!within(fs.realpathSync(home), fs.realpathSync(target))) throw new MdlError(`its buffer '${uri}' leads outside the model's own folder; it was not opened`);
    return fs.readFileSync(target);
  } catch (e) {
    if (e instanceof MdlError) throw e;
    throw new MdlError(`its buffer '${uri}' cannot be read beside it (${e.code})`);
  }
}

const multiply = (a, b) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[k * 4 + (i % 4)] * b[(i >> 2) * 4 + k], 0));
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** A node's own matrix, column by column. */
function local(node) {
  const numbers = (key, n) => {
    if (!Array.isArray(node[key]) || node[key].length !== n || !node[key].every(Number.isFinite)) throw new MdlError(`node '${node.name ?? ""}' has a ${key} that is not ${n} numbers`);
    return node[key];
  };
  if (node.matrix) return numbers("matrix", 16);
  const [x, y, z, w] = node.rotation ? numbers("rotation", 4) : [0, 0, 0, 1], s = node.scale ? numbers("scale", 3) : [1, 1, 1], t = node.translation ? numbers("translation", 3) : [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0, ...t, 1,
  ];
}

export function readGltf(bytes, file) {
  const glb = bytes.length >= 4 && bytes.readUInt32LE(0) === 0x46546c67;
  if (!glb && path.extname(file).toLowerCase() === ".glb") throw new MdlError("it does not start with the glTF signature");
  const { json: text, bin } = glb ? unpack(bytes) : { json: bytes, bin: null };
  let json;
  try { json = JSON.parse(text.toString("utf8")); } catch (e) { throw new MdlError(`its JSON does not parse (${e.message})`); }
  if (json === null || typeof json !== "object" || !/^2(\.|$)/.test(String(json.asset?.version ?? ""))) throw new MdlError(`it does not say it is glTF 2 (asset.version is ${json?.asset?.version})`);
  const warnings = [], unreadable = [];
  const [nodes, meshes, accessors, views, buffers, scenes] = ["nodes", "meshes", "accessors", "bufferViews", "buffers", "scenes"].map((k) => list(json, k));
  const required = Array.isArray(json.extensionsRequired) ? json.extensionsRequired : [];
  for (const ext of required) if (!HARMLESS.test(ext) && ![...MESHOPT, DRACO, INSTANCING].includes(ext)) warnings.push(`the file requires the extension ${ext}, which this reader does not know`);

  const loaded = new Map();
  /** A buffer's bytes, or null for one with no data: the stand-in a compressed file leaves. */
  const bufferAt = (i) => {
    if (!loaded.has(i)) {
      const b = pick(buffers, i, "buffer");
      const data = typeof b.uri === "string" ? external(b.uri, file) : glb && i === 0 ? bin : null;
      if (data && data.length < whole(b.byteLength, `buffer ${i}'s byteLength`)) throw new MdlError(`buffer ${i} should hold ${b.byteLength} bytes and holds ${data.length}: it is cut short`);
      loaded.set(i, data);
    }
    return loaded.get(i);
  };
  const packed = (view) => MESHOPT.some((e) => view.extensions?.[e]);
  /** Why an accessor's numbers cannot be read here, or null. */
  const blocked = (i) => {
    const a = pick(accessors, i, "accessor");
    for (const v of [a.bufferView, a.sparse?.indices?.bufferView, a.sparse?.values?.bufferView]) {
      if (v === undefined) continue;
      const view = pick(views, v, "bufferView");
      if (packed(view) && (MESHOPT.some((e) => required.includes(e)) || !bufferAt(view.buffer))) return "its geometry is meshopt-compressed";
      if (!bufferAt(view.buffer)) return `buffer ${view.buffer} holds no data`;
    }
    return null;
  };
  const read = (viewIndex, extra, type, component, count, what) => {
    const view = pick(views, viewIndex, "bufferView"), buffer = bufferAt(view.buffer), width = WIDTH[type];
    const [method, size, full] = COMPONENT[component], stride = whole(view.byteStride, `${what}'s byteStride`, 0) || width * size;
    const start = whole(view.byteOffset, `${what}'s byteOffset`, 0), length = whole(view.byteLength, `${what}'s byteLength`), offset = whole(extra, `${what}'s byteOffset`, 0);
    if (start + length > buffer.length || (count && offset + stride * (count - 1) + width * size > length)) throw new MdlError(`${what} reads past the end of its data: ${count} items do not fit`);
    return { full, at: (i, k) => buffer[method](start + offset + stride * i + size * k) };
  };
  /** An accessor as a flat Float64Array, sparse values put in. */
  const values = (i, type) => {
    const a = pick(accessors, i, "accessor"), what = `accessor ${i}`, count = whole(a.count, `${what}'s count`), width = WIDTH[type];
    if (a.type !== type) throw new MdlError(`${what} is ${a.type} where ${type} is needed`);
    if (!Object.hasOwn(COMPONENT, a.componentType)) throw new MdlError(`${what} has component type ${a.componentType}`);
    if (count > 3 * TRIANGLE_CAP) throw new MdlError(`${what} says ${count} items, more than this checker takes`);
    const fill = (out, source, slot) => { for (let k = 0; k < width; k++) { const v = source.at(slot.from, k); out[slot.to * width + k] = a.normalized ? Math.max(v / source.full, -1) : v; } };
    const source = a.bufferView === undefined ? null : read(a.bufferView, a.byteOffset, type, a.componentType, count, what);
    const out = new Float64Array(count * width);
    if (source) for (let n = 0; n < count; n++) fill(out, source, { from: n, to: n });
    if (a.sparse) {
      const n = whole(a.sparse.count, `${what}'s sparse count`), { indices, values: put } = a.sparse;
      if (![5121, 5123, 5125].includes(indices?.componentType)) throw new MdlError(`${what}'s sparse indices have component type ${indices?.componentType}`);
      const where = read(indices.bufferView, indices.byteOffset, "SCALAR", indices.componentType, n, `${what}'s sparse indices`), from = read(put?.bufferView, put?.byteOffset, type, a.componentType, n, `${what}'s sparse values`);
      for (let k = 0; k < n; k++) {
        const to = where.at(k, 0);
        if (to >= count) throw new MdlError(`${what}'s sparse index ${to} is outside its ${count} items`);
        fill(out, from, { from: k, to });
      }
    }
    return out;
  };

  const built = new Map();
  /** A mesh's primitives joined, in its own space; { why } when it cannot be read. */
  const meshAt = (i) => {
    if (built.has(i)) return built.get(i);
    const mesh = pick(meshes, i, "mesh"), out = { positions: [], triangles: [], uv: [], normals: [], vertices: 0, why: null };
    const seen = new Set();
    let base = 0;
    for (const [n, prim] of list(mesh, "primitives").entries()) {
      const mode = prim.mode ?? 4, attributes = prim.attributes ?? {};
      if (mode < 4) { warnings.push(`mesh '${mesh.name ?? i}' primitive ${n} is points or lines and was left out`); continue; }
      if (mode > 6) throw new MdlError(`mesh ${i} primitive ${n} has mode ${mode}`);
      if (attributes.POSITION === undefined) { warnings.push(`mesh '${mesh.name ?? i}' primitive ${n} has no positions and was left out`); continue; }
      const uses = [attributes.POSITION, attributes.NORMAL, attributes.TEXCOORD_0, prim.indices].filter((x) => x !== undefined);
      const draco = prim.extensions?.[DRACO] && (required.includes(DRACO) || uses.some((x) => pick(accessors, x, "accessor").bufferView === undefined));
      const why = draco ? "its geometry is Draco-compressed" : uses.map(blocked).find(Boolean);
      if (why) { out.why = why; break; }
      const p = values(attributes.POSITION, "VEC3"), count = p.length / 3;
      const normal = attributes.NORMAL === undefined ? null : values(attributes.NORMAL, "VEC3"), uv = attributes.TEXCOORD_0 === undefined ? null : values(attributes.TEXCOORD_0, "VEC2");
      if ((normal && normal.length !== p.length) || (uv && uv.length !== 2 * count)) throw new MdlError(`mesh ${i} primitive ${n} has attributes of different lengths`);
      if (prim.indices !== undefined && ![5121, 5123, 5125].includes(accessors[prim.indices].componentType)) throw new MdlError(`mesh ${i} primitive ${n} has indices of component type ${accessors[prim.indices].componentType}`);
      const index = prim.indices === undefined ? Uint32Array.from({ length: count }, (_, k) => k) : values(prim.indices, "SCALAR");
      for (const v of index) if (v >= count) throw new MdlError(`mesh ${i} primitive ${n} has index ${v}, and ${count} vertices`);
      const corners = mode === 4 ? index : unroll(index, mode);
      if (corners.length % 3) throw new MdlError(`mesh ${i} primitive ${n} has ${corners.length} indices, which do not make triangles`);
      // Primitives may share one vertex list; it is stored once, so it counts once.
      if (!seen.has(attributes.POSITION)) { seen.add(attributes.POSITION); out.vertices += count; }
      out.positions.push(p);
      out.triangles.push(Uint32Array.from(corners, (v) => v + base));
      out.uv.push(uv ? Float64Array.from({ length: 2 * corners.length }, (_, k) => uv[2 * corners[k >> 1] + (k % 2)]) : null);
      out.normals.push(normal ? Float64Array.from({ length: 3 * corners.length }, (_, k) => normal[3 * corners[(k / 3) | 0] + (k % 3)]) : null);
      base += count;
    }
    if (!out.why) for (const key of ["positions", "triangles", "uv", "normals"]) out[key] = out[key].length && out[key].every(Boolean) ? join(out[key]) : null;
    if (mesh.weights?.some?.((w) => w)) warnings.push(`mesh '${mesh.name ?? i}' has morph targets in use; it was measured without them`);
    built.set(i, out);
    return out;
  };

  const scene = scenes.length ? pick(scenes, json.scene ?? 0, "scene").nodes ?? [] : null;
  const children = new Set(nodes.flatMap((n) => n.children ?? []));
  const roots = scene ?? nodes.map((_, i) => i).filter((i) => !children.has(i));
  const parts = [], groups = [], visited = new Set();
  const todo = [...roots].reverse().map((i) => [i, IDENTITY, []]);
  let triangles = 0;
  while (todo.length) {
    const [i, parent, above] = todo.pop(), node = pick(nodes, i, "node");
    if (visited.has(i)) throw new MdlError(`node ${i} is reached twice: its nodes are not a tree`);
    visited.add(i);
    const world = multiply(parent, local(node)), name = node.name ?? (node.mesh === undefined ? `node ${i}` : meshes[node.mesh]?.name ?? `node ${i}`), names = [...above, name];
    for (const c of [...(node.children ?? [])].reverse()) todo.push([c, world, names]);
    if (node.mesh === undefined) { groups.push(name); continue; }
    const mesh = meshAt(node.mesh);
    if (mesh.why || node.extensions?.[INSTANCING]) { unreadable.push({ part: name, why: mesh.why ?? "it is drawn many times by EXT_mesh_gpu_instancing, which this reader does not unroll" }); continue; }
    if (!mesh.triangles) { groups.push(name); continue; }
    triangles += mesh.triangles.length / 3;
    if (triangles > TRIANGLE_CAP) throw new MdlError(`its nodes draw more than ${TRIANGLE_CAP} triangles, more than this checker takes`);
    // A skinned mesh ignores its node's own place, by the specification; it is measured as it was bound.
    if (node.skin !== undefined) warnings.push(`'${name}' is skinned; it was measured in its bind pose`);
    parts.push({ name, path: names, body: `node ${i}`, vertices: mesh.vertices, polygons: null, ...placed(mesh, node.skin === undefined ? world : IDENTITY) });
  }
  if (nodes.length > visited.size && scene) warnings.push(`${nodes.length - visited.size} node(s) are in no part of the scene and were left out`);
  return { format: glb ? "glb" : "gltf", unit: "m", up: "+Y", uvTop: true, sharesVertices: true, named: true, parts, groups, unreadable, warnings };
}

const join = (arrays) => { const out = new arrays[0].constructor(arrays.reduce((n, a) => n + a.length, 0)); let o = 0; for (const a of arrays) { out.set(a, o); o += a.length; } return out; };

/** A strip or a fan as separate triangles, each wound as the specification says. */
function unroll(index, mode) {
  const out = [];
  for (let k = 2; k < index.length; k++) {
    if (mode === 6) out.push(index[k - 1], index[k], index[0]);
    else if (k % 2) out.push(index[k - 1], index[k - 2], index[k]);
    else out.push(index[k - 2], index[k - 1], index[k]);
  }
  return out;
}

/** The mesh moved by a matrix. One that mirrors turns every triangle over, so the winding is put back, as a viewer does. */
function placed(mesh, m) {
  const positions = new Float64Array(mesh.positions.length), det = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
  for (let i = 0; i < positions.length; i += 3) for (let k = 0; k < 3; k++) positions[i + k] = m[k] * mesh.positions[i] + m[4 + k] * mesh.positions[i + 1] + m[8 + k] * mesh.positions[i + 2] + m[12 + k];
  const swap = (a, w) => {
    if (!a || det >= 0) return a;
    const out = a.slice();
    for (let t = 0; t < a.length; t += 3 * w) for (let k = 0; k < w; k++) { out[t + w + k] = a[t + 2 * w + k]; out[t + 2 * w + k] = a[t + w + k]; }
    return out;
  };
  let normals = swap(mesh.normals, 3);
  if (normals) {
    // Normals go by the cofactors, not the matrix, or an uneven scale would tilt them.
    const c = [m[5] * m[10] - m[6] * m[9], m[6] * m[8] - m[4] * m[10], m[4] * m[9] - m[5] * m[8], m[2] * m[9] - m[1] * m[10], m[0] * m[10] - m[2] * m[8], m[1] * m[8] - m[0] * m[9], m[1] * m[6] - m[2] * m[5], m[2] * m[4] - m[0] * m[6], m[0] * m[5] - m[1] * m[4]];
    const s = det < 0 ? -1 : 1, out = new Float64Array(normals.length);
    for (let i = 0; i < out.length; i += 3) for (let k = 0; k < 3; k++) out[i + k] = s * (c[k] * normals[i] + c[3 + k] * normals[i + 1] + c[6 + k] * normals[i + 2]);
    normals = out;
  }
  return { positions, triangles: swap(mesh.triangles, 1), uv: swap(mesh.uv, 2), normals, origin: [m[12], m[13], m[14]] };
}
