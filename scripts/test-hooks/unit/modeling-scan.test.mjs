// A photogrammetry scan as a measuring tool: the PLY reader on each way a file
// is written and broken, `mdl.mjs scan` on a plate whose frame, boss and mark
// are known, and `mdl.mjs fit` on parts that clear it, touch it and run into
// it. Every scan is made here in code, tilted and noisy, from a seeded generator.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { runNode, tempDir } from "./helpers.mjs";

import { decodePng } from "../../../plugins/agentic-engineering/lib/png.mjs";
import { sha256 } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/result.mjs";
import { checkFile } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/check.mjs";
import { writeGlb, writeStl } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/meshes.mjs";
import { loadProfile } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/profile.mjs";
import { readModel } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/read/model.mjs";
import { rng } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/solid.mjs";
import { toZUp, UPS } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/units.mjs";
import { frameDoc, readFrame } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/scan/frame.mjs";
import { loadScan } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/scan/load.mjs";

const MDL = "plugins/agentic-engineering/skills/modeling/scripts/mdl.mjs";
const near = (got, want, slack, what) => assert.ok(Math.abs(got - want) <= slack, `${what ?? "value"}: ${got} is not ${want} within ${slack}`);
const save = (t, name, bytes) => { const file = path.join(tempDir(t), name); fs.writeFileSync(file, bytes); return file; };

// ---- PLY ---------------------------------------------------------------------------------------

const FACES = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
const CORNERS = [[0, 0, 0], [20, 0, 0], [20, 20, 0], [0, 20, 0], [0, 0, 20], [20, 0, 20], [20, 20, 20], [0, 20, 20]];
const QUADS = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];

const PUT = { char: ["writeInt8", 1], uchar: ["writeUInt8", 1], short: ["writeInt16", 2], ushort: ["writeUInt16", 2], int: ["writeInt32", 4], uint: ["writeUInt32", 4], float: ["writeFloat", 4], double: ["writeDouble", 8] };
/** A PLY from elements { name, props: [[type, name] or ["list", countType, type, name]], rows }. */
function ply(format, elements) {
  const head = ["ply", `format ${format} 1.0`, "comment made in a test"];
  for (const e of elements) head.push(`element ${e.name} ${e.count ?? e.rows.length}`, ...e.props.map((p) => `property ${p.join(" ")}`));
  const start = Buffer.from(`${head.join("\n")}\nend_header\n`);
  if (format === "ascii") return Buffer.concat([start, Buffer.from(elements.flatMap((e) => e.rows.map((r) => r.map((v) => (Array.isArray(v) ? [v.length, ...v].join(" ") : v)).join(" "))).join("\n") + "\n")]);
  const out = [start], end = format.endsWith("little_endian") ? "LE" : "BE";
  const one = (type, v) => { const [method, size] = PUT[type], b = Buffer.alloc(size); b[size === 1 ? method : method + end](v); out.push(b); };
  for (const e of elements) for (const r of e.rows) r.forEach((v, i) => {
    const p = e.props[i];
    if (p[0] === "list") { one(p[1], v.length); for (const x of v) one(p[2], x); } else one(p[0], v);
  });
  return Buffer.concat(out);
}
const xyz = [["float", "x"], ["float", "y"], ["float", "z"]], list = [["list", "uchar", "int", "vertex_indices"]];
const cubePly = (format, faces = FACES) => ply(format, [{ name: "vertex", props: xyz, rows: CORNERS }, { name: "face", props: list, rows: faces.map((f) => [f]) }]);
const volume = (file) => checkFile(file, { profile: loadProfile("print") }).facts.volume;

test("a PLY is read in all three forms, with polygons, and whatever else it carries stepped over", (t) => {
  for (const format of ["ascii", "binary_little_endian", "binary_big_endian"]) {
    near(volume(save(t, "a.ply", cubePly(format))), 8000, 1e-6, format);
    near(volume(save(t, "q.ply", cubePly(format, QUADS))), 8000, 1e-6, `${format}, quads`);
    const rich = ply(format, [
      { name: "camera", props: [["double", "f"], ["list", "ushort", "float", "row"]], rows: [[1.5, [1, 2, 3]], [2.5, []]] },
      { name: "vertex", props: [["uchar", "red"], ["double", "x"], ["short", "tag"], ["double", "y"], ["double", "z"], ["list", "uchar", "short", "seen"]], rows: CORNERS.map(([x, y, z], i) => [i, x, i - 3, y, z, i % 2 ? [7, 8] : []]) },
      { name: "face", props: [["char", "flag"], ["list", "uint", "ushort", "vertex_index"], ["list", "uchar", "float", "texcoord"]], rows: FACES.map((f) => [-1, f, [0, 0.5, 1]]) },
      { name: "edge", props: [["int", "a"]], rows: [[1]] },
    ]);
    near(volume(save(t, "r.ply", rich)), 8000, 1e-6, `${format}, with extras`);
  }
  const quads = readModel(save(t, "q.ply", cubePly("ascii", QUADS)));
  assert.equal(quads.parts[0].polygons.starts.length, 7, "its polygons are kept");
  assert.equal(quads.unitDeclared, false, "a PLY states no unit");
  assert.equal(quads.upDeclared, false);
});

test("an ascii PLY's numbers are read as JavaScript would read them", (t) => {
  const odd = ["-1.5e-3", "0.1", "123456789.123456789", "1E5", ".5", "+7", "-0.000001234567890123456789", "3.", "1e-30"];
  const file = save(t, "a.ply", Buffer.from(`ply\r\nformat ascii 1.0\r\nelement vertex 3\r\nproperty double x\r\nproperty double y\r\nproperty double z\r\nend_header\r\n${odd.join(" ")}\r\n`));
  assert.deepEqual([...loadScan(file).positions], odd.map(Number));
});

test("a point cloud is a scan, and the checker refuses it in plain words", (t) => {
  const file = save(t, "c.ply", ply("binary_little_endian", [{ name: "vertex", props: [...xyz, ["float", "nx"], ["float", "ny"], ["float", "nz"]], rows: CORNERS.map((c) => [...c, 0, 0, 1]) }]));
  const scan = loadScan(file);
  assert.equal(scan.triangles, null);
  assert.equal(scan.normals.length, 24);
  const r = runNode(MDL, ["check", file, "--profile", "print"]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /points and no faces/);
  assert.match(r.stderr, /mdl\.mjs scan/);
});

test("a broken or hostile PLY is one plain sentence, and takes no memory for what it only claims", (t) => {
  const good = cubePly("binary_little_endian"), text = cubePly("ascii");
  const head = (...lines) => Buffer.from(["ply", "format binary_little_endian 1.0", ...lines, "end_header", ""].join("\n"));
  const cases = {
    "cut in the faces": [good.subarray(0, good.length - 7), /cut short/],
    "cut in the points": [good.subarray(0, 260), /cut short|need/],
    "cut, ascii": [text.subarray(0, text.length - 9), /cut short/],
    "no end to the header": [Buffer.from("ply\nformat ascii 1.0\nelement vertex 3\n"), /end_header/],
    "not a PLY": [Buffer.from("solid x\n"), /does not start/],
    "an unknown form": [Buffer.from("ply\nformat binary 2.0\nend_header\n"), /format/],
    "no format": [Buffer.from("ply\nelement vertex 0\nend_header\n"), /format/],
    "absurd points": [head("element vertex 900000000000", ...xyz.map((p) => `property ${p.join(" ")}`)), /900000000000/],
    "absurd faces": [Buffer.concat([head("element vertex 1", ...xyz.map((p) => `property ${p.join(" ")}`), "element face 4000000000", "property list uchar int vertex_indices"), Buffer.alloc(40)]), /4000000000/],
    "a count that is no number": [head("element vertex -5"), /-5/],
    "a type nobody has": [head("element vertex 1", "property quad x"), /quad/],
    "a property before any element": [head("property float x"), /property/],
    "no coordinates": [Buffer.concat([head("element vertex 1", "property float a"), Buffer.alloc(4)]), /x, y and z/],
    "no points": [head(), /no vertex/],
    "an index past the end": [cubePly("ascii", [[0, 1, 8]]), /index 8/],
    "an index below zero": [cubePly("binary_big_endian", [[0, 1, -1]]), /index -1/],
    "a word for a number": [Buffer.from(text.toString().replace("20 0 0", "20 zero 0")), /zero/],
    "a sign for a number": [Buffer.from(text.toString().replace("20 0 0", "20 + 0")), /'\+'/],
    "a point that is not finite": [ply("binary_little_endian", [{ name: "vertex", props: xyz, rows: [[NaN, 0, 0], ...CORNERS.slice(1)] }, { name: "face", props: list, rows: [[[0, 1, 2]]] }]), /finite/],
  };
  for (const [what, [bytes, says]] of Object.entries(cases)) {
    const file = save(t, "bad.ply", bytes), before = process.memoryUsage().arrayBuffers;
    for (const read of [readModel, loadScan]) assert.throws(() => read(file), (e) => { assert.equal(e.name, "MdlError", `${what}: ${e.stack}`); assert.match(e.message, says, what); return true; }, what);
    assert.ok(process.memoryUsage().arrayBuffers - before < 5e7, what);
  }
  // Any one byte changed is an answer or a sentence, never a crash.
  const random = rng(3);
  for (let i = 0; i < 1500; i++) {
    const bytes = Buffer.from(i % 2 ? good : text);
    bytes[Math.floor(random() * bytes.length)] = Math.floor(random() * 256);
    const file = path.join(tempDirOnce(t), "f.ply");
    fs.writeFileSync(file, bytes);
    try { readModel(file); } catch (e) { assert.equal(e.name, "MdlError", e.stack); }
  }
});
let once = null;
const tempDirOnce = (t) => (once ??= tempDir(t));

test("a scan is read from a GLB, an STL and an OBJ in the numbers it holds, with an STL's points joined", (t) => {
  const part = { name: "a", positions: CORNERS.flat(), indices: FACES.flat() };
  const stl = loadScan(save(t, "a.stl", writeStl([part], { unit: "mm", up: "+Z" })));
  assert.equal(stl.positions.length, 24);
  assert.equal(stl.triangles.length, 36);
  const glb = loadScan(save(t, "a.glb", writeGlb([part], { unit: "m", up: "+Y" })));
  assert.equal(Math.max(...glb.positions), 20, "not turned into millimetres: a scan's unit is its own");
  const obj = loadScan(save(t, "a.obj", Buffer.from(`${CORNERS.map((c) => `v ${c.join(" ")}`).join("\n")}\n${FACES.map((f) => `f ${f.map((i) => i + 1).join(" ")}`).join("\n")}\n`)));
  assert.equal(obj.triangles.length, 36);
});

// ---- a scan of a plate ------------------------------------------------------------------------------

const TAU = 2 * Math.PI;
/** A surface put together from grids of points, then made into a scan: noise, a tilt, another unit, another origin. */
class Surface {
  constructor() { this.P = []; this.T = []; }
  /** nu x nv cells of at(u, v), wound so that the side seen is du x dv. */
  grid(nu, nv, at, keep = () => true) {
    const base = this.P.length / 3, id = (i, j) => base + i * (nv + 1) + j;
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) this.P.push(...at(i / nu, j / nv));
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) if (keep(...at((i + 0.5) / nu, (j + 0.5) / nv))) this.T.push(id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j), id(i + 1, j + 1), id(i, j + 1));
    return this;
  }
  /** A round wall from z0 to z1, seen from outside, or from inside for a hole. */
  wall(x, y, r, z0, z1, { step = 0.6, hole = false } = {}) {
    const n = Math.ceil(TAU * r / step), m = Math.max(1, Math.ceil(Math.abs(z1 - z0) / step));
    return this.grid(n, m, (u, v) => [x + r * Math.cos((hole ? -1 : 1) * TAU * u), y + r * Math.sin((hole ? -1 : 1) * TAU * u), z0 + v * (z1 - z0)]);
  }
  disc(x, y, r, z, step = 0.6) { return this.grid(Math.ceil(r / step), Math.ceil(TAU * r / step), (u, v) => [x + r * u * Math.cos(TAU * v), y + r * u * Math.sin(TAU * v), z]); }
  ball(x, y, z, r, step = 0.4) { const n = Math.ceil(Math.PI * r / step); return this.grid(2 * n, n, (u, v) => [x + r * Math.sin(Math.PI * v) * Math.cos(-TAU * u), y + r * Math.sin(Math.PI * v) * Math.sin(-TAU * u), z + r * Math.cos(Math.PI * v)]); }
}
const gauss = (random) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(TAU * random());
/** Rows of a rotation about a slanted axis: nothing in the scan lines up with anything. */
const TILT = (() => { const [x, y, z] = [2, -1, 0.5].map((v) => v / Math.hypot(2, 1, 0.5)), a = 2.1, c = Math.cos(a), s = Math.sin(a), k = 1 - c; return [[c + x * x * k, x * y * k - z * s, x * z * k + y * s], [y * x * k + z * s, c + y * y * k, y * z * k - x * s], [z * x * k - y * s, z * y * k + x * s, c + z * z * k]]; })();
const PER_UNIT = 37.5; // mm in one unit of the scan
const SHIFT = [11, -4, 7];
/** Where a point in millimetres lands in the scan's own numbers. */
const inScan = (p) => TILT.map((row, k) => (row[0] * p[0] + row[1] * p[1] + row[2] * p[2]) / PER_UNIT + SHIFT[k]);
function scanPly({ P, T }, { noise = 0.05, seed = 5, faces = true, raw = false } = {}) {
  if (!faces) P = [...new Set(T)].flatMap((v) => P.slice(3 * v, 3 * v + 3)); // no point where the surface was left out
  const random = rng(seed), n = P.length / 3, m = faces ? T.length / 3 : 0;
  const head = Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${n}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nelement face ${m}\nproperty list uchar int vertex_indices\nend_header\n`);
  const b = Buffer.alloc(13 * n + 13 * m);
  for (let i = 0; i < n; i++) {
    const p = [0, 1, 2].map((k) => P[3 * i + k] + noise * gauss(random)), q = raw ? p : inScan(p);
    q.forEach((v, k) => b.writeFloatLE(v, 13 * i + 4 * k));
  }
  for (let t = 0; t < m; t++) { b[13 * n + 13 * t] = 3; for (let k = 0; k < 3; k++) b.writeInt32LE(T[3 * t + k], 13 * n + 13 * t + 1 + 4 * k); }
  return Buffer.concat([head, b]);
}
const BOSS = { x: 25, y: 10, r: 12, h: 6 }, HOLE = { x: -20, y: -15, r: 6 }, MARK = { x: -45, y: 25, r: 4, h: 3 };
/** Half a millimetre more than the round things, so no corner of a cell that is kept hangs over a hole. */
const away = (...all) => (x, y) => all.every((c) => Math.hypot(x - c.x, y - c.y) > c.r + 0.5);
/** A 120 x 80 plate with a boss off its centre, a hole, and a small mark that makes its mirror image another plate. */
function plate() {
  const s = new Surface().grid(200, 133, (u, v) => [-60 + 120 * u, -40 + 80 * v, 0], away(BOSS, HOLE, MARK));
  for (const b of [BOSS, MARK]) s.wall(b.x, b.y, b.r, 0, b.h).disc(b.x, b.y, b.r, b.h);
  return s.wall(HOLE.x, HOLE.y, HOLE.r, -10, 0, { hole: true });
}
const mdl = (...args) => { const r = runNode(MDL, [...args, "--json"]); return { ...r, doc: r.stdout.startsWith("{") ? JSON.parse(r.stdout) : null }; };
const circle = (doc, z, d) => { const s = doc.facts.slices.find((x) => x.z === z), c = s?.circles.find((x) => Math.abs(x.diameter - d) < 1); assert.ok(c, `no circle of ${d} mm at ${z}: ${JSON.stringify(s)}`); return c; };
/** How the boss, the hole and the mark go round, seen from above. */
const turnOf = (b, h, m) => Math.sign((b[0] - h[0]) * (m[1] - h[1]) - (b[1] - h[1]) * (m[0] - h[0]));
const spot = (c) => [c.x, c.y];
/** Different colours in a picture's middle, which is one for an empty plot. */
function colours(file) {
  const img = decodePng(fs.readFileSync(file)), seen = new Set();
  for (let y = img.height >> 2; y < 3 * (img.height >> 2); y++) for (let x = img.width >> 2; x < 3 * (img.width >> 2); x++) { const i = 3 * (y * img.width + x); seen.add((img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2]); }
  return seen.size;
}

test("scan places a tilted plate: the frame, the boss, the hole, and never a mirror image", (t) => {
  const dir = tempDir(t), file = path.join(dir, "plate.ply"), out = path.join(dir, "out");
  fs.writeFileSync(file, scanPly(plate()));
  const r = mdl("scan", file, "--out", out, "--scale", String(PER_UNIT), "--scale-from", "the boss, 24.0 mm by caliper", "--at", "1.5,-3");
  assert.equal(r.status, 0, r.stderr);
  const boss = circle(r.doc, 1.5, 24), mark = circle(r.doc, 1.5, 8), hole = circle(r.doc, -3, 12);
  near(boss.diameter, 24, 0.1, "boss");
  near(hole.diameter, 12, 0.1, "hole");
  assert.deepEqual([boss.side, mark.side, hole.side], ["outer", "outer", "inner"]);
  assert.ok(boss.covered > 0.95);
  near(Math.hypot(boss.x - hole.x, boss.y - hole.y), Math.hypot(45, 25), 0.1, "boss to hole");
  near(Math.hypot(mark.x - hole.x, mark.y - hole.y), Math.hypot(25, 40), 0.1, "mark to hole");
  assert.equal(turnOf(spot(boss), spot(hole), spot(mark)), turnOf([25, 10], [-20, -15], [-45, 25]), "not mirrored");
  const levels = r.doc.facts.levels.map((l) => l.z);
  near(levels[0], 0, 0.02, "the plate");
  for (const z of [6, 3]) assert.ok(levels.some((l) => Math.abs(l - z) < 0.05), `a flat at ${z}: ${levels}`);
  const top = r.doc.facts.levels.find((l) => Math.abs(l.z - 6) < 0.05);
  near(top.area, Math.PI * 144, 45, "its area");

  const frame = JSON.parse(fs.readFileSync(path.join(out, "scan.json"), "utf8"));
  assert.equal(frame.unit, "mm");
  assert.equal(frame.scaleSource, "the boss, 24.0 mm by caliper");
  assert.equal(frame.source.file, "plate.ply");
  assert.match(frame.source.sha256, /^[0-9a-f]{64}$/);
  near(frame.noise, 0.05, 0.01, "the noise is the plane's rms");
  // The frame itself: a corner of the plate through the matrix lies on z = 0, and the boss is above it.
  const place = (p) => { const q = inScan(p); return [0, 1, 2].map((k) => frame.matrix[4 * k] * q[0] + frame.matrix[4 * k + 1] * q[1] + frame.matrix[4 * k + 2] * q[2] + frame.matrix[4 * k + 3]); };
  for (const p of [[-60, -40, 0], [60, 40, 0], [-60, 40, 0]]) near(place(p)[2], 0, 0.05, "the plate's corners");
  near(place([25, 10, 6])[2], 6, 0.05);
  assert.ok(colours(path.join(out, "height-map.png")) > 20);
  assert.ok(colours(path.join(out, "slice-z1.5.png")) > 2);
  assert.ok(fs.statSync(path.join(out, "scan.json")).size < 5000, "never a second copy of the mesh");

  // Turned over it is still the same object: the boss points down, and seen from above it goes round the other way.
  const under = mdl("scan", file, "--out", path.join(dir, "flip"), "--frame", path.join(out, "scan.json"), "--flip", "--at", "-1.5,3", "--from", "below");
  assert.equal(under.status, 0, under.stderr);
  const [b, h, m] = [circle(under.doc, -1.5, 24), circle(under.doc, 3, 12), circle(under.doc, -1.5, 8)].map(spot);
  assert.equal(turnOf(b, h, m), -turnOf([25, 10], [-20, -15], [-45, 25]));
  const f = JSON.parse(fs.readFileSync(path.join(dir, "flip", "scan.json"), "utf8")), [x, y, z] = [f.rotation.slice(0, 3), f.rotation.slice(3, 6), f.rotation.slice(6)];
  near(x[0] * (y[1] * z[2] - y[2] * z[1]) - x[1] * (y[0] * z[2] - y[2] * z[0]) + x[2] * (y[0] * z[1] - y[1] * z[0]), 1, 1e-9, "a rotation, not a mirror");
  assert.equal(f.scaleSource, "the boss, 24.0 mm by caliper", "the refined frame keeps where its scale came from");

  // The origin on the boss, then a quarter turn: the hole goes from (-45, -25) round to (25, -45), whichever way the frame lay.
  const moved = mdl("scan", file, "--out", out, "--frame", path.join(out, "scan.json"), "--origin", `${boss.x},${boss.y}`, "--turn", "90", "--at", "1.5,-3");
  assert.equal(moved.status, 0, moved.stderr);
  const again = circle(moved.doc, 1.5, 24), far = circle(moved.doc, -3, 12);
  near(again.x, 0, 0.03); near(again.y, 0, 0.03);
  near(far.x, -(hole.y - boss.y), 0.05); near(far.y, hole.x - boss.x, 0.05);
});

test("--near is read off the picture of the placement it starts from: the top of the boss becomes z = 0", (t) => {
  const dir = tempDir(t), file = path.join(dir, "plate.ply"), out = path.join(dir, "out"), again = path.join(dir, "boss");
  fs.writeFileSync(file, scanPly(plate()));
  const boss = circle(mdl("scan", file, "--out", out, "--scale", String(PER_UNIT), "--at", "1.5").doc, 1.5, 24);
  const r = mdl("scan", file, "--frame", path.join(out, "scan.json"), "--out", again, "--near", `${boss.x},${boss.y},6,8`, "--at", "-4.5");
  assert.equal(r.status, 0, r.stderr);
  const same = circle(r.doc, -4.5, 24);
  near(same.x, boss.x, 0.3); near(same.y, boss.y, 0.3);
  assert.ok(r.doc.facts.levels.some((l) => Math.abs(l.z + 6) < 0.1), "the plate is now 6 below");
});

test("a point no triangle uses is not part of the surface, and the count of them is said", (t) => {
  const s = new Surface().grid(20, 20, (u, v) => [20 * u, 20 * v, 0], (x) => x > 10), scan = loadScan(save(t, "a.ply", scanPly(s, { noise: 0, raw: true })));
  assert.equal(scan.positions.length / 3, 11 * 21);
  assert.match(scan.warnings.join(), /210 point/);
  for (const v of scan.triangles) assert.ok(scan.positions[3 * v] >= 10 && v < 231);
});

test("scan without a scale says so everywhere, and --near and --plane choose the face", (t) => {
  const dir = tempDir(t), file = path.join(dir, "plate.ply"), out = path.join(dir, "out");
  fs.writeFileSync(file, scanPly(plate()));
  const r = runNode(MDL, ["scan", file, "--out", out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /scan units, not mm/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(out, "scan.json"), "utf8")).unit, "scan units");
  const top = inScan([25, 10, 6]).join(","), on = mdl("scan", file, "--out", out, "--scale", String(PER_UNIT), "--near", `${top},${8 / PER_UNIT}`);
  assert.equal(on.status, 0, on.stderr);
  assert.ok(on.doc.facts.levels.some((l) => Math.abs(l.z + 6) < 0.1), "the plate is 6 mm under the boss's top");
  // On a placement that stands, a new flat moves the height and leaves the place in the plane alone.
  const first = path.join(dir, "first"), was = mdl("scan", file, "--out", first, "--scale", String(PER_UNIT), "--at", "-3"), m = JSON.parse(fs.readFileSync(path.join(first, "scan.json"), "utf8")).matrix, q = inScan([25, 10, 6]);
  const seen = [0, 1, 2].map((k) => m[4 * k] * q[0] + m[4 * k + 1] * q[1] + m[4 * k + 2] * q[2] + m[4 * k + 3]), now = mdl("scan", file, "--out", out, "--frame", path.join(first, "scan.json"), "--near", `${seen},8`, "--at", "-9");
  const [a, b] = [circle(was.doc, -3, 12), circle(now.doc, -9, 12)];
  near(b.x, a.x, 0.1); near(b.y, a.y, 0.1);
  const n = TILT.map((row) => row[2]), p = inScan([0, 0, -2]), d = n[0] * p[0] + n[1] * p[1] + n[2] * p[2];
  const given = mdl("scan", file, "--out", out, "--scale", String(PER_UNIT), "--plane", [...n, d].join(","));
  assert.equal(given.status, 0, given.stderr);
  near(given.doc.facts.levels[0].z, 2, 0.05, "the plate over a plane put 2 mm under it");
});

test("scan takes a point cloud, and says what it cannot know from one", (t) => {
  const dir = tempDir(t), file = path.join(dir, "cloud.ply"), out = path.join(dir, "out");
  fs.writeFileSync(file, scanPly(plate(), { faces: false }));
  const r = mdl("scan", file, "--out", out, "--scale", String(PER_UNIT), "--at", "1.5");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.doc.warnings.join(), /which side is up/i);
  near(circle(r.doc, 1.5, 24).diameter, 24, 0.2);
  assert.equal(circle(r.doc, 1.5, 24).side, "unknown");
  assert.ok(colours(path.join(out, "height-map.png")) > 20);
});

test("scan refuses what it cannot use, and replaces only its own files", (t) => {
  const dir = tempDir(t), file = path.join(dir, "plate.ply"), out = path.join(dir, "out"), run = (...args) => runNode(MDL, ["scan", ...args]);
  fs.writeFileSync(file, scanPly(plate()));
  for (const [args, says] of [[[file], /--out/], [[], /name the scan/], [[path.join(dir, "no.ply"), "--out", out], /no such file/], [[file, "--out", out, "--scale", "0"], /--scale/], [[file, "--out", out, "--scale-from", "a guess"], /--scale/],
    [[file, "--out", out, "--near", "1,2"], /--near/], [[file, "--out", out, "--near", "900,900,900"], /near/], [[file, "--out", out, "--plane", "0,0,0,1"], /--plane/], [[file, "--out", out, "--window", "5,5,1,1"], /--window/],
    [[file, "--out", out, "--from", "left"], /--from/], [[file, "--out", out, "--at", "1,x"], /--at/], [[file, "--out", out, "--frame", file], /not a placement/]]) {
    const r = run(...args);
    assert.equal(r.status, 2, `${args.slice(1).join(" ")}: ${r.stderr}`);
    assert.match(r.stderr, says);
  }
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "scan.json"), '{"mine":true}');
  assert.equal(run(file, "--out", out).status, 2);
  assert.equal(fs.readFileSync(path.join(out, "scan.json"), "utf8"), '{"mine":true}');
});

// ---- a part against a scan ----------------------------------------------------------------------------

/** A closed round peg, wound outward. */
function peg(name, x, y, r, z0, z1, n = 96) {
  const positions = [x, y, z0, x, y, z1], indices = [];
  for (let i = 0; i < n; i++) for (const z of [z0, z1]) positions.push(x + r * Math.cos(TAU * i / n), y + r * Math.sin(TAU * i / n), z);
  for (let i = 0; i < n; i++) { const a = 2 + 2 * i, b = 2 + 2 * ((i + 1) % n); indices.push(0, b, a, 1, a + 1, b + 1, a, b, b + 1, a, b + 1, a + 1); }
  return { name, positions, indices };
}
const inHole = (name, r) => peg(name, HOLE.x, HOLE.y, r, -9, 5);
/** A folder with a scan and its placement, both known: { dir, scan, frame, fit(parts, ...args) }. */
function bench(t, surface, { bytes = scanPly(surface), more = {} } = {}) {
  const dir = tempDir(t), scan = path.join(dir, "scan.ply"), frame = path.join(dir, "scan.json"), R = [0, 1, 2].map((k) => TILT.map((row) => row[k]));
  fs.writeFileSync(scan, bytes);
  const at = { R, scale: PER_UNIT, t: R.map((r) => -PER_UNIT * (r[0] * SHIFT[0] + r[1] * SHIFT[1] + r[2] * SHIFT[2])) };
  fs.writeFileSync(frame, JSON.stringify({ ...frameDoc({ frame: at, source: { file: "scan.ply", sha256: sha256(bytes) }, scaleSource: "known, it was made here", plane: null, noise: 0.05 }), ...more }));
  let n = 0;
  const fit = (parts, ...args) => {
    const model = path.join(dir, `m${n}.glb`), out = path.join(dir, `fit${n++}`);
    fs.writeFileSync(model, writeGlb([parts].flat(), { unit: "mm", up: "+Z" }));
    const r = mdl("fit", model, "--against", scan, "--frame", frame, "--out", out, ...args);
    return { ...r, out, part: (name) => r.doc.facts.parts.find((p) => p.name === name) };
  };
  return { dir, scan, frame, fit };
}

test("every up axis is turned to Z by a rotation, a GLB's as (x, -z, y)", () => {
  assert.deepEqual(toZUp("+Y")(1, 2, 3), [1, -3, 2]);
  for (const up of UPS) {
    const to = toZUp(up), axis = [0, 0, 0], [x, y, z] = [to(1, 0, 0), to(0, 1, 0), to(0, 0, 1)];
    axis["XYZ".indexOf(up[1])] = up[0] === "-" ? -1 : 1;
    assert.deepEqual(to(...axis).map((v) => v + 0), [0, 0, 1], up);
    assert.equal(x[0] * (y[1] * z[2] - y[2] * z[1]) - x[1] * (y[0] * z[2] - y[2] * z[0]) + x[2] * (y[0] * z[1] - y[1] * z[0]), 1, `${up} is not a mirror`);
  }
});

test("a mirrored, skewed or foreign placement is refused", (t) => {
  const { frame } = bench(t, new Surface().disc(0, 0, 9, 0)), doc = JSON.parse(fs.readFileSync(frame, "utf8"));
  const save2 = (change) => { fs.writeFileSync(frame, JSON.stringify({ ...doc, ...change })); return () => readFrame(frame); };
  assert.throws(save2({ rotation: doc.rotation.map((v, i) => (i < 3 ? -v : v)) }), /mirrors/);
  assert.throws(save2({ rotation: doc.rotation.map((v) => 2 * v) }), /not a rotation/);
  assert.throws(save2({ scale: -1 }), /scale/);
  assert.throws(save2({ kind: "x" }), /not a placement/);
});

test("a peg in a scanned hole: clear of it, touching it, and half a millimetre too large", (t) => {
  const { fit } = bench(t, plate());
  const clear = fit(inHole("peg", 5.6), "--clear", "0.1");
  assert.equal(clear.status, 0, clear.stderr + clear.stdout.slice(0, 2000));
  assert.equal(clear.doc.verdict, "pass");
  assert.equal(clear.part("peg").inside.count, 0);
  near(clear.part("peg").clearance.least, 0.4, 0.25, "the closest point, noise and all");
  assert.ok(clear.part("peg").clearance.nearest1Percent > clear.part("peg").clearance.least);
  assert.equal(clear.doc.files.filter((f) => f.role === "picture").length, 1, "one picture of the closest place");
  assert.equal(fit(inHole("peg", 5.6), "--clear", "1").status, 1, "0.4 mm is not 1");

  const touching = fit(inHole("peg", 6));
  assert.equal(touching.status, 0, touching.stdout.slice(0, 3000));
  assert.ok(touching.part("peg").inside.count > 100);
  assert.ok(touching.part("peg").clusters.every((c) => c.withinNoise));
  assert.equal(fit(inHole("peg", 6), "--clear", "0.1").status, 1, "touching is not clear");

  const tight = fit(inHole("peg", 6.25));
  assert.equal(tight.status, 1);
  assert.equal(tight.doc.verdict, "fail");
  near(tight.part("peg").inside.typical, 0.25, 0.05, "a quarter all round");
  assert.equal(tight.part("peg").clusters.length, 1);
  assert.equal(tight.doc.facts.scaleSource, "known, it was made here");
  assert.equal(tight.doc.facts.noise, 0.05);
  assert.match(tight.doc.summary, /comparison with a scan/);
  const pictures = tight.doc.files.filter((f) => f.role === "picture");
  assert.equal(pictures.length, 2, "one flat cut and one upright");
  for (const p of pictures) {
    const img = decodePng(fs.readFileSync(path.join(tight.out, p.path)));
    let red = 0, blue = 0, grey = 0;
    for (let i = 0; i < img.data.length; i += 3) { const [r, g, b] = img.data.subarray(i, i + 3); if (r > 200 && g < 60) red++; else if (b > 150 && r < 40) blue++; else if (r === 132 && g === 136) grey++; }
    assert.ok(red > 50 && blue > 200 && grey > 50, `${p.path}: ${red} red, ${blue} blue, ${grey} grey`);
  }
});

test("a loose lump is a cluster of its own, and --allow takes it out of the verdict and not out of the report", (t) => {
  const { fit } = bench(t, plate().ball(HOLE.x, HOLE.y, 3, 1, 0.2));
  const both = fit(inHole("peg", 6.25));
  assert.equal(both.part("peg").clusters.length, 2);
  near(both.part("peg").clusters[0].deepest, 3, 0.2, "deepest first: the lump, 3 mm from the top face at its lowest");
  assert.ok(both.part("peg").clusters[0].box.max[2] < 4.3);
  const box = ["--allow", `loose cable=${HOLE.x - 2},${HOLE.y - 2},1.5,${HOLE.x + 2},${HOLE.y + 2},4.5`];
  assert.equal(fit(inHole("peg", 5.6)).status, 1, "the lump alone fails it");
  const allowed = fit(inHole("peg", 5.6), ...box);
  assert.equal(allowed.status, 0, allowed.stdout.slice(0, 3000));
  assert.equal(allowed.part("peg").inside.count, 0);
  assert.ok(allowed.part("peg").allowed["loose cable"].count > 100);
  near(allowed.part("peg").allowed["loose cable"].deepest, 3, 0.2);
  assert.equal(fit(inHole("peg", 6.25), ...box).status, 1, "and the tight fit still fails");
});

test("a part that is open, or nowhere near the scan, is not measured and never passes", (t) => {
  const { fit } = bench(t, plate()), whole = inHole("whole", 5.6), open = { ...peg("open", 25, 10, 3, 10, 14), indices: peg("x", 0, 0, 1, 0, 1).indices.slice(3) };
  const r = fit([whole, open]);
  assert.equal(r.status, 1);
  assert.equal(r.doc.verdict, "incomplete");
  assert.match(r.doc.checks.find((c) => c.id === "inside.open").why, /not closed/);
  assert.equal(r.doc.checks.find((c) => c.id === "inside.whole").state, "pass");
  assert.doesNotMatch(r.doc.warnings.join(), /scan.*open|hole/);
  const far = fit(peg("far", 500, 0, 3, 0, 5));
  assert.equal(far.doc.verdict, "incomplete");
  assert.match(far.doc.checks[0].why, /no point of the scan/);
});

test("a wall with no points in the middle is still met, and a cloud can be compared with", (t) => {
  // One sheet of two triangles, 80 mm across, with every corner far from the peg it runs through.
  const sheet = new Surface().grid(1, 1, (u, v) => [-40 + 80 * u, 0.4, -40 + 80 * v]), { fit } = bench(t, sheet, { bytes: scanPly(sheet, { noise: 0 }) });
  const r = fit(peg("peg", 0, 0, 5, 0, 10));
  assert.equal(r.status, 1);
  near(r.part("peg").inside.deepest, 4.6, 0.3);
  const cloud = bench(t, plate(), { bytes: scanPly(plate(), { faces: false }) });
  assert.equal(cloud.fit(inHole("peg", 5.6)).status, 0);
  assert.equal(cloud.fit(inHole("peg", 6.25)).status, 1);
});

/** What a photogrammetry tool does where it saw nothing: a few huge, perfectly flat triangles, here a floor far larger than the plate and a sheet across the hole. */
function closed() {
  const s = plate(), v = s.P.length / 3;
  s.grid(1, 1, (u, w) => [-300 + 600 * u, -300 + 600 * w, -40]).grid(1, 1, (u, w) => [-60 + 100 * u, HOLE.y, -9 + 18 * w]);
  return { s, own: v };
}

test("the sheets a scanner closes a hole with are not the object: no flat is found on them, and no part runs into them", (t) => {
  const { s } = closed(), bytes = scanPly(s), b = bench(t, s, { bytes }), out = path.join(b.dir, "out");
  const r = mdl("scan", b.scan, "--out", out, "--scale", String(PER_UNIT), "--at", "1.5");
  assert.equal(r.status, 0, r.stderr);
  circle(r.doc, 1.5, 24);
  assert.match(r.doc.warnings.join("\n"), /4 triangle\(s\).*of the surface.*--keep-fills/);
  assert.ok(readFrame(path.join(out, "scan.json")).longest > 0);
  const kept = mdl("scan", b.scan, "--out", path.join(b.dir, "kept"), "--scale", String(PER_UNIT), "--keep-fills");
  near(kept.doc.facts.plane.share, 0.97, 0.03, "with them, the floor is the main flat");
  assert.equal(readFrame(path.join(b.dir, "kept", "scan.json")).longest, null);
  // fit leaves out what the placement did, and only that.
  assert.equal(b.fit(inHole("peg", 5.6)).status, 1, "a placement that kept them meets the sheet");
  const { longest } = readFrame(path.join(out, "scan.json")), clean = bench(t, s, { bytes, more: { longest } }).fit(inHole("peg", 5.6));
  assert.equal(clean.status, 0, JSON.stringify(clean.doc?.checks));
  assert.match(clean.doc.warnings.join("\n"), /4 triangle/);
});

test("fit refuses a placement with no scale, one made for another scan, and flags it cannot read", (t) => {
  const { dir, scan, frame } = bench(t, plate()), model = path.join(dir, "m.glb"), out = path.join(dir, "o");
  fs.writeFileSync(model, writeGlb([inHole("peg", 5)], { unit: "mm", up: "+Z" }));
  const run = (...args) => runNode(MDL, ["fit", ...args]), base = [model, "--against", scan, "--frame", frame, "--out", out];
  for (const [args, says] of [[[], /name the model/], [[model, "--out", out], /--against/], [[model, "--against", scan, "--out", out], /--frame/], [[...base, "--group", "0"], /--group/], [[...base, "--clear", "-1"], /--clear/],
    [[...base, "--allow", "x=1,2,3"], /--allow/], [[...base, "--allow", "x=0,0,0,1,1,1", "--allow", "x=0,0,0,1,1,1"], /twice/], [[model, "--against", model, "--frame", frame, "--out", out], /another/]]) {
    const r = run(...args);
    assert.equal(r.status, 2, args.join(" "));
    assert.match(r.stderr, says);
  }
  const doc = JSON.parse(fs.readFileSync(frame, "utf8"));
  fs.writeFileSync(frame, JSON.stringify({ ...doc, unit: "scan units" }));
  const r = run(...base);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--scale/);
});

test("a second run leaves none of the first one's pictures, and nothing of anybody else's is touched", (t) => {
  const { fit, dir } = bench(t, plate()), first = fit(inHole("peg", 6.25)), out = first.out, model = path.join(dir, "m0.glb");
  fs.writeFileSync(path.join(out, "mine.png"), "mine");
  fs.writeFileSync(model, writeGlb([inHole("other", 5.6)], { unit: "mm", up: "+Z" }));
  assert.equal(runNode(MDL, ["fit", model, "--against", path.join(dir, "scan.ply"), "--frame", path.join(dir, "scan.json"), "--out", out]).status, 0);
  const left = fs.readdirSync(out);
  assert.ok(left.includes("mine.png"));
  assert.ok(!left.some((f) => f.startsWith("peg-")), left.join());
});
