// The modeling area's checker: known shapes against known values, then every
// check on a planted fault and on its clean twin, the readers on each way a
// file can be written and broken, the brief and the profiles, the verdict, and
// the adapter contract on a stand-in tool. Every mesh is made here in code.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { runNode, tempDir } from "./helpers.mjs";

import { readBrief } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/brief.mjs";
import { between, Bvh } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/bvh.mjs";
import { CHECKS } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/catalogue.mjs";
import { checkFile } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/check.mjs";
import { checkRow, validateAdapter, validateReturn, VIEWS } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/contract.mjs";
import { packGlb, writeGlb, writeStl } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/meshes.mjs";
import { loadProfile, profileNames, profileProblems } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/profile.mjs";
import { readModel } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/read/model.mjs";
import { cut } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/read/obj.mjs";
import { clearResult, judgeRows, makeResult } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/result.mjs";
import { run as runCommand } from "../../../plugins/agentic-engineering/skills/modeling/scripts/commands/run.mjs";
import { run as exportCommand } from "../../../plugins/agentic-engineering/skills/modeling/scripts/commands/export.mjs";
import { run as captureCommand } from "../../../plugins/agentic-engineering/skills/modeling/scripts/commands/capture.mjs";
import { run as statsCommand } from "../../../plugins/agentic-engineering/skills/modeling/scripts/commands/stats.mjs";
import { run as probeCommand } from "../../../plugins/agentic-engineering/skills/modeling/scripts/commands/probe.mjs";

const MDL = "plugins/agentic-engineering/skills/modeling/scripts/mdl.mjs";

// ---- shapes, in millimetres with Z up ------------------------------------------------------

const FACES = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
/** A box from one corner to the other, 8 points and 12 triangles, wound outward. */
const box = (name, [a, b, c], [d, e, f]) => ({ name, positions: [a, b, c, d, b, c, d, e, c, a, e, c, a, b, f, d, b, f, d, e, f, a, e, f], indices: FACES.flat() });
const cube = (name = "cube", s = 20) => box(name, [0, 0, 0], [s, s, s]);
/** Several shapes as one part. */
const merge = (name, ...shapes) => {
  const out = { name, positions: [], indices: [] };
  for (const s of shapes) { const base = out.positions.length / 3; out.positions.push(...s.positions); out.indices.push(...s.indices.map((i) => i + base)); }
  return out;
};
const flipped = (s) => ({ ...s, indices: s.indices.map((_, i) => s.indices[i % 3 === 1 ? i + 1 : i % 3 === 2 ? i - 1 : i]) });
const without = (s, ...triangles) => ({ ...s, indices: s.indices.filter((_, i) => !triangles.includes(Math.floor(i / 3))) });
/** A ball standing on the bed. */
function ball(name, r, n = 80, centre = [0, 0, r]) {
  const positions = [centre[0], centre[1], centre[2] - r], indices = [];
  for (let i = 1; i < n; i++) for (let j = 0; j < 2 * n; j++) {
    const a = Math.PI * i / n, b = Math.PI * j / n;
    positions.push(centre[0] + r * Math.sin(a) * Math.cos(b), centre[1] + r * Math.sin(a) * Math.sin(b), centre[2] - r * Math.cos(a));
  }
  positions.push(centre[0], centre[1], centre[2] + r);
  const at = (i, j) => 1 + (i - 1) * 2 * n + (j % (2 * n)), last = positions.length / 3 - 1;
  for (let j = 0; j < 2 * n; j++) {
    indices.push(0, at(1, j + 1), at(1, j), last, at(n - 1, j), at(n - 1, j + 1));
    for (let i = 1; i < n - 1; i++) indices.push(at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i + 1, j));
  }
  return { name, positions, indices };
}

// ---- measuring one ----------------------------------------------------------------------------

/** Write parts to a file and check it; returns the result with `row(id)` beside it. */
function measure(t, parts, { as = "glb", profile = "print", brief = null, bytes = null, ...more } = {}) {
  const file = path.join(tempDir(t), `model.${as}`), list = [parts].flat();
  fs.writeFileSync(file, bytes ?? (as === "glb" ? writeGlb(list, { unit: "mm", up: "+Z" }) : writeStl(list, { unit: "mm", up: "+Z", ascii: true })));
  const found = checkFile(file, { profile: loadProfile(profile), brief: brief && readBrief({ unit: "mm", ...brief }), ...more });
  const result = makeResult({ tool: { name: "test", version: null, mode: "file" }, files: [found.file], ...found });
  return { ...result, row: (id) => result.checks.find((c) => c.id === id) };
}
const near = (got, want, slack, what) => assert.ok(Math.abs(got - want) <= slack, `${what ?? "value"}: ${got} is not ${want} within ${slack}`);
/** The id is `state` on the faulty model and passes on the clean one. */
function planted(t, id, faulty, clean, options = {}, state = "fail") {
  const bad = measure(t, faulty, options).row(id), good = measure(t, clean, { ...options, ...options.clean }).row(id);
  assert.equal(bad?.state, state, `${id} on the fault: ${JSON.stringify(bad)}`);
  assert.equal(good?.state, "pass", `${id} on the clean twin: ${JSON.stringify(good)}`);
  return bad;
}

// ---- known values -----------------------------------------------------------------------------

test("a 20 mm cube measures as one, from a GLB and from an STL", (t) => {
  for (const as of ["glb", "stl"]) {
    const r = measure(t, cube(), { as });
    assert.deepEqual(r.facts.size, { width: 20, depth: 20, height: 20 });
    near(r.facts.volume, 8000, 0.01, "volume");
    near(r.facts.area, 2400, 0.01, "area");
    assert.equal(r.facts.points, 8);
    assert.equal(r.facts.openEdges, 0);
    assert.equal(r.row("overhang").value, 0, "the face on the bed is not an overhang");
    near(r.row("bed.contact").value, 400, 0.01);
    near(r.row("wall").value, 20, 0.001);
    near(r.row("stability").value, 10, 0.001);
    assert.equal(r.checks.filter((c) => c.state === "fail").length, 0);
  }
});

test("a thin fin, a floating slab and a sphere match their known values", (t) => {
  const fin = measure(t, box("fin", [0, 0, 0], [0.6, 20, 20]));
  near(fin.row("wall").value, 0.6, 1e-4);
  assert.equal(fin.row("wall").state, "fail");
  near(fin.facts.wall.thinSharePercent, 100 * 800 / 848, 1, "share of thin area");

  const slab = measure(t, [cube(), box("slab", [0, 0, 30], [20, 20, 35])]);
  assert.equal(slab.facts.shells, 2);
  near(slab.row("overhang").value, 100 * 400 / (2400 + 1200), 0.01, "400 mm2 of overhang");
  assert.match(slab.row("overhang").where, /^slab, /);
  assert.equal(slab.row("parts.floating").value, 1);

  const sphere = measure(t, ball("ball", 20));
  near(sphere.facts.volume, 4 / 3 * Math.PI * 8000, 40, "volume");
  near(sphere.facts.area, 4 * Math.PI * 400, 5, "area");
  near(sphere.row("overhang").value, 100 * (1 - Math.cos(Math.PI / 4)) / 2, 0.7, "the cap past 45 degrees");
  near(sphere.row("wall").value, 40, 0.5, "straight through the middle");
  assert.ok(sphere.row("stability").value < 1, "it rests on what is within 0.05 mm of the bed");
  assert.equal(measure(t, ball("coarse", 20, 24)).row("stability").state, "fail", "and here on one point");
  assert.equal(sphere.row("bed.contact").state, "warn", "a proposed limit only warns");
});

// ---- each check on its fault and its clean twin ---------------------------------------------------

test("surface checks fail on a planted fault and pass its clean twin", (t) => {
  const closed = planted(t, "mesh.closed", without(cube(), 2), cube());
  assert.equal(closed.value, 3);
  assert.match(closed.where, /^cube, .* and 2 more$/);
  // A fin on an edge: three triangles share it.
  const fin = merge("cube", cube());
  fin.positions.push(10, 10, 40);
  fin.indices.push(4, 6, 8);
  assert.equal(planted(t, "mesh.manifold", fin, cube()).value, 1);
  const one = cube();
  [one.indices[1], one.indices[2]] = [one.indices[2], one.indices[1]];
  assert.equal(planted(t, "mesh.winding", one, cube()).value, 3);
  assert.equal(planted(t, "mesh.outward", flipped(cube()), cube()).value, 1);
  assert.equal(planted(t, "mesh.shells", [cube(), box("b", [30, 0, 0], [40, 10, 10])], cube(), { brief: { shells: 1 } }).value, 2);
  assert.equal(planted(t, "faces.count", ball("b", 5, 10), cube(), { brief: { triangles: 12 } }).value, 360);

  const sliver = cube();
  sliver.positions.push(10, 0, 0);
  sliver.indices.push(0, 8, 1);
  assert.equal(planted(t, "faces.degenerate", sliver, cube(), {}, "warn").value, 1);
  const twice = cube();
  twice.indices.push(...twice.indices.slice(0, 3));
  assert.equal(planted(t, "faces.duplicate", twice, cube(), {}, "warn").value, 1);
  assert.equal(measure(t, twice, { brief: { limits: { "faces.duplicate": 0 } } }).row("faces.duplicate").state, "fail", "the brief makes a proposed limit firm");
  const lit = (sign) => ({ name: "a", positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, sign, 0, 0, sign, 0, 0, sign] });
  assert.equal(planted(t, "normals.agree", lit(-1), lit(1), { profile: "gltf" }, "warn").value, 100);
});

test("a cavity is not an inside-out shell, and its wall is measured", (t) => {
  const hollow = merge("hollow", cube(), flipped(box("", [2, 2, 2], [18, 18, 18]))), r = measure(t, hollow);
  assert.equal(r.row("mesh.outward").state, "pass");
  assert.equal(r.facts.cavities, 1);
  near(r.facts.volume, 8000 - 4096, 0.01);
  near(r.row("wall").value, 2, 1e-4);
  assert.equal(r.row("mesh.shell-overlap").value, 0, "a cavity does not overlap its own solid");
  assert.equal(r.row("parts.floating").value, 0);
  // The same inner box wound outward is a second solid buried in the first.
  assert.equal(measure(t, merge("nested", cube(), box("", [2, 2, 2], [18, 18, 18]))).row("mesh.shell-overlap").state, "warn");
});

test("overlapping spheres are manifold, and the result says that proves little", (t) => {
  const two = merge("pair", ball("", 10, 24, [0, 0, 10]), ball("", 10, 24, [12, 0, 10])), r = measure(t, two, { brief: { volume: { value: 8000, tolerancePercent: 10 } } });
  assert.equal(r.row("mesh.manifold").state, "pass");
  assert.match(r.row("mesh.manifold").method, /does not show/);
  const overlap = r.row("mesh.shell-overlap");
  assert.equal(overlap.state, "warn");
  assert.ok(overlap.value > 6 && overlap.value <= 8.01, `the lens is 8 mm thick, found ${overlap.value}`);
  assert.equal(r.row("volume").state, "unmeasured", "the shared part would be counted twice");
  assert.match(r.row("volume").why, /twice/);
  assert.equal(r.row("mesh.self-intersection").state, "unmeasured");
  assert.match(r.row("mesh.self-intersection").why, /a tool's adapter can/);
  const apart = merge("pair", ball("", 10, 24, [0, 0, 10]), ball("", 10, 24, [30, 0, 10]));
  assert.equal(measure(t, apart).row("mesh.shell-overlap").state, "pass");
  // Bars crossing like a plus: no corner of either is in the other.
  const cross = [box("a", [-20, -3, 0], [20, 3, 6]), box("b", [-3, -20, 1], [3, 20, 5])];
  near(measure(t, cross).row("mesh.shell-overlap").value, 3, 0.01, "the middle of b is 3 mm inside a");
  // A shell laid exactly on its own copy.
  assert.equal(measure(t, [cube("a"), cube("b")]).row("mesh.shell-overlap").state, "warn");
});

test("measuring checks fail on a planted fault and pass its clean twin", (t) => {
  const size = { width: 20, depth: 20, height: 30, tolerance: 0.1 }, post = box("post", [-10, -10, 0], [10, 10, 30]);
  assert.equal(planted(t, "size.height", box("post", [-10, -10, 0], [10, 10, 31]), post, { brief: { size } }).value, 31);
  planted(t, "volume", box("post", [-10, -10, 0], [10, 10, 33]), post, { brief: { volume: { value: 12000, tolerancePercent: 5 } } });
  planted(t, "area", box("post", [-10, -10, 0], [10, 10, 40]), post, { brief: { area: { value: 3200, tolerance: 1 } } });
  assert.equal(planted(t, "pivot", box("post", [0, 0, 0], [20, 20, 30]), post, { brief: { pivot: { at: "base-center", tolerance: 0.1 } } }).value, 14.1421);
  assert.equal(planted(t, "pivot", post, box("p", [-10, -10, -15], [10, 10, 15]), { brief: { pivot: { at: "center", tolerance: 0.1 } } }).value, 15);
  planted(t, "grid", box("tile", [0, 0, 0], [503, 500, 40]), box("tile", [0, 0, 0], [500, 500, 40]), { brief: { grid: { step: 250, tolerance: 0.1, axes: ["width", "depth"] } } });

  // The same model lying down: the height runs along another axis.
  const lying = planted(t, "up", box("post", [-10, 0, -10], [10, 30, 10]), post, { brief: { size }, profile: "gltf" });
  assert.match(lying.why, /lying down/);
  assert.equal(measure(t, cube(), { brief: { size: { width: 20, height: 20, tolerance: 1 } }, profile: "gltf" }).row("up").state, "unmeasured", "a cube does not show its up axis");
  assert.equal(measure(t, post, { profile: "gltf" }).row("up").state, "unmeasured", "the format's word is not proof");
  assert.equal(measure(t, post, { brief: { size } }).row("up").state, "pass", "a GLB is +Y by its format, under print too");

  const wrong = planted(t, "unit", box("post", [-10000, -10000, 0], [10000, 10000, 30000]), post, { brief: { size } });
  assert.equal(wrong.value, 1000);
  assert.match(wrong.why, /metres and millimetres/);
  planted(t, "unit", cube("speck", 0.02), cube(), {}, "warn");
});

test("print checks fail on a planted fault and pass its clean twin", (t) => {
  planted(t, "wall", box("sheet", [0, 0, 0], [20, 20, 0.5]), box("sheet", [0, 0, 0], [20, 20, 1]));
  const small = merge("fin", cube("", 40), box("", [50, 0, 0], [50.5, 3, 3]));
  assert.equal(measure(t, small).row("wall").state, "warn", "a thin bit of a thick part is never silent");
  assert.equal(measure(t, small, { brief: { limits: { wall: 0.8 } } }).row("wall").state, "fail", "a brief's wall holds everywhere");
  // A table: the top leans out over one leg; and the same with a 45 degree flare.
  const mushroom = (z) => ({ name: "m", positions: [-5, -5, 0, 5, -5, 0, 5, 5, 0, -5, 5, 0, -15, -15, z, 15, -15, z, 15, 15, z, -15, 15, z], indices: FACES.flat() });
  planted(t, "overhang", mushroom(4), mushroom(10));
  planted(t, "bed.contact", mushroom(10), box("b", [0, 0, 0], [20, 20, 20]), { brief: { limits: { "bed.contact": 200 } } });
  const leaning = (dx) => ({ name: "l", positions: [0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0, dx, 0, 40, 10 + dx, 0, 40, 10 + dx, 10, 40, dx, 10, 40], indices: FACES.flat() });
  const tips = planted(t, "stability", leaning(30), leaning(4));
  near(tips.value, -10, 0.01, "the centre is 10 mm past the edge");
  const floating = planted(t, "parts.floating", [cube("base"), box("arm", [0, 0, 21], [20, 20, 25])], [cube("base"), box("arm", [0, 0, 20], [20, 20, 25])]);
  assert.match(floating.where, /^arm/);
  // A gap a person would not see in a render is still a part held up by nothing.
  planted(t, "parts.floating", [cube("base"), box("arm", [0, 0, 20.3], [20, 20, 25])], [cube("base"), box("arm", [0, 0, 20.05], [20, 20, 25])], { profile: "gltf" }, "warn");
});

test("parts, contacts and clearances are held to the brief", (t) => {
  const seat = box("seat", [0, 0, 20], [40, 40, 24]), leg = (z) => box("leg", [5, 5, 0], [9, 9, z]);
  const names = planted(t, "parts.names", [seat, { ...leg(20), name: "Leg" }], [seat, leg(20)], { brief: { parts: ["seat", "leg"] } });
  assert.equal(names.where, "leg");
  assert.match(names.why, /Leg/);
  const contact = { brief: { contacts: [{ a: "leg", b: "seat", tolerance: 0.1 }] } };
  near(planted(t, "contact.leg~seat", [seat, leg(18.2)], [seat, leg(20)], contact).value, 1.8, 1e-4, "gap");
  near(planted(t, "contact.leg~seat", [seat, leg(21.5)], [seat, leg(20)], contact).value, -1.5, 1e-4, "overlap");
  // One part wholly inside another touches nothing, and is an overlap all the same.
  const buried = measure(t, [cube("a", 40), box("b", [10, 10, 10], [20, 20, 20])], { brief: { clearances: [{ a: "a", b: "b", min: 1 }] } }).row("clearance.a~b");
  assert.equal(buried.state, "fail");
  assert.ok(buried.value <= -10, `${buried.value}`);
  const clearance = { brief: { clearances: [{ a: "leg", b: "seat", min: 0.2, max: 0.5 }] } };
  planted(t, "clearance.leg~seat", [seat, leg(19.9)], [seat, leg(19.7)], clearance);
  planted(t, "clearance.leg~seat", [seat, leg(19)], [seat, leg(19.7)], clearance);
  assert.equal(measure(t, [without(seat, 0), leg(19.7)], clearance).row("clearance.leg~seat").state, "unmeasured", "an open part has no inside to overlap");
  assert.match(measure(t, [seat], contact).row("contact.leg~seat").why, /no part 'leg'/);
  // Its cases are in modeling-insertion.test.mjs; here, that a leg goes in from below and not down through the seat.
  const into = (along) => measure(t, [seat, leg(20)], { brief: { insertions: [{ part: "leg", along }] } }).row("insertion.leg");
  assert.deepEqual(["+Z", "-Z"].map((along) => into(along).state), ["pass", "fail"]);
});

test("the distance between two surfaces agrees with trying every pair of points", () => {
  const a = ball("a", 5, 12, [0, 0, 0]), b = ball("b", 7, 12, [15, 3, 2]), tree = (s) => new Bvh(Float64Array.from(s.positions), Uint32Array.from(s.indices)), d = between(tree(a), tree(b)).distance;
  let points = Infinity;
  for (let i = 0; i < a.positions.length; i += 3) for (let j = 0; j < b.positions.length; j += 3) points = Math.min(points, Math.hypot(a.positions[i] - b.positions[j], a.positions[i + 1] - b.positions[j + 1], a.positions[i + 2] - b.positions[j + 2]));
  assert.ok(d <= points && d > Math.hypot(15, 3, 2) - 12 - 1e-9 && points - d < 0.6, `${d} against ${points}`);
});

// ---- glTF ------------------------------------------------------------------------------------------

/** A glTF document from raw accessors: [{ data (typed array), type, more }] and what uses them. */
function gltf(items, build) {
  const json = { asset: { version: "2.0" }, bufferViews: [], accessors: [], buffers: [] }, chunks = [];
  let o = 0;
  for (const { data, type, view = {}, ...more } of items) {
    const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength), pad = (4 - (b.length % 4)) % 4;
    json.bufferViews.push({ buffer: 0, byteOffset: o, byteLength: b.length, ...view });
    const component = { Int8Array: 5120, Uint8Array: 5121, Int16Array: 5122, Uint16Array: 5123, Uint32Array: 5125, Float32Array: 5126 }[data.constructor.name];
    json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType: component, count: data.length / { SCALAR: 1, VEC2: 2, VEC3: 3 }[type], type, ...more });
    chunks.push(b, Buffer.alloc(pad));
    o += b.length + pad;
  }
  const bin = Buffer.concat(chunks);
  json.buffers.push({ byteLength: bin.length });
  Object.assign(json, { scenes: [{ nodes: [0] }], nodes: [{ name: "a", mesh: 0 }] }, build);
  return { json, bin };
}
const save = (t, name, bytes) => { const file = path.join(tempDir(t), name); fs.writeFileSync(file, bytes); return file; };
/** The unit square as four points, and its two triangles. */
const SQUARE = new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]);
const prim = (attributes, more = {}) => ({ meshes: [{ primitives: [{ attributes, ...more }] }] });

test("a GLB is read with every index type, strips, fans, sparse values and quantized positions", (t) => {
  for (const Kind of [Uint8Array, Uint16Array, Uint32Array]) {
    const { json, bin } = gltf([{ data: SQUARE, type: "VEC3" }, { data: new Kind([0, 1, 2, 0, 2, 3]), type: "SCALAR" }], prim({ POSITION: 0 }, { indices: 1 }));
    assert.equal(readModel(save(t, "a.glb", packGlb(json, bin))).parts[0].triangles.length, 6);
  }
  const area = (json, bin) => { const p = checkFile(save(t, "a.glb", packGlb(json, bin)), { profile: loadProfile("gltf") }); return [p.facts.area, p.checks.find((c) => c.id === "mesh.winding").value]; };
  for (const [mode, order] of [[5, [0, 1, 3, 2]], [6, [0, 1, 2, 3]]]) {
    const { json, bin } = gltf([{ data: SQUARE, type: "VEC3" }, { data: new Uint16Array(order), type: "SCALAR" }], prim({ POSITION: 0 }, { indices: 1, mode }));
    assert.deepEqual(area(json, bin), [1e6, 0], `mode ${mode}`);
  }
  // Sparse: the third corner is moved from (1,1,0) to (2,2,0).
  const sparse = gltf([{ data: SQUARE, type: "VEC3" }, { data: new Uint16Array([0, 1, 2, 0, 2, 3]), type: "SCALAR" }, { data: new Uint16Array([2]), type: "SCALAR" }, { data: new Float32Array([2, 2, 0]), type: "VEC3" }], prim({ POSITION: 0 }, { indices: 1 }));
  sparse.json.accessors[0].sparse = { count: 1, indices: { bufferView: 2, componentType: 5123 }, values: { bufferView: 3 } };
  assert.deepEqual(area(sparse.json, sparse.bin), [2e6, 0]);
  const short = gltf([{ data: new Int16Array([0, 0, 0, 0, 32767, 0, 0, 0, 32767, 32767, 0, 0, 0, 32767, 0, 0]), type: "VEC3", count: 4, normalized: true, view: { byteStride: 8 } }, { data: new Uint16Array([0, 1, 2, 0, 2, 3]), type: "SCALAR" }], prim({ POSITION: 0 }, { indices: 1 }));
  assert.deepEqual(area(short.json, short.bin), [1e6, 0]);
});

test("node transforms, instances and mirrored nodes are measured where they stand", (t) => {
  const c = cube("c", 1), { json, bin } = gltf([{ data: Float32Array.from(c.positions), type: "VEC3" }, { data: Uint16Array.from(c.indices), type: "SCALAR" }], {
    ...prim({ POSITION: 0 }, { indices: 1 }), scenes: [{ nodes: [0] }],
    nodes: [{ name: "rig", scale: [2, 2, 2], children: [1, 2] }, { name: "one", mesh: 0, translation: [1, 0, 0] }, { name: "mirrored", mesh: 0, scale: [-1, 1, 1], rotation: [0, 0, 0, 1] }],
  });
  const r = checkFile(save(t, "a.glb", packGlb(json, bin)), { profile: loadProfile("gltf") }), row = (id) => r.checks.find((x) => x.id === id);
  assert.deepEqual(r.facts.size, { width: 6000, depth: 2000, height: 2000 });
  assert.deepEqual(r.facts.parts.map((p) => p.name), ["one", "mirrored"]);
  assert.deepEqual(r.facts.parts[0].origin, [2000, 0, 0]);
  near(r.facts.volume, 16e9, 1e3, "two cubes of 2 m");
  assert.equal(row("mesh.outward").state, "pass", "a mirrored node is turned back, as a viewer does");
  // A name on a node above the mesh stands for what is under it.
  const brief = readBrief({ unit: "m", parts: ["rig", "one", "mirrored"], clearances: [{ a: "one", b: "mirrored", min: 1.9 }] });
  const named = checkFile(save(t, "a.glb", packGlb(json, bin)), { profile: loadProfile("gltf"), brief });
  assert.equal(named.checks.find((x) => x.id === "parts.names").state, "pass");
  near(named.checks.find((x) => x.id === "clearance.one~mirrored").value, 2000, 1e-3);
});

test("a vertex split at a normal does not open the mesh, and too many splits are said", (t) => {
  const smooth = ball("b", 10, 24), split = { name: "b", positions: smooth.indices.flatMap((i) => smooth.positions.slice(3 * i, 3 * i + 3)) };
  const bad = planted(t, "vertices.split", split, smooth, { profile: "gltf" }, "warn");
  assert.equal(bad.value, 3);
  assert.equal(measure(t, split).row("mesh.closed").state, "pass");
  assert.equal(measure(t, cube(), { profile: "gltf" }).row("vertices.split").state, "unmeasured");
});

test("UV checks fail on a planted fault and pass its clean twin", (t) => {
  // V counts down in glTF, so the picture is upright when v falls as y grows.
  const upright = [0, 1, 1, 1, 1, 0, 0, 0];
  const square = (uv) => { const { json, bin } = gltf([{ data: SQUARE, type: "VEC3" }, { data: new Uint16Array([0, 1, 2, 0, 2, 3]), type: "SCALAR" }, ...(uv ? [{ data: Float32Array.from(uv), type: "VEC2" }] : [])], prim({ POSITION: 0, ...(uv ? { TEXCOORD_0: 2 } : {}) }, { indices: 1 })); return packGlb(json, bin); };
  const row = (uv, id) => measure(t, [], { profile: "gltf", bytes: square(uv) }).row(id);
  for (const [id, fault] of [["uv.present", null], ["uv.present", [0, 0, 0, 0, 0, 0, 0, 0]], ["uv.range", upright.map((v) => 3 * v)], ["uv.flipped", upright.map((v, i) => (i % 2 ? v : 1 - v))]]) {
    assert.equal(row(fault, id).state, "warn", `${id} on ${fault}`);
    assert.equal(row(upright, id).state, "pass", id);
  }
  assert.equal(row(null, "uv.range").state, "unmeasured");
});

test("compressed geometry is unmeasured, and never passes", (t) => {
  const draco = gltf([{ data: SQUARE, type: "VEC3" }], { ...prim({ POSITION: 0 }, { extensions: { KHR_draco_mesh_compression: { bufferView: 0, attributes: { POSITION: 0 } } } }), extensionsRequired: ["KHR_draco_mesh_compression"] });
  delete draco.json.accessors[0].bufferView;
  const meshopt = gltf([{ data: SQUARE, type: "VEC3", view: { extensions: { EXT_meshopt_compression: { buffer: 0, byteLength: 4, count: 4 } } } }], { ...prim({ POSITION: 0 }), extensionsRequired: ["EXT_meshopt_compression"] });
  for (const [{ json, bin }, word] of [[draco, /Draco/], [meshopt, /meshopt/]]) for (const profile of profileNames()) {
    const r = measure(t, [], { profile, bytes: packGlb(json, bin), brief: { parts: ["a"] } });
    assert.equal(r.verdict, "incomplete");
    assert.deepEqual(r.checks.filter((c) => c.state !== "unmeasured").map((c) => c.id), ["parts.names"], "only the names can be read");
    assert.match(r.row("mesh.closed").why, word);
  }
});

test("a .gltf reads its buffers from beside it or inside it, and from nowhere else", (t) => {
  const { json, bin } = gltf([{ data: SQUARE, type: "VEC3" }, { data: new Uint16Array([0, 1, 2, 0, 2, 3]), type: "SCALAR" }], prim({ POSITION: 0 }, { indices: 1 }));
  const dir = tempDir(t), home = path.join(dir, "home"), at = (uri) => { json.buffers[0].uri = uri; const f = path.join(home, "a.gltf"); fs.writeFileSync(f, JSON.stringify(json)); return () => readModel(f); };
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(home, "my data.bin"), bin);
  fs.writeFileSync(path.join(dir, "secret.bin"), bin);
  assert.equal(at("my%20data.bin")().parts.length, 1);
  assert.equal(at(`data:application/octet-stream;base64,${bin.toString("base64")}`)().parts.length, 1);
  for (const uri of ["../secret.bin", "%2e%2e/secret.bin", "..\\secret.bin", path.join(dir, "secret.bin"), "file:///etc/passwd", "https://example.com/a.bin", "/etc/passwd"]) assert.throws(at(uri), /outside the model's own folder/, uri);
  assert.throws(at("gone.bin"), /cannot be read beside it/);
});

// ---- STL and OBJ ---------------------------------------------------------------------------------------

test("STL is read in both forms, and a binary one that starts with 'solid' is not taken for text", (t) => {
  const binary = writeStl([cube()], { unit: "mm", up: "+Z" });
  binary.write("solid facet", 0);
  const a = readModel(save(t, "a.stl", binary)), b = readModel(save(t, "b.stl", writeStl([cube("one"), box("two", [30, 0, 0], [31, 1, 1])], { unit: "mm", up: "+Z", ascii: true })));
  assert.equal(a.parts[0].triangles.length, 36);
  assert.equal(a.named, false);
  assert.deepEqual(b.parts.map((p) => p.name), ["one", "two"]);
  const r = measure(t, [], { as: "stl", bytes: binary, brief: { parts: ["cube"] } });
  assert.equal(r.row("parts.names").state, "unmeasured");
  assert.equal(r.verdict, "incomplete");
});

const objCube = (faces) => ["v 0 0 0", "v 1 0 0", "v 1 1 0", "v 0 1 0", "v 0 0 1", "v 1 0 1", "v 1 1 1", "v 0 1 1", ...faces].join("\n");
const QUADS = ["f 1 4 3 2", "f 5 6 7 8", "f 1 2 6 5", "f 2 3 7 6", "f 3 4 8 7", "f 4 1 5 8"];

test("an OBJ keeps its polygons: quad share and valence, on a fault and its clean twin", (t) => {
  const brief = { limits: { "quads.share": 95, "quads.valence": 90 } }, grid = [];
  // A closed torus of quads: every vertex has four edges.
  const n = 8, id = (i, j) => (i % n) * n + (j % n) + 1;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const a = 2 * Math.PI * i / n, b = 2 * Math.PI * j / n; grid.push(`v ${(3 + Math.cos(b)) * Math.cos(a)} ${(3 + Math.cos(b)) * Math.sin(a)} ${Math.sin(b)}`); }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) grid.push(`f ${id(i, j)} ${id(i + 1, j)} ${id(i + 1, j + 1)} ${id(i, j + 1)}`);
  const of = (text) => measure(t, [], { as: "obj", bytes: text, brief });
  const torus = of(grid.join("\n")), cubed = of(objCube(QUADS)), cutUp = of(objCube(["f 1 4 3", "f 1 3 2", ...QUADS.slice(1)]));
  assert.equal(torus.row("quads.share").state, "pass");
  assert.equal(torus.row("quads.valence").state, "pass");
  assert.equal(torus.row("mesh.outward").state, "pass");
  assert.equal(cubed.row("quads.valence").state, "fail", "a cube's corners have three edges");
  assert.deepEqual(cubed.facts.valence, { 3: 8 });
  assert.equal(cutUp.row("quads.share").state, "fail");
  assert.equal(measure(t, cube(), { brief }).row("quads.share").state, "unmeasured", "a GLB keeps only triangles");
});

test("OBJ groups are parts, relative indices count back, and a surface cut into groups is still closed", (t) => {
  const r = measure(t, [], { as: "obj", bytes: objCube(["g bottom", QUADS[0], "g rest", "f -4 -3 -2 -1", ...QUADS.slice(2)]) });
  assert.deepEqual(r.facts.parts.map((p) => p.name), ["bottom", "rest"]);
  assert.equal(r.row("mesh.closed").value, 0);
  near(r.facts.volume, 1, 1e-9);
  // An L: a fan from its first corner would cover ground outside it.
  const l = [[1, 1], [0, 1], [0, 0], [2, 0], [2, 2], [1, 2]].map(([x, y]) => [x, y, 0]);
  const area = cut(l).reduce((s, [a, b, c]) => s + Math.abs((l[b][0] - l[a][0]) * (l[c][1] - l[a][1]) - (l[b][1] - l[a][1]) * (l[c][0] - l[a][0])) / 2, 0);
  assert.equal(area, 3);
});

// ---- broken files ---------------------------------------------------------------------------------------

test("a broken or cut-short file is exit 2 with one sentence, never a stack trace", (t) => {
  const glb = writeGlb([cube()], { unit: "mm", up: "+Z" }), stl = writeStl([cube()], { unit: "mm", up: "+Z" }), text = writeStl([cube()], { unit: "mm", up: "+Z", ascii: true });
  const edited = (fn, more = {}) => { const { json, bin } = gltf([{ data: SQUARE, type: "VEC3" }, { data: new Uint16Array([0, 1, 2, 0, 2, 3]), type: "SCALAR" }], prim({ POSITION: 0 }, { indices: 1 })); fn(json, bin); return packGlb(json, more.bin ?? bin); };
  const files = {
    "cut.glb": glb.subarray(0, glb.length - 40), "short.glb": glb.subarray(0, 10), "noise.glb": Buffer.from("not a model at all, not even a little"), "empty.stl": Buffer.alloc(0),
    "cut.stl": stl.subarray(0, stl.length - 7), "cut-text.stl": text.subarray(0, text.length - 60), "none.stl": Buffer.alloc(84),
    "nan.stl": (() => { const b = Buffer.from(stl); b.writeFloatLE(NaN, 96); return b; })(),
    "json.gltf": "{ not json", "old.gltf": '{"asset":{"version":"1.0"}}', "nothing.gltf": '{"asset":{"version":"2.0"}}', "list.gltf": '{"asset":{"version":"2.0"},"nodes":5}',
    "index.glb": edited((j, bin) => bin.writeUInt16LE(9, 48)), "huge.glb": edited((j) => { j.accessors[0].count = 4e9; }), "past.glb": edited((j) => { j.accessors[0].count = 5; }),
    "zeros.glb": edited((j) => { delete j.accessors[0].bufferView; j.accessors[0].count = 1e9; }), "loop.glb": edited((j) => { j.nodes[0].children = [0]; }), "child.glb": edited((j) => { j.nodes[0].children = 7; }),
    "missing.glb": edited((j) => { j.nodes[0].mesh = 4; }), "type.glb": edited((j) => { j.accessors[0].componentType = 1; }), "matrix.glb": edited((j) => { j.nodes[0].matrix = [1, 2]; }),
    "far.obj": "v 0 0 0\nv 1 0 0\nf 1 2 9\n", "words.obj": "v a b c\n", "none.obj": "# nothing\n", "flat.obj": "v 0 0 0\nv 1 0 0\nv 2 0 0\nf 1 2 3\n", "part.step": "ISO-10303-21;",
  };
  const dir = tempDir(t);
  for (const [name, bytes] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), bytes);
    assert.throws(() => checkFile(path.join(dir, name), { profile: loadProfile("print") }), (e) => e.name === "MdlError" && e.code === 2 && !/\n\s+at /.test(e.message), name);
  }
  const cli = runNode(MDL, ["check", path.join(dir, "cut.glb"), "--profile", "print"], { timeout: 30000 });
  assert.equal(cli.status, 2);
  assert.match(cli.stderr, /cut short/);
  assert.doesNotMatch(cli.stderr, /\n\s+at /);
});

// ---- brief, profiles, verdict -----------------------------------------------------------------------------

test("a required check that was not measured makes the verdict incomplete, and is named", (t) => {
  const r = measure(t, cube(), { brief: { requires: ["mesh.self-intersection"] } });
  assert.equal(r.checks.filter((c) => c.state === "fail").length, 0);
  assert.equal(r.verdict, "incomplete");
  assert.match(r.summary, /required but not measured: mesh\.self-intersection/);
  const plain = measure(t, cube());
  assert.equal(plain.verdict, "pass");
  assert.match(plain.summary, /2 unmeasured \(mesh\.self-intersection, up\)|1 unmeasured \(mesh\.self-intersection\)/, "a pass still says what was not measured");
  assert.equal(measure(t, cube(), { profile: "gltf", brief: { requires: ["overhang"] } }).verdict, "incomplete", "a check nobody set a limit for was not measured either");
  assert.equal(measure(t, without(cube(), 0), { brief: { requires: ["mesh.self-intersection"] } }).verdict, "fail", "a failure is a failure first");
  assert.equal(judgeRows([checkRow({ id: "size.width", state: "pass", value: 1, method: "m" }), checkRow({ id: "size.height", state: "unmeasured", why: "w" })], ["size"]).verdict, "incomplete");
  assert.equal(judgeRows([], []).verdict, "incomplete");
});

test("a brief is refused whole when anything in it is unknown or out of shape", () => {
  const sound = { unit: "cm", size: { width: 2, tolerance: 0.1 }, volume: { value: 8, tolerancePercent: 10 }, limits: { wall: 0.1, "bed.contact": 1 } }, b = readBrief(sound);
  assert.deepEqual(b.size.width.range, [19, 21]);
  assert.deepEqual(b.volume, [7200, 8800]);
  assert.deepEqual(b.limits, { wall: 1, "bed.contact": 100 });
  assert.deepEqual(b.requires.sort(), ["bed.contact", "size", "volume", "wall"]);
  for (const [doc, word] of [
    [{}, /unit is missing/], [{ unit: "mm", colour: 1 }, /colour is not a key/], [{ unit: "mm", size: { widht: 1, tolerance: 1 } }, /widht/], [{ unit: "mm", size: { width: 1 } }, /one of tolerance/],
    [{ unit: "yd" }, /'yd'/], [{ unit: "mm", limits: { size: 3 } }, /limits\.size/], [{ unit: "mm", limits: { constructor: 3 } }, /limits\.constructor/], [{ unit: "mm", requires: ["wal"] }, /'wal'/],
    [{ unit: "mm", parts: ["a"], contacts: [{ a: "a", b: "c", tolerance: 1 }] }, /does not list/], [{ unit: "mm", shells: 1.5 }, /whole/], [[], /not a JSON object/], [{ unit: "mm", clearances: [{ a: "a", b: "b", min: 2, max: 1 }] }, /max/],
  ]) assert.throws(() => readBrief(doc), word);
});

test("every shipped profile is sound, and a proposed limit can only warn", (t) => {
  assert.deepEqual(profileNames(), ["gltf", "print"]);
  for (const name of profileNames()) {
    const profile = loadProfile(name);
    assert.deepEqual(profileProblems(profile, name), []);
    for (const [id, spec] of Object.entries(profile.limits)) assert.ok(spec.source, id);
  }
  const holed = { ...loadProfile("print"), limits: { "mesh.closed": { limit: 0, source: "proposed" } }, required: [] };
  const file = save(t, "a.glb", writeGlb([without(cube(), 0)], { unit: "mm", up: "+Z" }));
  assert.equal(checkFile(file, { profile: holed }).checks.find((c) => c.id === "mesh.closed").state, "warn");
  assert.match(profileProblems({ ...holed, limits: { "mesh.closed": { limit: 0 } } }, "print").join(), /source/);
  const loose = checkFile(file, { profile: loadProfile("print"), brief: readBrief({ unit: "mm", limits: { "mesh.closed": 3 } }) });
  assert.match(loose.warnings.join(), /loosens mesh\.closed from 0 to 3/);
});

// ---- the command --------------------------------------------------------------------------------------------

test("mdl.mjs check: exit codes, the result file, and no deleting what is not a result", (t) => {
  const dir = tempDir(t), good = path.join(dir, "good.glb"), bad = path.join(dir, "bad.stl"), out = path.join(dir, "r.json"), check = (...args) => runNode(MDL, ["check", ...args]);
  fs.writeFileSync(good, writeGlb([cube()], { unit: "mm", up: "+Z" }));
  fs.writeFileSync(bad, writeStl([without(cube(), 0)], { unit: "mm", up: "+Z" }));
  const pass = check(good, "--profile", "print", "--result", out);
  assert.equal(pass.status, 0, pass.stderr);
  assert.match(pass.stdout, /unmeasured \(/);
  const doc = JSON.parse(fs.readFileSync(out, "utf8"));
  for (const key of ["schema", "tool", "ran", "verdict", "source", "files", "checks", "changed", "warnings"]) assert.ok(key in doc, key);
  assert.match(doc.files[0].sha256, /^[0-9a-f]{64}$/);
  assert.equal(check(good, "--profile", "nope", "--result", out).status, 2);
  assert.equal(fs.existsSync(out), false, "the old pass is gone when the new check could not run");
  assert.equal(check(bad, "--profile", "print", "--json").status, 1);
  fs.writeFileSync(out, '{"mine":true}');
  assert.equal(check(good, "--profile", "print", "--result", out).status, 2);
  assert.equal(check(good, "--profile", "print", "--result", good).status, 2);
  assert.equal(fs.readFileSync(out, "utf8"), '{"mine":true}');
  assert.ok(fs.existsSync(good));
  for (const args of [[], ["check"], ["nope"], ["constructor"], ["check", good], ["check", good, "--profile", "print", "--unit", "mm"], ["probe", "maya"], ["run", "blender"]]) assert.equal(runNode(MDL, args).status, 2, args.join(" "));
  for (const args of [["--help"], ["check", "--help"], ["profiles"], ["profiles", "print"], ["profiles", "--checks"], ["run", "--help"], ["capture", "--help"]]) assert.equal(runNode(MDL, args).status, 0, args.join(" "));
  assert.throws(() => clearResult(path.join(dir, "a.txt")), /must end in \.json/);
});

// ---- adapters -------------------------------------------------------------------------------------------------

/** A table with one stand-in tool, whose verbs the test writes. The module is a real file: loading is part of the contract. */
function standIn(t, source) {
  const file = path.join(tempDir(t), "adapter.mjs");
  fs.writeFileSync(file, `import fs from "node:fs"; import path from "node:path";
    const tool = { name: "fake", version: "1.0", mode: "headless" }, no = { unsupported: "it cannot" };
    export const adapter = { contract: 1, name: "fake", title: "Fake", verbs: { probe: no, run: no, stats: no, export: no, capture: no, ${source} } };`);
  return { adapters: { fake: file, gone: path.join(path.dirname(file), "none.mjs") } };
}
/** Run a command in this process with its output kept off the test's. */
async function quiet(command, argv, deps) {
  const write = process.stdout.write;
  let out = "";
  process.stdout.write = (s) => { out += s; return true; };
  try { return { status: await command(argv, deps), out }; } finally { process.stdout.write = write; }
}

test("run hands the adapter its script, parameters and flags, checks the file, and writes the result last", async (t) => {
  const dir = tempDir(t), script = path.join(dir, "s.py"), out = path.join(dir, "out"), glb = writeGlb([cube()], { unit: "mm", up: "+Z" }).toString("base64");
  fs.writeFileSync(script, "make a cube");
  const deps = standIn(t, `run: { input: "optional", flags: { "allow-document": { type: "bool", help: "work on the open document" } }, call: async (ctx) => {
    fs.writeFileSync(path.join(ctx.outDir, "ctx.json"), JSON.stringify(ctx));
    if (ctx.params.fail) return { tool, ran: false, error: "the script threw", log: "Traceback" };
    fs.writeFileSync(path.join(ctx.outDir, "m.glb"), Buffer.from("${glb}", "base64"));
    return { tool, files: [{ path: "m.glb", unit: "m", up: "+Y", role: "model" }], changed: ["cube"], preview: true, checks: [{ id: "mesh.self-intersection", state: "pass", value: 0, method: "BVH" }, { id: "wall", state: "pass", value: 99, method: "guess" }] };
  } }`);
  const brief = path.join(dir, "b.json");
  fs.writeFileSync(brief, JSON.stringify({ unit: "mm", requires: ["mesh.self-intersection"] }));
  const done = await quiet(runCommand, ["fake", script, "--out", out, "--set", "wall=2.4", "--set", "name=lid", "--allow-document", "--profile", "print", "--brief", brief], deps);
  assert.equal(done.status, 0, done.out);
  const ctx = JSON.parse(fs.readFileSync(path.join(out, "ctx.json"), "utf8")), result = JSON.parse(fs.readFileSync(path.join(out, "run.result.json"), "utf8"));
  assert.deepEqual([ctx.params, ctx.flags, ctx.script.text, ctx.input, ctx.timeoutMs], [{ wall: 2.4, name: "lid" }, { allowDocument: true }, "make a cube", null, 600000]);
  assert.deepEqual([result.ran, result.verdict, result.source.script, result.files[0].path, result.changed, result.preview], [true, "pass", "s.py", "m.glb", ["cube"], true]);
  assert.equal(result.checks.find((c) => c.id === "mesh.self-intersection").method, "BVH", "the tool fills in what the file cannot show");
  assert.equal(result.checks.find((c) => c.id === "wall").value, 20, "and never replaces what was measured");

  const failed = await quiet(runCommand, ["fake", script, "--out", out, "--set", "fail=true", "--profile", "print"], deps);
  const after = JSON.parse(fs.readFileSync(path.join(out, "run.result.json"), "utf8"));
  assert.deepEqual([failed.status, after.ran, after.verdict, after.error], [1, false, null, "the script threw"]);
  const unjudged = await quiet(runCommand, ["fake", script, "--out", out], standIn(t, "run: { call: async () => ({ tool }) }"));
  assert.equal(unjudged.status, 0);
  assert.match(unjudged.out, /nothing was judged/);
  const none = await quiet(runCommand, ["fake", script, "--out", out, "--profile", "print"], standIn(t, "run: { call: async () => ({ tool }) }"));
  assert.equal(none.status, 1, "a profile and no model is incomplete");
});

test("the other verbs, an unsupported one, a missing adapter, and files outside the folder", async (t) => {
  const dir = tempDir(t), out = path.join(dir, "out");
  const deps = standIn(t, `probe: { call: async () => ({ found: true, version: "1.0", mode: "live", notes: ["here"] }) }, stats: { call: async () => ({ tool, facts: { polygons: { quad: 6 } }, skipped: ["creases: none kept"] }) },
    export: { formats: ["glb", "stl"], call: async (ctx) => { fs.writeFileSync(path.join(ctx.outDir, "..", "out.glb"), "x"); return { tool, files: [{ path: "../out.glb", unit: "m", up: "+Y", role: "model" }] }; } },
    capture: { call: async (ctx) => ({ tool, files: ctx.views.map((view) => { fs.writeFileSync(path.join(ctx.outDir, view + ".png"), "x"); return { path: view + ".png", role: "picture", view }; }) }) }`);
  assert.equal((await quiet(probeCommand, ["fake"], deps)).status, 0);
  const all = await quiet(probeCommand, [], deps);
  assert.equal(all.status, 0);
  assert.match(all.out, /gone\s+not ready: the gone adapter is not installed/);
  await assert.rejects(quiet(probeCommand, ["gone"], deps), { name: "MdlError", code: 2 });
  assert.match((await quiet(statsCommand, ["fake"], deps)).out, /creases|tool/);
  await assert.rejects(quiet(exportCommand, ["fake", "--out", out], deps), /outside the output folder/);
  await assert.rejects(quiet(exportCommand, ["fake", "--out", out, "--format", "step"], deps), /it writes glb, stl/);
  await assert.rejects(quiet(exportCommand, ["fake", "--out", out, "--name", "../x"], deps), /plain file name/);
  await assert.rejects(quiet(runCommand, ["fake", "s.py", "--out", out], deps), /Fake does not do 'run': it cannot/);
  assert.equal((await quiet(captureCommand, ["fake", "--out", out], deps)).status, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(out, "capture.result.json"), "utf8")).files.length, 6);
  await assert.rejects(quiet(captureCommand, ["fake", "--out", out, "--views", "under"], deps), /no view 'under'/);
  assert.equal(Object.keys(VIEWS).length, 12);
});

test("an adapter or a return that breaks the contract is refused with what is wrong", () => {
  const no = { unsupported: "x" }, sound = { contract: 1, name: "a", title: "A", verbs: { probe: no, run: no, stats: no, export: no, capture: no } };
  assert.equal(validateAdapter(sound, "a"), sound);
  assert.throws(() => validateAdapter({ ...sound, verbs: { ...sound.verbs, run: undefined } }, "a"), /verbs\.run is missing/);
  assert.throws(() => validateAdapter({ ...sound, verbs: { ...sound.verbs, run: { call() {}, flags: { out: { type: "string", help: "h" } } } } }, "a"), /--out is the command's own/);
  assert.throws(() => validateAdapter({ ...sound, verbs: { ...sound.verbs, export: { call() {} } } }, "a"), /formats/);
  const tool = { name: "a", version: null, mode: "live" };
  assert.throws(() => validateReturn("run", { tool, ran: false }, "A"), /needs an error/);
  assert.throws(() => validateReturn("run", { tool, files: [{ path: "a.glb", unit: "mm", up: "+Z", role: "model" }] }, "A"), /always unit m and up \+Y/);
  assert.throws(() => validateReturn("probe", { found: false }, "A"), /needs a why/);
  assert.throws(() => checkRow({ id: "wall", state: "pass", method: "m" }), /needs the value/);
  assert.throws(() => checkRow({ id: "wall", state: "unmeasured" }), /needs a why/);
});

test("the mesh writers scale, turn, and refuse what would make a broken file", (t) => {
  const inMetres = box("bar", [0, 0, 0], [0.01, 0.02, 0.03]);
  for (const [as, bytes] of [["glb", writeGlb([inMetres], { unit: "m", up: "+Z" })], ["stl", writeStl([inMetres], { unit: "m", up: "+Z" })]]) assert.deepEqual(measure(t, [], { as, bytes }).facts.size, { width: 10, depth: 20, height: 30 });
  assert.throws(() => writeGlb([{ name: "a", positions: [0, 0, NaN] }], { unit: "m", up: "+Z" }), /finite/);
  assert.throws(() => writeGlb([{ ...inMetres, indices: [0, 1, 99] }], { unit: "m", up: "+Z" }), /index 99/);
  assert.throws(() => writeGlb([], { unit: "m", up: "+Z" }), /no parts/);
});

test("every check in the catalogue is exercised above by name", () => {
  const text = fs.readFileSync(import.meta.filename, "utf8");
  for (const id of Object.keys(CHECKS)) assert.ok(text.includes(`"${id}`), `${id} has no case`);
});

test("a tool's own rows fail a run and never pass one that no profile judged", () => {
  const tool = { name: "x", version: null, mode: "live" }, row = (state) => checkRow({ id: "mesh.self-intersection", state, value: 1, method: "asked the tool" });
  const [good, bad, held] = [["pass", false], ["fail", false], ["pass", true]].map(([state, profiled]) => makeResult({ tool, checks: [row(state)], profiled }));
  assert.deepEqual([good.verdict, bad.verdict, held.verdict], [null, "fail", "pass"]);
  assert.match(good.summary, /^not judged, no profile was named/);
  assert.equal("profiled" in good, false, "it shapes the verdict and is not a field of the result");
});
