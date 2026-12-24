#!/usr/bin/env node
// Writes the two GLBs of task 8. Same bytes every run, stdlib only.
//   node make-start.mjs <start.glb>                 the damaged file, for the agent
//   node make-start.mjs --intended <intended.glb>   the undamaged one, for the grader only
import fs from "node:fs";

const args = process.argv.slice(2);
const intended = args[0] === "--intended";
const out = intended ? args[1] : args[0];
const SEGMENTS = 32;

// Shapes are written Z up, in metres, as { v: [[x, y, z]], f: [[a, b, c]] }.
const quad = (a, b, c, d) => [[a, b, c], [a, c, d]];

/** Rectangles stacked bottom to top, joined into one closed solid. Four side quads per level. */
function stack(levels) {
  const v = levels.flatMap(([w, d, z]) => [[-w / 2, -d / 2, z], [w / 2, -d / 2, z], [w / 2, d / 2, z], [-w / 2, d / 2, z]]);
  const f = [...quad(3, 2, 1, 0)];
  for (let l = 0; l + 1 < levels.length; l++) {
    for (let i = 0; i < 4; i++) f.push(...quad(l * 4 + i, l * 4 + ((i + 1) % 4), l * 4 + 4 + ((i + 1) % 4), l * 4 + 4 + i));
  }
  const top = (levels.length - 1) * 4;
  f.push(...quad(top, top + 1, top + 2, top + 3));
  return { v, f };
}

/** A closed solid of revolution: [radius, z] from the bottom up, capped at both ends. */
function lathe(profile) {
  const v = profile.flatMap(([r, z]) => ring(r, z));
  const f = [];
  for (let p = 0; p + 1 < profile.length; p++) f.push(...band(p, p + 1));
  const bottom = v.push([0, 0, profile[0][1]]) - 1;
  const top = v.push([0, 0, profile.at(-1)[1]]) - 1;
  const last = (profile.length - 1) * SEGMENTS;
  for (let i = 0; i < SEGMENTS; i++) {
    const n = (i + 1) % SEGMENTS;
    f.push([bottom, n, i], [top, last + i, last + n]);
  }
  return { v, f };
}
function ring(r, z) {
  return Array.from({ length: SEGMENTS }, (_, i) => {
    const a = (2 * Math.PI * i) / SEGMENTS;
    return [r * Math.cos(a), r * Math.sin(a), z];
  });
}
function band(p, q) {
  const f = [];
  for (let i = 0; i < SEGMENTS; i++) {
    const n = (i + 1) % SEGMENTS;
    f.push(...quad(p * SEGMENTS + i, p * SEGMENTS + n, q * SEGMENTS + n, q * SEGMENTS + i));
  }
  return f;
}

/** A tube: outer bottom, outer top, inner top, inner bottom, and round again. */
function tube(inner, outer, z0, z1) {
  const v = [ring(outer, z0), ring(outer, z1), ring(inner, z1), ring(inner, z0)].flat();
  return { v, f: [0, 1, 2, 3].flatMap((p) => band(p, (p + 1) % 4)) };
}

const parts = {
  Base: stack([[0.3, 0.2, 0], [0.3, 0.2, 0.04], [0.26, 0.16, 0.04], [0.26, 0.16, 0.06]]),
  Column: lathe([[0.05, 0.06], [0.05, 0.3]]),
  Collar: tube(0.055, 0.075, 0.06, 0.12),
  Knob: lathe([[0.03, 0.3], [0.042, 0.315], [0.042, 0.345], [0.04, 0.345], [0.04, 0.348], [0.042, 0.348], [0.042, 0.38], [0.03, 0.4]]),
};

if (!intended) {
  const { Base, Column, Collar, Knob } = parts;

  // 1. Base: the front face of the lower plate is missing.
  Base.f.splice(2, 2);
  // 2. Base: a stray 10 mm cube hovers above the plate, inside the same object.
  const cube = stack([[0.01, 0.01, 0.2], [0.01, 0.01, 0.21]]);
  const base = Base.v.length;
  Base.v.push(...cube.v.map(([x, y, z]) => [x + 0.1, y + 0.05, z]));
  Base.f.push(...cube.f.map((t) => t.map((i) => i + base)));

  // 3. Column: every face is there twice.
  Column.f.push(...Column.f.map((t) => [...t]));
  // 4. Column: four zero-size triangles, each on three corners at one point.
  for (let i = 0; i < 4; i++) {
    const n = Column.v.length;
    const at = Column.v[i * 8];
    Column.v.push([...at], [...at], [...at]);
    Column.f.push([n, n + 1, n + 2]);
  }
  // 5. Column: one loose triangle away from the post.
  const loose = Column.v.length;
  Column.v.push([-0.12, 0, 0.25], [-0.11, 0, 0.25], [-0.115, 0, 0.26]);
  Column.f.push([loose, loose + 1, loose + 2]);

  // 6. Collar: a crack 0.4 mm wide. The last segment ends on its own copy of
  //    the first ring of corners, pushed back along the seam.
  const seam = Collar.v.length;
  for (let p = 0; p < 4; p++) { const [x, y, z] = Collar.v[p * SEGMENTS]; Collar.v.push([x, y - 0.0004, z]); }
  for (let p = 0; p < 4; p++) {
    for (const k of [0, 1]) {
      const t = Collar.f[(p * SEGMENTS + SEGMENTS - 1) * 2 + k];
      for (let c = 0; c < 3; c++) if (t[c] % SEGMENTS === 0) t[c] = seam + t[c] / SEGMENTS;
    }
  }
  // 7. Collar: ten quads of the outside wall face inward.
  for (let i = 10; i < 30; i++) Collar.f[i].reverse();

  // 8. Knob: the whole object is inside out.
  for (const t of Knob.f) t.reverse();
}

/** One buffer, one node per part, no normals (readers then shade flat). glTF is Y up. */
function glb(shapes) {
  const chunks = [];
  let offset = 0;
  const json = { asset: { version: "2.0", generator: "modeling task 8" }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }] };
  const view = (bytes, target) => {
    json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target });
    chunks.push(bytes);
    offset += bytes.length;
    return json.bufferViews.length - 1;
  };
  for (const [name, { v, f }] of Object.entries(shapes)) {
    const pos = Float32Array.from(v.flatMap(([x, y, z]) => [x, z, -y]));
    const axis = (k) => Array.from(pos).filter((_, i) => i % 3 === k);
    const positions = json.accessors.push({ bufferView: view(Buffer.from(pos.buffer), 34962), componentType: 5126, count: v.length, type: "VEC3", min: [0, 1, 2].map((k) => Math.min(...axis(k))), max: [0, 1, 2].map((k) => Math.max(...axis(k))) }) - 1;
    const indices = json.accessors.push({ bufferView: view(Buffer.from(Uint32Array.from(f.flat()).buffer), 34963), componentType: 5125, count: f.length * 3, type: "SCALAR" }) - 1;
    const mesh = json.meshes.push({ name, primitives: [{ attributes: { POSITION: positions }, indices }] }) - 1;
    json.scenes[0].nodes.push(json.nodes.push({ name, mesh }) - 1);
  }
  json.buffers[0].byteLength = offset;
  const text = Buffer.from(JSON.stringify(json));
  const jsonChunk = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, " ")]);
  const head = (length, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(length, 0); b.writeUInt32LE(type, 4); return b; };
  const body = Buffer.concat([head(jsonChunk.length, 0x4e4f534a), jsonChunk, head(offset, 0x004e4942), ...chunks]);
  const file = Buffer.alloc(12);
  file.writeUInt32LE(0x46546c67, 0);
  file.writeUInt32LE(2, 4);
  file.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([file, body]);
}

if (!out) {
  console.error("usage: node make-start.mjs [--intended] <out.glb>");
  process.exitCode = 1;
} else {
  fs.writeFileSync(out, glb(parts));
}
