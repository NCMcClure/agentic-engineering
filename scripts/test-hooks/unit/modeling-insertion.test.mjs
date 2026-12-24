// The insertion check: can a part be put where the model has it, along a
// straight line. Known openings, hooks and seats, the axes of each format, the
// brief's refusals, and random pairs against a stepped overlap test that
// shares no code with the checker. Every mesh is made here in code.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { tempDir } from "./helpers.mjs";

import { BRIEF_HELP, readBrief } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/brief.mjs";
import { checkFile } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/check.mjs";
import { writeGlb, writeStl } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/meshes.mjs";
import { loadProfile } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/profile.mjs";
import { makeResult } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/result.mjs";

// ---- shapes, in millimetres with Z up ------------------------------------------------------

const FACES = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
const box = (name, [a, b, c], [d, e, f]) => ({ name, positions: [a, b, c, d, b, c, d, e, c, a, e, c, a, b, f, d, b, f, d, e, f, a, e, f], indices: FACES.flat() });
const without = (s, triangle) => ({ ...s, indices: s.indices.filter((_, i) => Math.floor(i / 3) !== triangle) });
const moved = (s, fn, name = s.name) => ({ ...s, name, positions: Array.from({ length: s.positions.length / 3 }, (_, i) => fn(s.positions.slice(3 * i, 3 * i + 3))).flat() });
const turned = (deg) => { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); return ([x, y, z]) => [c * x - s * y, s * x + c * y, z]; };

/** A solid of the cells of an uneven grid that `filled(x, y, z)` says yes to, asked at each cell's middle. */
function cells(name, xs, ys, zs, filled) {
  const grid = [xs, ys, zs], out = { name, positions: [], indices: [] }, ids = new Map();
  const full = (c) => c.every((v, k) => v >= 0 && v < grid[k].length - 1) && filled(...c.map((v, k) => (grid[k][v] + grid[k][v + 1]) / 2));
  const point = (c) => { const key = c.join(); if (!ids.has(key)) { ids.set(key, ids.size); out.positions.push(...c.map((v, k) => grid[k][v])); } return ids.get(key); };
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) for (let l = 0; l < zs.length - 1; l++) {
    const c = [i, j, l];
    if (!full(c)) continue;
    for (let k = 0; k < 3; k++) for (const side of [0, 1]) {
      if (full(c.map((v, m) => (m === k ? v + (side ? 1 : -1) : v)))) continue;
      const u = (k + 1) % 3, w = (k + 2) % 3, at = (du, dw) => { const p = [...c]; p[k] += side; p[u] += du; p[w] += dw; return point(p); };
      const q = side ? [at(0, 0), at(1, 0), at(1, 1), at(0, 1)] : [at(0, 0), at(0, 1), at(1, 1), at(1, 0)];
      out.indices.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
  }
  return out;
}
const within = (v, a, b) => v > a && v < b;
/** An L, 40 by 40 with arms 12 wide, `less` smaller on every side. */
const inL = (x, y, less = 0) => (within(x, less, 40 - less) && within(y, less, 12 - less)) || (within(x, less, 12 - less) && within(y, less, 40 - less));
const elbow = (z0, z1) => cells("insert", [0, 12, 40], [0, 12, 40], [z0, z1], (x, y) => inL(x, y));
/** A plate from z 0 to 5 with the L cut through it, `less` smaller a side; below 0 is a gap. */
const opening = (less, name = "frame") => cells(name, [-10, less, 12 - less, 40 - less, 50], [-10, less, 12 - less, 40 - less, 50], [0, 5], (x, y) => !inL(x, y, less));
/** A closed prism with a round outline, or a plate with a round hole in it when `outer` is given. */
function round(name, r, z0, z1, n = 48, outer = null) {
  const out = { name, positions: [], indices: [] };
  const ring = (radius, z) => { const base = out.positions.length / 3; for (let i = 0; i < n; i++) out.positions.push(radius * Math.cos(2 * Math.PI * i / n), radius * Math.sin(2 * Math.PI * i / n), z); return base; };
  const band = (a, b) => { for (let i = 0; i < n; i++) { const j = (i + 1) % n; out.indices.push(a + i, a + j, b + j, a + i, b + j, b + i); } };
  const low = ring(r, z0), high = ring(r, z1);
  if (outer) { const lo = ring(outer, z0), ho = ring(outer, z1); band(lo, ho); band(ho, high); band(high, low); band(low, lo); return out; }
  band(low, high);
  const mid = out.positions.push(0, 0, z0, 0, 0, z1) / 3 - 2;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; out.indices.push(mid, low + j, low + i, mid + 1, high + i, high + j); }
  return out;
}

// ---- measuring one ----------------------------------------------------------------------------

function measure(t, parts, insertion, { as = "glb", bytes = null, brief = {}, ...more } = {}) {
  const file = path.join(tempDir(t), `model.${as}`);
  fs.writeFileSync(file, bytes ?? (as === "glb" ? writeGlb(parts, { unit: "mm", up: "+Z" }) : writeStl(parts, { unit: "mm", up: "+Z", ascii: true })));
  const found = checkFile(file, { profile: loadProfile("print"), brief: readBrief({ unit: "mm", insertions: [insertion].flat(), ...brief }), ...more });
  return makeResult({ tool: { name: "test", version: null, mode: "file" }, files: [found.file], ...found });
}
const rowOf = (result, id = "insertion.insert") => result.checks.find((c) => c.id === id);
const judge = (t, parts, insertion, options) => rowOf(measure(t, parts, { part: "insert", along: "-Z", ...insertion }, options));
const near = (got, want, slack, what) => assert.ok(Math.abs(got - want) <= slack, `${what ?? "value"}: ${got} is not ${want} within ${slack}`);
const state = (row, want, what) => assert.equal(row?.state, want, `${what ?? ""} ${JSON.stringify(row)}`);

// ---- what blocks and what does not ----------------------------------------------------------------

test("an L passes its own opening and not one 3 mm smaller a side", (t) => {
  const free = judge(t, [elbow(-30, -10), opening(-0.2)], { past: ["frame"] });
  state(free, "pass");
  assert.equal(free.value, 0);
  assert.match(free.method, /straight path/);
  assert.match(free.method, /no turning or tilting/);
  const tight = judge(t, [elbow(-30, -10), opening(3)], { past: ["frame"] });
  state(tight, "fail");
  // A strip 3 wide; in the corner a slightly larger circle fits: 2 * 3 * sqrt2 / (1 + sqrt2).
  near(tight.value, 6 * Math.SQRT2 / (1 + Math.SQRT2), 0.08);
  assert.equal(tight.limit, 0.02);
  assert.match(tight.where, /^frame, /);
  assert.match(tight.why, / 35 mm before/, "its front is at -30 and meets the plate's top at 5");
});

test("the distance is from the end position to where the two first meet", (t) => {
  const why = judge(t, [box("insert", [0, 0, 0], [10, 10, 4]), box("bar", [5, -5, 20], [30, 15, 22])], {}).why;
  assert.match(why, /22 mm before/, "the front face at 0 meets the top of the bar at 22");
});

test("a rib that no vertex comes near blocks: the crossing is edge against edge", (t) => {
  // The rib's ends are past the L on both sides, and none of the L's corners is over it.
  const rib = box("rib", [-5, 5, 1], [45, 6, 3]), row = judge(t, [elbow(-30, -10), opening(-0.2), rib], {});
  state(row, "fail");
  near(row.value, 1, 0.03);
  assert.match(row.where, /^rib, /);
  // A cross in a cross-shaped hole, turned: the arms' long edges cut the hole's corners.
  const cross = (x, y, a, b) => (Math.abs(x) < a && Math.abs(y) < b) || (Math.abs(x) < b && Math.abs(y) < a);
  const key = cells("insert", [-20, -4, 4, 20], [-20, -4, 4, 20], [-30, -10], (x, y) => cross(x, y, 20, 4));
  const g = [-30, -20.5, -4.5, 4.5, 20.5, 30], hole = cells("frame", g, g, [0, 5], (x, y) => !cross(x, y, 20.5, 4.5));
  state(judge(t, [key, hole], {}), "pass");
  state(judge(t, [moved(key, turned(4)), hole], {}), "fail");
  // Two crossed bars, one ending under the other.
  state(judge(t, [box("insert", [-50, -1, -10], [50, 1, -8]), box("bar", [-1, -50, 0], [1, 50, 2])], {}), "fail");
});

test("a snug peg passes, and one that is too big by more than the tolerance does not", (t) => {
  const plate = round("plate", 5, 0, 8, 48, 20);
  for (const deg of [0, 11.3]) {
    const peg = (r) => moved(round("insert", r, 0, 20), turned(deg));
    const plateAt = moved(plate, turned(deg));
    state(judge(t, [peg(4.99), plateAt], {}), "pass", `0.01 mm gap, ${deg} degrees`);
    state(judge(t, [peg(5), plateAt], {}), "pass", `no gap at all, ${deg} degrees`);
    state(judge(t, [moved(peg(5.2), ([x, y, z]) => [x, y, z - 40]), plateAt], {}), "fail", `0.2 mm too big, ${deg} degrees`);
    state(judge(t, [moved(peg(5.2), ([x, y, z]) => [x, y, z - 40]), plateAt], { tolerance: 0.3 }), "pass", `0.2 mm too big and 0.3 allowed, ${deg} degrees`);
  }
});

test("a seat it rests on is not in the path, an overhang is, and what lies past the seat is not", (t) => {
  const g = [-10, 0, 10, 20], pocket = cells("frame", g, g, [0, 5, 15, 20], (x, y, z) => z < 5 || !(within(x, 0, 10) && within(y, 0, 10)));
  const insert = box("insert", [0, 0, 5], [10, 10, 15]);
  const seated = judge(t, [insert, pocket], {});
  state(seated, "pass");
  const lip = cells("frame", [-10, 0, 7, 10, 20], g, [0, 5, 15, 20], (x, y, z) => z < 5 || (z > 15 ? x < 0 || x > 7 : !(within(x, 0, 10) && within(y, 0, 10))));
  const under = judge(t, [insert, lip], {});
  state(under, "fail");
  near(under.value, 3, 0.07, "the lip reaches 3 mm over it");
  state(judge(t, [insert, pocket, box("floor", [-10, -10, -9], [20, 20, -4])], {}), "pass", "an obstacle behind the seat");
  // The other way round: up through the floor of the pocket.
  state(judge(t, [insert, pocket], { along: "+Z" }), "fail", "reversed");
  state(judge(t, [insert, lip], { along: "+Y" }), "fail", "sideways into a wall");
});

test("a hook that catches is a fail that says where the hook is", (t) => {
  // A leg through a hole 10 wide, with a 1.5 mm nose under the plate on +X.
  const clip = cells("insert", [0, 9, 10.5], [0, 10], [-6, -2, 12], (x, y, z) => x < 9 || z < -2);
  const plate = cells("plate", [-10, -0.1, 9.1, 30], [-10, -0.1, 10.1, 20], [0, 5], (x, y) => !(within(x, -0.1, 9.1) && within(y, -0.1, 10.1)));
  const row = judge(t, [clip, plate], {});
  state(row, "fail");
  near(row.value, 1.4, 0.04);
  assert.match(row.why, /insert's own surface at /);
  assert.match(row.why, /hook/);
  const x = Number(/own surface at (-?[\d.]+),/.exec(row.why)[1]);
  assert.ok(x > 9.1 && x < 10.5, `the place is on the nose: ${row.why}`);
});

test("a slope is followed: a cone in its own seat passes, and one it is too steep for does not", (t) => {
  const taper = (name, r0, r1, z0, z1, outer = null) => { const s = round(name, 1, z0, z1, 48, outer); return moved(s, ([x, y, z]) => { const h = Math.hypot(x, y); if (outer && h > outer - 0.01) return [x, y, z]; if (h < 0.5) return [x, y, z]; const r = z === z0 ? r0 : r1; return [x / h * r, y / h * r, z]; }); };
  const seat = taper("seat", 4, 8, 0, 10, 20);
  state(judge(t, [taper("insert", 4, 8, 0, 10), seat], {}), "pass");
  state(judge(t, [taper("insert", 4, 8, 0, 10), seat], { along: "+Z" }), "fail", "it cannot go on through");
});

// ---- what it is told -------------------------------------------------------------------------------

test("past left out is every other part, and named parts are the only ones looked at", (t) => {
  const parts = [elbow(-30, -10), opening(-0.2), box("lid", [-10, -10, 20], [50, 50, 22])];
  const all = judge(t, parts, {});
  state(all, "fail");
  assert.match(all.where, /^lid, /);
  state(judge(t, parts, { past: ["frame"] }), "pass");
  const two = judge(t, [elbow(-30, -10), opening(3), parts[2]], {});
  assert.match(two.where, /^lid, /, "the widest is the one placed");
  assert.match(two.why, /frame/, "and the other is named");
  state(judge(t, [elbow(-30, -10)], {}), "unmeasured", "nothing to pass");
  assert.match(judge(t, parts, { past: ["hub"] }).why, /no part 'hub'/);
  assert.match(rowOf(measure(t, parts, { part: "plug", along: "-Z" }), "insertion.plug").why, /no part 'plug'/);
});

test("from looks only so far back along the path", (t) => {
  const parts = [box("insert", [0, 0, 0], [10, 10, 4]), box("lid", [-5, -5, 30], [15, 15, 32])];
  state(judge(t, parts, {}), "fail");
  state(judge(t, parts, { from: 25 }), "pass", "its top is 26 mm under the lid");
  const at = judge(t, parts, { from: 27 });
  state(at, "fail");
  // A block right behind it: the path starts inside the block and never leaves it.
  state(judge(t, [parts[0], box("block", [-5, -5, 4], [15, 15, 60])], { from: 1 }), "fail");
  // The unit is the brief's.
  state(rowOf(measure(t, parts, { part: "insert", along: "-Z", from: 2.5 }, { brief: { unit: "cm" } })), "pass");
  state(rowOf(measure(t, parts, { part: "insert", along: "-Z", from: 2.7 }, { brief: { unit: "cm" } })), "fail");
});

test("the direction is the tool's in a GLB, an STL and an OBJ, whichever axis is up", (t) => {
  // Open on the front (-Y) and on top, walled everywhere else: it goes in along +Y or -Z.
  const g = [-10, 0, 10, 20], shoe = cells("shoe", g, [0, 10, 20], g, (x, y, z) => y > 10 || !within(x, 0, 10) || z < 0), insert = box("insert", [0, 0, 0], [10, 10, 10]);
  const parts = [insert, shoe], want = { "+Y": "pass", "-Z": "pass", "-Y": "fail", "+Z": "fail", "+X": "fail", "-X": "fail" };
  const turns = { "+Z": (p) => p, "-Z": ([x, y, z]) => [x, -y, -z], "+Y": ([x, y, z]) => [x, z, -y], "-Y": ([x, y, z]) => [x, -z, y], "+X": ([x, y, z]) => [z, x, y], "-X": ([x, y, z]) => [-z, x, -y] };
  const obj = (list) => { let base = 1; return Buffer.from(list.map((p) => { const text = [`o ${p.name}`]; for (let i = 0; i < p.positions.length; i += 3) text.push(`v ${p.positions.slice(i, i + 3).join(" ")}`); for (let i = 0; i < p.indices.length; i += 3) text.push(`f ${p.indices.slice(i, i + 3).map((k) => k + base).join(" ")}`); base += p.positions.length / 3; return text.join("\n"); }).join("\n")); };
  for (const [along, answer] of Object.entries(want)) {
    state(judge(t, parts, { along }), answer, `glb ${along}`);
    for (const [up, turn] of Object.entries(turns)) {
      const there = parts.map((p) => moved(p, turn));
      state(judge(t, null, { along }, { as: "obj", bytes: obj(there), up }), answer, `obj, ${up} up, ${along}`);
      state(judge(t, null, { along }, { as: "stl", bytes: writeStl(there, { unit: "mm", up: "+Z", ascii: true }), up }), answer, `stl, ${up} up, ${along}`);
    }
  }
  const glb = judge(t, parts, { along: "-Y" });
  assert.match(glb.where, /^shoe, /);
  const [, y, z] = /shoe, (-?[\d.]+), (-?[\d.]+), (-?[\d.]+) mm/.exec(glb.where).slice(1).map(Number);
  assert.ok(z <= -10 && z >= -20 && y > 0, `the place is in the file's own axes, where depth 10 to 20 is z -10 to -20: ${glb.where}`);
});

test("an oblique path is followed as given, at any length of the three numbers", (t) => {
  // A slot leaning 30 degrees, and a blade in it.
  const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6), lean = ([x, y, z]) => [c * x + s * z, y, -s * x + c * z];
  const g = [-10, 0, 4, 14], slot = moved(cells("slot", g, [-5, 0, 20, 25], [-5, 0, 40], (x, y, z) => z < 0 || !(within(x, 0, 4) && within(y, 0, 20))), lean), blade = moved(box("insert", [0.05, 0.05, 0], [3.95, 19.95, 30]), lean);
  state(judge(t, [blade, slot], { along: [-s, 0, -c] }), "pass");
  state(judge(t, [blade, slot], { along: [-50 * s, 0, -50 * c] }), "pass");
  state(judge(t, [blade, slot], { along: "-Z" }), "fail");
  state(judge(t, [blade, slot], { along: [s, 0, c] }), "fail");
  state(judge(t, [blade, slot], { along: [s, 0, -c] }), "fail");
});

test("one part listed twice gets two rows with ids of their own", (t) => {
  const r = measure(t, [elbow(-30, -10), opening(3)], [{ part: "insert", along: "-Z" }, { part: "insert", along: "+Z" }]);
  const ids = r.checks.filter((c) => c.id.startsWith("insertion.")).map((c) => [c.id, c.state]);
  assert.deepEqual(ids, [["insertion.insert", "fail"], ["insertion.insert#2", "pass"]]);
  assert.ok(r.required.includes("insertion"));
});

// ---- what cannot be said ----------------------------------------------------------------------------

test("an open part is unmeasured with the reason, whichever of the two it is", (t) => {
  for (const parts of [[without(elbow(-30, -10), 3), opening(-0.2)], [elbow(-30, -10), without(opening(-0.2), 3)]]) {
    const r = measure(t, parts, { part: "insert", along: "-Z" });
    state(rowOf(r), "unmeasured");
    assert.match(rowOf(r).why, /not closed/);
    assert.notEqual(r.verdict, "pass");
  }
  // A closed one in the way is a fail whatever the open one is.
  state(judge(t, [elbow(-30, -10), without(opening(-0.2), 3), box("lid", [-10, -10, 20], [50, 50, 22])], {}), "fail");
});

test("parts that overlap where they end are the contact check's, and it says so", (t) => {
  const row = judge(t, [box("insert", [0, 0, 0], [10, 10, 10]), box("frame", [-5, -5, -5], [15, 15, 3])], {});
  state(row, "unmeasured");
  assert.match(row.why, /contact/);
  assert.match(row.why, /3 mm/);
  state(judge(t, [box("insert", [0, 0, 0], [10, 10, 10]), box("frame", [-5, -5, -5], [15, 15, 0.01])], {}), "pass", "a graze is not one");
  state(judge(t, [box("insert", [2, 2, 2], [4, 4, 4]), box("frame", [0, 0, 0], [10, 10, 10])], { from: 1 }), "unmeasured", "wholly inside, and a path too short to leave");
});

test("a cavity can hold a part that no path leads to", (t) => {
  const g = [0, 5, 15, 20], shell = cells("shell", g, g, g, (x, y, z) => ![x, y, z].every((v) => within(v, 5, 15)));
  for (const along of ["+X", "-X", "+Y", "-Y", "+Z", "-Z"]) state(judge(t, [box("insert", [6, 6, 6], [10, 10, 10]), shell], { along }), "fail", along);
});

// ---- the brief -----------------------------------------------------------------------------------------

test("the brief's insertions are read whole and refused with every problem at once", () => {
  const b = readBrief({ unit: "cm", insertions: [{ part: "a", along: [0, 3, -4], past: ["b"], tolerance: 0.1, from: 2 }, { part: "a", along: "+X" }] });
  assert.deepEqual(b.insertions, [
    { part: "a", id: "a", along: [0, 0.6, -0.8], said: "0, 3, -4", past: ["b"], tolerance: 1, from: 20 },
    { part: "a", id: "a#2", along: [1, 0, 0], said: "+X", past: null, tolerance: 0.02, from: null },
  ]);
  assert.deepEqual(b.requires, ["insertion"]);
  assert.deepEqual(readBrief({ unit: "mm", insertions: [] }).requires, []);
  const one = (more) => ({ unit: "mm", insertions: [{ part: "a", along: "-Z", ...more }] });
  for (const [doc, word] of [
    [one({ allong: "-Z" }), /insertions\[0\]\.allong is not a key/], [one({ part: " " }), /\.part must be a part's name/], [one({ part: undefined }), /\.part must be/],
    [one({ along: undefined }), /\.along must be/], [one({ along: "Z" }), /\.along must be/], [one({ along: "-z" }), /\.along must be/], [one({ along: [0, 0, 0] }), /\.along.*no direction/], [one({ along: [0, 1] }), /\.along must be/], [one({ along: [0, 1, "2"] }), /\.along must be/],
    [one({ past: "b" }), /\.past must be a list/], [one({ past: [] }), /\.past must be a list/], [one({ past: [3] }), /\.past must be a list/], [one({ past: ["b", "b"] }), /\.past names one part twice/], [one({ past: ["a"] }), /\.past names the part itself/],
    [one({ tolerance: -1 }), /\.tolerance must be a number/], [one({ tolerance: "1" }), /\.tolerance/], [one({ from: 0 }), /\.from must be a number above 0/], [{ unit: "mm", insertions: {} }, /insertions must be a list/], [{ unit: "mm", insertions: ["a"] }, /insertions\[0\] must be an object/],
    [{ ...one({ past: ["b", "c"] }), parts: ["b"] }, /\.part is 'a', which parts does not list[^]*\.past names 'c', which parts does not list/],
    [{ unit: "mm", limits: { insertion: 1 } }, /limits\.insertion/],
  ]) assert.throws(() => readBrief(doc), word, JSON.stringify(doc));
  assert.throws(() => readBrief(one({ along: [0, 0, 0], from: -1, tolerance: null })), /along[^]*tolerance[^]*from|along[^]*from[^]*tolerance/);
  assert.match(BRIEF_HELP, /"insertions"/);
});

// ---- against a test that shares no code --------------------------------------------------------------------

/** A convex solid's corners, face normals and edge directions, from its triangles. */
function convex(s) {
  const p = Array.from({ length: s.positions.length / 3 }, (_, i) => s.positions.slice(3 * i, 3 * i + 3)), normals = [], edges = [];
  const sub = (a, b) => a.map((v, k) => v - b[k]), unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
  const add = (list, v) => { if (!list.some((w) => Math.abs(Math.abs(v[0] * w[0] + v[1] * w[1] + v[2] * w[2]) - 1) < 1e-9)) list.push(v); };
  for (let i = 0; i < s.indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => p[s.indices[i + k]]);
    add(normals, unit(crossed(sub(b, a), sub(c, a))));
    for (const e of [sub(b, a), sub(c, b), sub(a, c)]) add(edges, unit(e));
  }
  return { p, normals, edges };
}
const crossed = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** How deep two convex solids overlap (below 0: how far apart, at least) with A moved back by each step: [at the end, the most on the way]. */
function stepped(A, B, u, length, step) {
  const axes = [...A.normals, ...B.normals];
  for (const e of A.edges) for (const f of B.edges) { const v = crossed(e, f), n = Math.hypot(...v); if (n > 1e-6) axes.push(v.map((x) => x / n)); }
  const rows = axes.map((n) => {
    const on = (s) => { const d = s.p.map((q) => q[0] * n[0] + q[1] * n[1] + q[2] * n[2]); return [Math.min(...d), Math.max(...d)]; }, a = on(A), b = on(B);
    return [a[1] - b[0], b[1] - a[0], u[0] * n[0] + u[1] * n[1] + u[2] * n[2]];
  });
  let end = 0, most = -Infinity;
  for (let i = 0; i * step <= length; i++) {
    const s = i * step;
    let deep = Infinity;
    for (const [x, y, v] of rows) deep = Math.min(deep, x - s * v, y + s * v);
    if (i === 0) end = deep;
    most = Math.max(most, deep);
  }
  return [end, most];
}

test("300 random pairs get the verdict a stepped overlap test gives them", (t) => {
  let a = 20260101;
  const random = () => { a = (a + 0x6d2b79f5) >>> 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const span = (lo, hi) => lo + (hi - lo) * random();
  const wedge = (name, [x, y, z]) => ({ name, positions: [-x, -y, -z, x, -y, -z, x, y, -z, -x, y, -z, -x, -y, z, -x, y, z], indices: [0, 2, 1, 0, 3, 2, 0, 1, 4, 3, 5, 2, 1, 2, 5, 1, 5, 4, 0, 4, 5, 0, 5, 3] });
  const solid = (name, reach) => {
    const half = [span(1, 9), span(1, 9), span(0.5, 5)], s = random() < 0.5 ? box(name, half.map((v) => -v), half) : wedge(name, half);
    const q = [span(-1, 1), span(-1, 1), span(-1, 1), span(-1, 1)], n = Math.hypot(...q), [w, x, y, z] = q.map((v) => v / n), d = [span(-reach, reach), span(-reach, reach), span(-reach, reach)];
    const R = [[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]];
    return moved(s, (p) => R.map((r, k) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2] + d[k]));
  };
  const seen = { pass: 0, fail: 0, unmeasured: 0, close: 0 };
  for (let i = 0; i < 300; i++) {
    const insert = solid("insert", 4), others = Array.from({ length: 1 + (i % 2) }, (_, k) => solid(`b${k}`, 14));
    const axis = i % 3 ? [span(-1, 1), span(-1, 1), span(-1, 1)] : [[1, 0, 0], [0, -1, 0], [0, 0, -1]][(i / 3) % 3 | 0], len = Math.hypot(...axis), from = i % 4 === 3 ? span(1, 12) : null;
    const u = axis.map((v) => v / len), A = convex(insert), found = others.map((b) => stepped(A, convex(b), u, from ?? 80, 0.01));
    const row = judge(t, [insert, ...others], { along: axis, ...(from ? { from } : {}) });
    // Within a tenth of touching, the two may differ by the tolerance and the step.
    const sure = found.map(([end, most]) => (end > 0.1 ? "unmeasured" : most > 0.1 && end < -0.02 ? "fail" : most < -0.02 ? "pass" : "close"));
    if (sure.includes("close")) { seen.close++; continue; }
    const want = sure.includes("fail") ? "fail" : sure.includes("unmeasured") ? "unmeasured" : "pass";
    assert.equal(row.state, want, `pair ${i}, along ${axis}, from ${from}, stepped ${JSON.stringify(found)}: ${JSON.stringify(row)}`);
    seen[want]++;
  }
  assert.ok(seen.close < 30 && seen.pass >= 60 && seen.fail >= 60 && seen.unmeasured >= 30, JSON.stringify(seen));
});

test("150 random pairs with holes, hooks and touching faces get the verdict of moving them cell by cell", (t) => {
  let a = 7;
  const random = () => { a = (Math.imul(a, 48271) >>> 0) % 2147483647; return a / 2147483647; };
  const N = 5, line = [0, 1, 2, 3, 4, 5], seen = { pass: 0, fail: 0, unmeasured: 0 };
  for (let i = 0; i < 150; i++) {
    // Each a random growth of touching cells, the obstacle in the grid of the part or shifted off it.
    const grow = (n) => {
      const set = new Set(["2,2,2"]);
      for (let k = 0; k < 400 && set.size < n; k++) {
        const c = [...set][Math.floor(random() * set.size)].split(",").map(Number), axis = Math.floor(random() * 3);
        c[axis] += random() < 0.5 ? 1 : -1;
        if (c.every((v) => v >= 0 && v < N)) set.add(c.join());
      }
      return [...set].map((c) => c.split(",").map(Number));
    };
    const A = grow(4 + Math.floor(random() * 12)), B = grow(4 + Math.floor(random() * 25)), axis = i % 3, sign = i % 2 ? 1 : -1, shift = [0, 1, 2].map((k) => (k === axis ? Math.floor(random() * 9) - 4 - 2 * sign : Math.floor(random() * 7) - 3)), from = i % 5 === 4 ? 1 + Math.floor(random() * 3) : null;
    const taken = new Set(B.map((c) => c.map((v, k) => v + shift[k]).join())), hits = (s) => A.some((c) => taken.has(c.map((v, k) => v - (k === axis ? sign * s : 0)).join()));
    let want = "pass";
    if (hits(0)) want = "unmeasured"; else for (let s = 1; s <= (from ?? 12); s++) if (hits(s)) { want = "fail"; break; }
    const solid = (name, list, d) => { const has = new Set(list.map((c) => c.join())); return moved(cells(name, line, line, line, (...p) => has.has(p.map(Math.floor).join())), (p) => p.map((v, k) => v + d[k])); };
    const parts = [solid("insert", A, [0, 0, 0]), solid("frame", B, shift)], row = judge(t, parts, { along: `${sign > 0 ? "+" : "-"}${"XYZ"[axis]}`, ...(from ? { from } : {}) });
    assert.equal(row.state, want, `pair ${i}: ${JSON.stringify({ A, B, shift, axis, sign, from, row })}`);
    seen[want]++;
  }
  assert.ok(Object.values(seen).every((n) => n >= 20), JSON.stringify(seen));
});

test("an obstacle just wider than the tolerance is never missed, wherever it stands", (t) => {
  // A pin 0.05 across somewhere under a 60 mm plate: past any grid of lines a sampler would use.
  const insert = box("insert", [0, 0, -5], [60, 60, 0]);
  for (let i = 0; i < 25; i++) {
    const x = 1 + (i * 37.773) % 58, y = 1 + (i * 23.117) % 58, pin = (w) => box("pin", [x, y, 3], [x + w, y + w, 9]);
    state(judge(t, [insert, pin(0.05)], {}), "fail", `${x}, ${y}`);
    state(judge(t, [insert, pin(0.01)], {}), "pass", "and narrower than it is a graze");
  }
});

test("50,000 triangles a part take seconds", (t) => {
  const n = 12500, parts = [round("insert", 9.99, -10, 30, n), round("plate", 10, 0, 20, n / 2, 40)], started = Date.now();
  state(judge(t, parts, {}), "pass");
  assert.ok(Date.now() - started < 15000, `${Date.now() - started} ms`);
});
