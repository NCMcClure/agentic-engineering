// skills/modeling/scripts/lib/blender: the adapter over a stand-in for
// Blender. CI has none, so down to "in Blender itself" what is proved is what
// Node does: the arguments, the files it clears and keeps, and that nothing but
// this job's own finished result is ever a pass. The tests under that line
// start the real program and are skipped where there is none; the rest of what
// the Python does was measured by real runs, not here.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { REPO, tempDir } from "./helpers.mjs";

const AREA = path.join(REPO, "plugins", "agentic-engineering", "skills", "modeling", "scripts");
const load = (rel) => import(new URL(`../../../plugins/agentic-engineering/skills/modeling/scripts/${rel}`, import.meta.url).href);
const { adapter: real, cutOf, explodeOf, inputOf, intersectionRow, makeAdapter, readBack } = await load("lib/blender/adapter.mjs");
const { checkRow, validateAdapter, validateReturn, VIEWS } = await load("lib/core/contract.mjs");
const { writeGlb, writeStl } = await load("lib/core/meshes.mjs");
const { findBlender } = await load("lib/blender/launch.mjs");
const { sha256 } = await load("lib/core/result.mjs");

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

// ---- cut, explode and the colour list ------------------------------------------------------------

test("a cut is one plane with a side, or a wedge between two angles, in millimetres", () => {
  assert.deepEqual(cutOf("x=0"), { spec: "x=0", kind: "plane", axis: 0, at: 0, below: false });
  assert.deepEqual(cutOf("Y=12.5:below"), { spec: "Y=12.5:below", kind: "plane", axis: 1, at: 0.0125, below: true });
  assert.deepEqual(cutOf("z=-3:above"), { spec: "z=-3:above", kind: "plane", axis: 2, at: -0.003, below: false });
  assert.deepEqual(cutOf("wedge:z:0:90"), { spec: "wedge:z:0:90", kind: "wedge", axis: 2, through: [0, 0], from: 0, sweep: 90 });
  assert.deepEqual(cutOf("wedge:z@10,-5:-37:90"), { spec: "wedge:z@10,-5:-37:90", kind: "wedge", axis: 2, through: [0.01, -0.005], from: -37, sweep: 127 });
  assert.equal(cutOf("wedge:x:90:0").sweep, 270, "counted on from the first angle, past 180");
  assert.equal(cutOf("wedge:x:350:10").sweep, 20);
  for (const bad of ["", "x", "x=", "w=3", "x=3:left", "x=1e3", "-x=0", "x=0,y=0", "wedge:z", "wedge:z:0", "wedge:z@3:0:90", "wedge:q:0:90"]) assert.throws(() => cutOf(bad), /--cut is '.*'; it takes x=0/, bad);
  for (const same of ["wedge:z:0:0", "wedge:z:0:360", "wedge:z:-90:270"]) assert.throws(() => cutOf(same), /the same direction/, same);
});

test("an explode is a signed axis and how far apart, 1 unless said", () => {
  assert.deepEqual(explodeOf("+X"), { spec: "+X", axis: 0, sign: 1, factor: 1 });
  assert.deepEqual(explodeOf("-z:1.5"), { spec: "-Z", axis: 2, sign: -1, factor: 1.5 });
  assert.deepEqual(explodeOf("y"), { spec: "+Y", axis: 1, sign: 1, factor: 1 });
  for (const bad of ["", "+W", "Z:", "Z:0", "Z:-1", "Z:a", "Z:2:3"]) assert.throws(() => explodeOf(bad), /--explode is '.*'; it takes \+X/, bad);
});

/** What the Python answers to a capture; `more` is what a cut, an explode or a style adds. */
const drawn = (more = {}) => (job) => { for (const v of job.views) fs.writeFileSync(v.path, "png"); return { pictures: job.views.map((v) => ({ view: v.name, path: v.path })), ...more }; };
const CUT = { parts: [{ name: "Tube", area: 12.5 }], whole: [], removed: [], open: [], failed: [], turned: [], seen: { front: 0, right: 0.9, left: 0, top: 0.1 } };

test("a cut and an explode are sent to the job, and name the pictures after the style", async (t) => {
  const EXPLODE = { gap: 10, order: [{ parts: ["Tube"], moved: 0 }], along: [] }, w = world(t, (job) => drawn({ ...(job.cut && { cut: CUT }), ...(job.explode && { explode: EXPLODE }) })(job)), ctx = { input: w.put("a.glb"), views: ["front", "right"], size: [64, 48] };
  const names = async (flags) => (await w.call("capture", { ...ctx, flags: { style: "clay", ...flags } })).files.map((f) => path.basename(f.path))[0];
  assert.equal(await names({}), "front.png");
  assert.equal("cut" in w.calls[0].job || "explode" in w.calls[0].job, false, "the plain picture's job says nothing new");
  assert.equal(await names({ cut: "x=0", whole: "Bolt, Nut,Bolt" }), "front.cut.png");
  assert.deepEqual([w.calls[1].job.cut, w.calls[1].job.whole], [cutOf("x=0"), ["Bolt", "Nut"]]);
  assert.deepEqual(Object.keys(w.calls[1].job.angles), Object.keys(VIEWS), "every view's angles, so that a better one can be named");
  assert.equal(await names({ explode: "+Z" }), "front.exploded.png");
  assert.equal(await names({ style: "parts", cut: "x=0", explode: "+Z" }), "front.parts.cut.exploded.png");
  assert.equal(fs.readdirSync(w.out).length, 8, "none took another's name");
});

test("a bad cut, explode or whole is refused before Blender starts or a picture is cleared", async (t) => {
  const w = world(t, drawn()), ctx = { input: w.put("a.glb"), views: ["front"], size: [64, 48] };
  fs.writeFileSync(path.join(w.out, "front.cut.png"), "kept");
  const no = (flags, match) => refuses(w.call("capture", { ...ctx, flags: { style: "clay", ...flags } }), match);
  await no({ cut: "x" }, /--cut is 'x'/);
  await no({ explode: "up" }, /--explode is 'up'/);
  await no({ whole: "Bolt" }, /--whole says what --cut leaves, and there is no --cut/);
  await no({ cut: "x=0", whole: " , " }, /--whole names no part/);
  await no({ only: "," }, /--only names no part/);
  assert.deepEqual([w.calls.length, fs.readFileSync(path.join(w.out, "front.cut.png"), "utf8")], [0, "kept"]);
});

test("a cut's facts say its area by part and which drawn views look into it; what it could not do is a warning by name", async (t) => {
  const shoot = async (cut, views = ["front", "right"]) => { const w = world(t, drawn({ cut: { ...CUT, ...cut } })); return w.call("capture", { input: w.put("a.glb"), views, size: [64, 48], flags: { style: "clay", cut: "x=0" } }); };
  const got = await shoot({});
  assert.deepEqual(got.facts.cut, { spec: "x=0", parts: [{ name: "Tube", area: 12.5 }], whole: [], removed: [], uncapped: [], views: { front: 0, right: 0.9 }, looksInto: ["right"] });
  assert.deepEqual(got.warnings, []);
  assert.deepEqual((await shoot({}, ["front", "left"])).warnings, ["none of the drawn views looks into the cut; --views right does"]);
  assert.deepEqual((await shoot({ seen: { front: 0, right: 0 } })).warnings, ["none of the drawn views looks into the cut, and no named view does: other parts or the cut's own walls hide it"]);
  const bad = await shoot({ parts: [], open: ["Shell"], failed: ["Knot"], turned: ["Lid"], removed: ["Pin", "Cap"] });
  assert.deepEqual(bad.facts.cut.uncapped, ["Shell", "Knot"]);
  assert.deepEqual(bad.warnings, [
    "Shell is open (an edge without a face on both sides), so its cut is left without a cut face and shows the inside of its skin; it is not hollow because it looks so",
    "Blender could not close the cut through Knot, so it is left without a cut face; check its mesh with stats, or move the cut a little",
    "Lid had faces that disagree about which side is out; they were turned outwards for the cut, so a closed hollow inside it would show as solid",
    "not drawn, since the cut removes all of it: Pin, Cap; --whole keeps a part",
  ], "with nothing capped there is no cut face to look for");
});

test("an explode's facts give the order and the way each went, and name the drawn views that look along it", async (t) => {
  const explode = { gap: 12, order: [{ parts: ["Base"], moved: 0 }, { parts: ["Bolt 1", "Bolt 2"], moved: 30 }], along: ["oblique-2"] }, w = world(t, drawn({ explode }));
  const got = await w.call("capture", { input: w.put("a.glb"), views: ["front", "oblique-2"], size: [64, 48], flags: { style: "clay", explode: "x" } });
  assert.deepEqual(got.facts.explode, { axis: "+X", gap: 12, order: explode.order });
  assert.deepEqual(got.warnings, ["oblique-2 looks nearly along X, so the parts still cover each other there"]);
});

test("--style parts lists each part's colour, and says which parts share one", async (t) => {
  const colours = ["A", "B", "C"].map((part, i) => ({ part, hex: i === 1 ? "#0000ff" : "#ff0000", colour: i === 1 ? "blue" : "red" })), w = world(t, drawn({ colours }));
  const got = await w.call("capture", { input: w.put("a.glb"), views: ["front"], size: [64, 48], flags: { style: "parts" } });
  assert.deepEqual(got.facts.colours, [{ ...colours[0], sharedWith: ["C"] }, colours[1], { ...colours[2], sharedWith: ["A"] }]);
  assert.deepEqual(got.warnings, ["there are more parts than colours, so A and C are both red"]);
});

// ---- in Blender itself --------------------------------------------------------------------------

const HERE = findBlender(), inBlender = (name, fn) => test(`Blender: ${name}`, { skip: HERE.why ? "needs Blender 5" : false }, fn);
/** An outline of [radius, z] points in mm turned about the line through `at`, `n` steps round, as a part in mm, Z up. */
const turned = (name, outline, at = [0, 0], n = 32) => {
  const positions = [], indices = [], m = outline.length;
  for (const [r, z] of outline) for (let k = 0; k < n; k++) positions.push(at[0] + r * Math.cos((2 * Math.PI * k) / n), at[1] + r * Math.sin((2 * Math.PI * k) / n), z);
  for (let i = 0; i < m; i++) for (let k = 0; k < n; k++) {
    const [a, b, c, d] = [i * n + k, i * n + ((k + 1) % n), ((i + 1) % m) * n + ((k + 1) % n), ((i + 1) % m) * n + k];
    if (outline[i][0]) indices.push(a, b, c);
    if (outline[(i + 1) % m][0]) indices.push(a, c, d);
  }
  return { name, positions, indices };
};
const rod = (name, r, low, high, at, n) => turned(name, [[0, low], [r, low], [r, high], [0, high]], at, n);
const pipe = (name, r, R, low, high) => turned(name, [[r, low], [R, low], [R, high], [r, high]]);
/** A box from `a` to `b`; `out` false turns its faces inwards, `open` leaves its top off. */
const box = (a, b, { out = true, open = false } = {}) => {
  const p = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [i & 1 ? b[0] : a[0], i & 2 ? b[1] : a[1], i & 4 ? b[2] : a[2]]);
  const quads = [[0, 2, 3, 1], [0, 1, 5, 4], [1, 3, 7, 5], [3, 2, 6, 7], [2, 0, 4, 6], ...(open ? [] : [[4, 5, 7, 6]])];
  return { positions: p, indices: quads.flatMap(([w, x, y, z]) => (out ? [w, x, y, w, y, z] : [w, y, x, w, z, y])) };
};
const joined = (name, ...boxes) => ({ name, positions: boxes.flatMap((b) => b.positions), indices: boxes.flatMap((b, i) => b.indices.map((v) => v + 8 * i)) });
/** Capture the parts for real; the input's bytes are held to be the same afterwards. */
async function shoot(t, parts, flags, { views = ["oblique-1"], file } = {}) {
  const dir = tempDir(t, "mdl-real-"), out = path.join(dir, "out"), input = file ?? path.join(dir, "in.glb");
  fs.mkdirSync(out);
  if (!file) fs.writeFileSync(input, writeGlb(parts, { unit: "mm", up: "+Z" }));
  const before = sha256(fs.readFileSync(input));
  const got = validateReturn("capture", await real.verbs.capture.call({ verb: "capture", timeoutMs: 120000, input, outDir: out, views, size: [96, 96], flags: { style: "clay", ...flags } }), "Blender");
  assert.equal(sha256(fs.readFileSync(input)), before, "the input is as it was");
  return { ...got, out };
}
const near = (value, want) => assert.ok(Math.abs(value - want) <= 1e-3 * want, `${value} is not ${want}`);
const areas = (got) => Object.fromEntries(got.facts.cut.parts.map((p) => [p.name, p.area]));

inBlender("a tube cut across is a ring, its bolt has a face of its own or is left whole, and a closed hollow stays open", async (t) => {
  const parts = [pipe("Tube", 10, 20, 0, 30), rod("Bolt", 5, -5, 35), joined("Hollow", box([40, 0, 0], [60, 20, 20]), box([45, 5, 5], [55, 15, 15], { out: false }))];
  const disc = (r) => 16 * Math.sin(Math.PI / 16) * r * r;
  const cut = await shoot(t, parts, { cut: "z=10" }, { views: ["top", "bottom"] });
  assert.equal(cut.ran, true, cut.error);
  near(areas(cut).Tube, disc(20) - disc(10));
  near(areas(cut).Bolt, disc(5));
  near(areas(cut).Hollow, 300);
  assert.deepEqual([cut.facts.cut.looksInto, cut.facts.cut.views, cut.warnings], [["top"], { top: 1, bottom: 0 }, []]);
  const whole = await shoot(t, parts, { cut: "x=0:below", whole: "Bolt" }, { views: ["left"] });
  near(areas(whole).Tube, 600);
  assert.deepEqual([Object.keys(areas(whole)), whole.facts.cut.whole, whole.warnings], [["Tube"], ["Bolt"], []]);
  const alone = await shoot(t, parts, { cut: "x=0:below", only: "Tube", style: "parts" }, { views: ["left"] });
  near(areas(alone).Tube, 600);
  assert.deepEqual(alone.facts.colours.map((c) => c.part), ["Tube"], "--only leaves the rest out of the picture and the list");
  assert.match((await shoot(t, parts, { only: "Tub" })).error, /--only names Tub, and there is no such part; there is Bolt, Hollow, Tube/);
  const nobody = await shoot(t, parts, { cut: "x=0", whole: "Bolt,Screw" });
  assert.deepEqual([nobody.ran, nobody.files], [false, []]);
  assert.match(nobody.error, /--whole names Screw, and there is no such part; there is Bolt, Hollow, Tube/);
});

inBlender("a wedge removes the quarter between its angles and not a mirror of it, about each axis, past 180 and off the middle", async (t) => {
  // One cube in each octant, named by its signs in x, y, z.
  const signs = [1, -1], cubes = signs.flatMap((x) => signs.flatMap((y) => signs.map((z) => ({ name: [x, y, z].map((s) => (s > 0 ? "p" : "n")).join(""), ...box([x, y, z].map((s) => 20 * s - 5), [x, y, z].map((s) => 20 * s + 5)) }))));
  const gone = async (cut) => (await shoot(t, cubes, { cut })).facts.cut.removed.sort();
  assert.deepEqual(await gone("wedge:x:0:90"), ["npp", "ppp"]);
  assert.deepEqual(await gone("wedge:y:0:90"), ["pnp", "ppp"]);
  assert.deepEqual(await gone("wedge:z:-90:180"), ["npn", "npp", "pnn", "pnp", "ppn", "ppp"]);
  const off = await shoot(t, [{ name: "Block", ...box([0, 0, 0], [40, 30, 10]) }], { cut: "wedge:z@10,5:0:90" });
  near(areas(off).Block, 30 * 10 + 25 * 10);
  const thin = await shoot(t, [{ name: "Block", ...box([-20, -20, 0], [20, 20, 10]) }], { cut: "wedge:z:-80:-60" });
  near(areas(thin).Block, (10 * 20) / Math.cos(Math.PI / 18) + (10 * 20) / Math.cos(Math.PI / 6));
});

inBlender("an open mesh is cut, left without a cut face, and named; a cut that meets nothing or everything is an error", async (t) => {
  const parts = [{ name: "Tray", ...box([-10, -10, 0], [10, 10, 5], { open: true }) }, rod("Rod", 3, 6, 20)];
  const got = await shoot(t, parts, { cut: "x=0", style: "wire" });
  assert.deepEqual([got.ran, Object.keys(areas(got)), got.facts.cut.uncapped], [true, ["Rod"], ["Tray"]]);
  assert.match(got.warnings.join("\n"), /Tray is open/);
  const miss = await shoot(t, parts, { cut: "x=50" }), all = await shoot(t, parts, { cut: "x=-50" });
  assert.deepEqual([miss.ran, all.ran], [false, false]);
  assert.match(miss.error, /x=50 meets nothing of the model.*-10 to 10 mm along x/);
  assert.match(all.error, /x=-50 removes the whole model.*-10 to 10 mm along x/);
  const pair = await shoot(t, [joined("Pair", box([5, 0, 0], [15, 10, 10]), box([-15, 0, 0], [-5, 10, 10]))], { cut: "x=0" });
  assert.deepEqual([pair.ran, pair.facts.cut?.parts, pair.facts.cut?.removed], [true, [], []], "a loose piece can go whole, with no cut face to tell of it");
});

inBlender("an explode puts the parts in the order they come apart, apart in every view and with one gap; ten parts share eight colours", async (t) => {
  // A cup, a disc in it lower than its rim, a lid held by two equal screws with a washer each, a pin shut in the middle of the lid, a nut below.
  const parts = [turned("Cup", [[0, 0], [30, 0], [30, 40], [20, 40], [20, 10], [0, 10]]), rod("Disc", 19, 10, 30), rod("Lid", 30, 40, 50), rod("Pin", 2, 44, 46), rod("Foot", 5, -10, 0),
    ...[25, -25].flatMap((x, i) => [turned(`Washer ${i}`, [[2, 50], [5, 50], [5, 51], [2, 51]], [x, 0]), turned(`Screw ${i}`, [[0, 30], [2, 30], [2, 51], [4, 51], [4, 55], [0, 55]], [x, 0])]), rod("Cap", 8, 60, 70)];
  const got = await shoot(t, parts, { explode: "+Z", style: "parts" }, { views: ["oblique-1", "oblique-5"] }), { gap, order } = got.facts.explode;
  assert.deepEqual(order.map((r) => r.parts), [["Foot"], ["Cup"], ["Disc"], ["Lid"], ["Pin"], ["Washer 0", "Washer 1"], ["Screw 0", "Screw 1"], ["Cap"]]);
  const span = Object.fromEntries(parts.map((p) => { const z = p.positions.filter((_, i) => i % 3 === 2); return [p.name, [Math.min(...z), Math.max(...z)]]; }));
  for (let i = 1; i < order.length; i++) near(span[order[i].parts[0]][0] + order[i].moved - span[order[i - 1].parts[0]][1] - order[i - 1].moved, gap);
  assert.ok(gap * Math.cos(Math.PI / 6) > (30 + 19) * Math.sin(Math.PI / 6), "seen from 30 degrees below, the lid clears the disc under it");
  const { colours } = got.facts;
  assert.equal(colours.length, 10);
  assert.deepEqual(colours.filter((c) => c.sharedWith).map((c) => [c.part, c.sharedWith]), [["Cap", ["Washer 0"]], ["Cup", ["Washer 1"]], ["Washer 0", ["Cap"]], ["Washer 1", ["Cup"]]]);
  assert.ok(colours.every((c) => /^#[0-9a-f]{6}$/.test(c.hex)));
  assert.match(got.warnings.join(), /more parts than colours/);
  const down = await shoot(t, parts.slice(0, 5), { explode: "-Z:0.5", cut: "x=0" }, { views: ["oblique-1", "top"] });
  assert.deepEqual(down.facts.explode.order.map((r) => r.parts[0]), ["Lid", "Pin", "Disc", "Cup", "Foot"], "the pin in the lid's very middle comes out below it");
  assert.equal(down.facts.cut.parts.length, 5);
  assert.match(down.warnings.join(), /top looks nearly along Z/);
  assert.deepEqual(fs.readdirSync(down.out).sort(), ["oblique-1.cut.exploded.png", "top.cut.exploded.png"]);
});

inBlender("a .blend with a mirrored, scaled child and an STL are cut like a GLB, and neither is changed", async (t) => {
  const dir = tempDir(t, "mdl-blend-"), text = `
import bmesh
from mathutils import Matrix
base = mdl.part("Base", bpy.data.meshes.new("Base"))
bm = bmesh.new()
bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((0.04, 0.04, 0.01, 1)))
bm.to_mesh(base.data)
bm.clear()
bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0.01, 0, 0)) @ Matrix.Diagonal((0.01, 0.01, 0.01, 1)))
arm = mdl.part("Arm", bm)
arm.parent, arm.scale, arm.location = base, (-2, 1, 1), (0, 0, 0.02)
`;
  const made = await real.verbs.run.call({ verb: "run", flags: {}, timeoutMs: 120000, input: null, outDir: dir, script: { path: path.join(dir, "a.py"), sha256: "0", text }, params: {} });
  assert.equal(made.ran, true, made.error);
  const got = await shoot(t, null, { cut: "x=-20" }, { file: path.join(dir, "model.blend"), views: ["right"] });
  // The arm runs from x = -10 to -30 once mirrored; the base ends at -20 and is wholly on the removed side.
  assert.deepEqual([areas(got), got.facts.cut.removed, got.facts.cut.looksInto], [{ Arm: 100 }, ["Base"], ["right"]]);
  const stl = path.join(dir, "a.stl");
  fs.writeFileSync(stl, writeStl([pipe("Tube", 10, 20, 0, 30)], { unit: "mm", up: "+Z" }));
  const cut = await shoot(t, null, { cut: "y=0" }, { file: stl });
  near(cut.facts.cut.parts[0].area, 600);
  const lone = await shoot(t, null, { explode: "x" }, { file: stl });
  assert.equal(lone.ran, false);
  assert.match(lone.error, /nothing to spread along X: the file holds one part \(an STL is always one\)/);
});
