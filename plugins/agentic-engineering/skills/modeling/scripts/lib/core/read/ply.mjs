// PLY, ascii and both binary orders: what a photogrammetry tool writes. No unit
// and no axis. A file may hold points alone. A header can claim any count, so
// each is held to the bytes that are there before memory is taken for it, and
// a value nobody asked for is stepped over whatever its type.
import { MdlError } from "../args.mjs";
import { TRIANGLE_CAP } from "./gltf.mjs";
import { cut } from "./obj.mjs";

const I8 = 0, U8 = 1, I16 = 2, U16 = 3, I32 = 4, U32 = 5, F32 = 6, F64 = 7;
const SIZE = [1, 1, 2, 2, 4, 4, 4, 8];
const TYPES = { char: I8, int8: I8, uchar: U8, uint8: U8, short: I16, int16: I16, ushort: U16, uint16: U16, int: I32, int32: I32, uint: U32, uint32: U32, float: F32, float32: F32, double: F64, float64: F64 };
const HEADER_CAP = 1 << 20;
/** Cutting a polygon into triangles is slow for a very large one, and a broken file can hold thousands. */
const CORNER_CAP = 1024;

const quoted = (s) => `'${s.slice(0, 40)}'`;

/** { ascii, little, elements: [{ name, count, props: [{ name, type, list }] }], end }. */
function header(bytes) {
  if (bytes.subarray(0, 3).toString("latin1") !== "ply" || ![10, 13].includes(bytes[3])) throw new MdlError("it does not start with the word ply on a line of its own");
  const eol = bytes[3] === 10 ? "\n" : bytes[4] === 10 ? "\r\n" : "\r";
  const text = bytes.subarray(0, HEADER_CAP).toString("latin1"), elements = [];
  let at = 3 + eol.length, form = null;
  for (;;) {
    const stop = text.indexOf(eol, at);
    if (stop < 0) throw new MdlError("its header has no end_header line");
    const words = text.slice(at, stop).trim().split(/\s+/), key = words[0];
    at = stop + eol.length;
    if (key === "end_header") break;
    if (key === "format") {
      form = words[1];
      if (!["ascii", "binary_little_endian", "binary_big_endian"].includes(form) || words[2] !== "1.0") throw new MdlError(`its format line says ${quoted(words.slice(1).join(" "))}; this reads ascii, binary_little_endian and binary_big_endian 1.0`);
    } else if (key === "element") {
      const count = /^\d+$/.test(words[2] ?? "") ? Number(words[2]) : NaN;
      if (!words[1] || !Number.isSafeInteger(count)) throw new MdlError(`its header counts ${quoted(words.slice(1).join(" "))}, which is not a name and a whole number`);
      elements.push({ name: words[1], count, props: [] });
    } else if (key === "property") {
      if (!elements.length) throw new MdlError("its header has a property before any element");
      const isList = words[1] === "list", types = isList ? words.slice(2, 4) : words.slice(1, 2), name = words[isList ? 4 : 2];
      for (const type of types) if (!Object.hasOwn(TYPES, type)) throw new MdlError(`its header has a property of type ${quoted(type)}`);
      if (!name || (isList && TYPES[types[0]] >= F32)) throw new MdlError(`its header has a property line that cannot be read: ${quoted(words.join(" "))}`);
      elements.at(-1).props.push({ name, type: TYPES[types.at(-1)], list: isList ? TYPES[types[0]] : null });
    } else if (!["comment", "obj_info", ""].includes(key)) throw new MdlError(`its header has a line that starts with ${quoted(key)}`);
  }
  if (!form) throw new MdlError("its header has no format line");
  return { ascii: form === "ascii", little: form === "binary_little_endian", elements, end: at };
}

const short = (what) => new MdlError(`it ends in the middle of its ${what}: it is cut short`);

/** The next value of a type, from binary data. */
function binary(bytes, start, little) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), end = bytes.length;
  let o = start;
  return {
    left: () => end - o,
    skip: (n, what) => { if (n > end - o) throw short(what); o += n; },
    next: (type, what) => {
      const p = o;
      if ((o += SIZE[type]) > end) throw short(what);
      switch (type) {
        case I8: return view.getInt8(p);
        case U8: return bytes[p];
        case I16: return view.getInt16(p, little);
        case U16: return view.getUint16(p, little);
        case I32: return view.getInt32(p, little);
        case U32: return view.getUint32(p, little);
        case F32: return view.getFloat32(p, little);
        default: return view.getFloat64(p, little);
      }
    },
  };
}

const TENS = Array.from({ length: 23 }, (_, i) => 10 ** i);

/**
 * The next number, from text. Up to 15 digits and a small power of ten are worked out here, which is exact; anything
 * longer goes to Number(), which is slow only because it needs a string.
 */
function text(bytes, start) {
  const end = bytes.length;
  let o = start;
  const next = (type, what) => {
    while (o < end && bytes[o] <= 32) o++;
    if (o >= end) throw short(what);
    const from = o;
    let c = bytes[o], minus = false, m = 0, digits = 0, seen = 0, scale = 0, plain = true;
    if (c === 45 || c === 43) { minus = c === 45; c = bytes[++o]; }
    for (; o < end && (c = bytes[o]) >= 48 && c <= 57; o++, seen++) { m = 10 * m + c - 48; if (m) digits++; }
    if (c === 46 && o < end) for (o++; o < end && (c = bytes[o]) >= 48 && c <= 57; o++, seen++) { m = 10 * m + c - 48; if (m) digits++; scale++; }
    if (o < end && bytes[o] > 32) { plain = false; while (o < end && bytes[o] > 32) o++; }
    if (plain && digits <= 15 && scale <= 22 && seen) return (minus ? -m : m) / TENS[scale];
    const word = bytes.toString("latin1", from, Math.min(o, from + 400)), v = Number(word);
    if (Number.isNaN(v) && !/^[+-]?nan(\(.*\))?$/i.test(word)) {
      if (/^[+-]?inf(inity)?$/i.test(word)) return Infinity;
      throw new MdlError(`its ${what} hold ${quoted(word)} where a number should be`);
    }
    return v;
  };
  return { left: () => end - o, skip: null, next };
}

/** A typed array that grows, so nothing is taken for a count before there are values. */
class Growing {
  constructor(size) { this.a = new Uint32Array(Math.max(16, size)); this.n = 0; }
  push(v) {
    if (this.n === this.a.length) { const b = new Uint32Array(2 * this.n); b.set(this.a); this.a = b; }
    this.a[this.n++] = v;
  }
  done() { return this.n === this.a.length ? this.a : this.a.slice(0, this.n); }
}

/**
 * The file as flat arrays: { positions, normals, triangles, polygons, warnings }. `triangles` is null for a point
 * cloud, `normals` (one a point) when it states none, `polygons` unless asked for.
 */
export function plyArrays(bytes, { polygons = false } = {}) {
  const { ascii, little, elements, end } = header(bytes), data = ascii ? text(bytes, end) : binary(bytes, end, little);
  const vertex = elements.find((e) => e.name === "vertex"), face = elements.find((e) => e.name === "face"), warnings = [];
  if (!vertex?.count) throw new MdlError("it has no vertex element with points in it");
  let positions = null, normals = null, triangles = null, starts = null, corners = null, thin = 0;
  for (const e of elements) {
    const { name, count, props } = e, what = `${name} data`;
    if (!count || !props.length) continue;
    const fixed = props.every((p) => p.list === null), least = ascii ? 2 * props.length : props.reduce((n, p) => n + SIZE[p.list ?? p.type], 0);
    // The last number of a text file needs no space after it.
    if (count * least - (ascii ? 1 : 0) > data.left()) throw new MdlError(`it says ${count} ${name} entries, which need at least ${count * least} bytes, and ${Math.max(0, data.left())} are left: it is cut short`);
    if (e === vertex) {
      const slot = Object.fromEntries(["x", "y", "z"].map((k) => [k, props.findIndex((p) => p.name === k && p.list === null)]));
      if (Object.values(slot).includes(-1)) throw new MdlError("its vertex element has no x, y and z");
      const facing = ["nx", "ny", "nz"].map((k) => props.findIndex((p) => p.name === k && p.list === null)), to = new Int8Array(props.length).fill(-1);
      positions = new Float64Array(3 * count);
      Object.values(slot).forEach((i, k) => { to[i] = k; });
      if (!facing.includes(-1)) { normals = new Float32Array(3 * count); facing.forEach((i, k) => { to[i] = 3 + k; }); }
      for (let i = 0; i < count; i++) for (let p = 0; p < props.length; p++) {
        const { type, list } = props[p];
        if (list !== null) { for (let n = data.next(list, what); n > 0; n--) data.next(type, what); continue; }
        const v = data.next(type, what), k = to[p];
        if (k >= 3) normals[3 * i + k - 3] = v; else if (k >= 0) positions[3 * i + k] = v;
      }
    } else if (e === face) {
      const at = props.findIndex((p) => p.list !== null && (p.name === "vertex_indices" || p.name === "vertex_index"));
      if (at < 0) throw new MdlError("its face element has no vertex_indices list");
      if (!positions) throw new MdlError("its faces come before its points; this reader takes the points first");
      const tri = new Growing(3 * Math.min(count, TRIANGLE_CAP)), total = vertex.count, ring = new Array(CORNER_CAP);
      if (polygons) { starts = new Growing(Math.min(count, TRIANGLE_CAP) + 1); corners = new Growing(tri.a.length); starts.push(0); }
      for (let i = 0; i < count; i++) for (let p = 0; p < props.length; p++) {
        const { type, list } = props[p];
        if (list === null) { data.next(type, what); continue; }
        const n = data.next(list, what);
        if (p !== at) { for (let k = 0; k < n; k++) data.next(type, what); continue; }
        if (!(Number.isInteger(n) && n >= 0 && n <= CORNER_CAP)) throw new MdlError(`face ${i} says it has ${n} corners; this reader takes up to ${CORNER_CAP}`);
        for (let k = 0; k < n; k++) {
          const v = ring[k] = data.next(type, what);
          if (!(Number.isInteger(v) && v >= 0 && v < total)) throw new MdlError(`face ${i} names index ${v}, and there are ${total} points`);
        }
        if (n < 3) { thin++; continue; }
        if (n === 3) { tri.push(ring[0]); tri.push(ring[1]); tri.push(ring[2]); }
        else for (const ear of cut(Array.from({ length: n }, (_, k) => [positions[3 * ring[k]], positions[3 * ring[k] + 1], positions[3 * ring[k] + 2]]))) for (const k of ear) tri.push(ring[k]);
        if (tri.n > 3 * TRIANGLE_CAP) throw new MdlError(`it holds more than ${TRIANGLE_CAP} triangles, more than this reader takes`);
        if (polygons) { for (let k = 0; k < n; k++) corners.push(ring[k]); starts.push(corners.n); }
      }
      if (tri.n) triangles = tri.done();
    } else if (fixed && !ascii) data.skip(count * least, what);
    else for (let i = 0; i < count; i++) for (const { type, list } of props) for (let n = list === null ? 1 : data.next(list, what); n > 0; n--) data.next(type, what);
  }
  if (thin) warnings.push(`${thin} face(s) with fewer than three corners were left out`);
  if (!triangles && elements.some((e) => e.name === "tristrips" && e.count)) throw new MdlError("its surface is in triangle strips, which this reader does not take; save it again with separate faces");
  return { positions, normals, triangles, polygons: polygons && triangles ? { starts: starts.done(), corners: corners.done() } : null, warnings };
}

/** The file as readModel's one part, or `cloud`, how many points a file without faces holds. */
export function readPly(bytes) {
  const { positions, triangles, polygons, warnings } = plyArrays(bytes, { polygons: true }), base = { format: "ply", unit: null, up: null, sharesVertices: true, named: false, groups: [], warnings };
  if (!triangles) return { ...base, cloud: positions.length / 3, parts: [] };
  return { ...base, parts: [{ name: "(unnamed)", path: ["(unnamed)"], body: 0, positions, triangles, vertices: positions.length / 3, uv: null, normals: null, polygons, origin: null }] };
}
