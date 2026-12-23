// skills/modeling/scripts/lib/blender: the adapter over a stand-in for
// Blender. No Blender is started here (CI has none), so what is proved is what
// Node does: the arguments, the files it clears and keeps, and that nothing but
// this job's own finished result is ever a pass. What the Python does was
// measured by real runs, not here.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { REPO, tempDir } from "./helpers.mjs";

const AREA = path.join(REPO, "plugins", "agentic-engineering", "skills", "modeling", "scripts");
const load = (rel) => import(new URL(`../../../plugins/agentic-engineering/skills/modeling/scripts/${rel}`, import.meta.url).href);
const { inputOf, intersectionRow, makeAdapter, readBack } = await load("lib/blender/adapter.mjs");
const { checkRow, validateAdapter, validateReturn, VIEWS } = await load("lib/core/contract.mjs");
const { writeGlb, writeStl } = await load("lib/core/meshes.mjs");

/** A 100 x 60 x 40 mm wedge standing on the origin, in metres and Z up, and the box Blender would report for it. */
const WEDGE = { positions: [0, 0, 0, 0.1, 0, 0, 0, 0.06, 0, 0, 0, 0.04], indices: [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3] };
const BOX = { low: [0, 0, 0], high: [100, 60, 40] };
const model = (names) => writeGlb(names.map((name) => ({ name, ...WEDGE })), { unit: "m", up: "+Z" });
const CLEAN = { parts: [], big: [], most: 400000, tested: 1 };

/**
 * A stand-in for the program: `act(job, resultFile)` plays the script and returns the result's own fields, or null to
 * leave no file. `calls` holds each start's arguments and options.
 */
function world(t, act = () => ({}), { version = "5.2.2 LTS", proc = {} } = {}) {
  const dir = tempDir(t, "mdl-blender-"), out = path.join(dir, "out dir é"), tmp = path.join(dir, "tmp"), exe = path.join(dir, "blender.exe"), calls = [];
  for (const d of [out, tmp]) fs.mkdirSync(d);
  fs.writeFileSync(exe, "");
  const spawn = (file, args, opts) => {
    if (args[0] === "--version") return { status: 0, stdout: version ? `Blender ${version}\n\tbuild date: x\n` : "something else" };
    const at = (flag) => args[args.indexOf(flag) + 1], job = JSON.parse(fs.readFileSync(at("--job"), "utf8")), said = act(job, at("--result"));
    calls.push({ file, args, opts, job });
    if (said) fs.writeFileSync(at("--result"), JSON.stringify({ schema: 1, tool: "blender", ok: true, job: job.id, version, warnings: [], error: null, ...said }));
    return { status: 0, stdout: "", stderr: "", ...proc };
  };
  const adapter = validateAdapter(makeAdapter({ env: { PL_BLENDER: exe, PATH: "" }, platform: "linux", spawn, tmp }), "blender");
  const call = async (verb, ctx = {}) => validateReturn(verb, await adapter.verbs[verb].call({ verb, flags: {}, timeoutMs: 60000, input: null, outDir: out, ...ctx }), "Blender");
  const run = (ctx = {}) => call("run", { script: { path: path.join(dir, "a b.py"), sha256: "0", text: "pass" }, params: {}, ...ctx });
  const put = (name, bytes = "x") => { const p = path.join(dir, name); fs.writeFileSync(p, bytes); return p; };
  return { dir, out, tmp, exe, calls, adapter, call, run, put };
}
/** What the Python does when all goes well. */
const good = (more = {}) => (job) => {
  fs.writeFileSync(job.blend, "blend");
  fs.writeFileSync(job.model, model(["Seat"]));
  return { metres: 1, changed: ["Seat"], facts: { triangles: 4, parts: [{ name: "Seat" }] }, intersections: CLEAN, written: { names: ["Seat"], ...BOX }, ...more };
};
const refuses = (p, match) => assert.rejects(p, (e) => { assert.equal(e.name, "MdlError", e.stack); assert.equal(e.code, 2); assert.match(e.message, match); return true; });

// ---- probe -----------------------------------------------------------------------------------

test("probe says what is missing and how to put it right, and never throws", async (t) => {
  const w = world(t), ok = await w.call("probe", { outDir: null });
  assert.deepEqual([ok.found, ok.version, ok.path, ok.notes], [true, "5.2.2 LTS", w.exe, []]);
  assert.equal(w.calls.length, 0, "only --version was asked: nothing was opened");
  const probe = (deps) => makeAdapter(deps).verbs.probe.call();
  assert.match((await probe({ env: { PATH: "" }, platform: "linux" })).why, /install Blender 5\.0 or later.*PL_BLENDER/);
  assert.match((await probe({ env: { PATH: "" }, platform: "darwin" })).why, /Blender\.app/);
  assert.match((await probe({ env: { PATH: "", PL_BLENDER: "/gone/blender" }, platform: "linux" })).why, /PL_BLENDER names \/gone\/blender/);
  assert.match((await world(t, undefined, { version: "4.5.1 LTS" }).call("probe")).why, /4\.5\.1 LTS .*too old/);
  assert.match((await world(t, undefined, { version: null }).call("probe")).why, /did not answer --version/);
  const newer = await world(t, undefined, { version: "5.3.1" }).call("probe");
  assert.equal(newer.found, true);
  assert.match(newer.notes[0], /measured on 5\.0\.0 and 5\.2\.2, not on 5\.3\.1/);
});

test("a Blender that is missing or too old is refused before an earlier run's files are touched", async (t) => {
  const w = world(t, undefined, { version: "4.2.0" }), old = path.join(w.out, "model.glb");
  fs.writeFileSync(old, "kept");
  await refuses(w.run(), /too old/);
  assert.equal(fs.readFileSync(old, "utf8"), "kept");
});

// ---- run -------------------------------------------------------------------------------------

test("a run starts one headless Blender with scripts off, hands it the text that was hashed, and returns the model first", async (t) => {
  const w = world(t, good()), got = await w.run({ params: { height: 3 } }), [{ file, args, opts, job }] = w.calls;
  assert.equal(file, w.exe);
  assert.deepEqual(args.slice(0, 6), ["--disable-autoexec", "--background", "--factory-startup", "--python-exit-code", "1", "--python"]);
  assert.equal(args[6], path.join(AREA, "dcc", "model_blender.py"));
  assert.ok(!opts.shell);
  assert.deepEqual([opts.timeout, opts.killSignal], [60000, "SIGKILL"]);
  assert.deepEqual([job.action, job.script.text, job.params, job.input], ["run", "pass", { height: 3 }, null]);
  assert.deepEqual([got.ran, got.changed, got.checks[0].state], [true, ["Seat"], "pass"]);
  assert.deepEqual(got.files.map((f) => [path.basename(f.path), f.unit, f.up, f.role]), [["model.glb", "m", "+Y", "model"], ["model.blend", "m", "+Z", "source"]]);
  assert.deepEqual(fs.readdirSync(w.tmp), [], "the job, the result and Blender's own temporary files are gone");
  assert.equal(opts.env.TEMP, path.dirname(args[args.indexOf("--job") + 1]), "Blender's temporary files go where they are removed");
});

test("a .blend that came in opens with scripts already off, and keeps the unit it counts in", async (t) => {
  const w = world(t, good({ metres: 0.001 })), input = w.put("theirs.blend"), got = await w.run({ input }), { args, job } = w.calls[0];
  assert.ok(args.indexOf("--disable-autoexec") < args.indexOf(input) && args.indexOf(input) < args.indexOf("--python"));
  assert.equal(job.input.path, input);
  assert.equal(got.files[1].unit, "mm");
  assert.equal(fs.readFileSync(input, "utf8"), "x");
  const odd = await world(t, good({ metres: 0.5 })).run();
  assert.equal(odd.files.length, 1);
  assert.match(odd.warnings.join(), /one unit in the \.blend is 0\.5 m/);
});

test("the input is never the file a verb writes", async (t) => {
  const w = world(t, good()), input = path.join(w.out, "model.blend");
  fs.writeFileSync(input, "mine");
  await refuses(w.run({ input }), /give another --out/);
  const glb = path.join(w.out, "part.glb");
  fs.writeFileSync(glb, "mine");
  await refuses(w.call("export", { input: glb, format: "glb", name: "part" }), /give another --out/);
  assert.deepEqual([fs.readFileSync(input, "utf8"), fs.readFileSync(glb, "utf8"), w.calls.length], ["mine", "mine", 0]);
});

test("a run that did not finish is ran false, says why, and leaves no file to be taken for its work", async (t) => {
  const half = (more) => (job) => { good()(job); return more; };
  const cases = [
    ["the script raised", half({ ok: false, error: "the script raised ValueError: no (a.py, line 3)", trace: "Traceback: line 3" }), {}, /raised ValueError/, /Traceback: line 3/],
    ["no result, exit 0", half(null), { stdout: "bye" }, /left no result/, /bye/],
    ["stopped on time", half(null), { status: null, error: Object.assign(new Error("spawnSync ETIMEDOUT"), { code: "ETIMEDOUT" }) }, /stopped after 60 s/, null],
    ["could not start", () => null, { status: null, error: Object.assign(new Error("spawn EACCES"), { code: "EACCES" }) }, /could not be started: spawn EACCES/, null],
    ["another job's result", half({ job: "yesterday" }), {}, /another job's/, null],
    ["not JSON", (job, file) => { fs.writeFileSync(file, "{"); return null; }, {}, /not JSON/, null],
  ];
  for (const [what, act, proc, error, log] of cases) {
    const w = world(t, act, { proc });
    fs.writeFileSync(path.join(w.out, "model.glb"), "yesterday's");
    const got = await w.run();
    assert.deepEqual([got.ran, got.files, got.checks], [false, [], []], what);
    assert.match(got.error, error, what);
    if (log) assert.match(got.log, log, what);
    assert.deepEqual(fs.readdirSync(w.out), [], what);
    assert.deepEqual(fs.readdirSync(w.tmp), [], what);
  }
});

test("the log keeps the traceback whole however much the script printed", async (t) => {
  const w = world(t, () => ({ ok: false, error: "the script raised X", trace: `Traceback\n${"  at\n".repeat(20)}X` }), { proc: { stdout: "noise\n".repeat(5000) } });
  const { log } = await w.run();
  assert.ok(log.length <= 4000 && log.includes("Traceback\n") && log.endsWith("X"));
});

// ---- traps that leave a sound file --------------------------------------------------------------

test("an operand of any Boolean that is exported as its own part is named, with what keeps it out, and the run still passes", async (t) => {
  const operands = [{ name: "Pin", by: [{ object: "Body", modifier: "Hole", operation: "UNION" }, { object: "Lid", modifier: "Slot", operation: "INTERSECT" }] }];
  const got = await world(t, good({ operands })).run();
  assert.equal(got.ran, true);
  assert.deepEqual(got.warnings, ['Pin is exported as a part of its own, and is also what the Boolean "Hole" on Body (UNION) and the Boolean "Slot" on Lid (INTERSECT) work with; mdl.helper(obj) keeps it out, unless it is meant to be a part']);
  assert.deepEqual((await world(t, good({ operands: [] })).run()).warnings, []);
});

test("a scale that distorts a modifier's sizes is named in run and in stats, with the scale and the modifier", async (t) => {
  const scaled = [{ name: "Plate", scale: [0.2, 0.4, 1], own: true, modifiers: [{ name: "Edge", type: "BEVEL" }, { name: "Skin", type: "SOLIDIFY" }] }, { name: "Knob", scale: [10, 10, 10], own: false, modifiers: [{ name: "Edge", type: "BEVEL" }] }];
  const texts = [
    'Plate is scaled 0.2 x 0.4 x 1, and "Edge" (BEVEL) and "Skin" (SOLIDIFY) work before the scale does: sizes set there come out multiplied by it, differently along each axis; build it at its real size, or apply the scale to the mesh',
    'Knob is scaled 10 x 10 x 10 by its parent, and "Edge" (BEVEL) works before the scale does: sizes set there come out 10 times as large; build it at its real size, or apply the scale to the mesh',
  ];
  assert.deepEqual((await world(t, good({ scaled })).run()).warnings, texts);
  const w = world(t, () => ({ scaled, facts: { parts: [] }, intersections: CLEAN }));
  const stats = await w.call("stats", { input: w.put("a.blend") });
  assert.deepEqual([stats.ran, stats.warnings], [true, texts]);
});

// ---- the export, read back -------------------------------------------------------------------

test("an export that lost a part, or its size, is a failed job and is removed", async (t) => {
  for (const [written, error] of [[{ names: ["Seat", "Leg"], ...BOX }, /missing Leg/], [{ names: ["Seat"], low: [0, 0, 0], high: [100, 60, 400] }, /the file spans 0\.00, .* and the scene/]]) {
    const w = world(t, good({ written })), got = await w.run();
    assert.equal(got.ran, false);
    assert.match(got.error, error);
    assert.deepEqual(fs.readdirSync(w.out), []);
  }
});

test("each format is read back in its own unit and axis; a name an OBJ respells is a warning, not a loss", (t) => {
  const dir = tempDir(t, "mdl-back-"), put = (name, bytes) => { const p = path.join(dir, name); fs.writeFileSync(p, bytes); return p; };
  const written = { names: ["Leg 1"], ...BOX }, sound = { problems: [], warnings: [] };
  assert.deepEqual(readBack(put("a.glb", model(["Leg 1"])), { unit: "m", up: "+Y" }, written), sound);
  assert.deepEqual(readBack(put("a.stl", writeStl([{ name: "Leg 1", ...WEDGE }], { unit: "m", up: "+Z" })), { unit: "mm", up: "+Z" }, written), sound, "an STL holds no names, so none is missed");
  const obj = readBack(put("a.obj", "o Leg_1\nv 0 0 0\nv 100 0 0\nv 0 60 0\nv 0 0 40\nf 1 3 2\nf 1 2 4\nf 1 4 3\nf 2 3 4\n"), { unit: "mm", up: "+Z" }, written);
  assert.deepEqual(obj.problems, []);
  assert.match(obj.warnings[0], /spells some names its own way: Leg 1/);
  assert.match(readBack(put("b.glb", "junk"), { unit: "m", up: "+Y" }, written).problems[0], /not a sound GLB/);
});

// ---- the self-intersection row ---------------------------------------------------------------

test("one surface through itself fails, loose pieces through each other warn, and too big to test is unmeasured", () => {
  const row = (more) => checkRow(intersectionRow({ ...CLEAN, ...more })), part = (name, within, between) => ({ name, within, between, at: [1, 2, 3] });
  assert.deepEqual([row({}).state, row({}).value], ["pass", 0]);
  assert.match(row({}).method, /evaluated mesh in Blender, not the exported file/);
  const own = row({ parts: [part("Lid", 0, 4), part("Cup", 3, 1), part("Pot", 2, 0)] });
  assert.deepEqual([own.state, own.value, own.where], ["fail", 5, "Cup, 1, 2, 3 mm and in Pot"]);
  const loose = row({ parts: [part("Lid", 0, 4)], big: ["Hull"] });
  assert.deepEqual([loose.state, loose.value], ["warn", 4]);
  const big = row({ big: ["Hull"] });
  assert.equal(big.state, "unmeasured");
  assert.match(big.why, /Hull has more than 400000/);
});

// ---- stats, export, capture ------------------------------------------------------------------

test("stats gives the facts, and leaves out polygons and valence where the file kept only triangles", async (t) => {
  const facts = { polygons: { quad: 6 }, valence: { 3: 8 }, triangles: 12, parts: [{ name: "Box", polygons: { quad: 6 }, valence: { 3: 8 } }] };
  const w = world(t, () => ({ facts, intersections: CLEAN })), stats = (name) => w.call("stats", { outDir: null, input: w.put(name) });
  const blend = await stats("a.blend"), stl = await stats("a.stl");
  assert.deepEqual([blend.facts, blend.skipped, blend.checks[0].id], [facts, [], "mesh.self-intersection"]);
  assert.deepEqual(stl.facts, { triangles: 12, parts: [{ name: "Box" }] });
  assert.match(stl.skipped[0], /polygons and valence/);
});

test("an STL or OBJ says its unit and axis through flags; no other file takes them", async (t) => {
  const at = (input, flags = {}) => inputOf({ input, flags });
  assert.deepEqual(at("a.stl"), { path: "a.stl", metres: 0.001, up: "+Z" });
  assert.deepEqual(at("a.OBJ", { inputUnit: "in", inputUp: "-Y" }), { path: "a.OBJ", metres: 0.0254, up: "-Y" });
  assert.equal(at(null), null);
  assert.throws(() => at(null, { inputUnit: "mm" }), /there is none/);
  assert.throws(() => at("a.glb", { inputUp: "+Z" }), /says itself/);
  assert.throws(() => at("a.stl", { inputUnit: "yd" }), /--input-unit is 'yd'/);
  assert.throws(() => at("a.stl", { inputUp: "Z" }), /--input-up is 'Z'/);
  assert.throws(() => at("a.step"), /takes no \.step/);
  const w = world(t, () => ({ facts: { parts: [] }, intersections: CLEAN }));
  await w.call("stats", { input: w.put("a.stl") });
  assert.ok(!w.calls[0].args.some((a) => a.endsWith("a.stl")), "only a .blend goes on the command line; Blender would not open the rest there");
});

test("export writes the format asked for under the name asked for, in the unit it states", async (t) => {
  const w = world(t, (job) => {
    fs.writeFileSync(job.model, writeStl([{ name: "Seat", ...WEDGE }], { unit: "m", up: "+Z" }));
    return { facts: { parts: [] }, intersections: CLEAN, written: { names: ["Seat"], ...BOX } };
  });
  const got = await w.call("export", { input: w.put("a.blend"), format: "stl", name: "seat v2" });
  assert.deepEqual(got.files, [{ path: path.join(w.out, "seat v2.stl"), unit: "mm", up: "+Z", role: "model" }]);
  assert.deepEqual([w.adapter.verbs.export.formats[0], w.calls[0].job.format], ["glb", "stl"]);
});

test("capture passes each view's own angles, names a picture by view and style, and drops them all when one fails", async (t) => {
  const draw = (job) => { for (const v of job.views) fs.writeFileSync(v.path, "png"); return { pictures: job.views.map((v) => ({ view: v.name, path: v.path })) }; };
  const w = world(t, draw), ctx = { input: w.put("a.glb"), views: ["front", "right"], size: [64, 48] };
  const got = await w.call("capture", { ...ctx, flags: { style: "wire" } }), { job } = w.calls[0];
  assert.deepEqual(job.views.map(({ name, azimuth, elevation }) => ({ name, azimuth, elevation })), ["front", "right"].map((name) => ({ name, ...VIEWS[name] })));
  assert.deepEqual([job.size, job.style], [[64, 48], "wire"]);
  assert.deepEqual(got.files.map((f) => [path.basename(f.path), f.role, f.view, f.unit]), [["front.wire.png", "picture", "front", null], ["right.wire.png", "picture", "right", null]]);
  await w.call("capture", { ...ctx, flags: { style: "clay" } });
  assert.deepEqual(fs.readdirSync(w.out).sort(), ["front.png", "front.wire.png", "right.png", "right.wire.png"]);
  await refuses(w.call("capture", { ...ctx, flags: { style: "neon" } }), /--style is 'neon'/);
  const bad = world(t, (j) => ({ ...draw(j), ok: false, error: "the model runs off the edge of the right picture" }));
  const lost = await bad.call("capture", { ...ctx, flags: { style: "clay" } });
  assert.deepEqual([lost.ran, lost.files, fs.readdirSync(bad.out)], [false, [], []]);
});
