// The neutral camera-move format: validation, easing expansion, the acceptance
// move's golden samples (the numbers Blender 5.2.2 and Unreal 5.8.3 reproduced in
// the probe reports), the basis vectors that define yaw, pitch and roll, the
// probe's orbit, rigs, the shipped catalog, and projection into the frame.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import * as cam from "../../../plugins/agentic-engineering/skills/design/scripts/lib/camera.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const CATALOG = path.join(here, "../../../plugins/agentic-engineering/skills/design/assets/camera/catalog.json");

const close = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: got ${got}, want ${want} (within ${tol})`);
const closeVec = (got, want, tol, what) => want.forEach((w, i) => close(got[i], w, tol, `${what}[${i}]`));

const acceptance = () => ({
  schema: 1, kind: "move", name: "acceptance", fps: [24, 1], duration: 4, sensor: [36, 20.25],
  channels: {
    x: 0, z: 1.6, pitch: -2, roll: 0, aperture: 2.8,
    y: { keys: [{ t: 0, v: -6, out: { bezier: [0.42, 0, 0.58, 1] } }, { t: 4, v: -2.5 }] },
    yaw: { keys: [{ t: 0, v: 0, out: "linear" }, { t: 4, v: 8 }] },
    focal: { keys: [{ t: 0, v: 35, out: "linear" }, { t: 2, v: 35, out: { bezier: [0, 0, 0.58, 1] } }, { t: 4, v: 50 }] },
    focus: { keys: [{ t: 0, v: 6, out: "ease-in-out" }, { t: 4, v: 2.5 }] },
  },
});

const still = (overrides = {}) => ({
  schema: 1, kind: "move", name: "still", fps: [24, 1], duration: 4, sensor: [36, 20.25],
  channels: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, focal: 35, focus: 4, aperture: 4 },
  ...overrides,
});

// ---- validation ------------------------------------------------------------------------------

test("the worked example validates", () => {
  assert.deepEqual(cam.validateMove(acceptance()), []);
});

test("each kind of unsound move is one problem sentence", () => {
  const cases = [
    ["a bezier x outside 0..1", (m) => { m.channels.y.keys[0].out = { bezier: [1.2, 0, 0.58, 1] }; }, /x1 and x2 must be within 0\.\.1/],
    ["an unknown easing", (m) => { m.channels.focus.keys[0].out = "bouncy"; }, /unknown easing 'bouncy'/],
    ["an unknown channel", (m) => { m.channels.zoom = 2; }, /unknown channel 'zoom'/],
    ["keys out of time order", (m) => { m.channels.yaw.keys = [{ t: 3, v: 0 }, { t: 1, v: 8 }]; }, /time order/],
    ["a negative duration", (m) => { m.duration = -1; }, /duration must be a positive number/],
    ["a missing channel", (m) => { delete m.channels.aperture; }, /channel 'aperture' is missing/],
  ];
  for (const [what, spoil, pattern] of cases) {
    const m = acceptance();
    spoil(m);
    const problems = cam.validateMove(m);
    assert.ok(problems.some((p) => pattern.test(p)), `${what}: ${JSON.stringify(problems)}`);
    for (const p of problems) assert.equal(typeof p, "string");
  }
});

test("a channel a rig writes need not be given; an unknown rig type is refused", () => {
  const m = still({ rig: [{ type: "orbit", target: [0, 0, 0], radius: 2, sweep: 90 }] });
  for (const c of ["x", "y", "z", "yaw", "pitch"]) delete m.channels[c];
  assert.deepEqual(cam.validateMove(m), []);
  m.rig.push({ type: "jib" });
  assert.ok(cam.validateMove(m).some((p) => /unknown rig type/.test(p)));
});

// ---- easing ----------------------------------------------------------------------------------

test("every easing name expands to its kind or its control points", () => {
  const table = {
    "ease-in": [0.42, 0, 1, 1], "ease-out": [0, 0, 0.58, 1], "ease-in-out": [0.42, 0, 0.58, 1], soft: [0.37, 0, 0.63, 1],
    "s-curve": [0.7, 0, 0.3, 1], "expo-in": [0.7, 0, 0.84, 0], "expo-out": [0.16, 1, 0.3, 1], "expo-in-out": [0.87, 0, 0.13, 1],
    overshoot: [0.34, 1.56, 0.64, 1], anticipate: [0.36, 0, 0.66, -0.56], whip: [0.9, 0, 0.1, 1],
  };
  assert.deepEqual(Object.keys(cam.EASINGS).sort(), ["hold", "linear", ...Object.keys(table)].sort());
  for (const name of Object.keys(cam.EASINGS)) {
    const got = cam.expandEasing(name);
    if (name === "hold" || name === "linear") assert.equal(got, name);
    else assert.deepEqual(got, { bezier: table[name] }, name);
  }
  assert.equal(cam.expandEasing("bouncy"), null);
  assert.equal(cam.expandEasing(undefined), "linear");
});

test("bezierY meets the ends and is symmetric for a symmetric curve", () => {
  assert.equal(cam.bezierY(0, 0.42, 0, 0.58, 1), 0);
  assert.equal(cam.bezierY(1, 0.42, 0, 0.58, 1), 1);
  close(cam.bezierY(0.25, 0.42, 0, 0.58, 1) + cam.bezierY(0.75, 0.42, 0, 0.58, 1), 1, 1e-12, "symmetry");
  assert.ok(cam.bezierY(0.6, 0.34, 1.56, 0.64, 1) > 1, "overshoot runs past 1");
});

// ---- goldens ---------------------------------------------------------------------------------

test("the acceptance move samples to the values both tools reproduced", () => {
  const m = acceptance();
  const at = (t) => cam.sample(m, t);
  close(at(1).y, -5.5479332413343805, 1e-9, "y(1)");
  close(at(3).y, -2.952066758665619, 1e-9, "y(3)");
  close(at(2).y, -4.25, 1e-9, "y(2)");
  close(at(3).focal, 45.26964781141191, 1e-9, "focal(3)");
  close(at(1).focus, 5.5479332413343805, 1e-9, "focus(1)");
  close(at(1).yaw, 2, 1e-9, "yaw(1)");
  for (const t of [0, 1, 2, 3, 4]) {
    assert.equal(at(t).pitch, -2);
    assert.equal(at(t).aperture, 2.8);
  }
  assert.equal(at(-1).y, -6, "held before the first key");
  assert.equal(at(9).y, -2.5, "held after the last key");
  assert.equal(cam.frameCount(m), 97);
});

test("hfov is 2 atan(sensor width / 2 focal)", () => {
  const m = acceptance();
  close(cam.sample(m, 0).hfov, 54.4322231146, 1e-8, "35 mm");
  close(cam.sample(m, 4).hfov, 39.5977527090, 1e-8, "50 mm");
});

test("basis defines yaw, pitch and roll by vectors", () => {
  const yaw = cam.basis(10, 0, 0);
  closeVec(yaw.forward, [-0.1736, 0.9848, 0], 1e-4, "yaw +10 forward");
  const pitch = cam.basis(0, 10, 0);
  closeVec(pitch.forward, [0, 0.9848, 0.1736], 1e-4, "pitch +10 forward");
  const roll = cam.basis(0, 0, 10);
  closeVec(roll.up, [-0.1736, 0, 0.9848], 1e-4, "roll +10 up");
  closeVec(roll.right, [0.9848, 0, 0.1736], 1e-4, "roll +10 right");
  closeVec(roll.forward, [0, 1, 0], 1e-12, "roll +10 forward");
  const zero = cam.basis(0, 0, 0);
  assert.deepEqual([zero.right, zero.forward, zero.up].map((v) => v.map((k) => k + 0)), [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
});

test("roll +10 turns a level horizon clockwise in the picture: higher on the left", () => {
  const m = still({ channels: { ...still().channels, roll: 10 } });
  const left = cam.project(m, 0, [-2, 10, 0]), right = cam.project(m, 0, [2, 10, 0]);
  assert.ok(left.y > right.y, `left ${left.y} should sit above right ${right.y}`);
});

// ---- rigs ------------------------------------------------------------------------------------

test("the orbit the Blender probe built: quarter points, and the target held at frame centre", () => {
  // radius 5, height 1, subject (1, 2, 1.2), one linear turn
  const m = still({ rig: [{ type: "orbit", target: [1, 2, 1.2], radius: 5, height: 1, start: 0, sweep: 360, ease: "linear" }] });
  const want = [[1, -3, 2.2], [6, 2, 2.2], [1, 7, 2.2], [-4, 2, 2.2]];
  want.forEach((p, i) => {
    const s = cam.sample(m, i);
    closeVec([s.x, s.y, s.z], p, 1e-9, `quarter ${i}`);
    const at = cam.project(m, i, [1, 2, 1.2]);
    assert.ok(at.inFront && at.inFrame);
    close(at.x, 0, 1e-9, `target x at quarter ${i}`);
    close(at.y, 0, 1e-9, `target y at quarter ${i}`);
    close(at.depth, Math.hypot(5, 1), 1e-9, "distance");
  });
});

test("yaw stays unwrapped through a 540 degree orbit, analytic or aimed", () => {
  for (const extra of [[], [{ type: "lookAt", target: [0, 0, 0] }]]) {
    const m = still({ duration: 6, rig: [{ type: "orbit", target: [0, 0, 0], radius: 3, sweep: 540 }, ...extra] });
    const yaw = cam.compileRigs(m).channels.yaw.samples.v;
    close(yaw[0], 0, 1e-9, "start");
    close(yaw[yaw.length - 1], 540, 1e-9, "end");
    for (let i = 1; i < yaw.length; i++) assert.ok(yaw[i] - yaw[i - 1] > 0 && yaw[i] - yaw[i - 1] < 10, `step ${i}: ${yaw[i - 1]} to ${yaw[i]}`);
  }
});

test("compileRigs steps one frame, a quarter frame with motion blur", () => {
  const rig = [{ type: "orbit", target: [0, 0, 0], radius: 3, sweep: 90 }];
  const plain = cam.compileRigs(still({ rig }));
  assert.equal(plain.rig, undefined);
  close(plain.channels.x.samples.step, 1 / 24, 1e-15, "step");
  assert.equal(plain.channels.x.samples.v.length, 97);
  const blurred = cam.compileRigs(still({ rig, motionBlur: true }));
  close(blurred.channels.x.samples.step, 1 / 96, 1e-15, "blurred step");
  assert.equal(blurred.channels.x.samples.v.length, 385);
  assert.deepEqual(cam.validateMove(plain), []);
});

test("a path rig is even in distance along a lopsided curve", () => {
  const m = still({ rig: [{ type: "path", points: [[-4, 0, 1.5], [0, 1, 1.5], [1, 5, 2], [6, 6, 1.5]], aim: "tangent" }] });
  const c = cam.compileRigs(m).channels;
  const steps = [];
  for (let i = 1; i < c.x.samples.v.length; i++) {
    steps.push(Math.hypot(c.x.samples.v[i] - c.x.samples.v[i - 1], c.y.samples.v[i] - c.y.samples.v[i - 1], c.z.samples.v[i] - c.z.samples.v[i - 1]));
  }
  const mean = steps.reduce((a, b) => a + b) / steps.length;
  for (const s of steps) assert.ok(Math.abs(s - mean) / mean < 0.005, `step ${s} against mean ${mean}`);
  closeVec([c.x.samples.v[0], c.y.samples.v[0], c.z.samples.v[0]], [-4, 0, 1.5], 1e-9, "starts at the first point");
  const n = c.x.samples.v.length - 1;
  closeVec([c.x.samples.v[n], c.y.samples.v[n], c.z.samples.v[n]], [6, 6, 1.5], 1e-9, "ends at the last point");
});

test("handheld is deterministic for a seed, differs across seeds, and is centred on zero", () => {
  const shake = (seed, duration = 4) => cam.compileRigs(still({ duration, rig: [{ type: "handheld", seed, amplitude: 1, frequency: 1.5, octaves: 3 }] })).channels;
  assert.deepEqual(shake(7), shake(7));
  assert.notDeepEqual(shake(7).yaw.samples.v, shake(8).yaw.samples.v);
  const long = shake(3, 120);
  for (const c of ["yaw", "pitch", "roll"]) {
    const v = long[c].samples.v;
    const mean = v.reduce((a, b) => a + b) / v.length;
    const peak = Math.max(...v.map(Math.abs));
    assert.ok(Math.abs(mean) < 0.05, `${c} mean ${mean}`);
    assert.ok(peak > 0.1 && peak <= 1, `${c} peak ${peak}`);
  }
});

// ---- recipes ---------------------------------------------------------------------------------

const catalog = JSON.parse(fs.readFileSync(CATALOG, "utf8"));
const byId = (id) => catalog.recipes.find((r) => r.id === id);

test("dolly-zoom holds the subject's width in frame while the background changes", () => {
  const subject = { position: [0, 0, 1.5], width: 0.5 };
  const m = cam.resolveRecipe(byId("dolly-zoom"), {}, { subject });
  const width = (t) => {
    const b = cam.basis(cam.sample(m, t).yaw, cam.sample(m, t).pitch, cam.sample(m, t).roll);
    const edge = (k) => subject.position.map((c, i) => c + k * 0.25 * b.right[i]);
    return cam.project(m, t, edge(1)).u - cam.project(m, t, edge(-1)).u;
  };
  const w0 = width(0);
  for (let i = 0; i <= 96; i += 4) close(width(i / 24), w0, 1e-9, `width at frame ${i}`);
  // a point far behind the subject is not held: that is the effect
  const far = [0, 30, 1.5 + 2];
  assert.ok(Math.abs(cam.project(m, 0, far).y - cam.project(m, 4, far).y) > 0.05);
  // exact keys, not samples: positions, focal and focus share the one curve
  for (const c of ["y", "focal", "focus"]) assert.equal(m.channels[c].keys.length, 2, c);
});

test("the catalog holds the 24 recipes, each sound, each resolving with its defaults", () => {
  const ids = ["lock-off", "drift", "push-in", "pull-out", "truck", "pedestal", "pan", "tilt", "roll", "zoom", "crash-zoom", "dolly-zoom",
    "crane-up", "crane-down", "arc", "orbit", "follow", "lead", "whip-pan", "handheld", "rack-focus", "reveal-slide", "reveal-tilt", "settle"];
  assert.deepEqual(catalog.recipes.map((r) => r.id).sort(), [...ids].sort());
  assert.equal(typeof catalog.version, "number");
  assert.deepEqual(catalog.easings, JSON.parse(JSON.stringify(cam.EASINGS)));
  for (const r of catalog.recipes) {
    assert.deepEqual(cam.validateRecipe(r), [], r.id);
    const m = cam.resolveRecipe(r, {}, { fps: [24, 1] });
    assert.deepEqual(cam.validateMove(m), [], r.id);
    assert.equal(m.rig, undefined, `${r.id} resolves with its rigs compiled`);
    assert.equal(m.duration, r.params.duration.default);
    for (const layer of r.layers) if (typeof layer.ease === "string") assert.ok(Object.hasOwn(cam.EASINGS, layer.ease), `${r.id} names ${layer.ease}`);
  }
});

test("every catalog recipe keeps its default subject in frame for the whole move, or says that leaving it is the point", () => {
  const leaving = [];
  for (const r of catalog.recipes) {
    const { move, subjectAt } = cam.resolveWithSubject(r, {}, { fps: [24, 1] });
    const out = cam.subjectLeaves(move, subjectAt);
    if (r.leavesSubject === true) {
      leaving.push(r.id);
      assert.ok(out.length > 0, `${r.id} is marked leavesSubject and its subject never leaves the frame at its defaults: drop the mark`);
      assert.equal(cam.project(move, 0, subjectAt(0)).inFrame, true, `${r.id} starts on its subject`);
    } else {
      assert.deepEqual(out, [], `${r.id} loses its subject at its defaults (${out.map((s) => `${s.how} from ${s.from} to ${s.to} s`).join("; ")}): aim it, or mark the recipe leavesSubject`);
    }
  }
  assert.deepEqual(leaving.sort(), ["pan", "reveal-tilt", "tilt", "whip-pan"], "the recipes that turn away from the subject on purpose");
  // both cranes aim at the subject, so it holds the frame's centre all the way up and down
  for (const id of ["crane-up", "crane-down"]) {
    const { move, subjectAt } = cam.resolveWithSubject(byId(id), {}, {});
    for (const t of [0, 1.5, 3, 4.5, 6]) { const p = cam.project(move, t, subjectAt(t)); close(p.u, 0.5, 1e-9, `${id} u at ${t}`); close(p.v, 0.5, 1e-9, `${id} v at ${t}`); }
  }
  // a walking subject is followed along its track, not checked against where it started
  const { move, subjectAt } = cam.resolveWithSubject(byId("follow"), {}, {});
  assert.notDeepEqual(subjectAt(0), subjectAt(6));
  assert.equal(cam.project(move, 6, subjectAt(0)).inFrame && Math.abs(cam.project(move, 6, subjectAt(0)).u - 0.5) < 1e-6, false, "the fixed start point is not where the subject is at the end");
  assert.deepEqual(cam.validateRecipe({ ...byId("pan"), leavesSubject: "yes" }).filter((p) => /leavesSubject/.test(p)).length, 1);
});

test("subjectLeaves names when a point is out of frame or behind the camera, as spans of seconds", () => {
  const pan = cam.resolveRecipe(byId("pan"), { angle: 90, duration: 4 }, { fps: [24, 1] });
  const [span, ...rest] = cam.subjectLeaves(pan, [0, 0, 1.5]);
  assert.deepEqual([rest.length, span.how, span.to], [0, "out of frame", 4]);
  assert.ok(span.from > 1 && span.from < 2.5, `the subject leaves part of the way through the turn, at ${span.from} s`);
  assert.deepEqual(cam.subjectLeaves(still(), [0, 5, 0]), []);
  assert.deepEqual(cam.subjectLeaves(still(), [0, -5, 0]), [{ from: 0, to: 4, how: "behind the camera" }]);
  assert.deepEqual(cam.subjectLeaves(still(), () => [0, 5, 0]), [], "a subject may be a path, a function of time");
});

test("resolveRecipe gives exact beziers for keyed forms and refuses a parameter out of range", () => {
  const push = cam.resolveRecipe(byId("push-in"), { distance: 1, duration: 4 });
  assert.deepEqual(push.channels.y, { keys: [{ t: 0, v: -4, out: "ease-in-out" }, { t: 4, v: -3 }] });
  assert.deepEqual(push.channels.focus, { keys: [{ t: 0, v: 4, out: "ease-in-out" }, { t: 4, v: 3 }] }, "focus follows the subject exactly");
  assert.throws(() => cam.resolveRecipe(byId("push-in"), { distance: 40 }), /outside/);
  assert.throws(() => cam.resolveRecipe(byId("push-in"), { speed: 2 }), /unknown parameter/);
});

test("a layer recipe adds onto a base move: settle reshapes its arrivals, handheld adds a shake", () => {
  const base = acceptance();
  const settled = cam.resolveRecipe(byId("settle"), {}, { onto: base });
  assert.deepEqual(settled.channels.y.keys[0].out, { bezier: [0.34, 1.56, 0.64, 1] });
  assert.deepEqual(settled.channels.focal.keys[1].out, { bezier: [0.34, 1.56, 0.64, 1] }, "the last segment of each channel");
  assert.equal(settled.channels.focal.keys[0].out, "linear", "earlier segments are left alone");
  assert.equal(settled.duration, 4);
  const shaken = cam.resolveRecipe(byId("handheld"), { seed: 5 }, { onto: base });
  assert.deepEqual(cam.validateMove(shaken), []);
  close(cam.sample(shaken, 1).y, -5.5479332413343805, 1e-9, "position untouched");
  assert.ok(Math.abs(cam.sample(shaken, 1).yaw - 2) > 1e-6, "yaw shaken");
});

test("an unsound recipe is a list of problem sentences", () => {
  const r = JSON.parse(JSON.stringify(byId("pan")));
  r.layers[0].ease = "bouncy";
  r.layers.push({ form: "teleport" });
  delete r.params.duration;
  const problems = cam.validateRecipe(r);
  assert.ok(problems.some((p) => /unknown easing 'bouncy'/.test(p)));
  assert.ok(problems.some((p) => /unknown form "teleport"/.test(p)));
  assert.ok(problems.some((p) => /duration/.test(p)));
});

// ---- projection ------------------------------------------------------------------------------

test("project puts a point straight ahead at frame centre and a point behind out of view", () => {
  const m = still();
  const ahead = cam.project(m, 0, [0, 5, 0]);
  assert.deepEqual([ahead.x, ahead.y, ahead.u, ahead.v], [0, 0, 0.5, 0.5]);
  assert.equal(ahead.inFront, true);
  assert.equal(ahead.inFrame, true);
  close(ahead.depth, 5, 1e-12, "depth");
  const behind = cam.project(m, 0, [0, -5, 0]);
  assert.equal(behind.inFront, false);
  assert.equal(behind.inFrame, false);
  // a point at the frame's right edge: half the sensor width at the focal length
  const edge = cam.project(m, 0, [5 * 18 / 35, 5, 0]);
  close(edge.x, 1, 1e-12, "right edge");
  const outside = cam.project(m, 0, [5, 5, 0]);
  assert.equal(outside.inFront, true);
  assert.equal(outside.inFrame, false);
});
